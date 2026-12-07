import { db, audit } from "./db";
import { AppError } from "./errors";
import { assertOwner } from "./admin";

/** Parâmetros do modelo de custo (USD). Valores iniciais são ESTIMATIVAS editáveis no ADMIN — confirme com as faturas reais dos seus provedores. */
export const PRICING_DEFAULTS = {
  usd_brl: 5.68,          // câmbio USD→BRL (atualizável pela API pública de câmbio no ADMIN)
  margin_pct: 60,         // seu lucro sobre o custo
  fee_pct: 8,             // taxas de pagamento + impostos sobre a venda (estimativa)
  llm_per_min: 0.015,     // texto (pesquisa, roteiro, cenas, SEO) por minuto de vídeo
  image_per_scene: 0.02,  // 1 imagem por cena
  tts_per_min: 0.015,     // voz por minuto de vídeo
  scene_sec: 13,          // segundos de fala por cena (1 imagem a cada ~13 s)
  server_monthly: 40,     // servidor + disco + banda por mês
  server_hours: 730,      // horas por mês disponíveis para render
  render_x: 0.95,         // segundos de CPU por segundo de vídeo (medido: ~0,95 no preset veryfast, 1080p30, 4 CPUs)
  overhead: 2,            // custo fixo por cliente/mês (suporte, e-mail, backup)
  utilization_pct: 100,   // quanto do crédito o cliente usa em média (100 = pior caso, preço seguro)
} as const;
export type PricingKey = keyof typeof PRICING_DEFAULTS;
export type Pricing = Record<PricingKey, number>;

export function getPricing(): Pricing {
  const out = { ...PRICING_DEFAULTS } as Pricing;
  for (const r of db().prepare("SELECT key,value FROM pricing_settings").all() as { key: string; value: number }[]) if (r.key in out) out[r.key as PricingKey] = r.value;
  return out;
}
export function setPricing(actorId: string, patch: Partial<Pricing>) {
  assertOwner(actorId);
  const ins = db().prepare("INSERT INTO pricing_settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value");
  for (const [k, v] of Object.entries(patch)) {
    if (!(k in PRICING_DEFAULTS)) continue;
    if (!Number.isFinite(v) || (v as number) < 0 || (k === "fee_pct" && (v as number) >= 90) || (["usd_brl", "scene_sec", "server_hours"].includes(k) && (v as number) <= 0))
      throw new AppError({ what: "Salvar preços", why: `Valor inválido para ${k}.`, integration: "Administração", fix: "Use números válidos (≥ 0; câmbio, segundos por cena e horas > 0; taxas < 90%).", retryable: false });
    ins.run(k, v as number);
  }
  audit(actorId, null, "admin.pricing", Object.keys(patch).join(","));
}

/** Custo em USD de 1 crédito (= 1 minuto de vídeo): IA + fração do servidor. */
export function costPerCredit(p = getPricing()) {
  const ai = p.llm_per_min + p.image_per_scene * (60 / p.scene_sec) + p.tts_per_min;
  const minutesPerMonth = (p.server_hours * 3600) / p.render_x / 60; // minutos de vídeo que o servidor rende por mês
  const host = p.server_monthly / minutesPerMonth;
  return { ai, host, total: ai + host };
}
export function planEconomics(credits: number, p = getPricing()) {
  const c = costPerCredit(p), used = credits * p.utilization_pct / 100;
  const aiUsd = used * c.ai, hostUsd = used * c.host + p.overhead, costUsd = aiUsd + hostUsd;
  const raw = costUsd * (1 + p.margin_pct / 100) / (1 - p.fee_pct / 100);
  const priceUsd = Math.max(1, Math.ceil(raw)) - 0.1; // arredonda para cima, terminando em .90
  const netUsd = priceUsd * (1 - p.fee_pct / 100);
  return { aiUsd, hostUsd, costUsd, priceUsd, profitUsd: netUsd - costUsd, marginPct: costUsd ? ((netUsd - costUsd) / costUsd) * 100 : 0 };
}
/** Preço mostrado ao cliente em reais (arredondado para cima, terminando em ,90). */
export const brlPrice = (usd: number, p = getPricing()) => Math.ceil(usd * p.usd_brl) - 0.1;
export const fmtBRL = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
export const fmtUSD = (v: number) => v.toLocaleString("en-US", { style: "currency", currency: "USD" });

/** Grava nos planos ativos o preço calculado pelo modelo (price_cents = centavos de USD). */
export function applyPricing(actorId: string) {
  assertOwner(actorId); const p = getPricing();
  const plans = db().prepare("SELECT id,monthly_credits FROM plans WHERE active=1").all() as { id: string; monthly_credits: number }[];
  const up = db().prepare("UPDATE plans SET price_cents=? WHERE id=?");
  for (const pl of plans) up.run(Math.round(planEconomics(pl.monthly_credits, p).priceUsd * 100), pl.id);
  audit(actorId, null, "admin.pricing.apply", `${plans.length} planos`); return plans.length;
}
/** Atualiza o câmbio a partir de uma API pública. Em falha, mantém o valor atual e informa. */
export async function refreshRate(actorId: string, f: typeof fetch = fetch) {
  assertOwner(actorId);
  try {
    const r = await f("https://open.er-api.com/v6/latest/USD", { signal: AbortSignal.timeout(10000) });
    const j = await r.json() as { result?: string; rates?: { BRL?: number } };
    if (!r.ok || j.result !== "success" || !(j.rates?.BRL! > 0)) throw new Error(`resposta inesperada (HTTP ${r.status})`);
    setPricing(actorId, { usd_brl: Math.round(j.rates!.BRL! * 1000) / 1000 }); return j.rates!.BRL!;
  } catch (e) {
    throw new AppError({ what: "Atualizar câmbio", why: e instanceof Error ? e.message : String(e), integration: "API de câmbio (open.er-api.com)", fix: "Informe o câmbio manualmente.", retryable: true });
  }
}
