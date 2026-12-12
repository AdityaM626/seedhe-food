import Link from "next/link";
import { AdminInput, buttonClass, fieldClass } from "@/components/admin-controls";
import { Card } from "@/components/ui/card";
import { formatHour, formatReportPaise } from "@/lib/report-format";
import { getReport } from "@/lib/reports";
import { orderStatusLabel } from "@/lib/order-display";

export default async function ReportsPage({ searchParams }: PageProps<"/reports">) {
  const query = await searchParams;
  const { dates, report, sites, selected, ownSlug } = await getReport(query);
  const money = (value: string | bigint) => formatReportPaise(BigInt(value));
  const exportParams = dates && new URLSearchParams({
    from: dates.start, to: dates.end, ...(selected ? { canteen: selected.slug } : {}),
  });
  const peak = report ? Math.max(1, ...report.hours.map(({ count }) => count)) : 1;

  return (
    <main id="main-content" tabIndex={-1} className="mx-auto max-w-6xl space-y-8 px-5 py-10 sm:px-8">
      <header className="space-y-3">
        <Link className="font-semibold text-primary" href={ownSlug ? `/staff/${ownSlug}/orders` : "/admin"}>Back to dashboard</Link>
        <h1 className="text-4xl font-bold">Canteen reports</h1>
        <p className="text-muted-foreground">{selected?.name ?? "All canteens"} · Asia/Kolkata (IST)</p>
      </header>
      <Card className="p-5">
        <form method="get" className="grid items-end gap-4 sm:grid-cols-[repeat(2,minmax(0,1fr))_auto] lg:flex lg:flex-wrap">
          <AdminInput label="From date" name="from" type="date" required defaultValue={dates?.start ?? (typeof query.from === "string" ? query.from : undefined)} />
          <AdminInput label="Through date" name="to" type="date" required defaultValue={dates?.end ?? (typeof query.to === "string" ? query.to : undefined)} />
          {!ownSlug && (
            <label className="grid gap-1">Canteen
              <select className={fieldClass} name="canteen" defaultValue={selected?.slug ?? ""}>
                <option value="">All canteens</option>
                {sites.map((site) => <option key={site.id} value={site.slug}>{site.name}</option>)}
              </select>
            </label>
          )}
          <button className={buttonClass}>Apply filters</button>
          {exportParams && <a className="w-fit rounded-lg border border-border px-4 py-2 font-semibold text-primary" href={`/reports/export?${exportParams}`}>Export CSV</a>}
        </form>
      </Card>
      {!dates && <p role="alert">Enter valid dates in order and select a range of at most 366 days.</p>}
      {report?.empty && <p role="status">No data for this date range.</p>}
      {report && !report.empty && (
        <>
          <section className="space-y-3" aria-labelledby="revenue">
            <h2 id="revenue" className="text-2xl font-semibold">Revenue activity</h2>
            <div className="grid gap-3 sm:grid-cols-3">
              {[
                ["Gross received", money(report.gross)],
                ["Processed refunds", money(report.refunds.paise)],
                ["Net received", money(report.net)],
              ].map(([label, value]) => (
                <Card key={label} className="space-y-2 p-5">
                  <h3 className="font-semibold text-muted-foreground">{label}</h3>
                  <p className="break-words text-2xl font-bold">{value}</p>
                </Card>
              ))}
            </div>
            <Card className="p-5">
              <h3 className="mb-3 text-lg font-semibold">Payment split</h3>
              <dl className="space-y-2">
                <div className="flex flex-wrap justify-between gap-2"><dt>Cash received · {report.cash.count} confirmations</dt><dd>{money(report.cash.paise)}</dd></div>
                <div className="flex flex-wrap justify-between gap-2"><dt>Online captured · {report.online.count} captures</dt><dd>{money(report.online.paise)}</dd></div>
                <div className="flex flex-wrap justify-between gap-2"><dt>Refunds completed</dt><dd>{report.refunds.count}</dd></div>
              </dl>
              <p className="mt-3 text-sm text-muted-foreground">Uses cash confirmation, online capture, and refund completion timestamps. Online figures include test transactions and any duplicate or late captures before their refunds.</p>
            </Card>
          </section>
          <section className="space-y-3" aria-labelledby="operations">
            <h2 id="operations" className="text-2xl font-semibold">Orders and pickup</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <Card className="space-y-3 p-5">
                <h3 className="text-lg font-semibold">{report.orderCount} orders placed</h3>
                {report.statuses.length ? <dl className="space-y-2">
                  {report.statuses.map(({ status, count }) => (
                    <div key={status} className="flex justify-between gap-3"><dt>{orderStatusLabel[status]}</dt><dd>{count}</dd></div>
                  ))}
                </dl> : <p className="text-muted-foreground">No orders placed in this range.</p>}
                <p className="text-sm text-muted-foreground">Shows the current statuses of orders placed during the range.</p>
              </Card>
              <Card className="space-y-3 p-5">
                <dl className="space-y-2">
                  <div className="flex justify-between gap-3"><dt>Collected during range</dt><dd>{report.pickup.collected}</dd></div>
                  <div className="flex justify-between gap-3"><dt>No-shows marked during range</dt><dd>{report.pickup.uncollected}</dd></div>
                  <div className="flex justify-between gap-3"><dt>Mean preparation time</dt><dd>{report.prep.averageSeconds === null ? "No data" : (Number(report.prep.averageSeconds) / 60).toFixed(1) + " min"}</dd></div>
                </dl>
                <p className="text-sm text-muted-foreground">Preparation time runs from Preparing to Ready for {report.prep.samples} matching orders that became ready during the range.</p>
              </Card>
            </div>
          </section>
          <div className="grid gap-6 lg:grid-cols-2">
            <Card className="space-y-4 p-5">
              <h2 className="text-xl font-semibold">Popular collected items</h2>
              {report.popular.length === 0 ? <p className="text-muted-foreground">No data.</p> : (
                <>
                  <ul className="space-y-2">{report.popular.map((item) => (
                    <li key={item.id} className="flex flex-wrap justify-between gap-2">
                      <span className="break-words">{item.name}</span><span>{item.quantity} · {money(item.valuePaise)}</span>
                    </li>
                  ))}</ul>
                  <p className="text-sm text-muted-foreground">Up to 10 items ranked by units collected. Values use the prices stored on those orders.</p>
                </>
              )}
            </Card>
            <Card className="space-y-4 p-5">
              <h2 className="text-xl font-semibold">Orders by hour (IST)</h2>
              {report.hours.length === 0 ? <p className="text-muted-foreground">No data.</p> : (
                <ul className="space-y-2">
                  {report.hours.map(({ hour, count }) => (
                    <li key={hour} className="grid grid-cols-[3rem_1fr_2rem] items-center gap-3">
                      <span>{formatHour(hour)}</span>
                      <span aria-hidden="true" className="h-2 overflow-hidden rounded-full bg-muted">
                        <span className="block h-full rounded-full bg-primary" style={{ width: `${count * 100 / peak}%` }} />
                      </span>
                      <span className="text-right tabular-nums">{count}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        </>
      )}
    </main>
  );
}
