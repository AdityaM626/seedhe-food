import Link from "next/link";
import { Card } from "@/components/ui/card";
import { withCustomer } from "@/lib/checkout";
import { formatPaise } from "@/lib/order-display";
import { setFavorite } from "./actions";

export default async function FavouritesPage() {
  const items = await withCustomer(({ tx, schema, actorId }) => tx<{
    id: string; name: string; canteen: string; slug: string; pricePaise: number; unavailable: boolean; menuHidden: boolean;
  }[]>`
    SELECT i."id", i."name", c."name" AS "canteen", c."slug", i."pricePaise",
      i."soldOut" OR i."archived" OR c."deactivatedAt" IS NOT NULL AS "unavailable",
      c."deactivatedAt" IS NOT NULL AS "menuHidden"
    FROM ${tx(schema)}."Favorite" AS f JOIN ${tx(schema)}."MenuItem" AS i ON i."id" = f."menuItemId"
    JOIN ${tx(schema)}."MenuCategory" AS g ON g."id" = i."categoryId"
    JOIN ${tx(schema)}."Canteen" AS c ON c."id" = g."canteenId"
    WHERE f."userId" = ${actorId} ORDER BY f."createdAt" DESC, i."id"
  `);
  return (
    <main id="main-content" tabIndex={-1} className="mx-auto max-w-3xl space-y-5 px-5 py-10">
      <Link href="/canteens" className="font-semibold text-primary">Browse canteens</Link>
      <h1 className="text-4xl font-bold">Favourites</h1>
      {!items.length && <p className="text-muted-foreground">Save items from canteen menus to find them here.</p>}
      <ul className="space-y-3">
        {items.map((item) => (
          <li key={item.id}>
            <Card className="space-y-2 p-5">
              <h2 className="text-xl font-semibold">{item.name}</h2>
              <p>{item.canteen} · {item.unavailable ? "Unavailable" : formatPaise(item.pricePaise)}</p>
              {!item.menuHidden && <Link href={`/canteens/${item.slug}`} className="font-semibold text-primary">View menu</Link>}
              <form action={setFavorite.bind(null, "")}>
                <input type="hidden" name="itemId" value={item.id} />
                <button name="operation" value="remove" className="cursor-pointer text-primary">Remove from favourites</button>
              </form>
            </Card>
          </li>
        ))}
      </ul>
    </main>
  );
}
