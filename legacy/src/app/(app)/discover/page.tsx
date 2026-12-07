import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getDiscovery, listDiscoveries } from "@/lib/discovery";
import { listRemodels } from "@/lib/remodel";
import ActionForm from "@/components/AuthForm";
import { searchAction, remodelAction } from "./actions";
import type { Candidate } from "@/lib/discovery";
import { LEVEL_LABEL } from "@/lib/eligibility";

const n = (v: number | null) => v == null ? "oculto" : v.toLocaleString("pt-BR");
export default async function Discover({ searchParams }: { searchParams: Promise<{ d?: string }> }) {
  const { d } = await searchParams; const u = await requireUser(); const disc = d ? getDiscovery(u.id, d) : undefined; const past = listDiscoveries(u.id); const rems = listRemodels(u.id);
  return (<div className="max-w-5xl space-y-6"><h1 className="text-2xl font-semibold">Descobrir e remodelar canais</h1>
    <div className="card space-y-2 text-sm text-muted"><p>Busca canais pela <b>API oficial do YouTube</b> (usa a sua conta conectada e a sua cota: cada busca custa ~100 unidades de 10.000/dia). A IA analisa <b>por que o canal funciona</b> e propõe uma <b>ideia nova e original</b> — outro nome, outra identidade, outro ângulo e roteiros próprios. Nada é copiado.</p>
      <p className="text-warn"><b>Importante:</b> o YouTube <b>não informa</b> se um canal de terceiros é monetizado (dado privado do dono). O sistema mostra só sinais públicos (ex.: ≥ 1.000 inscritos) — trate como hipótese, nunca como prova.</p></div>
    <div className="card"><ActionForm action={searchAction} submit="Buscar canais">
      <div className="grid gap-3 md:grid-cols-4"><div className="md:col-span-2"><label className="label">Tema / nicho</label><input name="query" required className="input" placeholder="Ex.: curiosidades de espaço" /></div>
        <div><label className="label">Idade máxima do canal</label><select name="maxAge" defaultValue="30" className="input"><option value="30">até 30 dias</option><option value="60">até 60 dias</option><option value="90">até 90 dias</option><option value="365">até 1 ano</option><option value="any">qualquer</option></select></div>
        <div><label className="label">Mín. de inscritos</label><input name="minSubs" type="number" min="0" defaultValue="0" className="input" /></div>
        <div><label className="label">País (ex.: BR)</label><input name="region" maxLength={2} className="input" /></div><div><label className="label">Idioma (ex.: pt)</label><input name="language" maxLength={5} className="input" /></div>
        <div><label className="label">Prob. de ter atingido o YPP</label><select name="minLevel" defaultValue="" className="input"><option value="">Qualquer</option><option value="possivel">Possível ou mais</option><option value="provavel">Provável ou mais</option><option value="alta">Só alta</option></select></div>
        <div><label className="label">Máx. de canais</label><input name="limit" type="number" min="5" max="25" defaultValue="15" className="input" /></div></div>
    </ActionForm></div>
    {disc && (<section className="space-y-3"><h2 className="font-medium">Resultados para “{disc.query}” <span className="text-xs text-muted">· {disc.candidates.length} canais · {disc.quota_units} unidades de cota</span></h2>
      {!disc.candidates.length && <div className="card text-sm text-muted">Nenhum canal atendeu aos filtros. Amplie a idade máxima ou reduza o mínimo de inscritos.</div>}
      {disc.candidates.map((c: Candidate) => (<div key={c.id} className="card space-y-2"><div className="flex flex-wrap items-start justify-between gap-2"><div><a className="font-medium text-accent2" href={c.url} target="_blank" rel="noreferrer">{c.title}</a><div className="text-xs text-muted">criado há {c.ageDays} dia(s) · {n(c.subs)} inscritos · {c.views.toLocaleString("pt-BR")} views · {c.videos} vídeos · {c.viewsPerDay.toLocaleString("pt-BR")} views/dia{c.shortsShare != null ? ` · ${Math.round(c.shortsShare * 100)}% Shorts` : ""}</div></div></div>
        <details className="rounded-lg border border-line p-2 text-xs"><summary className="cursor-pointer"><span className={`badge ${{ alta: "bg-ok/20 text-ok", provavel: "bg-ok/10 text-ok", possivel: "bg-warn/20 text-warn", baixa: "bg-white/10 text-muted", sem_dado: "bg-white/10 text-muted" }[c.eligibility.level]}`}>{LEVEL_LABEL[c.eligibility.level]} de já ter atingido os requisitos do YPP</span> <span className="text-muted">(dedução, não confirma monetização — ver cálculo)</span></summary>
          <ul className="mt-2 ml-4 list-disc space-y-0.5 text-muted">{c.eligibility.basis.map((b, i) => <li key={i}>{b}</li>)}</ul></details>
        {c.signals.length > 0 && <div className="flex flex-wrap gap-1">{c.signals.map((s) => <span key={s} className="badge bg-warn/15 text-warn">{s}</span>)}</div>}
        {c.topVideos.length > 0 && <ul className="text-xs text-muted">{c.topVideos.slice(0, 3).map((v) => <li key={v.id}>▸ {v.title} — {v.views.toLocaleString("pt-BR")} views</li>)}</ul>}
        <ActionForm action={remodelAction} submit="Analisar e remodelar (cria só um rascunho)"><input type="hidden" name="discoveryId" value={disc.id} /><input type="hidden" name="channelId" value={c.id} />
          <label className="flex items-center gap-2 text-xs"><input type="checkbox" name="similar" />Buscar também canais com ideia parecida para me diferenciar (+100 de cota)</label></ActionForm></div>))}</section>)}
    {rems.length > 0 && <section><h2 className="mb-2 font-medium">Remodelagens</h2><div className="card space-y-1 text-sm">{rems.map((r) => <div key={r.id}><Link className="text-accent2" href={`/discover/${r.id}`}>{(JSON.parse(r.source_json) as Candidate).title}</Link> <span className="text-muted">· {r.status === "confirmed" ? "canal criado" : "rascunho"} · {new Date(r.created_at).toLocaleDateString("pt-BR")}</span></div>)}</div></section>}
    {past.length > 0 && <section><h2 className="mb-2 font-medium">Buscas anteriores</h2><div className="card space-y-1 text-sm">{past.map((p) => <div key={p.id}><Link className="text-accent2" href={`/discover?d=${p.id}`}>{p.query}</Link> <span className="text-muted">· {new Date(p.created_at).toLocaleString("pt-BR")}</span></div>)}</div></section>}
  </div>);
}
