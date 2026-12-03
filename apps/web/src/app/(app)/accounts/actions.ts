'use server';
import { run } from '@/lib/action';
import { bool, oneOf, optStr, str } from '@/lib/form';
import { PLATFORMS } from '@/lib/labels';
import { createAccount, deleteAccount, setAccountActive } from '@/server/directory';
import { disconnectAccount } from '@/server/oauth/connect';
import { setAccountCharacter } from '@/server/studio/characters';

export async function createAccountAction(fd: FormData) {
  await run('/accounts', async (ws) => {
    await createAccount(ws, {
      platform: oneOf(fd, 'platform', PLATFORMS, 'Plataforma'),
      displayName: str(fd, 'displayName'),
      handle: optStr(fd, 'handle'),
      clientId: optStr(fd, 'clientId'),
    });
    return 'Conta cadastrada.';
  });
}

export async function toggleAccountAction(fd: FormData) {
  await run('/accounts', async (ws) => {
    await setAccountActive(ws, str(fd, 'entityId'), bool(fd, 'active'));
    return 'Conta atualizada.';
  });
}

export async function deleteAccountAction(fd: FormData) {
  await run('/accounts', async (ws) => {
    await deleteAccount(ws, str(fd, 'entityId'));
    return 'Conta excluída.';
  });
}

export async function disconnectAccountAction(fd: FormData) {
  await run('/accounts', async (ws) => {
    const r = await disconnectAccount(ws, str(fd, 'entityId'));
    if (r.platform === 'TIKTOK') return r.revoked ? 'Perfil desconectado e acesso revogado no TikTok.' : 'Perfil desconectado aqui. Para remover o acesso também no TikTok, vá em Configurações → Segurança e permissões → Apps e serviços.';
    if (r.platform === 'INSTAGRAM') return 'Conta do Instagram desconectada aqui. Para remover o acesso do app também na Meta, vá em Configurações → Apps e sites (Facebook) ou Instagram → Apps e sites.';
    if (r.platform === 'FACEBOOK') return 'Página desconectada aqui. Para remover o acesso do app também no Facebook, vá em Configurações → Apps e sites.';
    return r.revoked ? 'Conta desconectada e acesso revogado no Google.' : 'Conta desconectada aqui. Se quiser, remova também o acesso em myaccount.google.com/permissions.';
  });
}

export async function setAccountCharacterAction(fd: FormData) {
  await run('/accounts', async (ws) => {
    const characterId = str(fd, 'characterId') || null;
    await setAccountCharacter(ws, str(fd, 'entityId'), characterId);
    return characterId ? 'Personagem fixo definido para este perfil/canal.' : 'Personagem fixo removido deste perfil/canal.';
  });
}
