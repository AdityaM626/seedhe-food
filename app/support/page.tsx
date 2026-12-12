import Link from "next/link";
import { Card } from "@/components/ui/card";
import { formatOrderTime } from "@/lib/order-display";
import { supportKind, supportStatus, ticketScope, withSupport, type Ticket } from "@/lib/support";

export default async function SupportInbox() {
  const { role, tickets } = await withSupport(async (database) => {
    const { tx, schema } = database;
    const tickets = await tx<Ticket[]>`
      SELECT t."id", t."title", t."status", t."kind", t."createdAt", t."escalateAt", o."reference", c."name" AS "canteen"
      FROM ${tx(schema)}."SupportTicket" AS t JOIN ${tx(schema)}."Order" AS o ON o."id" = t."orderId"
      JOIN ${tx(schema)}."Canteen" AS c ON c."id" = o."canteenId"
      WHERE ${ticketScope(database)}
      ORDER BY (t."status" = 'ESCALATED') DESC, (t."status" = 'CLOSED'), t."createdAt" DESC LIMIT 100
    `;
    return { role: database.role, tickets };
  });
  return (
    <main id="main-content" tabIndex={-1} className="mx-auto max-w-3xl space-y-5 px-5 py-10">
      <Link className="font-semibold text-primary" href={role === "CUSTOMER" ? "/orders" : "/account"}>{role === "CUSTOMER" ? "Order history" : "Back to dashboard"}</Link>
      <h1 className="text-4xl font-bold">Support tickets</h1>
      {!tickets.length && <p>No support tickets yet.</p>}
      <ul className="space-y-3">{tickets.map((ticket) => (
        <li key={ticket.id}>
          <Card className="space-y-2 p-5">
            <h2 className="break-words text-xl font-semibold">{ticket.title}</h2>
            <p>{supportStatus[ticket.status]} · {supportKind[ticket.kind]}</p>
            <p className="text-sm text-muted-foreground">{ticket.canteen} · {ticket.reference} · {formatOrderTime(ticket.createdAt)}</p>
            <Link className="font-semibold text-primary" href={`/support/${ticket.id}`}>Open ticket</Link>
          </Card>
        </li>
      ))}</ul>
    </main>
  );
}
