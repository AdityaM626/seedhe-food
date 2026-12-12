import Link from "next/link";
import { signOut } from "@/app/account/actions";
import { AdminFeedback, AdminInput, buttonClass, fieldClass } from "@/components/admin-controls";
import { Card } from "@/components/ui/card";
import { withAdmin } from "@/lib/admin-access";
import { managePlatform } from "./actions";

type Canteen = { id: string; name: string; slug: string; deactivatedAt: Date | null };
type User = { id: string; name: string | null; email: string; role: string; canteenId: string | null; verifiedAt: Date | null; suspendedAt: Date | null };
type Event = { id: string; action: string; actorEmail: string; targetId: string; createdAt: Date };

const dateFormat = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" });

export default async function PlatformDashboard({ searchParams }: PageProps<"/admin">) {
  const { status } = await searchParams;
  const { canteens, users, events } = await withAdmin(null, async ({ tx, schema }) => {
    const canteens = await tx<Canteen[]>`SELECT "id", "name", "slug", "deactivatedAt" FROM ${tx(schema)}."Canteen" ORDER BY "name"`;
    const users = await tx<User[]>`
      SELECT "id", "name", "email", "role", "canteenId", "verifiedAt", "suspendedAt"
      FROM ${tx(schema)}."User" WHERE "role" <> 'SUPER_ADMIN' ORDER BY "email"
    `;
    const events = await tx<Event[]>`
      SELECT e."id", e."action", e."targetId", e."createdAt", u."email" AS "actorEmail"
      FROM ${tx(schema)}."AuditEvent" AS e JOIN ${tx(schema)}."User" AS u ON u."id" = e."actorId"
      ORDER BY e."createdAt" DESC, e."id" DESC LIMIT 20
    `;
    return { canteens, users, events };
  });

  return (
    <main id="main-content" tabIndex={-1} className="mx-auto max-w-5xl space-y-8 px-5 py-10">
      <header>
        <h1 className="text-4xl font-bold">Platform administration</h1>
        <form action={signOut} className="mt-4"><button className="cursor-pointer text-primary underline">Sign out</button></form>
        <Link href="/admin/refunds" className="mt-4 inline-block font-semibold text-primary">Test payment refunds</Link>
        <Link href="/admin/notifications" className="ml-4 font-semibold text-primary">Notification delivery</Link>
        <Link href="/admin/reviews" className="ml-4 font-semibold text-primary">Review moderation</Link>
        <Link href="/support" className="ml-4 font-semibold text-primary">Support tickets</Link>
        <Link href="/reports" className="ml-4 font-semibold text-primary">Reports</Link>
        <AdminFeedback status={status} />
      </header>
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold">Canteens</h2>
        {canteens.map((canteen) => (
          <Card key={canteen.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
            <p>{canteen.name} · {canteen.deactivatedAt ? "Inactive" : "Active"}</p>
            <form action={managePlatform}>
              <input type="hidden" name="id" value={canteen.id} />
              <button className={buttonClass} name="operation" value={canteen.deactivatedAt ? "reactivate" : "deactivate"}>
                {canteen.deactivatedAt ? "Reactivate" : "Deactivate"}
              </button>
            </form>
          </Card>
        ))}
        <Card className="p-5">
          <form action={managePlatform} className="grid gap-3 sm:grid-cols-2">
            <input type="hidden" name="operation" value="create-canteen" />
            <AdminInput label="Canteen name" name="name" required maxLength={100} />
            <AdminInput label="Canteen URL key" name="slug" required maxLength={64} pattern="[a-z0-9]+(?:-[a-z0-9]+)*" />
            <button className={buttonClass}>Create canteen</button>
          </form>
        </Card>
      </section>

      <section className="space-y-4">
        <h2 className="text-2xl font-semibold">Accounts and staff assignments</h2>
        <p className="text-muted-foreground">Assign a verified account to a canteen to grant Canteen Admin access.</p>
        {users.length === 0 && <p>No accounts found.</p>}
        {users.map((user) => (
          <Card key={user.id} className="space-y-3 p-4">
            <h3 className="font-semibold">{user.name ?? user.email}</h3>
            <p className="break-all text-sm text-muted-foreground">
              {user.email} · {user.role === "CANTEEN_ADMIN" ? "Canteen Admin" : "Customer"} · {user.suspendedAt ? "Suspended" : user.verifiedAt ? "Verified" : "Unverified"}
            </p>
            <div className="flex flex-wrap items-end gap-3">
              {user.verifiedAt && (
                <form action={managePlatform} className="flex flex-wrap items-end gap-3">
                  <input type="hidden" name="id" value={user.id} />
                  <label className="grid gap-1">
                    Canteen assignment
                    <select className={fieldClass} name="canteenId" defaultValue={user.canteenId ?? ""}>
                      <option value="">None (Customer)</option>
                      {canteens.filter((canteen) => !canteen.deactivatedAt || canteen.id === user.canteenId)
                        .map((canteen) => <option key={canteen.id} value={canteen.id}>{canteen.name}{canteen.deactivatedAt ? " (inactive)" : ""}</option>)}
                    </select>
                  </label>
                  <button className={buttonClass} name="operation" value="assign">Save assignment</button>
                </form>
              )}
              <form action={managePlatform}>
                <input type="hidden" name="id" value={user.id} />
                <button className="cursor-pointer rounded-lg border border-border px-4 py-2" name="operation" value={user.suspendedAt ? "restore" : "suspend"}>
                  {user.suspendedAt ? "Restore account" : "Suspend account"}
                </button>
              </form>
            </div>
          </Card>
        ))}
      </section>

      <section className="space-y-3">
        <h2 className="text-2xl font-semibold">Recent audit activity</h2>
        {events.length === 0 ? <p>No changes recorded yet.</p> : (
          <ul className="space-y-2">{events.map((event) => (
            <li key={event.id} className="rounded-lg border border-border p-3">
              <p>{event.action} · {event.actorEmail}</p>
              <p className="break-all text-sm text-muted-foreground">{dateFormat.format(event.createdAt)} IST · {event.targetId}</p>
            </li>
          ))}</ul>
        )}
      </section>
    </main>
  );
}
