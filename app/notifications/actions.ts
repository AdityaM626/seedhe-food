"use server";

import { randomUUID } from "node:crypto";
import { redirect } from "next/navigation";
import { withCustomer } from "@/lib/checkout";
import { firebaseClientConfig } from "@/lib/notification-providers";

export async function markNotificationsRead() {
  await withCustomer(async ({ tx, schema, actorId }) => {
    await tx`UPDATE ${tx(schema)}."CustomerNotification" SET "readAt" = now() WHERE "userId" = ${actorId} AND "readAt" IS NULL`;
  });
  redirect("/notifications");
}

export async function setEmailPreference(form: FormData) {
  const enabled = form.get("email") === "on";
  await withCustomer(async ({ tx, schema, actorId }) => {
    await tx`UPDATE ${tx(schema)}."User" SET "notificationEmail" = ${enabled} WHERE "id" = ${actorId}`;
  });
  redirect("/notifications");
}

export async function registerPushToken(token: string) {
  if (!firebaseClientConfig() || typeof token !== "string" || !/^[a-zA-Z0-9:_\-.]{20,4096}$/.test(token)) return false;
  await withCustomer(async ({ tx, schema, actorId }) => {
    await tx`
      INSERT INTO ${tx(schema)}."PushSubscription" ("id", "userId", "token")
      VALUES (${randomUUID()}, ${actorId}, ${token})
      ON CONFLICT ("token") DO UPDATE SET "userId" = excluded."userId"
    `;
  });
  return true;
}

export async function disablePush() {
  await withCustomer(async ({ tx, schema, actorId }) => {
    await tx`DELETE FROM ${tx(schema)}."PushSubscription" WHERE "userId" = ${actorId}`;
  });
  redirect("/notifications");
}
