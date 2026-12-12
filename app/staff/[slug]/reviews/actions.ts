"use server";

import { notFound, redirect } from "next/navigation";
import { audit, formText, withStaffOrders } from "@/lib/admin-access";

export async function replyToReview(slug: string, form: FormData) {
  const id = formText(form, "id");
  const reply = formText(form, "reply");
  const route = `/staff/${slug}/reviews`;
  if (!reply || reply.length > 1000) redirect(route + "?status=invalid");
  await withStaffOrders(slug, async (database) => {
    const { tx, schema, canteenId } = database;
    const [row] = await tx`
      UPDATE ${tx(schema)}."Review" AS r SET "reply" = ${reply}
      FROM ${tx(schema)}."Order" AS o WHERE r."id" = ${id} AND r."orderId" = o."id"
        AND o."canteenId" = ${canteenId} AND r."hiddenAt" IS NULL RETURNING r."id"
    `;
    if (!row) notFound();
    await audit(database, "review.staff-replied", id, {});
  });
  redirect(route + "?status=saved");
}
