import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ConfirmButton } from '@/components/ConfirmButton';
import { Flash, type Search } from '@/components/Flash';
import { LocalTime } from '@/components/LocalTime';
import { PLATFORM_ICON, PLATFORM_LABEL } from '@/lib/labels';
import { editWindow, getPublication } from '@/server/publishing/manage';
import { getWorkspace } from '@/server/workspace';
import { cancelPublicationAction, updatePublicationAction } from '../actions';
import { WhenField } from './EditFields';

export const dynamic = 'force-dynamic';

const TONE = { PUBLISHED: 'ok', FAILED: 'err', PUBLISHING: 'warn', SCHEDULED: 'warn', QUEUED: 'warn', CANCELLED: 'off', DRAFT: 'off', RETRY_SCHEDULED: 'warn', READY_FOR_APPROVAL: 'off', APPROVED: 'off' } as const;
const LABEL: Record<string, string> = { PUBLISHED: 'publicado', FAILED: 'falhou', PUBLISHING: 'publicando…', SCHEDULED: 'agendado', QUEUED: 'na fila', CANCELLED: 'cancelado', DRAFT: 'rascunho', RETRY_SCHEDULED: 'nova tentativa', READY_FOR_APPROVAL: 'aguardando', APPROVED: 'aprovado' };

export default async function PublicationPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Search }) {
  const [{ id }, q] = await Promise.all([params, searchParams]);
  const ws = await getWorkspace();
  const p = await getPublication(ws.id, id);
  if (!p) notFound();
  const live = p.targets.filter((t) => t.status !== 'CANCELLED');
  const editable = p.status === 'SCHEDULED' && live.length > 0 && live.every((t) => t.status === 'SCHEDULED');
  const win = editWindow(p.scheduledAt);
  const canEdit = editable && win.open;

  return (
    <>
      <div className="pageHead">
        <div>
          <p style={{ margin: 0 }}><Link href="/calendar">← Calendário</Link> · <Link href="/publications">Publicações</Link></p>
          <h1>{p.title || p.media?.name || 'Sem título'} <span className={`badge ${TONE[p.status]}`} style={{ verticalAlign: 'middle' }}>{LABEL[p.status]}</span> {p.autoScheduled && <span className="badge" style={{ verticalAlign: 'middle' }}>⚡ agendado pelo Estúdio</span>}</h1>
          <p>Sai em <strong><LocalTime iso={p.scheduledAt?.toISOString()} /></strong>{p.kind === 'STORY' ? ' · story' : ''}{p.videoProjectId && <> · <Link href={`/studio/${p.videoProjectId}`}>ver o vídeo no Estúdio</Link></>}</p>
        </div>
      </div>
      <Flash ok={q.ok} error={q.error} />

      {editable && !canEdit && <div className="flash flashErr">Travada: {win.minutesLeft !== null && win.minutesLeft >= 0 ? `faltam ${win.minutesLeft} min para sair` : 'já passou do horário'} e as mudanças fecham {win.lock} min antes. Você ainda pode cancelar.</div>}
      {!editable && <div className="flash">Esta publicação não está mais agendada, então os textos e o horário não podem ser mudados aqui.</div>}

      <div className="grid g2" style={{ marginTop: 10 }}>
        <form action={updatePublicationAction} className="card stack">
          <input type="hidden" name="entityId" value={p.id} />
          <h3>Horário e textos</h3>
          {p.scheduledAt && <WhenField iso={p.scheduledAt.toISOString()} disabled={!canEdit} />}
          <label>Título<input name="title" defaultValue={p.title ?? ''} maxLength={100} disabled={!canEdit} /></label>
          <label>Descrição / legenda<textarea name="body" defaultValue={p.body ?? ''} maxLength={4000} style={{ minHeight: 140 }} disabled={!canEdit} /></label>
          <label>Tags (separadas por vírgula; YouTube)<input name="tags" defaultValue={p.tags.join(', ')} disabled={!canEdit} /></label>
          <label className="inline"><input type="checkbox" name="ignoreGap" disabled={!canEdit} /> Ignorar o intervalo mínimo entre publicações da mesma conta</label>
          {canEdit && <div><button>Salvar</button></div>}
        </form>

        <div className="card">
          <h3>Onde vai sair</h3>
          <table>
            <thead><tr><th>Conta</th><th>Status</th></tr></thead>
            <tbody>
              {p.targets.map((t) => (
                <tr key={t.id}>
                  <td><span className="badge">{PLATFORM_ICON[t.account.platform]} {PLATFORM_LABEL[t.account.platform]}</span> {t.account.displayName}</td>
                  <td>
                    <span className={`badge ${TONE[t.status]}`}>{LABEL[t.status]}</span>
                    {t.externalUrl && <> <a href={t.externalUrl} target="_blank" rel="noreferrer noopener">abrir ↗</a></>}
                    {t.lastError && <div style={{ fontSize: 12, marginTop: 4, color: 'var(--err)' }}>{t.lastError}</div>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {p.media?.url && <video controls preload="none" src={p.media.url} style={{ maxWidth: p.media.format === 'VERTICAL_9_16' ? 220 : 380, width: '100%', borderRadius: 10, marginTop: 12, background: '#000' }} />}
          {editable && (
            <form action={cancelPublicationAction} style={{ marginTop: 12 }}>
              <input type="hidden" name="entityId" value={p.id} />
              <ConfirmButton className="danger small" message="Cancelar esta publicação? O vídeo continua salvo e você pode agendar de novo.">Cancelar a publicação</ConfirmButton>
            </form>
          )}
        </div>
      </div>
    </>
  );
}
