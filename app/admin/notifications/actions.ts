"use server";

import { redirect } from "next/navigation";
import { audit, formText, withAdmin } from "@/lib/admin-access";

export async function replayNotification(form: FormData) {
  const id = formText(form, "id");
  const queued = await withAdmin(null, async (database) => {
    const { tx, schema } = database;
    const [delivery] = await tx`
      UPDATE ${tx(schema)}."NotificationDelivery"
      SET "status" = 'QUEUED', "dueAt" = now(), "attempts" = 0, "claimUntil" = NULL, "claimToken" = NULL
      WHERE "id" = ${id} AND "status" = 'FAILED' RETURNING "id"
    `;
    if (delivery) await audit(database, "notification.replay", id, {});
    return Boolean(delivery);
  });
  redirect("/admin/notifications?status=" + (queued ? "queued" : "unchanged"));
}
