import Link from "next/link";
import type { RefundStatus } from "@/generated/prisma/enums";
import { buttonClass } from "@/components/admin-controls";
import { Card } from "@/components/ui/card";
import { withAdmin } from "@/lib/admin-access";
import { formatOrderTime, formatPaise, refundStatusLabel } from "@/lib/order-display";
import { reviewRefund } from "./actions";

type RefundRow = {
  id: string; reference: string; status: RefundStatus; reason: string; amountPaise: number;
  providerRefundId: string | null; reviewedAt: Date | null;
};

export default async function RefundReport({ searchParams }: PageProps<"/admin/refunds">) {
  const { status } = await searchParams;
  const { refunds, totals } = await withAdmin(null, async ({ tx, schema }) => {
    const refunds = await tx<RefundRow[]>`
      SELECT r."id", r."status", r."reason", r."amountPaise", r."providerRefundId", r."reviewedAt", o."reference"
      FROM ${tx(schema)}."Refund" AS r JOIN ${tx(schema)}."PaymentCapture" AS c ON c."id" = r."captureId"
      JOIN ${tx(schema)}."Order" AS o ON o."id" = c."orderId"
      ORDER BY r."reviewedAt" NULLS FIRST, r."dueAt" DESC, r."id" LIMIT 50
    `;
    const totals = await tx<{ status: RefundStatus; total: number; count: number }[]>`
      SELECT "status", sum("amountPaise")::float8 AS "total", count(*)::int AS "count"
      FROM ${tx(schema)}."Refund" GROUP BY "status" ORDER BY "status"
    `;
    return { refunds, totals };
  });
  return (
    <main id="main-content" tabIndex={-1} className="mx-auto max-w-4xl space-y-5 px-5 py-10">
      <Link className="font-semibold text-primary" href="/admin">Back to platform administration</Link>
      <h1 className="text-4xl font-bold">Test payment refunds</h1>
      {status && <p role="status">{status === "saved" ? "Review recorded." : "This refund cannot be retried automatically."}</p>}
      <ul className="space-y-2">
        {totals.map((total) => <li key={total.status}>{refundStatusLabel[total.status]} · {total.count} · {formatPaise(total.total)}</li>)}
      </ul>
      {refunds.length === 0 && <p>No refunds recorded.</p>}
      <ul className="space-y-3">
        {refunds.map((refund) => (
          <li key={refund.id}>
            <Card className="space-y-3 p-5">
              <h2 className="text-xl font-semibold">Order {refund.reference}</h2>
              <p>{refundStatusLabel[refund.status]} · {formatPaise(refund.amountPaise)}</p>
              <p className="text-muted-foreground">{refund.reason}</p>
              {refund.reviewedAt && <p className="text-sm">Reviewed {formatOrderTime(refund.reviewedAt)}</p>}
              <form action={reviewRefund} className="flex flex-wrap gap-3">
                <input type="hidden" name="id" value={refund.id} />
                <button name="operation" value="review" className={buttonClass}>Record review</button>
                {refund.status === "FAILED" && !refund.providerRefundId && (
                  <button name="operation" value="retry" className={buttonClass}>Retry with the same request key</button>
                )}
              </form>
            </Card>
          </li>
        ))}
      </ul>
    </main>
  );
}
