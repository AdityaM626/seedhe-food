import type { OrderPaymentStatus, OrderStatus, PaymentMethod } from "@/generated/prisma/enums";
import { audit, type AdminDatabase } from "@/lib/admin-access";
import { recordOrderEvent } from "@/lib/checkout";
import { refundSettlement } from "@/lib/refund-queue";
import { makePickupCode, matchesPickupCode, pickupMaxAttempts } from "@/lib/pickup-code";

type KitchenOrder = { id: string; status: OrderStatus; paymentStatus: OrderPaymentStatus; paymentMethod: PaymentMethod };
type Pickup = { codeHash: string; attempts: number; expired: boolean; consumedAt: Date | null };

const transitions = {
  accept: ["PENDING_APPROVAL", "CONFIRMED"],
  reject: ["PENDING_APPROVAL", "REJECTED"],
  start: ["CONFIRMED", "PREPARING"],
  ready: ["PREPARING", "READY"],
} as const satisfies Record<string, readonly [OrderStatus, OrderStatus]>;

export async function lockKitchenOrder({ tx, schema, canteenId }: AdminDatabase, reference: string) {
  const [order] = await tx<KitchenOrder[]>`
    SELECT "id", "status", "paymentStatus", "paymentMethod" FROM ${tx(schema)}."Order"
    WHERE "reference" = ${reference} AND "canteenId" = ${canteenId} FOR UPDATE
  `;
  return order;
}

async function issuePickup({ tx, schema }: AdminDatabase, orderId: string, previousHash?: string) {
  const credential = makePickupCode(orderId, previousHash);
  await tx`
    INSERT INTO ${tx(schema)}."PickupCredential" ("orderId", "codeHash", "codeCipher", "expiresAt")
    VALUES (${orderId}, ${credential.hash}, ${credential.encrypted}, now() + interval '30 minutes')
    ON CONFLICT ("orderId") DO UPDATE SET "codeHash" = excluded."codeHash", "codeCipher" = excluded."codeCipher",
      "attempts" = 0, "issuedAt" = now(), "expiresAt" = excluded."expiresAt", "consumedAt" = NULL
  `;
}

async function setStatus(database: AdminDatabase, orderId: string, status: OrderStatus, action: string, reason: string | null = null) {
  const { tx, schema } = database;
  await tx`UPDATE ${tx(schema)}."Order" SET "status" = ${status} WHERE "id" = ${orderId}`;
  await recordOrderEvent(database, orderId, status, reason);
  await audit(database, "order." + action, orderId, { status });
}

export async function kitchenTransition(
  database: AdminDatabase,
  order: KitchenOrder,
  operation: keyof typeof transitions,
  reason: string | null = null,
) {
  const [expected, next] = transitions[operation];
  if (order.status === next) return "already";
  if (order.status !== expected) return "stale";
  if (next === "READY") await issuePickup(database, order.id);
  await setStatus(database, order.id, next, operation, reason);
  if (next === "REJECTED") {
    await refundSettlement(database.tx, database.schema, order.id, "Canteen rejected the order");
  }
  return "saved";
}

export async function cancelKitchenOrder(database: AdminDatabase, order: KitchenOrder, reason: string) {
  if (order.status === "CANCELLED") return "already";
  if (!["PENDING_APPROVAL", "CONFIRMED", "PREPARING", "READY"].includes(order.status)
    || (order.paymentMethod === "CASH" && order.paymentStatus === "PAID")) return "stale";
  const { tx, schema } = database;
  await setStatus(database, order.id, "CANCELLED", "staff-cancel", reason);
  await refundSettlement(tx, schema, order.id, "Canteen cancelled the order");
  await tx`
    UPDATE ${tx(schema)}."PickupCredential" SET "consumedAt" = now(), "codeCipher" = '', "codeHash" = ''
    WHERE "orderId" = ${order.id} AND "consumedAt" IS NULL
  `;
  return "saved";
}

export async function confirmCash(database: AdminDatabase, order: KitchenOrder) {
  const { tx, schema } = database;
  if (order.status !== "READY") return "stale";
  if (order.paymentStatus === "PAID") return "already";
  const [updated] = await tx`
    UPDATE ${tx(schema)}."Order" SET "paymentStatus" = 'PAID', "paidAt" = now()
    WHERE "id" = ${order.id} AND "paymentMethod" = 'CASH' RETURNING "id"
  `;
  if (!updated) return "stale";
  await audit(database, "order.cash-confirmed", order.id, {});
  return "saved";
}

export async function changePickup(
  database: AdminDatabase,
  order: KitchenOrder,
  operation: "collect" | "uncollected" | "reissue",
  input: string,
) {
  const { tx, schema } = database;
  if (order.status === "COLLECTED") return "collected";
  if (order.status !== "READY") return "stale";
  const [pickup] = await tx<Pickup[]>`
    SELECT "codeHash", "attempts", "expiresAt" <= statement_timestamp() AS "expired", "consumedAt"
    FROM ${tx(schema)}."PickupCredential" WHERE "orderId" = ${order.id}
  `;
  if (!pickup || pickup.consumedAt) return "stale";

  if (operation === "uncollected") {
    if (!pickup.expired) return "too-early";
    await setStatus(database, order.id, "UNCOLLECTED", operation, input);
  } else if (operation === "reissue") {
    if (!pickup.expired && pickup.attempts < pickupMaxAttempts) return "too-early";
    await issuePickup(database, order.id, pickup.codeHash);
    await audit(database, "order.pickup-code-reissued", order.id, {});
    return "saved";
  } else {
    if (order.paymentStatus !== "PAID") return "unpaid";
    if (pickup.expired) return "expired";
    if (pickup.attempts >= pickupMaxAttempts) return "locked";
    if (!matchesPickupCode(order.id, input, pickup.codeHash)) {
      await tx`UPDATE ${tx(schema)}."PickupCredential" SET "attempts" = "attempts" + 1 WHERE "orderId" = ${order.id}`;
      return pickup.attempts + 1 >= pickupMaxAttempts ? "locked" : "incorrect";
    }
    await setStatus(database, order.id, "COLLECTED", operation);
  }

  await tx`
    UPDATE ${tx(schema)}."PickupCredential"
    SET "consumedAt" = now(), "codeCipher" = '', "codeHash" = ''
    WHERE "orderId" = ${order.id}
  `;
  return "saved";
}
