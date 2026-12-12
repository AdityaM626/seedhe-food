const dayMs = 86400000;
const istDate = new Intl.DateTimeFormat("en-CA", {
  year: "numeric", month: "2-digit", day: "2-digit", timeZone: "Asia/Kolkata",
});
const rupees = new Intl.NumberFormat("en-IN", { currency: "INR", style: "currency" });

export type ReportDateInput = string | string[] | undefined;

export function reportDates(from: ReportDateInput, to: ReportDateInput, now = new Date()) {
  const parts = Object.fromEntries(istDate.formatToParts(now).map(({ type, value }) => [type, value]));
  const today = parts.year + "-" + parts.month + "-" + parts.day;
  const lastWeek = new Date(Date.parse(today) - dayMs * 6).toISOString().slice(0, 10);
  const start = from ?? lastWeek;
  const end = to ?? today;

  if (typeof start !== "string" || typeof end !== "string") return null;

  function dateValue(value: string) {
    if (!/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) return NaN;
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) && new Date(parsed).toISOString().slice(0, 10) === value ? parsed : NaN;
  }

  const first = dateValue(start);
  const last = dateValue(end);
  if (!Number.isFinite(first) || !Number.isFinite(last) || last < first || last - first >= dayMs * 366) return null;
  return { start, end };
}

export function formatReportPaise(value: bigint) {
  const negative = value < 0;
  const amount = negative ? -value : value;
  const paisePerRupee = BigInt(100);
  const fraction = (amount % paisePerRupee).toString().padStart(2, "0");
  return (negative ? "−" : "") + rupees.formatToParts(amount / paisePerRupee)
    .map(({ type, value }) => type === "fraction" ? fraction : value).join("");
}

export function formatHour(hour: number) {
  return String(hour).padStart(2, "0") + ":00";
}

export function safeCsvText(value: string) {
  const safe = /^[\s\uFEFF]*[=+@-]|^[\t\r\n]/.test(value) ? "'" + value : value;
  return '"' + safe.replaceAll('"', '""') + '"';
}
