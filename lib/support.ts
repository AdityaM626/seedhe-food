import { randomUUID } from "node:crypto";
import { notFound } from "next/navigation";
import type { Role, SupportKind, SupportStatus } from "@/generated/prisma/enums";
import { requireAccount } from "@/lib/access";
import { audit, withAdmin, withStaffOrders, type AdminDatabase } from "@/lib/admin-access";
import { withCustomer } from "@/lib/checkout";

export type SupportDatabase = AdminDatabase & { role: Role };

export async function withSupport<T>(operation: (database: SupportDatabase) => Promise<T>) {
  const account = await requireAccount();
  if (account.role === "CUSTOMER") return withCustomer((database) => operation({ ...database, role: "CUSTOMER" }));
  if (account.role === "SUPER_ADMIN") return withAdmin(null, (database) => operation({ ...database, role: "SUPER_ADMIN" }));
  if (!account.canteenSlug) notFound();
  return withStaffOrders(account.canteenSlug, (database) => operation({ ...database, role: "CANTEEN_ADMIN" }));
}

export function ticketScope({ tx, actorId, canteenId, role }: SupportDatabase) {
  if (role === "CUSTOMER") return tx`o."customerId" = ${actorId}`;
  if (role === "CANTEEN_ADMIN") return tx`o."canteenId" = ${canteenId}`;
  return tx`true`;
}

export type Ticket = {
  id: string; title: string; status: SupportStatus; kind: SupportKind;
  reference: string; canteen: string; escalateAt: Date; createdAt: Date;
};

export async function getTicket(database: SupportDatabase, id: string, write = false) {
  const { tx, schema } = database;
  const [ticket] = await tx<Ticket[]>`
    SELECT t."id", t."title", t."status", t."kind", t."createdAt", t."escalateAt", o."reference", c."name" AS "canteen"
    FROM ${tx(schema)}."SupportTicket" AS t JOIN ${tx(schema)}."Order" AS o ON o."id" = t."orderId"
    JOIN ${tx(schema)}."Canteen" AS c ON c."id" = o."canteenId"
    WHERE t."id" = ${id} AND ${ticketScope(database)}
    ${write ? tx`FOR UPDATE OF t` : tx`FOR SHARE OF t`}
  `;
  if (!ticket) notFound();
  return ticket;
}

export const supportStatus = { OPEN: "Open", ESCALATED: "Escalated to Super Admin", CLOSED: "Closed" } as const;
export const supportKind = { ISSUE: "Order issue", REFUND_REQUEST: "Refund request" } as const;
export const supportRole = { CUSTOMER: "Customer", CANTEEN_ADMIN: "Canteen staff", SUPER_ADMIN: "Super Admin" } as const;

export function evidenceEnabled() {
  return process.env.SUPPORT_LOCAL_EVIDENCE === "1";
}

type Evidence = { name: string; mediaType: string; bytes: Buffer };
const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export async function parseEvidence(value: FormDataEntryValue | null): Promise<Evidence | null | false> {
  if (value === null || (typeof value !== "string" && value.size === 0)) return null;
  if (typeof value === "string" || !evidenceEnabled() || value.size < 8 || value.size > 524288) return false;
  const bytes = Buffer.from(await value.arrayBuffer());
  const isPng = value.type === "image/png" && bytes.subarray(0, 8).equals(png);
  const isJpeg = value.type === "image/jpeg" && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (!isPng && !isJpeg) return false;
  const stem = value.name.replace(/\.[^.]*$/, "").replace(/[^a-zA-Z0-9_-]/g, "-").slice(0, 64) || "evidence";
  return { name: stem + (isPng ? ".png" : ".jpg"), mediaType: value.type, bytes };
}

export async function addSupportMessage(database: SupportDatabase, ticketId: string, body: string, evidence: Evidence | null) {
  const { tx, schema, actorId, role } = database;
  const messageId = randomUUID();
  await tx`
    INSERT INTO ${tx(schema)}."SupportMessage" ("id", "ticketId", "authorId", "authorRole", "body")
    VALUES (${messageId}, ${ticketId}, ${actorId}, ${role}, ${body})
  `;
  if (!evidence) return;
  const [total] = await tx<{ count: number }[]>`
    SELECT count(*)::int FROM ${tx(schema)}."SupportEvidence" AS e JOIN ${tx(schema)}."SupportMessage" AS m ON m."id" = e."messageId"
    WHERE m."ticketId" = ${ticketId}
  `;
  if (total.count >= 3) throw new EvidenceLimit();
  await tx`
    INSERT INTO ${tx(schema)}."SupportEvidence" ("id", "messageId", "name", "mediaType", "bytes")
    VALUES (${randomUUID()}, ${messageId}, ${evidence.name}, ${evidence.mediaType}, ${evidence.bytes})
  `;
}

export class EvidenceLimit extends Error {}

export async function ticketEvent(database: SupportDatabase, id: string, status: SupportStatus) {
  const { tx, schema, actorId } = database;
  await tx`
    INSERT INTO ${tx(schema)}."SupportEvent" ("id", "ticketId", "actorId", "status")
    VALUES (${randomUUID()}, ${id}, ${actorId}, ${status})
  `;
  if (status !== "OPEN") await audit(database, "support." + status.toLowerCase(), id, {});
}

export async function ticketVersion(database: SupportDatabase, ticket: Ticket) {
  const { tx, schema } = database;
  const [version] = await tx<{ version: string }[]>`
    SELECT ${ticket.status} || ':' || count(*) || ':' || coalesce(max("createdAt")::text, '') AS "version"
    FROM ${tx(schema)}."SupportMessage" WHERE "ticketId" = ${ticket.id}
  `;
  return version.version;
}
