import Link from 'next/link';
import { Flash, type Search } from '@/components/Flash';
import { LANGUAGES } from '@/server/ai/language';
import { UserError } from '@/server/errors';
import { findFastChannels, getNicheReport, listNicheReports, type FastChannel } from '@/server/studio/niche';
import { getWorkspace } from '@/server/workspace';
import { researchAction } from './actions';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

const n = (v: number) => new Intl.NumberFormat('pt-BR').format(v);

export default async function NichePage({ searchParams }: { searchParams: Search }) {
  const q = await searchParams;
  const ws = await getWorkspace();
  const [report, past] = await Promise.all([q.report ? getNicheReport(ws.id, q.report) : null, listNicheReports(ws.id)]);
  const key = process.env.YOUTUBE_API_KEY ?? '';
  let fast: FastChannel[] | null = null;
  let fastError = '';
  if (q.fast && key) {
    const lang = q.lang && LANGUAGES.some((l) => l.code === q.lang) ? q.lang : 'pt-BR';
    const region = ({ 'pt-BR': 'BR', en: 'US', es: 'ES' } as Record<string, string>)[lang];
    try { fast = await findFastChannels(q.fast.slice(0, 120), { key, maxAgeDays: Number(q.days) || 60, lang: lang.split('-')[0], region }); } catch (e) { fastError = e instanceof UserError ? e.message : 'Falha ao consultar o YouTube.'; }
  }
  const VERDICT = { bateu: ['provavelmente bateu', 'ok'], 'provável': ['pode ter batido', 'warn'], 'inscritos-ok': ['1.000 inscritos, horas incertas', 'warn'], abaixo: ['ainda não bateu', 'off'] } as const;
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

      <div className="card stack" style={{ marginTop: 14 }}>
        <h3>Canais que cresceram rápido</h3>
        <p className="dim" style={{ fontSize: 13 }}>Busca canais <b>criados há poucos dias</b> que já têm inscritos no tema. O YouTube não divulga horas assistidas nem o dia em que o canal bateu 1.000 inscritos: o que é provado é a idade do canal e os inscritos de hoje; as horas são uma <b>estimativa em faixa</b> (views × duração × retenção de 25% a 50%) e incluem Shorts, que não contam para as 4.000 h.</p>
        {!key ? <p style={{ color: 'var(--warn)', fontSize: 13 }}>Precisa da variável <code>YOUTUBE_API_KEY</code> no ambiente.</p> : (
          <form method="get" className="row">
            <label>Busca / tema<input name="fast" required defaultValue={q.fast ?? ''} placeholder="ex.: pay off debt on low income" /></label>
            <label>Idioma<select name="lang" defaultValue={q.lang ?? 'pt-BR'}>{LANGUAGES.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}</select></label>
            <label>Criado há até<select name="days" defaultValue={q.days ?? '60'}><option value="30">30 dias</option><option value="60">60 dias (2 meses)</option><option value="90">90 dias</option></select></label>
            <div><button>Buscar canais</button></div>
          </form>
        )}
        {fastError && <p style={{ color: 'var(--err)' }}>{fastError}</p>}
        {fast && (fast.length === 0 ? <p className="dim">Nenhum canal novo com inscritos relevantes nessa busca e janela. Isso é comum: tente outra frase ou 90 dias. Usa cota da API (~100 unidades por busca).</p> : (
          <table><thead><tr><th>Canal</th><th>Criado</th><th>Inscritos</th><th>Horas (est.)</th><th>Resultado</th></tr></thead><tbody>
            {fast.map((c) => <tr key={c.id}>
              <td><a href={`https://www.youtube.com/channel/${c.id}`} target="_blank" rel="noreferrer">{c.title}</a><div className="dim" style={{ fontSize: 11 }}>{c.videos} vídeos · {n(c.totalViews)} views</div></td>
              <td>{c.createdAt}<div className="dim" style={{ fontSize: 11 }}>há {c.ageDays} dias</div></td>
              <td>{n(c.subs)}</td><td>{n(c.estHoursLow)} – {n(c.estHoursHigh)}</td>
              <td><span className={`badge ${VERDICT[c.verdict][1]}`}>{VERDICT[c.verdict][0]}</span><div className="dim" style={{ fontSize: 11 }}>{c.note}</div></td>
            </tr>)}
          </tbody></table>
        ))}
      </div>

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
