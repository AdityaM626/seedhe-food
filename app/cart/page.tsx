import Link from "next/link";
import { PendingButton } from "@/components/pending-button";
import { AdminInput, buttonClass } from "@/components/admin-controls";
import { Card } from "@/components/ui/card";
import { cartView } from "@/lib/checkout";
import { activeProvider } from "@/lib/payment-provider";
import { formatPaise } from "@/lib/order-display";
import { changeCartContents, placeOrder } from "./actions";

const messages: Record<string, string> = {
  slot: "That pickup time is no longer available. Choose another time.",
  added: "Item added to cart.",
  stale: "Your cart or prices changed, or the quote expired. Review the current total before ordering.",
  unavailable: "An item is unavailable. Check your cart before ordering.",
  closed: "The canteen is closed or paused. Your cart is saved.",
  capacity: "The canteen’s order queue is full. Your cart is saved.",
  limit: "A cart holds up to 10 of each item and 30 items in total.",
  invalid: "Check the quantity and try again.",
  "payment-disabled": "Online test payment is currently unavailable.",
};

export default async function CartPage({ searchParams }: PageProps<"/cart">) {
  const { replace, status, skipped } = await searchParams;
  const replacementId = typeof replace === "string" ? replace : "";
  const { cart, slots, items, replacement, totalPaise, canCheckout, quoteKey } = await cartView(replacementId);
  const message = typeof status === "string" && Object.hasOwn(messages, status) ? messages[status] : null;
  const skippedItems = typeof skipped === "string" && /^\d{1,2}$/.test(skipped) ? Number(skipped) : 0;
  const online = activeProvider();
  const menu = cart ? `/canteens/${cart.canteenSlug}` : "/canteens";

  return (
    <main id="main-content" tabIndex={-1} className="mx-auto max-w-5xl space-y-6 px-5 py-10">
      <Link href={menu} className="sf-back"><span aria-hidden="true">←</span> Continue browsing</Link>
      <h1 className="sf-enter text-4xl font-bold">Your cart</h1>
      {message && <p role="status" className="sf-enter rounded-xl border border-border bg-card p-4">{message}</p>}
      {status === "reordered" && (
        <p role="status">Cart rebuilt at current prices.{skippedItems > 0 && ` Skipped ${skippedItems} unavailable item${skippedItems === 1 ? "" : "s"}.`}</p>
      )}
      {cart && replacement && (
        <dialog open aria-labelledby="replace-cart" className="static w-full space-y-4 rounded-xl border border-border bg-card p-5 text-card-foreground">
          <h2 id="replace-cart" className="text-xl font-semibold">Switch to {replacement.canteenName}?</h2>
          <p>This removes your {cart.canteenName} items and adds {replacement.name}.</p>
          <form action={changeCartContents} className="flex flex-wrap items-center gap-4">
            <input type="hidden" name="itemId" value={replacementId} />
            <input type="hidden" name="revision" value={cart.revision} />
            <button className={buttonClass} name="operation" value="replace">Replace cart</button>
            <Link className="font-semibold text-primary" href="/cart">Keep current cart</Link>
          </form>
        </dialog>
      )}
      {!cart || items.length === 0 ? (
        <Card className="sf-enter space-y-3 p-6">
          <h2 className="text-xl font-semibold">Your cart is empty.</h2>
          <Link href="/canteens" className="sf-primary">Browse canteens <span className="sf-arrow" aria-hidden="true">→</span></Link>
        </Card>
      ) : (
        <div className="sf-enter sf-enter-next grid gap-5 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <section aria-labelledby="cart-canteen">
            <h2 id="cart-canteen" className="text-2xl font-semibold">{cart.canteenName}</h2>
            <ul className="mt-4 space-y-3">
              {items.map((item) => (
                <li key={item.id}>
                  <Card className="space-y-3 p-5">
                    <h3 className="text-lg font-semibold">{item.name}</h3>
                    <p>{formatPaise(item.pricePaise)} each · {formatPaise(item.pricePaise * item.quantity)}</p>
                    {!item.available && <p className="text-muted-foreground">Unavailable. Remove this item to continue.</p>}
                    <form action={changeCartContents} className="flex flex-wrap items-end gap-3">
                      <input type="hidden" name="itemId" value={item.id} />
                      <input type="hidden" name="revision" value={cart.revision} />
                      <div className="w-24">
                        <AdminInput label="Quantity" name="quantity" type="number" min={1} max={10} defaultValue={item.quantity} required />
                      </div>
                      <button className={buttonClass} name="operation" value="quantity">Update</button>
                      <button className="cursor-pointer rounded-lg border border-border px-4 py-2" name="operation" value="remove" formNoValidate>Remove</button>
                    </form>
                  </Card>
                </li>
              ))}
            </ul>
          </section>
          <Card className="h-fit space-y-3 p-5 lg:sticky lg:top-5">
            <h2 className="text-xl font-semibold">Order summary</h2>
            <p className="flex justify-between gap-3 border-t border-border pt-3 font-semibold"><span>Total</span><span className="tabular-nums">{formatPaise(totalPaise)}</span></p>
            <p className="text-muted-foreground">Cash at pickup{online && " or online test payment"}</p>
            {!canCheckout ? <p>Checkout is unavailable for this cart.</p> : quoteKey ? (
              <form action={placeOrder} className="flex flex-wrap gap-3">
                <label className="grid w-full gap-2 font-medium">
                  Pickup today · IST
                  <select name="slot" className="min-h-11 rounded-lg border bg-card px-3">
                    <option value="">As soon as possible</option>
                    {slots.map(slot => <option key={slot} value={slot}>
                      {new Date(slot).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", timeStyle: "short" })}
                    </option>)}
                  </select>
                </label>
                <p className="text-sm text-muted-foreground">{slots.length ? "Pickup times are estimates. Wait for the ready alert." : "No later slots available today."}</p>
                <input type="hidden" name="quoteKey" value={quoteKey} />
                <PendingButton className="sf-primary disabled:opacity-75" name="method" value="cash" pendingLabel="Placing order…">Place cash order</PendingButton>
                {online && <PendingButton className="sf-secondary disabled:opacity-75" name="method" value="online" pendingLabel="Preparing checkout…">Choose online test payment</PendingButton>}
              </form>
            ) : (
              <form action={changeCartContents}>
                <input type="hidden" name="revision" value={cart.revision} />
                <PendingButton className="sf-primary disabled:opacity-75" name="operation" value="quote" pendingLabel="Checking total…">Review order</PendingButton>
              </form>
            )}
          </Card>
        </div>
      )}
      <Link href="/orders" className="font-semibold text-primary">Order history</Link>
    </main>
  );
}
