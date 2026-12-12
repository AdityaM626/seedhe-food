import assert from "node:assert/strict";
import test from "node:test";
import { formatReportPaise, reportDates, safeCsvText } from "../lib/report-format.ts";

test("defaults to seven inclusive days using the IST date", () => {
  const now = new Date("2026-12-09T18:30:00Z");
  assert.deepEqual(reportDates(undefined, undefined, now), { start: "2026-12-04", end: "2026-12-10" });
});

test("validates real dates, filter order, and the inclusive maximum length", () => {
  assert.deepEqual(reportDates("2024-01-01", "2024-12-31"), { start: "2024-01-01", end: "2024-12-31" });
  assert.equal(reportDates("2024-01-01", "2025-01-01"), null);
  assert.equal(reportDates("2025-02-29", "2025-03-01"), null);
  assert.equal(reportDates("2026-12-10", "2026-12-09"), null);
  assert.equal(reportDates(["2026-12-01", "2026-12-10"], "2026-12-10"), null);
});

test("renders exact paise and neutralizes formula prefixes in CSV text", () => {
  assert.equal(formatReportPaise(900719925474099345n), "₹9,00,71,99,25,47,40,993.45");
  assert.equal(formatReportPaise(-5n), "−₹0.05");
  assert.equal(safeCsvText('South "Dosa", large'), '"South ""Dosa"", large"');
  assert.equal(safeCsvText("  =1+1"), "\"'  =1+1\"");
});
