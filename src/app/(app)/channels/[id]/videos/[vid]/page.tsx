import { notFound } from "next/navigation";
import { ownedChannel, requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import type { VideoPlan } from "@/lib/ai-tasks";
import type { Report } from "@/lib/compliance";

const COLOR = { APPROVED: "bg-ok/20 text-ok", "REVIEW REQUIRED": "bg-warn/20 text-warn", BLOCKED: "bg-bad/20 text-bad" } as const;
export default async function VideoPage({ params }: { params: Promise<{ id: string; vid: string }> }) {
  const { id, vid } = await params;
  const u = await requireUser(); if (!ownedChannel(u.id, id)) notFound();
  const v = db().prepare("SELECT * FROM videos WHERE id=? AND channel_id=?").get(vid, id) as Record<string, string> | undefined; if (!v) notFound();
  const scenes = JSON.parse(v.plan_json) as VideoPlan["scenes"], research = JSON.parse(v.research_json) as VideoPlan["research"];
  const md = JSON.parse(v.metadata_json) as VideoPlan["metadata"], rep = JSON.parse(v.compliance_json) as Report;
  return (<div className="space-y-6">
    <div className="flex flex-wrap items-center gap-3"><h1 className="text-2xl font-semibold">{md.title}</h1><span className={`badge ${COLOR[rep.status]}`}>{rep.status}</span><span className="badge bg-white/10">{v.status}</span></div>
    <section className="card"><h2 className="mb-2 font-medium">Relatório de conformidade</h2><ul className="space-y-1 text-sm">{rep.findings.map((f, i) => <li key={i}>{f.level === "block" ? "⛔" : f.level === "review" ? "⚠️" : "ℹ️"} {f.text}</li>)}</ul><p className="mt-3 text-xs text-muted">{rep.disclaimer}</p></section>
    <section className="card"><h2 className="mb-2 font-medium">Publicação</h2><p className="text-sm text-muted">Render MP4, miniatura e upload ainda não implementados (Estágios 5–7). Nada foi enviado ao YouTube.</p></section>
    <section className="card"><h2 className="mb-2 font-medium">Pesquisa</h2><p className="mb-1 text-xs text-muted">{research.unverifiedNote}</p>
      <ul className="ml-4 list-disc text-sm">{research.facts.map((f, i) => <li key={i}>{f.claim} <span className="text-muted">[{f.source}]</span></li>)}</ul>
      <h3 className="mt-3 text-sm font-medium">Hipóteses / especulação</h3><ul className="ml-4 list-disc text-sm text-muted">{research.hypotheses.map((h, i) => <li key={i}>{h}</li>)}</ul></section>
    <section className="card"><h2 className="mb-2 font-medium">Roteiro</h2><p className="whitespace-pre-line text-sm">{v.script}</p></section>
    <section className="card"><h2 className="mb-2 font-medium">Cenas ({scenes.length})</h2><div className="space-y-3">{scenes.map((s) => (
      <details key={s.n} className="rounded-lg border border-line p-3 text-sm"><summary className="cursor-pointer">Cena {s.n} · {s.seconds}s — {s.visual.slice(0, 90)}</summary>
        <dl className="mt-2 space-y-1 text-muted"><div><b>Narração:</b> {s.narration}</div><div><b>Prompt de imagem:</b> {s.imagePrompt}</div><div><b>Prompt de vídeo:</b> {s.videoPrompt}</div><div><b>Câmera:</b> {s.camera}</div><div><b>Animação:</b> {s.animation}</div><div><b>Textos:</b> {s.overlays}</div><div><b>SFX:</b> {s.sfx}</div><div><b>Transição:</b> {s.transition}</div></dl></details>))}</div></section>
    <section className="card space-y-1 text-sm"><h2 className="mb-2 font-medium">Metadados</h2><div><b>Alternativos:</b> {md.altTitles.join(" | ")}</div><div className="whitespace-pre-line"><b>Descrição:</b> {md.description}</div>
      <div><b>Tags:</b> {md.tags.join(", ")}</div><div><b>Hashtags:</b> {md.hashtags.join(" ")}</div><div><b>Capítulos:</b> {md.chapters.map((c) => `${c.t} ${c.title}`).join(" · ")}</div>
      <div><b>Categoria:</b> {md.category} · <b>Playlist:</b> {md.playlist} · <b>Para crianças:</b> {md.madeForKids ? "sim" : "não"}</div><div><b>Divulgação de IA:</b> {md.aiDisclosure}</div></section>
  </div>);
}
