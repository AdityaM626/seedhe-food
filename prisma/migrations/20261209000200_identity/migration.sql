BEGIN;

CREATE TYPE "AuthPurpose" AS ENUM ('VERIFY', 'RESET');

ALTER TABLE "User"
  ADD COLUMN "name" TEXT,
  ADD COLUMN "universityId" TEXT,
  ADD COLUMN "passwordHash" TEXT,
  ADD COLUMN "verifiedAt" TIMESTAMP(3),
  ADD COLUMN "suspendedAt" TIMESTAMP(3);

CREATE UNIQUE INDEX "User_normalized_email_key" ON "User" (lower(btrim("email")));

CREATE TABLE "Session" (
  "tokenHash" TEXT PRIMARY KEY,
  "userId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "expiresAt" TIMESTAMP(3) NOT NULL
);
CREATE INDEX "Session_userId_idx" ON "Session" ("userId");

CREATE TABLE "AuthChallenge" (
  "userId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "purpose" "AuthPurpose" NOT NULL,
  "tokenHash" TEXT NOT NULL UNIQUE,
  "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  PRIMARY KEY ("userId", "purpose")
);

CREATE TABLE "AuthLimit" (
  "key" TEXT PRIMARY KEY,
  "hits" INTEGER NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL
);
CREATE INDEX "AuthLimit_expiresAt_idx" ON "AuthLimit" ("expiresAt");

COMMIT;
