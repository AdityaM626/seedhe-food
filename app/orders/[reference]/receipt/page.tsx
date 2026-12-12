import Link from "next/link";
import { notFound } from "next/navigation";
import type { PaymentMethod } from "@/generated/prisma/enums";
import { PrintTicket } from "@/components/print-ticket";
import { withCustomer } from "@/lib/checkout";
import { formatOrderTime, formatPaise } from "@/lib/order-display";

export default async function ReceiptPage({ params }: PageProps<"/orders/[reference]/receipt">) {
  const { reference } = await params;
  const { order, items } = await withCustomer(async ({ tx, schema, actorId }) => {
    const [order] = await tx<{ id: string; canteen: string; paidAt: Date; paymentMethod: PaymentMethod; totalPaise: number }[]>`
      SELECT o."id", c."name" AS "canteen", o."paidAt", o."paymentMethod", o."totalPaise"
      FROM ${tx(schema)}."Order" AS o JOIN ${tx(schema)}."Canteen" AS c ON c."id" = o."canteenId"
      WHERE o."reference" = ${reference} AND o."customerId" = ${actorId} AND o."paymentStatus" = 'PAID'
    `;
    if (!order) notFound();
    const items = await tx<{ id: string; name: string; quantity: number; unitPricePaise: number }[]>`
      SELECT "id", "name", "quantity", "unitPricePaise" FROM ${tx(schema)}."OrderItem"
      WHERE "orderId" = ${order.id} ORDER BY "name", "id"
    `;
    return { order, items };
  });
  return (
    <main id="main-content" tabIndex={-1} className="mx-auto max-w-xl space-y-4 px-5 py-10 print:max-w-none print:bg-white print:text-black">
      <Link href={`/orders/${reference}`} className="font-semibold text-primary print:hidden">Back to order and refund status</Link>
      <h1 className="text-4xl font-bold">SeedheFood receipt</h1>
      <p>{order.canteen} · {reference}</p>
      {order.paidAt && <p>Paid {formatOrderTime(order.paidAt)}</p>}
      <p>{order.paymentMethod === "CASH" ? "Cash" : "Online test payment"}</p>
      <ul className="space-y-2">{items.map((item) => (
        <li key={item.id}>{item.quantity} × {item.name} · {formatPaise(item.unitPricePaise * item.quantity)}</li>
      ))}</ul>
      <p className="text-xl font-semibold">Total {formatPaise(order.totalPaise)}</p>
      <PrintTicket label="Print receipt" />
    </main>
  );
}
