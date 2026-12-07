import { notFound } from "next/navigation";
import { ownedChannel, requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { evaluate, progress, MANUAL_KEYS } from "@/lib/monetization";
import { refreshStats, setManualForm } from "@/app/actions";
import { Flash } from "@/components/ErrorBox";
import { parseErr } from "@/lib/flash";
import type { YtStats } from "@/lib/youtube";

export default async function Monetization({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ e?: string; ok?: string }> }) {
  const { id } = await params; const sp = await searchParams;
  const u = await requireUser(); const ch = ownedChannel(u.id, id); if (!ch) notFound();
  const stats: YtStats | null = ch.yt_stats_json ? JSON.parse(ch.yt_stats_json) : null;
  const rows = db().prepare("SELECT key,value FROM ypp_manual WHERE channel_id=?").all(id) as { key: string; value: number }[];
  const manual = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  const ms = evaluate(stats, manual);
  return (<div className="space-y-6">
    <h1 className="text-2xl font-semibold">Monitor de monetização — {ch.name ?? ch.niche.slice(0, 40)}</h1>
    <p className="rounded-lg bg-warn/10 p-3 text-sm text-warn">Atingir os números NÃO significa aprovação: o YouTube analisa o canal. Confirme os limiares atuais em support.google.com/youtube/answer/72851.</p>
    <Flash e={parseErr(sp.e)} ok={sp.ok} />
    <form action={refreshStats.bind(null, id)} className="flex items-center gap-3"><button className="btn" disabled={!ch.youtube_account_id}>Atualizar dados do YouTube</button>
      <span className="text-xs text-muted">{!ch.youtube_account_id ? "Conecte o canal primeiro." : stats ? `Última leitura: ${new Date(stats.fetchedAt).toLocaleString("pt-BR")}` : "Ainda sem leitura."}</span></form>
    {ms.map((m) => (<section key={m.id} className="card"><h2 className="mb-3 font-medium">{m.title}</h2><div className="space-y-3">{m.reqs.map((r) => { const p = progress(r); return (
      <div key={r.key}><div className="flex justify-between text-sm"><span>{r.label}</span><span className="text-muted">{r.current == null ? "sem dado" : r.current.toLocaleString("pt-BR")} / {r.target?.toLocaleString("pt-BR")}{r.unit}</span></div>
        <div className="mt-1 h-2 rounded bg-white/10"><div className={`h-2 rounded ${r.met ? "bg-ok" : "bg-accent"}`} style={{ width: `${p ?? 0}%` }} /></div>
        <div className="mt-0.5 text-xs text-muted">{r.source === "api" ? "fonte: API do YouTube" : "fonte: informado manualmente"}{r.current == null && " — dado indisponível, não estimado"}</div></div>); })}</div>
      <p className="mt-3 text-xs text-muted">{m.note}</p></section>))}
    <section className="card"><h2 className="mb-3 font-medium">Requisitos que a API não informa (confirmação manual)</h2>
      <div className="space-y-2 text-sm">{MANUAL_KEYS.map(([k, l]) => k === "shorts500" ? (
        <form key={k} action={setManualForm} className="flex flex-wrap items-center gap-2"><input type="hidden" name="channelId" value={id} /><input type="hidden" name="key" value={k} />
          <span>{l}</span><input className="input w-40" name="value" type="number" min={0} defaultValue={manual[k] ?? ""} /><button className="btn-ghost">Salvar</button></form>) : (
        <div key={k} className="flex items-center gap-3"><span>{manual[k] === 1 ? "✅" : manual[k] === 0 ? "❌" : "⬜"}</span><span>{l}</span>
          {[1, 0].map((v) => <form key={v} action={setManualForm}><input type="hidden" name="channelId" value={id} /><input type="hidden" name="key" value={k} /><input type="hidden" name="value" value={v} /><button className="btn-ghost">{v ? "Sim" : "Não"}</button></form>)}</div>))}</div></section>
  </div>);
}
