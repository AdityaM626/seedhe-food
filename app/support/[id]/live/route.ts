import { getTicket, ticketVersion, withSupport } from "@/lib/support";

export async function GET(_request: Request, context: RouteContext<"/support/[id]/live">) {
  const { id } = await context.params;
  const version = await withSupport(async (database) => ticketVersion(database, await getTicket(database, id)));
  return Response.json({ version }, { headers: { "Cache-Control": "private, no-store" } });
}
