"use client";
import { useActionState } from "react";
import type { FormState } from "@/app/actions";
import { ErrorBox } from "./ErrorBox";

export default function ActionForm({ action, children, submit, className = "space-y-4" }: {
  action: (s: FormState, f: FormData) => Promise<FormState>; children: React.ReactNode; submit: string; className?: string;
}) {
  const [state, run, pending] = useActionState(action, undefined);
  return (
    <form action={run} className={className}>
      {children}
      {state?.details ? <ErrorBox e={state.details} /> : state?.error && <p role="alert" className="rounded-lg bg-bad/10 p-3 text-sm text-bad">{state.error}</p>}
      <button className="btn" disabled={pending}>{pending ? "Processando…" : submit}</button>
    </form>
  );
}
