import { requireOwner } from "@/lib/auth";
import { db } from "@/lib/db";
import { assertOwner, metrics } from "@/lib/admin";

export default async function Finance() {
  const u = await requireOwner(); assertOwner(u.id); const m = metrics(u.id);
  const ledger = db().prepare("SELECT l.delta,l.reason,l.at,(SELECT email FROM users x WHERE x.id=l.user_id) email,(SELECT email FROM users x WHERE x.id=l.actor_id) actor FROM credit_ledger l ORDER BY l.id DESC LIMIT 100").all() as { delta: number; reason: string; at: string; email: string; actor: string | null }[];
  return (<div className="space-y-5"><h1 className="text-2xl font-semibold">Financeiro e créditos</h1>
    <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">{[["Créditos concedidos", m.credits.granted], ["Créditos consumidos/retirados", m.credits.consumed]].map(([l, v]) => <div key={String(l)} className="card border-warn/20"><div className="text-xs text-muted">{l}</div><div className="mt-1 text-2xl font-semibold">{Number(v).toLocaleString("pt-BR")}</div></div>)}
      {["Receita total", "MRR", "Margem bruta", "Custo de APIs"].map((l) => <div key={l} className="card border-warn/20"><div className="text-xs text-muted">{l}</div><div className="mt-1 text-2xl font-semibold text-muted">sem dado</div></div>)}</div>
    <p className="text-xs text-muted">Receita, MRR, assinaturas e margem dependem de um gateway de pagamento ainda não integrado; custo de APIs em dinheiro depende de preços por provedor. Hoje o sistema só tem dados reais de <b>créditos</b> (livro-razão abaixo) e de <b>consumo por chamada</b>.</p>
    <section><h2 className="mb-2 font-medium">Livro-razão (últimos 100 lançamentos)</h2>
      {ledger.length ? <div className="card space-y-1 text-xs">{ledger.map((l, i) => <div key={i}>{new Date(l.at).toLocaleString("pt-BR")} · {l.email} · <b className={l.delta > 0 ? "text-ok" : "text-bad"}>{l.delta > 0 ? "+" : ""}{l.delta}</b> · {l.reason} <span className="text-muted">({l.actor ?? "sistema"})</span></div>)}</div> : <div className="card text-sm text-muted">Sem lançamentos.</div>}</section></div>);
}
