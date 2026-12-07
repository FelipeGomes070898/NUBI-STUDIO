import { prisma, Prisma } from '@social-manager/db';
import { UserError } from './errors';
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
  if (!u || !ok) return null;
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
    return tx.user.create({ data: { email: e, passwordHash, lastLoginAt: new Date() }, select: { id: true, email: true } });
  });
}

export async function createUser(email: string, password: string, confirm: string) {
  const e = normalizeEmail(email);
  checkPassword(password, confirm);
  try {
    await prisma.user.create({ data: { email: e, passwordHash: await hashPassword(password) } });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') throw new UserError('Já existe um usuário com esse e-mail.');
    throw err;
  }
}

export async function setUserPassword(userId: string, password: string, confirm: string) {
  checkPassword(password, confirm);
  const r = await prisma.user.updateMany({ where: { id: userId }, data: { passwordHash: await hashPassword(password) } });
  if (r.count === 0) throw new UserError('Usuário não encontrado.');
}

/** Não deixa remover a si mesmo nem o último usuário (senão ninguém mais entra). */
export async function deleteUser(actorId: string, userId: string) {
  if (actorId === userId) throw new UserError('Você não pode remover o próprio usuário. Peça para outra pessoa fazer isso.');
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(7001)`;
    if ((await tx.user.count()) <= 1) throw new UserError('Não é possível remover o último usuário.');
    const r = await tx.user.deleteMany({ where: { id: userId } });
    if (r.count === 0) throw new UserError('Usuário não encontrado.');
  });
}

export const listUsers = () => prisma.user.findMany({ orderBy: { createdAt: 'asc' }, select: { id: true, email: true, createdAt: true, lastLoginAt: true } });
