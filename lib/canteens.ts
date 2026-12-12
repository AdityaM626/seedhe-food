import { getDatabase } from "@/lib/database";
import type { CanteenStatus } from "@/generated/prisma/enums";

type Canteen = {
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
    SELECT c."id", c."name", c."slug", ${effectiveStatus()} AS "status"
    FROM ${sql(schema)}."Canteen" AS c
    WHERE c."deactivatedAt" IS NULL
    ORDER BY "name", "id"
  `;
}

export async function getCanteenMenu(slug: string) {
  const { sql, schema } = getDatabase();
  const [canteen] = await sql<Canteen[]>`
    SELECT c."id", c."name", c."slug", ${effectiveStatus()} AS "status"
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
