"use server";

import { notFound, redirect } from "next/navigation";
import { audit, formText, withStaffOrders } from "@/lib/admin-access";
import { cancelKitchenOrder, changePickup, confirmCash, kitchenTransition, lockKitchenOrder } from "@/lib/kitchen";

export async function staffOrderAction(slug: string, form: FormData) {
  const operation = formText(form, "operation");
  const reference = formText(form, "reference");
  const reason = formText(form, "reason");
  const result = await withStaffOrders(slug, async (database) => {
    const order = await lockKitchenOrder(database, reference);
    if (!order) notFound();
    switch (operation) {
      case "accept":
      case "start":
      case "ready":
        return kitchenTransition(database, order, operation);
      case "reject":
        if (!reason || reason.length > 250) return "invalid";
        return kitchenTransition(database, order, operation, reason);
      case "cancel":
        if (!reason || reason.length > 250) return "invalid";
        return cancelKitchenOrder(database, order, reason);
      case "pay":
        return confirmCash(database, order);
      case "collect": {
        const code = formText(form, "code");
        if (!/^\d{6}$/.test(code)) return "invalid";
        return changePickup(database, order, operation, code);
      }
      case "uncollected":
        if (!reason || reason.length > 250) return "invalid";
        return changePickup(database, order, operation, reason);
      case "reissue":
        return changePickup(database, order, operation, "");
      default:
        return "invalid";
    }
  });
  redirect(`/staff/${slug}/orders?status=${result}`);
}

export async function bulkKitchenAction(slug: string, form: FormData) {
  const operation = formText(form, "operation");
  const references = [...new Set(form.getAll("reference").filter((value): value is string =>
    typeof value === "string" && /^[A-F0-9]{16}$/.test(value)
  ))].sort();

  const result = await withStaffOrders(slug, async (database) => {
    if ((operation !== "start" && operation !== "ready") || !references.length || references.length > 50) return null;
    let updated = 0;
    for (const reference of references) {
      const order = await lockKitchenOrder(database, reference);
      if (order && await kitchenTransition(database, order, operation) === "saved") updated++;
    }
    return { updated, skipped: references.length - updated };
  });
  redirect(`/staff/${slug}/orders${result ? `?updated=${result.updated}&skipped=${result.skipped}` : "?status=invalid"}`);
}

export async function setKitchenPause(slug: string, form: FormData) {
  const operation = formText(form, "operation");
  await withStaffOrders(slug, async (database) => {
    if (operation !== "pause" && operation !== "resume") return;
    const { tx, schema, canteenId } = database;
    if (!canteenId) notFound();
    const status = operation === "pause" ? "PAUSED" : "OPEN";
    const [canteen] = await tx`UPDATE ${tx(schema)}."Canteen" SET "status" = ${status}
      WHERE "id" = ${canteenId} AND "deactivatedAt" IS NULL RETURNING "id"`;
    if (!canteen) notFound();
    await audit(database, "canteen." + operation, canteenId, { status });
  });
  redirect(`/staff/${slug}/orders`);
}
