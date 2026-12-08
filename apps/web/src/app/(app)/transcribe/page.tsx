import Link from 'next/link';
import { prisma } from '@social-manager/db';
import { Flash, type Search } from '@/components/Flash';
import { LocalTime } from '@/components/LocalTime';
import { LANGUAGES } from '@/server/ai/language';
import { getTranscription, listTranscriptions } from '@/server/transcribe/service';
import { srtTime } from '@/server/transcribe/srt';
import { getWorkspace } from '@/server/workspace';
import { captionsAction } from './actions';
import { UploadForm } from './UploadForm';

export const dynamic = 'force-dynamic';
export const maxDuration = 300; // a transcrição roda dentro da ação

export default async function TranscribePage({ searchParams }: { searchParams: Search }) {
  const q = await searchParams;
  const ws = await getWorkspace();
  const [list, cur, channels] = await Promise.all([
    listTranscriptions(ws.id),
    q.t ? getTranscription(ws.id, q.t) : null,
    prisma.socialAccount.findMany({ where: { workspaceId: ws.id, platform: 'YOUTUBE', connectionStatus: 'CONNECTED' }, select: { id: true, displayName: true, scopes: true }, orderBy: { displayName: 'asc' } }),
  ]);
  const segs = (cur?.segments as Array<{ start: number; end: number; text: string }> | null) ?? [];
  return (
    <>
      <div className="pageHead"><div><h1>Transcrição</h1>
        <p>Transforme vídeo ou áudio em texto e legenda. Há dois caminhos: enviar o arquivo, ou importar as legendas oficiais de um vídeo do <b>seu</b> canal. Baixar vídeos de terceiros do YouTube não é feito aqui (viola os Termos do YouTube).</p></div></div>
      <Flash ok={q.ok} error={q.error} />
      <UploadForm />
      <form action={captionsAction} className="card stack" style={{ marginTop: 14 }}>
        <h3>Legendas de um vídeo do seu canal</h3>
        {channels.length === 0 ? <p className="dim" style={{ fontSize: 13 }}>Conecte um canal do YouTube em <Link href="/accounts">Contas sociais</Link>.</p> : (<>
          <p className="dim" style={{ fontSize: 13 }}>Usa a API oficial; só funciona para vídeos do canal escolhido. Canais conectados antes desta versão precisam ser <b>reconectados</b> (nova permissão de legendas).</p>
          <div className="row">
            <label>Canal<select name="accountId">{channels.map((c) => <option key={c.id} value={c.id}>{c.displayName}{c.scopes.some((s) => s.endsWith('force-ssl')) ? '' : ' (reconectar)'}</option>)}</select></label>
            <label>Link ou ID do vídeo<input name="video" required placeholder="https://youtu.be/…" /></label>
            <label>Idioma da legenda<select name="language" defaultValue=""><option value="">Qualquer</option>{LANGUAGES.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}</select></label>
          </div>
          <div><button className="secondary small">Importar legendas</button></div></>)}
      </form>

      {cur && (
        <div className="card stack" style={{ marginTop: 14 }}>
          <h3>{cur.title} <span className={`badge ${cur.status === 'DONE' ? 'ok' : cur.status === 'FAILED' ? 'err' : 'warn'}`}>{cur.status === 'DONE' ? 'pronta' : cur.status === 'FAILED' ? 'falhou' : 'em andamento'}</span></h3>
          <p className="dim" style={{ fontSize: 12 }}>{cur.model} · {cur.language ?? 'idioma não detectado'}{cur.durationSec ? ` · ${Math.round(cur.durationSec / 60)} min` : ''}{cur.costUsd ? ` · custo estimado US$ ${cur.costUsd.toFixed(4)}` : ''}</p>
          {cur.error && <p style={{ color: 'var(--err)' }}>{cur.error}</p>}
          {cur.status === 'DONE' && <>
            <div><a className="btn secondary small" href={`/api/transcriptions/${cur.id}`}>Baixar .txt</a> <a className="btn secondary small" href={`/api/transcriptions/${cur.id}?format=srt`}>Baixar legenda .srt</a></div>
            <div style={{ maxHeight: 420, overflow: 'auto', fontSize: 13 }}>{segs.length ? segs.map((s, i) => <p key={i} style={{ margin: '2px 0' }}><code>{srtTime(s.start).slice(0, 8)}</code> {s.text}</p>) : <p>{cur.text}</p>}</div></>}
        </div>
      )}

      <div className="card" style={{ marginTop: 14, padding: 0 }}>
        {list.length === 0 ? <div className="empty">Nenhuma transcrição ainda.</div> : (
          <table><thead><tr><th>Título</th><th>Origem</th><th>Status</th><th>Quando</th></tr></thead><tbody>
            {list.map((t) => <tr key={t.id}><td><Link href={`/transcribe?t=${t.id}`}>{t.title}</Link></td><td>{t.source === 'youtube' ? 'legendas do canal' : 'arquivo enviado'}</td><td><span className={`badge ${t.status === 'DONE' ? 'ok' : t.status === 'FAILED' ? 'err' : 'warn'}`}>{t.status === 'DONE' ? 'pronta' : t.status === 'FAILED' ? 'falhou' : 'em andamento'}</span></td><td><LocalTime iso={t.createdAt.toISOString()} /></td></tr>)}
          </tbody></table>
        )}
      </div>
    </>
  );
}
