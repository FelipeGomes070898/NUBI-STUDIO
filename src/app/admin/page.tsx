import { requireOwner } from "@/lib/auth";
import { metrics } from "@/lib/admin";

const fmt = (n: number | null, suffix = "") => n == null ? "sem dado" : `${n.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}${suffix}`;
export default async function AdminHome() {
  const u = await requireOwner(); const m = metrics(u.id);
  const tiles: [string, string][] = [
    ["Usuários (ativos / suspensos)", `${m.users.active} / ${m.users.suspended}`], ["Vídeos gerados", fmt(m.production.videos)], ["Imagens", fmt(m.production.images)], ["Áudios (cenas)", fmt(m.production.audios)],
    ["Clipes de vídeo por IA", fmt(m.production.clips)], ["Em processamento / fila", `${m.production.running} / ${m.production.queued}`], ["Falhas de produção", fmt(m.production.failed)], ["Tempo médio de geração", m.production.avgSeconds == null ? "sem dado" : `${Math.round(m.production.avgSeconds)} s`],
    ["Créditos concedidos", fmt(m.credits.granted)], ["Créditos consumidos", fmt(m.credits.consumed)], ["Receita", "sem dado"], ["Custo de APIs (R$/US$)", "sem dado"],
  ];
  return (<div className="space-y-8"><h1 className="text-2xl font-semibold">SOCIAL MANAGER ADMIN</h1>
    <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">{tiles.map(([l, v]) => <div key={l} className="card border-warn/20"><div className="text-xs text-muted">{l}</div><div className="mt-1 text-2xl font-semibold">{v}</div></div>)}</div>
    <p className="text-xs text-muted">Todos os números vêm do banco. “Sem dado” = ainda não há fonte real: <b>receita</b> exige um gateway de pagamento integrado e <b>custo em dinheiro</b> exige tabela de preços por provedor (ainda não cadastrada). Nada é estimado.</p>
    <section><h2 className="mb-2 font-medium">Chamadas a provedores (por tipo · provedor){m.usageFailed ? ` — ${m.usageFailed} com falha` : ""}</h2>
      {m.usage.length ? <div className="card overflow-x-auto"><table className="w-full text-sm"><tbody>{m.usage.map((r) => <tr key={r.k} className="border-b border-line/50 last:border-0"><td className="py-1.5">{r.k}</td><td className="py-1.5 text-right">{r.n.toLocaleString("pt-BR")}</td></tr>)}</tbody></table></div> : <div className="card text-sm text-muted">Nenhuma chamada registrada ainda.</div>}</section>
    <section><h2 className="mb-2 font-medium">Erros e avisos recentes</h2>
      {m.recentErrors.length ? <div className="card space-y-2 text-xs">{m.recentErrors.map((e, i) => <div key={i}><span className={e.level === "error" ? "text-bad" : "text-warn"}>{e.level}</span> · {new Date(e.at).toLocaleString("pt-BR")} · {e.integration}/{e.operation} — {e.message}</div>)}</div> : <div className="card text-sm text-muted">Sem erros registrados.</div>}</section>
    <section><h2 className="mb-2 font-medium">Auditoria administrativa</h2>
      {m.recentAudit.length ? <div className="card space-y-1 text-xs">{m.recentAudit.map((a, i) => <div key={i}>{new Date(a.at).toLocaleString("pt-BR")} · {a.email ?? "?"} · <b>{a.action}</b> {a.detail}</div>)}</div> : <div className="card text-sm text-muted">Nenhuma ação administrativa ainda.</div>}</section>
  </div>);
}
