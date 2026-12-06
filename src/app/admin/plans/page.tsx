import { requireOwner } from "@/lib/auth";
import { listPlans } from "@/lib/admin";
import { savePlanAction } from "../actions";
import { Flash } from "@/components/ErrorBox";
import { parseErr } from "@/lib/flash";

type P = { id?: string; name?: string; monthly_credits?: number; max_duration_sec?: number; max_ai_clips?: number; max_resolution?: string; price_cents?: number | null; active?: number; max_videos_per_week?: number; is_default?: number };
function PlanForm({ p }: { p: P }) {
  return (<form action={savePlanAction} className="card grid gap-2 md:grid-cols-4">{p.id && <input type="hidden" name="id" value={p.id} />}
    <div className="md:col-span-2"><label className="label">Nome</label><input name="name" required defaultValue={p.name} className="input" /></div>
    <div><label className="label">Créditos / mês</label><input name="credits" type="number" min="0" defaultValue={p.monthly_credits ?? 0} className="input" /></div>
    <div><label className="label">Preço mensal (opcional)</label><input name="price" defaultValue={p.price_cents != null ? (p.price_cents / 100).toFixed(2) : ""} className="input" placeholder="ex.: 49,90" /></div>
    <div><label className="label">Duração máx. (s)</label><input name="maxDuration" type="number" min="0" defaultValue={p.max_duration_sec ?? 600} className="input" /></div>
    <div><label className="label">Clipes de IA máx.</label><input name="maxClips" type="number" min="0" defaultValue={p.max_ai_clips ?? 0} className="input" /></div>
    <div><label className="label">Resolução máx.</label><select name="maxRes" defaultValue={p.max_resolution ?? "720P"} className="input"><option>480P</option><option>720P</option><option>1080P</option></select></div>
    <div><label className="label">Vídeos / semana (0 = sem limite)</label><input name="perWeek" type="number" min="0" defaultValue={p.max_videos_per_week ?? 7} className="input" /></div>
    <label className="flex items-end gap-2 pb-2 text-sm"><input type="checkbox" name="active" defaultChecked={p.active !== 0} />Ativo</label>
    <label className="flex items-end gap-2 pb-2 text-sm"><input type="checkbox" name="isDefault" defaultChecked={p.is_default === 1} />Plano padrão (clientes sem plano)</label>
    <div className="md:col-span-4"><button className="btn">{p.id ? "Salvar alterações" : "Criar plano"}</button></div></form>);
}
export default async function Plans({ searchParams }: { searchParams: Promise<{ e?: string; ok?: string }> }) {
  const sp = await searchParams; const u = await requireOwner(); const plans = listPlans(u.id);
  return (<div className="max-w-4xl space-y-4"><h1 className="text-2xl font-semibold">Planos</h1><Flash e={parseErr(sp.e)} ok={sp.ok} />
    <p className="text-sm text-muted">Defina limites e créditos mensais. Os limites <b>valem na produção</b>: duração máxima, vídeos por semana (janela de 7 dias), clipes de IA, resolução e créditos (1 por minuto de vídeo, descontados ao criar o vídeo). Clientes sem plano usam o plano padrão; o proprietário não tem limites.</p>
    {plans.map((p) => <PlanForm key={p.id} p={p} />)}<h2 className="pt-2 font-medium">Novo plano</h2><PlanForm p={{}} /></div>);
}
