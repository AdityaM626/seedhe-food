"use server";

import { randomUUID } from "node:crypto";
import { notFound, redirect } from "next/navigation";
import { audit, formText, validSlug, withAdmin, type AdminDatabase } from "@/lib/admin-access";

class InvalidInput extends Error {}

async function requireCanteenCapacity({ tx, schema }: AdminDatabase, existingId = "") {
  await tx`SELECT pg_advisory_xact_lock(hashtext(${schema + ":seedhefood-active-canteens"}))`;
  const [row] = await tx<{ total: number }[]>`
    SELECT count(*)::int AS total FROM ${tx(schema)}."Canteen"
    WHERE "deactivatedAt" IS NULL AND "id" <> ${existingId}
  `;
  if (row.total >= 5) throw new InvalidInput();
}

export async function managePlatform(form: FormData) {
  let status = "saved";
  try {
    await withAdmin(null, async (database) => {
      const { tx, schema } = database;
      const operation = formText(form, "operation");
      const id = formText(form, "id");

      switch (operation) {
        case "create-canteen": {
          const name = formText(form, "name");
          const slug = formText(form, "slug");
          if (!name || name.length > 100 || !validSlug(slug)) throw new InvalidInput();
          await requireCanteenCapacity(database);
          const canteenId = randomUUID();
          await tx`INSERT INTO ${tx(schema)}."Canteen" ("id", "name", "slug") VALUES (${canteenId}, ${name}, ${slug})`;
          return audit(database, "canteen.created", canteenId, { name, slug });
        }
        case "deactivate":
        case "reactivate": {
          if (operation === "reactivate") await requireCanteenCapacity(database, id);
          const result = operation === "deactivate"
            ? await tx`UPDATE ${tx(schema)}."Canteen" SET "deactivatedAt" = now() WHERE "id" = ${id} RETURNING "id"`
            : await tx`UPDATE ${tx(schema)}."Canteen" SET "deactivatedAt" = NULL WHERE "id" = ${id} RETURNING "id"`;
          if (!result.length) notFound();
          return audit(database, "canteen." + operation, id, {});
        }
        case "assign": {
          const canteenId = formText(form, "canteenId") || null;
          const [user] = await tx<{ canteenId: string | null }[]>`
            SELECT "canteenId" FROM ${tx(schema)}."User"
            WHERE "id" = ${id} AND "role" <> 'SUPER_ADMIN' AND "verifiedAt" IS NOT NULL
            FOR UPDATE
          `;
          if (!user) notFound();
          if (canteenId) {
            const [destination] = await tx`
              SELECT 1 FROM ${tx(schema)}."Canteen"
              WHERE "id" = ${canteenId} AND "deactivatedAt" IS NULL FOR SHARE
            `;
            if (!destination) throw new InvalidInput();
          }
          await tx`UPDATE ${tx(schema)}."User"
            SET "canteenId" = ${canteenId}, "role" = ${canteenId ? "CANTEEN_ADMIN" : "CUSTOMER"} WHERE "id" = ${id}`;
          return audit(database, "user.assignment-changed", id, { previousCanteenId: user.canteenId, canteenId });
        }
        case "suspend":
        case "restore": {
          const suspended = operation === "suspend";
          const result = await tx`
            UPDATE ${tx(schema)}."User"
            SET "suspendedAt" = CASE WHEN ${suspended} THEN now() ELSE NULL END
            WHERE "id" = ${id} AND "role" <> 'SUPER_ADMIN' RETURNING "id"
          `;
          if (!result.length) notFound();
          if (suspended) await tx`DELETE FROM ${tx(schema)}."Session" WHERE "userId" = ${id}`;
          return audit(database, "user." + operation, id, {});
        }
        default: throw new InvalidInput();
      }
    });
  } catch (error) {
    if (error instanceof InvalidInput) status = "invalid";
    else if (error instanceof Error && "code" in error && error.code === "23505") status = "duplicate";
    else throw error;
  }
  redirect("/admin?status=" + status);
}
