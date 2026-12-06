import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { getRemodel, scheduleDate } from "@/lib/remodel";
import ActionForm from "@/components/AuthForm";
import { confirmRemodelAction } from "../actions";

export default async function RemodelPage({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireUser(); const r = getRemodel(u.id, (await params).id); if (!r) notFound();
  const { analysis: a, plan: p, source: s } = r; const start = r.start_date ?? new Date().toISOString().slice(0, 10);
  const L = ({ t, items }: { t: string; items: string[] }) => items?.length ? <div><h3 className="mb-1 text-sm font-medium">{t}</h3><ul className="ml-4 list-disc space-y-0.5 text-sm text-muted">{items.map((x, i) => <li key={i}>{x}</li>)}</ul></div> : null;
  return (<div className="max-w-4xl space-y-5"><Link href="/discover" className="text-sm text-muted">← Descobrir</Link>
    <h1 className="text-2xl font-semibold">Remodelagem de “{s.title}”</h1>
    <div className="card text-xs text-warn">Rascunho gerado por IA a partir de <b>dados públicos</b>. Os números do canal de referência são reais (API); as conclusões são <b>hipóteses</b>. Não há garantia de monetização, de crescimento nem de prazo.</div>
    <section className="card space-y-3"><h2 className="font-medium">Por que o canal de referência funciona (hipóteses)</h2><p className="text-sm text-muted">{a.format} · {a.audienceHypothesis}</p><L t="O que parece funcionar" items={a.whatWorks} /><L t="Padrões de gancho" items={a.hookPatterns} /><p className="text-xs text-muted">Cadência observada: {a.cadenceObserved}</p><L t="Riscos" items={a.risks} /></section>
    <section className="card space-y-3 border-ok/30"><h2 className="font-medium">Ideia remodelada (original)</h2><p className="text-sm">{a.remodel.concept}</p><p className="text-sm"><b>Diferencial:</b> {a.remodel.differentiator}</p><L t="Pilares" items={a.remodel.pillars} /><L t="Regras de formato" items={a.remodel.formatRules} /><L t="O que NÃO copiar" items={a.remodel.doNotCopy} />
      <p className="text-xs text-muted">Nome escolhido: <b>{p.chosenName}</b> · alternativas: {p.nameOptions.join(", ")}</p>
      {p.removed && (p.removed.names.length > 0 || p.removed.titles.length > 0) && <p className="text-xs text-muted">Verificação anti-cópia: removidos {p.removed.names.length} nome(s) e {p.removed.titles.length} título(s) parecidos demais com a referência.</p>}</section>
    <section className="card space-y-3"><h2 className="font-medium">Plano de 30 dias</h2><p className="text-sm text-muted">{p.positioning}</p><p className="text-xs text-muted">Cadência: {p.cadence}</p>
      <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="text-left text-xs uppercase text-muted"><th className="pb-1">Data</th><th>Formato</th><th>Título</th><th>Ângulo</th></tr></thead><tbody>{p.schedule.map((i, k) => <tr key={k} className="border-t border-line/50"><td className="py-1 whitespace-nowrap">{scheduleDate(start, i.day).split("-").reverse().join("/")}</td><td>{i.format === "short" ? "Short" : "Longo"}</td><td>{i.title}</td><td className="text-muted">{i.angle}</td></tr>)}</tbody></table></div></section>
    <section className="card space-y-3"><h2 className="font-medium">Monetização</h2><p className="text-sm">{p.monetization.primary}</p>
      <ul className="ml-4 list-disc text-sm text-muted">{p.monetization.weeklyGoals.map((g) => <li key={g.week}>Semana {g.week}: {g.goal}</li>)}</ul><L t="Outras fontes (opcional)" items={p.monetization.additional} />
      <p className="rounded bg-warn/10 p-2 text-xs text-warn">{p.monetization.honestNote} O YPP exige os requisitos oficiais e aprovação do YouTube; atingi-los em 30 dias só ocorre em casos excepcionais — este plano busca <b>acelerar</b>, não garante.</p><L t="KPIs" items={p.kpis.map((k) => `${k.metric}: ${k.target30d} — ${k.why}`)} /><L t="Riscos de política" items={p.risks} /></section>
    <section className="card space-y-2"><h2 className="font-medium">Modelo de roteiro</h2><p className="text-sm text-muted">Gancho: {p.scriptTemplate.hook}</p><L t="Estrutura" items={p.scriptTemplate.structure} /><p className="text-sm text-muted">CTA: {p.scriptTemplate.cta}</p><L t="Checklist de lançamento" items={p.checklist} /></section>
    {r.status === "confirmed" && r.channel_id ? <div className="card text-sm">Canal criado a partir deste plano. <Link className="text-accent2" href={`/channels/${r.channel_id}`}>Abrir canal →</Link></div> :
    <div className="card"><ActionForm action={confirmRemodelAction} submit="Confirmar e criar o canal"><input type="hidden" name="id" value={r.id} />
      <div className="grid gap-3 md:grid-cols-2"><div><label className="label">Início do cronograma</label><input name="start" type="date" defaultValue={start} className="input" /></div><div><label className="label">Idioma</label><select name="language" className="input"><option value="pt-BR">pt-BR</option><option value="en-US">en-US</option></select></div></div>
      <label className="flex items-start gap-2 rounded-lg border border-warn/40 bg-warn/10 p-3 text-sm"><input type="checkbox" name="ack" required className="mt-1" /><span>Confirmo que vou usar a <b>ideia transformada</b>, sem copiar nome, identidade visual, roteiros, títulos ou vídeos do canal de referência, e que entendo que <b>não há garantia de monetização</b>. Vou divulgar o uso de conteúdo sintético quando exigido.</span></label>
      <p className="text-xs text-muted">Cria o projeto do canal com identidade, estratégia e cronograma e tenta gerar a imagem de perfil e a capa (precisa de IA de imagem configurada). Não cria o canal no YouTube (a API não permite) e não produz nem publica vídeos sozinho.</p></ActionForm></div>}</div>);
}
