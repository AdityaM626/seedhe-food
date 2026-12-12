import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { findSession, sessionCookie } from "@/lib/identity";

export async function currentAccount() {
  const token = (await cookies()).get(sessionCookie)?.value;
  return token ? findSession(token) : null;
}

export async function requireAccount() {
  const account = await currentAccount();
  if (!account) redirect("/account/sign-in");
  return account;
}

export async function requireCanteenAdmin(slug: string) {
  const account = await requireAccount();
  if (account.role !== "CANTEEN_ADMIN" || account.canteenSlug !== slug || !account.canteenActive) notFound();
  return account;
}

export async function requireSuperAdmin() {
  const account = await requireAccount();
  if (account.role !== "SUPER_ADMIN") notFound();
  return account;
}
