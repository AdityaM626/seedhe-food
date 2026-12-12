"use client";

import { useEffect, useState } from "react";

export function OrderAge({ createdAt, statusAt, overdueAfter }: { createdAt: number; statusAt: number; overdueAfter: number }) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const update = () => { if (!document.hidden) setNow(Date.now()); };
    const timer = setInterval(update, 30000);
    const initial = setTimeout(update, 0);
    document.addEventListener("visibilitychange", update);
    return () => {
      clearInterval(timer);
      clearTimeout(initial);
      document.removeEventListener("visibilitychange", update);
    };
  }, []);

  if (now === null) return null;
  const minutes = Math.max(0, Math.floor((now - createdAt) / 60000));
  const overdue = overdueAfter > 0 && now - statusAt >= overdueAfter * 60000;
  return (
    <span>
      {minutes === 0 ? "Just now" : `${minutes} min old`}
      {overdue && <span className="ml-2 rounded-md bg-amber-300 px-2 py-1 font-semibold text-slate-950">Overdue</span>}
    </span>
  );
}
