import { notFound } from "next/navigation";
import { getTicket, withSupport } from "@/lib/support";

export async function GET(_request: Request, context: RouteContext<"/support/[id]/evidence/[evidenceId]">) {
  const { id, evidenceId } = await context.params;
  const evidence = await withSupport(async (database) => {
    const ticket = await getTicket(database, id);
    const { tx, schema } = database;
    const [file] = await tx<{ name: string; mediaType: string; bytes: Uint8Array }[]>`
      SELECT e."name", e."mediaType", e."bytes" FROM ${tx(schema)}."SupportEvidence" AS e
      JOIN ${tx(schema)}."SupportMessage" AS m ON m."id" = e."messageId"
      WHERE e."id" = ${evidenceId} AND m."ticketId" = ${ticket.id}
    `;
    if (!file) notFound();
    return file;
  });
  return new Response(Uint8Array.from(evidence.bytes), {
    headers: {
      "Content-Type": evidence.mediaType,
      "Content-Disposition": 'attachment; filename="' + evidence.name + '"',
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
