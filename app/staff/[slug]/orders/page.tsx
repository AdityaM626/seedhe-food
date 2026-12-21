import Link from "next/link";
import { signOut } from "@/app/account/actions";
import type { OrderPaymentStatus, OrderStatus, PaymentMethod } from "@/generated/prisma/enums";
import { AdminInput, buttonClass } from "@/components/admin-controls";
import { Card } from "@/components/ui/card";
import { LiveUpdates } from "@/components/live-updates";
import { OrderAge } from "@/components/order-age";
import { withStaffOrders } from "@/lib/admin-access";
import { kitchenVersion } from "@/lib/order-live";
import { formatOrderTime, formatPaise, orderStatusLabel } from "@/lib/order-display";
import { pickupMaxAttempts } from "@/lib/pickup-code";
import { bulkKitchenAction, setKitchenPause, staffOrderAction } from "./actions";

type QueueOrder = {
  pickupAt: Date | null; reference: string; status: OrderStatus; createdAt: Date; statusAt: Date; totalPaise: number;
  paymentMethod: PaymentMethod; paymentStatus: OrderPaymentStatus; attempts: number | null; expired: boolean | null;
  items: { id: string; name: string; quantity: number }[];
};

const stages: { title: string; states: OrderStatus[] }[] = [
  { title: "New orders", states: ["PENDING_APPROVAL", "CONFIRMED"] },
  { title: "Preparing", states: ["PREPARING"] },
  { title: "Ready for pickup", states: ["READY"] },
  { title: "Collected and uncollected", states: ["COLLECTED", "UNCOLLECTED"] },
];

const updates: Record<string, string> = {
  saved: "Order updated.",
  already: "This update was already recorded.",
  collected: "This order has already been collected.",
  stale: "The order changed. Check its current status.",
  invalid: "Check the code or reason and try again.",
  unpaid: "Confirm cash payment before collecting the order.",
  incorrect: "Incorrect pickup code.",
  expired: "The pickup code has expired.",
  locked: "Too many attempts. Issue a new pickup code before collection.",
  "too-early": "The current pickup code is still active.",
};

function OrderControls({ order, action }: { order: QueueOrder; action: (form: FormData) => Promise<void> }) {
  const reference = <input type="hidden" name="reference" value={order.reference} />;
  if (order.status === "PENDING_APPROVAL") {
    return (
      <div className="space-y-3">
        <form action={action}>{reference}<button className={buttonClass} name="operation" value="accept">Accept order</button></form>
        <form action={action} className="grid gap-2">
          {reference}
          <AdminInput label="Rejection reason" name="reason" required maxLength={250} />
          <button className="w-fit cursor-pointer rounded-lg border border-border px-4 py-2" name="operation" value="reject">Reject order</button>
        </form>
      </div>
    );
  }
  if (order.status === "CONFIRMED" || order.status === "PREPARING") {
    return (
      <form action={action}>
        {reference}
        <button className={buttonClass} name="operation" value={order.status === "CONFIRMED" ? "start" : "ready"}>
          {order.status === "CONFIRMED" ? "Start preparing" : "Mark ready"}
        </button>
      </form>
    );
  }
  if (order.status !== "READY") return null;

  const renewable = order.expired || (order.attempts ?? 0) >= pickupMaxAttempts;
  return (
    <div className="space-y-3">
      {order.paymentMethod === "CASH" && order.paymentStatus === "UNPAID" && (
        <form action={action}>{reference}<button className={buttonClass} name="operation" value="pay">Confirm cash received</button></form>
      )}
      {order.paymentStatus === "PAID" && !renewable && (
        <form action={action} className="flex flex-wrap items-end gap-3">
          {reference}
          <AdminInput label="Six-digit pickup code" name="code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required />
          <button className={buttonClass} name="operation" value="collect">Verify and collect</button>
        </form>
      )}
      {renewable && (
        <form action={action}>{reference}<button className={buttonClass} name="operation" value="reissue">Issue new pickup code</button></form>
      )}
      {order.expired && (
        <form action={action} className="grid gap-2">
          {reference}
          <AdminInput label="Uncollected reason" name="reason" required maxLength={250} />
          <button className="w-fit cursor-pointer rounded-lg border border-border px-4 py-2" name="operation" value="uncollected">Mark uncollected</button>
        </form>
      )}
    </div>
  );
}

export default async function StaffOrdersPage({ params, searchParams }: PageProps<"/staff/[slug]/orders">) {
  const { slug } = await params;
  const { status, updated, skipped } = await searchParams;
  const { canteen, orders, version } = await withStaffOrders(slug, async (database) => {
    const { tx, schema, canteenId } = database;
    const [canteen] = await tx<{ name: string; status: string; deactivatedAt: Date | null }[]>`
      SELECT "name", "status", "deactivatedAt" FROM ${tx(schema)}."Canteen" WHERE "id" = ${canteenId}
    `;
    const orders = await tx<QueueOrder[]>`
      SELECT o."pickupAt", o."reference", o."status", o."createdAt", o."totalPaise", o."paymentMethod", o."paymentStatus", p."attempts",
        p."expiresAt" <= statement_timestamp() AS "expired",
        (SELECT max(e."createdAt") FROM ${tx(schema)}."OrderStatusEvent" AS e WHERE e."orderId" = o."id") AS "statusAt",
        (SELECT jsonb_agg(jsonb_build_object('id', i."id", 'name', i."name", 'quantity', i."quantity") ORDER BY i."name", i."id")
         FROM ${tx(schema)}."OrderItem" AS i WHERE i."orderId" = o."id") AS "items"
      FROM ${tx(schema)}."Order" AS o LEFT JOIN ${tx(schema)}."PickupCredential" AS p ON p."orderId" = o."id"
      WHERE o."canteenId" = ${canteenId} AND (
        o."status" IN ('PENDING_APPROVAL', 'CONFIRMED', 'PREPARING', 'READY')
        OR (o."status" IN ('COLLECTED', 'UNCOLLECTED') AND o."createdAt" >= statement_timestamp() - interval '24 hours')
      )
      ORDER BY coalesce(o."pickupAt", o."createdAt" + interval '5 minutes'), o."reference"
    `;
    return { canteen, orders, version: await kitchenVersion(database) };
  });

  const action = staffOrderAction.bind(null, slug);
  const bulk = bulkKitchenAction.bind(null, slug);
  const pause = setKitchenPause.bind(null, slug);
  const batch = orders.filter((order) => order.status === "CONFIRMED" || order.status === "PREPARING");
  const message = typeof status === "string" && Object.hasOwn(updates, status) ? updates[status] : null;
  const batchResult = typeof updated === "string" && typeof skipped === "string" && /^\d{1,2}$/.test(updated) && /^\d{1,2}$/.test(skipped);

  return (
    <main id="main-content" tabIndex={-1} className="mx-auto max-w-5xl space-y-5 px-5 py-10">
      <nav className="flex flex-wrap gap-4 font-semibold text-primary" aria-label="Kitchen navigation">
        {!canteen.deactivatedAt && <Link href={`/staff/${slug}`}>Staff dashboard</Link>}
        <Link href={`/canteens/${slug}/ready`}>Public ready board</Link>
        <Link href={`/staff/${slug}/reviews`}>Reviews</Link>
        <Link href="/support">Support tickets</Link>
        <Link href="/reports">Reports</Link>
        <form action={signOut}><button className="cursor-pointer underline">Sign out</button></form>
      </nav>
      <h1 className="text-4xl font-bold">{canteen.name} kitchen board</h1>
      <LiveUpdates endpoint={`/staff/${slug}/orders/live`} initialVersion={version} allowSound />
      {canteen.deactivatedAt ? <p>Inactive canteen. Existing orders can still be fulfilled.</p> : (
        <form action={pause}>
          <button className={buttonClass} name="operation" value={canteen.status === "PAUSED" ? "resume" : "pause"}>
            {canteen.status === "PAUSED" ? "Resume new orders" : "Pause new orders"}
          </button>
        </form>
      )}
      {message && <p role="status">{message}</p>}
      {batchResult && <p role="status">{updated} updated, {skipped} skipped because they were unavailable or in a different state.</p>}
      {batch.length > 0 && (
        <details className="rounded-xl border border-border p-4">
          <summary className="cursor-pointer font-semibold text-primary">Bulk kitchen updates</summary>
          <form action={bulk} className="mt-3 space-y-3">
            <fieldset className="space-y-2">
              <legend>Select confirmed or preparing orders</legend>
              {batch.map((order) => (
                <label key={order.reference} className="flex items-center gap-2">
                  <input type="checkbox" name="reference" value={order.reference} />
                  {order.reference} · {orderStatusLabel[order.status]}
                  {order.pickupAt && <strong>Pickup · {formatOrderTime(order.pickupAt)}</strong>}
                </label>
              ))}
            </fieldset>
            <div className="flex flex-wrap gap-3">
              <button className={buttonClass} name="operation" value="start">Start selected</button>
              <button className={buttonClass} name="operation" value="ready">Mark selected ready</button>
            </div>
          </form>
        </details>
      )}
      {stages.map((stage) => {
        const rows = orders.filter((order) => stage.states.includes(order.status));
        return (
          <section key={stage.title} className="space-y-3">
            <h2 className="text-2xl font-semibold">{stage.title}</h2>
            {!rows.length ? <p className="text-muted-foreground">No orders.</p> : (
              <ul className="grid gap-4 md:grid-cols-2">
                {rows.map((order) => (
                  <li key={order.reference}>
                    <Card className="h-full space-y-3 p-5">
                      <h3 className="text-xl font-semibold">Order {order.reference}</h3>
                      {order.pickupAt && <p className="font-semibold text-primary">Scheduled pickup · {formatOrderTime(order.pickupAt)}</p>}
                      <p>{orderStatusLabel[order.status]} · {formatOrderTime(order.createdAt)}</p>
                      <OrderAge
                        createdAt={order.createdAt.getTime()}
                        statusAt={(order.statusAt ?? order.createdAt).getTime()}
                        overdueAfter={order.status === "READY" ? 30 : order.status === "PREPARING" ? 15 : stage.title === "New orders" ? 5 : 0}
                      />
                      <ul className="list-inside list-disc">{order.items.map((item) => <li key={item.id}>{item.quantity} × {item.name}</li>)}</ul>
                      <p>{formatPaise(order.totalPaise)} · {order.paymentMethod === "CASH" ? "Cash" : "Online test"} · {order.paymentStatus === "PAID" ? "Paid" : "Unpaid"}</p>
                      <Link href={`/staff/${slug}/orders/${order.reference}/ticket`} className="inline-block font-semibold text-primary" target="_blank">
                        Open print ticket
                      </Link>
                      <OrderControls order={order} action={action} />
                      {["CONFIRMED", "PREPARING", "READY"].includes(order.status)
                        && (order.paymentMethod === "ONLINE" || order.paymentStatus !== "PAID") && (
                        <details>
                          <summary className="cursor-pointer text-primary">Cancel order</summary>
                          <form action={action} className="mt-2 grid gap-2">
                            <input type="hidden" name="reference" value={order.reference} />
                            <AdminInput label="Cancellation reason" name="reason" required maxLength={250} />
                            <button className="w-fit cursor-pointer rounded-lg border border-border px-4 py-2" name="operation" value="cancel">Confirm cancellation</button>
                          </form>
                        </details>
                      )}
                    </Card>
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}
    </main>
  );
}
