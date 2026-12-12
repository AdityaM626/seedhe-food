import { randomUUID } from "node:crypto";
import { getDatabase } from "@/lib/database";

export async function escalateDueTickets() {
  const { sql, schema } = getDatabase();
  await sql.begin(async (tx) => {
    const tickets = await tx<{ id: string }[]>`
      SELECT "id" FROM ${tx(schema)}."SupportTicket"
      WHERE "status" = 'OPEN' AND "escalateAt" <= now() ORDER BY "escalateAt", "id" LIMIT 20
      FOR UPDATE SKIP LOCKED
    `;
    if (!tickets.length) return;
    await tx`UPDATE ${tx(schema)}."SupportTicket" SET "status" = 'ESCALATED' WHERE "id" = ANY(${tickets.map(({ id }) => id)}::text[])`;
    const events = tickets.map(({ id }) => ({ id: randomUUID(), ticketId: id, status: "ESCALATED" }));
    await tx`INSERT INTO ${tx(schema)}."SupportEvent" ${tx(events, "id", "ticketId", "status")}`;
  });
}
