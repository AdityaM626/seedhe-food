"use client";

import type { ComponentProps } from "react";
import { useFormStatus } from "react-dom";

export function PendingButton({ children, pendingLabel, disabled, ...props }: ComponentProps<"button"> & { pendingLabel: string }) {
  const { pending, data } = useFormStatus();
  const submitted = pending && (!props.name || data?.get(props.name) === props.value);
  return (
    <button {...props} disabled={disabled || pending} aria-busy={submitted}>
      {submitted && <span aria-hidden="true" className="sf-button-indicator" />}
      <span>{submitted ? pendingLabel : children}</span>
    </button>
  );
}
