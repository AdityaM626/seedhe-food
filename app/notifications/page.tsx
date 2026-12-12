import Link from "next/link";
import { buttonClass } from "@/components/admin-controls";
import { Card } from "@/components/ui/card";
import { LiveUpdates } from "@/components/live-updates";
import { PushPreferences } from "@/components/push-preferences";
import { withCustomer } from "@/lib/checkout";
import { emailProvider, firebaseClientConfig } from "@/lib/notification-providers";
import { notificationVersion } from "@/lib/notifications";
import { formatOrderTime } from "@/lib/order-display";
import { disablePush, markNotificationsRead, setEmailPreference } from "./actions";

type Entry = { id: string; title: string; reference: string; createdAt: Date; readAt: Date | null };

export default async function NotificationsPage() {
  const { list, settings, version } = await withCustomer(async (database) => {
    const { tx, schema, actorId } = database;
    const list = await tx<Entry[]>`
      SELECT n."id", n."title", n."createdAt", n."readAt", o."reference"
      FROM ${tx(schema)}."CustomerNotification" AS n JOIN ${tx(schema)}."Order" AS o ON o."id" = n."orderId"
      WHERE n."userId" = ${actorId} ORDER BY n."createdAt" DESC, n."id" DESC LIMIT 100
    `;
    const [settings] = await tx<{ email: boolean; devices: number }[]>`
      SELECT u."notificationEmail" AS "email", (SELECT count(*)::int FROM ${tx(schema)}."PushSubscription"
        WHERE "userId" = u."id") AS "devices"
      FROM ${tx(schema)}."User" AS u WHERE u."id" = ${actorId}
    `;
    return { list, settings, version: await notificationVersion(database) };
  });
  const push = firebaseClientConfig();
  return (
    <main id="main-content" tabIndex={-1} className="mx-auto max-w-3xl space-y-5 px-5 py-10">
      <Link href="/account" className="font-semibold text-primary">Back to account</Link>
      <h1 className="text-4xl font-bold">Notifications</h1>
      <LiveUpdates endpoint="/notifications/live" initialVersion={version} />
      <Card className="space-y-4 p-5">
        <h2 className="text-xl font-semibold">Delivery preferences</h2>
        <form action={setEmailPreference} className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2"><input type="checkbox" name="email" defaultChecked={settings.email} /> Email order updates and receipts</label>
          <button className={buttonClass}>Save email preference</button>
        </form>
        {!emailProvider() && <p className="text-sm text-muted-foreground">Email delivery is unavailable here. Order updates still appear below.</p>}
        {push ? <PushPreferences config={push} /> : <p className="text-sm text-muted-foreground">Push delivery is unavailable here.</p>}
        {settings.devices > 0 && <form action={disablePush}><button className="cursor-pointer font-semibold text-primary">Turn off push on all devices</button></form>}
      </Card>
      {list.some(({ readAt }) => !readAt) && <form action={markNotificationsRead}><button className={buttonClass}>Mark all as read</button></form>}
      {list.length === 0 && <p className="text-muted-foreground">No notifications yet.</p>}
      <ul className="space-y-3">
        {list.map((entry) => (
          <li key={entry.id}>
            <Card className="space-y-2 p-4">
              <h2 className="font-semibold">{entry.title}{!entry.readAt && <span className="ml-2 text-sm text-primary">Unread</span>}</h2>
              <p className="text-sm text-muted-foreground">{formatOrderTime(entry.createdAt)}</p>
              <Link href={`/orders/${entry.reference}`} className="font-semibold text-primary">View order {entry.reference}</Link>
            </Card>
          </li>
        ))}
      </ul>
    </main>
  );
}
