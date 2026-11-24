import Link from "next/link";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { rescheduleAction, syncCalendar } from "@/app/actions";
import { Flash } from "@/components/ErrorBox";
import { parseErr } from "@/lib/flash";

type Row = { video_id: string; channel_id: string; topic: string; status: string; publish_at: string | null; yt_video_id: string | null; privacy_actual: string | null; last_error: string | null; last_synced_at: string | null; name: string | null };
const COL: Record<string, string> = { PUBLISHED: "bg-ok/20 text-ok", SCHEDULED: "bg-accent/30 text-white", FAILED: "bg-bad/20 text-bad", UPLOADING: "bg-warn/20 text-warn", PROCESSING: "bg-warn/20 text-warn", PRIVATE: "bg-white/10", UNLISTED: "bg-white/10", DELETED_ON_YOUTUBE: "bg-bad/20 text-bad" };
export default async function Calendar({ searchParams }: { searchParams: Promise<{ e?: string; ok?: string; m?: string }> }) {
  const sp = await searchParams; const u = await requireUser();
  const rows = db().prepare("SELECT p.video_id,p.channel_id,v.topic,p.status,p.publish_at,p.yt_video_id,p.privacy_actual,p.last_error,p.last_synced_at,c.name FROM scheduled_posts p JOIN videos v ON v.id=p.video_id JOIN channels c ON c.id=p.channel_id WHERE c.user_id=? ORDER BY COALESCE(p.publish_at,'9999') ").all(u.id) as Row[];
  const drafts = db().prepare("SELECT v.id,v.channel_id,v.topic,v.status,c.name FROM videos v JOIN channels c ON c.id=v.channel_id WHERE c.user_id=? AND v.final_asset_id IS NOT NULL AND v.id NOT IN (SELECT video_id FROM scheduled_posts)").all(u.id) as { id: string; channel_id: string; topic: string; status: string; name: string | null }[];
  const base = sp.m ? new Date(sp.m + "-01T00:00:00") : new Date(); const y = base.getFullYear(), mo = base.getMonth();
  const first = new Date(y, mo, 1), days = new Date(y, mo + 1, 0).getDate(), pad = first.getDay();
  const key = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
  const byDay = new Map<string, Row[]>(); rows.forEach((r) => { if (r.publish_at) { const k = key(new Date(r.publish_at)); byDay.set(k, [...(byDay.get(k) ?? []), r]); } });
  const nav = (d: number) => { const n = new Date(y, mo + d, 1); return `/calendar?m=${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}`; };
  return (<div className="space-y-6"><div className="flex flex-wrap items-center justify-between gap-3"><h1 className="text-2xl font-semibold">Calendário de publicações</h1>
    <form action={syncCalendar}><button className="btn">Sincronizar com o YouTube</button></form></div>
    <Flash e={parseErr(sp.e)} ok={sp.ok} />
    <p className="text-sm text-muted">Estados refletem registros reais de upload e a última sincronização com a API. Nada é publicado sem a sua autorização explícita na tela do vídeo.</p>
    <section className="card"><div className="mb-3 flex items-center justify-between"><Link className="btn-ghost" href={nav(-1)}>←</Link><b>{first.toLocaleDateString("pt-BR", { month: "long", year: "numeric" })}</b><Link className="btn-ghost" href={nav(1)}>→</Link></div>
      <div className="grid grid-cols-7 gap-1 text-xs">{["D", "S", "T", "Q", "Q", "S", "S"].map((d, i) => <div key={i} className="text-center text-muted">{d}</div>)}
        {Array.from({ length: pad }, (_, i) => <div key={"p" + i} />)}
        {Array.from({ length: days }, (_, i) => { const d = new Date(y, mo, i + 1); const list = byDay.get(key(d)) ?? []; return (<div key={i} className="min-h-16 rounded border border-line p-1"><div className="text-muted">{i + 1}</div>{list.map((r) => <div key={r.video_id} className={`mt-0.5 truncate rounded px-1 ${COL[r.status] ?? "bg-white/10"}`} title={r.topic}>{new Date(r.publish_at!).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })} {r.topic}</div>)}</div>); })}</div></section>
    <section className="space-y-2"><h2 className="font-medium">Publicações</h2>
      {rows.map((r) => (<div key={r.video_id} className="card space-y-2 text-sm"><div className="flex flex-wrap items-center gap-2"><Link className="text-accent2" href={`/channels/${r.channel_id}/videos/${r.video_id}`}>{r.topic}</Link><span className="text-muted">({r.name})</span><span className={`badge ${COL[r.status] ?? "bg-white/10"}`}>{r.status}</span>{r.yt_video_id && <span className="text-xs text-muted">ID {r.yt_video_id} · {r.privacy_actual}</span>}</div>
        <div className="text-xs text-muted">{r.publish_at ? `Publicação: ${new Date(r.publish_at).toLocaleString("pt-BR")}` : "Sem data"} · Última sync: {r.last_synced_at ? new Date(r.last_synced_at).toLocaleString("pt-BR") : "nunca"}</div>
        {r.last_error && <div className="text-xs text-warn">{r.last_error}</div>}
        {r.yt_video_id && ["SCHEDULED", "PRIVATE"].includes(r.status) && <form action={rescheduleAction} className="flex flex-wrap items-center gap-2"><input type="hidden" name="videoId" value={r.video_id} /><input type="datetime-local" name="publishAt" className="input w-60" /><button className="btn-ghost">Reagendar</button>{r.status === "SCHEDULED" && <button name="cancel" value="1" className="btn-ghost text-bad">Cancelar agendamento</button>}</form>}</div>))}
      {!rows.length && <div className="card text-sm text-muted">Nenhuma publicação registrada.</div>}</section>
    {!!drafts.length && <section className="space-y-2"><h2 className="font-medium">Rascunhos (renderizados, não enviados)</h2>{drafts.map((d) => <div key={d.id} className="card text-sm"><Link className="text-accent2" href={`/channels/${d.channel_id}/videos/${d.id}`}>{d.topic}</Link> <span className="text-muted">({d.name})</span></div>)}</section>}
  </div>);
}
