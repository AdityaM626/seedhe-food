"use server";

import { randomUUID } from "node:crypto";
import { notFound, redirect } from "next/navigation";
import { audit, formText, validSlug, withAdmin, type AdminDatabase } from "@/lib/admin-access";

class InvalidInput extends Error {}

function position(form: FormData) {
  const value = formText(form, "position");
  if (!/^\d{1,4}$/.test(value)) throw new InvalidInput();
  return Number(value);
}

function minutes(value: string) {
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)) throw new InvalidInput();
  const [hour, minute] = value.split(":").map(Number);
  return hour * 60 + minute;
}

async function saveCategory(database: AdminDatabase, form: FormData) {
  const { tx, schema, canteenId } = database;
  const id = formText(form, "id");
  const name = formText(form, "name");
  const slug = formText(form, "slug");
  const order = position(form);
  if (!name || name.length > 100 || !validSlug(slug)) throw new InvalidInput();

  const [saved] = id
    ? await tx<{ id: string }[]>`
        UPDATE ${tx(schema)}."MenuCategory" SET "name" = ${name}, "slug" = ${slug}, "position" = ${order}
        WHERE "id" = ${id} AND "canteenId" = ${canteenId} RETURNING "id"
      `
    : await tx<{ id: string }[]>`
        INSERT INTO ${tx(schema)}."MenuCategory" ("id", "canteenId", "name", "slug", "position")
        VALUES (${randomUUID()}, ${canteenId}, ${name}, ${slug}, ${order}) RETURNING "id"
      `;
  if (!saved) notFound();
  await audit(database, id ? "category.updated" : "category.created", saved.id, { name, slug, position: order });
}

async function saveItem(database: AdminDatabase, form: FormData) {
  const { tx, schema, canteenId } = database;
  const id = formText(form, "id");
  const name = formText(form, "name");
  const slug = formText(form, "slug");
  const category = formText(form, "categoryId");
  const order = position(form);
  const rawPrice = formText(form, "price");
  if (!name || name.length > 100 || !validSlug(slug) || !/^\d{1,6}(?:\.\d{1,2})?$/.test(rawPrice)) throw new InvalidInput();

  const [rupees, fraction = ""] = rawPrice.split(".");
  const pricePaise = Number(rupees) * 100 + Number(fraction.padEnd(2, "0"));
  if (pricePaise < 1) throw new InvalidInput();

  const [saved] = id
    ? await tx<{ id: string }[]>`
        UPDATE ${tx(schema)}."MenuItem" AS item
        SET "name" = ${name}, "slug" = ${slug}, "pricePaise" = ${pricePaise},
            "position" = ${order}, "categoryId" = destination."id"
        FROM ${tx(schema)}."MenuCategory" AS source, ${tx(schema)}."MenuCategory" AS destination
        WHERE item."id" = ${id} AND NOT item."archived" AND source."id" = item."categoryId"
          AND source."canteenId" = ${canteenId}
          AND destination."id" = ${category} AND destination."canteenId" = ${canteenId}
        RETURNING item."id"
      `
    : await tx<{ id: string }[]>`
        INSERT INTO ${tx(schema)}."MenuItem" ("id", "categoryId", "slug", "name", "pricePaise", "position")
        SELECT ${randomUUID()}, "id", ${slug}, ${name}, ${pricePaise}, ${order}
        FROM ${tx(schema)}."MenuCategory"
        WHERE "id" = ${category} AND "canteenId" = ${canteenId}
        RETURNING "id"
      `;
  if (!saved) notFound();
  await audit(database, id ? "menu-item.updated" : "menu-item.created", saved.id, { name, slug, category, pricePaise, position: order });
}

async function setItemAvailability(database: AdminDatabase, form: FormData, operation: "sold-out" | "available" | "archive") {
  const { tx, schema, canteenId } = database;
  const ids = [...new Set(form.getAll("itemId").filter((value): value is string => typeof value === "string"))];
  if (!ids.length || ids.length > 100 || ids.some((id) => !id || id.length > 100)) throw new InvalidInput();
  const updated = await tx`
    UPDATE ${tx(schema)}."MenuItem" AS item
    SET "soldOut" = CASE WHEN ${operation === "archive"} THEN item."soldOut" ELSE ${operation === "sold-out"} END,
        "archived" = ${operation === "archive"}
    FROM ${tx(schema)}."MenuCategory" AS category
    WHERE item."categoryId" = category."id" AND category."canteenId" = ${canteenId}
      AND item."id" = ANY(${ids}::text[]) AND NOT item."archived"
    RETURNING item."id"
  `;
  if (updated.length !== ids.length) notFound();
  await audit(database, "menu-item." + operation, canteenId!, { itemIds: ids });
}

async function saveHours(database: AdminDatabase, form: FormData) {
  const { tx, schema, canteenId } = database;
  const hours = [];
  for (let weekday = 0; weekday < 7; weekday++) {
    const opens = formText(form, `opens-${weekday}`);
    const closes = formText(form, `closes-${weekday}`);
    if (!opens && !closes) continue;
    const opensMinute = minutes(opens);
    const closesMinute = minutes(closes);
    if (closesMinute <= opensMinute) throw new InvalidInput();
    hours.push({ canteenId, weekday, opensMinute, closesMinute });
  }

  const usesWeeklyHours = formText(form, "usesWeeklyHours") === "on";
  await tx`DELETE FROM ${tx(schema)}."CanteenHour" WHERE "canteenId" = ${canteenId}`;
  if (hours.length) await tx`INSERT INTO ${tx(schema)}."CanteenHour" ${tx(hours, "canteenId", "weekday", "opensMinute", "closesMinute")}`;
  await tx`UPDATE ${tx(schema)}."Canteen" SET "usesWeeklyHours" = ${usesWeeklyHours} WHERE "id" = ${canteenId}`;
  await audit(database, "canteen.hours-updated", canteenId!, {
    usesWeeklyHours,
    hours: hours.map(({ weekday, opensMinute, closesMinute }) => `${weekday}:${opensMinute}-${closesMinute}`),
  });
}

export async function updateCatalog(canteenSlug: string, form: FormData) {
  let status = "saved";
  try {
    await withAdmin(canteenSlug, async (database) => {
      const { tx, schema, canteenId } = database;
      const operation = formText(form, "operation");
      switch (operation) {
        case "category": return saveCategory(database, form);
        case "item": return saveItem(database, form);
        case "sold-out":
        case "available":
        case "archive": return setItemAvailability(database, form, operation);
        case "hours": return saveHours(database, form);
        case "order-policy": {
          const autoAccept = formText(form, "autoAccept") === "on";
          const orderCapacity = Number(formText(form, "orderCapacity"));
          const autoAcceptMaxItems = Number(formText(form, "autoAcceptMaxItems"));
          const autoAcceptMaxPaise = Number(formText(form, "autoAcceptMaxRupees")) * 100;
          if (!Number.isInteger(orderCapacity) || orderCapacity < 1 || orderCapacity > 200
            || !Number.isInteger(autoAcceptMaxItems) || autoAcceptMaxItems < 1 || autoAcceptMaxItems > 30
            || !Number.isInteger(autoAcceptMaxPaise) || autoAcceptMaxPaise < 100 || autoAcceptMaxPaise > 1000000000) {
            throw new InvalidInput();
          }
          await tx`
            UPDATE ${tx(schema)}."Canteen"
            SET "autoAccept" = ${autoAccept}, "orderCapacity" = ${orderCapacity},
                "autoAcceptMaxItems" = ${autoAcceptMaxItems}, "autoAcceptMaxPaise" = ${autoAcceptMaxPaise}
            WHERE "id" = ${canteenId}
          `;
          return audit(database, "canteen.order-policy-updated", canteenId!, {
            autoAccept, orderCapacity, autoAcceptMaxItems, autoAcceptMaxPaise,
          });
        }
        case "pause":
        case "resume": {
          const nextStatus = operation === "pause" ? "PAUSED" : "OPEN";
          await tx`UPDATE ${tx(schema)}."Canteen" SET "status" = ${nextStatus} WHERE "id" = ${canteenId}`;
          return audit(database, "canteen." + operation, canteenId!, { status: nextStatus });
        }
        default: throw new InvalidInput();
      }
    });
  } catch (error) {
    if (error instanceof InvalidInput) status = "invalid";
    else if (error instanceof Error && "code" in error && error.code === "23505") status = "duplicate";
    else throw error;
  }
  redirect(`/staff/${canteenSlug}?status=${status}`);
}
