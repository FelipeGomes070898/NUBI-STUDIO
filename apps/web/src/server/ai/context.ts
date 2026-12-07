import { prisma, type Prisma } from '@social-manager/db';
import { isExemptWorkspace } from '../billing/plans';

/**
 * De onde vêm os provedores e quem paga. Único ponto de decisão (jobs, Estúdio e telas usam isto).
 *  - Equipe (Super Admin/Operacional) e clientes em modo BYOK: provedores do PRÓPRIO workspace; o custo vai
 *    para a carteira em dólar do workspace (quem usa a própria chave paga direto ao provedor).
 *  - Cliente em modo PLATFORM: provedores marcados como da plataforma; a carteira dele não é debitada
 *    (os créditos do plano limitam o uso), mas o custo real fica registrado no job (`platformPaid`).
 */
export interface AIContext {
  mode: 'OWN' | 'PLATFORM';
  /** Filtro de provedores permitidos para este workspace. */
  providerWhere: Prisma.AIProviderWhereInput;
  /** Workspace cujas preferências por tarefa valem (o do cliente, ou o da equipe dona dos provedores da plataforma). */
  prefWorkspaceId: string;
  /** true = a plataforma paga a chamada (não debita a carteira do cliente). */
  platformPaid: boolean;
}

type Db = Prisma.TransactionClient | typeof prisma;

export async function aiContext(workspaceId: string, db: Db = prisma): Promise<AIContext> {
  const own: AIContext = { mode: 'OWN', providerWhere: { workspaceId }, prefWorkspaceId: workspaceId, platformPaid: false };
  const ws = await db.workspace.findUnique({ where: { id: workspaceId }, select: { apiMode: true } });
  if (!ws || ws.apiMode === 'BYOK') return own;
  // Cliente = workspace com usuários e nenhum da equipe. Workspace da equipe (ou sem usuário nenhum) usa os próprios provedores.
  if (await isExemptWorkspace(db, workspaceId)) return own;
  if ((await db.user.count({ where: { workspaceId } })) === 0) return own;
  const first = await db.aIProvider.findFirst({ where: { isPlatform: true, isActive: true }, orderBy: { createdAt: 'asc' }, select: { workspaceId: true } });
  return { mode: 'PLATFORM', providerWhere: { isPlatform: true }, prefWorkspaceId: first?.workspaceId ?? workspaceId, platformPaid: true };
}

export const PLATFORM_EMPTY_HINT =
  'A plataforma ainda não tem provedores de IA liberados. Peça ao administrador ou troque para "Minhas chaves" em Minhas APIs.';
