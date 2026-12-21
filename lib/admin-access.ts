import type { TransactionSql } from "postgres";
import { notFound, redirect } from "next/navigation";
import { cookies } from "next/headers";
import { randomUUID } from "node:crypto";
import { getDatabase } from "@/lib/database";
import { sessionCookie } from "@/lib/identity";
import { hashToken } from "@/lib/auth-crypto";

export type AdminDatabase = {
  tx: TransactionSql;
  schema: string;
  actorId: string;
  canteenId: string | null;
};

export async function withRole<T>(
  role: "CUSTOMER" | "CANTEEN_ADMIN" | "SUPER_ADMIN",
  canteenSlug: string | null,
  operation: (database: AdminDatabase) => Promise<T>,
  { includeInactiveCanteen = false, readOnly = false } = {},
) {
  const value = (await cookies()).get(sessionCookie)?.value;
  if (!value || !/^[a-f0-9]{64}$/.test(value)) redirect("/account/sign-in");
  const { sql, schema } = getDatabase();
  return sql.begin(readOnly ? "isolation level repeatable read read only" : "", async (tx) => {
    const [actor] = await tx<{ id: string; canteenId: string | null }[]>`
      SELECT u."id", u."canteenId"
      FROM ${tx(schema)}."Session" AS s
      JOIN ${tx(schema)}."User" AS u ON s."userId" = u."id"
      WHERE s."tokenHash" = ${hashToken(value)} AND s."expiresAt" > now()
        AND (u."role" = 'CUSTOMER' OR u."verifiedAt" IS NOT NULL) AND u."suspendedAt" IS NULL
        AND u."role" = ${role}
      ${readOnly ? tx`` : tx`FOR UPDATE OF u`}
    `;
    if (!actor) notFound();
    if (canteenSlug !== null) {
      const [canteen] = await tx`
        SELECT 1 FROM ${tx(schema)}."Canteen"
        WHERE "id" = ${actor.canteenId} AND "slug" = ${canteenSlug} AND (${includeInactiveCanteen} OR "deactivatedAt" IS NULL)
        ${readOnly ? tx`` : tx`FOR UPDATE`}
      `;
      if (!canteen) notFound();
    }
    return operation({ tx, schema, actorId: actor.id, canteenId: actor.canteenId });
  });
}

export function withAdmin<T>(canteenSlug: string | null, operation: (database: AdminDatabase) => Promise<T>) {
  return withRole(canteenSlug === null ? "SUPER_ADMIN" : "CANTEEN_ADMIN", canteenSlug, operation);
}

export function withStaffOrders<T>(slug: string, operation: (database: AdminDatabase) => Promise<T>) {
  return withRole("CANTEEN_ADMIN", slug, operation, { includeInactiveCanteen: true });
}

export async function audit(
  { tx, schema, actorId }: AdminDatabase,
  action: string,
  targetId: string,
  changes: Record<string, string | number | boolean | string[] | null>,
) {
  await tx`
    INSERT INTO ${tx(schema)}."AuditEvent" ("id", "actorId", "action", "targetId", "changes")
    VALUES (${randomUUID()}, ${actorId}, ${action}, ${targetId}, ${tx.json(changes)})
  `;
}

export function formText(form: FormData, key: string) {
  const value = form.get(key);
  return typeof value === "string" ? value.trim() : "";
}

export function validSlug(value: string) {
  return value.length <= 64 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);
}
