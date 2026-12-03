/**
 * Postagem automática dos vídeos do Estúdio: quando o vídeo termina (título, descrição, tags e hashtags prontos),
 * ele já entra na agenda: dia seguinte às 8h30 (ou o horário escolhido) no perfil/canal, ou em todas as contas do grupo.
 * Nunca derruba o vídeo: se não der para agendar, o motivo fica em `publishNote` e o vídeo continua pronto.
 */
import { prisma, type PostStatus } from '@social-manager/db';
import { isOwnBlobUrl } from '../blobUrl';
import { UserError } from '../errors';
import { captionWithHashtags } from '../studio/prompts';
import { defaultPublishers, type PublisherRegistry } from './publishers';
import { findSlotConflicts, minGapMinutes } from './schedule';
import { createPublication } from './service';
import { addDaysSameClock, dayKey, DEFAULT_TIMEZONE, formatInZone, isValidClock, isValidTimeZone, nextDayAt } from './time';

export const DEFAULT_POST_TIME = process.env.AUTO_POST_TIME && isValidClock(process.env.AUTO_POST_TIME) ? process.env.AUTO_POST_TIME : '08:30';
/** Depois disso a publicação fica travada para edição (a rede já está sendo preparada). */
export const lockMinutes = () => (Number(process.env.PUBLISH_LOCK_MINUTES) >= 0 && process.env.PUBLISH_LOCK_MINUTES ? Number(process.env.PUBLISH_LOCK_MINUTES) : 60);
/** Um horário escolhido que já está a menos disso quando o vídeo termina vai para o dia seguinte. */
const SOON_MS = 10 * 60_000;
const BLOCKING: PostStatus[] = ['SCHEDULED', 'QUEUED', 'PUBLISHING', 'PUBLISHED'];

export type PublishMode = 'NONE' | 'NEXT_DAY' | 'AT';

/** Horário da primeira tentativa, conforme o que o usuário escolheu. */
export function planWhen(o: { mode: PublishMode; now: Date; tz: string; clock: string; at?: Date | null }): { at: Date; note?: string } | null {
  if (o.mode === 'NONE') return null;
  if (o.mode === 'NEXT_DAY' || !o.at) return { at: nextDayAt(o.now, o.tz, o.clock) };
  if (o.at.getTime() >= o.now.getTime() + SOON_MS) return { at: o.at };
  return { at: addDaysSameClock(o.at, Math.max(1, Math.ceil((o.now.getTime() + SOON_MS - o.at.getTime()) / 86_400_000)), o.tz), note: 'O horário escolhido já tinha passado quando o vídeo ficou pronto: agendei no mesmo horário do próximo dia livre.' };
}

/**
 * Primeiro dia (a partir do pedido) em que TODAS as contas estão livres: uma postagem por dia por conta
 * e respeitando o intervalo mínimo. Devolve quantos dias foi empurrado.
 */
export async function firstFreeSlot(accountIds: string[], wanted: Date, tz: string, gapMinutes = minGapMinutes()): Promise<{ at: Date; shiftedDays: number }> {
  const from = new Date(wanted.getTime() - 86_400_000);
  const to = new Date(wanted.getTime() + 62 * 86_400_000);
  const rows = await prisma.publicationTarget.findMany({
    where: { socialAccountId: { in: accountIds }, kind: 'POST', status: { in: BLOCKING }, OR: [{ scheduledAt: { gte: from, lte: to } }, { publishedAt: { gte: from, lte: to } }] },
    select: { scheduledAt: true, publishedAt: true },
  });
  const taken = rows.map((r) => (r.publishedAt ?? r.scheduledAt)!);
  const busyDays = new Set(taken.map((d) => dayKey(d, tz)));
  for (let i = 0; i < 60; i++) {
    const cand = i === 0 ? wanted : addDaysSameClock(wanted, i, tz);
    if (!busyDays.has(dayKey(cand, tz)) && findSlotConflicts(taken, cand, gapMinutes).length === 0) return { at: cand, shiftedDays: i };
  }
  throw new UserError('Não achei um dia livre nos próximos 60 dias para estas contas. Escolha um horário manualmente.');
}

export interface AutoScheduleResult { publicationIds: string[]; scheduledAt: Date | null; note: string }

/** Cria a publicação agendada do vídeo pronto. Idempotente: se já agendou, devolve o que existe. */
export async function autoSchedulePublication(projectId: string, o: { now?: Date; registry?: PublisherRegistry; force?: { mode: PublishMode; at?: Date | null; clock?: string } } = {}): Promise<AutoScheduleResult | null> {
  const now = o.now ?? new Date();
  const registry = o.registry ?? defaultPublishers();
  const p = await prisma.videoProject.findUnique({ where: { id: projectId }, include: { account: true, group: { include: { memberships: { include: { account: true } } } } } });
  if (!p || p.status !== 'READY') return null;
  if (o.force) await prisma.videoProject.update({ where: { id: p.id }, data: { publishMode: o.force.mode, publishAt: o.force.at ?? null, ...(o.force.clock ? { publishTime: o.force.clock } : {}) } });
  const mode = (o.force?.mode ?? p.publishMode) as PublishMode;
  if (mode === 'NONE') return null;
  if (p.publicationIds.length) return { publicationIds: p.publicationIds, scheduledAt: null, note: p.publishNote ?? '' };

  const save = async (note: string, publicationIds: string[] = [], scheduledAt: Date | null = null): Promise<AutoScheduleResult> => {
    await prisma.videoProject.update({ where: { id: p.id }, data: { publishNote: note.slice(0, 900), publicationIds } });
    return { publicationIds, scheduledAt, note };
  };

  const tz = isValidTimeZone(p.timezone) ? p.timezone : DEFAULT_TIMEZONE;
  const candidates = p.account ? [p.account] : (p.group?.memberships.map((m) => m.account) ?? []);
  if (!candidates.length) return save(p.group ? `Sem agendar: o grupo ${p.group.name} ainda não tem contas. Adicione contas ao grupo e use "Publicar este vídeo".` : 'Sem agendar: o vídeo não foi criado para um perfil, canal ou grupo. Escolha o destino em Publicar.');
  const usable = candidates.filter((a) => a.isActive && a.connectionStatus === 'CONNECTED' && registry[a.platform]);
  const skipped = candidates.filter((a) => !usable.includes(a));
  if (!usable.length) return save(`Sem agendar: nenhuma conta conectada e ativa (${skipped.map((a) => a.displayName).join(', ')}). Conecte em Contas sociais e use "Publicar este vídeo".`);

  const media = p.finalMediaId ? await prisma.mediaAsset.findFirst({ where: { id: p.finalMediaId, workspaceId: p.workspaceId } }) : null;
  if (!media?.url) return save('Sem agendar: o vídeo ficou só em disco. Conecte o Vercel Blob ao projeto para poder publicar.');

  try {
    const clock = isValidClock(o.force?.clock ?? p.publishTime) ? (o.force?.clock ?? p.publishTime) : DEFAULT_POST_TIME;
    const first = planWhen({ mode, now, tz, clock, at: o.force ? o.force.at : p.publishAt });
    if (!first) return null;
    // "dia seguinte": uma postagem por dia por conta, então empurra para o primeiro dia livre; horário escolhido a dedo não é movido
    const slot = mode === 'NEXT_DAY' || first.note ? await firstFreeSlot(usable.map((a) => a.id), first.at, tz) : { at: first.at, shiftedDays: 0 };
    const r = await createPublication({
      workspaceId: p.workspaceId,
      clientId: p.group?.clientId ?? null,
      mediaAssetId: media.id,
      title: p.selectedTitle ?? p.titles[0] ?? media.name.replace(/\.mp4$/i, ''),
      body: captionWithHashtags(p.description ?? '', p.hashtags),
      visibility: 'PUBLIC',
      tags: p.tags,
      thumbnailUrl: p.thumbUrl && isOwnBlobUrl(p.thumbUrl) ? p.thumbUrl : null,
      groupIds: p.groupId ? [p.groupId] : [],
      accountIds: usable.map((a) => a.id),
      when: { mode: 'SCHEDULE', scheduledAt: slot.at },
      timezone: tz,
      now,
    }, registry);
    await prisma.publication.updateMany({ where: { id: { in: r.publicationIds } }, data: { autoScheduled: true, videoProjectId: p.id } });
    const parts = [`Agendado para ${formatInZone(slot.at, tz)} em ${usable.length} conta(s): ${usable.map((a) => a.displayName).join(', ')}.`];
    if (slot.shiftedDays > 0) parts.push(`Empurrado ${slot.shiftedDays} dia(s) porque já havia postagem agendada nessas contas.`);
    if (first.note) parts.push(first.note);
    if (skipped.length) parts.push(`Ficaram de fora (não conectadas ou inativas): ${skipped.map((a) => a.displayName).join(', ')}.`);
    parts.push(`Você pode mudar o horário e os textos até ${lockMinutes()} min antes de sair.`);
    return await save(parts.join(' '), r.publicationIds, slot.at);
  } catch (e) {
    if (!(e instanceof UserError)) console.error('[auto-schedule]', projectId, e);
    return save(`Sem agendar: ${e instanceof UserError ? e.message : 'falha interna ao agendar. Use "Publicar este vídeo".'}`);
  }
}
