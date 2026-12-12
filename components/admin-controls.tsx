import type { ComponentProps } from "react";

export const fieldClass = "w-full rounded-lg border border-border bg-background px-3 py-2";
export const buttonClass = "w-fit cursor-pointer rounded-lg bg-primary px-4 py-2 font-semibold text-primary-foreground";

export function AdminInput({ label, ...props }: ComponentProps<"input"> & { label: string }) {
  return (
    <label className="grid gap-1">
      {label}
      <input {...props} className={fieldClass} />
    </label>
  );
}

export function AdminFeedback({ status }: { status: string | string[] | undefined }) {
  const message = status === "saved" ? "Changes saved."
    : status === "duplicate" ? "That URL key is already in use."
    : status === "invalid" ? "Check the values and try again."
    : null;
  return message && <p className="mt-4 text-muted-foreground" role="status">{message}</p>;
}
