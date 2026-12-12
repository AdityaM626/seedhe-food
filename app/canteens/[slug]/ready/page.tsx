import { notFound } from "next/navigation";
import { LiveUpdates } from "@/components/live-updates";
import { readyBoard } from "@/lib/ready-board";

export const dynamic = "force-dynamic";

export default async function ReadyBoardPage({ params }: PageProps<"/canteens/[slug]/ready">) {
  const { slug } = await params;
  const board = await readyBoard(slug);
  if (!board) notFound();

  return (
    <main id="main-content" tabIndex={-1} className="mx-auto max-w-4xl space-y-5 px-5 py-10">
      <h1 className="text-4xl font-bold">Ready for pickup</h1>
      <LiveUpdates endpoint={`/canteens/${slug}/ready/live`} initialVersion={board.version} allowSound />
      {board.references.length === 0 ? <p>No orders ready.</p> : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {board.references.map((reference) => <li key={reference} className="break-all rounded-xl border border-border bg-card p-4 text-xl font-semibold">{reference}</li>)}
        </ul>
      )}
    </main>
  );
}
