import { requireOwner } from "@/lib/auth";
import { listPlans } from "@/lib/admin";
import { savePlanAction, pricingAction, applyPricingAction, refreshRateAction } from "../actions";
import { getPricing, planEconomics, costPerCredit, fmtUSD, fmtBRL, brlPrice, PRICING_DEFAULTS, type PricingKey } from "@/lib/pricing";
import { Flash } from "@/components/ErrorBox";
import { parseErr } from "@/lib/flash";

type P = { id?: string; name?: string; monthly_credits?: number; max_duration_sec?: number; max_ai_clips?: number; max_resolution?: string; price_cents?: number | null; active?: number; max_videos_per_week?: number; is_default?: number };
const LABELS: Record<PricingKey, string> = { usd_brl: "Câmbio USD→BRL", margin_pct: "Seu lucro sobre o custo (%)", fee_pct: "Taxas de pagamento + impostos (%)", llm_per_min: "Texto/LLM por min de vídeo (US$)", image_per_scene: "Imagem por cena (US$)", tts_per_min: "Voz por min de vídeo (US$)", scene_sec: "Segundos por cena", server_monthly: "Servidor por mês (US$)", server_hours: "Horas de servidor por mês", render_x: "Segundos de CPU por segundo de vídeo", overhead: "Custo fixo por cliente/mês (US$)", utilization_pct: "Uso médio do crédito (%)" };
function PlanForm({ p }: { p: P }) {
  return (<form action={savePlanAction} className="card grid gap-2 md:grid-cols-4">{p.id && <input type="hidden" name="id" value={p.id} />}
    <div className="md:col-span-2"><label className="label">Nome</label><input name="name" required defaultValue={p.name} className="input" /></div>
    <div><label className="label">Créditos / mês</label><input name="credits" type="number" min="0" defaultValue={p.monthly_credits ?? 0} className="input" /></div>
    <div><label className="label">Preço mensal em USD (opcional)</label><input name="price" defaultValue={p.price_cents != null ? (p.price_cents / 100).toFixed(2) : ""} className="input" placeholder="ex.: 49.90" /></div>
    <div><label className="label">Duração máx. (s)</label><input name="maxDuration" type="number" min="0" defaultValue={p.max_duration_sec ?? 600} className="input" /></div>
    <div><label className="label">Clipes de IA máx.</label><input name="maxClips" type="number" min="0" defaultValue={p.max_ai_clips ?? 0} className="input" /></div>
    <div><label className="label">Resolução máx.</label><select name="maxRes" defaultValue={p.max_resolution ?? "720P"} className="input"><option>480P</option><option>720P</option><option>1080P</option></select></div>
    <div><label className="label">Vídeos / semana (0 = sem limite)</label><input name="perWeek" type="number" min="0" defaultValue={p.max_videos_per_week ?? 7} className="input" /></div>
    <label className="flex items-end gap-2 pb-2 text-sm"><input type="checkbox" name="active" defaultChecked={p.active !== 0} />Ativo</label>
    <label className="flex items-end gap-2 pb-2 text-sm"><input type="checkbox" name="isDefault" defaultChecked={p.is_default === 1} />Plano padrão (clientes sem plano)</label>
    <div className="md:col-span-4"><button className="btn">{p.id ? "Salvar alterações" : "Criar plano"}</button></div></form>);
}
export default async function Plans({ searchParams }: { searchParams: Promise<{ e?: string; ok?: string }> }) {
  const sp = await searchParams; const u = await requireOwner(); const plans = listPlans(u.id); const pr = getPricing(); const cpc = costPerCredit(pr);
  return (<div className="max-w-4xl space-y-4"><h1 className="text-2xl font-semibold">Planos</h1><Flash e={parseErr(sp.e)} ok={sp.ok} />
    <p className="text-sm text-muted">Defina limites e créditos mensais. Os limites <b>valem na produção</b>: duração máxima, vídeos por semana (janela de 7 dias), clipes de IA, resolução e créditos (1 por minuto de vídeo, descontados ao criar o vídeo). Clientes sem plano usam o plano padrão; o proprietário não tem limites.</p>
    <section className="card space-y-3"><h2 className="font-medium">Preços e lucro (você vê em dólar; o cliente vê em real)</h2>
      <p className="text-xs text-muted">Custo por crédito (1 min de vídeo): IA <b>{fmtUSD(cpc.ai)}</b> + servidor <b>{fmtUSD(cpc.host)}</b> = <b>{fmtUSD(cpc.total)}</b>. Os valores abaixo são <b>estimativas editáveis</b> — ajuste com as faturas reais dos provedores. Preço = custo × (1 + lucro) ÷ (1 − taxas), arredondado para x,90. Vale para quem usa as IAs da plataforma; hoje cada cliente ainda usa a própria chave.</p>
      <table className="w-full text-sm"><thead><tr className="text-left text-muted"><th>Plano</th><th>Créditos</th><th>Vídeos/sem.</th><th>Custo (US$)</th><th>Preço sugerido</th><th>Preço salvo</th><th>Lucro/mês</th><th>Cliente vê</th></tr></thead><tbody>
        {plans.filter((p) => p.active).map((p) => { const e = planEconomics(p.monthly_credits, pr); const saved = p.price_cents != null ? p.price_cents / 100 : null; return (<tr key={p.id} className="border-t border-white/10"><td>{p.name}</td><td>{p.monthly_credits}</td><td>{p.max_videos_per_week || "∞"}</td><td>{fmtUSD(e.costUsd)} <span className="text-xs text-muted">(IA {fmtUSD(e.aiUsd)})</span></td><td>{fmtUSD(e.priceUsd)}</td><td>{saved != null ? fmtUSD(saved) : "—"}</td><td>{saved != null ? fmtUSD(saved * (1 - pr.fee_pct / 100) - e.costUsd) : "—"}</td><td>{saved != null ? fmtBRL(brlPrice(saved, pr)) : "—"}</td></tr>); })}</tbody></table>
      <form action={applyPricingAction}><button className="btn">Aplicar preços sugeridos aos planos</button></form>
      <form action={pricingAction} className="grid gap-2 md:grid-cols-4">{(Object.keys(PRICING_DEFAULTS) as PricingKey[]).map((k) => <div key={k}><label className="label">{LABELS[k]}</label><input name={k} defaultValue={pr[k]} className="input" inputMode="decimal" /></div>)}<div className="md:col-span-4"><button className="btn">Salvar parâmetros</button></div></form>
      <form action={refreshRateAction}><button className="btn-ghost">Buscar câmbio atual (API pública)</button></form></section>
    {plans.map((p) => <PlanForm key={p.id} p={p} />)}<h2 className="pt-2 font-medium">Novo plano</h2><PlanForm p={{}} /></div>);
}
