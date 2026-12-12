import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";

export function newToken() {
  return randomBytes(32).toString("hex");
}

export function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

function derivePassword(password: string, salt: string) {
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 }, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}

export async function hashPassword(password: string) {
  const salt = randomBytes(16).toString("hex");
  return salt + ":" + (await derivePassword(password, salt)).toString("hex");
}

export async function passwordMatches(password: string, stored: string | null) {
  const [salt, expected] = stored?.split(":") ?? ["0".repeat(32), "0".repeat(128)];
  const actual = await derivePassword(password, salt);
  return timingSafeEqual(actual, Buffer.from(expected, "hex")) && stored !== null;
}

export function normalizeEmail(email: string) {
  return email.trim().toLowerCase();
}
