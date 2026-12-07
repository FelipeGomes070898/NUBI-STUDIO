import { prisma, Prisma } from '@social-manager/db';
import { recordAudit } from './audit';
import { UserError } from './errors';
import { isRole, type Role } from './rbac';
import { DEFAULT_WORKSPACE_ID } from './workspace';
import { dummyHash, hashPassword, MIN_PASSWORD, verifyPassword } from './passwords';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function normalizeEmail(input: string): string {
  const e = input.trim().toLowerCase();
  if (!EMAIL.test(e) || e.length > 200) throw new UserError('Informe um e-mail válido.');
  return e;
}

export function checkPassword(password: string, confirm?: string) {
  if (password.length < MIN_PASSWORD) throw new UserError(`A senha precisa ter pelo menos ${MIN_PASSWORD} caracteres.`);
  if (password.length > 200) throw new UserError('Senha longa demais.');
  if (confirm !== undefined && confirm !== password) throw new UserError('A confirmação da senha não confere.');
}

export const userCount = () => prisma.user.count();

/** Confere e-mail e senha. Devolve o usuário ou null (sem dizer se foi o e-mail ou a senha que falhou). */
export async function authenticate(email: string, password: string): Promise<{ id: string; email: string } | null> {
  let e: string;
  try {
    e = normalizeEmail(email);
  } catch {
    await verifyPassword(password, await dummyHash());
    return null;
  }
  const u = await prisma.user.findUnique({ where: { email: e } });
  const ok = await verifyPassword(password, u?.passwordHash ?? (await dummyHash()));
  if (!u || !ok || u.status !== 'ACTIVE') return null;
  await prisma.user.update({ where: { id: u.id }, data: { lastLoginAt: new Date() } });
  return { id: u.id, email: u.email };
}

/** Primeiro acesso: cria a conta inicial. Só funciona enquanto NÃO existe nenhum usuário (trava contra corrida). */
export async function createFirstUser(email: string, password: string, confirm: string) {
  const e = normalizeEmail(email);
  checkPassword(password, confirm);
  const passwordHash = await hashPassword(password);
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(7001)`;
    if ((await tx.user.count()) > 0) throw new UserError('O sistema já foi configurado. Entre com seu e-mail e senha.');
    // O primeiro usuário é o Super Admin e fica no workspace histórico (onde já estão os dados do sistema).
    await tx.workspace.upsert({
      where: { id: DEFAULT_WORKSPACE_ID },
      update: {},
      create: { id: DEFAULT_WORKSPACE_ID, name: 'Meu workspace', wallet: { create: {} } },
    });
    return tx.user.create({
      data: { email: e, passwordHash, lastLoginAt: new Date(), role: 'SUPER_ADMIN', workspaceId: DEFAULT_WORKSPACE_ID },
      select: { id: true, email: true },
    });
  });
}

/** Cria um usuário já com o seu próprio workspace (dados e carteira isolados dos demais). */
export async function createUser(email: string, password: string, confirm: string, role: Role = 'USER', actor?: Actor) {
  const e = normalizeEmail(email);
  checkPassword(password, confirm);
  if (!isRole(role)) throw new UserError('Perfil inválido.');
  const passwordHash = await hashPassword(password);
  try {
    const ws = await prisma.workspace.create({
      data: {
        name: `Espaço de ${e}`,
        wallet: { create: {} },
        members: { create: { email: e, role: 'OWNER' } },
        users: { create: { email: e, passwordHash, role } },
      },
      include: { users: { select: { id: true } } },
    });
    const id = ws.users[0]!.id;
    await recordAudit({ actor, workspaceId: ws.id, action: 'user.create', targetType: 'User', targetId: id, meta: { email: e, role } });
    return { id, email: e, workspaceId: ws.id };
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') throw new UserError('Já existe um usuário com esse e-mail.');
    throw err;
  }
}

export type Actor = { id: string; email: string };

export async function setUserPassword(userId: string, password: string, confirm: string, actor?: Actor) {
  checkPassword(password, confirm);
  const r = await prisma.user.updateMany({ where: { id: userId }, data: { passwordHash: await hashPassword(password) } });
  if (r.count === 0) throw new UserError('Usuário não encontrado.');
  await recordAudit({ actor, action: 'user.password', targetType: 'User', targetId: userId });
}

const countActiveSuperAdmins = (tx: Prisma.TransactionClient, excludeId: string) =>
  tx.user.count({ where: { role: 'SUPER_ADMIN', status: 'ACTIVE', id: { not: excludeId } } });

/** Troca o perfil. Nunca deixa o sistema sem nenhum Super Admin ativo. */
export async function setUserRole(actor: Actor, userId: string, role: string) {
  if (!isRole(role)) throw new UserError('Perfil inválido.');
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(7001)`;
    const u = await tx.user.findUnique({ where: { id: userId } });
    if (!u) throw new UserError('Usuário não encontrado.');
    if (u.role === 'SUPER_ADMIN' && role !== 'SUPER_ADMIN' && (await countActiveSuperAdmins(tx, userId)) === 0)
      throw new UserError('Precisa existir pelo menos um Super Admin ativo.');
    await tx.user.update({ where: { id: userId }, data: { role } });
  });
  await recordAudit({ actor, action: 'user.role', targetType: 'User', targetId: userId, meta: { role } });
}

/** Suspende ou reativa. Suspender derruba a sessão na hora e bloqueia o login. */
export async function setUserStatus(actor: Actor, userId: string, status: 'ACTIVE' | 'SUSPENDED') {
  if (status === 'SUSPENDED' && actor.id === userId) throw new UserError('Você não pode suspender a si mesmo.');
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(7001)`;
    const u = await tx.user.findUnique({ where: { id: userId } });
    if (!u) throw new UserError('Usuário não encontrado.');
    if (status === 'SUSPENDED' && u.role === 'SUPER_ADMIN' && (await countActiveSuperAdmins(tx, userId)) === 0)
      throw new UserError('Precisa existir pelo menos um Super Admin ativo.');
    await tx.user.update({ where: { id: userId }, data: { status } });
  });
  await recordAudit({ actor, action: status === 'SUSPENDED' ? 'user.suspend' : 'user.activate', targetType: 'User', targetId: userId });
}

/** Não deixa remover a si mesmo nem o último usuário (senão ninguém mais entra). */
export async function deleteUser(actorId: string, userId: string) {
  if (actorId === userId) throw new UserError('Você não pode remover o próprio usuário. Peça para outra pessoa fazer isso.');
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(7001)`;
    if ((await tx.user.count()) <= 1) throw new UserError('Não é possível remover o último usuário.');
    const u = await tx.user.findUnique({ where: { id: userId } });
    if (!u) throw new UserError('Usuário não encontrado.');
    if (u.role === 'SUPER_ADMIN' && (await countActiveSuperAdmins(tx, userId)) === 0)
      throw new UserError('Precisa existir pelo menos um Super Admin ativo.');
    await tx.user.delete({ where: { id: userId } });
  });
  // Os dados do workspace dele são preservados (não há exclusão em cascata de conteúdo).
  await recordAudit({ actor: { id: actorId, email: '' }, action: 'user.delete', targetType: 'User', targetId: userId });
}

export const listUsers = () => prisma.user.findMany({ orderBy: { createdAt: 'asc' }, select: { id: true, email: true, createdAt: true, lastLoginAt: true, role: true, status: true, workspaceId: true } });
