"use server";

import { redirect } from "next/navigation";
import { formText } from "@/lib/admin-access";
import { cancelOrder } from "@/lib/checkout";

export async function requestCancellation(reference: string, form: FormData) {
  const reason = formText(form, "reason");
  const result = reason && reason.length <= 250 ? await cancelOrder(reference, reason) : "invalid";
  redirect(`/orders/${reference}?status=${result}`);
}
