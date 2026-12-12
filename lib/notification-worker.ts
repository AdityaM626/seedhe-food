import { randomUUID } from "node:crypto";
import type { DeliveryChannel, DeliveryStatus } from "@/generated/prisma/enums";
import { getDatabase } from "@/lib/database";
import { emailProvider, firebaseClientConfig, sendNotificationEmail, sendNotificationPush } from "@/lib/notification-providers";

type Job = { id: string; notificationId: string; channel: DeliveryChannel; destinationKey: string; attempts: number };
const maxAttempts = 5;

async function addDelayAlerts() {
  const { sql, schema } = getDatabase();
  await sql.begin(async (tx) => {
    const orders = await tx<{ id: string; eventKey: string }[]>`
      SELECT o."id", 'delay:' || current."id" AS "eventKey"
      FROM ${tx(schema)}."Order" AS o
      JOIN LATERAL (
        SELECT "id", "createdAt" FROM ${tx(schema)}."OrderStatusEvent"
        WHERE "orderId" = o."id" AND "status" = o."status" ORDER BY "createdAt" DESC LIMIT 1
      ) AS current ON true
      WHERE o."status" IN ('PENDING_APPROVAL', 'CONFIRMED', 'PREPARING')
        AND current."createdAt" < now() - CASE WHEN o."status" = 'PREPARING' THEN interval '15 minutes' ELSE interval '5 minutes' END
        AND NOT EXISTS (
          SELECT 1 FROM ${tx(schema)}."CustomerNotification" AS n WHERE n."eventKey" = 'delay:' || current."id"
        )
      ORDER BY current."createdAt" LIMIT 20 FOR UPDATE OF o SKIP LOCKED
    `;
    for (const order of orders) {
      await tx`SELECT ${tx(schema)}.seedhefood_notify(${order.id}, ${order.eventKey}, 'Your order is taking longer than expected')`;
    }
  });
}

async function deliver(job: Job): Promise<DeliveryStatus> {
  const { sql, schema } = getDatabase();
  const [destination] = await sql<{
    email: string; notificationEmail: boolean; title: string; reference: string; token: string | null;
  }[]>`
    SELECT u."email", u."notificationEmail", n."title", o."reference", p."token"
    FROM ${sql(schema)}."CustomerNotification" AS n
    JOIN ${sql(schema)}."User" AS u ON u."id" = n."userId" AND u."suspendedAt" IS NULL
    JOIN ${sql(schema)}."Order" AS o ON o."id" = n."orderId"
    LEFT JOIN ${sql(schema)}."PushSubscription" AS p ON p."id" = ${job.destinationKey} AND p."userId" = n."userId"
    WHERE n."id" = ${job.notificationId}
  `;
  if (!destination) return "SKIPPED";
  if (job.channel === "EMAIL") {
    if (!destination.notificationEmail || !emailProvider()) return "SKIPPED";
    await sendNotificationEmail(job.id, destination.email, destination.title, destination.reference);
    return "SENT";
  }
  if (!destination.token || !firebaseClientConfig()) return "SKIPPED";
  if (await sendNotificationPush(destination.token, job.notificationId)) return "SENT";
  await sql`DELETE FROM ${sql(schema)}."PushSubscription" WHERE "id" = ${job.destinationKey} AND "token" = ${destination.token}`;
  return "SKIPPED";
}

export async function runNotificationJobs() {
  await addDelayAlerts();
  const { sql, schema } = getDatabase();
  const claimToken = randomUUID();
  const jobs = await sql<Job[]>`
    WITH candidates AS (
      SELECT "id" FROM ${sql(schema)}."NotificationDelivery"
      WHERE "status" IN ('QUEUED', 'PROCESSING') AND "dueAt" <= now()
        AND ("claimUntil" IS NULL OR "claimUntil" <= now())
      ORDER BY "dueAt", "id" LIMIT 3 FOR UPDATE SKIP LOCKED
    )
    UPDATE ${sql(schema)}."NotificationDelivery" AS job
    SET "status" = 'PROCESSING', "attempts" = job."attempts" + 1,
      "claimToken" = ${claimToken}, "claimUntil" = now() + interval '45 seconds'
    FROM candidates WHERE job."id" = candidates."id"
    RETURNING job."id", job."notificationId", job."channel", job."destinationKey", job."attempts"
  `;
  await Promise.all(jobs.map(async (job) => {
    let status: DeliveryStatus;
    try {
      status = job.attempts > maxAttempts ? "FAILED" : await deliver(job);
    } catch {
      status = job.attempts >= maxAttempts ? "FAILED" : "QUEUED";
    }
    const delay = Math.min(300, 2 ** Math.min(job.attempts, maxAttempts));
    await sql`
      UPDATE ${sql(schema)}."NotificationDelivery"
      SET "status" = ${status}, "sentAt" = CASE WHEN ${status} = 'SENT' THEN now() ELSE "sentAt" END,
        "dueAt" = now() + (${delay}::int * interval '1 second'), "claimUntil" = NULL, "claimToken" = NULL
      WHERE "id" = ${job.id} AND "claimToken" = ${claimToken}
    `;
  }));
}
