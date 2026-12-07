import { prisma, Prisma } from '@social-manager/db';

export interface AuditEntry {
  actor?: { id: string; email: string } | null;
  workspaceId?: string | null;
  action: string;
  targetType?: string;
  targetId?: string;
  /** Nunca coloque senha, chave de API ou token aqui. */
  meta?: Record<string, unknown>;
}

/** Registra uma ação sensível. Falha de auditoria nunca derruba a ação do usuário (só vai para o log do servidor). */
export async function recordAudit(e: AuditEntry): Promise<void> {
  try {
    await prisma.auditLog.create({
      data: {
        actorId: e.actor?.id ?? null,
        actorEmail: e.actor?.email ?? null,
        workspaceId: e.workspaceId ?? null,
        action: e.action,
        targetType: e.targetType ?? null,
        targetId: e.targetId ?? null,
        meta: (e.meta as Prisma.InputJsonValue | undefined) ?? undefined,
      },
    });
  } catch (err) {
    console.error('[audit]', e.action, (err as Error).message);
  }
}

export const listAudit = (limit = 200) => prisma.auditLog.findMany({ orderBy: { createdAt: 'desc' }, take: limit });
