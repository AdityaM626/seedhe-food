import Link from "next/link";
import { notFound } from "next/navigation";
import { AdminInput, buttonClass, fieldClass } from "@/components/admin-controls";
import { Card } from "@/components/ui/card";
import { withCustomer } from "@/lib/checkout";
import { evidenceEnabled } from "@/lib/support";
import { openSupportTicket } from "./actions";

export default async function OpenTicketPage({ params, searchParams }: PageProps<"/orders/[reference]/support">) {
  const { reference } = await params;
  const { status } = await searchParams;
  const order = await withCustomer(async ({ tx, schema, actorId }) => {
    const [order] = await tx<{ canteen: string; ticketId: string | null }[]>`
      SELECT c."name" AS "canteen", t."id" AS "ticketId"
      FROM ${tx(schema)}."Order" AS o JOIN ${tx(schema)}."Canteen" AS c ON c."id" = o."canteenId"
      LEFT JOIN ${tx(schema)}."SupportTicket" AS t ON t."orderId" = o."id" AND t."status" <> 'CLOSED'
      WHERE o."reference" = ${reference} AND o."customerId" = ${actorId}
    `;
    if (!order) notFound();
    return order;
  });
  return (
    <main id="main-content" tabIndex={-1} className="mx-auto max-w-3xl space-y-5 px-5 py-10">
      <Link href={`/orders/${reference}`} className="font-semibold text-primary">Back to order</Link>
      <h1 className="text-4xl font-bold">Get help with your order</h1>
      <Card className="space-y-3 p-5">
        <p>{order.canteen} · Order {reference}</p>
        {order.ticketId ? (
          <Link className="font-semibold text-primary" href={`/support/${order.ticketId}`}>Open existing ticket</Link>
        ) : (
          <>
            {status && <p role="status">{status === "evidence" ? "Attach a PNG or JPEG under 512 KiB when evidence uploads are enabled." : "Enter a title and description."}</p>}
            <form action={openSupportTicket.bind(null, reference)} className="grid gap-4">
              <label className="grid gap-1">Request type
                <select name="kind" className={fieldClass}><option value="ISSUE">Order issue</option><option value="REFUND_REQUEST">Refund request</option></select>
              </label>
              <AdminInput label="Title" name="title" required maxLength={120} />
              <label className="grid gap-1">Description<textarea name="body" className={fieldClass} required maxLength={2000} rows={5} /></label>
              {evidenceEnabled() && <AdminInput label="Private evidence (optional, PNG or JPEG, up to 512 KiB)" name="evidence" type="file" accept="image/png,image/jpeg" />}
              <p className="text-sm text-muted-foreground">Refund requests are sent to staff for review.</p>
              <button className={buttonClass}>Open support ticket</button>
            </form>
          </>
        )}
      </Card>
    </main>
  );
}
