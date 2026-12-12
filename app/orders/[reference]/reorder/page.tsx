import Link from "next/link";
import { buttonClass } from "@/components/admin-controls";
import { Card } from "@/components/ui/card";
import { previewOrderAgain } from "@/lib/checkout";
import { formatPaise } from "@/lib/order-display";
import { reorder } from "./actions";

export default async function ReorderPage({ params, searchParams }: PageProps<"/orders/[reference]/reorder">) {
  const { reference } = await params;
  const { status } = await searchParams;
  const { order, items, revision, hasCart, open } = await previewOrderAgain(reference);
  const canReorder = open && items.some(({ available }) => available);

  return (
    <main id="main-content" tabIndex={-1} className="mx-auto max-w-3xl space-y-5 px-5 py-10">
      <Link className="font-semibold text-primary" href={`/orders/${reference}`}>Back to order</Link>
      <h1 className="text-4xl font-bold">Order again</h1>
      <Card className="space-y-4 p-5">
        <h2 className="text-2xl font-semibold">{order.name}</h2>
        <ul className="space-y-2">
          {items.map((item) => (
            <li key={item.id}>
              {item.quantity} × {item.name} · {item.available && item.pricePaise !== null ? formatPaise(item.pricePaise) + " each" : "Unavailable"}
              {item.available && item.pricePaise !== item.originalPrice && <span className="text-muted-foreground"> (was {formatPaise(item.originalPrice)})</span>}
            </li>
          ))}
        </ul>
        {status === "stale" && <p role="status">Your cart changed. Review it before replacing anything.</p>}
        {!open && <p>The canteen is closed or paused. Your current cart is saved.</p>}
        {open && !items.some(({ available }) => available) && <p>None of the original items are available. Your current cart is saved.</p>}
        {canReorder && (
          <form action={reorder.bind(null, reference)} className="space-y-3">
            <input type="hidden" name="revision" value={revision} />
            <p>{hasCart ? "This replaces your current cart with the available items listed above." : "Only available items will be added to your cart."}</p>
            <button className={buttonClass}>{hasCart ? "Replace cart with available items" : "Add available items to cart"}</button>
          </form>
        )}
      </Card>
    </main>
  );
}
