import { mkdir, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { join } from "node:path";

export function localMailboxPath() {
  return process.env.SEEDHEFOOD_LOCAL_MAIL_DIR || join(process.cwd(), ".local-mail");
}

export async function writeLocalMessage(to: string, subject: string, body: string) {
  if (process.env.AUTH_LOCAL_MAIL !== "1") {
    throw new Error("Set AUTH_LOCAL_MAIL=1 to enable the local message sink.");
  }
  const mailbox = localMailboxPath();
  await mkdir(mailbox, { recursive: true, mode: 0o700 });
  await writeFile(join(mailbox, randomUUID() + ".json"), JSON.stringify({ to, subject, body }, null, 2), {
    mode: 0o600,
    flag: "wx",
  });
}
