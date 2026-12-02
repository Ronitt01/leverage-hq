"use client";
import { useActionState } from "react";
import { Field, Input, Notice } from "@/components/ui";
import { SubmitButton } from "@/components/form";
import { signIn } from "./actions";

export function LoginForm() {
  const [state, action] = useActionState(signIn, null);
  return (
    <form action={action} className="mt-8 flex flex-col gap-5">
      <Field label="Member ID" name="username">
        <Input name="username" autoComplete="username" autoCapitalize="none" spellCheck={false} required aria-invalid={!!state?.error} />
      </Field>
      <Field label="Password" name="password">
        <Input name="password" type="password" autoComplete="current-password" required aria-invalid={!!state?.error} />
      </Field>
      {state?.error && <Notice tone="error">{state.error}</Notice>}
      <SubmitButton pendingText="Signing in…">Sign in</SubmitButton>
    </form>
  );
}
