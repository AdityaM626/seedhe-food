"use server";

import { notFound, redirect } from "next/navigation";
import { audit, formText, withAdmin } from "@/lib/admin-access";

export async function reviewRefund(form: FormData) {
  const id = formText(form, "id");
  const action = formText(form, "operation");
  const result = await withAdmin(null, async (database) => {
    const { tx, schema } = database;
    const [refund] = await tx<{ providerRefundId: string | null; status: string }[]>`
      SELECT "providerRefundId", "status" FROM ${tx(schema)}."Refund" WHERE "id" = ${id} FOR UPDATE
    `;
    if (!refund) notFound();
    if (action === "retry") {
      if (refund.status !== "FAILED" || refund.providerRefundId) return "unavailable";
      await tx`
        UPDATE ${tx(schema)}."Refund" SET "status" = 'QUEUED', "dueAt" = now(),
          "attempts" = 0, "claimUntil" = NULL, "claimToken" = NULL WHERE "id" = ${id}
      `;
    } else if (action !== "review") return "unavailable";

    await tx`UPDATE ${tx(schema)}."Refund" SET "reviewedAt" = now() WHERE "id" = ${id}`;
    await audit(database, action === "retry" ? "refund.retry-requested" : "refund.reviewed", id, {});
    return "saved";
  });
  redirect("/admin/refunds?status=" + result);
}
