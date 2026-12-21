const mailbox = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/;

export async function sendGmailAuthEmail(to: string, subject: string, body: string) {
  const from = process.env.AUTH_EMAIL_FROM?.trim();
  const clientId = process.env.GMAIL_CLIENT_ID?.trim();
  const clientSecret = process.env.GMAIL_CLIENT_SECRET?.trim();
  const refreshToken = process.env.GMAIL_REFRESH_TOKEN?.trim();
  if (!from || !clientId || !clientSecret || !refreshToken) {
    throw new Error("Gmail authentication email delivery is not configured.");
  }
  if (!mailbox.test(from) || !mailbox.test(to) || /[\r\n]/.test(subject)) {
    throw new Error("Invalid Gmail message header.");
  }

  const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    }),
    redirect: "error",
    signal: AbortSignal.timeout(8000),
  });
  if (!tokenResponse.ok) throw new Error("Gmail OAuth token refresh failed.");
  const { access_token: accessToken } = await tokenResponse.json();
  if (typeof accessToken !== "string" || !accessToken) {
    throw new Error("Gmail OAuth response did not contain an access token.");
  }

  const raw = Buffer.from([
    `From: SeedheFood <${from}>`,
    `To: ${to}`,
    `Subject: ${subject}`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8",
    "",
    body.replace(/\r?\n/g, "\r\n"),
  ].join("\r\n"), "utf8").toString("base64url");

  const response = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ raw }),
    redirect: "error",
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error("Gmail authentication email delivery failed.");
}
