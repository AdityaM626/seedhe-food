import { createHmac, timingSafeEqual } from "node:crypto";
import type { PaymentProvider } from "@/generated/prisma/enums";

export function activeProvider(): PaymentProvider | null {
  if (process.env.PAYMENTS_MODE === "simulator" && process.env.AUTH_LOCAL_MAIL === "1"
    && (process.env.PAYMENTS_SIMULATOR_SECRET?.length ?? 0) >= 32) return "SIMULATOR";
  if (process.env.PAYMENTS_MODE === "razorpay-test" && razorpayPublicKey()
    && process.env.RAZORPAY_TEST_KEY_SECRET && process.env.RAZORPAY_TEST_WEBHOOK_SECRET) return "RAZORPAY_TEST";
  return null;
}

export function razorpayPublicKey() {
  const key = process.env.RAZORPAY_TEST_KEY_ID ?? "";
  return /^rzp_test_[a-zA-Z0-9]+$/.test(key) ? key : null;
}

export function signature(secret: string, body: string | Buffer) {
  return createHmac("sha256", secret).update(body).digest("hex");
}

export function validSignature(secret: string, body: string | Buffer, supplied: string) {
  return typeof supplied === "string" && /^[a-fA-F0-9]{64}$/.test(supplied)
    && timingSafeEqual(Buffer.from(signature(secret, body), "hex"), Buffer.from(supplied, "hex"));
}

export function webhookSecret(provider: PaymentProvider) {
  if (activeProvider() !== provider) return null;
  return provider === "SIMULATOR" ? process.env.PAYMENTS_SIMULATOR_SECRET! : process.env.RAZORPAY_TEST_WEBHOOK_SECRET!;
}

export function validProviderId(value: string) {
  return typeof value === "string" && /^[\w-]{1,100}$/.test(value);
}

export async function razorpayRequest<T>(path: string, body?: object, idempotency?: string): Promise<T> {
  const key = razorpayPublicKey();
  const secret = process.env.RAZORPAY_TEST_KEY_SECRET;
  if (activeProvider() !== "RAZORPAY_TEST" || !key || !secret) throw new Error("Razorpay Test Mode is unavailable.");

  const response = await fetch("https://api.razorpay.com/v1/" + path, {
    method: body ? "POST" : "GET",
    headers: {
      Authorization: "Basic " + Buffer.from(key + ":" + secret).toString("base64"),
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(idempotency ? { "X-Refund-Idempotency": idempotency } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error("Razorpay Test Mode API returned " + response.status);
  return response.json();
}

type GatewayOrder = { id: string; receipt: string; amount: number; currency: string };

export async function createGatewayOrder(provider: PaymentProvider, id: string, amount: number, retry: boolean) {
  if (activeProvider() !== provider) throw new Error("Payment adapter is unavailable.");
  if (provider === "SIMULATOR") return "sim_order_" + id;
  let order: GatewayOrder | undefined;
  if (retry) {
    const known = await razorpayRequest<{ items: GatewayOrder[] }>("orders?count=100&receipt=" + encodeURIComponent(id));
    order = known.items.find((item) => item.receipt === id);
  }
  order ??= await razorpayRequest<GatewayOrder>("orders", { amount, currency: "INR", receipt: id, partial_payment: false });
  if (order.receipt !== id || order.amount !== amount || order.currency !== "INR" || !validProviderId(order.id)) {
    throw new Error("Unexpected gateway order response.");
  }
  return order.id;
}

export type GatewayPayment = { id: string; order_id: string; amount: number; currency: string; status: string; captured?: boolean; refundFailure?: boolean };
export type GatewayRefund = { id: string; payment_id: string; amount: number; currency: string; status: string; receipt: string | null };
