import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ConfirmButton } from '@/components/ConfirmButton';
import { Flash, type Search } from '@/components/Flash';
import { LocalTime } from '@/components/LocalTime';
import { LANGUAGES } from '@/server/ai/language';
import { UserError } from '@/server/errors';
import { discoverVideos, getPrep, readinessReport } from '@/server/warmup/prep';
import { CHECKLIST, STAGES } from '@/server/warmup/checklist';
import { getWorkspace } from '@/server/workspace';
import { planAction, profileAction, refreshAction, researchAction, toggleItemAction, videoAction } from '../actions';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;
const n = (v: number) => new Intl.NumberFormat('pt-BR').format(v);
const STATUS = { NOT_STARTED: ['não iniciado', 'off'], IN_PROGRESS: ['em preparação', 'warn'], READY: ['pronto para publicar', 'ok'] } as const;

export default async function ChannelWarmupPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Search }) {
  const [{ id }, q] = await Promise.all([params, searchParams]);
  const ws = await getWorkspace();
  const d = await getPrep(ws.id, id).catch((e) => { if (e instanceof UserError) return null; throw e; });
  if (!d) notFound();
  const { prep, plan, snapshot: snap } = d;
  const report = await readinessReport(ws.id, id);
  const [label, tone] = STATUS[d.status];
  let found: Awaited<ReturnType<typeof discoverVideos>> | null = null;
  let findError = '';
  if (q.discover) { try { found = await discoverVideos(q.discover, prep.language); } catch (e) { findError = e instanceof UserError ? e.message : 'Falha ao consultar o YouTube.'; } }
  const done = new Set(prep.items.filter((i) => i.done).map((i) => i.key));

  return (
    <>
      <div className="pageHead"><div>
        <h1>{prep.account.displayName} <span className={`badge ${tone}`}>{label}</span></h1>
        <p>Cadastrado em <LocalTime iso={prep.createdAt.toISOString()} />{prep.channelCreatedAt && <> · canal criado em {prep.channelCreatedAt.toISOString().slice(0, 10)}</>} · {prep.isNewChannel ? 'canal novo' : 'canal com histórico'}</p></div>
        <Link className="btn secondary noflex" href="/warmup">← Canais</Link></div>
      <Flash ok={q.ok} error={q.error} />

      <div className="grid g4">
        <div className="stat"><small>Progresso</small><strong>{d.percent}%</strong></div>
        <div className="stat"><small>Etapas completas</small><strong>{d.byStage.filter((s) => s.complete).length}/5</strong></div>
        <div className="stat"><small>Vídeos preparados</small><strong>{d.videos.length}</strong></div>
        <div className="stat"><small>Plano editorial</small><strong style={{ fontSize: 15 }}>{plan ? 'gerado' : 'pendente'}</strong></div>
      </div>

      <form action={profileAction} className="card stack" style={{ marginTop: 14 }}>
        <input type="hidden" name="id" value={id} /><h3>Perfil do canal</h3>
        <div className="row">
          <label>Nicho<input name="niche" defaultValue={prep.niche} maxLength={200} placeholder="ex.: dívidas para quem ganha pouco" /></label>
          <label>Idioma<select name="language" defaultValue={prep.language}>{LANGUAGES.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}</select></label>
        </div>
        <div className="row"><label>Público-alvo<input name="audience" defaultValue={prep.audience} maxLength={200} /></label><label>Tipo de conteúdo<input name="contentType" defaultValue={prep.contentType} maxLength={120} placeholder="ex.: vídeos explicativos de 8 a 12 min" /></label></div>
        <div><button className="secondary small">Salvar perfil</button></div>
      </form>

      <div className="card stack" style={{ marginTop: 14 }}>
        <h3>Etapas da preparação</h3>
        <form action={refreshAction}><input type="hidden" name="id" value={id} /><button className="secondary small">↻ Verificar canal agora (API do YouTube)</button>{prep.snapshotAt && <small className="dim"> última leitura <LocalTime iso={prep.snapshotAt.toISOString()} /></small>}</form>
        {snap && <p className="dim" style={{ fontSize: 12 }}>Lido do YouTube: “{snap.title}” · {snap.videoCount} vídeos · {snap.subscriberCount === null ? 'inscritos ocultos' : `${n(snap.subscriberCount)} inscritos`} · {snap.playlists} playlist(s) · país {snap.country ?? '—'}</p>}
        {d.byStage.map((s) => (
          <div key={s.stage}>
            <h4 style={{ margin: '10px 0 4px' }}>Etapa {s.stage} — {STAGES[s.stage]} <small className="dim">({s.done}/{s.total})</small></h4>
            {CHECKLIST.filter((c) => c.stage === s.stage).map((c) => {
              const ok = done.has(c.key);
              return <div key={c.key} style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '4px 0', fontSize: 13 }}>
                <span className={`badge ${ok ? 'ok' : 'off'}`}>{ok ? '✓' : '·'}</span>
                <span style={{ flex: 1 }}>{c.label}<div className="dim" style={{ fontSize: 11 }}>{c.auto ? 'verificado pela API' : c.help}{c.auto && !ok ? ` — ${c.help}` : ''}</div></span>
                {!c.auto && <form action={toggleItemAction}><input type="hidden" name="id" value={id} /><input type="hidden" name="key" value={c.key} /><input type="hidden" name="done" value={ok ? '0' : '1'} /><button className="secondary small">{ok ? 'Desmarcar' : 'Confirmar'}</button></form>}
              </div>;
            })}
          </div>
        ))}
      </div>

      <div className="grid g2" style={{ marginTop: 14 }}>
        <div className="card stack"><h3>Pesquisa do nicho (IA)</h3>
          <p className="dim" style={{ fontSize: 13 }}>Subnichos, concorrência e títulos para o nicho do canal. {prep.nicheReportId ? <>Já feita: <Link href={`/studio/niche?report=${prep.nicheReportId}`}>ver relatório</Link>.</> : 'Ainda não feita.'}</p>
          <form action={researchAction}><input type="hidden" name="id" value={id} /><ConfirmButton className="secondary small" message="Rodar a pesquisa de nicho? Usa a IA (pode gerar custo).">{prep.nicheReportId ? 'Refazer pesquisa' : 'Pesquisar nicho'}</ConfirmButton></form>
        </div>
        <div className="card stack"><h3>Plano editorial (30 dias)</h3>
          <p className="dim" style={{ fontSize: 13 }}>10 temas com título, miniatura, descrição, palavras-chave, hashtags e calendário.</p>
          <form action={planAction}><input type="hidden" name="id" value={id} /><ConfirmButton className="secondary small" message="Gerar o plano editorial? Usa a IA (pode gerar custo).">{plan ? 'Refazer plano' : 'Gerar plano'}</ConfirmButton></form>
        </div>
      </div>

      {plan && (
        <div className="card stack" style={{ marginTop: 14 }}>
          <h3>Plano dos primeiros 30 dias</h3><p>{plan.strategy}</p>
          <table><thead><tr><th>#</th><th>Título / tema</th><th>Miniatura e metadados</th><th /></tr></thead><tbody>
            {plan.topics.map((t, i) => <tr key={i}><td>{i + 1}</td>
              <td><b>{t.title}</b><div className="dim" style={{ fontSize: 12 }}>{t.theme}</div></td>
              <td style={{ fontSize: 12 }}>🖼 {t.thumbnailIdea}<div className="dim">{t.description}</div><div>{t.keywords.join(', ')} · {t.hashtags.join(' ')}</div></td>
              <td><form action={videoAction}><input type="hidden" name="id" value={id} /><input type="hidden" name="topic" value={i} /><ConfirmButton className="secondary small" message="Criar este vídeo agora para este canal? Consome créditos do plano.">Criar vídeo</ConfirmButton></form></td></tr>)}
          </tbody></table>
          <h4>Calendário inicial</h4>
          <p style={{ fontSize: 13 }}>{[...plan.calendar].sort((a, b) => a.day - b.day).map((c) => `Dia ${c.day}: ${c.title}`).join(' · ')}</p>
        </div>
      )}

      <div className="card stack" style={{ marginTop: 14 }}>
        <h3>Niche Discovery — vídeos para você assistir e analisar</h3>
        <p className="dim" style={{ fontSize: 13 }}>Sugestões de vídeos e canais do nicho para <b>você</b> assistir e estudar (títulos, duração, formatos). O sistema não assiste, curte nem comenta por você.</p>
        <form method="get" className="row"><label>Busca<input name="discover" defaultValue={q.discover ?? prep.niche} /></label><div><button className="secondary small">Descobrir</button></div></form>
        {findError && <p style={{ color: 'var(--warn)' }}>{findError}</p>}
        {found && <ul>{found.top.map((v) => <li key={v.title}>{v.title} — {v.channel} · {n(v.views)} views{v.subs !== null && ` · canal com ${n(v.subs)} inscritos`}</li>)}
          {found.top.length === 0 && <li>Nada encontrado.</li>}</ul>}
      </div>

      <div className="card stack" style={{ marginTop: 14 }}>
        <h3>Relatório de prontidão {report.ready && <span className="badge ok">pronto</span>}</h3>
        {report.pending.length === 0 ? <p>Tudo certo: o canal está tecnicamente pronto para publicar.</p> : <><p>Pendências ({report.pending.length}):</p><ul>{report.pending.map((p) => <li key={p.key}><b>Etapa {p.stage}:</b> {p.label} <span className="dim">— {p.help}</span></li>)}</ul></>}
        {report.warnings.length > 0 && <><p>Recomendações:</p><ul>{report.warnings.map((w) => <li key={w}>{w}</li>)}</ul></>}
        <p className="dim" style={{ fontSize: 12 }}>Este indicador é do próprio sistema (checklist). O YouTube não tem nota de “aquecimento” ou “confiança” de canal.</p>
        {report.ready && <div><Link className="btn noflex" href="/studio">▶ Criar e agendar vídeos</Link> <Link className="btn secondary noflex" href="/calendar">Calendário</Link></div>}
      </div>

      {d.videos.length > 0 && <div className="card" style={{ marginTop: 14 }}><h3>Vídeos deste canal</h3><ul>{d.videos.map((v) => <li key={v.id}><Link href={`/studio/${v.id}`}>{v.selectedTitle ?? v.prompt.slice(0, 70)}</Link> <span className="badge off">{v.status}</span></li>)}</ul></div>}

      <div className="card" style={{ marginTop: 14 }}><h3>Histórico</h3>
        {prep.events.length === 0 ? <p className="dim">Sem eventos.</p> : <ul style={{ fontSize: 13 }}>{prep.events.map((e) => <li key={e.id}><LocalTime iso={e.createdAt.toISOString()} /> — {e.message}{e.actor && <span className="dim"> ({e.actor})</span>}</li>)}</ul>}
      </div>
    </>
  );
}
