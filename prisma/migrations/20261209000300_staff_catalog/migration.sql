BEGIN;

ALTER TABLE "Canteen"
  ADD COLUMN "usesWeeklyHours" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "deactivatedAt" TIMESTAMP(3);

CREATE TABLE "CanteenHour" (
  "canteenId" TEXT NOT NULL REFERENCES "Canteen"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "weekday" INTEGER NOT NULL CHECK ("weekday" BETWEEN 0 AND 6),
  "opensMinute" INTEGER NOT NULL CHECK ("opensMinute" BETWEEN 0 AND 1439),
  "closesMinute" INTEGER NOT NULL CHECK ("closesMinute" BETWEEN 1 AND 1440),
  PRIMARY KEY ("canteenId", "weekday"),
  CHECK ("opensMinute" < "closesMinute")
);

CREATE TABLE "AuditEvent" (
  "id" TEXT PRIMARY KEY,
  "actorId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "action" TEXT NOT NULL,
  "targetId" TEXT NOT NULL,
  "changes" JSONB NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX "AuditEvent_createdAt_idx" ON "AuditEvent" ("createdAt");

COMMIT;
