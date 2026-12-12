import Link from "next/link";

export default function NotFound() {
  return (
    <main id="main-content" tabIndex={-1} className="mx-auto max-w-xl space-y-5 px-5 py-12">
      <h1 className="text-4xl font-bold">Page not found</h1>
      <Link href="/" className="font-semibold text-primary">Back to SeedheFood</Link>
    </main>
  );
}
