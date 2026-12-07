import { prisma } from '@social-manager/db';
import { cache } from 'react';
import { requireSession } from '@/lib/auth';

/** Workspace histórico: onde ficaram os dados de quem já usava o sistema antes do multiusuário. */
export const DEFAULT_WORKSPACE_ID = 'ws_default';

export async function getWorkspaceById(id: string) {
  return prisma.workspace.findUnique({ where: { id } });
}

/**
 * Garante o workspace (tenant) do usuário e o devolve. Cada usuário novo tem o seu: dados, carteira e chaves
 * de IA não se misturam. Usuário sem workspace (legado) recebe um agora; criação idempotente e sem corrida.
 */
export async function ensureUserWorkspace(user: { id: string; email: string; workspaceId: string | null }) {
  if (user.workspaceId) {
    const ws = await prisma.workspace.findUnique({ where: { id: user.workspaceId } });
    if (ws) return ws;
  }
  const id = `ws_${user.id}`;
  const ws = await prisma.workspace.upsert({
    where: { id },
    update: {},
    create: { id, name: `Espaço de ${user.email}`, wallet: { create: {} }, members: { create: { email: user.email, role: 'OWNER' } } },
  });
  await prisma.user.update({ where: { id: user.id }, data: { workspaceId: ws.id } });
  return ws;
}

/** Workspace do usuário logado (por requisição). TODA leitura/escrita de dados de cliente parte daqui. */
export const getWorkspace = cache(async () => ensureUserWorkspace(await requireSession()));
