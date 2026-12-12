import { withCustomer } from "@/lib/checkout";
import { notificationVersion } from "@/lib/notifications";

export async function GET() {
  const version = await withCustomer(notificationVersion);
  return Response.json({ version }, { headers: { "Cache-Control": "private, no-store" } });
}
