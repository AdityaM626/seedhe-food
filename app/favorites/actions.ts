"use server";

import { redirect } from "next/navigation";
import { withCustomer } from "@/lib/checkout";
import { formText, validSlug } from "@/lib/admin-access";

export async function setFavorite(destination: string, form: FormData) {
  const itemId = formText(form, "itemId");
  if (itemId && itemId.length <= 100) {
    await withCustomer(async ({ tx, schema, actorId }) => {
      if (formText(form, "operation") === "remove") {
        await tx`DELETE FROM ${tx(schema)}."Favorite" WHERE "userId" = ${actorId} AND "menuItemId" = ${itemId}`;
      } else if (formText(form, "operation") === "save") {
        await tx`
          INSERT INTO ${tx(schema)}."Favorite" ("userId", "menuItemId")
          SELECT ${actorId}, i."id" FROM ${tx(schema)}."MenuItem" AS i
          JOIN ${tx(schema)}."MenuCategory" AS g ON g."id" = i."categoryId"
          JOIN ${tx(schema)}."Canteen" AS c ON c."id" = g."canteenId"
          WHERE i."id" = ${itemId} AND NOT i."archived" AND c."deactivatedAt" IS NULL ON CONFLICT DO NOTHING
        `;
      }
    });
  }
  redirect(validSlug(destination) ? "/canteens/" + destination : "/favorites");
}
