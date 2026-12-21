import { sendGmailAuthEmail } from "@/lib/gmail-auth-mail";
import { writeLocalMessage } from "@/lib/local-mail";
import { randomUUID } from "node:crypto";

export async function sendPasswordReset(email: string, code: string) {
  const subject = "Reset your SeedheFood password";
  if (process.env.AUTH_LOCAL_MAIL === "1") {
    await writeLocalMessage(email, subject, code);
    return;
  }

  const body = `Use this code to reset your password in SeedheFood. It expires in 15 minutes.\n\n${code}\n\nIf you did not request this code, you can ignore this message.`;

  if (process.env.AUTH_EMAIL_MODE === "gmail") {
    await sendGmailAuthEmail(email, subject, body);
    return;
  }

  const key = process.env.RESEND_API_KEY;
  const from = process.env.AUTH_EMAIL_FROM;
  if (process.env.AUTH_EMAIL_MODE !== "resend" || !key || !from) {
    throw new Error("Authentication email delivery is not configured.");
  }

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + key,
      "Content-Type": "application/json",
      "Idempotency-Key": "seedhefood-auth/" + randomUUID(),
    },
    body: JSON.stringify({
      from, to: [email], subject,
      text: body,
    }),
    redirect: "error",
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error("Authentication email delivery failed.");
}
