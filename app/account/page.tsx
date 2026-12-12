import Link from "next/link";
import { redirect } from "next/navigation";
import { requireAccount } from "@/lib/access";
import { Card } from "@/components/ui/card";
import { signOut } from "./actions";

export default async function AccountPage() {
  const account = await requireAccount();
  if (account.role === "SUPER_ADMIN") redirect("/admin");
  if (account.role === "CANTEEN_ADMIN" && account.canteenSlug) redirect(`/staff/${account.canteenSlug}${account.canteenActive ? "" : "/orders"}`);

  return (
    <main id="main-content" tabIndex={-1} className="mx-auto max-w-lg px-5 py-10">
      <h1 className="text-4xl font-bold">Your account</h1>
      <Card className="mt-6 space-y-2 p-6">
        <p>{account.name}</p>
        <p className="break-all">{account.email}</p>
        {account.universityId && <p>University ID {account.universityId}</p>}
        <Link href="/canteens" className="mt-3 inline-block font-semibold text-primary">Browse canteens</Link>
        <div className="flex flex-wrap gap-4 pt-3 font-semibold text-primary">
          <Link href="/cart">Your cart</Link>
          <Link href="/orders">Order history</Link>
          <Link href="/notifications">Notifications</Link>
          <Link href="/support">Support</Link>
          <Link href="/favorites">Favourites</Link>
        </div>
      </Card>
      <form action={signOut} className="mt-6">
        <button className="cursor-pointer font-semibold text-primary">Sign out</button>
      </form>
    </main>
  );
}
