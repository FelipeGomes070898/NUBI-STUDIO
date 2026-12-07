'use server';
import { requireSession } from '@/lib/auth';
import { run } from '@/lib/action';
import { str } from '@/lib/form';
import { createUser, deleteUser, setUserPassword } from '@/server/users';

// Senhas não passam por str() (que apara espaços): o que a pessoa digitou é exatamente a senha.
const raw = (fd: FormData, k: string) => String(fd.get(k) ?? '');

export async function createUserAction(fd: FormData) {
  await run('/users', async () => {
    await createUser(str(fd, 'email'), raw(fd, 'password'), raw(fd, 'confirm'));
    return 'Usuário criado. Ele já pode entrar com esse e-mail e senha.';
  });
}

export async function setPasswordAction(fd: FormData) {
  await run('/users', async () => {
    await setUserPassword(str(fd, 'entityId'), raw(fd, 'password'), raw(fd, 'confirm'));
    return 'Senha alterada.';
  });
}

export async function deleteUserAction(fd: FormData) {
  const me = await requireSession();
  await run('/users', async () => {
    await deleteUser(me.id, str(fd, 'entityId'));
    return 'Usuário removido.';
  });
}
