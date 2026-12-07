import { prisma } from '@social-manager/db';
import { z } from 'zod';
import { runAIJob } from '@/server/ai/jobs';
import { languageName, textDirective } from '@/server/ai/language';
import { UserError } from '@/server/errors';
import { extractJson } from './prompts';

/** Pesquisa de nicho: ideias de subnichos pela IA + MEDIÇÃO real no YouTube (YOUTUBE_API_KEY) quando disponível. */

export type Signal = { title: string; channel: string; subs: number | null; views: number; ratio: number | null; published: string };
export type Measured = {
  phrase: string; sample: number; medianViews: number; maxViews: number;
  bigChannels: number;       // canais com ≥100 mil inscritos entre os resultados
  smallWinners: number;      // canais pequenos (<50 mil) com vídeo de views ≥ 5× o tamanho do canal
  competition: 'baixa' | 'média' | 'alta';
  top: Signal[];
};

export type Fetcher = typeof fetch;
const API = 'https://www.googleapis.com/youtube/v3';
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor((s.length - 1) / 2)]! : 0; };

/** Regra prática: poucos canais grandes + vencedores pequenos = espaço; muitos grandes = saturado. */
export function competitionOf(bigChannels: number, sample: number, smallWinners: number): Measured['competition'] {
  if (sample === 0) return 'média';
  const share = bigChannels / sample;
  if (share >= 0.5 && smallWinners < 2) return 'alta';
  if (share <= 0.25 || smallWinners >= 3) return 'baixa';
  return 'média';
}

export async function measurePhrase(phrase: string, o: { key: string; lang?: string; region?: string; fetcher?: Fetcher }): Promise<Measured> {
  const f = o.fetcher ?? fetch;
  const get = async (path: string, q: Record<string, string>) => {
    const r = await f(`${API}/${path}?${new URLSearchParams({ ...q, key: o.key })}`, { signal: AbortSignal.timeout(15_000) });
    if (!r.ok) throw new UserError(`YouTube Data API respondeu ${r.status}. Confira a chave e a cota.`);
    return (await r.json()) as { items?: Array<Record<string, any>> };
  };
  const s = await get('search', { part: 'snippet', type: 'video', q: phrase, maxResults: '15', ...(o.lang ? { relevanceLanguage: o.lang } : {}), ...(o.region ? { regionCode: o.region } : {}) });
  const ids = (s.items ?? []).map((i) => i.id?.videoId).filter(Boolean) as string[];
  if (!ids.length) return { phrase, sample: 0, medianViews: 0, maxViews: 0, bigChannels: 0, smallWinners: 0, competition: 'média', top: [] };
  const v = await get('videos', { part: 'snippet,statistics', id: ids.join(',') });
  const chIds = [...new Set((v.items ?? []).map((i) => i.snippet?.channelId).filter(Boolean))] as string[];
  const c = await get('channels', { part: 'statistics', id: chIds.join(',') });
  const subs = new Map<string, number | null>((c.items ?? []).map((i) => [i.id as string, i.statistics?.hiddenSubscriberCount ? null : Number(i.statistics?.subscriberCount ?? 0)]));
  const rows: Signal[] = (v.items ?? []).map((i) => {
    const sub = subs.get(i.snippet?.channelId) ?? null;
    const views = Number(i.statistics?.viewCount ?? 0);
    return { title: String(i.snippet?.title ?? ''), channel: String(i.snippet?.channelTitle ?? ''), subs: sub, views, ratio: sub && sub > 0 ? Math.round((views / sub) * 10) / 10 : null, published: String(i.snippet?.publishedAt ?? '').slice(0, 10) };
  });
  const bigChannels = new Set(rows.filter((r) => (r.subs ?? 0) >= 100_000).map((r) => r.channel)).size;
  const smallWinners = rows.filter((r) => r.subs !== null && r.subs < 50_000 && r.ratio !== null && r.ratio >= 5).length;
  return {
    phrase, sample: rows.length, medianViews: median(rows.map((r) => r.views)), maxViews: Math.max(0, ...rows.map((r) => r.views)),
    bigChannels, smallWinners, competition: competitionOf(bigChannels, rows.length, smallWinners),
    top: [...rows].sort((a, b) => b.views - a.views).slice(0, 5),
  };
}

const IdeasSchema = z.object({ phrases: z.array(z.string().min(3)).min(3) });

const ReportSchema = z.object({
  summary: z.string(),
  subniches: z.array(z.object({
    name: z.string(), searchPhrase: z.string(), why: z.string(),
    competition: z.string(), demand: z.string(), audiencePain: z.string(),
    titles: z.array(z.string()).max(12),
  })).min(1),
  recommendation: z.string(),
  plan: z.array(z.object({ period: z.string(), actions: z.array(z.string()) })),
  risks: z.array(z.string()),
});
export type NicheReport = z.infer<typeof ReportSchema> & { measured: Measured[]; measuredBy: 'youtube' | 'none'; niche: string; language: string; goal: string };

export async function ask(workspaceId: string, system: string, prompt: string, max: number) {
  const id = await runAIJob({ workspaceId, task: 'SCRIPT', requestedBy: 'niche', prompt, params: { system, maxOutputTokens: max, temperature: 0.5 } });
  const job = await prisma.aIJob.findUniqueOrThrow({ where: { id } });
  if (job.status !== 'SUCCEEDED' || !job.outputText) throw new UserError(`Pesquisa de nicho: ${job.errorMessage ?? 'a IA não respondeu'}`);
  return { id, text: job.outputText };
}

export async function researchNiche(workspaceId: string, input: { niche: string; language: string; goal?: string }, deps: { key?: string; fetcher?: Fetcher } = {}): Promise<string> {
  const niche = input.niche.replace(/\s+/g, ' ').trim().slice(0, 200);
  if (niche.length < 3) throw new UserError('Descreva o nicho (ex.: finanças pessoais, animais).');
  const lang = languageName(input.language);
  const goal = (input.goal ?? '').trim().slice(0, 300) || 'monetizar o canal o mais rápido possível com baixa concorrência';
  const key = deps.key ?? process.env.YOUTUBE_API_KEY ?? '';

  const sys1 = `You are a YouTube niche researcher. Reply with ONLY JSON.\n${textDirective('en')}`;
  const ideas = IdeasSchema.parse(extractJson((await ask(workspaceId, sys1,
    `Niche: ${niche}\nTarget audience language: ${lang}\nList 8 specific long-tail YouTube search phrases (sub-niches for people with a concrete problem) in ${lang}, ordered from most to least promising. JSON: {"phrases":["..."]}`, 800)).text));

  const measured: Measured[] = [];
  if (key) {
    const region = ({ 'pt-BR': 'BR', en: 'US', es: 'ES', fr: 'FR', de: 'DE', it: 'IT', ja: 'JP', ko: 'KR', ru: 'RU', tr: 'TR' } as Record<string, string>)[input.language];
    for (const phrase of ideas.phrases.slice(0, 8)) {
      try { measured.push(await measurePhrase(phrase, { key, lang: input.language.split('-')[0], region, fetcher: deps.fetcher })); } catch (e) { if (e instanceof UserError && /API respondeu (400|403)/.test(e.message)) throw e; }
    }
  }

  const data = measured.length
    ? `MEASURED DATA from YouTube (real, today). competition = rule of thumb from share of channels with >=100k subs and small channels whose video got >=5x their subscribers:\n${JSON.stringify(measured.map(({ top, ...m }) => ({ ...m, top: top.slice(0, 3) })))}\nBase competition/demand ONLY on this data; where a phrase has no measurement say "not measured".`
    : `No measured data available. Competition and demand are YOUR ESTIMATES: label them clearly as estimates (e.g. "estimativa: baixa"), never present them as measured.`;
  const sys2 = `You are a senior YouTube growth strategist. Reply with ONLY JSON, all text in ${lang}. Be honest: never promise monetization in a fixed time; mention that YouTube monetization rules (subscribers, watch hours) must be checked in the official Help Center. Education only, no investment/medical advice.`;
  const final = await ask(workspaceId, sys2,
    `Niche: ${niche}\nGoal: ${goal}\nCandidate phrases: ${JSON.stringify(ideas.phrases)}\n${data}\n\nRank the best 5 sub-niches. For each: name, searchPhrase, why, competition, demand, audiencePain (what viewers struggle with), 6 video titles with concrete situation/number. Then: recommendation (which to start and the language/strategy), plan (periods like "Semana 1-2" with actions), risks.\nJSON: {"summary":"","subniches":[{"name":"","searchPhrase":"","why":"","competition":"","demand":"","audiencePain":"","titles":[""]}],"recommendation":"","plan":[{"period":"","actions":[""]}],"risks":[""]}`, 4000);
  let parsed: z.infer<typeof ReportSchema>;
  try { parsed = ReportSchema.parse(extractJson(final.text)); } catch (e) { throw new UserError(`Pesquisa de nicho: a IA não devolveu o formato esperado (${(e as Error).message.slice(0, 120)}). Tente de novo.`); }
  const report: NicheReport = { ...parsed, measured, measuredBy: measured.length ? 'youtube' : 'none', niche, language: input.language, goal };
  await prisma.aIJob.update({ where: { id: final.id }, data: { outputText: JSON.stringify(report), requestedBy: 'niche-report' } });
  return final.id;
}

export async function getNicheReport(workspaceId: string, id: string): Promise<NicheReport | null> {
  const j = await prisma.aIJob.findFirst({ where: { id, workspaceId, requestedBy: 'niche-report' }, select: { outputText: true } });
  if (!j?.outputText) return null;
  try { return JSON.parse(j.outputText) as NicheReport; } catch { return null; }
}

export function listNicheReports(workspaceId: string) {
  return prisma.aIJob.findMany({ where: { workspaceId, requestedBy: 'niche-report' }, orderBy: { createdAt: 'desc' }, take: 10, select: { id: true, createdAt: true, prompt: true } });
}

// ── Canais que cresceram rápido ───────────────────────────
// A API pública NÃO informa horas assistidas nem a data em que o canal bateu 1.000 inscritos.
// O que dá para provar: canal criado há poucos dias e que já tem ≥1.000 inscritos. As horas são ESTIMADAS
// (views × duração × retenção assumida) e por isso vêm como faixa, nunca como fato.

export type FastChannel = {
  id: string; title: string; createdAt: string; ageDays: number; subs: number; videos: number; totalViews: number;
  estHoursLow: number; estHoursHigh: number;
  verdict: 'bateu' | 'provável' | 'inscritos-ok' | 'abaixo';
  note: string;
};

export function parseIsoDuration(d: string): number {
  const m = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(d);
  if (!m) return 0;
  return Number(m[1] ?? 0) * 86400 + Number(m[2] ?? 0) * 3600 + Number(m[3] ?? 0) * 60 + Number(m[4] ?? 0);
}

export const RETENTION = { low: 0.25, high: 0.5 };

export function judge(subs: number, hoursLow: number, hoursHigh: number): FastChannel['verdict'] {
  if (subs < 1000) return 'abaixo';
  if (hoursLow >= 4000) return 'bateu';
  if (hoursHigh >= 4000) return 'provável';
  return 'inscritos-ok';
}

const VERDICT_NOTE: Record<FastChannel['verdict'], string> = {
  bateu: 'Mesmo com retenção baixa (25%), as horas estimadas passam de 4.000.',
  provável: 'Passa de 4.000 h só com retenção alta (50%). Confirme no canal.',
  'inscritos-ok': 'Já tem 1.000 inscritos, mas as horas estimadas ficam abaixo de 4.000.',
  abaixo: 'Ainda não tem 1.000 inscritos.',
};

export async function findFastChannels(phrase: string, o: { key: string; maxAgeDays?: number; lang?: string; region?: string; fetcher?: Fetcher; now?: Date; limit?: number }): Promise<FastChannel[]> {
  const f = o.fetcher ?? fetch;
  const maxAge = Math.min(180, Math.max(7, o.maxAgeDays ?? 60));
  const now = o.now ?? new Date();
  const cutoff = new Date(now.getTime() - maxAge * 86400_000);
  const get = async (path: string, q: Record<string, string>) => {
    const r = await f(`${API}/${path}?${new URLSearchParams({ ...q, key: o.key })}`, { signal: AbortSignal.timeout(15_000) });
    if (!r.ok) throw new UserError(`YouTube Data API respondeu ${r.status}. Confira a chave e a cota.`);
    return (await r.json()) as { items?: Array<Record<string, any>> };
  };
  // vídeos recentes mais vistos da busca → canais; só interessam canais criados dentro da janela
  const s = await get('search', { part: 'snippet', type: 'video', q: phrase, order: 'viewCount', publishedAfter: cutoff.toISOString(), maxResults: '50', ...(o.lang ? { relevanceLanguage: o.lang } : {}), ...(o.region ? { regionCode: o.region } : {}) });
  const chIds = [...new Set((s.items ?? []).map((i) => i.snippet?.channelId).filter(Boolean))] as string[];
  if (!chIds.length) return [];
  const c = await get('channels', { part: 'snippet,statistics', id: chIds.slice(0, 50).join(',') });
  const young = (c.items ?? []).filter((i) => i.snippet?.publishedAt && new Date(i.snippet.publishedAt) >= cutoff && !i.statistics?.hiddenSubscriberCount);
  const out: FastChannel[] = [];
  for (const ch of young.sort((a, b) => Number(b.statistics?.subscriberCount ?? 0) - Number(a.statistics?.subscriberCount ?? 0)).slice(0, o.limit ?? 8)) {
    const subs = Number(ch.statistics?.subscriberCount ?? 0);
    if (subs < 200) continue; // longe demais para interessar
    const vs = await get('search', { part: 'id', type: 'video', channelId: ch.id, order: 'viewCount', maxResults: '50' });
    const vids = (vs.items ?? []).map((i) => i.id?.videoId).filter(Boolean) as string[];
    let seconds = 0;
    if (vids.length) {
      const v = await get('videos', { part: 'contentDetails,statistics', id: vids.join(',') });
      for (const it of v.items ?? []) seconds += Number(it.statistics?.viewCount ?? 0) * parseIsoDuration(String(it.contentDetails?.duration ?? ''));
    }
    // Shorts não contam para as 4.000 h: as horas estimadas aqui são um teto (inclui tudo que a busca trouxe)
    const hoursLow = Math.round((seconds * RETENTION.low) / 3600), hoursHigh = Math.round((seconds * RETENTION.high) / 3600);
    const verdict = judge(subs, hoursLow, hoursHigh);
    out.push({
      id: ch.id, title: String(ch.snippet?.title ?? ''), createdAt: String(ch.snippet.publishedAt).slice(0, 10),
      ageDays: Math.floor((now.getTime() - new Date(ch.snippet.publishedAt).getTime()) / 86400_000),
      subs, videos: Number(ch.statistics?.videoCount ?? 0), totalViews: Number(ch.statistics?.viewCount ?? 0),
      estHoursLow: hoursLow, estHoursHigh: hoursHigh, verdict, note: VERDICT_NOTE[verdict],
    });
  }
  return out;
}
