import { processSignedPaymentEvent } from "@/lib/payments";

export async function POST(request: Request, context: RouteContext<"/api/payments/webhook/[provider]">) {
  const { provider } = await context.params;
  if (provider !== "razorpay" && provider !== "simulator") return new Response(null, { status: 404 });
  if (Number(request.headers.get("content-length")) > 131072) return new Response(null, { status: 413 });
  const raw = Buffer.from(await request.arrayBuffer());
  if (raw.length > 131072) return new Response(null, { status: 413 });

  const result = await processSignedPaymentEvent(
    provider === "razorpay" ? "RAZORPAY_TEST" : "SIMULATOR",
    request.headers.get("x-razorpay-event-id") ?? "",
    request.headers.get("x-razorpay-signature") ?? "",
    raw,
  );
  const status = result === "invalid" ? 400 : result === "unmatched" ? 409 : 200;
  return Response.json({ result }, { status });
}
