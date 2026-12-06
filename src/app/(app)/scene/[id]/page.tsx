import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { getSceneClip } from "@/lib/scene";
import { retrySceneAction } from "@/app/actions";
import { ErrorBox } from "@/components/ErrorBox";
import type { ErrView } from "@/lib/errors";

export default async function SceneClip({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireUser(); const c = getSceneClip(u.id, (await params).id); if (!c) notFound();
  const busy = c.status === "queued" || c.status === "running";
  return (<div className="max-w-2xl space-y-4">{busy && <meta httpEquiv="refresh" content="5" />}
    <Link href="/scene" className="text-sm text-muted">← Cena com personagem</Link><h1 className="text-2xl font-semibold">Cena {c.aspect} · {c.duration_sec}s</h1>
    <div className="card text-sm">Status: <b>{{ queued: "na fila", running: "gerando no provedor…", done: "pronta", failed: "falhou" }[c.status]}</b>{c.task_id ? <span className="text-muted"> · tarefa {c.task_id}</span> : null}
      {busy && <p className="mt-2 text-xs text-muted">A página atualiza sozinha. Pode levar alguns minutos; se o servidor reiniciar, “Tentar novamente” retoma a mesma tarefa sem cobrar de novo.</p>}</div>
    {c.status === "done" && c.asset_id && (<div className="card space-y-2"><video controls className="max-h-[70vh] rounded-lg" src={`/api/media/${c.asset_id}`} />
      <a className="btn-ghost" href={`/api/media/${c.asset_id}?download=1`}>Baixar MP4</a>
      <p className="text-xs text-warn">Conteúdo sintético: ao publicar, marque o rótulo de conteúdo alterado/gerado por IA na plataforma (YouTube, Facebook, TikTok). Este clipe não foi publicado em lugar nenhum.</p></div>)}
    {c.status === "failed" && c.error_json && (<><ErrorBox e={JSON.parse(c.error_json) as ErrView} /><form action={retrySceneAction}><input type="hidden" name="id" value={c.id} /><button className="btn">Tentar novamente</button></form></>)}
    <details className="card text-xs"><summary className="cursor-pointer">Prompt</summary><pre className="mt-2 whitespace-pre-wrap">{c.prompt}</pre></details></div>);
}
