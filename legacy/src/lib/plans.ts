import { db, now, audit } from "./db";
import { AppError } from "./errors";

/** 1 crédito por minuto de vídeo final (arredondado para cima, mínimo 1). Custos de provedores de IA externos (chaves do próprio usuário) não entram aqui. */
export const CREDITS_PER_MINUTE = 1;
export const videoCost = (durationSec: number) => Math.max(1, Math.ceil(durationSec / 60)) * CREDITS_PER_MINUTE;
const RES_RANK: Record<string, number> = { "480P": 1, "720P": 2, "1080P": 3 };

export type PlanRow = { id: string; name: string; monthly_credits: number; max_duration_sec: number; max_ai_clips: number; max_resolution: string; max_videos_per_week: number; active: number; is_default: number };
export const isOwner = (userId: string) => (db().prepare("SELECT role FROM users WHERE id=?").get(userId) as { role: string } | undefined)?.role === "owner";
/** Plano do usuário (se ativo) ou o plano padrão. null = sem plano algum configurado (sem limites). */
export function effectivePlan(userId: string): PlanRow | null {
  const own = db().prepare("SELECT p.* FROM plans p JOIN users u ON u.plan_id=p.id WHERE u.id=? AND p.active=1").get(userId) as PlanRow | undefined;
  return own ?? (db().prepare("SELECT * FROM plans WHERE is_default=1 AND active=1 LIMIT 1").get() as PlanRow | undefined) ?? null;
}
export const balanceOf = (userId: string) => (db().prepare("SELECT COALESCE(SUM(delta),0) n FROM credit_ledger WHERE user_id=?").get(userId) as { n: number }).n;

/** Crédito mensal do plano, uma vez por mês (chave idempotente por usuário e mês). */
export function ensureMonthlyGrant(userId: string, at = new Date()) {
  if (isOwner(userId)) return 0;
  const plan = effectivePlan(userId); if (!plan || plan.monthly_credits <= 0) return 0;
  const key = `grant:${userId}:${at.toISOString().slice(0, 7)}`;
  if (db().prepare("SELECT 1 FROM credit_ledger WHERE idem_key=?").get(key)) return 0;
  db().prepare("INSERT INTO credit_ledger(user_id,delta,reason,actor_id,idem_key,ref,at) VALUES(?,?,?,NULL,?,?,?)")
    .run(userId, plan.monthly_credits, `Crédito mensal do plano ${plan.name} (${at.toISOString().slice(0, 7)})`, key, "grant", at.toISOString());
  return plan.monthly_credits;
}
const WEEK = 7 * 864e5;
export function weeklyUsage(userId: string, at = new Date()) {
  const rows = db().prepare("SELECT at FROM credit_ledger WHERE user_id=? AND ref LIKE 'video:%' AND delta<0 AND at>? ORDER BY at").all(userId, new Date(at.getTime() - WEEK).toISOString()) as { at: string }[];
  return { used: rows.length, nextSlotAt: rows.length ? new Date(Date.parse(rows[0].at) + WEEK).toISOString() : null };
}
export function quota(userId: string, at = new Date()) {
  const owner = isOwner(userId); const plan = owner ? null : effectivePlan(userId); const w = weeklyUsage(userId, at);
  return { owner, plan, balance: balanceOf(userId), weeklyUsed: w.used, weeklyMax: plan?.max_videos_per_week || null, nextSlotAt: w.nextSlotAt, maxDurationSec: plan?.max_duration_sec ?? null };
}
const deny = (why: string, fix: string) => new AppError({ what: "Criar vídeo", why, integration: "Plano e créditos", fix, retryable: false });

/** Valida limites do plano e COBRA os créditos (idempotente por vídeo). Lança erro acionável se algo não for permitido. */
export function authorizeVideo(userId: string, a: { videoId: string; durationSec: number; aiClips: number; resolution: string }, at = new Date()) {
  if (isOwner(userId)) return { cost: 0, charged: false };
  ensureMonthlyGrant(userId, at);
  const plan = effectivePlan(userId); if (!plan) return { cost: 0, charged: false };
  if (db().prepare("SELECT 1 FROM credit_ledger WHERE idem_key=?").get(`video:${a.videoId}`)) return { cost: videoCost(a.durationSec), charged: false }; // já cobrado: nunca cobra duas vezes o mesmo vídeo
  if (a.durationSec > plan.max_duration_sec) throw deny(`O plano ${plan.name} permite vídeos de até ${Math.floor(plan.max_duration_sec / 60)} min (pedido: ${Math.ceil(a.durationSec / 60)} min).`, "Escolha uma duração menor ou peça um plano maior ao administrador.");
  if (a.aiClips > plan.max_ai_clips) throw deny(`O plano ${plan.name} permite até ${plan.max_ai_clips} clipes de vídeo por IA por vídeo (pedido: ${a.aiClips}).`, "Reduza a quantidade de clipes.");
  if (a.aiClips > 0 && (RES_RANK[a.resolution] ?? 9) > (RES_RANK[plan.max_resolution] ?? 0)) throw deny(`O plano ${plan.name} permite clipes de IA até ${plan.max_resolution}.`, "Escolha uma resolução menor.");
  const w = weeklyUsage(userId, at);
  if (plan.max_videos_per_week > 0 && w.used >= plan.max_videos_per_week)
    throw deny(`Limite de ${plan.max_videos_per_week} vídeos por semana atingido (janela de 7 dias).`, `A próxima vaga abre em ${new Date(w.nextSlotAt!).toLocaleString("pt-BR")}.`);
  const cost = videoCost(a.durationSec), bal = balanceOf(userId);
  if (bal < cost) throw deny(`Créditos insuficientes: este vídeo custa ${cost} (1 por minuto) e o saldo é ${bal}.`, "Aguarde o crédito mensal ou peça créditos ao administrador.");
  const key = `video:${a.videoId}`;
  db().prepare("INSERT INTO credit_ledger(user_id,delta,reason,actor_id,idem_key,ref,at) VALUES(?,?,?,NULL,?,?,?)").run(userId, -cost, `Vídeo de ${Math.ceil(a.durationSec / 60)} min`, key, key, at.toISOString());
  audit(userId, null, "credits.charge", `${key} -${cost}`);
  return { cost, charged: true };
}
/** Devolve o crédito se a criação do vídeo falhar logo após a cobrança. */
export function refundVideo(userId: string, videoId: string) {
  const c = db().prepare("SELECT delta FROM credit_ledger WHERE idem_key=?").get(`video:${videoId}`) as { delta: number } | undefined; if (!c) return;
  db().prepare("DELETE FROM credit_ledger WHERE idem_key=?").run(`video:${videoId}`); void now;
}
