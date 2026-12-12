import { randomUUID } from "node:crypto";
import type { TransactionSql } from "postgres";

export async function queueRefund(tx: TransactionSql, schema: string, captureId: string, amountPaise: number, reason: string) {
  await tx`
    INSERT INTO ${tx(schema)}."Refund" ("id", "captureId", "amountPaise", "reason")
    VALUES (${randomUUID()}, ${captureId}, ${amountPaise}, ${reason})
    ON CONFLICT ("captureId") DO NOTHING
  `;
}

export async function refundSettlement(tx: TransactionSql, schema: string, orderId: string, reason: string) {
  const [capture] = await tx<{ id: string; amountPaise: number }[]>`
    SELECT "id", "amountPaise" FROM ${tx(schema)}."PaymentCapture" WHERE "orderId" = ${orderId} AND "settlement"
  `;
  if (capture) await queueRefund(tx, schema, capture.id, capture.amountPaise, reason);
}
