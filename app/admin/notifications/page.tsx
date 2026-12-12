import Link from "next/link";
import { buttonClass } from "@/components/admin-controls";
import { Card } from "@/components/ui/card";
import { withAdmin } from "@/lib/admin-access";
import { replayNotification } from "./actions";

export default async function NotificationDeliveryPage({ searchParams }: PageProps<"/admin/notifications">) {
  const { status } = await searchParams;
  const failures = await withAdmin(null, ({ tx, schema }) => tx<{ id: string; channel: string; title: string; reference: string }[]>`
    SELECT d."id", d."channel", n."title", o."reference" FROM ${tx(schema)}."NotificationDelivery" AS d
    JOIN ${tx(schema)}."CustomerNotification" AS n ON n."id" = d."notificationId"
    JOIN ${tx(schema)}."Order" AS o ON o."id" = n."orderId"
    WHERE d."status" = 'FAILED' ORDER BY d."dueAt" DESC LIMIT 50
  `);
  return (
    <main id="main-content" tabIndex={-1} className="mx-auto max-w-3xl space-y-5 px-5 py-10">
      <Link href="/admin" className="font-semibold text-primary">Platform administration</Link>
      <h1 className="text-4xl font-bold">Failed notification deliveries</h1>
      {status && <p role="status">{status === "queued" ? "Delivery queued for retry." : "No failed delivery was changed."}</p>}
      {!failures.length && <p>No failed deliveries.</p>}
      <ul className="space-y-3">{failures.map((delivery) => (
        <li key={delivery.id}>
          <Card className="space-y-2 p-5">
            <h2 className="font-semibold">{delivery.title}</h2>
            <p>{delivery.reference} · {delivery.channel === "EMAIL" ? "Email" : "Push"}</p>
            <form action={replayNotification}><input type="hidden" name="id" value={delivery.id} /><button className={buttonClass}>Retry delivery</button></form>
          </Card>
        </li>
      ))}</ul>
    </main>
  );
}
