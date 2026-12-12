"use client";

export function PrintTicket({ label = "Print ticket" }: { label?: string }) {
  return <button onClick={() => window.print()} className="cursor-pointer rounded-lg bg-primary px-4 py-2 font-semibold text-primary-foreground print:hidden">{label}</button>;
}
