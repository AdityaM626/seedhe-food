import { createSign, randomUUID } from "node:crypto";
import { link, mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { localMailboxPath } from "@/lib/local-mail";

export function emailProvider() {
  if (process.env.NOTIFICATION_EMAIL_MODE === "local" && process.env.AUTH_LOCAL_MAIL === "1") return "local";
  if (process.env.NOTIFICATION_EMAIL_MODE === "resend" && process.env.RESEND_API_KEY && process.env.NOTIFICATION_FROM) return "resend";
  return null;
}

export function firebaseClientConfig() {
  const projectId = process.env.FCM_PROJECT_ID ?? "";
  const apiKey = process.env.FCM_WEB_API_KEY;
  const appId = process.env.FCM_WEB_APP_ID;
  const messagingSenderId = process.env.FCM_SENDER_ID;
  const vapidKey = process.env.FCM_VAPID_KEY;
  if (!/^[a-z0-9][a-z0-9-]{2,62}$/.test(projectId) || !apiKey || !appId || !messagingSenderId || !vapidKey
    || !process.env.FCM_CLIENT_EMAIL || !process.env.FCM_PRIVATE_KEY) return null;
  return { projectId, apiKey, appId, messagingSenderId, vapidKey };
}

async function storeLocalEmail(id: string, to: string, subject: string, body: string) {
  const mailbox = localMailboxPath();
  await mkdir(mailbox, { recursive: true, mode: 0o700 });
  const draft = join(mailbox, ".notification-" + randomUUID());
  const file = join(mailbox, "notification-" + id + ".json");
  const message = JSON.stringify({ to, subject, body }, null, 2);
  await writeFile(draft, message, { mode: 0o600, flag: "wx" });
  try {
    await link(draft, file);
  } catch (error) {
    if (!(error instanceof Error) || !("code" in error) || error.code !== "EEXIST") throw error;
    if (await readFile(file, "utf8") !== message) throw new Error("Conflicting notification message.");
  } finally {
    await unlink(draft);
  }
}

export async function sendNotificationEmail(id: string, email: string, title: string, reference: string) {
  const mode = emailProvider();
  const body = `${title}.\nOrder ${reference}. Open SeedheFood to view your order.`;
  if (mode === "local") return storeLocalEmail(id, email, title, body);
  if (mode !== "resend") throw new Error("Email delivery is disabled.");

  const result = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + process.env.RESEND_API_KEY,
      "Content-Type": "application/json",
      "Idempotency-Key": "seedhefood-notification-" + id,
    },
    body: JSON.stringify({ from: process.env.NOTIFICATION_FROM, to: [email], subject: title, text: body }),
    redirect: "error",
    signal: AbortSignal.timeout(8000),
  });
  if (!result.ok) throw new Error("Email delivery failed.");
}

let token: { value: string; expiry: number } | undefined;

async function fcmAccessToken() {
  if (token && token.expiry > Date.now()) return token.value;
  const now = Math.floor(Date.now() / 1000);
  const json = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const endpoint = "https://oauth2.googleapis.com/token";
  const unsigned = json({ alg: "RS256", typ: "JWT" }) + "." + json({
    iss: process.env.FCM_CLIENT_EMAIL, sub: process.env.FCM_CLIENT_EMAIL, aud: endpoint,
    iat: now, exp: now + 3600, scope: "https://www.googleapis.com/auth/firebase.messaging",
  });
  const signature = createSign("RSA-SHA256").update(unsigned)
    .sign(process.env.FCM_PRIVATE_KEY!.replace(/\\n/g, "\n")).toString("base64url");
  const response = await fetch(endpoint, {
    method: "POST",
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: unsigned + "." + signature,
    }),
    redirect: "error",
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error("Push authorization failed.");
  const authorized: { access_token: string; expires_in: number } = await response.json();
  token = { value: authorized.access_token, expiry: Date.now() + Math.max(0, authorized.expires_in - 60) * 1000 };
  return token.value;
}

export async function sendNotificationPush(deviceToken: string, notificationId: string) {
  const config = firebaseClientConfig();
  if (!config) throw new Error("Push delivery is disabled.");

  const response = await fetch(`https://fcm.googleapis.com/v1/projects/${config.projectId}/messages:send`, {
    method: "POST",
    headers: { Authorization: "Bearer " + await fcmAccessToken(), "Content-Type": "application/json" },
    body: JSON.stringify({
      message: {
        token: deviceToken,
        data: { source: "seedhefood", alertId: notificationId },
        webpush: { headers: { TTL: "300", Topic: notificationId.replace(/-/g, "") } },
      },
    }),
    redirect: "error",
    signal: AbortSignal.timeout(8000),
  });
  if (response.status === 404) {
    const result = await response.json();
    if (result.error?.details?.some((detail: { errorCode?: string }) => detail.errorCode === "UNREGISTERED")) return false;
  }
  if (!response.ok) throw new Error("Push delivery failed.");
  return true;
}
