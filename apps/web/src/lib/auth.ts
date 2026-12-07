import { createHash, timingSafeEqual } from 'node:crypto';
import { prisma } from '@social-manager/db';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { cache } from 'react';
import { can, type Permission, type Role } from '@/server/rbac';
import { SESSION_COOKIE, SESSION_TTL_S, signSession, verifySession } from './session';

/**
 * Defesa em profundidade: o middleware já barra, mas toda server action revalida a sessão e confere no banco
 * se o usuário ainda existe (remover um usuário derruba a sessão dele na hora).
 */
export interface SessionUser {
  id: string;
  email: string;
  role: Role;
  workspaceId: string | null;
}

const loadSessionUser = cache(async (): Promise<SessionUser | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const uid = await verifySession(process.env.AUTH_SECRET, token);
  if (!uid) return null;
  const u = await prisma.user.findUnique({ where: { id: uid }, select: { id: true, email: true, role: true, status: true, workspaceId: true } });
  // Conta suspensa = sessão inválida na hora (mesmo efeito de remover o usuário).
  if (!u || u.status !== 'ACTIVE') return null;
  return { id: u.id, email: u.email, role: u.role, workspaceId: u.workspaceId };
});

export async function requireSession(): Promise<SessionUser> {
  const user = await loadSessionUser();
  if (!user) redirect('/login');
  return user;
}

/** Exige sessão E a permissão. Sem permissão: volta ao início (a tela nem deve oferecer o caminho). */
export async function requirePermission(p: Permission): Promise<SessionUser> {
  const user = await requireSession();
  if (!can(user.role, p)) redirect('/?error=' + encodeURIComponent('Você não tem permissão para acessar essa área.'));
  return user;
}

const sha = (s: string) => createHash('sha256').update(s).digest();

/**
 * Código de ativação do primeiro acesso: é o valor da variável ADMIN_PASSWORD. Serve SÓ para criar o primeiro
 * usuário (tela /setup); depois que existe um usuário, ele não dá mais acesso a nada.
 */
export function setupCodeMatches(input: string): boolean {
  const expected = process.env.ADMIN_PASSWORD;
  if (!expected) return false;
  return timingSafeEqual(sha(input), sha(expected));
}

export const setupCodeConfigured = () => !!process.env.ADMIN_PASSWORD;

export function authConfigured(): boolean {
  return (process.env.AUTH_SECRET?.length ?? 0) >= 16;
}

// Limitador simples em memória (por IP). Suficiente para 1 instância; use Redis ao escalar.
const attempts = new Map<string, { n: number; resetAt: number }>();
const MAX_ATTEMPTS = 8;
const WINDOW_MS = 15 * 60 * 1000;

async function clientIp() {
  const h = await headers();
  return h.get('x-forwarded-for')?.split(',')[0]?.trim() || 'local';
}

export async function loginRateLimited(): Promise<boolean> {
  const cur = attempts.get(await clientIp());
  if (!cur || cur.resetAt < Date.now()) return false;
  return cur.n >= MAX_ATTEMPTS;
}

export async function recordLoginFailure() {
  const ip = await clientIp();
  const now = Date.now();
  const cur = attempts.get(ip);
  if (!cur || cur.resetAt < now) attempts.set(ip, { n: 1, resetAt: now + WINDOW_MS });
  else cur.n++;
}

export async function startSession(userId: string) {
  const token = await signSession(process.env.AUTH_SECRET!, userId);
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: SESSION_TTL_S,
  });
}

export async function endSession() {
  (await cookies()).delete(SESSION_COOKIE);
}
