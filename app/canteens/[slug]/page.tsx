import { WaitTime } from "@/components/wait-time";
import { budgetLimit, menuPicks } from "@/lib/menu-picks";
import Link from "next/link";
import { PendingButton } from "@/components/pending-button";
import { setFavorite } from "@/app/favorites/actions";
import { withCustomer } from "@/lib/checkout";
import { addToCart } from "@/app/cart/actions";
import { currentAccount } from "@/lib/access";
import { notFound } from "next/navigation";
import { Card } from "@/components/ui/card";
import { canteenStatusLabel, getCanteenMenu } from "@/lib/canteens";

export const dynamic = "force-dynamic";

const price = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" });

export default async function CanteenMenu({ params, searchParams }: PageProps<"/canteens/[slug]">) {
  const { slug } = await params;
  const result = await getCanteenMenu(slug);
  if (!result) notFound();

  const { canteen, categories } = result;
  const account = await currentAccount();
  const { favorites, history } = account?.role === "CUSTOMER" ? await withCustomer(async ({ tx, schema, actorId }) => {
    const rows = await tx<{ menuItemId: string }[]>`
      SELECT f."menuItemId" FROM ${tx(schema)}."Favorite" AS f
      JOIN ${tx(schema)}."MenuItem" AS i ON i."id" = f."menuItemId"
      JOIN ${tx(schema)}."MenuCategory" AS c ON c."id" = i."categoryId"
      WHERE f."userId" = ${actorId} AND c."canteenId" = ${canteen.id}
    `;
    const orders = await tx<{ menuItemId: string; count: number }[]>`
      SELECT i."menuItemId", count(*)::int AS count
      FROM ${tx(schema)}."Order" o JOIN ${tx(schema)}."OrderItem" i ON i."orderId" = o."id"
      WHERE o."customerId" = ${actorId} AND o."canteenId" = ${canteen.id} AND o."status" = 'COLLECTED'
      GROUP BY i."menuItemId"
    `;
    return {
      favorites: new Set(rows.map(row => row.menuItemId)),
      history: new Map(orders.map(row => [row.menuItemId, row.count])),
    };
  }) : { favorites: new Set<string>(), history: new Map<string, number>() };
  const favorite = setFavorite.bind(null, canteen.slug);
  const filters = await searchParams;
  const query = typeof filters.q === "string" ? filters.q.trim().slice(0, 100) : "";
  const category = categories.find(({ slug }) => slug === filters.category)?.slug ?? "";
  const budget = budgetLimit(filters.budget);
  const search = query.toLocaleLowerCase("en-IN");
  const matches = categories
    .filter(({ slug }) => !category || slug === category)
    .map((group) => ({
      ...group,
      items: group.items.filter(({ name, pricePaise, soldOut }) => (!budget || (!soldOut && pricePaise <= budget)) && name.toLocaleLowerCase("en-IN").includes(search)),
    }))
    .filter(({ items }) => items.length > 0);

  const visible = matches.flatMap(group => group.items);
  const picks = menuPicks(visible, favorites, history);

  return (
    <main id="main-content" tabIndex={-1} className="sf-page">
      <Link href="/canteens" className="sf-back"><span aria-hidden="true">←</span> Back to canteens</Link>
      <header className="sf-hero sf-enter mt-4 flex flex-wrap items-end justify-between gap-5">
        <div>
          <p className="sf-status" data-status={canteen.status}>{canteenStatusLabel[canteen.status]}</p>
          <h1 className="mt-3 text-4xl font-bold tracking-tight sm:text-5xl">{canteen.name} menu</h1>
          {canteen.status === "OPEN" && <WaitTime slug={canteen.slug} initial={canteen.minutes} />}
        </div>
        {account?.role === "CUSTOMER" && (
          <Link href="/cart" className="sf-primary">Your cart <span className="sf-arrow" aria-hidden="true">→</span></Link>
        )}
        {!account && canteen.status === "OPEN" && <Link href="/account/sign-in" className="sf-primary">Sign in to order</Link>}
      </header>
      <nav aria-label="Menu navigation" className="mt-2 flex flex-wrap gap-x-5 font-semibold text-primary">
        <Link className="sf-back" href={`/canteens/${slug}/ready`}>Ready board</Link>
        <Link className="sf-back" href={`/canteens/${slug}/reviews`}>Reviews</Link>
        {account?.role === "CUSTOMER" && <Link className="sf-back" href="/favorites">Favourites</Link>}
      </nav>
      {categories.length > 0 && (
        <form className="mt-4 grid items-end gap-4 rounded-2xl border border-border bg-card/50 p-4 sm:p-5 lg:grid-cols-[2fr_1fr_1fr_auto]">
          <label className="grid gap-2">
            Search menu
            <input
              type="search"
              name="q"
              defaultValue={query}
              maxLength={100}
              placeholder="Search by item name"
              className="min-h-11 min-w-0 rounded-lg border border-border bg-card px-3 py-2"
            />
          </label>
          <label className="grid gap-2">
            Category
            <select name="category" defaultValue={category} className="min-h-11 rounded-lg border border-border bg-card px-3 py-2">
              <option value="">All categories</option>
              {categories.map(({ slug, name }) => <option key={slug} value={slug}>{name}</option>)}
            </select>
          </label>
          <label className="grid gap-2">
            Budget per item
            <select name="budget" defaultValue={budget ? budget / 100 : ""} className="min-h-11 rounded-lg border border-border bg-card px-3">
              <option value="">Any price</option>
              {[50, 100, 150].map(limit => <option key={limit} value={limit}>Up to ₹{limit}</option>)}
            </select>
          </label>
          <button type="submit" className="sf-secondary">
            Apply filters
          </button>
          {(query || category || budget) && <Link href={`/canteens/${slug}`} className="w-fit text-sm font-semibold text-primary lg:col-span-full">Clear filters</Link>}
        </form>
      )}
      {picks.length > 0 && (
        <section className="mt-6 rounded-2xl border border-primary/20 bg-primary/5 p-5">
          <h2 className="text-xl font-semibold">Picked for you</h2>
          <div className="mt-3 flex flex-wrap gap-3">
            {picks.map(id => {
              const item = visible.find(dish => dish.id === id)!;
              return (
                <a key={id} href={`#dish-${id}`} className="rounded-xl border bg-card px-4 py-3 hover:border-primary">
                  <strong>{item.name} · {price.format(item.pricePaise / 100)}</strong>
                  <span className="block text-sm text-muted-foreground">{favorites.has(id) ? "Your favourite" : "Ordered before"}</span>
                </a>
              );
            })}
          </div>
        </section>
      )}
      {matches.length > 1 && (
        <nav aria-label="Jump to category" className="mt-5 flex flex-wrap gap-2">
          {matches.map(({ slug, name }) => (
            <a key={slug} href={`#category-${slug}`} className="sf-secondary text-sm">{name}</a>
          ))}
        </nav>
      )}
      {matches.length === 0 && (
        <Card className="mt-6 p-6">
          <p>{categories.length === 0 ? "This canteen has no menu items yet." : "No menu items match your filters."}</p>
        </Card>
      )}
      {matches.map(({ slug, name, items }) => (
        <section key={slug} aria-labelledby={`category-${slug}`} className="sf-enter mt-8">
          <h2 id={`category-${slug}`} className="scroll-mt-5 text-2xl font-semibold">{name}</h2>
          <ul className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {items.map((item) => (
              <li key={item.id} id={`dish-${item.id}`} className="scroll-mt-6 target:ring-2 target:ring-primary rounded-xl">
                <Card className="flex h-full flex-col p-5">
                  <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                    <h3 className="text-lg font-semibold">{item.name}</h3>
                    <p className="font-semibold text-primary tabular-nums">{price.format(item.pricePaise / 100)}</p>
                  </div>
                  {item.soldOut && <p className="sf-status mb-3" data-status="PAUSED">Sold out</p>}
                  <div className="mt-auto flex flex-wrap items-start gap-2">
                    {!item.soldOut && canteen.status === "OPEN" && account?.role === "CUSTOMER" && (
                      <form action={addToCart}>
                        <input type="hidden" name="itemId" value={item.id} />
                        <PendingButton className="sf-primary disabled:opacity-75" aria-label={`Add ${item.name} to cart`} pendingLabel="Adding…">Add to cart</PendingButton>
                      </form>
                    )}
                    {account?.role === "CUSTOMER" && (
                      <form action={favorite}>
                        <input type="hidden" name="itemId" value={item.id} />
                        <PendingButton className="sf-secondary text-sm disabled:opacity-75" name="operation" value={favorites.has(item.id) ? "remove" : "save"} pendingLabel="Updating…">
                          {favorites.has(item.id) ? "Remove favourite" : "Save to favourites"}
                        </PendingButton>
                      </form>
                    )}
                  </div>
                </Card>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </main>
  );
}
