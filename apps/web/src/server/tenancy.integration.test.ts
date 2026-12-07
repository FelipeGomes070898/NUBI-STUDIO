/** Integração (Postgres real): isolamento entre usuários, perfis, suspensão e auditoria. Requer TEST_DATABASE_URL. */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const url = process.env.TEST_DATABASE_URL;
const d = url ? describe : describe.skip;
const PW = 'senha-bem-forte-1';

d('multiusuário: workspace por usuário, perfis e auditoria (Postgres real)', () => {
  let db: typeof import('@social-manager/db');
  let u: typeof import('./users');
  let dir: typeof import('./directory');
  let wsmod: typeof import('./workspace');
  let audit: typeof import('./audit');

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    db = await import('@social-manager/db');
    u = await import('./users');
    dir = await import('./directory');
    wsmod = await import('./workspace');
    audit = await import('./audit');
  });
  afterAll(async () => db?.prisma.$disconnect());
  beforeEach(async () => {
    await db.prisma.$executeRawUnsafe(`TRUNCATE "User", "Workspace", "AuditLog" CASCADE`);
  });

  const admin = async () => {
    const a = await u.createFirstUser('admin@exemplo.com', PW, PW);
    return { id: a.id, email: a.email };
  };

  it('o primeiro usuário é Super Admin e fica no workspace histórico; os novos ganham workspace e carteira próprios', async () => {
    const a = await admin();
    const row = await db.prisma.user.findUniqueOrThrow({ where: { id: a.id } });
    expect(row).toMatchObject({ role: 'SUPER_ADMIN', status: 'ACTIVE', workspaceId: wsmod.DEFAULT_WORKSPACE_ID });
    expect(await db.prisma.wallet.count({ where: { workspaceId: wsmod.DEFAULT_WORKSPACE_ID } })).toBe(1);

    const b = await u.createUser('cliente@exemplo.com', PW, PW, 'USER', a);
    const c = await u.createUser('premium@exemplo.com', PW, PW, 'PREMIUM', a);
    expect(new Set([wsmod.DEFAULT_WORKSPACE_ID, b.workspaceId, c.workspaceId]).size).toBe(3);
    for (const w of [b.workspaceId, c.workspaceId]) expect(await db.prisma.wallet.count({ where: { workspaceId: w } })).toBe(1);
    expect((await db.prisma.user.findUniqueOrThrow({ where: { id: c.id } })).role).toBe('PREMIUM');
  });

  it('dados de um usuário não aparecem para outro (clientes, contas, grupos)', async () => {
    const a = await admin();
    const b = await u.createUser('b@exemplo.com', PW, PW, 'USER', a);
    const c = await u.createUser('c@exemplo.com', PW, PW, 'USER', a);
    const cl = await dir.createClient(b.workspaceId, { name: 'Cliente do B' });
    await dir.createAccount(b.workspaceId, { platform: 'YOUTUBE', displayName: 'Canal do B' });
    expect(await db.prisma.client.count({ where: { workspaceId: b.workspaceId } })).toBe(1);
    expect(await db.prisma.client.count({ where: { workspaceId: c.workspaceId } })).toBe(0);
    expect(await db.prisma.socialAccount.count({ where: { workspaceId: c.workspaceId } })).toBe(0);
    // C não consegue mexer no cliente do B nem sabendo o id
    await expect(dir.deleteClient(c.workspaceId, cl.id)).rejects.toThrow();
    expect(await db.prisma.client.count({ where: { id: cl.id } })).toBe(1);
  });

  it('ensureUserWorkspace cria o workspace de usuário legado sem workspace, uma única vez', async () => {
    const legacy = await db.prisma.user.create({ data: { email: 'velho@exemplo.com', passwordHash: 'x' } });
    const [w1, w2] = await Promise.all([1, 2].map(() => wsmod.ensureUserWorkspace({ id: legacy.id, email: legacy.email, workspaceId: null })));
    expect(w1.id).toBe(w2.id);
    expect((await db.prisma.user.findUniqueOrThrow({ where: { id: legacy.id } })).workspaceId).toBe(w1.id);
    expect(await db.prisma.wallet.count({ where: { workspaceId: w1.id } })).toBe(1);
  });

  it('suspensão bloqueia o login; reativar libera; não suspende a si mesmo', async () => {
    const a = await admin();
    const b = await u.createUser('b@exemplo.com', PW, PW, 'USER', a);
    expect(await u.authenticate('b@exemplo.com', PW)).not.toBeNull();
    await u.setUserStatus(a, b.id, 'SUSPENDED');
    expect(await u.authenticate('b@exemplo.com', PW)).toBeNull();
    await u.setUserStatus(a, b.id, 'ACTIVE');
    expect(await u.authenticate('b@exemplo.com', PW)).not.toBeNull();
    await expect(u.setUserStatus(a, a.id, 'SUSPENDED')).rejects.toThrow(/si mesmo/);
  });

  it('nunca fica sem Super Admin ativo (rebaixar, suspender, remover)', async () => {
    const a = await admin();
    const b = await u.createUser('b@exemplo.com', PW, PW, 'OPERATIONS', a);
    await expect(u.setUserRole(a, a.id, 'USER')).rejects.toThrow(/Super Admin/);
    await expect(u.deleteUser(b.id, a.id)).rejects.toThrow(/Super Admin/);
    // com um segundo Super Admin, o primeiro pode ser rebaixado
    await u.setUserRole(a, b.id, 'SUPER_ADMIN');
    await u.setUserRole(a, a.id, 'USER');
    expect((await db.prisma.user.findUniqueOrThrow({ where: { id: a.id } })).role).toBe('USER');
    await expect(u.setUserStatus(b, a.id, 'SUSPENDED')).resolves.toBeUndefined();
    await expect(u.setUserRole(b, b.id, 'USER')).rejects.toThrow(/Super Admin/);
    await expect(u.setUserRole(b, a.id, 'DONO')).rejects.toThrow(/inválido/);
  });

  it('rebaixamentos simultâneos não deixam o sistema sem Super Admin', async () => {
    const a = await admin();
    const b = await u.createUser('b@exemplo.com', PW, PW, 'SUPER_ADMIN', a);
    const r = await Promise.allSettled([u.setUserRole(a, a.id, 'USER'), u.setUserRole(b, b.id, 'USER')]);
    expect(r.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
    expect(await db.prisma.user.count({ where: { role: 'SUPER_ADMIN' } })).toBe(1);
  });

  it('remover usuário preserva os dados do workspace dele', async () => {
    const a = await admin();
    const b = await u.createUser('b@exemplo.com', PW, PW, 'USER', a);
    await dir.createClient(b.workspaceId, { name: 'Cliente do B' });
    await u.deleteUser(a.id, b.id);
    expect(await db.prisma.user.count({ where: { id: b.id } })).toBe(0);
    expect(await db.prisma.client.count({ where: { workspaceId: b.workspaceId } })).toBe(1);
  });

  it('auditoria registra as ações sem guardar senha', async () => {
    const a = await admin();
    const b = await u.createUser('b@exemplo.com', PW, PW, 'USER', a);
    await u.setUserRole(a, b.id, 'PREMIUM');
    await u.setUserPassword(b.id, 'nova-senha-forte-9', 'nova-senha-forte-9', a);
    await u.setUserStatus(a, b.id, 'SUSPENDED');
    const rows = await audit.listAudit();
    expect(rows.map((r) => r.action).sort()).toEqual(['user.create', 'user.password', 'user.role', 'user.suspend']);
    expect(rows.every((r) => r.actorEmail === 'admin@exemplo.com')).toBe(true);
    expect(JSON.stringify(rows)).not.toMatch(/senha-bem-forte|nova-senha/);
  });
});
