import Link from "next/link";
import { notFound } from "next/navigation";
import { buttonClass, fieldClass } from "@/components/admin-controls";
import { Card } from "@/components/ui/card";
import { withCustomer } from "@/lib/checkout";
import { submitReview } from "./actions";

function Rating({ name, label, optional = false }: { name: string; label: string; optional?: boolean }) {
  return (
    <label className="grid gap-1">
      {label}
      <select className={fieldClass} name={name} required={!optional} defaultValue="">
        <option value="">{optional ? "Skip this item" : "Select a rating"}</option>
        {[1, 2, 3, 4, 5].map((rating) => <option key={rating} value={rating}>{rating} out of 5</option>)}
      </select>
    </label>
  );
}

export default async function ReviewOrderPage({ params, searchParams }: PageProps<"/orders/[reference]/review">) {
  const { reference } = await params;
  const { status } = await searchParams;
  const { order, items } = await withCustomer(async ({ tx, schema, actorId }) => {
    const [order] = await tx<{ id: string; reviewed: boolean; slug: string }[]>`
      SELECT o."id", c."slug", r."id" IS NOT NULL AS "reviewed" FROM ${tx(schema)}."Order" AS o
      JOIN ${tx(schema)}."Canteen" AS c ON c."id" = o."canteenId"
      LEFT JOIN ${tx(schema)}."Review" AS r ON r."orderId" = o."id"
      WHERE o."reference" = ${reference} AND o."customerId" = ${actorId} AND o."status" = 'COLLECTED'
    `;
    if (!order) notFound();
    const items = await tx<{ id: string; name: string }[]>`SELECT "id", "name" FROM ${tx(schema)}."OrderItem" WHERE "orderId" = ${order.id} ORDER BY "name", "id"`;
    return { order, items };
  });

  return (
    <main id="main-content" tabIndex={-1} className="mx-auto max-w-3xl space-y-5 px-5 py-10">
      <Link className="font-semibold text-primary" href={`/orders/${reference}`}>Back to order</Link>
      <h1 className="text-4xl font-bold">Review your order</h1>
      {order.reviewed ? (
        <Card className="space-y-3 p-5">
          <p>{status === "saved" ? "Review submitted." : "This order already has a review."}</p>
          <Link className="font-semibold text-primary" href={`/canteens/${order.slug}/reviews`}>View canteen reviews</Link>
        </Card>
      ) : (
        <Card className="p-5">
          {status === "invalid" && <p className="mb-3" role="status">Choose a rating and enter a review up to 1,500 characters.</p>}
          <form action={submitReview.bind(null, reference)} className="grid gap-4">
            <Rating name="rating" label="Overall rating" />
            <label className="grid gap-1">Written review<textarea className={fieldClass} name="body" required maxLength={1500} rows={4} /></label>
            <label className="flex items-center gap-2"><input type="checkbox" name="anonymous" /> Hide my name on the public review</label>
            <fieldset className="grid gap-2">
              <legend>Rate items from this order (optional)</legend>
              {items.map((item) => <Rating key={item.id} name={`item-${item.id}`} label={item.name} optional />)}
            </fieldset>
            <button className={buttonClass}>Submit verified review</button>
          </form>
        </Card>
      )}
    </main>
  );
}
