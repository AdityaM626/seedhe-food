import { randomUUID } from "node:crypto";
import type { OrderStatus, PaymentProvider } from "@/generated/prisma/enums";
import { effectiveStatus } from "@/lib/canteens";
import { getDatabase } from "@/lib/database";
import {
  activeProvider, createGatewayOrder, razorpayRequest, validProviderId, validSignature, webhookSecret,
  type GatewayPayment, type GatewayRefund,
} from "@/lib/payment-provider";
import { queueRefund } from "@/lib/refund-queue";

type PaymentOrder = {
  id: string;
  status: OrderStatus;
  totalPaise: number;
  canteenId: string;
  providerOrderId: string;
  expired: boolean;
};

export async function prepareGatewayOrder(attemptId: string) {
  const provider = activeProvider();
  if (!provider) return;
  const { sql, schema } = getDatabase();
  const [attempt] = await sql<{ tries: number; totalPaise: number }[]>`
    UPDATE ${sql(schema)}."PaymentAttempt" AS a
    SET "tries" = a."tries" + 1, "claimUntil" = now() + interval '30 seconds'
    FROM ${sql(schema)}."Order" AS o
    WHERE a."id" = ${attemptId} AND a."orderId" = o."id" AND a."provider" = ${provider}
      AND a."providerOrderId" IS NULL AND a."nextAt" <= now()
      AND (a."claimUntil" IS NULL OR a."claimUntil" <= now())
      AND a."expiresAt" > now() AND a."tries" < 8 AND o."status" = 'AWAITING_PAYMENT'
    RETURNING a."tries", o."totalPaise"
  `;
  if (!attempt) return;
  try {
    const gatewayId = await createGatewayOrder(provider, attemptId, attempt.totalPaise, attempt.tries > 1);
    await sql`
      UPDATE ${sql(schema)}."PaymentAttempt" SET "providerOrderId" = ${gatewayId},
        "claimUntil" = NULL, "nextAt" = now() + interval '15 seconds'
      WHERE "id" = ${attemptId} AND "tries" = ${attempt.tries}
    `;
  } catch (error) {
    await sql`
      UPDATE ${sql(schema)}."PaymentAttempt" SET "claimUntil" = NULL,
        "nextAt" = now() + (${Math.min(120, 2 ** attempt.tries)}::int * interval '1 second')
      WHERE "id" = ${attemptId} AND "tries" = ${attempt.tries}
    `;
    throw error;
  }
}

type EventResult = "processed" | "duplicate" | "invalid" | "unmatched" | "ignored";

export async function applyPaymentEvent(provider: PaymentProvider, eventId: string, eventType: string, payment: GatewayPayment): Promise<EventResult> {
  if (!validProviderId(payment.id) || !validProviderId(payment.order_id)
    || payment.currency !== "INR" || !Number.isInteger(payment.amount) || payment.amount < 1
    || (eventType === "payment.captured" && (payment.status !== "captured" || payment.captured === false))
    || (eventType === "payment.failed" && payment.status !== "failed")) return "invalid";

  const { sql, schema } = getDatabase();
  return sql.begin(async (tx) => {
    const [target] = await tx<{ canteenId: string }[]>`
      SELECT o."canteenId" FROM ${tx(schema)}."PaymentAttempt" AS a
      JOIN ${tx(schema)}."Order" AS o ON o."id" = a."orderId"
      WHERE a."providerOrderId" = ${payment.order_id} AND a."provider" = ${provider}
    `;
    if (!target) return "unmatched";
    await tx`SELECT 1 FROM ${tx(schema)}."Canteen" WHERE "id" = ${target.canteenId} FOR UPDATE`;
    const [order] = await tx<PaymentOrder[]>`
      SELECT o."id", o."status", o."totalPaise", o."canteenId", a."providerOrderId",
        a."expiresAt" <= statement_timestamp() AS "expired"
      FROM ${tx(schema)}."Order" AS o JOIN ${tx(schema)}."PaymentAttempt" AS a ON a."orderId" = o."id"
      WHERE a."providerOrderId" = ${payment.order_id} AND a."provider" = ${provider} FOR UPDATE OF o
    `;
    if (order.totalPaise !== payment.amount) return "invalid";

    const [event] = await tx`
      INSERT INTO ${tx(schema)}."PaymentEvent" ("id", "eventType") VALUES (${provider + ":" + eventId}, ${eventType})
      ON CONFLICT DO NOTHING RETURNING "id"
    `;
    if (!event) return "duplicate";
    if (eventType === "payment.failed") {
      if (order.status === "AWAITING_PAYMENT") await tx`
        UPDATE ${tx(schema)}."PaymentAttempt" SET "lastFailureAt" = now() WHERE "orderId" = ${order.id}
      `;
      return "processed";
    }

    const [canteen] = await tx<{ status: string; autoAccept: boolean; maxItems: number; maxPaise: number; capacity: number }[]>`
      SELECT ${effectiveStatus()} AS "status", c."autoAccept", c."autoAcceptMaxItems" AS "maxItems",
        c."autoAcceptMaxPaise" AS "maxPaise", c."orderCapacity" AS "capacity"
      FROM ${tx(schema)}."Canteen" AS c WHERE c."id" = ${order.canteenId} AND c."deactivatedAt" IS NULL
    `;
    const [load] = await tx<{ active: number; items: number; available: boolean }[]>`
      SELECT (SELECT count(*)::int FROM ${tx(schema)}."Order"
        WHERE "canteenId" = ${order.canteenId} AND "status" IN ('PENDING_APPROVAL', 'CONFIRMED', 'PREPARING', 'READY')) AS "active",
        (SELECT coalesce(sum("quantity"), 0)::int FROM ${tx(schema)}."OrderItem" WHERE "orderId" = ${order.id}) AS "items",
        NOT EXISTS (
          SELECT 1 FROM ${tx(schema)}."OrderItem" AS i
          LEFT JOIN ${tx(schema)}."MenuItem" AS m ON m."id" = i."menuItemId"
          LEFT JOIN ${tx(schema)}."MenuCategory" AS category ON category."id" = m."categoryId"
          WHERE i."orderId" = ${order.id} AND (m."id" IS NULL OR m."soldOut" OR m."archived" OR category."canteenId" <> ${order.canteenId})
        ) AS "available"
    `;

    const awaiting = order.status === "AWAITING_PAYMENT";
    const settle = awaiting && !order.expired && load.available && canteen?.status === "OPEN" && load.active < canteen.capacity;
    const [capture] = await tx<{ id: string }[]>`
      INSERT INTO ${tx(schema)}."PaymentCapture" ("id", "orderId", "provider", "providerPaymentId", "amountPaise", "settlement", "simulateRefundFailure")
      VALUES (${randomUUID()}, ${order.id}, ${provider}, ${payment.id}, ${payment.amount}, ${settle},
        ${provider === "SIMULATOR" && payment.refundFailure === true})
      ON CONFLICT ("providerPaymentId") DO NOTHING RETURNING "id"
    `;
    if (!capture) return "duplicate";

    const reason = order.expired || order.status === "EXPIRED" ? "Payment arrived after expiry"
      : awaiting && !load.available ? "An ordered item became unavailable"
    : awaiting ? "Canteen closed or its queue was full"
      : "Payment arrived after the order was settled or closed";
    if (!settle) await queueRefund(tx, schema, capture.id, payment.amount, reason);
    if (awaiting) {
      const status = settle
        ? canteen.autoAccept && load.items <= canteen.maxItems && order.totalPaise <= canteen.maxPaise ? "CONFIRMED" : "PENDING_APPROVAL"
        : order.expired ? "EXPIRED" : "CANCELLED";
      await tx`
        UPDATE ${tx(schema)}."Order" SET "status" = ${status},
          "paymentStatus" = 'PAID', "paidAt" = now()
        WHERE "id" = ${order.id}
      `;
      await tx`
        INSERT INTO ${tx(schema)}."OrderStatusEvent" ("id", "orderId", "status", "reason")
        VALUES (${randomUUID()}, ${order.id}, ${status}, ${settle ? null : reason})
      `;
    } else if (!settle && ["EXPIRED", "CANCELLED", "REJECTED"].includes(order.status)) {
      await tx`
        UPDATE ${tx(schema)}."Order" SET "paymentStatus" = 'PAID', "paidAt" = coalesce("paidAt", now())
        WHERE "id" = ${order.id}
      `;
    }
    return "processed";
  });
}

export async function applyRefundEvent(provider: PaymentProvider, eventId: string, refund: GatewayRefund): Promise<EventResult> {
  if (!validProviderId(refund.id) || !validProviderId(refund.payment_id) || refund.currency !== "INR"
    || !Number.isInteger(refund.amount) || !["processed", "failed", "pending"].includes(refund.status)) return "invalid";
  const { sql, schema } = getDatabase();
  return sql.begin(async (tx) => {
    const [row] = await tx<{ id: string; amountPaise: number }[]>`
      SELECT r."id", r."amountPaise"
      FROM ${tx(schema)}."Refund" AS r JOIN ${tx(schema)}."PaymentCapture" AS p ON p."id" = r."captureId"
      WHERE p."providerPaymentId" = ${refund.payment_id} AND p."provider" = ${provider}
        AND (r."providerRefundId" = ${refund.id} OR (r."providerRefundId" IS NULL AND r."id" = ${refund.receipt}))
      FOR UPDATE OF r
    `;
    if (!row) return "unmatched";
    if (refund.amount !== row.amountPaise) return "invalid";
    const [event] = await tx`
      INSERT INTO ${tx(schema)}."PaymentEvent" ("id", "eventType")
      VALUES (${provider + ":" + eventId}, ${"refund." + refund.status}) ON CONFLICT DO NOTHING RETURNING "id"
    `;
    if (!event) return "duplicate";
    const nextStatus = refund.status === "processed" ? "PROCESSED" : refund.status === "failed" ? "FAILED" : "PROCESSING";
    await tx`
      UPDATE ${tx(schema)}."Refund"
      SET "status" = ${nextStatus}, "providerRefundId" = ${refund.id},
        "completedAt" = CASE WHEN ${nextStatus} = 'PROCESSED' THEN now() ELSE NULL END,
        "claimUntil" = NULL, "claimToken" = NULL, "dueAt" = now() + interval '30 seconds'
      WHERE "id" = ${row.id} AND "status" <> 'PROCESSED'
        AND ("status" <> 'FAILED' OR ${nextStatus} = 'PROCESSED')
    `;
    return "processed";
  });
}

export async function processSignedPaymentEvent(provider: PaymentProvider, id: string, supplied: string, raw: Buffer): Promise<EventResult> {
  const secret = webhookSecret(provider);
  if (!secret || !id || id.length > 160 || !validSignature(secret, raw, supplied)) return "invalid";
  try {
    const body = JSON.parse(raw.toString("utf8"));
    if (!body || typeof body !== "object" || Array.isArray(body)) return "invalid";
    if (body.event === "payment.captured" || body.event === "payment.failed") {
      if (!body.payload?.payment?.entity) return "invalid";
      return await applyPaymentEvent(provider, id, body.event, body.payload.payment.entity);
    }
    if (["refund.processed", "refund.failed", "refund.created"].includes(body.event)) {
      if (!body.payload?.refund?.entity) return "invalid";
      return await applyRefundEvent(provider, id, body.payload.refund.entity);
    }
    return "ignored";
  } catch (error) {
    if (error instanceof SyntaxError) return "invalid";
    throw error;
  }
}

export async function reconcileGatewayPayment(providerOrderId: string) {
  const result = await razorpayRequest<{ items: GatewayPayment[] }>(`orders/${encodeURIComponent(providerOrderId)}/payments?count=100`);
  for (const payment of result.items) {
    if (payment.status === "captured" || payment.status === "failed") {
      await applyPaymentEvent("RAZORPAY_TEST", `reconcile:${payment.id}:${payment.status}`, `payment.${payment.status}`, payment);
    }
  }
}
