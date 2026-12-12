import { writeLocalMessage } from "@/lib/local-mail";
import { hashToken } from "@/lib/auth-crypto";

export async function sendAuthCode(email: string, purpose: "VERIFY" | "RESET", code: string) {
  const subject = purpose === "VERIFY" ? "Verify your SeedheFood account" : "Reset your SeedheFood password";
  if (process.env.AUTH_LOCAL_MAIL === "1") {
    await writeLocalMessage(email, subject, code);
    return;
  }

  const key = process.env.RESEND_API_KEY;
  const from = process.env.AUTH_EMAIL_FROM;
  if (process.env.AUTH_EMAIL_MODE !== "resend" || !key || !from) {
    throw new Error("Authentication email delivery is not configured.");
  }

  const action = purpose === "VERIFY" ? "verify your account" : "reset your password";
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + key,
      "Content-Type": "application/json",
      "Idempotency-Key": "seedhefood-auth/" + hashToken(code),
    },
    body: JSON.stringify({
      from, to: [email], subject,
      text: `Use this code to ${action} in SeedheFood. It expires in 15 minutes.\n\n${code}\n\nIf you did not request this code, you can ignore this message.`,
    }),
    redirect: "error",
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error("Authentication email delivery failed.");
}
