import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser, ownedChannel } from "@/lib/auth";
import { db } from "@/lib/db";
import { connectYouTube, deleteChannel, regenerateIdentity, toggleChecklist } from "@/app/actions";
import type { Identity, Strategy } from "@/lib/ai-tasks";
import { llmConfigured } from "@/lib/providers/llm";

const CHECK: [string, string, string][] = [
  ["google", "Criar/ter uma conta Google", "manual"],
  ["ytchannel", "Criar o canal em youtube.com/create_channel (passo do próprio usuário)", "manual"],
  ["connect", "Autorizar este app via OAuth (botão abaixo)", "auto"],
  ["photo", "Enviar foto de perfil no YouTube Studio (sem API oficial)", "manual"],
  ["banner", "Enviar banner no YouTube Studio / API de banner", "manual"],
  ["desc", "Colar descrição e palavras-chave em Studio → Personalização", "manual"],
  ["twostep", "Ativar verificação em duas etapas", "manual"],
  ["advanced", "Ativar recursos avançados (verificação de telefone)", "manual"],
];
export default async function ChannelPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ err?: string }> }) {
  const { id } = await params; const { err } = await searchParams;
  const u = await requireUser(); const ch = ownedChannel(u.id, id); if (!ch) notFound();
  const idn: Identity | null = ch.identity_json ? JSON.parse(ch.identity_json) : null;
  const st: Strategy | null = ch.strategy_json ? JSON.parse(ch.strategy_json) : null;
  const ideas: { title: string; angle: string }[] = ch.ideas_json ? JSON.parse(ch.ideas_json) : [];
  const checks = JSON.parse(ch.checklist_json) as Record<string, boolean>;
  const vids = db().prepare("SELECT id,topic,status,compliance_json FROM videos WHERE channel_id=? ORDER BY created_at DESC").all(id) as { id: string; topic: string; status: string; compliance_json: string }[];
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h1 className="text-2xl font-semibold">{ch.name ?? "Identidade pendente"}</h1><p className="text-sm text-muted">{ch.niche}</p></div>
        <div className="flex gap-2"><Link className="btn" href={`/channels/${id}/videos/new`}>Gerar vídeo</Link><Link className="btn-ghost" href={`/channels/${id}/monetization`}>Monetização</Link></div>
      </div>
      {err && <p role="alert" className="rounded-lg bg-bad/10 p-3 text-sm text-bad">{err}</p>}
      <section className="card"><h2 className="mb-2 font-medium">Conexão YouTube</h2>
        {ch.yt_channel_id ? <p className="text-sm">🟢 Conectado: <b>{ch.yt_title}</b> <span className="text-muted">({ch.yt_channel_id})</span></p> :
          <p className="text-sm text-muted">Não conectado. Sem canal no YouTube? Crie em youtube.com/create_channel (passo manual obrigatório) e depois autorize.</p>}
        <form action={connectYouTube.bind(null, id)} className="mt-3"><button className="btn">{ch.yt_channel_id ? "Reconectar" : "Conectar com Google"}</button></form></section>
      {!idn ? <section className="card"><p className="mb-3 text-sm text-muted">Identidade/estratégia ainda não geradas{llmConfigured() ? "." : " (configure ANTHROPIC_API_KEY)."}</p>
        {llmConfigured() && <form action={regenerateIdentity.bind(null, id)}><button className="btn">Gerar identidade agora</button></form>}</section> : <>
      <section className="card space-y-3"><h2 className="font-medium">Identidade</h2>
        <p className="text-sm"><b>Público:</b> {idn.audience}</p><p className="text-sm whitespace-pre-line">{idn.description}</p>
        <div><div className="label">Sugestões de nome (disponibilidade NÃO verificada — confira no YouTube)</div><div className="flex flex-wrap gap-2">{idn.nameOptions.map((n) => <span key={n} className="badge bg-white/10">{n}</span>)}</div></div>
        <div><div className="label">Paleta / estilo</div><div className="flex items-center gap-2">{idn.visual.palette.map((c) => <span key={c} title={c} className="h-6 w-6 rounded border border-line" style={{ background: c }} />)}<span className="text-sm text-muted">{idn.visual.style}</span></div></div>
        <p className="text-xs text-muted">Briefs de logo/banner prontos; geração de imagem chega no Estágio 4 (provedor de imagem não configurado).</p>
        <details className="text-sm"><summary className="cursor-pointer text-accent2">Briefs, palavras-chave, oportunidades</summary>
          <p className="mt-2"><b>Logo:</b> {idn.visual.logoBrief}</p><p><b>Banner:</b> {idn.visual.bannerBrief}</p><p><b>Keywords:</b> {idn.keywords.join(", ")}</p>
          <p><b>Oportunidades (hipóteses):</b> {idn.opportunities.join("; ")}</p><p><b>Tipos de concorrentes (hipóteses, não pesquisados ao vivo):</b> {idn.competitors.join("; ")}</p></details></section>
      {st && <section className="card"><h2 className="mb-2 font-medium">Estratégia — 30 dias</h2><p className="mb-2 text-sm">{st.cadence}</p>
        <div className="grid gap-3 md:grid-cols-2">{st.days30.map((w) => <div key={w.week} className="rounded-lg border border-line p-3 text-sm"><b>Semana {w.week}</b> — {w.focus}<ul className="ml-4 mt-1 list-disc text-muted">{w.videos.map((v) => <li key={v}>{v}</li>)}</ul></div>)}</div></section>}
      <section className="card"><h2 className="mb-2 font-medium">20 ideias de vídeo</h2><ol className="ml-5 list-decimal space-y-1 text-sm">{ideas.map((i) => <li key={i.title}><b>{i.title}</b> <span className="text-muted">— {i.angle}</span> <Link className="text-accent2" href={`/channels/${id}/videos/new?topic=${encodeURIComponent(i.title)}`}>gerar</Link></li>)}</ol></section></>}
      <section className="card"><h2 className="mb-2 font-medium">Checklist de configuração</h2>
        <ul className="space-y-2 text-sm">{CHECK.map(([k, l, kind]) => { const done = k === "connect" ? !!ch.yt_channel_id : !!checks[k]; return (
          <li key={k} className="flex items-center gap-3">
            {kind === "auto" ? <span>{done ? "✅" : "⬜"}</span> : <form action={toggleChecklist.bind(null, id, k)}><button className="cursor-pointer">{done ? "✅" : "⬜"}</button></form>}
            <span className={done ? "text-muted line-through" : ""}>{l}</span>{kind === "manual" && <span className="badge bg-white/10 text-muted">confirmação manual</span>}</li>); })}</ul></section>
      <section className="card"><h2 className="mb-2 font-medium">Vídeos</h2>{vids.length ? <ul className="space-y-1 text-sm">{vids.map((v) => <li key={v.id}><Link className="text-accent2" href={`/channels/${id}/videos/${v.id}`}>{v.topic}</Link> <span className="badge bg-white/10">{v.status}</span> <span className="badge bg-white/10">{JSON.parse(v.compliance_json).status}</span></li>)}</ul> : <p className="text-sm text-muted">Nenhum vídeo.</p>}</section>
      <form action={deleteChannel.bind(null, id)}><button className="btn-ghost text-bad">Excluir canal e dados</button></form>
    </div>
  );
}
