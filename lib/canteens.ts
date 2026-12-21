import type { AdminDatabase } from "@/lib/admin-access";
import { getDatabase } from "@/lib/database";
import type { CanteenStatus } from "@/generated/prisma/enums";

type Canteen = {
  minutes: number;
  id: string;
  name: string;
  slug: string;
  status: CanteenStatus;
};

type MenuItem = {
  id: string;
  name: string;
  pricePaise: number;
  soldOut: boolean;
};

type MenuCategory = {
  slug: string;
  name: string;
  items: MenuItem[];
};

type MenuRow = {
  slug: string;
  name: string;
  itemId: string;
  itemName: string;
  pricePaise: number;
  soldOut: boolean;
};

export const canteenStatusLabel: Record<CanteenStatus, string> = {
  OPEN: "Open",
  CLOSED: "Closed",
  PAUSED: "Ordering paused",
};

export function effectiveStatus() {
  const { sql, schema } = getDatabase();
  return sql`CASE
    WHEN c."status" <> 'OPEN' OR NOT c."usesWeeklyHours" THEN c."status"
    WHEN EXISTS (
      SELECT 1 FROM ${sql(schema)}."CanteenHour" AS hours
      WHERE hours."canteenId" = c."id"
        AND hours."weekday" = extract(dow FROM statement_timestamp() AT TIME ZONE 'Asia/Kolkata')
        AND hours."opensMinute" <= (
          extract(hour FROM statement_timestamp() AT TIME ZONE 'Asia/Kolkata') * 60 +
          extract(minute FROM statement_timestamp() AT TIME ZONE 'Asia/Kolkata')
        )
        AND hours."closesMinute" > (
          extract(hour FROM statement_timestamp() AT TIME ZONE 'Asia/Kolkata') * 60 +
          extract(minute FROM statement_timestamp() AT TIME ZONE 'Asia/Kolkata')
        )
    ) THEN c."status"
    ELSE 'CLOSED'
  END`;
}

export async function listCanteens() {
  const { sql, schema } = getDatabase();
  return sql<Canteen[]>`
    SELECT c."id", c."name", c."slug", ${prepMinutes()} AS minutes, ${effectiveStatus()} AS "status"
    FROM ${sql(schema)}."Canteen" AS c
    WHERE c."deactivatedAt" IS NULL
    ORDER BY "name", "id"
  `;
}

export async function getCanteenMenu(slug: string) {
  const { sql, schema } = getDatabase();
  const [canteen] = await sql<Canteen[]>`
    SELECT c."id", c."name", c."slug", ${prepMinutes()} AS minutes, ${effectiveStatus()} AS "status"
    FROM ${sql(schema)}."Canteen" AS c
    WHERE c."slug" = ${slug} AND c."deactivatedAt" IS NULL
  `;
  if (!canteen) return null;

  const rows = await sql<MenuRow[]>`
    SELECT category."slug", category."name", item."id" AS "itemId",
           item."name" AS "itemName", item."pricePaise", item."soldOut"
    FROM ${sql(schema)}."MenuCategory" AS category
    JOIN ${sql(schema)}."MenuItem" AS item ON item."categoryId" = category."id"
    WHERE category."canteenId" = ${canteen.id} AND NOT item."archived"
    ORDER BY category."position", category."slug", item."position", item."name", item."id"
  `;

  const categories = new Map<string, MenuCategory>();
  for (const row of rows) {
    const category = categories.get(row.slug) ?? { slug: row.slug, name: row.name, items: [] };
    category.items.push({ id: row.itemId, name: row.itemName, pricePaise: row.pricePaise, soldOut: row.soldOut });
    categories.set(row.slug, category);
  }

  return { canteen, categories: [...categories.values()] };
}

// Allow five minutes for a fresh order and two per order ahead of it.
export function prepMinutes() {
  const { sql, schema } = getDatabase();
  return sql`(SELECT 5 + 2 * count(*)::int FROM ${sql(schema)}."Order" o
    WHERE o."canteenId" = c."id" AND o."status" IN ('PENDING_APPROVAL','CONFIRMED','PREPARING')
      AND (o."pickupAt" IS NULL OR o."pickupAt" <= statement_timestamp() + interval '15 minutes'
           OR o."status" = 'PREPARING'))`;
}

// Called again under the canteen lock before placing an order.
export async function pickupSlots({ tx, schema }: AdminDatabase, canteenId: string) {
  const rows = await tx<{ start: Date }[]>`
    SELECT slot AS start FROM ${tx(schema)}."Canteen" c
    CROSS JOIN generate_series(
      to_timestamp(ceil(extract(epoch FROM statement_timestamp()) / 900) * 900),
      statement_timestamp() + interval '3 hours', interval '15 minutes'
    ) AS slot
    WHERE c."id" = ${canteenId} AND ${effectiveStatus()} = 'OPEN'
      AND slot >= statement_timestamp() + greatest(10, ${prepMinutes()} + 5) * interval '1 minute'
      AND (slot AT TIME ZONE 'Asia/Kolkata')::date = (statement_timestamp() AT TIME ZONE 'Asia/Kolkata')::date
      AND (NOT c."usesWeeklyHours" OR EXISTS (
        SELECT 1 FROM ${tx(schema)}."CanteenHour" h WHERE h."canteenId" = c."id"
          AND h."weekday" = extract(dow FROM slot AT TIME ZONE 'Asia/Kolkata')
          AND extract(hour FROM slot AT TIME ZONE 'Asia/Kolkata') * 60
            + extract(minute FROM slot AT TIME ZONE 'Asia/Kolkata') BETWEEN h."opensMinute" AND h."closesMinute" - 1
      ))
      AND (SELECT count(*) FROM ${tx(schema)}."Order" o
        WHERE o."canteenId" = c."id" AND o."pickupAt" = slot
          AND o."status" IN ('AWAITING_PAYMENT','PENDING_APPROVAL','CONFIRMED','PREPARING','READY'))
        < greatest(1, c."orderCapacity" / 4)
    ORDER BY slot
  `;
  return rows.map(row => row.start.toISOString());
}
