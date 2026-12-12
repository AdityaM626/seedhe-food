import "dotenv/config";
import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { execFileSync, spawn } from "node:child_process";
import { cp, mkdtemp, mkdir, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { releaseBrowser } from "../tests/release-browser.mjs";

const mode = new Set(process.argv.slice(2));
const source = new URL(process.env.DATABASE_URL ?? "postgresql://127.0.0.1/seedhefood");
const port = Number(process.env.QA_PORT ?? 3104);
assert.match(source.protocol, /^postgres(?:ql)?:$/);
assert.ok(["127.0.0.1", "localhost", "[::1]"].includes(source.hostname), "QA requires a loopback PostgreSQL URL.");
assert.ok(Number.isInteger(port) && port > 1023 && port <= 65535, "QA_PORT must be an unused local port.");
assert.ok(!source.searchParams.get("schema") || source.searchParams.get("schema") === "public", "QA expects the public schema.");

const temp = await mkdtemp(join(tmpdir(), "seedhefood-release-"));
const nonce = randomUUID().replaceAll("-", "").slice(0, 12);
const fresh = "seedhefood_qa_fresh_" + nonce;
const legacy = "seedhefood_qa_legacy_" + nonce;
const restored = "seedhefood_qa_restored_" + nonce;
const created = [];
const origin = `http://127.0.0.1:${port}`;
const mailbox = join(temp, "mail");
const workerSecret = randomBytes(32).toString("hex");
const pg = {
  ...process.env,
  PGHOST: source.hostname.replaceAll("[", "").replaceAll("]", ""),
  PGPORT: source.port || "5432",
  PGUSER: source.username ? decodeURIComponent(source.username) : process.env.PGUSER,
  PGPASSWORD: source.password ? decodeURIComponent(source.password) : process.env.PGPASSWORD,
};

let app;
function environment(name) {
  const url = new URL(source);
  url.pathname = "/" + name;
  return {
    ...process.env,
    DATABASE_URL: url.toString(),
    SEEDHEFOOD_LOCAL_MAIL_DIR: mailbox,
    AUTH_LOCAL_MAIL: "1",
    AUTH_EMAIL_DOMAINS: "seedhefood.test",
    PAYMENTS_MODE: "simulator",
    PAYMENTS_SIMULATOR_SECRET: randomBytes(32).toString("hex"),
    PAYMENTS_WORKER_SECRET: workerSecret,
    PICKUP_SECRET: pickupSecret,
    NOTIFICATION_EMAIL_MODE: "off",
    FCM_PROJECT_ID: "",
    SUPPORT_LOCAL_EVIDENCE: "1",
  };
}
const pickupSecret = randomBytes(32).toString("hex");
const freshEnv = environment(fresh);

function run(program, args, options = {}) {
  try {
    return execFileSync(program, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], ...options }).trim();
  } catch (error) {
    throw new Error(`${program} ${args[0]} failed (exit ${error.status ?? "unknown"}).`);
  }
}

function createDatabase(name) {
  assert.match(name, /^seedhefood_qa_(fresh|legacy|restored)_[a-f0-9]{12}$/);
  run("createdb", ["-w", name], { env: pg });
  created.push(name);
}

function sql(name, statement) {
  assert.ok(created.includes(name), "SQL is restricted to QA-created databases.");
  return run("psql", ["-X", "-w", "-qAt", "-v", "ON_ERROR_STOP=1", "-d", name, "-c", statement], { env: pg });
}

function npm(args, env) {
  run("npm", args, { env });
}

async function start() {
  let startup = "";
  app = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "--hostname", "127.0.0.1", "--port", String(port)], {
    env: freshEnv, stdio: ["ignore", "pipe", "pipe"],
  });
  app.stdout.on("data", (chunk) => { startup = (startup + chunk.toString()).slice(-4096); });
  app.stderr.on("data", (chunk) => {
    for (const line of chunk.toString().split("\n")) {
      if (line.startsWith('{"event":"request_error"')) process.stderr.write(line + "\n");
    }
  });
  for (let attempt = 0; attempt < 50; attempt++) {
    if (app.exitCode !== null) throw new Error("QA server could not start. Check that QA_PORT is unused.");
    if (!startup.includes(origin) || !startup.includes("Ready")) {
      await delay(150);
      continue;
    }
    try {
      const result = await fetch(origin, { signal: AbortSignal.timeout(1000) });
      if (result.ok && (await result.text()).includes("Campus canteen ordering")) return;
    } catch {
      // The process may still be starting.
    }
    await delay(150);
  }
  throw new Error("QA server did not become ready.");
}

async function stop() {
  if (app?.exitCode === null && app?.signalCode === null) {
    const exited = once(app, "exit");
    app.kill();
    await exited;
  }
}

function fingerprint(name) {
  return sql(name, `SELECT md5(concat_ws('|',
    (SELECT string_agg(concat_ws(':',"id","status","totalPaise","paymentStatus"), ',' ORDER BY "id") FROM "Order"),
    (SELECT string_agg(concat_ws(':',"id","amountPaise","settlement"), ',' ORDER BY "id") FROM "PaymentCapture"),
    (SELECT string_agg(concat_ws(':',"id","status","amountPaise"), ',' ORDER BY "id") FROM "Refund"),
    (SELECT string_agg(concat_ws(':',"id","action"), ',' ORDER BY "id") FROM "AuditEvent")
  ))`);
}

async function verifyBackup() {
  createDatabase(legacy);
  const migrations = resolve("prisma/migrations");
  const previous = join(temp, "previous");
  await mkdir(previous);
  const releases = (await readdir(migrations, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory()).map(({ name }) => name).sort();
  assert.ok(releases.length > 1);
  for (const name of releases.slice(0, -1)) {
    await cp(join(migrations, name), join(previous, name), { recursive: true });
  }
  await cp(join(migrations, "migration_lock.toml"), join(previous, "migration_lock.toml"));
  const config = join(temp, "previous.config.mjs");
  await writeFile(config, `export default { schema: ${JSON.stringify(resolve("prisma/schema.prisma"))},
    migrations: { path: ${JSON.stringify(previous)} }, datasource: { url: process.env.DATABASE_URL } };\n`);
  npm(["exec", "--", "prisma", "migrate", "deploy", "--config", config], environment(legacy));
  npm(["run", "db:seed:local"], environment(legacy));
  sql(legacy, `
    INSERT INTO "User" ("id","email","verifiedAt") VALUES ('qa-legacy-user','legacy@seedhefood.test',now());
    INSERT INTO "Order" ("id","reference","customerId","canteenId","checkoutKey","quoteHash","status","totalPaise","paymentStatus","paidAt")
    SELECT 'qa-legacy-order','QA-LEGACY','qa-legacy-user',"id",'qa-legacy-key','qa-fixture','COLLECTED',9500,'PAID',now()
    FROM "Canteen" WHERE "slug" = 'north-canteen';
    INSERT INTO "AuditEvent" ("id","actorId","action","targetId","changes")
    VALUES ('qa-legacy-audit','qa-legacy-user','test.fixture','qa-legacy-order','{}');
  `);
  assert.equal(sql(legacy, "SELECT count(*) FROM \"Order\""), "1");
  const before = fingerprint(legacy);
  const dump = join(temp, "legacy.pgdump");
  run("pg_dump", ["-w", "--format=custom", "--no-owner", "--no-acl", "--file", dump, legacy], { env: pg });
  createDatabase(restored);
  run("pg_restore", ["-w", "--exit-on-error", "--no-owner", "--no-acl", "--dbname", restored, dump], { env: pg });
  assert.equal(fingerprint(restored), before);
  npm(["run", "db:migrate"], environment(restored));
  npm(["run", "db:status"], environment(restored));
  assert.equal(fingerprint(restored), before);
  console.log("Backup, restore, upgrade from preceding migration set, and data preservation passed.");
}

async function loadCheck() {
  const tokens = Array.from({ length: 100 }, () => randomBytes(32).toString("hex"));
  const hashes = tokens.map((token, index) => `('${createHash("sha256").update(token).digest("hex")}','qa-load-${index + 1}',now() + interval '1 hour')`);
  sql(fresh, `
    INSERT INTO "User" ("id","email","verifiedAt")
      SELECT 'qa-load-' || i, 'load' || i || '@seedhefood.test', now() FROM generate_series(1,1000) AS i;
    INSERT INTO "Session" ("tokenHash","userId","expiresAt") VALUES ${hashes.join(",")};
    INSERT INTO "Order" ("id","reference","customerId","canteenId","checkoutKey","quoteHash","status","totalPaise","createdAt")
      SELECT 'qa-load-order-'||i, 'LOAD-'||i, 'qa-load-'||((i-1)%1000+1), c."id", 'qa-load-'||i, 'qa-load-fixture',
             'CANCELLED', 9500, now() - (i%7)*interval '1 day'
      FROM generate_series(1,1200) AS i JOIN "Canteen" AS c ON c."slug" = CASE WHEN i%2=0 THEN 'north-canteen' ELSE 'south-canteen' END;
  `);

  const slots = Array.from({ length: 100 }, (_, index) => {
    if (index < 20) return { path: "/canteens" };
    if (index < 70) return { path: "/canteens/" + (index % 2 ? "north-canteen" : "south-canteen") };
    if (index < 80) return { path: "/canteens/north-canteen/reviews" };
    return { path: "/orders", cookie: "seedhefood_session=" + tokens[index] };
  });
  async function measure({ path, cookie }) {
    const started = performance.now();
    try {
      const response = await fetch(origin + path, {
        headers: cookie ? { Cookie: cookie } : undefined,
        redirect: "manual", signal: AbortSignal.timeout(10000),
      });
      await response.arrayBuffer();
      return { ms: performance.now() - started, ok: response.status === 200 };
    } catch {
      return { ms: performance.now() - started, ok: false };
    }
  }

  await Promise.all([slots[0], slots[20], slots[21], slots[70], slots[80]].map(measure));
  const samples = [];
  const started = performance.now();
  for (let round = 0; round < 3; round++) samples.push(...await Promise.all(slots.map(measure)));
  const wall = performance.now() - started;
  const durations = samples.map(({ ms }) => ms).sort((a, b) => a - b);
  const percentile = (fraction) => Math.round(durations[Math.ceil(durations.length * fraction) - 1]);
  const result = {
    concurrencyPerWave: slots.length, requests: samples.length, errors: samples.filter(({ ok }) => !ok).length,
    p50Ms: percentile(0.50), p95Ms: percentile(0.95), p99Ms: percentile(0.99),
    maxMs: percentile(1), wallMs: Math.round(wall), requestsPerSecond: Number((samples.length * 1000 / wall).toFixed(1)),
  };
  console.log(JSON.stringify(result));
  assert.equal(result.errors, 0, "The read workload returned errors.");
}

try {
  createDatabase(fresh);
  npm(["run", "db:migrate"], freshEnv);
  npm(["run", "db:status"], freshEnv);
  npm(["run", "db:seed:local"], freshEnv);
  npm(["run", "auth:provision:local", "--", "demo"], freshEnv);
  await start();
  assert.equal((await fetch(origin + "/canteens")).status, 200);
  assert.equal((await fetch(origin + "/manifest.webmanifest")).status, 200);
  assert.equal((await fetch(origin + "/missing-qa-page")).status, 404);
  console.log("Fresh migrations, fixtures, localhost, manifest and 404 passed.");

  if (mode.has("--browser")) {
    await releaseBrowser({
      origin, temp, mailbox, disconnect: stop, reconnect: start,
      expirePayment: (reference) => {
        assert.match(reference, /^[A-F0-9]{16}$/);
        sql(fresh, `UPDATE "PaymentAttempt" SET "expiresAt" = now() - interval '1 second' WHERE "orderId" =
          (SELECT "id" FROM "Order" WHERE "reference" = '${reference}')`);
      },
      expireSession: () => sql(fresh, `UPDATE "Session" SET "expiresAt" = now() - interval '1 second'
        WHERE "userId" IN (SELECT "id" FROM "User" WHERE "email" = 'release-customer@seedhefood.test')`),
      runWorker: async () => {
        const response = await fetch(origin + "/api/payments/worker", {
          method: "POST", headers: { Authorization: "Bearer " + workerSecret },
        });
        assert.equal(response.status, 200);
      },
    });
    const before = fingerprint(fresh);
    await stop();
    await start();
    assert.equal(fingerprint(fresh), before);
    console.log("Orders, captures, refunds and audit state survived an application restart.");
  }

  await verifyBackup();
  if (mode.has("--load")) await loadCheck();
} finally {
  await stop();
  for (const database of [...created].reverse()) run("dropdb", ["-w", "--if-exists", database], { env: pg });
  await rm(temp, { force: true, recursive: true });
}
