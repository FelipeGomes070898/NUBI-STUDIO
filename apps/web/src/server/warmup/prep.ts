import { prisma, Prisma } from '@social-manager/db';
import { z } from 'zod';
import { isLanguage, languageName } from '@/server/ai/language';
import { UserError } from '@/server/errors';
import { getYoutubeAccessToken } from '@/server/oauth/connect';
import { createVideoProject } from '@/server/studio/pipeline';
import { ask, measurePhrase, researchNiche, type Fetcher } from '@/server/studio/niche';
import { extractJson } from '@/server/studio/prompts';
import { CHECKLIST, KEYS, readiness, type Ctx, type Snapshot } from './checklist';

const API = 'https://www.googleapis.com/youtube/v3';
const NEW_CHANNEL_DAYS = 180;

async function event(prepId: string, kind: string, message: string, actor?: string | null) {
  await prisma.channelPrepEvent.create({ data: { prepId, kind, message: message.slice(0, 300), actor: actor ?? null } });
}

/** Cria (uma vez) a preparação do canal e o checklist. Sempre limitado ao workspace do usuário. */
export async function ensurePrep(workspaceId: string, accountId: string, actor?: string | null) {
  const acc = await prisma.socialAccount.findFirst({ where: { id: accountId, workspaceId, platform: 'YOUTUBE' } });
  if (!acc) throw new UserError('Canal do YouTube não encontrado.');
  const found = await prisma.channelPrep.findUnique({ where: { accountId } });
  if (found) return found;
  const prep = await prisma.channelPrep.create({ data: { workspaceId, accountId } }).catch(async (e) => {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') return prisma.channelPrep.findUniqueOrThrow({ where: { accountId } });
    throw e;
  });
  await prisma.channelPrepItem.createMany({ data: CHECKLIST.map((c) => ({ prepId: prep.id, key: c.key, stage: c.stage, source: c.auto ? 'api' : 'manual' })), skipDuplicates: true });
  await event(prep.id, 'created', 'Preparação iniciada para o canal.', actor);
  return prep;
}

/** Detecta canais do YouTube ainda sem preparação (canais recém-adicionados) e inicia o checklist deles. */
export async function detectNewChannels(workspaceId: string) {
  const accs = await prisma.socialAccount.findMany({ where: { workspaceId, platform: 'YOUTUBE', prep: null }, select: { id: true } });
  for (const a of accs) await ensurePrep(workspaceId, a.id, 'sistema').catch(() => {});
  return accs.length;
}

export async function fetchSnapshot(workspaceId: string, accountId: string, fetcher: Fetcher = fetch): Promise<Snapshot> {
  const token = await getYoutubeAccessToken(workspaceId, accountId);
  const get = async (path: string) => {
    const r = await fetcher(`${API}/${path}`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(20_000) });
    if (!r.ok) throw new UserError(`O YouTube recusou a consulta (HTTP ${r.status}).`);
    return (await r.json()) as { items?: Array<Record<string, any>>; pageInfo?: { totalResults?: number } };
  };
  const ch = (await get('channels?part=snippet,statistics,brandingSettings&mine=true')).items?.[0];
  if (!ch) throw new UserError('Esta conta não tem canal no YouTube.');
  const pl = await get('playlists?part=id&mine=true&maxResults=1');
  return {
    title: String(ch.snippet?.title ?? ''), description: String(ch.snippet?.description ?? ''), country: ch.snippet?.country ?? null,
    bannerUrl: ch.brandingSettings?.image?.bannerExternalUrl ?? null, keywords: ch.brandingSettings?.channel?.keywords ?? null,
    customUrl: ch.snippet?.customUrl ?? null, publishedAt: ch.snippet?.publishedAt ?? null, videoCount: Number(ch.statistics?.videoCount ?? 0),
    subscriberCount: ch.statistics?.hiddenSubscriberCount ? null : Number(ch.statistics?.subscriberCount ?? 0), playlists: pl.pageInfo?.totalResults ?? 0,
  };
}

async function context(prepId: string): Promise<Ctx> {
  const prep = await prisma.channelPrep.findUniqueOrThrow({ where: { id: prepId }, include: { account: true } });
  const preparedVideos = await prisma.videoProject.count({ where: { workspaceId: prep.workspaceId, accountId: prep.accountId, status: { not: 'CANCELLED' } } });
  return { connected: prep.account.connectionStatus === 'CONNECTED', scopes: prep.account.scopes, snapshot: (prep.snapshot as Snapshot | null) ?? null, nicheReportId: prep.nicheReportId, hasPlan: !!prep.plan, preparedVideos };
}

/** Recalcula os itens verificáveis pela API e registra mudanças no histórico. */
export async function syncAutoItems(prepId: string, actor?: string | null) {
  const ctx = await context(prepId);
  const items = await prisma.channelPrepItem.findMany({ where: { prepId } });
  for (const def of CHECKLIST.filter((c) => c.auto)) {
    const ok = def.auto!(ctx);
    const cur = items.find((i) => i.key === def.key);
    if (cur && cur.done !== ok) {
      await prisma.channelPrepItem.update({ where: { id: cur.id }, data: { done: ok, doneAt: ok ? new Date() : null, source: 'api' } });
      await event(prepId, ok ? 'item_done' : 'item_undone', `${ok ? 'Verificado' : 'Voltou a pendente'}: ${def.label}`, actor ?? 'sistema');
    }
  }
  const all = await prisma.channelPrepItem.findMany({ where: { prepId } });
  const r = readiness(all);
  const prep = await prisma.channelPrep.findUniqueOrThrow({ where: { id: prepId } });
  if (r.status === 'READY' && !prep.readyAt) { await prisma.channelPrep.update({ where: { id: prepId }, data: { readyAt: new Date() } }); await event(prepId, 'ready', 'Canal tecnicamente pronto para publicar.', 'sistema'); }
  if (r.status !== 'READY' && prep.readyAt) await prisma.channelPrep.update({ where: { id: prepId }, data: { readyAt: null } });
}

export async function refreshChannel(workspaceId: string, accountId: string, actor?: string | null, fetcher?: Fetcher) {
  const prep = await ensurePrep(workspaceId, accountId, actor);
  const snap = await fetchSnapshot(workspaceId, accountId, fetcher);
  const created = snap.publishedAt ? new Date(snap.publishedAt) : null;
  await prisma.channelPrep.update({
    where: { id: prep.id },
    data: { snapshot: snap as unknown as Prisma.InputJsonValue, snapshotAt: new Date(), channelCreatedAt: created, isNewChannel: !created || Date.now() - created.getTime() < NEW_CHANNEL_DAYS * 86400_000 && snap.videoCount < 10 },
  });
  await event(prep.id, 'refreshed', 'Dados do canal atualizados pela API do YouTube.', actor);
  await syncAutoItems(prep.id, actor);
}

export async function setItem(workspaceId: string, accountId: string, key: string, done: boolean, actor?: string | null) {
  const def = CHECKLIST.find((c) => c.key === key);
  if (!def) throw new UserError('Item inválido.');
  if (def.auto) throw new UserError('Este item é verificado automaticamente pela API.');
  const prep = await ensurePrep(workspaceId, accountId, actor);
  await prisma.channelPrepItem.update({ where: { prepId_key: { prepId: prep.id, key } }, data: { done, doneAt: done ? new Date() : null, source: 'manual' } });
  await event(prep.id, done ? 'item_done' : 'item_undone', `${done ? 'Confirmado' : 'Desmarcado'}: ${def.label}`, actor);
  await syncAutoItems(prep.id, actor);
}

export async function saveProfile(workspaceId: string, accountId: string, p: { niche: string; language: string; audience: string; contentType: string }, actor?: string | null) {
  if (!isLanguage(p.language)) throw new UserError('Idioma inválido.');
  const prep = await ensurePrep(workspaceId, accountId, actor);
  const c = (s: string, n: number) => s.replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, n);
  await prisma.channelPrep.update({ where: { id: prep.id }, data: { niche: c(p.niche, 200), language: p.language, audience: c(p.audience, 200), contentType: c(p.contentType, 120) } });
  await event(prep.id, 'profile', 'Nicho, idioma, público e tipo de conteúdo atualizados.', actor);
}

export async function runNicheStep(workspaceId: string, accountId: string, actor?: string | null) {
  const prep = await ensurePrep(workspaceId, accountId, actor);
  if (prep.niche.length < 3) throw new UserError('Preencha o nicho do canal antes de pesquisar.');
  const id = await researchNiche(workspaceId, { niche: prep.niche, language: prep.language, goal: `canal novo para ${prep.audience || 'público geral'}; ${prep.contentType || 'vídeos'}` });
  await prisma.channelPrep.update({ where: { id: prep.id }, data: { nicheReportId: id } });
  await event(prep.id, 'research', 'Pesquisa de nicho concluída.', actor);
  await syncAutoItems(prep.id, actor);
}

const PlanSchema = z.object({
  strategy: z.string(),
  topics: z.array(z.object({ title: z.string().max(100), theme: z.string(), thumbnailIdea: z.string(), description: z.string(), keywords: z.array(z.string()), hashtags: z.array(z.string()) })).min(5),
  calendar: z.array(z.object({ day: z.number().int().min(1).max(30), title: z.string() })).min(3),
});
export type EditorialPlan = z.infer<typeof PlanSchema>;

export async function generatePlan(workspaceId: string, accountId: string, actor?: string | null) {
  const prep = await ensurePrep(workspaceId, accountId, actor);
  if (prep.niche.length < 3) throw new UserError('Preencha o nicho do canal antes de gerar o plano.');
  const lang = languageName(prep.language);
  const report = prep.nicheReportId ? await prisma.aIJob.findFirst({ where: { id: prep.nicheReportId, workspaceId }, select: { outputText: true } }) : null;
  const context = report?.outputText ? `Niche research already done (use it): ${report.outputText.slice(0, 6000)}` : 'No prior research.';
  const sys = `You are a YouTube content strategist. Reply with ONLY JSON, all text in ${lang}. Education/entertainment only; never promise results or monetization dates. Titles up to 100 characters, with a concrete situation or number.`;
  const r = await ask(workspaceId, sys,
    `New YouTube channel. Niche: ${prep.niche}. Audience: ${prep.audience || 'general'}. Content type: ${prep.contentType || 'videos'}.\n${context}\nCreate: strategy for the first 30 days; exactly 10 video topics (title, theme, thumbnailIdea, description of 2-3 sentences, keywords[5-8], hashtags[3-5 with #]); calendar of publications over 30 days (day 1-30, title from the topics, realistic cadence of 2-3 per week).\nJSON: {"strategy":"","topics":[{"title":"","theme":"","thumbnailIdea":"","description":"","keywords":[""],"hashtags":[""]}],"calendar":[{"day":1,"title":""}]}`, 5000);
  let plan: EditorialPlan;
  try { plan = PlanSchema.parse(extractJson(r.text)); } catch (e) { throw new UserError(`Plano editorial: a IA não devolveu o formato esperado (${(e as Error).message.slice(0, 100)}). Tente de novo.`); }
  await prisma.channelPrep.update({ where: { id: prep.id }, data: { plan: plan as unknown as Prisma.InputJsonValue, planAt: new Date() } });
  await event(prep.id, 'plan', `Plano editorial gerado (${plan.topics.length} temas).`, actor);
  await syncAutoItems(prep.id, actor);
}

/** Cria um vídeo do plano para este canal (explícito, um por vez: consome créditos/IA). */
export async function createVideoFromPlan(workspaceId: string, accountId: string, topicIndex: number, actor?: string | null) {
  const prep = await ensurePrep(workspaceId, accountId, actor);
  const plan = prep.plan as EditorialPlan | null;
  const t = plan?.topics[topicIndex];
  if (!t) throw new UserError('Tema do plano não encontrado.');
  const r = await createVideoProject({ workspaceId, accountId, prompt: `${t.title}. ${t.theme}. ${t.description}`.slice(0, 1800), targetSeconds: 120, mode: 'DOC', sourceMode: 'MIXED', language: prep.language, publishMode: 'NONE' });
  await event(prep.id, 'video', `Vídeo criado a partir do plano: ${t.title}`, actor);
  await syncAutoItems(prep.id, actor);
  return r.id;
}

/** Relatório de prontidão: pendências do checklist + avisos de qualidade que não bloqueiam. */
export async function readinessReport(workspaceId: string, accountId: string) {
  const prep = await prisma.channelPrep.findFirst({ where: { accountId, workspaceId }, include: { items: true } });
  if (!prep) throw new UserError('Preparação não encontrada.');
  const r = readiness(prep.items);
  const warnings: string[] = [];
  const plan = prep.plan as EditorialPlan | null;
  const snap = prep.snapshot as Snapshot | null;
  if (plan) {
    const titles = plan.topics.map((t) => t.title.toLowerCase());
    if (new Set(titles).size < titles.length) warnings.push('Há títulos repetidos no plano.');
    if (plan.topics.some((t) => t.keywords.join(',').length > 480)) warnings.push('Alguma lista de tags passa de 500 caracteres.');
  }
  if (snap && !snap.keywords) warnings.push('O canal não tem palavras-chave configuradas (opcional).');
  if (snap && snap.videoCount === 0 && prep.channelCreatedAt) warnings.push('Canal sem vídeos publicados ainda.');
  const drafts = await prisma.videoProject.findMany({ where: { workspaceId, accountId, status: { not: 'CANCELLED' } }, select: { status: true, credits: true } });
  if (drafts.some((d) => d.credits.length > 0)) warnings.push('Há vídeos com mídia de terceiros: os créditos entram na descrição automaticamente.');
  return { ...r, warnings, ready: r.status === 'READY' };
}

export async function discoverVideos(phrase: string, lang: string, fetcher?: Fetcher) {
  const key = process.env.YOUTUBE_API_KEY ?? '';
  if (!key) throw new UserError('Configure YOUTUBE_API_KEY para descobrir vídeos do nicho.');
  const region = ({ 'pt-BR': 'BR', en: 'US', es: 'ES' } as Record<string, string>)[lang];
  return measurePhrase(phrase.slice(0, 120), { key, lang: lang.split('-')[0], region, fetcher });
}

export async function listPreps(workspaceId: string) {
  await detectNewChannels(workspaceId);
  const rows = await prisma.channelPrep.findMany({ where: { workspaceId }, include: { items: true, account: { select: { id: true, displayName: true, connectionStatus: true } } }, orderBy: { createdAt: 'desc' } });
  return rows.map((p) => ({ ...p, ...readiness(p.items) }));
}

export async function getPrep(workspaceId: string, accountId: string) {
  const prep = await ensurePrep(workspaceId, accountId);
  const full = await prisma.channelPrep.findUniqueOrThrow({ where: { id: prep.id }, include: { items: true, account: true, events: { orderBy: { createdAt: 'desc' }, take: 30 } } });
  const videos = await prisma.videoProject.findMany({ where: { workspaceId, accountId, status: { not: 'CANCELLED' } }, orderBy: { createdAt: 'desc' }, take: 20, select: { id: true, selectedTitle: true, prompt: true, status: true } });
  return { prep: full, videos, ...readiness(full.items), plan: full.plan as EditorialPlan | null, snapshot: full.snapshot as Snapshot | null };
}
export { KEYS };
