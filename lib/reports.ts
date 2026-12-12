import { notFound } from "next/navigation";
import type { OrderStatus } from "@/generated/prisma/enums";
import { requireAccount } from "@/lib/access";
import { withRole, type AdminDatabase } from "@/lib/admin-access";
import { orderStatusLabel } from "@/lib/order-display";
import { formatHour, reportDates, safeCsvText, type ReportDateInput } from "@/lib/report-format";

export type ReportQuery = { from?: ReportDateInput; to?: ReportDateInput; canteen?: ReportDateInput };
type Site = { id: string; name: string; slug: string };
type PaymentGroup = { count: number; paise: string };
type StatusGroup = { status: OrderStatus; count: number };
type PopularItem = { id: string; name: string; quantity: number; valuePaise: string };
type PeakHour = { hour: number; count: number };

export async function getReport(query: ReportQuery) {
  const account = await requireAccount();
  if (account.role === "CUSTOMER" || (account.role === "CANTEEN_ADMIN" && !account.canteenSlug)) notFound();
  const ownSlug = account.role === "CANTEEN_ADMIN" ? account.canteenSlug : null;
  if (ownSlug && query.canteen !== undefined && query.canteen !== ownSlug) notFound();

  return withRole(account.role, ownSlug, async (database) => {
    const { tx, schema, canteenId } = database;
    const sites = await tx<Site[]>`
      SELECT "id", "name", "slug" FROM ${tx(schema)}."Canteen"
      WHERE ${ownSlug ? tx`"id" = ${canteenId}` : tx`true`}
      ORDER BY "name", "id"
    `;
    if (ownSlug && !sites.length) notFound();
    const selected = ownSlug ? sites[0] : sites.find((site) => site.slug === query.canteen);
    if (!ownSlug && query.canteen !== undefined && query.canteen !== "" && !selected) notFound();
    const dates = reportDates(query.from, query.to);
    if (!dates) return { dates: null, sites, selected, ownSlug } as const;

    const report = await metrics(database, selected?.id ?? null, dates);
    return { dates, sites, selected, ownSlug, report };
  }, { includeInactiveCanteen: true, readOnly: true });
}

async function metrics(database: AdminDatabase, canteenId: string | null, dates: { start: string; end: string }) {
  const { tx, schema } = database;
  const scope = canteenId ? tx`o."canteenId" = ${canteenId}` : tx`true`;
  const start = tx`(${dates.start}::date::timestamp AT TIME ZONE 'Asia/Kolkata')`;
  const end = tx`((${dates.end}::date + 1)::timestamp AT TIME ZONE 'Asia/Kolkata')`;

  const statuses = await tx<StatusGroup[]>`
    SELECT o."status", count(*)::int AS "count" FROM ${tx(schema)}."Order" AS o
    WHERE ${scope} AND o."createdAt" >= ${start} AND o."createdAt" < ${end}
    GROUP BY o."status" ORDER BY o."status"
  `;
  const [cash] = await tx<PaymentGroup[]>`
    SELECT count(*)::int AS "count", coalesce(sum(o."totalPaise"), 0)::text AS "paise" FROM ${tx(schema)}."Order" AS o
    WHERE ${scope} AND o."paymentMethod" = 'CASH' AND o."paymentStatus" = 'PAID' AND o."paidAt" >= ${start} AND o."paidAt" < ${end}
  `;
  const [online] = await tx<PaymentGroup[]>`
    SELECT count(*)::int AS "count", coalesce(sum(p."amountPaise"), 0)::text AS "paise"
    FROM ${tx(schema)}."PaymentCapture" AS p JOIN ${tx(schema)}."Order" AS o ON o."id" = p."orderId"
    WHERE ${scope} AND p."capturedAt" >= ${start} AND p."capturedAt" < ${end}
  `;
  const [refunds] = await tx<PaymentGroup[]>`
    SELECT count(*)::int AS "count", coalesce(sum(r."amountPaise"), 0)::text AS "paise"
    FROM ${tx(schema)}."Refund" AS r JOIN ${tx(schema)}."PaymentCapture" AS p ON p."id" = r."captureId"
    JOIN ${tx(schema)}."Order" AS o ON o."id" = p."orderId"
    WHERE ${scope} AND r."status" = 'PROCESSED' AND r."completedAt" >= ${start} AND r."completedAt" < ${end}
  `;

  const [pickup] = await tx<{ collected: number; uncollected: number }[]>`
    SELECT count(*) FILTER (WHERE e."status" = 'COLLECTED')::int AS "collected",
           count(*) FILTER (WHERE e."status" = 'UNCOLLECTED')::int AS "uncollected"
    FROM ${tx(schema)}."OrderStatusEvent" AS e JOIN ${tx(schema)}."Order" AS o ON o."id" = e."orderId"
    WHERE ${scope} AND e."status" IN ('COLLECTED', 'UNCOLLECTED') AND e."createdAt" >= ${start} AND e."createdAt" < ${end}
  `;
  const popular = await tx<PopularItem[]>`
    SELECT i."menuItemId" AS "id",
      (array_agg(i."name" ORDER BY e."createdAt" DESC, i."id" DESC))[1] AS "name",
      sum(i."quantity")::int AS "quantity", sum(i."quantity"::bigint * i."unitPricePaise")::text AS "valuePaise"
    FROM ${tx(schema)}."OrderStatusEvent" AS e JOIN ${tx(schema)}."Order" AS o ON o."id" = e."orderId"
    JOIN ${tx(schema)}."OrderItem" AS i ON i."orderId" = o."id"
    WHERE ${scope} AND e."status" = 'COLLECTED' AND e."createdAt" >= ${start} AND e."createdAt" < ${end}
    GROUP BY i."menuItemId" ORDER BY sum(i."quantity") DESC, "name", i."menuItemId" LIMIT 10
  `;
  const [prep] = await tx<{ samples: number; averageSeconds: string | null }[]>`
    SELECT count(*)::int AS "samples",
      round(avg(extract(epoch FROM ready."createdAt" - prep."createdAt")), 1)::text AS "averageSeconds"
    FROM ${tx(schema)}."OrderStatusEvent" AS ready
    JOIN ${tx(schema)}."Order" AS o ON o."id" = ready."orderId"
    JOIN LATERAL (
      SELECT e."createdAt" FROM ${tx(schema)}."OrderStatusEvent" AS e
      WHERE e."orderId" = ready."orderId" AND e."status" = 'PREPARING' AND e."createdAt" <= ready."createdAt"
      ORDER BY e."createdAt" DESC LIMIT 1
    ) AS prep ON true
    WHERE ${scope} AND ready."status" = 'READY' AND ready."createdAt" >= ${start} AND ready."createdAt" < ${end}
  `;
  const hours = await tx<PeakHour[]>`
    SELECT extract(hour FROM o."createdAt" AT TIME ZONE 'Asia/Kolkata')::int AS "hour", count(*)::int AS "count"
    FROM ${tx(schema)}."Order" AS o
    WHERE ${scope} AND o."createdAt" >= ${start} AND o."createdAt" < ${end}
    GROUP BY 1 ORDER BY 1
  `;

  const orderCount = statuses.reduce((sum, entry) => sum + entry.count, 0);
  const gross = BigInt(cash.paise) + BigInt(online.paise);
  const empty = orderCount + cash.count + online.count + refunds.count + pickup.collected + pickup.uncollected + prep.samples === 0;
  return { statuses, cash, online, refunds, pickup, popular, prep, hours, orderCount, gross, net: gross - BigInt(refunds.paise), empty };
}

export function reportCsv(result: NonNullable<Awaited<ReturnType<typeof getReport>>>) {
  const header = "metric,dimension,value,unit,canteen,from_ist,to_ist";
  if (!result.dates || !result.report || result.report.empty) return header + "\r\n";
  const { report, dates, selected } = result;
  const rows: string[] = [];
  function row(metric: string, dimension: string, value: string | number | bigint, unit: "count" | "paise" | "seconds") {
    rows.push([metric, safeCsvText(dimension), String(value), unit, safeCsvText(selected?.name ?? "All canteens"), dates.start, dates.end].join(","));
  }
  row("orders_placed", "", report.orderCount, "count");
  for (const entry of report.statuses) row("order_current_status", orderStatusLabel[entry.status], entry.count, "count");
  row("cash_received", "", report.cash.paise, "paise");
  row("cash_confirmations", "", report.cash.count, "count");
  row("online_captured", "", report.online.paise, "paise");
  row("online_captures", "", report.online.count, "count");
  row("gross_received", "", report.gross, "paise");
  row("processed_refunds", "", report.refunds.paise, "paise");
  row("refund_count", "", report.refunds.count, "count");
  row("net_received", "", report.net, "paise");
  row("collected", "", report.pickup.collected, "count");
  row("no_shows", "", report.pickup.uncollected, "count");
  row("prep_samples", "", report.prep.samples, "count");
  if (report.prep.averageSeconds !== null) row("mean_prep_time", "", report.prep.averageSeconds, "seconds");
  for (const item of report.popular) {
    row("popular_item_collected", item.name, item.quantity, "count");
    row("popular_item_snapshot_value", item.name, item.valuePaise, "paise");
  }
  for (const hour of report.hours) row("orders_by_hour_ist", formatHour(hour.hour), hour.count, "count");
  return [header, ...rows].join("\r\n") + "\r\n";
}
