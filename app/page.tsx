import Link from "next/link";
import { InstallApp } from "@/components/install-app";

export default function Home() {
  return (
    <div className="mx-auto flex min-h-dvh max-w-6xl flex-col px-5 sm:px-10">
      <header className="flex items-center justify-between gap-4 py-5">
        <span className="text-xl font-bold tracking-tight">
          Seedhe<span className="text-primary">Food</span>
        </span>
        <nav aria-label="Home navigation" className="flex flex-wrap items-center gap-4">
          <InstallApp showButton />
          <Link href="/account" className="sf-secondary">Account</Link>
        </nav>
      </header>
      <main id="main-content" tabIndex={-1} className="flex flex-1 flex-col justify-center gap-6 py-5 sm:py-12">
        <section className="sf-hero sf-enter">
          <p className="text-sm font-semibold text-primary">CHRIST University · Kengeri Campus</p>
          <h1 className="mt-5 max-w-[14ch] text-[clamp(2.75rem,8vw,5.5rem)] leading-[1.02] font-black tracking-tight">
            Order food on campus
          </h1>
          <p className="mt-5 max-w-sm text-lg leading-relaxed text-muted-foreground">
            Browse the menu, order ahead, and collect when your food is ready.
          </p>
          <Link href="/canteens" className="sf-primary mt-7">
            Browse canteens <span className="sf-arrow" aria-hidden="true">→</span>
          </Link>
        </section>
        <nav aria-label="Order shortcuts" className="sf-enter sf-enter-next grid gap-3 sm:grid-cols-2">
          <Link href="/orders" className="sf-tile flex items-center justify-between gap-4 p-5">
            <span className="font-semibold">Order history</span><span aria-hidden="true" className="sf-arrow">→</span>
          </Link>
          <Link href="/support" className="sf-tile flex items-center justify-between gap-4 p-5">
            <span className="font-semibold">Get order help</span><span aria-hidden="true" className="sf-arrow">→</span>
          </Link>
        </nav>
      </main>
      <footer className="border-t border-border py-5 text-sm text-muted-foreground">SeedheFood · Kengeri Campus</footer>
    </div>
  );
}
