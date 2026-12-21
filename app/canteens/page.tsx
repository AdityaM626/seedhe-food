import { WaitTime } from "@/components/wait-time";
import Link from "next/link";
import { Card } from "@/components/ui/card";
import { canteenStatusLabel, listCanteens } from "@/lib/canteens";

export const dynamic = "force-dynamic";

export default async function CanteensPage() {
  const canteens = await listCanteens();

  return (
    <main id="main-content" tabIndex={-1} className="sf-page">
      <Link href="/" className="sf-back"><span aria-hidden="true">←</span> Back to SeedheFood</Link>
      <header className="sf-enter mt-6">
        <h1 className="text-4xl font-bold tracking-tight sm:text-5xl">Kengeri Campus canteens</h1>
        <p className="mt-3 text-muted-foreground">Choose a canteen to see its menu and ordering status.</p>
      </header>
      {canteens.length === 0 ? (
        <Card className="mt-6 p-6 text-muted-foreground">
          No canteens have been added yet.
        </Card>
      ) : (
        <ul className="sf-enter sf-enter-next mt-7 grid gap-4 sm:grid-cols-2">
          {canteens.map((canteen) => (
            <li key={canteen.id}>
              <Link
                href={`/canteens/${canteen.slug}`}
                aria-label={`View ${canteen.name} menu`}
                className="sf-tile sf-directory-card flex h-full flex-col items-start gap-4 p-6 sm:p-8"
              >
                <span className="sf-status" data-status={canteen.status}>{canteenStatusLabel[canteen.status]}</span>
                <h2 className="text-2xl font-bold tracking-tight">{canteen.name}</h2>
                {canteen.status === "OPEN" && <WaitTime slug={canteen.slug} initial={canteen.minutes} />}
                <span className="mt-auto flex items-center gap-2 font-semibold text-primary">
                  View menu <span aria-hidden="true">→</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
