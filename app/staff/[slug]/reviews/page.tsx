import Link from "next/link";
import { Card } from "@/components/ui/card";
import { buttonClass, fieldClass } from "@/components/admin-controls";
import { withStaffOrders } from "@/lib/admin-access";
import { replyToReview } from "./actions";

export default async function StaffReviewsPage({ params, searchParams }: PageProps<"/staff/[slug]/reviews">) {
  const { slug } = await params;
  const { status } = await searchParams;
  const reviews = await withStaffOrders(slug, ({ tx, schema, canteenId }) => tx<{ id: string; rating: number; body: string; reply: string | null; hidden: boolean }[]>`
    SELECT r."id", r."rating", r."body", r."reply", r."hiddenAt" IS NOT NULL AS "hidden"
    FROM ${tx(schema)}."Review" AS r JOIN ${tx(schema)}."Order" AS o ON o."id" = r."orderId"
    WHERE o."canteenId" = ${canteenId} ORDER BY r."createdAt" DESC, r."id" LIMIT 100
  `);
  return (
    <main id="main-content" tabIndex={-1} className="mx-auto max-w-3xl space-y-5 px-5 py-10">
      <Link className="font-semibold text-primary" href={`/staff/${slug}/orders`}>Back to kitchen board</Link>
      <h1 className="text-4xl font-bold">Canteen reviews</h1>
      {status && <p role="status">{status === "saved" ? "Reply published." : "Enter a reply up to 1,000 characters."}</p>}
      {!reviews.length && <p>No reviews yet.</p>}
      <ul className="space-y-3">{reviews.map((review) => (
        <li key={review.id}>
          <Card className="space-y-3 p-5">
            <h2 className="text-xl font-semibold">{review.rating}/5{review.hidden && " · Hidden by moderation"}</h2>
            <p className="whitespace-pre-wrap break-words">{review.body}</p>
            {!review.hidden && <form action={replyToReview.bind(null, slug)} className="grid gap-3">
              <input type="hidden" name="id" value={review.id} />
              <label className="grid gap-1">Public reply<textarea name="reply" className={fieldClass} maxLength={1000} required defaultValue={review.reply ?? ""} /></label>
              <button className={buttonClass}>Publish reply</button>
            </form>}
          </Card>
        </li>
      ))}</ul>
    </main>
  );
}
