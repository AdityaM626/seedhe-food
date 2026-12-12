"use server";

import { randomUUID } from "node:crypto";
import { notFound, redirect } from "next/navigation";
import { formText } from "@/lib/admin-access";
import { withCustomer } from "@/lib/checkout";
import { addSupportMessage, parseEvidence, ticketEvent } from "@/lib/support";

export async function openSupportTicket(reference: string, form: FormData) {
  const title = formText(form, "title");
  const body = formText(form, "body");
  const kind = formText(form, "kind");
  const evidence = await parseEvidence(form.get("evidence"));
  const route = `/orders/${reference}/support`;
  if (evidence === false) redirect(route + "?status=evidence");
  if (!title || title.length > 120 || !body || body.length > 2000
    || (kind !== "ISSUE" && kind !== "REFUND_REQUEST")) redirect(route + "?status=invalid");

  const id = await withCustomer(async (auth) => {
    const { tx, schema, actorId } = auth;
    const [order] = await tx<{ id: string }[]>`
      SELECT "id" FROM ${tx(schema)}."Order" WHERE "reference" = ${reference} AND "customerId" = ${actorId}
    `;
    if (!order) notFound();
    const [active] = await tx<{ id: string }[]>`
      SELECT "id" FROM ${tx(schema)}."SupportTicket" WHERE "orderId" = ${order.id} AND "status" <> 'CLOSED'
    `;
    if (active) return active.id;
    const ticketId = randomUUID();
    await tx`
      INSERT INTO ${tx(schema)}."SupportTicket" ("id", "orderId", "title", "kind", "escalateAt")
      VALUES (${ticketId}, ${order.id}, ${title}, ${kind}, now() + interval '24 hours')
    `;
    const database = { ...auth, role: "CUSTOMER" as const };
    await addSupportMessage(database, ticketId, body, evidence);
    await ticketEvent(database, ticketId, "OPEN");
    return ticketId;
  });
  redirect("/support/" + id);
}
