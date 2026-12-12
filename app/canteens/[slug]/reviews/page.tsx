import Link from "next/link";
import { notFound } from "next/navigation";
import { Card } from "@/components/ui/card";
import { buttonClass, fieldClass } from "@/components/admin-controls";
import { currentAccount } from "@/lib/access";
import { getDatabase } from "@/lib/database";
import { reportReview } from "./actions";

export const dynamic = "force-dynamic";

type PublicReview = {
  id: string; rating: number; body: string; reply: string | null; reviewer: string | null;
  items: { name: string; rating: number }[];
};

export default async function PublicReviewsPage({ params, searchParams }: PageProps<"/canteens/[slug]/reviews">) {
  const { slug } = await params;
  const { status } = await searchParams;
  const { sql, schema } = getDatabase();
  const [canteen] = await sql<{ id: string; name: string }[]>`
    SELECT "id", "name" FROM ${sql(schema)}."Canteen" WHERE "slug" = ${slug} AND "deactivatedAt" IS NULL
  `;
  if (!canteen) notFound();
  const reviews = await sql<PublicReview[]>`
    SELECT r."id", r."rating", r."body", r."reply",
      CASE WHEN r."anonymous" THEN NULL ELSE u."name" END AS "reviewer",
      coalesce((SELECT jsonb_agg(jsonb_build_object('name', i."name", 'rating', q."rating") ORDER BY i."name", i."id")
        FROM ${sql(schema)}."ReviewItemRating" AS q JOIN ${sql(schema)}."OrderItem" AS i ON i."id" = q."orderItemId"
        WHERE q."reviewId" = r."id"), '[]'::jsonb) AS "items"
    FROM ${sql(schema)}."Review" AS r JOIN ${sql(schema)}."Order" AS o ON o."id" = r."orderId"
    JOIN ${sql(schema)}."User" AS u ON u."id" = o."customerId"
    WHERE o."canteenId" = ${canteen.id} AND r."hiddenAt" IS NULL ORDER BY r."createdAt" DESC, r."id" LIMIT 100
  `;
  const account = await currentAccount();
  return (
    <main id="main-content" tabIndex={-1} className="mx-auto max-w-3xl space-y-5 px-5 py-10">
      <Link className="font-semibold text-primary" href={`/canteens/${slug}`}>Back to menu</Link>
      <h1 className="text-4xl font-bold">{canteen.name} reviews</h1>
      {status === "reported" && <p role="status">Report received.</p>}
      {status === "invalid" && <p role="status">Enter a report reason up to 500 characters.</p>}
      {!reviews.length && <p className="text-muted-foreground">No published reviews yet.</p>}
      <ul className="space-y-3">{reviews.map((review) => (
        <li key={review.id}>
          <Card className="space-y-3 p-5">
            <h2 className="text-xl font-semibold">{review.rating}/5 · {review.reviewer ?? "Verified customer"}</h2>
            <p className="whitespace-pre-wrap break-words">{review.body}</p>
            {review.items.length > 0 && <ul className="text-muted-foreground">{review.items.map((item, index) => <li key={index}>{item.name} · {item.rating}/5</li>)}</ul>}
            {review.reply && <div className="border-l-2 border-primary pl-3"><p className="font-semibold">Canteen reply</p><p className="whitespace-pre-wrap break-words">{review.reply}</p></div>}
            {account?.role === "CUSTOMER" && (
              <details>
                <summary className="cursor-pointer text-primary">Report review</summary>
                <form action={reportReview.bind(null, slug)} className="mt-2 grid gap-3">
                  <input type="hidden" name="id" value={review.id} />
                  <label className="grid gap-1">Reason<textarea className={fieldClass} name="reason" required maxLength={500} /></label>
                  <button className={buttonClass}>Send report</button>
                </form>
              </details>
            )}
          </Card>
        </li>
      ))}</ul>
    </main>
  );
}
