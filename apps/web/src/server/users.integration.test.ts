/** Integração (Postgres real): usuários, login e primeiro acesso. Requer TEST_DATABASE_URL. */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const url = process.env.TEST_DATABASE_URL;
const d = url ? describe : describe.skip;

d('usuários (Postgres real)', () => {
  let db: typeof import('@social-manager/db');
  let u: typeof import('./users');

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    db = await import('@social-manager/db');
    u = await import('./users');
  });
  afterAll(async () => db?.prisma.$disconnect());
  beforeEach(async () => {
    await db.prisma.$executeRawUnsafe(`TRUNCATE "User"`);
  });

  it('primeiro acesso cria o primeiro usuário uma única vez, mesmo com tentativas simultâneas', async () => {
    const results = await Promise.allSettled([1, 2, 3].map((i) => u.createFirstUser(`dono${i}@exemplo.com`, 'senha-bem-forte-1', 'senha-bem-forte-1')));
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(await u.userCount()).toBe(1);
    await expect(u.createFirstUser('outro@exemplo.com', 'senha-bem-forte-1', 'senha-bem-forte-1')).rejects.toThrow(/já foi configurado/);
  });

  it('valida e-mail, tamanho e confirmação da senha', async () => {
    await expect(u.createFirstUser('sem-arroba', 'senha-bem-forte-1', 'senha-bem-forte-1')).rejects.toThrow(/e-mail válido/);
    await expect(u.createFirstUser('a@b.com', 'curta', 'curta')).rejects.toThrow(/pelo menos 8/);
    await expect(u.createFirstUser('a@b.com', 'senha-bem-forte-1', 'senha-bem-forte-2')).rejects.toThrow(/confirmação/);
    expect(await u.userCount()).toBe(0);
  });

  it('login por e-mail (sem diferenciar maiúsculas) e senha; erro igual para e-mail ou senha errados', async () => {
    await u.createFirstUser('  Dono@Exemplo.COM ', 'senha-bem-forte-1', 'senha-bem-forte-1');
    expect(await u.authenticate('dono@exemplo.com', 'senha-bem-forte-1')).toMatchObject({ email: 'dono@exemplo.com' });
    expect(await u.authenticate('DONO@exemplo.com', 'senha-bem-forte-1')).not.toBeNull();
    expect(await u.authenticate('dono@exemplo.com', 'senha-errada-123')).toBeNull();
    expect(await u.authenticate('naoexiste@exemplo.com', 'senha-bem-forte-1')).toBeNull();
    expect(await u.authenticate('lixo', 'senha-bem-forte-1')).toBeNull();
    const row = await db.prisma.user.findFirstOrThrow();
    expect(row.passwordHash).not.toContain('senha-bem-forte');
    expect(row.lastLoginAt).not.toBeNull();
  });

  it('cadastra outros usuários, recusa e-mail repetido e troca senha', async () => {
    await u.createFirstUser('dono@exemplo.com', 'senha-bem-forte-1', 'senha-bem-forte-1');
    await u.createUser('Equipe@Exemplo.com', 'outra-senha-forte-2', 'outra-senha-forte-2');
    await expect(u.createUser('equipe@exemplo.com', 'outra-senha-forte-2', 'outra-senha-forte-2')).rejects.toThrow(/Já existe/);
    const equipe = await db.prisma.user.findUniqueOrThrow({ where: { email: 'equipe@exemplo.com' } });
    await u.setUserPassword(equipe.id, 'senha-nova-forte-3', 'senha-nova-forte-3');
    expect(await u.authenticate('equipe@exemplo.com', 'outra-senha-forte-2')).toBeNull();
    expect(await u.authenticate('equipe@exemplo.com', 'senha-nova-forte-3')).not.toBeNull();
  });

  it('não remove a si mesmo nem o último usuário', async () => {
    const a = await u.createFirstUser('a@exemplo.com', 'senha-bem-forte-1', 'senha-bem-forte-1');
    await expect(u.deleteUser(a.id, a.id)).rejects.toThrow(/próprio usuário/);
    await u.createUser('b@exemplo.com', 'senha-bem-forte-1', 'senha-bem-forte-1');
    const b = await db.prisma.user.findUniqueOrThrow({ where: { email: 'b@exemplo.com' } });
    await u.deleteUser(a.id, b.id);
    expect(await u.userCount()).toBe(1);
    await expect(u.deleteUser(b.id, a.id)).rejects.toThrow(/último usuário/);
  });
});
