"use server";

import { redirect } from "next/navigation";
import { rebuildCartFromOrder } from "@/lib/checkout";

export async function reorder(reference: string, form: FormData) {
  const value = form.get("revision");
  if (typeof value !== "string" || !/^(?:-1|\d{1,10})$/.test(value)) redirect(`/orders/${reference}/reorder?status=stale`);
  const result = await rebuildCartFromOrder(reference, Number(value));
  if (result.status === "reordered") redirect("/cart?status=reordered&skipped=" + result.skipped);
  redirect(`/orders/${reference}/reorder?status=${result.status}`);
}
