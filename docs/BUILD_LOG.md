# SeedheFood build log

## Sprint 1 · Kengeri browsing

- Added database-backed menus for North Canteen and South Canteen at `/canteens/[slug]`. Menus show INR prices, search, category filters, sold-out items, and canteen availability. Unknown slugs have a dedicated 404 page.
- Applied `20261209000100_canteen_menus` to the existing local PostgreSQL 17 database. The migration adds catalog tables and a positive-price constraint. The synthetic seed was run twice and preserves existing records for matching keys.
- Passed ESLint, TypeScript, the Webpack production build, Prisma Client generation, and migration status. HTTP smoke checks against the production server on port 3001 covered both menus, search, filtering, prices, sold-out items, and 404 responses.
- A disposable PostgreSQL database verified fresh migration replay, preservation of edits on reseed, closed and paused labels, and exclusion of archived items. The temporary database was removed after the checks.
- Desktop and mobile browser verification is pending because the browser access host was unavailable. Cart eligibility checks belong to Sprint 4.
- After browser verification, Sprint 2 starts with verified accounts, sessions, and canteen-scoped authorization.

## Sprint 2 · Identity, roles and ownership

- Added self-registration for configured university domains, email verification, sign-in, sign-out, a private account page, and password reset with session revocation.
- Applied `20261209000200_identity` to existing local PostgreSQL. It adds nullable identity fields for compatibility, normalized email uniqueness, hashed session and challenge tokens, and database-backed attempt limits.
- The app uses PostgreSQL-backed sessions and a local, Git-ignored mailbox. Local provisioning created two customers, a North and South canteen admin, and one super admin.
- Passed lint, typecheck, Prisma Client generation, all migration checks, and the Webpack production build. HTTP smoke tests on a disposable database verified unverified sign-in rejection, signup, verification and replay rejection, customer profile isolation, password reset, old-session revocation, sign-out, suspension, and role and canteen boundaries.
- The preview is running locally on port 3001. Browser inspection, real email delivery, and super admin MFA are pending. Staff menu and platform management are Sprint 3.

## Sprint 3 · Staff catalog and platform administration

- Canteen dashboards support category and item creation, edits and display positions, INR prices, bulk availability, item archiving, IST weekly hours, and pause or resume. The public menu reflects saved changes.
- The Super Admin dashboard can create, deactivate and reactivate canteens, assign verified users to a canteen, suspend or restore accounts, and view recent audit activity. Staff provisioning from the dashboard uses existing verified accounts.
- Applied `20261209000300_staff_catalog` without resetting local PostgreSQL. The migration adds weekly hours, canteen deactivation, and an audit log. Mutations and audit events commit together.
- Passed lint, typecheck, Prisma generation, migration status, and the Webpack production build. Live HTTP tests on a disposable database verified price updates, catalog creation and archive, atomic rejection of a mixed-canteen bulk mutation, weekly hours, pause and resume, deactivation and reactivation, reassignment taking effect on the next request, session revocation on suspension, and audit entries.
- Visual browser inspection remains pending. Item photos are outside this local catalog slice. Sprint 4 is the single-canteen cart and cash checkout.

## Sprint 4 · Single-canteen cart and cash orders

- Added persistent customer carts, quantity and removal controls, and explicit replacement when switching canteens. Cash checkout requires a server quote bound to the cart revision and current items. Checkout stores item snapshots, order totals and the initial status event together.
- Added private order history and reasoned customer cancellation and staff rejection. The canteen queue supports manual acceptance, configurable automatic acceptance thresholds, and an active order capacity limit. Cash orders remain unpaid throughout this sprint.
- Applied `20261209000400_cash_orders` without resetting the local database. The migration adds cart, order, snapshot and status-event tables and extends canteen acceptance configuration.
- Passed lint, typecheck, Prisma generation and migration status, and the Webpack production build. HTTP tests on a disposable PostgreSQL database verified cart ownership and replacement, stale quotes, sold-out and closed or paused rejection, duplicate concurrent checkout, immutable snapshots, staff acceptance, rejection and cancellation reasons, automatic acceptance, and queue capacity.
- Browser inspection remains pending. Sprint 5 adds preparation and readiness states, cash confirmation, and secure pickup.

## Sprint 5 · Kitchen, cash and pickup

- Added the kitchen board, bulk preparation updates, manual cash confirmation, printable tickets, in-app readiness updates, and a public ready board that displays only references. Both boards support opt-in sound. Polling backs off on failure and pauses in hidden tabs.
- Pickup uses an order-bound six-digit code, encrypted for redisplay and checked with a keyed digest. Codes expire after 30 minutes, lock after five incorrect attempts, and are consumed in the same transaction as collection. Marking an expired order uncollected records a reason.
- Applied `20261209000500_kitchen_pickup` without resetting local PostgreSQL. Added kitchen states, paid timestamps, and pickup credentials. Existing cash orders remain payable and can progress through the kitchen.
- Passed lint, typecheck, Prisma generation, migration status, and the Webpack production build. HTTP smoke tests against a disposable database exercised checkout through collection, public and private visibility, live version changes, printable ticket access, partial bulk updates, unpaid pickup, wrong and expired codes, attempt lockout, reissue, concurrent collection, and uncollected orders.
- Browser behavior for sound, printing, and responsive layout remains pending. Sprint 6 adds test-mode online payments, receipts, and refunds.

## Sprint 6 · Online test payments, receipts and refunds

- Added a local payment simulator and a Razorpay Test Mode adapter. Online orders persist a provider checkout attempt, verify payment identifiers, INR totals and capture status, and enter the kitchen queue only after verified settlement. Failed or late events leave closed orders closed. Receipts use the original order snapshots.
- Added a local worker for expiry, checkout preparation retries, provider reconciliation, and full refunds. Captures, events, and refunds have database uniqueness controls. Super Admin can review refund activity and retry jobs without a confirmed provider refund ID using the original request key.
- Applied `20261209000600_online_payments` without resetting local PostgreSQL. The migration added online attempts, capture and event history, and durable refund jobs.
- Passed lint, typecheck, Prisma Client generation, migration status, and the Webpack production build. Simulator smoke tests on a disposable database covered tampered signatures, incorrect totals, failed payment recovery, settlement into the kitchen, duplicate and out-of-order events, duplicate captures, receipt ownership, refund success and failure, audited review, and late capture after expiry. The cash order and collection regression also passed.
- The official Razorpay sandbox and browser interaction remain unverified. No live credentials, real payments, or public webhook registration were used.

## Sprint 7 · Notifications, installation and repeat ordering

- Added a private notification inbox for order status, delay, receipt and refund events, plus mark-as-read and opt-in email and push. Notification events and their delivery records are written together. The local worker now claims jobs, retries failures, and lets Super Admin replay a failed delivery with an audit entry.
- Added a manifest, install icons, and service worker that caches only the public offline page and icons. Private pages use the network, and checkout POSTs are neither intercepted nor queued.
- Added private item favourites and reorder previews. Reorder uses the latest INR prices, skips unavailable items, and preserves the existing cart until replacement is confirmed.
- Applied `20261209000700_notifications_favorites` to the existing local database without a reset. Passed lint, typecheck, Prisma generation, migration status, production build and two offline and permission tests.
- Live HTTP smoke tests on a disposable database verified inbox isolation, readiness with email off, delayed-order deduplication, receipt and refund notifications, local delivery retry and audited replay without duplicates, current-price reorder, favourites isolation, and manifest assets.
- Browser installation and external Resend and Firebase delivery remain unverified.

## Sprint 8 · Verified reviews and support

- Added one written review per collected order, overall and purchased-item ratings, optional public anonymity, canteen-scoped staff replies, review reports, and audited hide and restore actions.
- Added private order support threads for issues and refund requests with scoped replies, evidence downloads, closure, and manual or 24-hour worker-driven escalation. Refund requests do not modify payment state.
- Applied `20261209000800_reviews_support` without resetting PostgreSQL. The new tables preserve review, ticket, message, evidence and escalation history.
- Passed lint, typecheck, the two existing unit tests, Prisma generation, migration status and the production build. Localhost smoke tests against a disposable database verified collected-only reviews, anonymity, item ratings, report and moderation flows, customer and canteen isolation, byte-for-byte private evidence download, live versions, closure and audited escalation. Browser interaction remains unverified.

## Sprint 9 · Reports and CSV export

- Added IST date filters and role-scoped reporting for order statuses, cash received, online captures, completed refunds, net receipts, collected orders, no-shows, preparation time, popular items, and hourly order volume. Dashboard and CSV share one read-only PostgreSQL snapshot and access rules.
- Applied `20261209000900_report_indexes` without resetting the existing database. The migration adds indexes for order, collection, capture and refund time ranges.
- Passed lint, typecheck, five unit tests, Prisma generation, migration status and the production build. Disposable-database HTTP smoke tests verified IST midnight boundaries, known cash and online totals, duplicate captures and completed refunds, negative net on a refund-only day, preparation samples, item and hour aggregates, and empty ranges.
- The tests rejected cross-canteen and customer CSV access and verified formula-safe item labels. The CSV includes aggregates only, with money in integer paise. The optional analysis notes are in `docs/REPORTING.md`; no models are shipped.
- Browser interaction remains unverified. Sprint 10 covers the local release and pilot checklist.

## Sprint 10 · Local release and pilot readiness

- Added keyboard skip links and visible focus styles, an application error boundary and 404 page, browser security headers, and allowlisted application error logging.
- Added an isolated release runner that provisions a fresh database and private mailbox, runs a Chrome smoke test, verifies state after restart, restores and upgrades a preceding-version database copy, and measures a loopback workload. Release, setup, restore, and pilot gates are in `docs/LOCAL_RELEASE.md`.
- Passed a clean lockfile install from the local npm cache, lint, typecheck, seven unit tests, and the Webpack production build. The Chrome suite passed mobile and desktop browsing, keyboard focus, offline checkout isolation, verified signup, cash pickup, simulated refunds and late capture, expired sessions, and staff/admin roles.
- The disposable restore and upgrade matched the order, payment, refund and audit fingerprint. The loopback run completed 300 reads in three 100-request waves with zero errors and p50/p95/p99 of 82/124/127 ms. The short read workload leaves sustained production capacity unmeasured.
- Real university email, Resend, Firebase push, Razorpay sandbox, screen-reader and printer checks, Super Admin MFA, and owner approval remain pilot gates. No live payment, push, or publication occurred.

## Cross-verification · 10 December 2026

All eleven approved sprints passed their local regression checks. The app source
was copied to a private temporary directory for a clean lockfile install, Prisma
Client generation, lint, typecheck, seven unit tests, and the default Turbopack
production build. PostgreSQL 17.12 reported all ten migrations applied in the
existing local database. The functional checks used disposable databases.

| Sprint | Verified again |
|---|---|
| 0 · Foundation | Clean install from the local npm cache, production startup, working campus routes, migration status, and Git ignore rules for credentials and local mail. |
| 1 · Browsing | Mobile and desktop menus, search and filters, INR prices, sold-out and closed/paused states, unknown canteen 404, and seed replay preserving edits. |
| 2 · Identity | Local verification, sign-in and sign-out, account isolation, password reset and session revocation, suspension, and role boundaries. |
| 3 · Staff catalog | Price changes, categorization, archive, scoped bulk edits, IST hours, canteen lifecycle, reassignment, suspension, and audit records. Item images remain absent. |
| 4 · Cash orders | Cart isolation and replacement, changed prices, sold-out and closed checkout rejection, concurrent submission deduplication, snapshots, acceptance, cancellation, and capacity. |
| 5 · Kitchen and pickup | Cash order through collection, scoped tickets, virtual Chrome ticket printing, partial bulk updates, invalid or expired codes, unpaid pickup rejection, and concurrent collection. |
| 6 · Test payments | Signed event validation, failed-payment recovery, duplicate and out-of-order events, private receipts, refunds, audited review, and expiry using the simulator. |
| 7 · Notifications and repeat use | Readiness without email, private inbox and favourites, delivery retry and replay without duplicate local messages, current-price reorder, manifest assets, and an interrupted checkout that stayed unsubmitted. |
| 8 · Reviews and support | Collected-order eligibility, anonymous reviews, moderation audit, scoped tickets and attachments, live version updates, closure, and escalation. |
| 9 · Reporting | IST midnight boundaries, cash and refund reconciliation, no-data states, exact paise totals, and denied cross-canteen exports. |
| 10 · Release | Headless Chrome walkthrough, keyboard skip link and selected accessibility-tree semantics, state across restart, backup and restore with migration, and the local load check. |

The load check returned zero errors across 300 loopback reads in three waves of
100 concurrent requests. Client latency p50, p95 and p99 were 84, 120 and 124 ms.
Sustained load, production networking and write performance remain unmeasured.

### Public launch gates

- Connect signup verification and password recovery to a real authentication-mail
  transport and verify approved university domains. The current identity code
  uses the local mailbox for both flows, even though order notifications have a
  separate Resend adapter.
- Implement and verify Super Admin MFA. Check the final HTTPS and secure-cookie
  configuration, secret storage, worker operation, backup recovery, and access
  controls in the approved hosting environment.
- Decide whether launch will be cash-only or include online payments. The
  gateway accepts simulator or Razorpay Test Mode configuration, and rejects
  live keys. Real online payments require an implementation and separate testing.
- Complete the production dependency advisory audit. The npm advisory endpoint
  reset the connection. Verify any external Resend, Firebase or Razorpay test
  integrations selected for launch. PWA installation, screen-reader use, and
  physical printer output still need device checks.
- Choose a Git release baseline, hosting and domain, and obtain owner approval
  for a public deployment. The code and preview remain local.
