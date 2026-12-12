"use server";

import { redirect } from "next/navigation";
import { formText } from "@/lib/admin-access";
import { addSupportMessage, EvidenceLimit, getTicket, parseEvidence, ticketEvent, withSupport } from "@/lib/support";

export async function replyToTicket(id: string, form: FormData) {
  const body = formText(form, "body");
  const evidence = await parseEvidence(form.get("evidence"));
  const route = "/support/" + id;
  if (evidence === false) redirect(route + "?status=evidence");
  if (!body || body.length > 2000) redirect(route + "?status=invalid");

  let status;
  try {
    status = await withSupport(async (database) => {
      const ticket = await getTicket(database, id, true);
      if (ticket.status === "CLOSED") return "closed";
      await addSupportMessage(database, id, body, evidence);
      return "sent";
    });
  } catch (error) {
    if (!(error instanceof EvidenceLimit)) throw error;
    status = "limit";
  }
  redirect(route + "?status=" + status);
}

export async function changeTicketStatus(id: string, form: FormData) {
  const operation = formText(form, "operation");
  await withSupport(async (database) => {
    const ticket = await getTicket(database, id, true);
    if (ticket.status === "CLOSED") return;
    const { tx, schema, role } = database;
    if (operation === "close") {
      await tx`UPDATE ${tx(schema)}."SupportTicket" SET "status" = 'CLOSED', "closedAt" = now() WHERE "id" = ${id}`;
      await ticketEvent(database, id, "CLOSED");
    } else if (operation === "escalate" && role !== "CUSTOMER" && ticket.status === "OPEN") {
      await tx`UPDATE ${tx(schema)}."SupportTicket" SET "status" = 'ESCALATED' WHERE "id" = ${id}`;
      await ticketEvent(database, id, "ESCALATED");
    }
  });
  redirect("/support/" + id);
}
