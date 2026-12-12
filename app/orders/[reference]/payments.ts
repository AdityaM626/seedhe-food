"use server";

import { randomUUID } from "node:crypto";
import { notFound, redirect } from "next/navigation";
import { withCustomer } from "@/lib/checkout";
import { activeProvider, razorpayRequest, signature, validProviderId, validSignature, webhookSecret, type GatewayPayment } from "@/lib/payment-provider";
import { applyPaymentEvent, prepareGatewayOrder, processSignedPaymentEvent } from "@/lib/payments";
import type { OrderStatus, PaymentProvider } from "@/generated/prisma/enums";

async function paymentAttempt(reference: string) {
  return withCustomer(async ({ tx, schema, actorId }) => {
    const [attempt] = await tx<{
      id: string; provider: PaymentProvider; providerOrderId: string | null;
      totalPaise: number; status: OrderStatus;
    }[]>`
      SELECT a."id", a."provider", a."providerOrderId", o."totalPaise", o."status"
      FROM ${tx(schema)}."PaymentAttempt" AS a JOIN ${tx(schema)}."Order" AS o ON o."id" = a."orderId"
      WHERE o."reference" = ${reference} AND o."customerId" = ${actorId}
    `;
    if (!attempt) notFound();
    return attempt;
  });
}

export async function openGatewayCheckout(reference: string) {
  const attempt = await paymentAttempt(reference);
  if (attempt.status !== "AWAITING_PAYMENT") redirect("/orders/" + reference);
  let status = "payment-open";
  try {
    await prepareGatewayOrder(attempt.id);
  } catch {
    status = "payment-wait";
  }
  redirect(`/orders/${reference}?status=${status}`);
}

export async function simulatePayment(reference: string, form: FormData) {
  const attempt = await paymentAttempt(reference);
  const secret = webhookSecret("SIMULATOR");
  const outcome = form.get("outcome");
  if (!secret || attempt.provider !== "SIMULATOR" || !attempt.providerOrderId
    || !["AWAITING_PAYMENT", "EXPIRED"].includes(attempt.status)
    || (outcome !== "paid" && outcome !== "failed" && outcome !== "refund-failure")) notFound();
  const event = outcome === "failed" ? "payment.failed" : "payment.captured";
  const body = Buffer.from(JSON.stringify({
    event,
    payload: { payment: { entity: {
      id: "sim_pay_" + randomUUID(), order_id: attempt.providerOrderId, amount: attempt.totalPaise,
      currency: "INR", status: outcome === "failed" ? "failed" : "captured",
      captured: outcome !== "failed", refundFailure: outcome === "refund-failure",
    } } },
  }));
  await processSignedPaymentEvent("SIMULATOR", randomUUID(), signature(secret, body), body);
  redirect("/orders/" + reference);
}

export async function verifyRazorpayPayment(reference: string, result: {
  razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string;
}) {
  const attempt = await paymentAttempt(reference);
  const secret = process.env.RAZORPAY_TEST_KEY_SECRET;
  if (activeProvider() !== "RAZORPAY_TEST" || attempt.provider !== "RAZORPAY_TEST" || !secret || !attempt.providerOrderId
    || result?.razorpay_order_id !== attempt.providerOrderId || !validProviderId(result?.razorpay_payment_id)
    || !validSignature(secret, attempt.providerOrderId + "|" + result.razorpay_payment_id, result.razorpay_signature)) return "invalid";
  try {
    const payment = await razorpayRequest<GatewayPayment>("payments/" + encodeURIComponent(result.razorpay_payment_id));
    if (payment.id !== result.razorpay_payment_id || payment.order_id !== attempt.providerOrderId
      || payment.amount !== attempt.totalPaise || payment.currency !== "INR") return "invalid";
    if (payment.status !== "captured") return "pending";
    return await applyPaymentEvent("RAZORPAY_TEST", "callback:" + payment.id, "payment.captured", payment);
  } catch {
    return "pending";
  }
}
