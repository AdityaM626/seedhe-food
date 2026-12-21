"use server";

import { redirect } from "next/navigation";
import { addCartItem, quoteCart, setCartQuantity, submitOrder } from "@/lib/checkout";
import { activeProvider } from "@/lib/payment-provider";
import { formText } from "@/lib/admin-access";

function revision(form: FormData) {
  const value = formText(form, "revision");
  return /^\d{1,10}$/.test(value) ? Number(value) : -1;
}

export async function addToCart(form: FormData) {
  const id = formText(form, "itemId");
  const status = await addCartItem(id);
  if (status === "confirm") redirect("/cart?replace=" + encodeURIComponent(id));
  redirect("/cart?status=" + status);
}

export async function changeCartContents(form: FormData) {
  const action = formText(form, "operation");
  const id = formText(form, "itemId");
  const cartRevision = revision(form);
  let status = "invalid";

  if (action === "replace") status = await addCartItem(id, cartRevision);
  if (action === "quote") status = await quoteCart(cartRevision);
  if (action === "quantity" || action === "remove") {
    const value = action === "remove" ? "0" : formText(form, "quantity");
    if (/^\d{1,2}$/.test(value)) status = await setCartQuantity(id, Number(value), cartRevision);
  }

  redirect("/cart?status=" + status);
}

export async function placeOrder(form: FormData) {
  const key = formText(form, "quoteKey");
  if (!/^[a-f0-9-]{36}$/.test(key)) redirect("/cart?status=stale");
  const method = formText(form, "method") === "online" ? "ONLINE" : "CASH";
  const result = await submitOrder(key, method, activeProvider(), formText(form, "slot"));
  if ("reference" in result) redirect("/orders/" + result.reference);
  redirect("/cart?status=" + result.error);
}
