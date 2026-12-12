import Link from "next/link";
import { signOut } from "@/app/account/actions";
import { AdminFeedback, AdminInput, buttonClass, fieldClass } from "@/components/admin-controls";
import { Card } from "@/components/ui/card";
import { withAdmin } from "@/lib/admin-access";
import { updateCatalog } from "./actions";

type Category = { id: string; name: string; slug: string; position: number };
type Item = Category & { categoryId: string; pricePaise: number; soldOut: boolean; archived: boolean };
type Hour = { weekday: number; opensMinute: number; closesMinute: number };

const days = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const slugPattern = "[a-z0-9]+(?:-[a-z0-9]+)*";

function timeValue(minutes: number) {
  return [Math.floor(minutes / 60), minutes % 60].map((value) => String(value).padStart(2, "0")).join(":");
}

function CategoryFields({ category }: { category?: Category }) {
  return (
    <>
      <input type="hidden" name="operation" value="category" />
      {category && <input type="hidden" name="id" value={category.id} />}
      <AdminInput label="Category name" name="name" required maxLength={100} defaultValue={category?.name} />
      <AdminInput label="Category URL key" name="slug" required maxLength={64} pattern={slugPattern} defaultValue={category?.slug} />
      <AdminInput label="Display order (lower numbers first)" name="position" type="number" min={0} max={9999} required defaultValue={category?.position ?? 0} />
    </>
  );
}

function ItemFields({ item, categories }: { item?: Item; categories: Category[] }) {
  return (
    <>
      <input type="hidden" name="operation" value="item" />
      {item && <input type="hidden" name="id" value={item.id} />}
      <AdminInput label="Item name" name="name" required maxLength={100} defaultValue={item?.name} />
      <AdminInput label="Item URL key" name="slug" required maxLength={64} pattern={slugPattern} defaultValue={item?.slug} />
      <label className="grid gap-1">
        Category
        <select name="categoryId" className={fieldClass} required defaultValue={item?.categoryId}>
          {categories.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
        </select>
      </label>
      <AdminInput label="Price (INR)" name="price" inputMode="decimal" required defaultValue={item && (item.pricePaise / 100).toFixed(2)} />
      <AdminInput label="Display order (lower numbers first)" name="position" type="number" min={0} max={9999} required defaultValue={item?.position ?? 0} />
    </>
  );
}

export default async function CanteenDashboard({ params, searchParams }: PageProps<"/staff/[slug]">) {
  const { slug } = await params;
  const { status } = await searchParams;
  const { canteen, categories, items, hours } = await withAdmin(slug, async ({ tx, schema, canteenId }) => {
    const [canteen] = await tx<{ name: string; status: string; usesWeeklyHours: boolean; autoAccept: boolean; orderCapacity: number; autoAcceptMaxItems: number; autoAcceptMaxPaise: number }[]>`
      SELECT "name", "status", "usesWeeklyHours", "autoAccept", "orderCapacity", "autoAcceptMaxItems", "autoAcceptMaxPaise" FROM ${tx(schema)}."Canteen" WHERE "id" = ${canteenId}
    `;
    const categories = await tx<Category[]>`
      SELECT "id", "name", "slug", "position" FROM ${tx(schema)}."MenuCategory"
      WHERE "canteenId" = ${canteenId} ORDER BY "position", "name"
    `;
    const items = await tx<Item[]>`
      SELECT i."id", i."name", i."slug", i."position", i."pricePaise", i."soldOut", i."archived", i."categoryId"
      FROM ${tx(schema)}."MenuItem" AS i JOIN ${tx(schema)}."MenuCategory" AS c ON i."categoryId" = c."id"
      WHERE c."canteenId" = ${canteenId} ORDER BY c."position", c."name", i."position", i."name"
    `;
    const hours = await tx<Hour[]>`SELECT "weekday", "opensMinute", "closesMinute" FROM ${tx(schema)}."CanteenHour" WHERE "canteenId" = ${canteenId}`;
    return { canteen, categories, items, hours };
  });
  const update = updateCatalog.bind(null, slug);
  const activeItems = items.filter((item) => !item.archived);

  return (
    <main id="main-content" tabIndex={-1} className="mx-auto max-w-5xl space-y-8 px-5 py-10">
      <header>
        <h1 className="text-4xl font-bold">{canteen.name} staff dashboard</h1>
        <div className="mt-4 flex flex-wrap gap-5">
          <Link className="text-primary underline" href={`/canteens/${slug}`}>View public menu</Link>
          <Link className="text-primary underline" href={`/staff/${slug}/orders`}>Kitchen board</Link>
          <Link className="text-primary underline" href="/reports">Reports</Link>
          <form action={signOut}><button className="cursor-pointer text-primary underline">Sign out</button></form>
        </div>
        <AdminFeedback status={status} />
      </header>

      <section className="space-y-4">
        <h2 className="text-2xl font-semibold">Canteen hours and pause</h2>
        <Card className="space-y-5 p-5">
          <form action={update} className="flex flex-wrap items-center gap-4">
            <p>{canteen.status === "PAUSED" ? "Ordering is paused." : "Ordering is not paused."}</p>
            <button name="operation" value={canteen.status === "PAUSED" ? "resume" : "pause"} className={buttonClass}>
              {canteen.status === "PAUSED" ? "Resume ordering" : "Pause ordering"}
            </button>
          </form>
          <form action={update} className="grid gap-4">
            <input type="hidden" name="operation" value="hours" />
            <label className="flex items-center gap-2"><input name="usesWeeklyHours" type="checkbox" defaultChecked={canteen.usesWeeklyHours} /> Apply weekly hours</label>
            <p className="text-sm text-muted-foreground">Enter one same-day window in IST. Leave both times blank for a closed day.</p>
            <div className="grid gap-4 sm:grid-cols-2">
              {days.map((day, weekday) => {
                const window = hours.find((entry) => entry.weekday === weekday);
                return (
                  <fieldset key={day} className="rounded-lg border border-border px-3 pb-3">
                    <legend className="px-1">{day}</legend>
                    <div className="grid grid-cols-2 gap-2">
                      <AdminInput label="Opens" name={`opens-${weekday}`} type="time" defaultValue={window && timeValue(window.opensMinute)} />
                      <AdminInput label="Closes" name={`closes-${weekday}`} type="time" defaultValue={window && timeValue(window.closesMinute)} />
                    </div>
                  </fieldset>
                );
              })}
            </div>
            <button className={buttonClass}>Save weekly hours</button>
          </form>
        </Card>
      </section>

      <section className="space-y-4">
        <h2 className="text-2xl font-semibold">Order acceptance</h2>
        <Card className="p-5">
          <form action={update} className="grid gap-4 sm:grid-cols-2">
            <input type="hidden" name="operation" value="order-policy" />
            <label className="flex items-center gap-2 sm:col-span-2"><input type="checkbox" name="autoAccept" defaultChecked={canteen.autoAccept} /> Automatically accept eligible cash orders</label>
            <AdminInput label="Active queue limit" name="orderCapacity" type="number" min={1} max={200} defaultValue={canteen.orderCapacity} required />
            <AdminInput label="Automatic acceptance item limit" name="autoAcceptMaxItems" type="number" min={1} max={30} defaultValue={canteen.autoAcceptMaxItems} required />
            <AdminInput label="Automatic acceptance subtotal limit (INR)" name="autoAcceptMaxRupees" type="number" min={1} max={10000000} defaultValue={canteen.autoAcceptMaxPaise / 100} required />
            <button className={buttonClass}>Save acceptance settings</button>
          </form>
        </Card>
      </section>

      <section className="space-y-4">
        <h2 className="text-2xl font-semibold">Menu categories</h2>
        <p className="text-sm text-muted-foreground">Lower numbers appear first. Items with the same number are listed alphabetically.</p>
        <Card className="space-y-4 p-5">
          {[...categories, undefined].map((category) => (
            <details className="sf-editor" key={category?.id ?? "new"}>
              <summary className="cursor-pointer font-semibold text-primary">{category ? `Edit ${category.name}` : "Add category"}</summary>
              <form action={update} className="mt-3 grid gap-3">
                <CategoryFields category={category} />
                <button className={buttonClass}>{category ? "Save category" : "Create category"}</button>
              </form>
            </details>
          ))}
        </Card>
      </section>

      <section className="space-y-4">
        <h2 className="text-2xl font-semibold">Menu items</h2>
        {categories.length === 0 ? <p className="text-muted-foreground">Add a category before adding menu items.</p> : (
          <Card className="space-y-4 p-5">
            {activeItems.length > 0 && (
              <form action={update} className="space-y-3">
                <fieldset className="space-y-2">
                  <legend className="font-semibold">Select items to change availability</legend>
                  {activeItems.map((item) => (
                    <label key={item.id} className="flex items-center gap-2">
                      <input name="itemId" type="checkbox" value={item.id} />
                      {item.name} · {item.soldOut ? "Sold out" : "Available"}
                    </label>
                  ))}
                </fieldset>
                <div className="flex flex-wrap gap-2">
                  <button name="operation" value="sold-out" className={buttonClass}>Mark sold out</button>
                  <button name="operation" value="available" className={buttonClass}>Mark available</button>
                  <button name="operation" value="archive" className="cursor-pointer rounded-lg border border-border px-4 py-2">Archive selected</button>
                </div>
              </form>
            )}
            {[...activeItems, undefined].map((item) => (
              <details className="sf-editor" key={item?.id ?? "new"}>
                <summary className="cursor-pointer font-semibold text-primary">{item ? `Edit ${item.name}` : "Add item"}</summary>
                <form action={update} className="mt-3 grid gap-3">
                  <ItemFields item={item} categories={categories} />
                  <button className={buttonClass}>{item ? "Save item" : "Create item"}</button>
                </form>
              </details>
            ))}
            {items.some(({ archived }) => archived) && (
              <details>
                <summary className="cursor-pointer text-muted-foreground">Archived items</summary>
                <ul className="mt-2 list-disc pl-5">{items.filter(({ archived }) => archived).map(({ id, name }) => <li key={id}>{name}</li>)}</ul>
              </details>
            )}
          </Card>
        )}
      </section>
    </main>
  );
}
