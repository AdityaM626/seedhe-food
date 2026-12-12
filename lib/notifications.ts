import type { AdminDatabase } from "@/lib/admin-access";

export async function notificationVersion({ tx, schema, actorId }: AdminDatabase) {
  const [row] = await tx<{ version: string }[]>`
    SELECT coalesce(max("createdAt")::text, '') || ':' || count(*) || ':' ||
      count(*) FILTER (WHERE "readAt" IS NULL) AS "version"
    FROM ${tx(schema)}."CustomerNotification" WHERE "userId" = ${actorId}
  `;
  return row.version;
}
