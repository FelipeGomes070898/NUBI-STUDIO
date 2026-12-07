import Link from 'next/link';
import { Flash, type Search } from '@/components/Flash';
import { PLATFORM_LABEL } from '@/lib/labels';
import { prisma } from '@social-manager/db';
import { DEFAULT_POST_TIME, lockMinutes } from '@/server/publishing/auto';
import { emptyDays, getCalendar, groupByDay } from '@/server/publishing/manage';
import { dayKey, DEFAULT_TIMEZONE, zonedToUtc } from '@/server/publishing/time';
import { getWorkspace } from '@/server/workspace';

export const dynamic = 'force-dynamic';

const TZ = DEFAULT_TIMEZONE;
const TONE = { PUBLISHED: 'ok', FAILED: 'err', PUBLISHING: 'warn', SCHEDULED: 'warn', QUEUED: 'warn', CANCELLED: 'off', DRAFT: 'off', RETRY_SCHEDULED: 'warn', READY_FOR_APPROVAL: 'off', APPROVED: 'off' } as const;
const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const WEEK = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

const pad = (n: number) => String(n).padStart(2, '0');
const keyOf = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const clock = (d: Date) => new Intl.DateTimeFormat('pt-BR', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }).format(d);
const short = (k: string) => `${k.slice(8, 10)}/${k.slice(5, 7)}`;

export default async function CalendarPage({ searchParams }: { searchParams: Search }) {
  const q = await searchParams;
  const ws = await getWorkspace();
  const now = new Date();
  const today = dayKey(now, TZ);
  const m = /^(\d{4})-(\d{2})$/.exec(String(q.m ?? ''));
  const year = m ? Number(m[1]) : Number(today.slice(0, 4));
  const month = m ? Number(m[2]) : Number(today.slice(5, 7));
  const first = new Date(Date.UTC(year, month - 1, 1));
  const gridStart = new Date(first.getTime() - first.getUTCDay() * 86_400_000);
  const last = new Date(Date.UTC(year, month, 0));
  const weeks = Math.ceil((first.getUTCDay() + last.getUTCDate()) / 7);
  const days = Array.from({ length: weeks * 7 }, (_, i) => new Date(gridStart.getTime() + i * 86_400_000));
  const from = zonedToUtc(`${keyOf(days[0]!)}T00:00`, TZ);
  const to = zonedToUtc(`${keyOf(new Date(days[days.length - 1]!.getTime() + 86_400_000))}T00:00`, TZ);
  const prev = keyOf(new Date(Date.UTC(year, month - 2, 1))).slice(0, 7);
  const next = keyOf(new Date(Date.UTC(year, month, 1))).slice(0, 7);
  const acc = typeof q.acc === 'string' && q.acc ? q.acc : undefined;

  const [accounts, cal, gaps] = await Promise.all([
    prisma.socialAccount.findMany({ where: { workspaceId: ws.id, isActive: true }, orderBy: { displayName: 'asc' }, select: { id: true, displayName: true, platform: true } }),
    getCalendar(ws.id, from, to, acc),
    emptyDays(ws.id, 7, TZ, now),
  ]);
  const byDay = groupByDay(cal.items, TZ);
  const keep = (extra: Record<string, string>) => `/calendar?${new URLSearchParams({ ...(acc ? { acc } : {}), ...extra }).toString()}`;

  return (
    <>
      <div className="pageHead">
        <div>
          <h1>Calendário</h1>
          <p>Tudo que está agendado e publicado, por dia. Os vídeos do Estúdio entram aqui sozinhos quando ficam prontos (dia seguinte às {DEFAULT_POST_TIME} por padrão). Clique em um item para mudar o horário e os textos, até {lockMinutes()} min antes de sair.</p>
        </div>
        <Link className="btn" href="/publications/new">＋ Nova publicação</Link>
      </div>
      <Flash ok={q.ok} error={q.error} />

      <div className="row" style={{ alignItems: 'center', marginBottom: 12 }}>
        <div className="noflex" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <Link className="btn secondary small" href={keep({ m: prev })}>←</Link>
          <strong style={{ minWidth: 150, textAlign: 'center' }}>{MONTHS[month - 1]} de {year}</strong>
          <Link className="btn secondary small" href={keep({ m: next })}>→</Link>
          <Link className="btn secondary small" href={keep({})}>hoje</Link>
        </div>
        <form action="/calendar" className="noflex" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <input type="hidden" name="m" value={`${year}-${pad(month)}`} />
          <select name="acc" defaultValue={acc ?? ''} aria-label="Filtrar por perfil ou canal">
            <option value="">Todos os perfis e canais</option>
            {accounts.map((a) => <option key={a.id} value={a.id}>{a.displayName} · {PLATFORM_LABEL[a.platform]}</option>)}
          </select>
          <button className="secondary small" style={{ whiteSpace: 'nowrap' }}>Filtrar</button>
        </form>
      </div>

      <div className="calHead">{WEEK.map((w) => <div key={w}>{w}</div>)}</div>
      <div className="calGrid">
        {days.map((d) => {
          const k = keyOf(d);
          const items = byDay.get(k) ?? [];
          const cls = ['calDay', d.getUTCMonth() !== month - 1 ? 'out' : '', k === today ? 'today' : '', k < today ? 'past' : '', items.length === 0 ? 'empty' : ''].join(' ');
          return (
            <div className={cls} key={k}>
              <span className="calNum">{k === today ? 'hoje · ' : `${WEEK[d.getUTCDay()]} `}{d.getUTCDate()}</span>
              {items.map((it) => (
                <Link key={it.id} href={`/publications/${it.id}`} className={`calChip ${TONE[it.status]}`} title={`${it.title} · ${it.accounts.map((a) => a.name).join(', ')}`}>
                  {clock(it.at)} {it.kind === 'STORY' ? '[story] ' : ''}{it.auto ? '⚡ ' : ''}{it.title} · {it.accounts.map((a) => a.name).join(', ')}
                </Link>
              ))}
            </div>
          );
        })}
      </div>
      {cal.items.length === 0 && <p className="dim" style={{ fontSize: 13, marginTop: 8 }}>Nada agendado neste mês{acc ? ' para este perfil' : ''}.</p>}
      <p className="footnote">⚡ = agendado sozinho pelo Estúdio. Horários no fuso {TZ}. Verde = publicado · amarelo = agendado · vermelho = falhou · cinza = cancelado.</p>

      <div className="grid g2" style={{ marginTop: 14 }}>
        <div className="card">
          <h3>Vídeos em criação que vão para a agenda</h3>
          {cal.upcoming.length === 0 ? <p className="dim" style={{ fontSize: 13 }}>Nenhum no momento.</p> : (
            <ul style={{ margin: '8px 0 0', paddingLeft: 18, fontSize: 13 }}>
              {cal.upcoming.map((u) => (
                <li key={u.id}><Link href={`/studio/${u.id}`}>{u.selectedTitle ?? u.prompt.slice(0, 50)}</Link> <span className="dim">· {u.account?.displayName ?? u.group?.name} · {u.step ?? u.status} · {u.publishMode === 'AT' && u.publishAt ? `no dia ${new Intl.DateTimeFormat('pt-BR', { timeZone: TZ, dateStyle: 'short', timeStyle: 'short' }).format(u.publishAt)}` : `dia seguinte às ${u.publishTime}`}</span></li>
              ))}
            </ul>
          )}
        </div>
        <div className="card">
          <h3>Dias sem postagem (próximos 7 dias)</h3>
          {accounts.length === 0 ? <p className="dim" style={{ fontSize: 13 }}>Nenhum perfil conectado ainda: conecte em <Link href="/accounts">Contas sociais</Link>.</p> : gaps.length === 0 ? <p className="dim" style={{ fontSize: 13 }}>Todos os perfis conectados têm postagem em todos os dias.</p> : (
            <ul style={{ margin: '8px 0 0', paddingLeft: 18, fontSize: 13 }}>
              {gaps.map((g) => <li key={g.id}><strong>{g.displayName}</strong> <span className="dim">· {PLATFORM_LABEL[g.platform]}:</span> {g.empty.map(short).join(', ')}</li>)}
            </ul>
          )}
          <small className="dim">Crie vídeos no <Link href="/studio">Estúdio</Link> para preencher.</small>
        </div>
      </div>
    </>
  );
}
