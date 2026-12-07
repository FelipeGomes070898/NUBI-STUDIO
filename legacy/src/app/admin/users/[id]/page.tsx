import Link from "next/link";
import { notFound } from "next/navigation";
import { requireOwner } from "@/lib/auth";
import { userDetail, listPlans } from "@/lib/admin";
import { setStatusAction, setPlanAction, creditsAction } from "../../actions";
import { Flash } from "@/components/ErrorBox";
import { parseErr } from "@/lib/flash";
import crypto from "node:crypto";

export default async function UserPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ e?: string; ok?: string }> }) {
  const { id } = await params; const sp = await searchParams; const me = await requireOwner();
  const d = userDetail(me.id, id); if (!d) notFound(); const plans = listPlans(me.id); const isOwner = d.user.role === "owner";
  const idem = crypto.randomUUID(); // chave de idempotência por renderização do formulário: reenvio/duplo clique não lança duas vezes
  return (<div className="max-w-4xl space-y-6"><Link href="/admin/users" className="text-sm text-muted">← Usuários</Link>
    <h1 className="text-2xl font-semibold">{d.user.email}</h1><Flash e={parseErr(sp.e)} ok={sp.ok} />
    <div className="card flex flex-wrap items-center gap-4 text-sm"><span>Papel: <b>{isOwner ? "proprietário" : "cliente"}</b></span><span>Status: <b>{d.user.status === "active" ? "ativo" : "suspenso"}</b></span><span>Créditos: <b>{d.credits.toLocaleString("pt-BR")}</b></span><span className="text-muted">Desde {new Date(d.user.created_at).toLocaleDateString("pt-BR")}</span>
      {!isOwner && <form action={setStatusAction} className="ml-auto"><input type="hidden" name="userId" value={id} /><input type="hidden" name="status" value={d.user.status === "active" ? "suspended" : "active"} /><button className={d.user.status === "active" ? "btn-ghost text-bad" : "btn"}>{d.user.status === "active" ? "Suspender conta" : "Reativar conta"}</button></form>}</div>
    <div className="grid gap-4 md:grid-cols-2">
      <form action={setPlanAction} className="card space-y-2"><h2 className="font-medium">Plano</h2><input type="hidden" name="userId" value={id} />
        <select name="planId" defaultValue={d.user.plan_id ?? ""} className="input"><option value="">Sem plano</option>{plans.filter((p) => p.active || p.id === d.user.plan_id).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select><button className="btn">Salvar plano</button></form>
      <form action={creditsAction} className="card space-y-2"><h2 className="font-medium">Ajustar créditos (auditável)</h2><input type="hidden" name="userId" value={id} /><input type="hidden" name="idem" value={idem} />
        <div className="grid grid-cols-2 gap-2"><select name="op" className="input"><option value="add">Adicionar</option><option value="remove">Retirar</option></select><input name="delta" type="number" min="1" required className="input" placeholder="Quantidade" /></div>
        <input name="reason" required minLength={3} className="input" placeholder="Motivo (obrigatório)" /><button className="btn">Registrar ajuste</button></form></div>
    <section><h2 className="mb-2 font-medium">Consumo de APIs</h2>{d.usage.length ? <div className="card overflow-x-auto"><table className="w-full text-sm"><tbody>{d.usage.map((r) => <tr key={r.kind + r.provider} className="border-b border-line/50 last:border-0"><td className="py-1.5">{r.kind} · {r.provider}</td><td className="text-right">{r.n} chamadas{r.failed ? ` (${r.failed} falhas)` : ""}</td></tr>)}</tbody></table></div> : <div className="card text-sm text-muted">Sem consumo registrado.</div>}</section>
    <section><h2 className="mb-2 font-medium">Projetos</h2>{d.projects.length ? <div className="card text-sm">{d.projects.map((p) => <div key={p.id} className="border-b border-line/50 py-1.5 last:border-0">{p.name ?? p.niche} <span className="text-muted">· {p.videos} vídeos</span></div>)}</div> : <div className="card text-sm text-muted">Sem projetos.</div>}</section>
    <section><h2 className="mb-2 font-medium">Histórico de créditos</h2>{d.ledger.length ? <div className="card space-y-1 text-xs">{d.ledger.map((l, i) => <div key={i}>{new Date(l.at).toLocaleString("pt-BR")} · <b className={l.delta > 0 ? "text-ok" : "text-bad"}>{l.delta > 0 ? "+" : ""}{l.delta}</b> · {l.reason} <span className="text-muted">({l.actor ?? "sistema"})</span></div>)}</div> : <div className="card text-sm text-muted">Sem lançamentos.</div>}</section></div>);
}
