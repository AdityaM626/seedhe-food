"use client";

import { useEffect, useState } from "react";

let pending: Promise<Record<string, number | null>> | undefined;

export function WaitTime({ slug, initial }: { slug: string; initial: number }) {
  const [minutes, setMinutes] = useState<number | null>(initial);
  useEffect(() => {
    let active = true;
    const timer = setInterval(async () => {
      if (document.hidden) return;
      try {
        pending ??= fetch("/canteens/waits", { cache: "no-store" })
          .then(response => response.ok ? response.json() : {})
          .finally(() => { pending = undefined; });
        const values = await pending;
        if (active) setMinutes(values[slug] ?? null);
      } catch {
        if (active) setMinutes(null);
      }
    }, 30000);
    return () => { active = false; clearInterval(timer); };
  }, [slug]);
  return <span className="block text-sm font-medium text-muted-foreground">
    {minutes === null ? "Wait estimate unavailable" : `Estimated prep · ${minutes}–${minutes + 5} min`}
  </span>;
}
