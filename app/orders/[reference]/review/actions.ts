"use server";

import { randomUUID } from "node:crypto";
import { notFound, redirect } from "next/navigation";
import { formText } from "@/lib/admin-access";
import { withCustomer } from "@/lib/checkout";

export async function submitReview(reference: string, form: FormData) {
  const rating = formText(form, "rating");
  const body = formText(form, "body");
  const anonymous = form.get("anonymous") === "on";
  const route = `/orders/${reference}/review`;
  const result = await withCustomer(async ({ tx, schema, actorId }) => {
    const [order] = await tx<{ id: string }[]>`
      SELECT "id" FROM ${tx(schema)}."Order"
      WHERE "reference" = ${reference} AND "customerId" = ${actorId} AND "status" = 'COLLECTED'
    `;
    if (!order) notFound();
    if (!/^[1-5]$/.test(rating) || !body || body.length > 1500) return "invalid";

    const items = await tx<{ id: string }[]>`SELECT "id" FROM ${tx(schema)}."OrderItem" WHERE "orderId" = ${order.id}`;
    const id = randomUUID();
    const ratings = items.flatMap((item) => {
      const value = formText(form, "item-" + item.id);
      return value ? [{ reviewId: id, orderItemId: item.id, rating: Number(value) }] : [];
    });
    if (ratings.some(({ rating }) => !Number.isInteger(rating) || rating < 1 || rating > 5)) return "invalid";

    const [review] = await tx`
      INSERT INTO ${tx(schema)}."Review" ("id", "orderId", "rating", "body", "anonymous")
      VALUES (${id}, ${order.id}, ${Number(rating)}, ${body}, ${anonymous})
      ON CONFLICT ("orderId") DO NOTHING RETURNING "id"
    `;
    if (!review) return "existing";
    if (ratings.length) await tx`INSERT INTO ${tx(schema)}."ReviewItemRating" ${tx(ratings, "reviewId", "orderItemId", "rating")}`;
    return "saved";
  });
  redirect(route + "?status=" + result);
}
