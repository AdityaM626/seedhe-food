import { createCipheriv, createDecipheriv, createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";

export const pickupMaxAttempts = 5;

function key(purpose: string) {
  const secret = process.env.PICKUP_SECRET ?? "";
  if (!/^[a-f0-9]{64}$/i.test(secret)) throw new Error("PICKUP_SECRET must be a 32-byte hexadecimal value.");
  return createHmac("sha256", Buffer.from(secret, "hex")).update(purpose).digest();
}

function digest(orderId: string, code: string) {
  return createHmac("sha256", key("pickup-verification")).update(orderId + ":" + code).digest();
}

export function matchesPickupCode(orderId: string, code: string, hash: string) {
  return /^[a-f0-9]{64}$/.test(hash) && timingSafeEqual(digest(orderId, code), Buffer.from(hash, "hex"));
}

export function makePickupCode(orderId: string, previousHash = "") {
  let code: string;
  do {
    code = String(randomInt(1000000)).padStart(6, "0");
  } while (matchesPickupCode(orderId, code, previousHash));

  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key("pickup-encryption"), nonce);
  cipher.setAAD(Buffer.from(orderId));
  const ciphertext = Buffer.concat([cipher.update(code, "utf8"), cipher.final()]);
  return {
    hash: digest(orderId, code).toString("hex"),
    encrypted: Buffer.concat([nonce, cipher.getAuthTag(), ciphertext]).toString("base64url"),
  };
}

export function readPickupCode(orderId: string, encrypted: string) {
  const data = Buffer.from(encrypted, "base64url");
  const cipher = createDecipheriv("aes-256-gcm", key("pickup-encryption"), data.subarray(0, 12));
  cipher.setAAD(Buffer.from(orderId));
  cipher.setAuthTag(data.subarray(12, 28));
  return Buffer.concat([cipher.update(data.subarray(28)), cipher.final()]).toString("utf8");
}
