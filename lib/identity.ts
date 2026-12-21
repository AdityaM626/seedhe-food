import { randomUUID } from "node:crypto";
import type { Role } from "@/generated/prisma/enums";
import { getDatabase } from "@/lib/database";
import { hashPassword, hashToken, newToken, normalizeEmail, passwordMatches } from "@/lib/auth-crypto";
import { sendPasswordReset } from "@/lib/auth-mail";

export const sessionCookie = "seedhefood_session";
export const sessionSeconds = 60 * 60 * 24 * 7;

export function isUniversityEmail(email: string) {
  const domains = (process.env.AUTH_EMAIL_DOMAINS ?? "").toLowerCase().split(",").map((domain) => domain.trim());
  if (email.length > 254 || !/^[^\s@]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(email)) return false;
  const domain = email.split("@")[1];
  return domains.includes(domain) || domains.some((entry) => entry.startsWith("*.") && domain.endsWith(entry.slice(1)));
}

export function isPasswordValid(password: string) {
  return password.length >= 12 && password.length <= 128;
}

async function takeAttempt(action: string, email: string, limit: number) {
  const { sql, schema } = getDatabase();
  const key = hashToken(action + ":" + email);
  const [result] = await sql<{ hits: number }[]>`
    INSERT INTO ${sql(schema)}."AuthLimit" AS limits ("key", "hits", "expiresAt")
    VALUES (${key}, 1, now() + interval '15 minutes')
    ON CONFLICT ("key") DO UPDATE SET
      "hits" = CASE WHEN limits."expiresAt" <= now() THEN 1 ELSE limits."hits" + 1 END,
      "expiresAt" = CASE WHEN limits."expiresAt" <= now() THEN excluded."expiresAt" ELSE limits."expiresAt" END
    WHERE limits."expiresAt" <= now() OR limits."hits" < ${limit}
    RETURNING "hits"
  `;
  return Boolean(result);
}

async function issueChallenge(userId: string, email: string) {
  const { sql, schema } = getDatabase();
  const token = newToken();
  const tokenHash = hashToken(token);
  const [created] = await sql`
    INSERT INTO ${sql(schema)}."AuthChallenge" AS previous ("userId", "purpose", "tokenHash", "expiresAt")
    VALUES (${userId}, 'RESET', ${tokenHash}, now() + interval '15 minutes')
    ON CONFLICT ("userId", "purpose") DO UPDATE SET
      "tokenHash" = excluded."tokenHash", "issuedAt" = now(), "expiresAt" = excluded."expiresAt"
    WHERE previous."issuedAt" <= now() - interval '60 seconds'
    RETURNING "userId"
  `;
  if (!created) return;
  try {
    await sendPasswordReset(email, token);
  } catch (error) {
    await sql`DELETE FROM ${sql(schema)}."AuthChallenge" WHERE "tokenHash" = ${tokenHash}`;
    throw error;
  }
}

export async function registerCustomer(email: string, name: string, universityId: string, password: string) {
  if (!await takeAttempt("register", email, 5)) return false;
  const { sql, schema } = getDatabase();
  const passwordHash = await hashPassword(password);
  const [customer] = await sql`
    INSERT INTO ${sql(schema)}."User" AS existing ("id", "email", "name", "universityId", "passwordHash")
    VALUES (${randomUUID()}, ${email}, ${name}, ${universityId}, ${passwordHash})
    ON CONFLICT (lower(btrim("email"))) DO UPDATE SET
      "name" = excluded."name", "universityId" = excluded."universityId", "passwordHash" = excluded."passwordHash"
    WHERE existing."role" = 'CUSTOMER' AND existing."verifiedAt" IS NULL
      AND existing."passwordHash" IS NULL AND existing."suspendedAt" IS NULL
    RETURNING "id"
  `;
  return Boolean(customer);
}

export async function requestPasswordReset(email: string) {
  if (!await takeAttempt("reset", email, 5)) return;
  const { sql, schema } = getDatabase();
  const [user] = await sql<{ id: string }[]>`
    SELECT "id" FROM ${sql(schema)}."User"
    WHERE lower(btrim("email")) = ${email} AND "suspendedAt" IS NULL
      AND "passwordHash" IS NOT NULL AND ("role" = 'CUSTOMER' OR "verifiedAt" IS NOT NULL)
  `;
  if (user) await issueChallenge(user.id, email);
}

export async function completePasswordReset(token: string, password: string) {
  if (!isPasswordValid(password) || !/^[a-f0-9]{64}$/.test(token)) return false;
  const { sql, schema } = getDatabase();
  const tokenHash = hashToken(token);
  const [active] = await sql`
    SELECT 1 FROM ${sql(schema)}."AuthChallenge"
    WHERE "tokenHash" = ${tokenHash} AND "purpose" = 'RESET' AND "expiresAt" > now()
  `;
  if (!active) return false;

  const passwordHash = await hashPassword(password);
  return sql.begin(async (transaction) => {
    const [challenge] = await transaction<{ userId: string }[]>`
      DELETE FROM ${transaction(schema)}."AuthChallenge"
      WHERE "tokenHash" = ${tokenHash} AND "purpose" = 'RESET' AND "expiresAt" > now()
      RETURNING "userId"
    `;
    if (!challenge) return false;
    const [user] = await transaction`
      UPDATE ${transaction(schema)}."User"
      SET "passwordHash" = ${passwordHash}, "verifiedAt" = coalesce("verifiedAt", now())
      WHERE "id" = ${challenge.userId} AND "suspendedAt" IS NULL
      RETURNING "id"
    `;
    if (!user) return false;
    await transaction`DELETE FROM ${transaction(schema)}."Session" WHERE "userId" = ${challenge.userId}`;
    return true;
  });
}

export async function createSession(email: string, password: string) {
  if (!await takeAttempt("login", email, 8)) return null;
  const { sql, schema } = getDatabase();
  const [user] = await sql<{ id: string; passwordHash: string | null }[]>`
    SELECT "id", "passwordHash" FROM ${sql(schema)}."User"
    WHERE lower(btrim("email")) = ${email} AND "suspendedAt" IS NULL
      AND ("role" = 'CUSTOMER' OR "verifiedAt" IS NOT NULL)
  `;
  if (!await passwordMatches(password, user?.passwordHash ?? null) || !user) return null;
  const token = newToken();
  const [session] = await sql`
    INSERT INTO ${sql(schema)}."Session" ("tokenHash", "userId", "expiresAt")
    SELECT ${hashToken(token)}, "id", now() + interval '7 days'
    FROM ${sql(schema)}."User"
    WHERE "id" = ${user.id} AND "passwordHash" = ${user.passwordHash} AND "suspendedAt" IS NULL
    FOR UPDATE
    RETURNING "tokenHash"
  `;
  return session ? token : null;
}

export type Account = {
  id: string;
  email: string;
  name: string | null;
  universityId: string | null;
  role: Role;
  canteenSlug: string | null;
  canteenName: string | null;
  canteenActive: boolean;
};

export async function findSession(token: string) {
  if (!/^[a-f0-9]{64}$/.test(token)) return null;
  const { sql, schema } = getDatabase();
  const [account] = await sql<Account[]>`
    SELECT u."id", u."email", u."name", u."universityId", u."role",
      c."slug" AS "canteenSlug", c."name" AS "canteenName",
      (c."id" IS NOT NULL AND c."deactivatedAt" IS NULL) AS "canteenActive"
    FROM ${sql(schema)}."Session" AS s
    JOIN ${sql(schema)}."User" AS u ON u."id" = s."userId"
    LEFT JOIN ${sql(schema)}."Canteen" AS c ON c."id" = u."canteenId"
    WHERE s."tokenHash" = ${hashToken(token)} AND s."expiresAt" > now()
      AND (u."role" = 'CUSTOMER' OR u."verifiedAt" IS NOT NULL) AND u."suspendedAt" IS NULL
  `;
  return account ?? null;
}

export async function revokeSession(token: string) {
  const { sql, schema } = getDatabase();
  await sql`DELETE FROM ${sql(schema)}."Session" WHERE "tokenHash" = ${hashToken(token)}`;
}

export { normalizeEmail };
