import { timingSafeEqual } from "node:crypto";
import { hashToken } from "@/lib/auth-crypto";
import { runNotificationJobs } from "@/lib/notification-worker";
import { escalateDueTickets } from "@/lib/support-worker";
import { runPaymentJobs } from "@/lib/payment-worker";

export async function POST(request: Request) {
  const secret = process.env.PAYMENTS_WORKER_SECRET ?? "";
  const provided = request.headers.get("authorization") ?? "";
  if (secret.length < 32 || !timingSafeEqual(Buffer.from(hashToken("Bearer " + secret)), Buffer.from(hashToken(provided)))) {
    return new Response(null, { status: 401 });
  }
  const results = await Promise.allSettled([runPaymentJobs(), runNotificationJobs(), escalateDueTickets()]);
  if (results.some((result) => result.status === "rejected")) return new Response(null, { status: 503 });
  return Response.json({ done: true });
}
