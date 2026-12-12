import Link from "next/link";
import { Card } from "@/components/ui/card";
import { withCustomer } from "@/lib/checkout";
import { formatOrderTime, formatPaise, orderStatusLabel } from "@/lib/order-display";
import type { OrderStatus } from "@/generated/prisma/enums";

type OrderRow = { reference: string; canteen: string; totalPaise: number; createdAt: Date; status: OrderStatus };

export default async function OrdersPage() {
  const orders = await withCustomer(({ tx, schema, actorId }) => tx<OrderRow[]>`
    SELECT o."reference", o."totalPaise", o."createdAt", o."status", c."name" AS "canteen"
    FROM ${tx(schema)}."Order" AS o JOIN ${tx(schema)}."Canteen" AS c ON c."id" = o."canteenId"
    WHERE o."customerId" = ${actorId} ORDER BY o."createdAt" DESC, o."reference" DESC
  `);

  return (
    <main id="main-content" tabIndex={-1} className="mx-auto max-w-3xl space-y-5 px-5 py-10">
      <Link href="/canteens" className="font-semibold text-primary">Browse canteens</Link>
      <h1 className="text-4xl font-bold">Order history</h1>
      {!orders.length && <p className="text-muted-foreground">You haven’t placed any orders yet.</p>}
      <ul className="space-y-3">
        {orders.map((order) => (
          <li key={order.reference}>
            <Card className="space-y-2 p-5">
              <h2 className="text-xl font-semibold">{order.canteen}</h2>
              <p>{orderStatusLabel[order.status]} · {formatPaise(order.totalPaise)}</p>
              <p className="text-sm text-muted-foreground">{formatOrderTime(order.createdAt)}</p>
              <Link href={`/orders/${order.reference}`} className="inline-block font-semibold text-primary">View order {order.reference}</Link>
            </Card>
          </li>
        ))}
      </ul>
    </main>
  );
}
