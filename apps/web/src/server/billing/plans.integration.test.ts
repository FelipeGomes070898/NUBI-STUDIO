/** Integração (Postgres real): planos, créditos, limites semanais e cobrança idempotente. Requer TEST_DATABASE_URL. */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const url = process.env.TEST_DATABASE_URL;
const d = url ? describe : describe.skip;
const PW = 'senha-bem-forte-1';

d('planos e créditos (Postgres real)', () => {
  let db: typeof import('@social-manager/db');
  let plans: typeof import('./plans');
  let users: typeof import('../users');
  let ws: string; // workspace de cliente
  const admin = { id: 'a1', email: 'admin@exemplo.com' };

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    db = await import('@social-manager/db');
    plans = await import('./plans');
    users = await import('../users');
  });
  afterAll(async () => db?.prisma.$disconnect());
  beforeEach(async () => {
    await db.prisma.$executeRawUnsafe(`TRUNCATE "User", "Workspace", "AuditLog" CASCADE`);
    const a = await users.createFirstUser('admin@exemplo.com', PW, PW);
    admin.id = a.id;
    ws = (await users.createUser('cliente@exemplo.com', PW, PW, 'USER', admin)).workspaceId;
  });

  const charge = (id: string, sec: number, workspaceId = ws) => db.prisma.$transaction((tx) => plans.authorizeVideo(tx, { workspaceId, projectId: id, durationSec: sec }));

  it('a migração traz os 3 planos (7/21/63 por semana, 150/450/1350 créditos, até 30 min) e o Iniciante como padrão', async () => {
    const all = await plans.listPlans();
    expect(all.map((p) => [p.code, p.monthlyCredits, p.maxVideosPerWeek, p.maxDurationSec])).toEqual([['start', 150, 7, 1800], ['growth', 450, 21, 1800], ['pro', 1350, 63, 1800]]);
    expect(all.filter((p) => p.isDefault).map((p) => p.code)).toEqual(['start']);
    expect(all.map((p) => [p.priceUsdCents, p.priceBrlCents])).toEqual([[3590, 20390], [9990, 56790], [29290, 166390]]);
  });

  it('crédito mensal entra uma única vez por mês, mesmo com chamadas simultâneas', async () => {
    const r = await Promise.all([1, 2, 3, 4].map(() => plans.ensureMonthlyGrant(ws, new Date('2026-12-10T12:00:00Z'))));
    expect(r.filter((n) => n > 0)).toEqual([150]);
    expect(await plans.creditBalance(db.prisma, ws)).toBe(150);
    expect(await plans.ensureMonthlyGrant(ws, new Date('2027-01-02T12:00:00Z'))).toBe(150); // mês novo
    expect(await plans.creditBalance(db.prisma, ws)).toBe(300);
  });

  it('cobra 1 crédito por minuto (arredonda para cima, mínimo 1) e nunca cobra duas vezes o mesmo vídeo', async () => {
    expect((await charge('p1', 60)).cost).toBe(1);
    expect((await charge('p2', 61)).cost).toBe(2);
    expect((await charge('p3', 10)).cost).toBe(1);
    expect(await plans.creditBalance(db.prisma, ws)).toBe(150 - 4);
    expect((await charge('p1', 60)).charged).toBe(false); // repetido
    expect(await plans.creditBalance(db.prisma, ws)).toBe(150 - 4);
  });

  it('limite semanal: o 8º vídeo é negado; estornar libera a vaga', async () => {
    for (let i = 1; i <= 7; i++) await charge(`v${i}`, 60);
    await expect(charge('v8', 60)).rejects.toThrow(/7 vídeos por semana/);
    expect(await plans.refundVideo(ws, 'v3')).toBe(1);
    await expect(charge('v8', 60)).resolves.toMatchObject({ charged: true });
    expect((await plans.getQuota(ws)).weeklyUsed).toBe(7);
  });

  it('cobranças simultâneas respeitam o limite semanal (sem passar de 7)', async () => {
    const r = await Promise.allSettled(Array.from({ length: 10 }, (_, i) => charge(`c${i}`, 60)));
    expect(r.filter((x) => x.status === 'fulfilled')).toHaveLength(7);
    expect(await plans.creditBalance(db.prisma, ws)).toBe(143);
  });

  it('duração máxima do plano e saldo insuficiente', async () => {
    await expect(charge('longo', 31 * 60)).rejects.toThrow(/até 30 min/);
    expect(await db.prisma.creditLedger.count({ where: { ref: 'video:longo' } })).toBe(0);
    await plans.adjustCredits(admin, ws, -149, 'zerar para o teste'); // mensal (150) - 149 = 1
    await ensureGranted();
    await expect(charge('grande', 5 * 60)).rejects.toThrow(/Créditos insuficientes/);
  });
  const ensureGranted = () => plans.ensureMonthlyGrant(ws);

  it('transação desfeita não deixa cobrança (criação do projeto falhou depois)', async () => {
    await expect(db.prisma.$transaction(async (tx) => { await plans.authorizeVideo(tx, { workspaceId: ws, projectId: 'x', durationSec: 60 }); throw new Error('falhou'); })).rejects.toThrow('falhou');
    expect(await db.prisma.creditLedger.count({ where: { ref: 'video:x' } })).toBe(0);
  });

  it('estorno acontece uma única vez e só se existe a cobrança', async () => {
    await charge('e1', 120);
    expect(await plans.refundVideo(ws, 'e1')).toBe(2);
    expect(await plans.refundVideo(ws, 'e1')).toBe(0);
    expect(await plans.refundVideo(ws, 'nao-existe')).toBe(0);
    expect(await plans.creditBalance(db.prisma, ws)).toBe(150);
  });

  it('estorno e recobrança: cada cobrança é estornada uma vez; a recobrança tem chave nova e conta uma vez na semana', async () => {
    await charge('r1', 120);
    expect(await plans.refundVideo(ws, 'r1')).toBe(2);
    expect((await plans.getQuota(ws)).weeklyUsed).toBe(0);
    expect((await charge('r1', 120)).charged).toBe(true); // recobrança
    expect(await db.prisma.creditLedger.findUnique({ where: { idemKey: 'video:r1#2' } })).not.toBeNull();
    expect((await charge('r1', 120)).charged).toBe(false); // cobrança ativa: não duplica
    expect((await plans.getQuota(ws)).weeklyUsed).toBe(1);
    expect(await plans.creditBalance(db.prisma, ws)).toBe(148);
    expect(await plans.refundVideo(ws, 'r1')).toBe(2); // estorna a #2
    expect(await plans.refundVideo(ws, 'r1')).toBe(0); // nada mais a estornar
    expect(await plans.creditBalance(db.prisma, ws)).toBe(150);
  });

  it('não estorna o que o provedor já gerou (job concluído)', async () => {
    await charge('g1', 60);
    const prov = await db.prisma.aIProvider.create({ data: { workspaceId: ws, name: 'p', kind: 'UNIFIED', adapter: 'OPENAI_COMPATIBLE', baseUrl: 'https://x.test', secretCiphertext: 'x', secretHint: '…1234' } });
    await db.prisma.aIJob.create({ data: { workspaceId: ws, providerId: prov.id, providerModelId: 'm', requestedBy: 'studio:g1', task: 'SCRIPT', modality: 'TEXT', selectionMode: 'AUTO', prompt: 'p', params: {}, reservedAmount: '0', status: 'SUCCEEDED' } });
    expect(await plans.refundIfNoSpend(ws, 'g1', 'x')).toBe(0);
    await charge('g2', 60);
    expect(await plans.refundIfNoSpend(ws, 'g2', 'x')).toBe(1);
  });

  it('equipe (Super Admin/Operacional) não tem plano, limite nem cobrança', async () => {
    const adminWs = (await db.prisma.user.findUniqueOrThrow({ where: { id: admin.id } })).workspaceId!;
    for (let i = 0; i < 12; i++) expect(await charge(`t${i}`, 90 * 60, adminWs)).toEqual({ cost: 0, charged: false });
    expect(await db.prisma.creditLedger.count({ where: { workspaceId: adminWs } })).toBe(0);
    expect((await plans.getQuota(adminWs)).exempt).toBe(true);
  });

  it('plano atribuído muda limites e crédito mensal; ajuste manual exige motivo e é auditado', async () => {
    await plans.setWorkspacePlan(admin, ws, 'pro');
    expect(await plans.ensureMonthlyGrant(ws)).toBe(1350);
    expect((await plans.getQuota(ws)).weeklyMax).toBe(63);
    await expect(plans.setWorkspacePlan(admin, ws, 'inexistente')).rejects.toThrow(/Plano não encontrado/);
    await expect(plans.adjustCredits(admin, ws, 10, ' ')).rejects.toThrow(/motivo/);
    await expect(plans.adjustCredits(admin, ws, 0, 'zero')).rejects.toThrow(/inteira/);
    await plans.adjustCredits(admin, ws, 25, 'cortesia de boas-vindas');
    expect(await plans.creditBalance(db.prisma, ws)).toBe(1375);
    const acts = (await db.prisma.auditLog.findMany({ where: { action: { in: ['plan.assign', 'credits.adjust'] } } })).map((a) => a.action).sort();
    expect(acts).toEqual(['credits.adjust', 'plan.assign']);
  });

  it('sem nenhum plano ativo configurado, não há limites (compatível com o sistema antigo)', async () => {
    await db.prisma.plan.updateMany({ data: { isActive: false } });
    try {
      expect(await charge('livre', 99 * 60)).toEqual({ cost: 0, charged: false });
    } finally {
      await db.prisma.plan.updateMany({ data: { isActive: true } });
    }
  });
});
