import Link from "next/link";
import { remodelForChannel, lastReport, scheduleDate } from "@/lib/remodel";
import { reviewAction } from "@/app/(app)/discover/actions";

/** Plano de monetização/cronograma (quando o canal veio de uma remodelagem) + análise de desempenho por IA com dados reais. */
export default function PlanPanel({ userId, channelId }: { userId: string; channelId: string }) {
  const r = remodelForChannel(userId, channelId); if (!r || !r.start_date) return null;
  const rep = lastReport(userId, channelId); const today = new Date().toISOString().slice(0, 10);
  const next = r.plan.schedule.filter((i) => scheduleDate(r.start_date!, i.day) >= today).slice(0, 5);
  const color = { on_track: "text-ok", behind: "text-warn", insufficient_data: "text-muted" } as const;
  return (<section className="card space-y-3 border-accent/40"><div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-medium">Plano de 30 dias e monetização</h2><Link className="text-sm text-accent2" href={`/discover/${r.id}`}>Ver plano completo →</Link></div>
    <p className="text-xs text-muted">Início: {r.start_date.split("-").reverse().join("/")} · {r.plan.cadence}. Ideia remodelada a partir de dados públicos; sem garantia de monetização.</p>
    <div><h3 className="mb-1 text-sm font-medium">Próximos vídeos do cronograma</h3>{next.length ? <ul className="space-y-1 text-sm">{next.map((i, k) => <li key={k}>{scheduleDate(r.start_date!, i.day).split("-").reverse().join("/")} · {i.format === "short" ? "Short" : "Longo"} · <Link className="text-accent2" href={`/channels/${channelId}/videos/new?topic=${encodeURIComponent(i.title)}${i.format === "short" ? "&preset=didyouknow" : ""}`}>{i.title}</Link></li>)}</ul> : <p className="text-sm text-muted">Cronograma concluído.</p>}</div>
    <form action={reviewAction} className="space-y-2"><input type="hidden" name="channelId" value={channelId} /><button className="btn">Analisar desempenho com IA</button><span className="ml-2 text-xs text-muted">usa as métricas reais já atualizadas do canal; sem elas, informa que não há dados.</span></form>
    {rep && (<div className="rounded-lg border border-line p-3 text-sm space-y-2"><div><b className={color[rep.verdict]}>{{ on_track: "No caminho", behind: "Atrasado", insufficient_data: "Dados insuficientes" }[rep.verdict]}</b> <span className="text-xs text-muted">· {new Date(rep.at).toLocaleString("pt-BR")}</span></div><p>{rep.summary}</p>
      {([["Acertos", rep.wins], ["Problemas", rep.problems], ["Ajustes sugeridos", rep.adjustments], ["Próximas ações", rep.nextActions]] as const).map(([t, l]) => l?.length ? <div key={t}><div className="text-xs font-medium uppercase text-muted">{t}</div><ul className="ml-4 list-disc text-xs text-muted">{l.map((x, i) => <li key={i}>{x}</li>)}</ul></div> : null)}</div>)}</section>);
}
