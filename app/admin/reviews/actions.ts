"use server";

import { notFound, redirect } from "next/navigation";
import { audit, formText, withAdmin } from "@/lib/admin-access";

export async function moderateReview(form: FormData) {
  const id = formText(form, "id");
  const operation = formText(form, "operation");
  const reason = formText(form, "reason");
  if (!reason || reason.length > 500 || (operation !== "hide" && operation !== "restore")) redirect("/admin/reviews?status=invalid");
  await withAdmin(null, async (database) => {
    const { tx, schema } = database;
    const [review] = await tx<{ hidden: boolean }[]>`
      SELECT "hiddenAt" IS NOT NULL AS "hidden" FROM ${tx(schema)}."Review" WHERE "id" = ${id} FOR UPDATE
    `;
    if (!review) notFound();
    const hide = operation === "hide";
    if (review.hidden !== hide) {
      await tx`UPDATE ${tx(schema)}."Review" SET "hiddenAt" = CASE WHEN ${hide} THEN now() ELSE NULL END WHERE "id" = ${id}`;
      await audit(database, "review." + operation, id, { reason });
    }
  });
  redirect("/admin/reviews?status=saved");
}
