import Link from "next/link";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import type { YtStats } from "@/lib/youtube";

export default async function Overview() {
  const u = await requireUser();
  const chs = db().prepare("SELECT id,name,niche,yt_stats_json,(SELECT channel_title FROM youtube_accounts a WHERE a.id=channels.youtube_account_id) AS yt_channel_id FROM channels WHERE user_id=?").all(u.id) as { id: string; name: string | null; niche: string; yt_stats_json: string | null; yt_channel_id: string | null }[];
  const one = (sql: string) => (db().prepare(sql).get(u.id) as { n: number }).n;
  const total = one("SELECT COUNT(*) n FROM videos WHERE channel_id IN (SELECT id FROM channels WHERE user_id=?)");
  const sched = one("SELECT COUNT(*) n FROM videos WHERE status='SCHEDULED' AND channel_id IN (SELECT id FROM channels WHERE user_id=?)");
  const pub = one("SELECT COUNT(*) n FROM videos WHERE status='PUBLISHED' AND channel_id IN (SELECT id FROM channels WHERE user_id=?)");
  const stats = chs.map((c) => (c.yt_stats_json ? (JSON.parse(c.yt_stats_json) as YtStats) : null));
  const sum = (f: (s: YtStats) => number | null) => stats.some((s) => s && f(s) != null) ? stats.reduce((a, s) => a + ((s && f(s)) || 0), 0).toLocaleString("pt-BR") : "—";
  const cost = db().prepare("SELECT COALESCE(SUM(units_in),0) i, COALESCE(SUM(units_out),0) o FROM api_usage WHERE kind='llm' AND user_id=?").get(u.id) as { i: number; o: number };
  const tiles: [string, string][] = [
    ["Canais", String(chs.length)], ["Vídeos planejados", String(total)], ["Agendados", String(sched)], ["Publicados", String(pub)],
    ["Inscritos (YouTube)", sum((s) => s.subscribers)], ["Views (YouTube)", sum((s) => s.views)], ["Horas de exibição 12m", sum((s) => s.watchHours12m)],
    ["Tokens de IA usados", `${(cost.i + cost.o).toLocaleString("pt-BR")}`],
  ];
  return (
    <div>
      <div className="mb-6 flex items-center justify-between"><h1 className="text-2xl font-semibold">Visão geral</h1><Link className="btn" href="/channels/new">Criar novo canal</Link></div>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {tiles.map(([l, v]) => <div key={l} className="card"><div className="text-xs text-muted">{l}</div><div className="mt-1 text-2xl font-semibold">{v}</div></div>)}
      </div>
      <p className="mt-2 text-xs text-muted">“—” = sem dados reais (conecte o canal ao YouTube e atualize as métricas). Nada é estimado.</p>
      <h2 className="mb-3 mt-8 font-medium">Canais</h2>
      {chs.length === 0 ? <div className="card text-sm text-muted">Nenhum canal ainda. Comece em “Criar novo canal”.</div> :
        <div className="grid gap-3 md:grid-cols-2">{chs.map((c) => (
          <Link key={c.id} href={`/channels/${c.id}`} className="card hover:border-accent">
            <div className="font-medium">{c.name ?? "Identidade pendente"}</div><div className="line-clamp-2 text-sm text-muted">{c.niche}</div>
            <div className="mt-2 text-xs">{c.yt_channel_id ? "🟢 YouTube conectado" : "⚪ YouTube não conectado"}</div></Link>))}</div>}
    </div>
  );
}
