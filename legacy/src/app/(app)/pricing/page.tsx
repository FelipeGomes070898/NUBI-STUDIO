import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { getPricing, brlPrice, fmtBRL } from "@/lib/pricing";
import { effectivePlan, balanceOf } from "@/lib/plans";

export default async function Pricing() {
  const u = await requireUser(); const pr = getPricing(); const mine = effectivePlan(u.id);
  const plans = db().prepare("SELECT * FROM plans WHERE active=1 ORDER BY max_videos_per_week").all() as { id: string; name: string; monthly_credits: number; max_duration_sec: number; max_videos_per_week: number; max_resolution: string; price_cents: number | null }[];
  return (<div className="max-w-5xl space-y-4"><h1 className="text-2xl font-semibold">Planos</h1>
    <p className="text-sm text-muted">Preços em reais, por mês. Cada crédito equivale a 1 minuto de vídeo produzido. Seu saldo atual: <b>{balanceOf(u.id).toLocaleString("pt-BR")}</b> créditos. A contratação é feita com o administrador (ainda não há pagamento automático no sistema).</p>
    <div className="grid gap-3 md:grid-cols-3">{plans.map((p) => (<div key={p.id} className={`card space-y-2 ${mine?.id === p.id ? "ring-2 ring-accent" : ""}`}>
      <div className="flex items-center justify-between"><b className="text-lg">{p.name}</b>{mine?.id === p.id && <span className="badge bg-ok/20 text-ok">Seu plano</span>}</div>
      <p className="text-2xl font-semibold">{p.price_cents != null ? fmtBRL(brlPrice(p.price_cents / 100, pr)) : "Sob consulta"}<span className="text-sm font-normal text-muted"> /mês</span></p>
      <ul className="space-y-1 text-sm"><li>Até <b>{p.max_videos_per_week || "ilimitados"}</b> vídeos por semana</li><li><b>{p.monthly_credits.toLocaleString("pt-BR")}</b> créditos por mês</li><li>Vídeos de até <b>{Math.floor(p.max_duration_sec / 60)} min</b></li><li>Até {p.max_resolution}</li></ul></div>))}</div>
    <p className="text-xs text-muted">Valores aproximados em reais conforme o câmbio do dia; podem variar. Não prometemos resultado de monetização.</p></div>);
}
