import Link from "next/link";
import { notFound } from "next/navigation";
import type { OrderPaymentStatus, OrderStatus, PaymentMethod, PaymentProvider, RefundStatus } from "@/generated/prisma/enums";
import { AdminInput, buttonClass } from "@/components/admin-controls";
import { RazorpayTestCheckout } from "@/components/razorpay-test-checkout";
import { activeProvider, razorpayPublicKey } from "@/lib/payment-provider";
import { LiveUpdates } from "@/components/live-updates";
import { customerOrderVersion } from "@/lib/order-live";
import { pickupMaxAttempts, readPickupCode } from "@/lib/pickup-code";
import { Card } from "@/components/ui/card";
import { withCustomer } from "@/lib/checkout";
import { formatOrderTime, formatPaise, orderStatusLabel, refundStatusLabel } from "@/lib/order-display";
import { openGatewayCheckout, simulatePayment, verifyRazorpayPayment } from "./payments";
import { requestCancellation } from "./actions";

type OrderDetail = { pickupAt: Date | null; id: string; canteen: string; totalPaise: number; status: OrderStatus; paymentMethod: PaymentMethod; paymentStatus: OrderPaymentStatus; paidAt: Date | null };
type Snapshot = { id: string; name: string; quantity: number; unitPricePaise: number };
type Event = { id: string; status: OrderStatus; createdAt: Date; reason: string | null };

export default async function OrderPage({ params, searchParams }: PageProps<"/orders/[reference]">) {
  const { reference } = await params;
  const { status } = await searchParams;
  const { order, items, events, version, pickup, attempt, refunds } = await withCustomer(async (database) => {
    const { tx, schema, actorId } = database;
    const [order] = await tx<OrderDetail[]>`
      SELECT o."pickupAt", o."id", o."status", o."totalPaise", o."paymentMethod", o."paymentStatus", o."paidAt", c."name" AS "canteen"
      FROM ${tx(schema)}."Order" AS o JOIN ${tx(schema)}."Canteen" AS c ON c."id" = o."canteenId"
      WHERE o."reference" = ${reference} AND o."customerId" = ${actorId}
      FOR SHARE OF o
    `;
    if (!order) notFound();
    const items = await tx<Snapshot[]>`
      SELECT "id", "name", "quantity", "unitPricePaise" FROM ${tx(schema)}."OrderItem" WHERE "orderId" = ${order.id} ORDER BY "name", "id"
    `;
    const events = await tx<Event[]>`
      SELECT "id", "status", "createdAt", "reason" FROM ${tx(schema)}."OrderStatusEvent"
      WHERE "orderId" = ${order.id} ORDER BY "createdAt", "id"
    `;
    const [pickup] = order.status === "READY" ? await tx<{ codeCipher: string; expiresAt: Date; attempts: number; expired: boolean }[]>`
      SELECT "codeCipher", "expiresAt", "attempts", "expiresAt" <= statement_timestamp() AS "expired" FROM ${tx(schema)}."PickupCredential"
      WHERE "orderId" = ${order.id} AND "consumedAt" IS NULL
    ` : [];
    const version = await customerOrderVersion(database, reference);
    const [attempt] = order.paymentMethod === "ONLINE" ? await tx<{
      provider: PaymentProvider; providerOrderId: string | null; expiresAt: Date; expired: boolean; lastFailureAt: Date | null;
    }[]>`
      SELECT "provider", "providerOrderId", "expiresAt", "expiresAt" <= statement_timestamp() AS "expired", "lastFailureAt"
      FROM ${tx(schema)}."PaymentAttempt" WHERE "orderId" = ${order.id}
    ` : [];
    const refunds = order.paymentMethod === "ONLINE" ? await tx<{ id: string; status: RefundStatus; reason: string; amountPaise: number }[]>`
      SELECT r."id", r."status", r."reason", r."amountPaise" FROM ${tx(schema)}."Refund" AS r
      JOIN ${tx(schema)}."PaymentCapture" AS c ON c."id" = r."captureId" WHERE c."orderId" = ${order.id}
      ORDER BY r."dueAt", r."id"
    ` : [];
    return { order, items, events, version, pickup, attempt, refunds };
  });
  const cancel = requestCancellation.bind(null, reference);
  const code = pickup && !pickup.expired && pickup.attempts < pickupMaxAttempts
    ? readPickupCode(order.id, pickup.codeCipher)
    : null;
  const active = ["AWAITING_PAYMENT", "PENDING_APPROVAL", "CONFIRMED", "PREPARING", "READY"].includes(order.status)
    || refunds.some(({ status }) => status === "QUEUED" || status === "PROCESSING");
  const paymentEnabled = attempt && activeProvider() === attempt.provider;
  const gatewayKey = razorpayPublicKey();
  return (
    <main id="main-content" tabIndex={-1} className="mx-auto max-w-3xl space-y-5 px-5 py-10">
      <nav className="flex flex-wrap gap-4 font-semibold text-primary" aria-label="Order navigation">
        <Link href="/orders">Back to order history</Link>
        <Link href={`/orders/${reference}/reorder`}>Order again</Link>
        <Link href="/notifications">Notifications</Link>
        <Link href={`/orders/${reference}/support`}>Get help</Link>
        {order.status === "COLLECTED" && <Link href={`/orders/${reference}/review`}>Review order</Link>}
      </nav>
      <h1 className="text-4xl font-bold">Order {reference}</h1>
      {order.pickupAt && <p className="font-semibold text-primary">Scheduled pickup · {formatOrderTime(order.pickupAt)}</p>}
      {version && active && <LiveUpdates endpoint={`/orders/${reference}/live`} initialVersion={version} />}
      {order.status === "READY" && (
        <Card className="sf-pickup sf-enter space-y-2 border-primary p-5" role="status">
          <h2 className="text-2xl font-semibold">Ready for pickup</h2>
          {code && pickup ? (
            <>
              <p data-pickup-code className="w-fit rounded-lg bg-background px-4 py-2 font-mono text-3xl font-bold tracking-widest text-primary">{code}</p>
              <p>Show this code at the counter by {formatOrderTime(pickup.expiresAt)}.</p>
            </>
          ) : <p>Your pickup code is unavailable. Ask the canteen for a new one.</p>}
        </Card>
      )}
      <Card className="space-y-4 p-5">
        <h2 className="text-2xl font-semibold">{order.canteen}</h2>
        <p>{orderStatusLabel[order.status]}</p>
        <ul className="list-inside list-disc">
          {items.map((item) => <li key={item.id}>{item.quantity} × {item.name} · {formatPaise(item.unitPricePaise)} each</li>)}
        </ul>
        <p className="text-xl font-semibold">Total {formatPaise(order.totalPaise)}</p>
        <p className="text-muted-foreground">
          {order.paymentMethod === "CASH" ? "Cash at pickup" : "Online test payment"} · {
            order.paymentStatus === "PAID" ? "Paid" : order.paymentStatus === "PENDING" ? "Pending" : "Unpaid"
          }
        </p>
        {order.paidAt && <p className="text-sm text-muted-foreground">Payment confirmed {formatOrderTime(order.paidAt)}</p>}
        {order.paymentStatus === "PAID" && <Link href={`/orders/${reference}/receipt`} className="font-semibold text-primary">View receipt</Link>}
      </Card>
      {attempt && order.status === "AWAITING_PAYMENT" && (
        <Card className="space-y-3 p-5">
          <h2 className="text-xl font-semibold">Test payment</h2>
          <p>{attempt.expired ? "The payment window has ended." : `Pay by ${formatOrderTime(attempt.expiresAt)}.`}</p>
          {attempt.lastFailureAt && <p role="status">The last payment attempt failed. You can try again before the window closes.</p>}
          {status === "payment-wait" && <p role="status">The gateway is temporarily unavailable. Try again shortly.</p>}
          {paymentEnabled && !attempt.expired && !attempt.providerOrderId && (
            <form action={openGatewayCheckout.bind(null, reference)}><button className={buttonClass}>Prepare test checkout</button></form>
          )}
          {paymentEnabled && !attempt.expired && attempt.providerOrderId && attempt.provider === "RAZORPAY_TEST" && gatewayKey && (
            <RazorpayTestCheckout gatewayKey={gatewayKey} gatewayOrderId={attempt.providerOrderId} paise={order.totalPaise} verify={verifyRazorpayPayment.bind(null, reference)} />
          )}
          {paymentEnabled && !attempt.expired && attempt.providerOrderId && attempt.provider === "SIMULATOR" && (
            <form action={simulatePayment.bind(null, reference)} className="flex flex-wrap gap-3">
              <button name="outcome" value="paid" className={buttonClass}>Simulate payment success</button>
              <button name="outcome" value="failed" className={buttonClass}>Simulate payment failure</button>
              <button name="outcome" value="refund-failure" className={buttonClass}>Simulate payment with refund failure</button>
            </form>
          )}
        </Card>
      )}
      {attempt?.provider === "SIMULATOR" && paymentEnabled && attempt.providerOrderId && order.status === "EXPIRED" && order.paymentStatus !== "PAID" && (
        <form action={simulatePayment.bind(null, reference)}>
          <button name="outcome" value="paid" className={buttonClass}>Simulate a late payment</button>
        </form>
      )}
      {refunds.length > 0 && (
        <Card className="space-y-3 p-5">
          <h2 className="text-xl font-semibold">Refunds</h2>
          <ul className="space-y-2">{refunds.map((refund) => (
            <li key={refund.id}><p>{refundStatusLabel[refund.status]} · {formatPaise(refund.amountPaise)}</p><p className="text-muted-foreground">{refund.reason}</p></li>
          ))}</ul>
        </Card>
      )}
      <section className="space-y-3">
        <h2 className="text-xl font-semibold">Status history</h2>
        <ol className="space-y-4 border-s border-border ps-5">
          {events.map((event) => (
            <li key={event.id} className="relative before:absolute before:start-[-1.5rem] before:top-2 before:size-2 before:rounded-full before:bg-primary">
              <p>{orderStatusLabel[event.status]} · {formatOrderTime(event.createdAt)}</p>
              {event.reason && <p className="text-muted-foreground">{event.reason}</p>}
            </li>
          ))}
        </ol>
      </section>
      {(status === "invalid" || status === "unavailable") && <p role="status">This order could not be cancelled. Check its current status and enter a reason.</p>}
      {(order.status === "PENDING_APPROVAL" || order.status === "CONFIRMED" || order.status === "AWAITING_PAYMENT") && (
        <Card className="p-5">
          <form action={cancel} className="grid gap-3">
            <AdminInput label="Cancellation reason" name="reason" required maxLength={250} />
            <button className={buttonClass}>Cancel order</button>
          </form>
        </Card>
      )}
    </main>
  );
}
