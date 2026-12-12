"use client";

import Link from "next/link";

export default function PageError() {
  return (
    <main id="main-content" tabIndex={-1} className="mx-auto max-w-xl space-y-5 px-5 py-12">
      <h1 className="text-4xl font-bold">SeedheFood is temporarily unavailable</h1>
      <p className="text-muted-foreground">If you were placing an order, check your order history before trying again.</p>
      <div className="flex flex-wrap gap-4">
        <button type="button" onClick={() => window.location.assign(window.location.pathname + window.location.search)}
          className="cursor-pointer rounded-lg bg-primary px-4 py-2 font-semibold text-primary-foreground">
          Reload page
        </button>
        <Link href="/orders" className="py-2 font-semibold text-primary">Order history</Link>
      </div>
    </main>
  );
}
