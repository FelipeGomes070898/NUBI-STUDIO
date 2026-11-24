"use client";
import { useActionState } from "react";
import type { FormState } from "@/app/actions";

export default function ActionForm({ action, children, submit, className = "space-y-4" }: {
  action: (s: FormState, f: FormData) => Promise<FormState>; children: React.ReactNode; submit: string; className?: string;
}) {
  const [state, run, pending] = useActionState(action, undefined);
  return (
    <form action={run} className={className}>
      {children}
      {state?.error && <p role="alert" className="rounded-lg bg-bad/10 p-3 text-sm text-bad">{state.error}</p>}
      <button className="btn" disabled={pending}>{pending ? "Processando… (pode levar até 1–2 min)" : submit}</button>
    </form>
  );
}
