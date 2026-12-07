import { prisma, Prisma } from '@social-manager/db';
import { randomUUID } from 'node:crypto';
import { recordAudit } from '../audit';
import { UserError } from '../errors';

/** 1 crédito = 1 minuto de vídeo final (arredondado para cima, mínimo 1). */
export const CREDITS_PER_MINUTE = 1;
export const videoCredits = (durationSec: number) => Math.max(1, Math.ceil(durationSec / 60)) * CREDITS_PER_MINUTE;

const WEEK_MS = 7 * 24 * 3600_000;
type Db = Prisma.TransactionClient | typeof prisma;
const monthKey = (d: Date) => d.toISOString().slice(0, 7);

/** Equipe do sistema (Super Admin/Operacional) produz sem plano nem créditos: não é cliente. */
export async function isExemptWorkspace(db: Db, workspaceId: string): Promise<boolean> {
  return (await db.user.count({ where: { workspaceId, role: { in: ['SUPER_ADMIN', 'OPERATIONS'] } } })) > 0;
}

/** Plano assinado (se ativo) ou o padrão. null = nenhum plano configurado → sem limites (compatível com o sistema antigo). */
export async function effectivePlan(db: Db, workspaceId: string) {
  const sub = await db.subscription.findUnique({ where: { workspaceId }, include: { plan: true } });
  if (sub?.plan.isActive) return sub.plan;
  return db.plan.findFirst({ where: { isDefault: true, isActive: true }, orderBy: { sortOrder: 'asc' } });
}

export async function creditBalance(db: Db, workspaceId: string): Promise<number> {
  const r = await db.creditLedger.aggregate({ where: { workspaceId }, _sum: { delta: true } });
  return r._sum.delta ?? 0;
}

/** Lança uma linha no livro de créditos. Idempotente: a mesma chave nunca entra duas vezes. Devolve true se lançou. */
async function post(db: Db, e: { workspaceId: string; delta: number; reason: string; idemKey: string; ref?: string }): Promise<boolean> {
  // ON CONFLICT DO NOTHING: uma chave repetida não lança erro (dentro de transação, um erro aborta tudo).
  const r = await db.creditLedger.createMany({
    data: [{ workspaceId: e.workspaceId, delta: e.delta, reason: e.reason, idemKey: e.idemKey, ref: e.ref ?? null }],
    skipDuplicates: true,
  });
  return r.count === 1;
}

/** Crédito mensal do plano, uma vez por mês (chave idempotente por workspace e mês). Devolve quantos créditos entraram. */
export async function ensureMonthlyGrant(workspaceId: string, at = new Date(), db: Db = prisma): Promise<number> {
  if (await isExemptWorkspace(db, workspaceId)) return 0;
  const plan = await effectivePlan(db, workspaceId);
  if (!plan || plan.monthlyCredits <= 0) return 0;
  const ok = await post(db, {
    workspaceId,
    delta: plan.monthlyCredits,
    reason: `Crédito mensal do plano ${plan.name} (${monthKey(at)})`,
    idemKey: `grant:${workspaceId}:${monthKey(at)}`,
    ref: 'grant',
  });
  return ok ? plan.monthlyCredits : 0;
}

/** Vídeos cobrados nos últimos 7 dias (estornados não contam) e quando abre a próxima vaga. */
export async function weeklyUsage(db: Db, workspaceId: string, at = new Date()) {
  const rows = await db.$queryRaw<{ createdAt: Date }[]>`
    SELECT c."createdAt" FROM "CreditLedger" c
    WHERE c."workspaceId" = ${workspaceId} AND c."ref" LIKE 'video:%' AND c."delta" < 0 AND c."createdAt" > ${new Date(at.getTime() - WEEK_MS)}
      AND NOT EXISTS (SELECT 1 FROM "CreditLedger" r WHERE r."idemKey" = 'refund:' || c."idemKey")
    ORDER BY c."createdAt" ASC`;
  return { used: rows.length, nextSlotAt: rows.length ? new Date(rows[0]!.createdAt.getTime() + WEEK_MS) : null };
}

export async function getQuota(workspaceId: string, at = new Date()) {
  const [exempt, plan, balance, w] = await Promise.all([
    isExemptWorkspace(prisma, workspaceId),
    effectivePlan(prisma, workspaceId),
    creditBalance(prisma, workspaceId),
    weeklyUsage(prisma, workspaceId, at),
  ]);
  return { exempt, plan, balance, weeklyUsed: w.used, weeklyMax: exempt ? null : plan?.maxVideosPerWeek ?? null, nextSlotAt: w.nextSlotAt, maxDurationSec: exempt ? null : plan?.maxDurationSec ?? null };
}

/**
 * Valida o plano e COBRA os créditos do vídeo. Deve rodar DENTRO da transação que cria o projeto: se algo for
 * negado, nada é criado; se a criação falhar depois, a cobrança some junto (rollback). Idempotente por vídeo.
 */
export async function authorizeVideo(tx: Prisma.TransactionClient, a: { workspaceId: string; projectId: string; durationSec: number }, at = new Date()) {
  // Uma cobrança por vez por workspace (conta semanal e saldo não podem correr em paralelo).
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'credits:' + a.workspaceId}))`;
  if (await isExemptWorkspace(tx, a.workspaceId)) return { cost: 0, charged: false };
  // "Minhas chaves": o cliente paga direto ao provedor; créditos, plano e limite semanal valem só para o uso da plataforma.
  const mode = await tx.workspace.findUnique({ where: { id: a.workspaceId }, select: { apiMode: true } });
  if (mode?.apiMode === 'BYOK') return { cost: 0, charged: false };
  const plan = await effectivePlan(tx, a.workspaceId);
  if (!plan) return { cost: 0, charged: false };
  const cost = videoCredits(a.durationSec);
  // Já existe cobrança ativa (não estornada) deste vídeo: nunca cobra duas vezes.
  if (await activeCharge(tx, a.workspaceId, a.projectId)) return { cost, charged: false };
  // Recobrança após estorno (ex.: "Tentar de novo" de um vídeo que falhou): chave nova, também idempotente.
  const attempt = (await tx.creditLedger.count({ where: { workspaceId: a.workspaceId, ref: `video:${a.projectId}` } })) + 1;
  const chargeKey = attempt === 1 ? `video:${a.projectId}` : `video:${a.projectId}#${attempt}`;

  await ensureMonthlyGrant(a.workspaceId, at, tx);
  if (a.durationSec > plan.maxDurationSec)
    throw new UserError(`O plano ${plan.name} permite vídeos de até ${Math.floor(plan.maxDurationSec / 60)} min (pedido: ${Math.ceil(a.durationSec / 60)} min). Escolha uma duração menor ou mude de plano.`);
  const w = await weeklyUsage(tx, a.workspaceId, at);
  if (plan.maxVideosPerWeek > 0 && w.used >= plan.maxVideosPerWeek)
    throw new UserError(`Limite de ${plan.maxVideosPerWeek} vídeos por semana atingido (janela de 7 dias). A próxima vaga abre em ${w.nextSlotAt!.toLocaleString('pt-BR')}.`);
  const balance = await creditBalance(tx, a.workspaceId);
  if (balance < cost) throw new UserError(`Créditos insuficientes: este vídeo custa ${cost} (1 por minuto) e o saldo é ${balance}. Aguarde o crédito mensal ou mude de plano.`);
  await post(tx, { workspaceId: a.workspaceId, delta: -cost, reason: `Vídeo de ${Math.ceil(a.durationSec / 60)} min${attempt > 1 ? ' (nova tentativa)' : ''}`, idemKey: chargeKey, ref: `video:${a.projectId}` });
  return { cost, charged: true };
}

/** A cobrança mais recente deste vídeo que ainda NÃO foi estornada (null se nunca cobrou ou já devolveu tudo). */
export async function activeCharge(db: Db, workspaceId: string, projectId: string) {
  const charges = await db.creditLedger.findMany({ where: { workspaceId, ref: `video:${projectId}`, delta: { lt: 0 } }, orderBy: { createdAt: 'desc' } });
  for (const c of charges) {
    if (!(await db.creditLedger.findUnique({ where: { idemKey: `refund:${c.idemKey}` }, select: { id: true } }))) return c;
  }
  return null;
}

/** Devolve os créditos da cobrança ativa de um vídeo (cada cobrança só pode ser estornada uma vez). */
export async function refundVideo(workspaceId: string, projectId: string, reason = 'Estorno do vídeo'): Promise<number> {
  const charge = await activeCharge(prisma, workspaceId, projectId);
  if (!charge) return 0;
  const ok = await post(prisma, { workspaceId, delta: -charge.delta, reason, idemKey: `refund:${charge.idemKey}`, ref: `refund:${projectId}` });
  return ok ? -charge.delta : 0;
}

/** Estorna só se o provedor de IA ainda não gerou nada com custo para esse projeto (não devolve o que já foi gasto). */
export async function refundIfNoSpend(workspaceId: string, projectId: string, reason: string): Promise<number> {
  const spent = await prisma.aIJob.count({ where: { workspaceId, requestedBy: `studio:${projectId}`, status: 'SUCCEEDED' } });
  return spent > 0 ? 0 : refundVideo(workspaceId, projectId, reason);
}

// ── Administração (Super Admin) ──────────────────────────

type Actor = { id: string; email: string };

export async function setWorkspacePlan(actor: Actor, workspaceId: string, planCode: string) {
  const plan = await prisma.plan.findUnique({ where: { code: planCode } });
  if (!plan || !plan.isActive) throw new UserError('Plano não encontrado ou desativado.');
  if (!(await prisma.workspace.count({ where: { id: workspaceId } }))) throw new UserError('Workspace não encontrado.');
  await prisma.subscription.upsert({ where: { workspaceId }, update: { planId: plan.id }, create: { workspaceId, planId: plan.id } });
  await recordAudit({ actor, workspaceId, action: 'plan.assign', targetType: 'Workspace', targetId: workspaceId, meta: { plan: plan.code } });
}

/** Crédito manual (positivo) ou correção (negativa), sempre com motivo e auditado. */
export async function adjustCredits(actor: Actor, workspaceId: string, delta: number, reason: string) {
  if (!Number.isInteger(delta) || delta === 0 || Math.abs(delta) > 1_000_000) throw new UserError('Informe uma quantidade inteira de créditos (diferente de zero).');
  const why = reason.trim().slice(0, 200);
  if (why.length < 3) throw new UserError('Explique o motivo do ajuste.');
  if (!(await prisma.workspace.count({ where: { id: workspaceId } }))) throw new UserError('Workspace não encontrado.');
  await post(prisma, { workspaceId, delta, reason: `Ajuste do administrador: ${why}`, idemKey: `adjust:${randomUUID()}`, ref: 'adjust' });
  await recordAudit({ actor, workspaceId, action: 'credits.adjust', targetType: 'Workspace', targetId: workspaceId, meta: { delta, reason: why } });
}

export const listPlans = () => prisma.plan.findMany({ orderBy: { sortOrder: 'asc' } });
