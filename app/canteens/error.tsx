"use client";

import Link from "next/link";
import { Card } from "@/components/ui/card";

export default function CanteensError() {
  return (
    <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-6xl px-5 py-8 sm:px-10 sm:py-12">
      <Link href="/" className="font-semibold text-primary underline-offset-4 hover:underline">
        Back to SeedheFood
      </Link>
      <h1 className="mt-8 text-4xl font-bold tracking-tight sm:text-5xl">Kengeri Campus canteens</h1>
      <Card className="mt-6 p-6">
        <p role="alert">Campus canteens are temporarily unavailable.</p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="mt-4 cursor-pointer font-semibold text-primary underline-offset-4 hover:underline"
        >
          Try again
        </button>
      </Card>
    </main>
  );
}
