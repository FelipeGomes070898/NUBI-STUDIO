/** Calendário: ver, remarcar, editar os textos e cancelar publicações agendadas (inclusive as criadas sozinhas pelo Estúdio). */
import { prisma, type PostStatus } from '@social-manager/db';
import { UserError } from '../errors';
import { lockMinutes } from './auto';
import { defaultPublishers, publisherFor, type PublisherRegistry } from './publishers';
import { assertSchedulable, describeConflicts, minGapMinutes } from './schedule';
import { refreshPublicationStatus, toPublishInput } from './service';
import { DEFAULT_TIMEZONE, dayKey, isValidTimeZone } from './time';

const BLOCKING: PostStatus[] = ['SCHEDULED', 'QUEUED', 'PUBLISHING', 'PUBLISHED'];

/** Minutos que faltam para sair e se ainda dá para editar (trava de `lockMinutes()` antes do horário). */
export function editWindow(scheduledAt: Date | null, now = new Date()) {
  const lock = lockMinutes();
  const minutesLeft = scheduledAt ? Math.floor((scheduledAt.getTime() - now.getTime()) / 60_000) : null;
  return { lock, minutesLeft, open: minutesLeft !== null && minutesLeft >= lock };
}

export interface UpdatePublicationInput {
  title: string;
  body: string;
  tags: string[];
  /** Novo horário (omitido = mantém). */
  scheduledAt?: Date;
  timezone?: string;
  ignoreGap?: boolean;
  now?: Date;
}

/** Remarca e/ou edita título, descrição e tags de uma publicação ainda agendada, até `lockMinutes()` antes de sair. */
export async function updateScheduledPublication(workspaceId: string, id: string, input: UpdatePublicationInput, registry: PublisherRegistry = defaultPublishers()) {
  const now = input.now ?? new Date();
  const tz = isValidTimeZone(input.timezone) ? input.timezone : DEFAULT_TIMEZONE;
  const pub = await prisma.publication.findFirst({ where: { id, workspaceId }, include: { media: true, targets: { include: { account: true } } } });
  if (!pub) throw new UserError('Publicação não encontrada.');
  const live = pub.targets.filter((t) => t.status !== 'CANCELLED');
  if (pub.status !== 'SCHEDULED' || !live.length || live.some((t) => t.status !== 'SCHEDULED')) throw new UserError('Só dá para editar uma publicação que ainda está agendada (não começou a sair).');
  const win = editWindow(pub.scheduledAt, now);
  if (!win.open) throw new UserError(`Travada: falta${win.minutesLeft === 1 ? '' : 'm'} ${Math.max(0, win.minutesLeft ?? 0)} min para sair e as mudanças fecham ${win.lock} min antes. Cancele e crie de novo, se precisar.`);

  const title = input.title.trim();
  const body = input.body.trim();
  const tags = [...new Set(input.tags.map((t) => t.replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().replace(/^#+/, '')).filter(Boolean))].slice(0, 20);
  if (!pub.media?.url) throw new UserError('O vídeo desta publicação não está mais disponível.');
  const errs = new Set<string>();
  const pi = toPublishInput({ title, body, visibility: pub.visibility, kind: pub.kind, tags, thumbnailUrl: pub.thumbnailUrl }, pub.media);
  for (const p of new Set(live.map((t) => t.account.platform))) for (const e of publisherFor(registry, p).validate(pi)) errs.add(e);
  if (errs.size) throw new UserError([...errs].join(' '));

  const moved = input.scheduledAt && input.scheduledAt.getTime() !== pub.scheduledAt?.getTime() ? input.scheduledAt : null;
  if (moved) assertSchedulable(moved, now);

  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${workspaceId}))`;
    if (moved && !input.ignoreGap) {
      const gap = minGapMinutes();
      const from = new Date(moved.getTime() - gap * 60_000);
      const to = new Date(moved.getTime() + gap * 60_000);
      const near = await tx.publicationTarget.findMany({
        where: { socialAccountId: { in: live.map((t) => t.socialAccountId) }, kind: pub.kind, status: { in: BLOCKING }, publicationId: { not: pub.id }, OR: [{ scheduledAt: { gte: from, lte: to } }, { publishedAt: { gte: from, lte: to } }] },
        select: { socialAccountId: true, scheduledAt: true, publishedAt: true },
      });
      const msg = describeConflicts(live.map((t) => ({ accountName: t.account.displayName, platform: t.account.platform, taken: near.filter((n) => n.socialAccountId === t.socialAccountId).map((n) => (n.publishedAt ?? n.scheduledAt)!) })), moved, gap, tz);
      if (msg) throw new UserError(msg);
    }
    await tx.publication.update({ where: { id: pub.id }, data: { title: title || null, body: body || null, tags, ...(moved ? { scheduledAt: moved } : {}) } });
    if (moved) await tx.publicationTarget.updateMany({ where: { publicationId: pub.id, status: 'SCHEDULED' }, data: { scheduledAt: moved } });
  });
}

/** Cancela todos os destinos ainda agendados da publicação. */
export async function cancelPublication(workspaceId: string, id: string) {
  const pub = await prisma.publication.findFirst({ where: { id, workspaceId }, select: { id: true } });
  if (!pub) throw new UserError('Publicação não encontrada.');
  const r = await prisma.publicationTarget.updateMany({ where: { publicationId: id, status: 'SCHEDULED' }, data: { status: 'CANCELLED' } });
  if (r.count === 0) throw new UserError('Só dá para cancelar o que ainda está agendado (não começou a publicar).');
  await refreshPublicationStatus(id);
}

export async function getPublication(workspaceId: string, id: string) {
  return prisma.publication.findFirst({
    where: { id, workspaceId },
    include: { media: { select: { name: true, format: true, durationSec: true, url: true } }, targets: { include: { account: { select: { displayName: true, platform: true } } }, orderBy: { id: 'asc' } } },
  });
}

// ── Calendário ────────────────────────────────────────────

export interface CalendarItem {
  id: string;
  at: Date;
  title: string;
  status: PostStatus;
  kind: 'POST' | 'STORY';
  auto: boolean;
  accounts: Array<{ name: string; platform: string; status: PostStatus }>;
}

/** Publicações com horário em [from, to), mais os vídeos prontos/em criação que ainda vão ser agendados sozinhos. */
export async function getCalendar(workspaceId: string, from: Date, to: Date, accountId?: string) {
  const [pubs, upcoming] = await Promise.all([
    prisma.publication.findMany({
      where: { workspaceId, scheduledAt: { gte: from, lt: to }, ...(accountId ? { targets: { some: { socialAccountId: accountId } } } : {}) },
      orderBy: { scheduledAt: 'asc' },
      include: { targets: { include: { account: { select: { displayName: true, platform: true } } }, orderBy: { id: 'asc' } } },
    }),
    // vídeos em criação com postagem automática ligada e ainda sem agendamento
    prisma.videoProject.findMany({
      where: { workspaceId, publishMode: { not: 'NONE' }, publicationIds: { isEmpty: true }, status: { in: ['QUEUED', 'PLANNING', 'GENERATING', 'RENDERING'] }, ...(accountId ? { accountId } : {}) },
      orderBy: { createdAt: 'asc' },
      select: { id: true, selectedTitle: true, prompt: true, publishMode: true, publishTime: true, publishAt: true, status: true, step: true, account: { select: { displayName: true } }, group: { select: { name: true } } },
    }),
  ]);
  const items: CalendarItem[] = pubs.map((p) => ({
    id: p.id, at: p.scheduledAt!, title: p.title || 'Sem título', status: p.status, kind: p.kind, auto: p.autoScheduled,
    accounts: p.targets.filter((t) => t.status !== 'CANCELLED' || p.status === 'CANCELLED').map((t) => ({ name: t.account.displayName, platform: t.account.platform, status: t.status })),
  }));
  return { items, upcoming };
}

/** Itens agrupados por dia no fuso `tz` ("2026-12-05" → itens). */
export function groupByDay(items: CalendarItem[], tz: string): Map<string, CalendarItem[]> {
  const m = new Map<string, CalendarItem[]>();
  for (const it of items) {
    const k = dayKey(it.at, tz);
    m.set(k, [...(m.get(k) ?? []), it]);
  }
  return m;
}

/** Dias (no fuso `tz`) dos próximos `days` sem nenhuma postagem ativa, por conta: "buracos" na agenda. */
export async function emptyDays(workspaceId: string, days: number, tz: string, now = new Date()) {
  const accounts = await prisma.socialAccount.findMany({ where: { workspaceId, isActive: true, connectionStatus: 'CONNECTED' }, select: { id: true, displayName: true, platform: true }, orderBy: { displayName: 'asc' } });
  const end = new Date(now.getTime() + (days + 1) * 86_400_000);
  const targets = await prisma.publicationTarget.findMany({
    where: { socialAccountId: { in: accounts.map((a) => a.id) }, kind: 'POST', status: { in: BLOCKING }, scheduledAt: { gte: new Date(now.getTime() - 86_400_000), lt: end } },
    select: { socialAccountId: true, scheduledAt: true },
  });
  const keys = Array.from({ length: days }, (_, i) => dayKey(new Date(now.getTime() + (i + 1) * 86_400_000), tz)); // a partir de amanhã
  return accounts.map((a) => {
    const busy = new Set(targets.filter((t) => t.socialAccountId === a.id).map((t) => dayKey(t.scheduledAt!, tz)));
    return { ...a, empty: keys.filter((k) => !busy.has(k)) };
  }).filter((a) => a.empty.length > 0);
}
