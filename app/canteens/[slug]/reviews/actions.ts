"use server";

import { notFound, redirect } from "next/navigation";
import { formText } from "@/lib/admin-access";
import { withCustomer } from "@/lib/checkout";

export async function reportReview(slug: string, form: FormData) {
  const id = formText(form, "id");
  const reason = formText(form, "reason");
  const route = `/canteens/${slug}/reviews`;
  if (!reason || reason.length > 500) redirect(route + "?status=invalid");
  await withCustomer(async ({ tx, schema, actorId }) => {
    const [review] = await tx`
      SELECT r."id" FROM ${tx(schema)}."Review" AS r JOIN ${tx(schema)}."Order" AS o ON o."id" = r."orderId"
      JOIN ${tx(schema)}."Canteen" AS c ON c."id" = o."canteenId"
      WHERE r."id" = ${id} AND r."hiddenAt" IS NULL AND c."slug" = ${slug} AND c."deactivatedAt" IS NULL
    `;
    if (!review) notFound();
    await tx`
      INSERT INTO ${tx(schema)}."ReviewReport" ("reviewId", "reporterId", "reason")
      VALUES (${id}, ${actorId}, ${reason}) ON CONFLICT DO NOTHING
    `;
  });
  redirect(route + "?status=reported");
}
