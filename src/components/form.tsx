"use client";
import { useActionState, useEffect, useRef, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { Button, Notice } from "@/components/ui";
import type { ActionState } from "@/lib/server";

type Action = (prev: ActionState, fd: FormData) => Promise<ActionState>;

export function SubmitButton({ children, variant = "primary", small, pendingText = "Saving…" }: { children: ReactNode; variant?: "primary" | "secondary" | "danger" | "ghost"; small?: boolean; pendingText?: string }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant={variant} small={small} disabled={pending} aria-disabled={pending}>
      {pending ? pendingText : children}
    </Button>
  );
}

/** Form bound to a server action; shows its error/success message and can reset after success. */
export function ActionForm({ action, children, submit, reset = true, className = "flex flex-col gap-4", variant, small, confirm, quiet }: {
  action: Action; children?: ReactNode; submit: ReactNode; reset?: boolean; className?: string;
  variant?: "primary" | "secondary" | "danger" | "ghost"; small?: boolean; confirm?: string; quiet?: boolean;
}) {
  const [state, formAction] = useActionState(action, null);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => { if (state?.ok && reset) ref.current?.reset(); }, [state, reset]);
  return (
    <form
      ref={ref}
      action={formAction}
      className={className}
      onSubmit={(e) => { if (confirm && !window.confirm(confirm)) e.preventDefault(); }}
    >
      {children}
      {state?.error && <Notice tone="error">{state.error}</Notice>}
      {state?.ok && !quiet && <Notice tone="success">{state.ok}</Notice>}
      <div><SubmitButton variant={variant} small={small}>{submit}</SubmitButton></div>
    </form>
  );
}
