import type { OrderStatus } from "@/generated/prisma/enums";

const currency = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" });
const dateTime = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" });

export function formatPaise(paise: number) {
  return currency.format(paise / 100);
}

export function formatOrderTime(timestamp: Date) {
  return dateTime.format(timestamp) + " IST";
}

export const orderStatusLabel: Record<OrderStatus, string> = {
  AWAITING_PAYMENT: "Awaiting online payment",
  EXPIRED: "Payment window expired",
  PENDING_APPROVAL: "Awaiting canteen approval",
  CONFIRMED: "Confirmed",
  PREPARING: "Preparing",
  READY: "Ready for pickup",
  COLLECTED: "Collected",
  UNCOLLECTED: "Uncollected",
  REJECTED: "Rejected",
  CANCELLED: "Cancelled",
};

export const refundStatusLabel = {
  QUEUED: "Refund queued",
  PROCESSING: "Refund processing",
  PROCESSED: "Refund processed",
  FAILED: "Refund needs staff review",
} as const;
