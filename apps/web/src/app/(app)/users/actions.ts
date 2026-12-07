'use server';
import { requirePermission } from '@/lib/auth';
import { run } from '@/lib/action';
import { str } from '@/lib/form';
import { createUser, deleteUser, setUserPassword, setUserRole, setUserStatus } from '@/server/users';
import { isRole } from '@/server/rbac';
import { adjustCredits, setWorkspacePlan } from '@/server/billing/plans';

// Senhas não passam por str() (que apara espaços): o que a pessoa digitou é exatamente a senha.
const raw = (fd: FormData, k: string) => String(fd.get(k) ?? '');

// Toda ação revalida a PERMISSÃO no servidor (esconder o botão na tela não é segurança).
export async function createUserAction(fd: FormData) {
  const me = await requirePermission('users.manage');
  await run('/users', async () => {
    const role = str(fd, 'role') || 'USER';
    if (!isRole(role)) throw new Error('Perfil inválido.');
    await createUser(str(fd, 'email'), raw(fd, 'password'), raw(fd, 'confirm'), role, me);
    return 'Usuário criado, com workspace próprio. Ele já pode entrar com esse e-mail e senha.';
  });
}

export async function setPasswordAction(fd: FormData) {
  const me = await requirePermission('users.manage');
  await run('/users', async () => {
    await setUserPassword(str(fd, 'entityId'), raw(fd, 'password'), raw(fd, 'confirm'), me);
    return 'Senha alterada.';
  });
}

export async function setRoleAction(fd: FormData) {
  const me = await requirePermission('users.manage');
  await run('/users', async () => {
    await setUserRole(me, str(fd, 'entityId'), str(fd, 'role'));
    return 'Perfil alterado.';
  });
}

export async function setStatusAction(fd: FormData) {
  const me = await requirePermission('users.manage');
  await run('/users', async () => {
    const status = str(fd, 'status') === 'SUSPENDED' ? 'SUSPENDED' : 'ACTIVE';
    await setUserStatus(me, str(fd, 'entityId'), status);
    return status === 'SUSPENDED' ? 'Usuário suspenso (a sessão dele caiu).' : 'Usuário reativado.';
  });
}

export async function deleteUserAction(fd: FormData) {
  const me = await requirePermission('users.manage');
  await run('/users', async () => {
    await deleteUser(me.id, str(fd, 'entityId'));
    return 'Usuário removido.';
  });
}

export async function setPlanAction(fd: FormData) {
  const me = await requirePermission('users.manage');
  await run('/users', async () => {
    await setWorkspacePlan(me, str(fd, 'workspaceId'), str(fd, 'plan'));
    return 'Plano alterado.';
  });
}

export async function adjustCreditsAction(fd: FormData) {
  const me = await requirePermission('users.manage');
  await run('/users', async () => {
    await adjustCredits(me, str(fd, 'workspaceId'), Number(str(fd, 'delta')), str(fd, 'reason'));
    return 'Créditos ajustados.';
  });
}
