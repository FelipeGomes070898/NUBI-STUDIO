import { db, now, logSystem } from "./db";
import { uid } from "./crypto";
import { AppError, notConfigured } from "./errors";
import { EP, ytJson, type Account } from "./youtube";
import { estimateEligibility, LEVEL_RANK, type Eligibility, type Level } from "./eligibility";

export type Candidate = {
  id: string; title: string; description: string; publishedAt: string; ageDays: number; country: string | null; url: string;
  subs: number | null; hiddenSubs: boolean; views: number; videos: number; viewsPerDay: number; viewsPerVideo: number | null; shortsShare: number | null;
  topVideos: { id: string; title: string; views: number; durationSec: number }[];
  /** Sinais públicos. NÃO confirmam monetização: status de monetização e horas de exibição são privados do dono do canal. */
  signals: string[];
  /** Probabilidade deduzida de já ter atingido os requisitos do YPP (intervalo + suposições explícitas). */
  eligibility: Eligibility;
};
export type SearchParams = { query: string; maxAgeDays: number | null; minSubs: number; region?: string; language?: string; limit: number; minLevel?: Level };

const chunk = <T,>(a: T[], n: number) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));
export function isoSeconds(d: string | undefined): number {
  const m = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(d ?? ""); if (!m) return 0;
  return (Number(m[1] ?? 0) * 86400) + (Number(m[2] ?? 0) * 3600) + (Number(m[3] ?? 0) * 60) + Number(m[4] ?? 0);
}
export function userAccount(userId: string): Account {
  const a = db().prepare("SELECT * FROM youtube_accounts WHERE user_id=? AND status='connected' ORDER BY rowid LIMIT 1").get(userId) as Account | undefined
    ?? db().prepare("SELECT * FROM youtube_accounts WHERE user_id=? ORDER BY rowid LIMIT 1").get(userId) as Account | undefined;
  if (!a) throw notConfigured("YouTube", "Buscar canais", ["conta Google conectada"], "Conecte uma conta em Configurações → Google / YouTube (a busca usa a API oficial e a SUA cota diária).");
  return a;
}

/** Busca canais pela API oficial. Custo de cota: search.list = 100; o resto ≈ 1–2 por canal. Nunca devolve "monetizado" — só sinais públicos. */
export async function searchCandidates(userId: string, p: SearchParams): Promise<{ id: string; candidates: Candidate[]; quota: number; note: string }> {
  const q = p.query.trim(); if (q.length < 3) throw new AppError({ what: "Buscar canais", why: "Informe um tema com ao menos 3 caracteres.", integration: "Descoberta", fix: "Descreva o nicho (ex.: curiosidades de espaço).", retryable: false });
  const acc = userAccount(userId); let quota = 0;
  const qs = new URLSearchParams({ part: "snippet", type: "channel", q, maxResults: String(Math.min(50, Math.max(5, p.limit))), order: "viewCount" });
  if (p.maxAgeDays) qs.set("publishedAfter", new Date(Date.now() - p.maxAgeDays * 864e5).toISOString());
  if (p.region) qs.set("regionCode", p.region); if (p.language) qs.set("relevanceLanguage", p.language);
  const s = await ytJson<{ items?: { id: { channelId?: string } }[] }>(acc, `${EP.api}/search?${qs}`, {}, "Buscar canais no YouTube"); quota += 100;
  const ids = [...new Set((s.items ?? []).map((i) => i.id?.channelId).filter(Boolean) as string[])];
  const out: Candidate[] = [];
  for (const part of chunk(ids, 50)) {
    const c = await ytJson<{ items?: { id: string; snippet: { title: string; description?: string; publishedAt: string; country?: string }; statistics: { subscriberCount?: string; hiddenSubscriberCount?: boolean; viewCount?: string; videoCount?: string }; contentDetails?: { relatedPlaylists?: { uploads?: string } } }[] }>(
      acc, `${EP.api}/channels?part=snippet,statistics,contentDetails&id=${part.join(",")}&maxResults=50`, {}, "Ler dados dos canais"); quota += 1;
    for (const it of c.items ?? []) {
      const ageDays = Math.max(0, Math.floor((Date.now() - Date.parse(it.snippet.publishedAt)) / 864e5));
      if (p.maxAgeDays && ageDays > p.maxAgeDays) continue; // filtro por data de criação real (não confia só no parâmetro da busca)
      const hidden = !!it.statistics.hiddenSubscriberCount, subs = hidden || it.statistics.subscriberCount == null ? null : Number(it.statistics.subscriberCount);
      if (p.minSubs > 0 && (subs == null || subs < p.minSubs)) continue;
      const views = Number(it.statistics.viewCount ?? 0), videos = Number(it.statistics.videoCount ?? 0);
      const signals: string[] = [];
      if (subs != null && subs >= 1000) signals.push("≥ 1.000 inscritos (um dos requisitos do YPP — não confirma monetização)");
      if (ageDays <= 30) signals.push(`criado há ${ageDays} dia(s)`);
      out.push({ id: it.id, title: it.snippet.title, description: (it.snippet.description ?? "").slice(0, 400), publishedAt: it.snippet.publishedAt, ageDays, country: it.snippet.country ?? null, url: `https://www.youtube.com/channel/${it.id}`,
        subs, hiddenSubs: hidden, views, videos, viewsPerDay: Math.round(views / Math.max(1, ageDays)), viewsPerVideo: videos ? Math.round(views / videos) : null, shortsShare: null, topVideos: [], signals, eligibility: estimateEligibility({ subs, totalViews: views, videos, sample: [], shortsShare: null }) });
      (out[out.length - 1] as Candidate & { _up?: string })._up = it.contentDetails?.relatedPlaylists?.uploads;
    }
  }
  out.sort((a, b) => b.viewsPerDay - a.viewsPerDay);
  const top = out.slice(0, p.limit);
  for (const c of top) { // vídeos recentes (1 + 1 unidade de cota por canal)
    const up = (c as Candidate & { _up?: string })._up; delete (c as Candidate & { _up?: string })._up; if (!up) continue;
    try {
      const pl = await ytJson<{ items?: { contentDetails: { videoId: string } }[] }>(acc, `${EP.api}/playlistItems?part=contentDetails&playlistId=${up}&maxResults=10`, {}, "Listar vídeos do canal"); quota += 1;
      const vids = (pl.items ?? []).map((i) => i.contentDetails.videoId); if (!vids.length) continue;
      const v = await ytJson<{ items?: { id: string; snippet: { title: string }; statistics: { viewCount?: string }; contentDetails: { duration: string } }[] }>(acc, `${EP.api}/videos?part=snippet,statistics,contentDetails&id=${vids.join(",")}`, {}, "Ler vídeos do canal"); quota += 1;
      c.topVideos = (v.items ?? []).map((x) => ({ id: x.id, title: x.snippet.title, views: Number(x.statistics.viewCount ?? 0), durationSec: isoSeconds(x.contentDetails.duration) })).sort((a, b) => b.views - a.views).slice(0, 5);
      const all = v.items ?? []; if (all.length) c.shortsShare = Math.round((all.filter((x) => isoSeconds(x.contentDetails.duration) <= 60).length / all.length) * 100) / 100;
      c.eligibility = estimateEligibility({ subs: c.subs, totalViews: c.views, videos: c.videos, sample: all.map((x) => ({ views: Number(x.statistics.viewCount ?? 0), durationSec: isoSeconds(x.contentDetails.duration) })), shortsShare: c.shortsShare });
    } catch (e) { logSystem("warn", "discovery", "videos", `Falha ao ler vídeos de ${c.id}: ${e instanceof Error ? e.message : e}`, { userId }); }
  }
  const final = p.minLevel ? top.filter((c) => LEVEL_RANK[c.eligibility.level] >= LEVEL_RANK[p.minLevel!]) : top;
  const id = uid();
  db().prepare("INSERT INTO discoveries(id,user_id,query,params_json,results_json,quota_units,created_at) VALUES(?,?,?,?,?,?,?)").run(id, userId, q, JSON.stringify(p), JSON.stringify(final), quota, now());
  return { id, candidates: final, quota, note: "A API do YouTube não informa se um canal de terceiros é monetizado (dado privado do dono). A “probabilidade” é uma dedução a partir de números públicos (inscritos, views, duração) com retenção assumida; trate como hipótese." };
}
export const getDiscovery = (userId: string, id: string) => {
  const r = db().prepare("SELECT * FROM discoveries WHERE id=? AND user_id=?").get(id, userId) as { id: string; query: string; params_json: string; results_json: string; quota_units: number; created_at: string } | undefined;
  return r ? { ...r, candidates: JSON.parse(r.results_json) as Candidate[], params: JSON.parse(r.params_json) as SearchParams } : undefined;
};
export const listDiscoveries = (userId: string) => db().prepare("SELECT id,query,quota_units,created_at FROM discoveries WHERE user_id=? ORDER BY created_at DESC LIMIT 10").all(userId) as { id: string; query: string; quota_units: number; created_at: string }[];
