import type { AdminDatabase } from "@/lib/admin-access";

export async function kitchenVersion({ tx, schema, canteenId }: AdminDatabase) {
  const [row] = await tx<{ version: string }[]>`
    SELECT md5(c."status"::text || coalesce((
      SELECT string_agg(concat_ws(':', o."reference", o."status", o."paymentStatus",
        p."issuedAt", p."expiresAt" <= statement_timestamp(), p."attempts"), ',' ORDER BY o."reference")
      FROM ${tx(schema)}."Order" AS o
      LEFT JOIN ${tx(schema)}."PickupCredential" AS p ON p."orderId" = o."id"
      WHERE o."canteenId" = c."id" AND (
        o."status" IN ('PENDING_APPROVAL', 'CONFIRMED', 'PREPARING', 'READY')
        OR o."createdAt" >= statement_timestamp() - interval '24 hours'
      )
    ), '')) AS "version"
    FROM ${tx(schema)}."Canteen" AS c WHERE c."id" = ${canteenId}
  `;
  return row.version;
}

export async function customerOrderVersion({ tx, schema, actorId }: AdminDatabase, reference: string) {
  const [row] = await tx<{ version: string }[]>`
    SELECT md5(concat_ws(':', o."status", o."paymentStatus", p."issuedAt",
      p."expiresAt" <= statement_timestamp(), p."attempts" >= 5, a."providerOrderId", a."lastFailureAt",
      (SELECT string_agg(concat_ws(':', r."id", r."status"), ',' ORDER BY r."id")
       FROM ${tx(schema)}."Refund" AS r JOIN ${tx(schema)}."PaymentCapture" AS c ON c."id" = r."captureId"
       WHERE c."orderId" = o."id"))) AS "version"
    FROM ${tx(schema)}."Order" AS o LEFT JOIN ${tx(schema)}."PickupCredential" AS p ON p."orderId" = o."id"
    LEFT JOIN ${tx(schema)}."PaymentAttempt" AS a ON a."orderId" = o."id"
    WHERE o."reference" = ${reference} AND o."customerId" = ${actorId}
  `;
  return row?.version;
}
