import { db } from "@/lib/db";
import { verifyPolicy } from "@/app/actions";
export default function Policies() {
  const rows = db().prepare("SELECT * FROM policies ORDER BY name").all() as Record<string, string | null>[];
  return (<div><h1 className="mb-2 text-2xl font-semibold">Central de conformidade</h1>
    <p className="mb-4 text-sm text-muted">Base de políticas com fonte oficial. As políticas mudam: a data de verificação só é preenchida quando você confere a página oficial e confirma. Monitoramento automático contínuo ainda não existe (Estágio 3 parcial).</p>
    <div className="space-y-3">{rows.map((p) => (<div key={p.id} className="card"><div className="flex flex-wrap items-center justify-between gap-2"><b>{p.name}</b>
      <form action={verifyPolicy.bind(null, p.id!)}><button className="btn-ghost">Marcar como verificada hoje</button></form></div>
      <p className="mt-1 text-sm">{p.summary}</p><p className="text-sm text-muted"><b>Afeta:</b> {p.affects} · <b>Requisitos:</b> {p.requirements}</p>
      <p className="mt-1 text-xs"><a className="text-accent2" href={p.source_url!} target="_blank" rel="noreferrer">{p.source_url}</a> · Última verificação: {p.last_verified ? new Date(p.last_verified).toLocaleString("pt-BR") : "nunca"}</p></div>))}</div></div>);
}
