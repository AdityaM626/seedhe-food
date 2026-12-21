import { listCanteens } from "@/lib/canteens";

export async function GET() {
  const rows = await listCanteens();
  return Response.json(Object.fromEntries(rows.map(c => [c.slug, c.status === "OPEN" ? c.minutes : null])),
    { headers: { "Cache-Control": "no-store" } });
}
