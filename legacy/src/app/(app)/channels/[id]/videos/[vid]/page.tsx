import Link from "next/link";
import { notFound } from "next/navigation";
import { ownedChannel, requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import type { Metadata, Research } from "@/lib/ai-tasks";
import type { Report } from "@/lib/compliance";
import type { Validation } from "@/lib/render";
import { STAGES } from "@/lib/pipeline";
import JobProgress from "@/components/JobProgress";
import { Flash } from "@/components/ErrorBox";
import { parseErr } from "@/lib/flash";
import { publishVideo, regenerateThumbs, retryPublishAction, retryVideo, selectThumbnail, updateMetadata } from "@/app/actions";
import { getAccount } from "@/lib/youtube";

const COLOR = { APPROVED: "bg-ok/20 text-ok", "REVIEW REQUIRED": "bg-warn/20 text-warn", BLOCKED: "bg-bad/20 text-bad" } as const;
export default async function VideoPage({ params, searchParams }: { params: Promise<{ id: string; vid: string }>; searchParams: Promise<{ e?: string; ok?: string }> }) {
  const { id, vid } = await params; const sp = await searchParams;
  const u = await requireUser(); const ch = ownedChannel(u.id, id); if (!ch) notFound();
  const v = db().prepare("SELECT * FROM videos WHERE id=? AND channel_id=?").get(vid, id) as Record<string, string> | undefined; if (!v) notFound();
  const job = db().prepare("SELECT id,status FROM render_jobs WHERE video_id=? ORDER BY created_at DESC LIMIT 1").get(vid) as { id: string; status: string } | undefined;
  const pub = db().prepare("SELECT id,status FROM publishing_jobs WHERE video_id=? ORDER BY created_at DESC LIMIT 1").get(vid) as { id: string; status: string } | undefined;
  const post = db().prepare("SELECT * FROM scheduled_posts WHERE video_id=?").get(vid) as Record<string, string | null> | undefined;
  const gv = db().prepare("SELECT validation_json,width,height,fps,duration,bytes FROM generated_videos WHERE video_id=?").get(vid) as { validation_json: string; width: number; height: number; fps: number; duration: number; bytes: number } | undefined;
  const assets = db().prepare("SELECT id,kind FROM media_assets WHERE video_id=? AND kind IN ('final_video','narration_mp3','narration_wav','subtitles_srt')").all(vid) as { id: string; kind: string }[];
  const A = (k: string) => assets.find((a) => a.kind === k)?.id;
  const thumbs = db().prepare("SELECT id,asset_id,variant,selected FROM thumbnails WHERE video_id=? ORDER BY variant").all(vid) as { id: string; asset_id: string; variant: number; selected: number }[];
  const scenes = db().prepare("SELECT s.*, (SELECT source FROM media_assets WHERE id=s.image_asset_id) AS img_src FROM scenes s WHERE video_id=? ORDER BY n").all(vid) as Record<string, string | number | null>[];
  const md: Metadata | null = v.metadata_json ? JSON.parse(v.metadata_json) : null;
  const rep: Report | null = v.compliance_json ? JSON.parse(v.compliance_json) : null;
  const research: Research | null = v.research_json ? JSON.parse(v.research_json) : null;
  const val: Validation | null = gv ? JSON.parse(gv.validation_json) : null;
  const acc = getAccount(ch.youtube_account_id, u.id);
  // só libera publicação quando TUDO está pronto (MP4 validado, miniaturas e relatório de conformidade)
  const rendered = !!v.final_asset_id && !!v.compliance_json && thumbs.length > 0;
  const localImgs = scenes.some((s) => s.img_src === "local-graphics");
  return (<div className="space-y-6">
    <div className="flex flex-wrap items-center gap-3"><h1 className="text-2xl font-semibold">{md?.title ?? v.topic}</h1>
      {rep && <span className={`badge ${COLOR[rep.status]}`}>{rep.status}</span>}<span className="badge bg-white/10">{v.status}</span>{post && <span className="badge bg-white/10">YouTube: {post.status}</span>}</div>
    <Flash e={parseErr(sp.e)} ok={sp.ok} />
    {job && (job.status !== "done" || !rendered) && <JobProgress id={vid} kind="render" stages={STAGES} label="Produção do vídeo" />}
    {job?.status === "failed" && <form action={retryVideo.bind(null, vid)}><button className="btn">Tentar novamente (reaproveita o que já foi gerado)</button></form>}
    {rendered && <>
      <section className="card space-y-3"><h2 className="font-medium">Vídeo final</h2>
        <video controls preload="metadata" className="w-full max-h-[70vh] rounded-lg bg-black" src={`/api/media/${v.final_asset_id}`} poster={thumbs.find((t) => t.selected)?.asset_id ? `/api/media/${thumbs.find((t) => t.selected)!.asset_id}` : undefined} />
        <div className="flex flex-wrap gap-2 text-sm"><a className="btn" href={`/api/media/${A("final_video")}?download=1`}>Baixar MP4</a>
          {A("narration_mp3") && <a className="btn-ghost" href={`/api/media/${A("narration_mp3")}?download=1`}>Narração MP3</a>}{A("narration_wav") && <a className="btn-ghost" href={`/api/media/${A("narration_wav")}?download=1`}>Narração WAV</a>}{A("subtitles_srt") && <a className="btn-ghost" href={`/api/media/${A("subtitles_srt")}?download=1`}>Legendas SRT</a>}</div>
        {gv && <p className="text-xs text-muted">{gv.width}×{gv.height} · {gv.fps} fps · {gv.duration?.toFixed(1)}s · {(gv.bytes / 1e6).toFixed(1)} MB · H.264 + AAC</p>}
        {localImgs && <p className="rounded bg-warn/10 p-2 text-xs text-warn">Visuais: fundos procedurais locais (FFmpeg) com movimento de câmera e motion graphics. Não são imagens nem vídeo gerados por IA.</p>}
        {val && <details className="text-sm"><summary className="cursor-pointer text-accent2">Validação do MP4 ({val.ok ? "aprovado" : "reprovado"})</summary><ul className="mt-2 space-y-1">{val.checks.map((c) => <li key={c.name}>{c.ok ? "✅" : "❌"} {c.name} — <span className="text-muted">{c.detail}</span></li>)}{val.warnings.map((w) => <li key={w} className="text-warn">⚠️ {w}</li>)}</ul></details>}</section>
      <section className="card space-y-3"><h2 className="font-medium">Miniaturas (1280×720)</h2>
        <div className="grid gap-3 md:grid-cols-3">{thumbs.map((t) => <div key={t.id} className={`rounded-lg border p-2 ${t.selected ? "border-accent" : "border-line"}`}>{/* eslint-disable-next-line @next/next/no-img-element */}<img src={`/api/media/${t.asset_id}`} alt={`Variação ${t.variant}`} className="w-full rounded" />
          <form action={selectThumbnail.bind(null, vid, t.id)} className="mt-2"><button className="btn-ghost" disabled={!!t.selected}>{t.selected ? "Selecionada" : "Usar esta"}</button></form></div>)}</div>
        <form action={regenerateThumbs} className="flex gap-2"><input type="hidden" name="videoId" value={vid} /><input name="text" className="input" defaultValue={md?.thumbnailText} placeholder="Texto da miniatura (2–5 palavras)" /><button className="btn-ghost shrink-0">Regenerar</button></form></section>
      {md && <section className="card"><h2 className="mb-3 font-medium">Metadados (edite antes de publicar)</h2>
        <form action={updateMetadata} className="space-y-3"><input type="hidden" name="videoId" value={vid} />
          <div><label className="label">Título ({md.title.length}/100)</label><input name="title" className="input" defaultValue={md.title} maxLength={100} /></div>
          <div><label className="label">Descrição</label><textarea name="description" rows={7} className="input" defaultValue={md.description} /></div>
          <div className="grid gap-3 md:grid-cols-2"><div><label className="label">Tags (vírgula)</label><textarea name="tags" rows={2} className="input" defaultValue={md.tags.join(", ")} /></div>
            <div><label className="label">Hashtags</label><textarea name="hashtags" rows={2} className="input" defaultValue={md.hashtags.join(" ")} /></div></div>
          <div><label className="label">Capítulos (um por linha: 0:00 Título)</label><textarea name="chapters" rows={3} className="input" defaultValue={md.chapters.map((c) => `${c.t} ${c.title}`).join("\n")} /></div>
          <div className="grid gap-3 md:grid-cols-3"><div><label className="label">ID da categoria</label><input name="category" className="input" defaultValue={md.category} /></div>
            <div><label className="label">Texto da miniatura</label><input name="thumbnailText" className="input" defaultValue={md.thumbnailText} /></div>
            <label className="flex items-center gap-2 pt-6 text-sm"><input type="checkbox" name="madeForKids" defaultChecked={md.madeForKids} />Feito para crianças</label></div>
          <p className="text-xs text-muted">Títulos alternativos: {md.altTitles.join(" | ") || "—"} · Playlist sugerida: {md.playlist || "—"} · Divulgação de IA: {md.aiDisclosure}</p>
          <button className="btn">Salvar metadados</button></form></section>}
      {rep && <section className="card"><h2 className="mb-2 font-medium">Relatório de conformidade {rep.aiAnalysis ? "(local + IA)" : "(somente verificações locais)"}</h2><ul className="space-y-1 text-sm">{rep.findings.map((f, i) => <li key={i}>{f.level === "block" ? "⛔" : f.level === "review" ? "⚠️" : "ℹ️"} {f.area && <b>{f.area}: </b>}{f.text} <span className="text-xs text-muted">[{f.by}]</span></li>)}</ul><p className="mt-3 text-xs text-muted">{rep.disclaimer}</p></section>}
      <section className="card space-y-3"><h2 className="font-medium">Publicação no YouTube</h2>
        {!acc ? <p className="text-sm text-warn">Conecte o canal do YouTube na <Link className="underline" href={`/channels/${id}`}>página do projeto</Link> para publicar.</p> :
          <form action={publishVideo} className="space-y-3"><input type="hidden" name="videoId" value={vid} />
            <p className="text-sm text-muted">Canal: <b>{acc.channel_title}</b> ({acc.channel_id}). {acc.public_publish === "restricted" ? <span className="text-warn">Atenção: este projeto de API só consegue publicar como privado até passar pela auditoria do YouTube.</span> : "Se a API do seu projeto não for verificada, o YouTube força vídeos como privados; isso será detectado e informado."}</p>
            <div className="grid gap-3 md:grid-cols-2"><div><label className="label">Modo</label><select name="mode" className="input"><option value="private">Enviar como privado</option><option value="unlisted">Enviar como não listado</option><option value="now">Publicar agora (público)</option><option value="schedule">Agendar publicação</option></select></div>
              <div><label className="label">Data/hora (só para agendar; futura ≥ 5 min)</label><input type="datetime-local" name="publishAt" className="input" /></div></div>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="synthetic" defaultChecked />Declarar conteúdo alterado/sintético (narração e/ou imagens geradas por IA)</label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="confirm" />Autorizo explicitamente o envio deste vídeo ao meu canal</label>
            <button className="btn">Enviar ao YouTube</button></form>}
        {pub && <JobProgress id={vid} kind="publish" label="Upload / processamento" />}
        {pub?.status === "failed" && <form action={retryPublishAction}><input type="hidden" name="videoId" value={vid} /><input type="hidden" name="jobId" value={pub.id} /><button className="btn">Retomar upload</button></form>}
        {post?.yt_video_id && <p className="text-sm">ID no YouTube: <b>{post.yt_video_id}</b> · estado confirmado pela API: <b>{post.privacy_actual ?? "—"}</b>{post.publish_at ? ` · agendado para ${new Date(post.publish_at).toLocaleString("pt-BR")}` : ""}</p>}
        {post?.last_error && <p className="rounded bg-warn/10 p-2 text-sm text-warn">{post.last_error}</p>}</section></>}
    {research && <section className="card"><h2 className="mb-2 font-medium">Pesquisa</h2><p className="mb-1 text-xs text-muted">{research.unverifiedNote}</p>
      <ul className="ml-4 list-disc text-sm">{research.facts.map((f, i) => <li key={i}>{f.claim} <span className="text-muted">[{f.source}]</span></li>)}</ul>
      {!!research.hypotheses.length && <><h3 className="mt-3 text-sm font-medium">Hipóteses / especulação</h3><ul className="ml-4 list-disc text-sm text-muted">{research.hypotheses.map((h, i) => <li key={i}>{h}</li>)}</ul></>}</section>}
    {v.script && <section className="card"><h2 className="mb-2 font-medium">Roteiro</h2><p className="whitespace-pre-line text-sm">{v.script}</p></section>}
    {!!scenes.length && <section className="card"><h2 className="mb-2 font-medium">Cenas ({scenes.length})</h2><div className="space-y-2">{scenes.map((s) => (
      <details key={String(s.n)} className="rounded-lg border border-line p-3 text-sm"><summary className="cursor-pointer">Cena {s.n}{s.duration_sec ? ` · ${(s.duration_sec as number).toFixed(1)}s` : ""} — {String(s.narration).slice(0, 80)}…</summary>
        <dl className="mt-2 space-y-1 text-muted"><div><b>Narração:</b> {s.narration}</div><div><b>Prompt de imagem:</b> {s.image_prompt}</div><div><b>Prompt de vídeo:</b> {s.video_prompt || "—"}</div><div><b>Câmera:</b> {s.camera}</div><div><b>Animação:</b> {s.animation || "—"}</div><div><b>Título na tela:</b> {s.overlays || "—"}</div><div><b>SFX:</b> {s.sfx || "—"}</div><div><b>Transição:</b> {s.transition || "automática"}</div><div><b>Origem da imagem:</b> {s.img_src ?? "—"}</div></dl></details>))}</div></section>}
  </div>);
}
