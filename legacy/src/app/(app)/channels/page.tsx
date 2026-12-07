import Link from "next/link";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
export default async function Channels() {
  const u = await requireUser();
  const rows = db().prepare("SELECT id,name,niche,language,yt_title FROM channels WHERE user_id=? ORDER BY created_at DESC").all(u.id) as { id: string; name: string | null; niche: string; language: string; yt_title: string | null }[];
  return (<div><div className="mb-6 flex justify-between"><h1 className="text-2xl font-semibold">Meus canais</h1><Link className="btn" href="/channels/new">Criar novo canal</Link></div>
    <div className="space-y-3">{rows.map((c) => <Link key={c.id} href={`/channels/${c.id}`} className="card block hover:border-accent"><b>{c.name ?? "Identidade pendente"}</b> <span className="text-xs text-muted">· {c.language} · {c.yt_title ? `YouTube: ${c.yt_title}` : "não conectado"}</span><div className="text-sm text-muted">{c.niche}</div></Link>)}
    {!rows.length && <div className="card text-sm text-muted">Nenhum canal.</div>}</div></div>);
}
