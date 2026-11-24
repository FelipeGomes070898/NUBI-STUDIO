import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
export default async function Calendar() {
  const u = await requireUser();
  const rows = db().prepare("SELECT v.topic,v.status,v.publish_at,c.name FROM videos v JOIN channels c ON c.id=v.channel_id WHERE c.user_id=? AND v.publish_at IS NOT NULL ORDER BY v.publish_at").all(u.id) as { topic: string; status: string; publish_at: string; name: string | null }[];
  return (<div><h1 className="mb-2 text-2xl font-semibold">Calendário de publicações</h1>
    <p className="mb-4 text-sm text-muted">Agendamento via API (privado + publishAt) chega no Estágio 7. Nada é publicado automaticamente.</p>
    <div className="space-y-2">{rows.map((r, i) => <div key={i} className="card text-sm">{new Date(r.publish_at).toLocaleString("pt-BR")} — {r.topic} <span className="text-muted">({r.name}, {r.status})</span></div>)}{!rows.length && <div className="card text-sm text-muted">Nenhum vídeo agendado.</div>}</div></div>);
}
