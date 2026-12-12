import { getReport, reportCsv } from "@/lib/reports";

export async function GET(request: Request) {
  const search = new URL(request.url).searchParams;
  function read(key: string) {
    const all = search.getAll(key);
    return all.length > 1 ? all : all[0];
  }
  const report = await getReport({ from: read("from"), to: read("to"), canteen: read("canteen") });
  if (!report.dates) return new Response("Select a valid date range.", { status: 400 });
  const { start, end } = report.dates;
  return new Response("\uFEFF" + reportCsv(report), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="seedhefood-report-${start}-${end}.csv"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
