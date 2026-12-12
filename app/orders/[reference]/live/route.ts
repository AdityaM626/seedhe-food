import { withCustomer } from "@/lib/checkout";
import { customerOrderVersion } from "@/lib/order-live";

export async function GET(_request: Request, context: RouteContext<"/orders/[reference]/live">) {
  const { reference } = await context.params;
  const version = await withCustomer((database) => customerOrderVersion(database, reference));
  if (!version) return new Response(null, { status: 404 });
  return Response.json({ version }, { headers: { "Cache-Control": "private, no-store" } });
}
