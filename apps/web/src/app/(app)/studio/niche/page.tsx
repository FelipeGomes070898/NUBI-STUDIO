import Link from 'next/link';
import { Flash, type Search } from '@/components/Flash';
import { LANGUAGES } from '@/server/ai/language';
import { getNicheReport, listNicheReports } from '@/server/studio/niche';
import { getWorkspace } from '@/server/workspace';
import { researchAction } from './actions';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

const n = (v: number) => new Intl.NumberFormat('pt-BR').format(v);

export default async function NichePage({ searchParams }: { searchParams: Search }) {
  const q = await searchParams;
  const ws = await getWorkspace();
  const [report, past] = await Promise.all([q.report ? getNicheReport(ws.id, q.report) : null, listNicheReports(ws.id)]);
  return (
    <>
      <div className="pageHead"><div><h1>Pesquisa de nicho</h1>
        <p>Informe um nicho e o idioma: a IA propõe subnichos e, com a chave do YouTube (<code>YOUTUBE_API_KEY</code>), o sistema mede concorrência e demanda reais. Sem a chave, os números são estimativas da IA e vêm marcados como tal.</p></div>
        <Link className="btn secondary noflex" href="/studio">← Estúdio</Link></div>
      <Flash ok={q.ok} error={q.error} />
      <form action={researchAction} className="card stack">
        <div className="row">
          <label>Nicho<input name="niche" required minLength={3} maxLength={200} placeholder="ex.: finanças pessoais, animais, história" /></label>
          <label>Idioma do canal<select name="language" defaultValue="pt-BR">{LANGUAGES.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}</select></label>
        </div>
        <label>Objetivo (opcional)<input name="goal" maxLength={300} placeholder="ex.: monetizar rápido com pouca concorrência" /></label>
        <div><button>Pesquisar</button> <small className="dim">Pode levar alguns minutos e usa a IA da Central.</small></div>
      </form>

      {report && (
        <div className="stack" style={{ marginTop: 14 }}>
          <div className="card">
            <h3>Resumo — {report.niche}</h3>
            <p>{report.summary}</p>
            <p style={{ fontSize: 12 }} className="dim">{report.measuredBy === 'youtube' ? 'Concorrência e demanda medidas no YouTube hoje (amostra de 15 vídeos por busca).' : 'Sem chave do YouTube: concorrência e demanda abaixo são ESTIMATIVAS da IA, não medições.'}</p>
            <p><b>Recomendação:</b> {report.recommendation}</p>
          </div>
          {report.subniches.map((s, i) => {
            const m = report.measured.find((x) => x.phrase.toLowerCase() === s.searchPhrase.toLowerCase());
            return (
              <div className="card" key={i}>
                <h3>{i + 1}. {s.name} <span className="badge off">{s.competition}</span></h3>
                <p className="dim" style={{ fontSize: 13 }}>Busca: “{s.searchPhrase}” · Demanda: {s.demand}</p>
                <p>{s.why}</p><p><b>Dor do público:</b> {s.audiencePain}</p>
                {m && <p style={{ fontSize: 12 }}>Medido: concorrência <b>{m.competition}</b> · mediana {n(m.medianViews)} views · maior {n(m.maxViews)} · {m.bigChannels} canal(is) grande(s) · {m.smallWinners} canal(is) pequeno(s) com vídeo ≥5× o tamanho do canal</p>}
                <p className="dim" style={{ fontSize: 12 }}>Copie um título abaixo para a ideia do vídeo no <Link href="/studio">Estúdio de vídeos</Link>.</p><ul>{s.titles.map((t) => <li key={t}>{t}</li>)}</ul>
              </div>
            );
          })}
          <div className="card"><h3>Plano</h3>{report.plan.map((p) => <div key={p.period}><b>{p.period}</b><ul>{p.actions.map((a) => <li key={a}>{a}</li>)}</ul></div>)}</div>
          <div className="card"><h3>Riscos e cuidados</h3><ul>{report.risks.map((r) => <li key={r}>{r}</li>)}</ul></div>
        </div>
      )}
      {past.length > 0 && <p className="footnote">Pesquisas anteriores: {past.map((p) => <Link key={p.id} href={`/studio/niche?report=${p.id}`} style={{ marginRight: 8 }}>{p.createdAt.toLocaleDateString('pt-BR')}</Link>)}</p>}
    </>
  );
}
