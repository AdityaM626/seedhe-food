import { withStaffOrders } from "@/lib/admin-access";
import { kitchenVersion } from "@/lib/order-live";

export async function GET(_request: Request, context: RouteContext<"/staff/[slug]/orders/live">) {
  const { slug } = await context.params;
  const version = await withStaffOrders(slug, kitchenVersion);
  return Response.json({ version }, { headers: { "Cache-Control": "private, no-store" } });
}
