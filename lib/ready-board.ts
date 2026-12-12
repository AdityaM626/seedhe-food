import { getDatabase } from "@/lib/database";
import { hashToken } from "@/lib/auth-crypto";

export async function readyBoard(slug: string) {
  const { sql, schema } = getDatabase();
  const [row] = await sql<{ references: string[] }[]>`
    SELECT ARRAY(
      SELECT o."reference" FROM ${sql(schema)}."Order" AS o
      WHERE o."canteenId" = c."id" AND o."status" = 'READY'
      ORDER BY o."createdAt", o."reference"
    ) AS "references"
    FROM ${sql(schema)}."Canteen" AS c WHERE c."slug" = ${slug}
  `;
  return row && { references: row.references, version: hashToken(row.references.join(",")) };
}
