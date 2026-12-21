import { randomBytes, randomUUID } from "node:crypto";
import { notFound } from "next/navigation";
import type { CanteenStatus, OrderStatus, PaymentMethod, PaymentProvider } from "@/generated/prisma/enums";
import { withRole, type AdminDatabase } from "@/lib/admin-access";
import { hashToken } from "@/lib/auth-crypto";
import { refundSettlement } from "@/lib/refund-queue";
import { effectiveStatus, pickupSlots } from "@/lib/canteens";

const maxPerItem = 10;
const maxCartItems = 30;
const quoteDurationMs = 10 * 60 * 1000;

type Cart = {
  id: string;
  canteenId: string;
  canteenName: string;
  canteenSlug: string;
  revision: number;
  quoteKey: string | null;
  quoteHash: string | null;
  quotedAt: Date | null;
};

type Item = {
  id: string;
  name: string;
  pricePaise: number;
  quantity: number;
  available: boolean;
};

type CheckoutCanteen = {
  status: CanteenStatus;
  autoAccept: boolean;
  autoAcceptMaxItems: number;
  autoAcceptMaxPaise: number;
  orderCapacity: number;
};

export function withCustomer<T>(operation: (database: AdminDatabase) => Promise<T>) {
  return withRole("CUSTOMER", null, operation);
}

async function loadCart({ tx, schema, actorId }: AdminDatabase) {
  const [cart] = await tx<Cart[]>`
    SELECT a."id", a."canteenId", c."name" AS "canteenName", c."slug" AS "canteenSlug",
      a."revision", a."quoteKey", a."quoteHash", a."quotedAt"
    FROM ${tx(schema)}."Cart" AS a JOIN ${tx(schema)}."Canteen" AS c ON c."id" = a."canteenId"
    WHERE a."customerId" = ${actorId}
  `;
  return cart;
}

async function loadItems({ tx, schema }: AdminDatabase, cart: Cart) {
  return tx<Item[]>`
    SELECT i."id", i."name", i."pricePaise", ci."quantity",
      (NOT i."soldOut" AND NOT i."archived" AND category."canteenId" = ${cart.canteenId}) AS "available"
    FROM ${tx(schema)}."CartItem" AS ci JOIN ${tx(schema)}."MenuItem" AS i ON i."id" = ci."menuItemId"
    JOIN ${tx(schema)}."MenuCategory" AS category ON category."id" = i."categoryId"
    WHERE ci."cartId" = ${cart.id} ORDER BY i."id"
  `;
}

async function lookupItem({ tx, schema }: AdminDatabase, id: string) {
  const [item] = await tx<{ name: string; canteenId: string; canteenName: string; available: boolean }[]>`
    SELECT item."name", c."id" AS "canteenId", c."name" AS "canteenName",
      (NOT item."soldOut" AND NOT item."archived" AND c."deactivatedAt" IS NULL AND ${effectiveStatus()} = 'OPEN') AS "available"
    FROM ${tx(schema)}."MenuItem" AS item
    JOIN ${tx(schema)}."MenuCategory" AS category ON category."id" = item."categoryId"
    JOIN ${tx(schema)}."Canteen" AS c ON c."id" = category."canteenId"
    WHERE item."id" = ${id}
  `;
  return item;
}

function totals(items: Item[]) {
  return items.reduce((sum, item) => ({
    quantity: sum.quantity + item.quantity,
    paise: sum.paise + item.quantity * item.pricePaise,
  }), { quantity: 0, paise: 0 });
}

function fingerprint(cart: Cart, items: Item[]) {
  return hashToken(JSON.stringify([cart.canteenId, cart.revision, items]));
}

function hasFreshQuote(cart: Cart, items: Item[]) {
  return Boolean(cart.quoteKey && cart.quotedAt && Date.now() - cart.quotedAt.getTime() <= quoteDurationMs
    && cart.quoteHash === fingerprint(cart, items));
}

async function changeCart({ tx, schema }: AdminDatabase, cartId: string) {
  await tx`
    UPDATE ${tx(schema)}."Cart"
    SET "revision" = "revision" + 1, "quoteKey" = NULL, "quoteHash" = NULL, "quotedAt" = NULL
    WHERE "id" = ${cartId}
  `;
}

export async function cartView(replacementId: string) {
  return withCustomer(async (database) => {
    const cart = await loadCart(database);
    const items = cart ? await loadItems(database, cart) : [];
    const replacement = replacementId && replacementId.length <= 100 ? await lookupItem(database, replacementId) : null;
    const canteen = cart ? await checkoutCanteen(database, cart.canteenId) : null;
    return {
      cart,
      slots: cart && hasFreshQuote(cart, items) ? await pickupSlots(database, cart.canteenId) : [],
      items,
      replacement: replacement?.available && replacement.canteenId !== cart?.canteenId && items.length ? replacement : null,
      totalPaise: totals(items).paise,
      canCheckout: canteen?.status === "OPEN" && items.length > 0 && items.every((item) => item.available),
      quoteKey: cart && hasFreshQuote(cart, items) ? cart.quoteKey : null,
    };
  });
}

export async function addCartItem(menuItemId: string, replaceRevision?: number) {
  if (!menuItemId || menuItemId.length > 100) return "invalid";
  return withCustomer(async (database) => {
    const { tx, schema, actorId } = database;
    const item = await lookupItem(database, menuItemId);
    if (!item?.available) return "unavailable";
    const cart = await loadCart(database);
    const items = cart ? await loadItems(database, cart) : [];
    const switching = Boolean(cart && cart.canteenId !== item.canteenId);
    if (switching && items.length && replaceRevision === undefined) return "confirm";
    if (replaceRevision !== undefined && (!switching || !items.length || cart?.revision !== replaceRevision)) return "stale";

    const cartId = cart?.id ?? randomUUID();
    const sameItem = items.find(({ id }) => id === menuItemId);
    if (!switching && ((sameItem?.quantity ?? 0) >= maxPerItem || totals(items).quantity >= maxCartItems)) return "limit";
    if (!cart) {
      await tx`INSERT INTO ${tx(schema)}."Cart" ("id", "customerId", "canteenId") VALUES (${cartId}, ${actorId}, ${item.canteenId})`;
    } else if (switching) {
      await tx`DELETE FROM ${tx(schema)}."CartItem" WHERE "cartId" = ${cartId}`;
      await tx`UPDATE ${tx(schema)}."Cart" SET "canteenId" = ${item.canteenId} WHERE "id" = ${cartId}`;
    }

    await tx`
      INSERT INTO ${tx(schema)}."CartItem" AS line ("cartId", "menuItemId", "quantity") VALUES (${cartId}, ${menuItemId}, 1)
      ON CONFLICT ("cartId", "menuItemId") DO UPDATE SET "quantity" = line."quantity" + 1
    `;
    await changeCart(database, cartId);
    return "added";
  });
}

export async function setCartQuantity(menuItemId: string, quantity: number, revision: number) {
  if (!Number.isInteger(quantity) || quantity < 0 || quantity > maxPerItem) return "invalid";
  return withCustomer(async (database) => {
    const { tx, schema } = database;
    const cart = await loadCart(database);
    if (!cart || cart.revision !== revision) return "stale";
    const items = await loadItems(database, cart);
    const item = items.find(({ id }) => id === menuItemId);
    if (!item) return "stale";
    if (quantity > item.quantity && !(await lookupItem(database, menuItemId))?.available) return "unavailable";
    if (totals(items).quantity - item.quantity + quantity > maxCartItems) return "limit";
    if (quantity === 0) {
      await tx`DELETE FROM ${tx(schema)}."CartItem" WHERE "cartId" = ${cart.id} AND "menuItemId" = ${menuItemId}`;
    } else {
      await tx`UPDATE ${tx(schema)}."CartItem" SET "quantity" = ${quantity} WHERE "cartId" = ${cart.id} AND "menuItemId" = ${menuItemId}`;
    }
    if (quantity !== item.quantity) await changeCart(database, cart.id);
    return "saved";
  });
}

async function checkoutCanteen({ tx, schema }: AdminDatabase, canteenId: string) {
  const [canteen] = await tx<CheckoutCanteen[]>`
    SELECT ${effectiveStatus()} AS "status", c."autoAccept", c."autoAcceptMaxItems", c."autoAcceptMaxPaise", c."orderCapacity"
    FROM ${tx(schema)}."Canteen" AS c WHERE c."id" = ${canteenId} AND c."deactivatedAt" IS NULL
  `;
  return canteen;
}

export async function quoteCart(revision: number) {
  return withCustomer(async (database) => {
    const { tx, schema } = database;
    const cart = await loadCart(database);
    if (!cart || cart.revision !== revision) return "stale";
    const items = await loadItems(database, cart);
    if (!items.length || items.some((item) => !item.available)) return "unavailable";
    if ((await checkoutCanteen(database, cart.canteenId))?.status !== "OPEN") return "closed";
    if (!hasFreshQuote(cart, items)) {
      await tx`
        UPDATE ${tx(schema)}."Cart" SET "quoteKey" = ${randomUUID()}, "quoteHash" = ${fingerprint(cart, items)}, "quotedAt" = now()
        WHERE "id" = ${cart.id}
      `;
    }
    return "quoted";
  });
}

export async function recordOrderEvent(
  { tx, schema, actorId }: AdminDatabase,
  orderId: string,
  status: OrderStatus,
  reason: string | null = null,
) {
  await tx`
    INSERT INTO ${tx(schema)}."OrderStatusEvent" ("id", "orderId", "actorId", "status", "reason")
    VALUES (${randomUUID()}, ${orderId}, ${actorId}, ${status}, ${reason})
  `;
}

export async function submitOrder(key: string, method: PaymentMethod, provider: PaymentProvider | null, slot = "") {
  return withCustomer(async (database) => {
    const { tx, schema, actorId } = database;
    const [existing] = await tx<{ reference: string; paymentMethod: PaymentMethod }[]>`
      SELECT "reference", "paymentMethod" FROM ${tx(schema)}."Order" WHERE "customerId" = ${actorId} AND "checkoutKey" = ${key}
    `;
    if (existing) return existing.paymentMethod === method ? { reference: existing.reference } : { error: "stale" };
    if (method === "ONLINE" && !provider) return { error: "payment-disabled" };

    const cart = await loadCart(database);
    if (!cart || cart.quoteKey !== key) return { error: "stale" };
    // Catalog changes and capacity decisions for this canteen use the same row lock.
    await tx`SELECT 1 FROM ${tx(schema)}."Canteen" WHERE "id" = ${cart.canteenId} FOR UPDATE`;
    const canteen = await checkoutCanteen(database, cart.canteenId);
    if (canteen?.status !== "OPEN") return { error: "closed" };
    const items = await loadItems(database, cart);
    if (!items.length || items.some((item) => !item.available)) return { error: "unavailable" };
    if (!hasFreshQuote(cart, items)) return { error: "stale" };

    const [queue] = await tx<{ count: number }[]>`
      SELECT count(*)::int AS "count" FROM ${tx(schema)}."Order"
      WHERE "canteenId" = ${cart.canteenId} AND "status" IN ('PENDING_APPROVAL', 'CONFIRMED', 'PREPARING', 'READY')
    `;
    if (queue.count >= canteen.orderCapacity) return { error: "capacity" };

    if (slot && !(await pickupSlots(database, cart.canteenId)).includes(slot)) return { error: "slot" };
    const total = totals(items);
    const orderId = randomUUID();
    const reference = randomBytes(8).toString("hex").toUpperCase();
    const autoAccept = canteen.autoAccept && total.quantity <= canteen.autoAcceptMaxItems && total.paise <= canteen.autoAcceptMaxPaise;
    const status = method === "ONLINE" ? "AWAITING_PAYMENT" : autoAccept ? "CONFIRMED" : "PENDING_APPROVAL";
    await tx`
      INSERT INTO ${tx(schema)}."Order" ("id", "reference", "customerId", "canteenId", "checkoutKey", "quoteHash", "status", "totalPaise", "paymentMethod", "paymentStatus", "pickupAt")
      VALUES (${orderId}, ${reference}, ${actorId}, ${cart.canteenId}, ${key}, ${fingerprint(cart, items)}, ${status}, ${total.paise},
        ${method}, ${method === "ONLINE" ? "PENDING" : "UNPAID"}, ${slot || null})
    `;
    const snapshots = items.map((item) => ({
      id: randomUUID(), orderId, menuItemId: item.id, name: item.name,
      unitPricePaise: item.pricePaise, quantity: item.quantity,
    }));
    await tx`INSERT INTO ${tx(schema)}."OrderItem" ${tx(snapshots, "id", "orderId", "menuItemId", "name", "unitPricePaise", "quantity")}`;
    if (method === "ONLINE" && provider) {
      await tx`
        INSERT INTO ${tx(schema)}."PaymentAttempt" ("id", "orderId", "provider", "expiresAt")
        VALUES (${randomUUID()}, ${orderId}, ${provider}, now() + interval '15 minutes')
      `;
    }
    await recordOrderEvent(database, orderId, status);
    await tx`DELETE FROM ${tx(schema)}."CartItem" WHERE "cartId" = ${cart.id}`;
    await changeCart(database, cart.id);
    return { reference };
  });
}

export async function cancelOrder(reference: string, reason: string) {
  return withCustomer(async (database) => {
    const { tx, schema, actorId } = database;
    const [order] = await tx<{ id: string; status: OrderStatus }[]>`
      SELECT "id", "status" FROM ${tx(schema)}."Order" WHERE "reference" = ${reference} AND "customerId" = ${actorId}
      FOR UPDATE
    `;
    if (!order) notFound();
    if (order.status === "CANCELLED") return "cancelled";
    if (order.status !== "PENDING_APPROVAL" && order.status !== "CONFIRMED" && order.status !== "AWAITING_PAYMENT") return "unavailable";
    await tx`UPDATE ${tx(schema)}."Order" SET "status" = 'CANCELLED',
      "paymentStatus" = CASE WHEN "paymentStatus" = 'PENDING' THEN 'UNPAID' ELSE "paymentStatus" END
      WHERE "id" = ${order.id}`;
    await recordOrderEvent(database, order.id, "CANCELLED", reason);
    await refundSettlement(tx, schema, order.id, "Customer cancelled before preparation");
    return "cancelled";
  });
}

async function previousOrder({ tx, schema, actorId }: AdminDatabase, reference: string) {
  const [order] = await tx<{ id: string; canteenId: string; name: string }[]>`
    SELECT o."id", o."canteenId", c."name" FROM ${tx(schema)}."Order" AS o
    JOIN ${tx(schema)}."Canteen" AS c ON c."id" = o."canteenId"
    WHERE o."reference" = ${reference} AND o."customerId" = ${actorId}
  `;
  if (!order) notFound();
  return order;
}

async function reorderItems({ tx, schema }: AdminDatabase, order: { id: string; canteenId: string }) {
  return tx<{ id: string; name: string; originalName: string; originalPrice: number; pricePaise: number | null; quantity: number; available: boolean }[]>`
    SELECT i."menuItemId" AS "id", coalesce(m."name", i."name") AS "name", i."name" AS "originalName",
      i."unitPricePaise" AS "originalPrice", m."pricePaise", i."quantity",
      coalesce(NOT m."archived" AND NOT m."soldOut" AND category."canteenId" = ${order.canteenId}, false) AS "available"
    FROM ${tx(schema)}."OrderItem" AS i
    LEFT JOIN ${tx(schema)}."MenuItem" AS m ON m."id" = i."menuItemId"
    LEFT JOIN ${tx(schema)}."MenuCategory" AS category ON category."id" = m."categoryId"
    WHERE i."orderId" = ${order.id} ORDER BY i."name", i."id"
  `;
}

export async function previewOrderAgain(reference: string) {
  return withCustomer(async (database) => {
    const order = await previousOrder(database, reference);
    const items = await reorderItems(database, order);
    const cart = await loadCart(database);
    const hasCart = cart ? (await loadItems(database, cart)).length > 0 : false;
    const canteen = await checkoutCanteen(database, order.canteenId);
    return { order, items, revision: cart?.revision ?? -1, hasCart, open: canteen?.status === "OPEN" };
  });
}

export async function rebuildCartFromOrder(reference: string, revision: number) {
  return withCustomer(async (database) => {
    const { tx, schema, actorId } = database;
    const order = await previousOrder(database, reference);
    const cart = await loadCart(database);
    if ((cart?.revision ?? -1) !== revision) return { status: "stale" };

    await tx`SELECT 1 FROM ${tx(schema)}."Canteen" WHERE "id" = ${order.canteenId} FOR UPDATE`;
    if ((await checkoutCanteen(database, order.canteenId))?.status !== "OPEN") return { status: "closed" };
    const items = await reorderItems(database, order);
    const available = items.filter((item) => item.available);
    if (!available.length) return { status: "unavailable" };

    const cartId = cart?.id ?? randomUUID();
    if (cart) {
      await tx`DELETE FROM ${tx(schema)}."CartItem" WHERE "cartId" = ${cartId}`;
      await tx`UPDATE ${tx(schema)}."Cart" SET "canteenId" = ${order.canteenId} WHERE "id" = ${cartId}`;
    } else await tx`
      INSERT INTO ${tx(schema)}."Cart" ("id", "customerId", "canteenId") VALUES (${cartId}, ${actorId}, ${order.canteenId})
    `;
    const lines = available.map(({ id, quantity }) => ({ cartId, menuItemId: id, quantity }));
    await tx`INSERT INTO ${tx(schema)}."CartItem" ${tx(lines, "cartId", "menuItemId", "quantity")}`;
    await changeCart(database, cartId);
    return { status: "reordered", skipped: items.length - available.length };
  });
}
