import Link from "next/link";
import type { Role, SupportStatus } from "@/generated/prisma/enums";
import { AdminInput, buttonClass, fieldClass } from "@/components/admin-controls";
import { Card } from "@/components/ui/card";
import { LiveUpdates } from "@/components/live-updates";
import { formatOrderTime } from "@/lib/order-display";
import { evidenceEnabled, getTicket, supportKind, supportRole, supportStatus, ticketVersion, withSupport } from "@/lib/support";
import { changeTicketStatus, replyToTicket } from "./actions";

type Message = { id: string; body: string; authorRole: Role; mine: boolean; createdAt: Date; evidenceId: string | null; evidenceName: string | null };
type Event = { id: string; status: SupportStatus; createdAt: Date; system: boolean };
const feedback: Record<string, string> = {
  sent: "Reply sent.",
  closed: "This ticket is closed.",
  invalid: "Enter a reply up to 2,000 characters.",
  evidence: "Attach a PNG or JPEG up to 512 KiB when evidence uploads are enabled.",
  limit: "This ticket already has three attachments.",
};

export default async function SupportThread({ params, searchParams }: PageProps<"/support/[id]">) {
  const { id } = await params;
  const { status } = await searchParams;
  const { ticket, role, messages, events, version } = await withSupport(async (database) => {
    const ticket = await getTicket(database, id);
    const { tx, schema, actorId, role } = database;
    const messages = await tx<Message[]>`
      SELECT m."id", m."body", m."authorRole", m."authorId" = ${actorId} AS "mine", m."createdAt",
        e."id" AS "evidenceId", e."name" AS "evidenceName"
      FROM ${tx(schema)}."SupportMessage" AS m LEFT JOIN ${tx(schema)}."SupportEvidence" AS e ON e."messageId" = m."id"
      WHERE m."ticketId" = ${ticket.id} ORDER BY m."createdAt", m."id"
    `;
    const events = await tx<Event[]>`
      SELECT "id", "status", "createdAt", "actorId" IS NULL AS "system"
      FROM ${tx(schema)}."SupportEvent" WHERE "ticketId" = ${ticket.id} ORDER BY "createdAt", "id"
    `;
    return { ticket, role, messages, events, version: await ticketVersion(database, ticket) };
  });
  const message = typeof status === "string" && Object.hasOwn(feedback, status) ? feedback[status] : null;
  return (
    <main id="main-content" tabIndex={-1} className="mx-auto max-w-3xl space-y-5 px-5 py-10">
      <Link href="/support" className="font-semibold text-primary">All support tickets</Link>
      <h1 className="break-words text-4xl font-bold">{ticket.title}</h1>
      <p>{supportStatus[ticket.status]} · {supportKind[ticket.kind]}</p>
      <p className="text-muted-foreground">{ticket.canteen} · Order {ticket.reference}</p>
      {role === "CUSTOMER" && <Link className="font-semibold text-primary" href={`/orders/${ticket.reference}`}>View order</Link>}
      {ticket.status !== "CLOSED" && <LiveUpdates endpoint={`/support/${id}/live`} initialVersion={version} />}
      {message && <p role="status">{message}</p>}
      <section className="space-y-3">
        <h2 className="text-2xl font-semibold">Messages</h2>
        <ol className="space-y-3">{messages.map((entry) => (
          <li key={entry.id}>
            <Card className="space-y-2 p-5">
              <p className="font-semibold">{entry.mine ? "You" : supportRole[entry.authorRole]}</p>
              <p className="text-sm text-muted-foreground">{formatOrderTime(entry.createdAt)}</p>
              <p className="whitespace-pre-wrap break-words">{entry.body}</p>
              {entry.evidenceId && <a className="font-semibold text-primary" href={`/support/${id}/evidence/${entry.evidenceId}`}>Download {entry.evidenceName}</a>}
            </Card>
          </li>
        ))}</ol>
      </section>
      {ticket.status !== "CLOSED" && (
        <Card className="space-y-4 p-5">
          <form action={replyToTicket.bind(null, id)} className="grid gap-3">
            <label className="grid gap-1">Reply<textarea name="body" className={fieldClass} maxLength={2000} required rows={4} /></label>
            {evidenceEnabled() && <AdminInput label="Private evidence (optional, PNG or JPEG, up to 512 KiB)" name="evidence" type="file" accept="image/png,image/jpeg" />}
            <button className={buttonClass}>Send reply</button>
          </form>
          <form action={changeTicketStatus.bind(null, id)} className="flex flex-wrap gap-4">
            {role !== "CUSTOMER" && ticket.status === "OPEN" && <button name="operation" value="escalate" className="cursor-pointer font-semibold text-primary">Escalate to Super Admin</button>}
            <button name="operation" value="close" className="cursor-pointer font-semibold text-primary">Close ticket</button>
          </form>
        </Card>
      )}
      <section className="space-y-2">
        <h2 className="text-xl font-semibold">Ticket history</h2>
        <ol className="space-y-1 text-muted-foreground">{events.map((event) => (
          <li key={event.id}>{supportStatus[event.status]}{event.system && " automatically"} · {formatOrderTime(event.createdAt)}</li>
        ))}</ol>
      </section>
    </main>
  );
}
