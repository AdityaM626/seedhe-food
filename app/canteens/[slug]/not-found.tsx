import Link from "next/link";

export default function CanteenNotFound() {
  return (
    <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-6xl px-5 py-12 sm:px-10">
      <h1 className="text-4xl font-bold">Canteen not found</h1>
      <Link href="/canteens" className="mt-6 inline-block font-semibold text-primary underline-offset-4 hover:underline">
        Browse Kengeri Campus canteens
      </Link>
    </main>
  );
}
