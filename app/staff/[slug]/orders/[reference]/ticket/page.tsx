import { notFound } from "next/navigation";
import { PrintTicket } from "@/components/print-ticket";
import { withStaffOrders } from "@/lib/admin-access";
import { formatOrderTime } from "@/lib/order-display";

type Ticket = {
  canteen: string;
  pickupAt: Date | null; createdAt: Date;
  items: { id: string; name: string; quantity: number }[];
};

export default async function TicketPage({ params }: PageProps<"/staff/[slug]/orders/[reference]/ticket">) {
  const { slug, reference } = await params;
  const ticket = await withStaffOrders(slug, async ({ tx, schema, canteenId }) => {
    const [ticket] = await tx<Ticket[]>`
      SELECT o."pickupAt", c."name" AS "canteen", o."createdAt",
        (SELECT jsonb_agg(jsonb_build_object('id', "id", 'name', "name", 'quantity', "quantity") ORDER BY "name", "id")
        FROM ${tx(schema)}."OrderItem" WHERE "orderId" = o."id") AS "items"
      FROM ${tx(schema)}."Order" AS o JOIN ${tx(schema)}."Canteen" AS c ON c."id" = o."canteenId"
      WHERE o."reference" = ${reference} AND o."canteenId" = ${canteenId}
    `;
    if (!ticket) notFound();
    return ticket;
  });
  return (
    <main id="main-content" tabIndex={-1} className="mx-auto max-w-lg space-y-4 p-6 print:max-w-none print:bg-white print:text-black">
      <h1 className="text-2xl font-bold">{ticket.canteen} kitchen ticket</h1>
      <p>Order {reference}</p>
      <p>{formatOrderTime(ticket.createdAt)}</p>
      {ticket.pickupAt && <p className="font-semibold text-primary">Scheduled pickup · {formatOrderTime(ticket.pickupAt)}</p>}
      <ul className="list-inside list-disc">{ticket.items.map((item) => <li key={item.id}>{item.quantity} × {item.name}</li>)}</ul>
      <PrintTicket />
    </main>
  );
}
