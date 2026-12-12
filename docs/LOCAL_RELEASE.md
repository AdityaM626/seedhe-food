# SeedheFood local release and pilot checklist

## Set up the local preview

Use Node from `.nvmrc` and PostgreSQL 17. Work in the existing repository.
Create the database only if it is missing. Keep it on loopback.

```sh
brew services start postgresql@17
createdb -h 127.0.0.1 seedhefood  # Only for a fresh database
npm ci
cp .env.example .env              # Only if .env does not already exist
```

Set `DATABASE_URL` to the local role and database. For the synthetic demo,
set `AUTH_LOCAL_MAIL=1`, `AUTH_EMAIL_DOMAINS=seedhefood.test`, and
`PAYMENTS_MODE=simulator`. Generate independent 32-byte hexadecimal secrets
for `PICKUP_SECRET`, `PAYMENTS_SIMULATOR_SECRET`, and
`PAYMENTS_WORKER_SECRET` with `openssl rand -hex 32`. Keep the pickup key
across restarts so issued pickup codes remain readable.

```sh
npm run db:generate
npm run db:migrate
npm run db:status
npm run db:seed:local
npm run auth:provision:local -- demo
npm run lint
npm test
npm run typecheck
npm run build -- --webpack
npm start -- --port 3001
```

In a second terminal, start `npm run payments:worker`. Open
<http://127.0.0.1:3001>. The provisioning script preserves existing accounts
and writes newly generated credentials to the private `.local-mail/` folder.
Use synthetic accounts there for the demo. Access can be bootstrapped and
assigned using the commands in the README.

## Three-role walkthrough

1. As a customer, browse both Kengeri canteens. Add North items, review the cart,
   and place a cash order. Use a different browser profile or sign out before
   switching roles.
2. As North Canteen Admin, accept the order, start preparation, then mark it
   ready. Verify that the South staff route is unavailable for this account.
3. As the customer, read the pickup code from the order. As North staff,
   confirm cash receipt, then verify the code and collect the order. Reopen
   the order as the customer to see the receipt and leave a verified review.
4. Place a second order with **Online test payment**. Prepare checkout and
   simulate a failed payment, then a successful one. Cancel before preparation
   and confirm that the worker processes the simulated refund.
5. As Super Admin, open **Reports** and switch between canteens. Review the test
   refund under **Test payment refunds** and the staff audit activity.

## Repeatable release checks

With the production build already present, run:

```sh
npm run qa:local -- --browser --load
```

The check creates uniquely named disposable PostgreSQL databases and a private
temporary mailbox. It uses a separate server on port 3104. Override the test
port with `QA_PORT` and the Chromium executable with `QA_CHROME` if needed.
The workload uses only the test database. Remove `--browser` to run database
and HTTP checks on a machine without Chrome. Remove `--load` to skip the
benchmark. The PostgreSQL role needs permission to create the disposable
databases. PostgreSQL client tools and Chrome are required for the respective
checks.

Application request error logging records the route template, method, operation,
error category, and an optional numeric digest. Keep runtime logs and local
mail private. Framework and PostgreSQL diagnostics can contain more context
than the application log, so inspect or redact them before sharing.

## Backup and restore

Back up before applying migrations to a database with important data. Store the
dump and the matching pickup key securely, separately from Git. The commands
below use the configured local PostgreSQL role and a fresh restore destination.

```sh
umask 077
pg_dump -h 127.0.0.1 --format=custom --no-owner --no-acl --file=/private/tmp/seedhefood-backup.pgdump seedhefood
createdb -h 127.0.0.1 seedhefood_restore_check
pg_restore -h 127.0.0.1 --exit-on-error --no-owner --no-acl --dbname=seedhefood_restore_check /private/tmp/seedhefood-backup.pgdump
```

Point `DATABASE_URL` at the restored copy to run `npm run db:status`. If a
newer release has pending migrations, run `npm run db:migrate` on that copy
first and compare order, payment and audit data to the source. Avoid resetting
or restoring directly over the active database.

## Gate before a real pilot

- Owner approves the actual menus, campus email domains, staff assignments,
  hosting, backup location, and data-retention schedule.
- Require MFA for Super Admin, validate production HTTPS and secret handling,
  and verify role revocation in the intended environment.
- Verify real university email delivery, device push, and applicable test
  gateway callbacks and refunds. The local simulator moves no money.
- Run representative device, sustained-load, accessibility, and incident
  recovery checks with pilot-like data.
- A production database migration or hosting plan needs its own review. Keep
  the repository local and the preview on loopback until the owner authorizes
  a separate launch.

## Verified release results

The release runner passed against disposable PostgreSQL databases using
Node 26.14.0, PostgreSQL 17.12 and headless Chrome 158.0.8127.108. Chrome
exercised mobile and desktop browsing, keyboard skip-link focus, a stopped
server and offline checkout, registration and local mailbox verification,
cash pickup, cross-canteen denial, simulated payment failure and refunds,
a late capture after expiry, expired sessions, and Super Admin views.
The backup test restored a copy seeded on the preceding migration set,
applied the current migrations, and matched the data fingerprint. A separate
application restart preserved orders, captures, refunds and audit rows.

The benchmark used an arm64 Mac17,3 with 10 CPU cores and 16 GiB RAM on
macOS 27.2.1. Next.js and PostgreSQL ran on the same computer as the load
generator. The database held 1,000 synthetic accounts and 1,200 synthetic
historical orders in addition to the demo flow. Each wave sent 20 canteen-list,
50 menu, 10 public-review, and 20 authenticated order-history requests.

| Measurement | Result |
|---|---:|
| Waves × concurrent requests | 3 × 100 |
| Requests and errors | 300 requests, 0 errors |
| Client latency p50 / p95 / p99 | 82 / 124 / 127 ms |
| Total measured time | 295 ms |
| Measured throughput | 1,018.5 requests/second |

This short loopback read test leaves sustained capacity, write performance,
production network latency, and provider availability unmeasured. Real email, push and Razorpay sandbox verification remain
pending. The Chrome test checks core interactions and focus behavior. Screen-reader
coverage, real device push, and printer output remain unverified.

### Prepare hosted account email

The hosted signup and password-reset flows support Resend. Configure
`AUTH_LOCAL_MAIL=0`, `AUTH_EMAIL_MODE=resend`, `AUTH_EMAIL_FROM` with an
address on a verified sending domain, `RESEND_API_KEY`, and the approved
`AUTH_EMAIL_DOMAINS` through the host's secret settings. Verify signup and
reset end to end on a restricted staging URL before opening registration.
For a cash-only pilot, use `PAYMENTS_MODE=off`.
