# SeedheFood reporting

Open **Reports** from the staff or platform dashboard. Canteen Admins see their
assigned canteen. Super Admin can select one canteen or aggregate across campus.
Both views include historical records for deactivated canteens when those canteens
fall within the selected scope.

Date filters use Asia/Kolkata. The **From** and **Through** days are inclusive.
The underlying query ends at midnight immediately after the final day. The
default is the last seven calendar days including today. The maximum range is
366 days.

| Metric | Definition |
|---|---|
| Orders placed and current status counts | Orders created in the range, grouped by their status at report time. Awaiting, expired, cancelled and rejected orders count as orders placed. |
| Cash received | Cash orders confirmed paid in the range, measured by the cash confirmation time. |
| Online captured | Verified online captures recorded in the range, including any late or duplicate captures. These are test payments in the current local configuration. |
| Gross and net received | Gross is cash received plus online captures. Net subtracts refunds completed in the range. It can be negative if refunds during the range cover earlier captures. |
| Processed refunds | Full refund jobs marked processed, measured by completion time. Queued, failed, and processing refunds are excluded. |
| Collected and no-shows | Counts of transitions to Collected and Uncollected during the range. |
| Mean preparation time | Average elapsed time from Preparing to Ready among orders that became ready in the range and have both events. The report includes the sample count. |
| Popular items | The ten items with the most units collected during the range. Groups use the stable menu item ID and the most recent eligible snapshot name. The displayed value uses each purchased item's stored unit price. |
| Orders by hour | Counts by the IST hour of order creation, aggregated over all included days. |

The CSV uses the same date and access rules as the page. It includes only
aggregates, with currency values in integer paise and preparation durations in
seconds. An empty range returns a header-only CSV.

## Optional offline analysis

Use sufficient, representative pilot history before evaluating any model.
Separate synthetic, test-payment, and real pilot data. The aggregate CSV can
support basic trend checks. Item-day, review-text, or basket-level experiments
need separately approved, de-identified extracts. Exclude customer IDs, order
references, pickup codes, contact details, and support messages. Retain data
only for the agreed analysis period.

- **Demand forecasting.** Aggregate collected units per canteen, item, and IST
  day, and flag days when a menu item was unavailable. Collected units measure
  fulfilled demand and omit unmet demand. In Python, compare a candidate
  forecast against the previous same weekday and a recent seasonal average.
  Use rolling chronological evaluation across several representative weeks,
  report absolute error and prediction intervals, and leave sparse series out.
- **Sentiment.** Have reviewers label a representative sample of voluntarily
  written, redacted reviews. Compare a simple word-count classifier against a
  majority-class baseline using a later period as the test set. Report
  per-class precision, recall, and uncertainty, with a separate check of local
  language and mixed-language comments.
- **Recommendations.** Compare within-canteen basket co-occurrence against the
  canteen's top-selling available items. Train on earlier collected baskets and
  evaluate against later baskets using hit rate and coverage. Recheck current
  availability before displaying a suggestion. Use aggregate popularity until
  there are enough repeat baskets to measure a meaningful difference.

Record sample sizes, excluded periods, the baseline, and uncertainty alongside
results. SeedheFood ships no forecast, sentiment prediction, or recommendation
model in this sprint.
