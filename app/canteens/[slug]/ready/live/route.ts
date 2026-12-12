import { readyBoard } from "@/lib/ready-board";

export async function GET(_request: Request, context: RouteContext<"/canteens/[slug]/ready/live">) {
  const { slug } = await context.params;
  const board = await readyBoard(slug);
  if (!board) return new Response(null, { status: 404 });
  return Response.json({ version: board.version }, { headers: { "Cache-Control": "no-store" } });
}
