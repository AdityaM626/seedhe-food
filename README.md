# SeedheFood

SeedheFood is a campus canteen ordering project for CHRIST University’s Kengeri Campus. Sprint 0 provides the local application and database foundation. Sprint 1 adds the public canteen list and menus.

## Local setup

Use Node.js 22.12+ on the 22 line or Node.js 24+, and PostgreSQL 17. The verified local runtime is Node.js 26.14.0. If the Homebrew version is already installed and your shell defaults to an older Node version, select it with `export PATH="/opt/homebrew/opt/node@26/bin:$PATH"`. On macOS with PostgreSQL 17 installed through Homebrew, start the service with:

```sh
brew services start postgresql@17
psql -h 127.0.0.1 -d seedhefood -c 'SELECT current_database(), version();'
```

If you’re setting up a new machine and the database is missing, create it with `createdb -h 127.0.0.1 seedhefood`. Your PostgreSQL role needs permission to create objects in its public schema.

```sh
npm ci
cp .env.example .env
```

Set `DATABASE_URL` in `.env` to match your local PostgreSQL role. URL-encode any reserved characters in the password. If local authentication requires no password, use `postgresql://YOUR_LOCAL_ROLE@127.0.0.1:5432/seedhefood?schema=public`.

```sh
npm run db:generate
npm run db:migrate
npm run db:status
npm run dev
```

Open <http://localhost:3000>. The migration command applies pending SQL to the configured database without a reset. Inspect any pre-existing tables that overlap the initial migration before applying it to a different database.

## Checks

```sh
npm run lint
npm run typecheck
npm run build
```

The landing page uses the Next.js App Router, TypeScript, Tailwind CSS, and a local shadcn/ui Card. The database models users and canteens, with three roles: Customer, Canteen Admin, and Super Admin. A canteen admin belongs to one canteen. The initial rollout is one campus with two to five canteens and orders from one canteen per cart. Authentication, staff menu editing, carts, ordering, and smart pickup slots are future work.

## Browse canteens

Open <http://localhost:3000/canteens> or select **Browse canteens** on the home page. The list reads the existing PostgreSQL database on each request. Prisma manages the schema and migrations, and the server uses Postgres.js for the list query.

For a local preview, run the synthetic catalog seed after applying migrations.

```sh
npm run db:seed:local
```

The seed adds North Canteen and South Canteen when needed, plus sample menus with INR prices. It preserves existing rows with matching slugs. The sample dishes, prices, and availability are for development.

Open either canteen menu to filter by category or search by item name. Menu cards display sold-out items, and the canteen header shows the database status. Staff management of hours and pause controls comes in Sprint 3.

## Local accounts and staff provisioning

Apply migrations and generate Prisma Client before starting the app. Set
`AUTH_EMAIL_DOMAINS=seedhefood.test` and `AUTH_LOCAL_MAIL=1` in your local
`.env`. Customer signup requires an allowed email domain and a password.
Signup does not confirm mailbox ownership. Password reset messages are written
to the private, Git-ignored `.local-mail/` directory in local mail mode.

The local demo creates two customers, one admin per canteen, and one super
admin if none exists. Existing accounts are preserved. The credentials for new
accounts are in `.local-mail/`.

```sh
npm run db:seed:local
npm run auth:provision:local -- demo
```

For individually provisioned accounts, use these commands instead:

```sh
npm run auth:provision:local -- bootstrap-super-admin owner@seedhefood.test
npm run auth:provision:local -- canteen-admin staff@seedhefood.test north-canteen
```

For real university email delivery, use the CHRIST domains in
`.env.example`. The `*.christuniversity.in` entry accepts course subdomains.
Set `AUTH_LOCAL_MAIL=0`, `AUTH_EMAIL_MODE=resend`, `AUTH_EMAIL_FROM` to an
address on a sender domain verified in Resend, and `RESEND_API_KEY` to the
sender credential. These settings apply to password recovery. University IDs
and campus affiliation are self-reported during signup.

## Gmail pilot for password recovery

1. Choose a dedicated Gmail sender for SeedheFood. In [Google Cloud](https://console.cloud.google.com/), enable the Gmail API and set up the OAuth consent screen. If the app is in Testing, add the sender Gmail account as a test user.
2. Create a Web application OAuth client. Add `https://developers.google.com/oauthplayground` as an authorized redirect URI.
3. In the [OAuth Playground](https://developers.google.com/oauthplayground/), open settings, select **Use your own OAuth credentials**, and enter your client ID and secret. Authorize only `https://www.googleapis.com/auth/gmail.send` while signed in to the dedicated sender account. Exchange the authorization code for tokens and copy the refresh token.
4. Set these values in the private `.env` file and restart the local server.

```dotenv
AUTH_LOCAL_MAIL=0
AUTH_EMAIL_MODE=gmail
AUTH_EMAIL_DOMAINS=christuniversity.in,*.christuniversity.in
AUTH_EMAIL_FROM=your-dedicated-sender@gmail.com
GMAIL_CLIENT_ID=your-oauth-client-id
GMAIL_CLIENT_SECRET=your-oauth-client-secret
GMAIL_REFRESH_TOKEN=your-refresh-token
```

Use the same sender address you authorized. Keep the client secret and refresh
token in the ignored `.env` file. An External app in Google OAuth Testing
typically gets refresh tokens that expire after seven days for Gmail scopes.
For the pilot, start with one consenting tester who can check their CHRIST
inbox and complete a password reset. A localhost preview can send real email, and testers
can complete the web form on the machine running the preview.

## Staff catalog and platform administration

Canteen Admins land on their assigned canteen dashboard after signing in. They
can add or edit categories and items, set display positions, change INR prices,
mark selected items sold out or available, archive items, and set weekly hours
or pause ordering. Archived items remain in the database. Weekly hours use IST
and a single same-day window per day.

Super Admins can add or deactivate canteens and assign verified accounts to
canteens. The dashboard supports up to five active canteens. Deactivation hides
a canteen and blocks its staff dashboard while preserving menu records. To
provision a staff account, have them complete customer registration first, then
assign them a canteen in the admin dashboard. The local provisioning command is
also available for synthetic fixtures. Account suspension revokes sessions.
The platform dashboard shows recent audited changes.

## Cash ordering

Sign in as a verified Customer, open a canteen menu, and add an available item.
Adding an item from another canteen asks before replacing the current cart.
From the cart, select **Review cash order** and then **Place cash order**. A quote
expires after ten minutes and must be reviewed again if the cart or prices
change. The canteen must be accepting orders and have room in its queue.

Orders appear in **Order history**. Customers can cancel with a reason before
preparation begins. Cash orders remain unpaid until the canteen confirms payment at pickup.

From the canteen admin dashboard, open **Cash order queue** to accept or reject
pending orders. The default is manual acceptance. **Order acceptance** lets staff
set the active queue limit and enable automatic acceptance under item-count and
subtotal limits. Pending and confirmed orders count toward the queue limit.

## Kitchen and pickup

Set `PICKUP_SECRET` to a private 32-byte hexadecimal value before starting the
app. Generate it with `openssl rand -hex 32` and save it in your ignored
`.env`. Keep that value across restarts so existing ready orders can display
their pickup codes.

Open **Kitchen board** from a Canteen Admin dashboard. Accept a pending order,
start preparing it, then mark it ready. At the counter, confirm receipt of cash,
then enter the six-digit code displayed in the customer's order detail. A code
expires after 30 minutes or locks after five incorrect attempts. Staff can
reissue a code after expiry or lockout. After expiry, staff can also mark the
order uncollected and record a reason.

The public ready board displays only references. Its sound is opt-in. Kitchen
staff can open a printable ticket and use bulk start or ready updates. Bulk
results show how many orders changed or were skipped. Deactivated canteens
stop accepting new orders, and assigned staff can still finish existing orders.

## Online test checkout and refunds

Cash remains available with `PAYMENTS_MODE=off`. To use the local simulator,
set `PAYMENTS_MODE=simulator`, keep `AUTH_LOCAL_MAIL=1`, and add private
`PAYMENTS_SIMULATOR_SECRET` and `PAYMENTS_WORKER_SECRET` values to `.env`.
Generate each secret separately with `openssl rand -hex 32`.

With the preview running on port 3001, start the local worker in a second terminal:

```sh
npm run payments:worker
```

Set `PAYMENTS_WORKER_PORT` if you start the app on another loopback port. Use
`npm run payments:worker -- --once` for a single pass. The worker handles expired
checkouts, retries provider order setup, reconciles Razorpay payments, and
processes queued refunds. It can resume persistent work after a restart.

At checkout, choose **Online test payment**, then **Prepare test checkout**.
The simulator offers successful payment, failed payment, and successful
payment with a simulated refund failure. For the refund case, cancel the
paid order before preparation or reject it as canteen staff. The customer sees
the refund on the order page, and Super Admin can review it under **Test payment
refunds**. Simulated late payments after expiry are refunded without reopening
the order.

For Razorpay Test Mode, set `PAYMENTS_MODE=razorpay-test`, use a key ID starting
with `rzp_test_`, and set `RAZORPAY_TEST_KEY_SECRET` and the separate
`RAZORPAY_TEST_WEBHOOK_SECRET`. Test Checkout uses server-created INR totals.
If you configure a sandbox webhook on a separately approved test endpoint, its
path is `/api/payments/webhook/razorpay`. Subscribe to `payment.captured`,
`payment.failed`, `refund.created`, `refund.processed`, and `refund.failed`.
The callback and reconciliation worker also verify payment state via the test
API. The sandbox itself has not been exercised in this workspace. Live keys
are unsupported.

## Notifications, favourites, and app installation

The customer account links to **Notifications** and **Favourites**. New order
events, delays, payment receipts, and refunds appear in the inbox even when
external delivery is off. Order events from before Sprint 7 remain on their
individual order pages. Use **Order again** to review current prices and replace
the cart with items that are still available.

The existing `npm run payments:worker` process also handles delay alerts and
notification delivery. Set `NOTIFICATION_EMAIL_MODE=local` and keep
`AUTH_LOCAL_MAIL=1` to test opt-in email through `.local-mail/`. A locally
delivered notification has one file per delivery key. Super Admin can retry
failed deliveries from **Notification delivery**. The default email mode is
`off`. Resend requires `NOTIFICATION_EMAIL_MODE=resend`, a verified
`NOTIFICATION_FROM` and `RESEND_API_KEY`.

For Firebase Cloud Messaging, configure the project and service account values
in `.env.example` and add the matching web app and Web Push VAPID values. The
customer must enable push from **Notifications** and grant browser permission.
Push messages contain a generic alert and link back to the signed-in inbox.
External Resend and FCM delivery have not been exercised in this workspace.

Use **Install app** when the browser offers it, or use the browser's install
menu. The service worker caches its public offline page and icons. It uses the
network for private pages and leaves checkout submissions to the browser.
Run `npm test` for the denied-permission and offline submission policy checks.

## Reviews and order support

After collection, customers can leave one verified review per order, with an
overall rating, a written review, and optional ratings for purchased items.
They can hide their name from the public review. Canteen Admins can reply to
reviews for their canteen. Signed-in customers can report public reviews, and
Super Admin can hide or restore them with a recorded reason.

From an order, select **Get help** to open a private order issue or refund
request. The order owner, staff assigned to that canteen, and Super Admin can
read and reply. Open tickets escalate after 24 hours via the local worker;
staff can also escalate them manually. Opening a refund request leaves payment
state unchanged.

Set `SUPPORT_LOCAL_EVIDENCE=1` to accept private PNG and JPEG attachments up to
512 KiB each, with at most three attachments per ticket. Attachments are
stored in local PostgreSQL and downloaded through the same access checks as
the ticket.

## Reports and CSV export

Open **Reports** from a Canteen Admin or Super Admin dashboard. Select an
inclusive date range in IST, apply filters, and select **Export CSV**. Staff
access and the CSV are restricted to their assigned canteen. CSV monetary values
are in integer paise. See [report definitions and optional analysis](docs/REPORTING.md).

## Local release and pilot

See the [local release checklist](docs/LOCAL_RELEASE.md) for a fresh setup,
the three-role demo, QA commands, backup and restore, and the gates for a
future pilot.
