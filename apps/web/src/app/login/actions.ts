'use server';
import { redirect } from 'next/navigation';
import { authConfigured, endSession, loginRateLimited, recordLoginFailure, setupCodeConfigured, setupCodeMatches, startSession } from '@/lib/auth';
import { userMessage } from '@/server/errors';
import { recordAudit } from '@/server/audit';
import { authenticate, createFirstUser } from '@/server/users';

const field = (fd: FormData, k: string) => String(fd.get(k) ?? '');

export async function login(formData: FormData) {
  if (!authConfigured()) redirect('/login?error=config');
  if (await loginRateLimited()) redirect('/login?error=rate');
  const user = await authenticate(field(formData, 'email'), field(formData, 'password'));
  if (!user) {
    await recordLoginFailure();
    await recordAudit({ action: 'auth.login_failed', meta: { email: field(formData, 'email').trim().toLowerCase().slice(0, 200) } });
    redirect('/login?error=invalid');
  }
  await startSession(user.id);
  await recordAudit({ actor: user, action: 'auth.login' });
  redirect('/');
}

/** Primeiro acesso: cria o primeiro usuário usando o código de ativação (ADMIN_PASSWORD). Só funciona com zero usuários. */
export async function setup(formData: FormData) {
  if (!authConfigured() || !setupCodeConfigured()) redirect('/setup?error=config');
  if (await loginRateLimited()) redirect('/setup?error=rate');
  if (!setupCodeMatches(field(formData, 'code'))) {
    await recordLoginFailure();
    redirect('/setup?error=code');
  }
  let id: string;
  try {
    id = (await createFirstUser(field(formData, 'email'), field(formData, 'password'), field(formData, 'confirm'))).id;
  } catch (e) {
    redirect(`/setup?error=${encodeURIComponent(userMessage(e))}`);
  }
  await startSession(id);
  redirect('/');
}

export async function logout() {
  await endSession();
  redirect('/login');
}
