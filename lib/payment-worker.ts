import { randomUUID } from "node:crypto";
import type { PaymentProvider } from "@/generated/prisma/enums";
import { getDatabase } from "@/lib/database";
import { activeProvider, razorpayRequest, validProviderId, type GatewayRefund } from "@/lib/payment-provider";
import { prepareGatewayOrder, reconcileGatewayPayment } from "@/lib/payments";

async function expirePayments() {
  const { sql, schema } = getDatabase();
  await sql.begin(async (tx) => {
    const orders = await tx<{ id: string }[]>`
      SELECT o."id" FROM ${tx(schema)}."Order" AS o JOIN ${tx(schema)}."PaymentAttempt" AS p ON p."orderId" = o."id"
      WHERE o."status" = 'AWAITING_PAYMENT' AND p."expiresAt" <= now()
      ORDER BY p."expiresAt" LIMIT 20 FOR UPDATE OF o SKIP LOCKED
    `;
    for (const order of orders) {
      await tx`UPDATE ${tx(schema)}."Order" SET "status" = 'EXPIRED', "paymentStatus" = 'UNPAID' WHERE "id" = ${order.id}`;
      await tx`
        INSERT INTO ${tx(schema)}."OrderStatusEvent" ("id", "orderId", "status", "reason")
        VALUES (${randomUUID()}, ${order.id}, 'EXPIRED', 'Payment window ended')
      `;
    }
  });
}

type Claim = {
  id: string;
  amountPaise: number;
  attempts: number;
  providerPaymentId: string;
  providerRefundId: string | null;
  simulateRefundFailure: boolean;
};

async function runRefund(provider: PaymentProvider) {
  const { sql, schema } = getDatabase();
  const claimToken = randomUUID();
  const [claim] = await sql<Claim[]>`
    WITH candidate AS (
      SELECT r."id", c."providerPaymentId", c."simulateRefundFailure"
      FROM ${sql(schema)}."Refund" AS r JOIN ${sql(schema)}."PaymentCapture" AS c ON c."id" = r."captureId"
      WHERE c."provider" = ${provider} AND r."status" IN ('QUEUED', 'PROCESSING')
        AND r."dueAt" <= now() AND (r."claimUntil" IS NULL OR r."claimUntil" <= now())
      ORDER BY r."dueAt" LIMIT 1 FOR UPDATE OF r SKIP LOCKED
    )
    UPDATE ${sql(schema)}."Refund" AS r
    SET "status" = 'PROCESSING', "attempts" = r."attempts" + 1,
        "claimToken" = ${claimToken}, "claimUntil" = now() + interval '45 seconds'
    FROM candidate WHERE r."id" = candidate."id"
    RETURNING r."id", r."amountPaise", r."attempts", r."providerRefundId",
      candidate."providerPaymentId", candidate."simulateRefundFailure"
  `;
  if (!claim) return;
  try {
    const paymentPath = "payments/" + encodeURIComponent(claim.providerPaymentId);
    const refund = provider === "SIMULATOR" ? {
      id: "sim_refund_" + claim.id,
      status: claim.simulateRefundFailure ? "failed" : "processed",
      amount: claim.amountPaise, currency: "INR", payment_id: claim.providerPaymentId, receipt: claim.id,
    } : claim.providerRefundId
      ? await razorpayRequest<GatewayRefund>(paymentPath + "/refunds/" + encodeURIComponent(claim.providerRefundId))
      : await razorpayRequest<GatewayRefund>(paymentPath + "/refund", { amount: claim.amountPaise, receipt: claim.id }, claim.id);
    if (!validProviderId(refund.id) || refund.amount !== claim.amountPaise || refund.currency !== "INR"
      || refund.payment_id !== claim.providerPaymentId || !["processed", "pending", "failed"].includes(refund.status)) {
      throw new Error("Gateway refund did not match the requested refund.");
    }

    const status = refund.status === "processed" ? "PROCESSED" : refund.status === "failed" ? "FAILED" : "PROCESSING";
    await sql`
      UPDATE ${sql(schema)}."Refund" SET "status" = ${status}, "providerRefundId" = ${refund.id},
        "completedAt" = CASE WHEN ${status} = 'PROCESSED' THEN now() ELSE NULL END,
        "dueAt" = now() + interval '30 seconds', "claimUntil" = NULL, "claimToken" = NULL
      WHERE "id" = ${claim.id} AND "claimToken" = ${claimToken}
    `;
  } catch {
    await sql`
      UPDATE ${sql(schema)}."Refund"
      SET "status" = ${claim.attempts >= 8 ? "FAILED" : "PROCESSING"},
        "dueAt" = now() + (${Math.min(300, 2 ** Math.min(claim.attempts, 8))}::int * interval '1 second'),
        "claimUntil" = NULL, "claimToken" = NULL
      WHERE "id" = ${claim.id} AND "claimToken" = ${claimToken}
    `;
  }
}

async function processAttempts(provider: PaymentProvider) {
  const { sql, schema } = getDatabase();
  const [pending] = await sql<{ id: string }[]>`
    SELECT a."id" FROM ${sql(schema)}."PaymentAttempt" AS a JOIN ${sql(schema)}."Order" AS o ON a."orderId" = o."id"
    WHERE a."provider" = ${provider} AND a."providerOrderId" IS NULL AND a."tries" < 8
      AND a."nextAt" <= now() AND a."expiresAt" > now() AND o."status" = 'AWAITING_PAYMENT'
      AND (a."claimUntil" IS NULL OR a."claimUntil" <= now()) ORDER BY a."nextAt" LIMIT 1
  `;
  if (pending) await prepareGatewayOrder(pending.id).catch(() => undefined);

  if (provider !== "RAZORPAY_TEST") return;
  const [record] = await sql<{ providerOrderId: string }[]>`
    WITH candidate AS (
      SELECT "id" FROM ${sql(schema)}."PaymentAttempt"
      WHERE "provider" = 'RAZORPAY_TEST' AND "providerOrderId" IS NOT NULL AND "nextAt" <= now()
        AND "expiresAt" >= now() - interval '24 hours'
      ORDER BY "nextAt" LIMIT 1 FOR UPDATE SKIP LOCKED
    )
    UPDATE ${sql(schema)}."PaymentAttempt" AS a SET "nextAt" = now() + interval '1 minute'
    FROM candidate WHERE a."id" = candidate."id" RETURNING a."providerOrderId"
  `;
  if (record) await reconcileGatewayPayment(record.providerOrderId).catch(() => undefined);
}

export async function runPaymentJobs() {
  await expirePayments();
  const provider = activeProvider();
  if (provider) {
    await processAttempts(provider);
    await runRefund(provider);
  }
}
