import Link from "next/link";
import { Card } from "@/components/ui/card";
import { buttonClass, fieldClass } from "@/components/admin-controls";
import { withAdmin } from "@/lib/admin-access";
import { moderateReview } from "./actions";

type ModerationRow = {
  id: string; canteen: string; body: string; rating: number; reply: string | null; hidden: boolean; reasons: string[];
};

export default async function ReviewModerationPage({ searchParams }: PageProps<"/admin/reviews">) {
  const { status } = await searchParams;
  const reviews = await withAdmin(null, ({ tx, schema }) => tx<ModerationRow[]>`
    SELECT r."id", c."name" AS "canteen", r."body", r."rating", r."reply", r."hiddenAt" IS NOT NULL AS "hidden",
      ARRAY(SELECT p."reason" FROM ${tx(schema)}."ReviewReport" AS p WHERE p."reviewId" = r."id" ORDER BY p."createdAt" DESC LIMIT 10) AS "reasons"
    FROM ${tx(schema)}."Review" AS r JOIN ${tx(schema)}."Order" AS o ON o."id" = r."orderId"
    JOIN ${tx(schema)}."Canteen" AS c ON c."id" = o."canteenId"
    ORDER BY EXISTS (SELECT 1 FROM ${tx(schema)}."ReviewReport" WHERE "reviewId" = r."id") DESC, r."createdAt" DESC LIMIT 100
  `);
  return (
    <main id="main-content" tabIndex={-1} className="mx-auto max-w-3xl space-y-5 px-5 py-10">
      <Link href="/admin" className="font-semibold text-primary">Platform administration</Link>
      <h1 className="text-4xl font-bold">Review moderation</h1>
      {status && <p role="status">{status === "saved" ? "Moderation recorded." : "Enter a reason up to 500 characters."}</p>}
      {!reviews.length && <p>No reviews yet.</p>}
      <ul className="space-y-3">{reviews.map((review) => (
        <li key={review.id}>
          <Card className="space-y-3 p-5">
            <h2 className="text-xl font-semibold">{review.canteen} · {review.rating}/5 · {review.hidden ? "Hidden" : "Published"}</h2>
            <p className="whitespace-pre-wrap break-words">{review.body}</p>
            {review.reply && <p className="break-words">Canteen reply · {review.reply}</p>}
            {review.reasons.length > 0 && <section><h3 className="font-semibold">Reports</h3><ul className="list-inside list-disc">
              {review.reasons.map((reason, index) => <li key={index} className="break-words">{reason}</li>)}
            </ul></section>}
            <form action={moderateReview} className="grid gap-3">
              <input type="hidden" name="id" value={review.id} />
              <label className="grid gap-1">Moderation reason<textarea name="reason" required maxLength={500} className={fieldClass} /></label>
              <button className={buttonClass} name="operation" value={review.hidden ? "restore" : "hide"}>{review.hidden ? "Restore review" : "Hide review"}</button>
            </form>
          </Card>
        </li>
      ))}</ul>
    </main>
  );
}
