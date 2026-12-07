import type { ErrView } from "@/lib/errors";
export function ErrorBox({ e }: { e: ErrView }) {
  return (
    <div role="alert" className="rounded-lg border border-bad/40 bg-bad/10 p-4 text-sm">
      <div className="font-medium text-bad">Falhou: {e.what}</div>
      <dl className="mt-2 grid grid-cols-[110px_1fr] gap-x-3 gap-y-1">
        <dt className="text-muted">Motivo</dt><dd className="break-words">{e.why}</dd>
        <dt className="text-muted">Integração</dt><dd>{e.integration}</dd>
        {e.missing?.length ? <><dt className="text-muted">Falta configurar</dt><dd>{e.missing.join(", ")}</dd></> : null}
        <dt className="text-muted">Como corrigir</dt><dd>{e.fix}</dd>
        <dt className="text-muted">Repetir?</dt><dd>{e.retryable ? "Sim, pode tentar novamente." : "Não até corrigir a causa acima."}</dd>
      </dl>
    </div>
  );
}
export function Flash({ e, ok }: { e?: ErrView | null; ok?: string }) {
  if (e) return <ErrorBox e={e} />;
  if (ok) return <p className="rounded-lg border border-ok/40 bg-ok/10 p-3 text-sm text-ok">{ok}</p>;
  return null;
}
