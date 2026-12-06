import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser, ownedChannel } from "@/lib/auth";
import { db } from "@/lib/db";
import { applySettingsAction, connectYouTube, deleteChannel, disconnectYouTube, generateBrandAsset, regenerateIdentity, toggleChecklist, verifyYouTube } from "@/app/actions";
import type { Identity, Strategy } from "@/lib/ai-tasks";
import { llmConfigured } from "@/lib/providers/llm";
import { resolve } from "@/lib/providers/registry";
import { getAccount, getCreds } from "@/lib/youtube";
import { Flash } from "@/components/ErrorBox";
import { parseErr } from "@/lib/flash";
import PlanPanel from "@/components/PlanPanel";

const CHECK: [string, string][] = [
  ["google", "Ter uma conta Google"], ["ytchannel", "Criar o canal em youtube.com/create_channel (passo seu: a API não cria canais)"],
  ["photo", "Enviar foto de perfil (logo) no YouTube Studio → Personalização (sem API oficial)"],
  ["twostep", "Ativar verificação em duas etapas na conta Google"], ["advanced", "Ativar recursos avançados (verificação por telefone) — necessário p/ miniaturas personalizadas"],
  ["handle", "Definir o @handle e a URL do canal no YouTube Studio"], ["links", "Adicionar links/e-mail de contato no Studio (opcional)"],
];
export default async function ChannelPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ e?: string; ok?: string }> }) {
  const { id } = await params; const sp = await searchParams;
  const u = await requireUser(); const ch = ownedChannel(u.id, id); if (!ch) notFound();
  const idn: Identity | null = ch.identity_json ? JSON.parse(ch.identity_json) : null;
  const st: Strategy | null = ch.strategy_json ? JSON.parse(ch.strategy_json) : null;
  const ideas: { title: string; angle: string }[] = ch.ideas_json ? JSON.parse(ch.ideas_json) : [];
  const checks = JSON.parse(ch.checklist_json) as Record<string, boolean>;
  const acc = getAccount(ch.youtube_account_id, u.id);
  const logo = db().prepare("SELECT id FROM media_assets WHERE channel_id=? AND kind='logo' ORDER BY created_at DESC LIMIT 1").get(id) as { id: string } | undefined;
  const banner = db().prepare("SELECT id FROM media_assets WHERE channel_id=? AND kind='banner' ORDER BY created_at DESC LIMIT 1").get(id) as { id: string } | undefined;
  const vids = db().prepare("SELECT v.id,v.topic,v.status,(SELECT status FROM compliance_reports r WHERE r.video_id=v.id ORDER BY created_at DESC LIMIT 1) AS cs FROM videos v WHERE channel_id=? ORDER BY created_at DESC").all(id) as { id: string; topic: string; status: string; cs: string | null }[];
  const hasImg = !!resolve("image", u.id, null, true);
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h1 className="text-2xl font-semibold">{ch.name ?? "Identidade pendente"}</h1><p className="text-sm text-muted">{ch.niche}</p></div>
        <div className="flex gap-2"><Link className="btn" href={`/channels/${id}/videos/new`}>Gerar vídeo</Link><Link className="btn-ghost" href={`/channels/${id}/monetization`}>Monetização</Link></div>
      </div>
      <Flash e={parseErr(sp.e)} ok={sp.ok} />
      <PlanPanel userId={u.id} channelId={id} />
      <section className="card space-y-3"><h2 className="font-medium">Conexão com o YouTube</h2>
        <ol className="ml-5 list-decimal space-y-1 text-sm text-muted">
          <li>Gere a identidade (nome, descrição, palavras-chave, logo, banner) abaixo.</li>
          <li>Crie o canal pelo fluxo oficial do Google: <a className="text-accent2 underline" href="https://www.youtube.com/create_channel" target="_blank" rel="noreferrer">youtube.com/create_channel</a>. <b>A API do YouTube não cria canais</b>; este app não finge fazer isso.</li>
          <li>Volte e conecte via OAuth. O app valida o canal com uma chamada real e aplica o que a API permite.</li></ol>
        {acc ? <div className="flex flex-wrap items-center gap-4 rounded-lg border border-line p-3">
          {acc.thumbnail_url && /* eslint-disable-next-line @next/next/no-img-element */ <img src={acc.thumbnail_url} alt="" className="h-14 w-14 rounded-full" />}
          <div className="text-sm"><div><b>{acc.channel_title}</b> <span className={`badge ${acc.status === "connected" ? "bg-ok/20 text-ok" : "bg-bad/20 text-bad"}`}>{acc.status === "connected" ? "Conectado" : acc.status === "revoked" ? "Acesso revogado/expirado" : "Erro"}</span></div>
            <div className="text-muted">ID: {acc.channel_id} · Inscritos: {acc.hidden_subs ? "ocultos" : acc.subscribers?.toLocaleString("pt-BR") ?? "—"} · Verificado: {acc.last_verified_at ? new Date(acc.last_verified_at).toLocaleString("pt-BR") : "nunca"}</div>
            {acc.last_error && <div className="text-bad">{acc.last_error}</div>}
            <div className="text-muted">Publicação pública: {acc.public_publish === "allowed" ? "permitida" : acc.public_publish === "restricted" ? "restrita a privado (API não verificada)" : "ainda não testada"}</div></div></div>
          : !getCreds(u.id) && <p className="rounded-lg bg-warn/10 p-3 text-sm text-warn">Credenciais Google OAuth não configuradas. <Link className="underline" href="/settings/google">Configurar</Link> (guia em docs/GOOGLE_SETUP.md).</p>}
        <div className="flex flex-wrap gap-2">
          <form action={connectYouTube.bind(null, id)}><button className="btn">{acc ? "Reconectar" : "Conectar conta Google"}</button></form>
          {acc && <><form action={verifyYouTube.bind(null, id)}><button className="btn-ghost">Testar conexão (channels.list)</button></form>
            <form action={applySettingsAction.bind(null, id)}><button className="btn-ghost">Aplicar descrição, palavras-chave{banner ? " e banner" : ""}</button></form>
            <form action={disconnectYouTube.bind(null, id)}><button className="btn-ghost text-bad">Desconectar</button></form></>}</div></section>
      {!idn ? <section className="card"><p className="mb-3 text-sm text-muted">Identidade/estratégia ainda não geradas.{llmConfigured(u.id) ? "" : " Nenhum provedor de IA configurado."}</p>
        {llmConfigured(u.id) ? <form action={regenerateIdentity.bind(null, id)}><button className="btn">Gerar identidade agora</button></form> : <Link className="btn" href="/settings/providers">Configurar provedor de IA</Link>}</section> : <>
      <section className="card space-y-3"><h2 className="font-medium">Identidade</h2>
        <p className="text-sm"><b>Público:</b> {idn.audience}</p><p className="whitespace-pre-line text-sm">{idn.description}</p>
        <div><div className="label">Sugestões de nome (disponibilidade NÃO verificada — confira no YouTube)</div><div className="flex flex-wrap gap-2">{idn.nameOptions.map((n) => <span key={n} className="badge bg-white/10">{n}</span>)}</div></div>
        <div className="flex items-center gap-2">{idn.visual.palette.map((c) => <span key={c} title={c} className="h-6 w-6 rounded border border-line" style={{ background: c }} />)}<span className="text-sm text-muted">{idn.visual.style}</span></div>
        <div className="grid gap-4 md:grid-cols-[200px_1fr]">
          <div>{logo ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={`/api/media/${logo.id}`} alt="Logo" className="h-48 w-48 rounded-xl border border-line object-cover" /> : <div className="flex h-48 w-48 items-center justify-center rounded-xl border border-dashed border-line text-xs text-muted">sem logo</div>}
            <form action={generateBrandAsset.bind(null, id, "logo")} className="mt-2"><button className="btn-ghost" disabled={!hasImg}>Gerar logo</button></form></div>
          <div>{banner ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={`/api/media/${banner.id}`} alt="Banner" className="w-full rounded-xl border border-line" /> : <div className="flex h-32 items-center justify-center rounded-xl border border-dashed border-line text-xs text-muted">sem banner</div>}
            <form action={generateBrandAsset.bind(null, id, "banner")} className="mt-2"><button className="btn-ghost" disabled={!hasImg}>Gerar banner</button></form></div></div>
        {!hasImg && <p className="text-xs text-warn">Logo/banner exigem um provedor de imagem real (OpenAI). Não há fallback: nada é fingido. <Link className="underline" href="/settings/providers">Configurar</Link></p>}
        <details className="text-sm"><summary className="cursor-pointer text-accent2">Briefs, palavras-chave, oportunidades</summary>
          <p className="mt-2"><b>Logo:</b> {idn.visual.logoBrief}</p><p><b>Banner:</b> {idn.visual.bannerBrief}</p><p><b>Keywords:</b> {idn.keywords.join(", ")}</p>
          <p><b>Oportunidades (hipóteses):</b> {idn.opportunities.join("; ")}</p><p><b>Tipos de concorrentes (hipóteses):</b> {idn.competitors.join("; ")}</p></details></section>
      {st && <section className="card"><h2 className="mb-2 font-medium">Estratégia — 30 dias</h2><p className="mb-2 text-sm">{st.cadence}</p>
        <div className="grid gap-3 md:grid-cols-2">{st.days30.map((w) => <div key={w.week} className="rounded-lg border border-line p-3 text-sm"><b>Semana {w.week}</b> — {w.focus}<ul className="ml-4 mt-1 list-disc text-muted">{w.videos.map((v) => <li key={v}>{v}</li>)}</ul></div>)}</div></section>}
      <section className="card"><h2 className="mb-2 font-medium">20 ideias de vídeo</h2><ol className="ml-5 list-decimal space-y-1 text-sm">{ideas.map((i) => <li key={i.title}><b>{i.title}</b> <span className="text-muted">— {i.angle}</span> <Link className="text-accent2" href={`/channels/${id}/videos/new?topic=${encodeURIComponent(i.title)}`}>gerar</Link></li>)}</ol></section></>}
      <section className="card"><h2 className="mb-2 font-medium">Checklist (itens que dependem do YouTube Studio)</h2>
        <ul className="space-y-2 text-sm">
          <li className="flex items-center gap-3"><span>{acc ? "✅" : "⬜"}</span><span>Conectar via OAuth e validar o canal (automático)</span></li>
          {CHECK.map(([k, l]) => <li key={k} className="flex items-center gap-3"><form action={toggleChecklist.bind(null, id, k)}><button className="cursor-pointer">{checks[k] ? "✅" : "⬜"}</button></form><span className={checks[k] ? "text-muted line-through" : ""}>{l}</span><span className="badge bg-white/10 text-muted">manual</span></li>)}</ul></section>
      <section className="card"><h2 className="mb-2 font-medium">Vídeos</h2>{vids.length ? <ul className="space-y-1 text-sm">{vids.map((v) => <li key={v.id}><Link className="text-accent2" href={`/channels/${id}/videos/${v.id}`}>{v.topic}</Link> <span className="badge bg-white/10">{v.status}</span> {v.cs && <span className="badge bg-white/10">{v.cs}</span>}</li>)}</ul> : <p className="text-sm text-muted">Nenhum vídeo.</p>}</section>
      <form action={deleteChannel.bind(null, id)}><button className="btn-ghost text-bad">Excluir projeto e dados</button></form>
    </div>
  );
}
