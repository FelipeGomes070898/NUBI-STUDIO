import { prisma } from '@social-manager/db';
import { recordAudit } from '../audit';
import { isExemptWorkspace } from '../billing/plans';
import { UserError } from '../errors';

type Actor = { id: string; email: string };

/** O cliente escolhe como quer usar IA: APIs da plataforma (paga em créditos do plano) ou as próprias chaves (paga direto ao provedor). */
export async function setApiMode(actor: Actor, workspaceId: string, mode: string) {
  if (mode !== 'PLATFORM' && mode !== 'BYOK') throw new UserError('Modo inválido.');
  if (mode === 'BYOK') {
    const own = await prisma.aIProvider.count({ where: { workspaceId, isActive: true } });
    if (own === 0) throw new UserError('Cadastre e ative pelo menos uma chave sua antes de usar "Minhas chaves".');
  }
  await prisma.workspace.update({ where: { id: workspaceId }, data: { apiMode: mode } });
  await recordAudit({ actor, workspaceId, action: 'apimode.set', targetType: 'Workspace', targetId: workspaceId, meta: { mode } });
}

/** Libera (ou retira) um provedor para os clientes. Só a equipe, e só em provedor de workspace da equipe. */
export async function setProviderPlatform(actor: Actor, workspaceId: string, providerId: string, isPlatform: boolean) {
  if (!(await isExemptWorkspace(prisma, workspaceId))) throw new UserError('Só a equipe pode liberar provedores da plataforma.');
  const p = await prisma.aIProvider.findFirst({ where: { id: providerId, workspaceId } });
  if (!p) throw new UserError('Provedor não encontrado.');
  if (isPlatform && !p.isActive) throw new UserError('Ative o provedor antes de liberar para os clientes.');
  await prisma.aIProvider.update({ where: { id: p.id }, data: { isPlatform } });
  await recordAudit({ actor, workspaceId, action: isPlatform ? 'provider.platform_on' : 'provider.platform_off', targetType: 'AIProvider', targetId: p.id, meta: { name: p.name } });
}
