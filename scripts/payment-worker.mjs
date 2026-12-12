import "dotenv/config";
import { setTimeout as delay } from "node:timers/promises";

const secret = process.env.PAYMENTS_WORKER_SECRET ?? "";
const port = process.env.PAYMENTS_WORKER_PORT ?? "3001";
if (secret.length < 32 || !/^\d{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65535) {
  throw new Error("Configure a private PAYMENTS_WORKER_SECRET and a valid local port.");
}

do {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/api/payments/worker`, {
      method: "POST",
      headers: { Authorization: "Bearer " + secret },
      signal: AbortSignal.timeout(30000),
    });
    if (!response.ok) throw new Error("Worker returned HTTP " + response.status);
  } catch (error) {
    console.error(error.message);
    if (process.argv.includes("--once")) process.exitCode = 1;
  }
  if (process.argv.includes("--once")) break;
  await delay(5000);
} while (true);
