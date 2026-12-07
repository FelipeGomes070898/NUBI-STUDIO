/**
 * Modo Documentário (vídeos longos): o Claude pesquisa e escreve; cada cena usa vídeo/foto REAL da internet (NASA, Wikimedia,
 * Pexels, Pixabay), imagem de IA ou um cartão de texto, e opcionalmente narração por IA. Cada cena é editada e guardada
 * separadamente; no fim os segmentos são unidos. Funciona só com o Claude (texto na tela, sem narração).
 */
import { wikiLang } from '../ai/language';
import { Prisma, prisma, type VideoScene } from '@social-manager/db';
import { runAIJob } from '../ai/jobs';
import { assertOwnBlobUrl } from '../blobUrl';
import { UserError } from '../errors';
import { storeOutput } from '../outputs';
import { mediaStore } from '../storage';
import { avgSceneSeconds, chapterPrompt, docChapterCount, docSceneCount, outlinePrompt, parseDocScenes, parseOutline, researchTopic, type Chapter, type DocScene } from './docPrompts';
import { copyPrompt, parseCopy } from './prompts';
import { cardImage, mediaSeconds, renderSegment } from './render';
import { factsBlock, sourceCredits, wikiResearch, type ResearchDeps, type Source } from './research';
import { downloadStock, searchStock, type StockDeps } from './stock';
import { styleOf } from './styles';
import type { Full } from './pipeline';

export interface DocDeps { stock?: StockDeps; research?: ResearchDeps }
export interface DocHelpers {
  askJson: <T>(p: Full, task: 'SCRIPT' | 'CAPTION', req: { system: string; prompt: string }, parse: (text: string) => T, maxOutputTokens?: number) => Promise<T>;
  setStep: (id: string, step: string, status?: 'PLANNING' | 'GENERATING') => Promise<unknown>;
  jobTag: (p: { id: string }) => string;
}

interface Saved { sources: Source[]; outline?: Chapter[]; chapters?: DocScene[][] }
const readSaved = (raw: unknown): Saved => (raw && typeof raw === 'object' && Array.isArray((raw as Saved).sources) ? (raw as Saved) : { sources: [] });
const save = (id: string, s: Saved) => prisma.videoProject.update({ where: { id }, data: { research: s as unknown as Prisma.InputJsonValue } });

/** Planejamento: pesquisa → estrutura em capítulos → cenas de cada capítulo → título/descrição/tags. Retoma de onde parou. */
export async function docPlanStep(p: Full, h: DocHelpers, deps: DocDeps = {}) {
  const style = styleOf(p.style);
  const total = docSceneCount(p.targetSeconds, style);
  let saved = readSaved(p.research);

  if (!p.research) {
    await h.setStep(p.id, 'Pesquisando o tema…', 'PLANNING');
    saved = { sources: await wikiResearch(researchTopic(p.prompt), { langs: [...new Set([wikiLang(p.language), 'en'])], ...(deps.research ?? {}) }).catch(() => []) };
    await save(p.id, saved);
  }
  const facts = factsBlock(saved.sources);

  if (!saved.outline) {
    await h.setStep(p.id, 'Montando a estrutura do vídeo…', 'PLANNING');
    saved.outline = await h.askJson(p, 'SCRIPT', outlinePrompt({ language: p.language, idea: p.prompt, facts, scenes: total, seconds: p.targetSeconds }), (t) => parseOutline(t, total), 2000);
    saved.chapters = [];
    await save(p.id, saved);
  }
  const outline = saved.outline;
  const chapters = saved.chapters ?? [];
  for (let i = chapters.length; i < outline.length; i++) {
    await h.setStep(p.id, `Escrevendo o capítulo ${i + 1} de ${outline.length}…`, 'PLANNING');
    const prev = (chapters[i - 1] ?? []).slice(-2).map((s) => s.narration.slice(0, 120));
    const scenes = await h.askJson(p, 'SCRIPT', chapterPrompt({ language: p.language, idea: p.prompt, facts, chapter: outline[i]!, index: i, total: outline.length, count: outline[i]!.scenes, prev, style, sourceMode: p.sourceMode }), (t) => parseDocScenes(t, outline[i]!.scenes, style), Math.min(16_000, 700 + outline[i]!.scenes * 330));
    chapters.push(scenes);
    saved.chapters = chapters;
    await save(p.id, saved);
  }

  await h.setStep(p.id, 'Escrevendo título, descrição, tags e hashtags…', 'PLANNING');
  const flat = chapters.flatMap((c, ci) => c.map((s) => ({ ...s, chapter: ci })));
  const copy = await h.askJson(p, 'CAPTION', copyPrompt({ idea: p.prompt, character: null, scenes: flat.filter((_, i) => i % Math.max(1, Math.floor(flat.length / 12)) === 0).map((s) => s.narration) }), parseCopy);

  await prisma.$transaction([
    prisma.videoScene.deleteMany({ where: { projectId: p.id } }),
    prisma.videoScene.createMany({ data: flat.map((s, index) => ({ projectId: p.id, index, prompt: s.visual, seconds: s.seconds, narration: s.narration, overlay: s.overlay || null, query: s.query, mediaKind: s.kind, chapter: s.chapter, kind: 'STOCK' })) }),
    prisma.videoProject.update({ where: { id: p.id }, data: { titles: copy.titles, selectedTitle: copy.titles[0], description: copy.description, tags: copy.tags, hashtags: copy.hashtags, status: 'GENERATING', step: 'Montando as cenas…' } }),
  ]);
}

/** Bytes do que um job de IA gerou (imagem ou áudio): do armazenamento, ou do nosso Blob. */
async function jobBytes(job: { outputStorageKey: string | null; outputUrl: string | null }): Promise<Uint8Array | null> {
  if (job.outputStorageKey) return mediaStore.get(job.outputStorageKey);
  if (!job.outputUrl) return null;
  const res = await fetch(assertOwnBlobUrl(job.outputUrl, 'imagem'), { signal: AbortSignal.timeout(60_000), redirect: 'error' });
  return res.ok ? new Uint8Array(await res.arrayBuffer()) : null;
}

async function aiBytes(p: Full, h: DocHelpers, task: 'IMAGE' | 'NARRATION', prompt: string, params: Record<string, unknown>): Promise<Uint8Array | null> {
  try {
    const id = await runAIJob({ workspaceId: p.workspaceId, clientId: p.group?.clientId ?? null, requestedBy: h.jobTag(p), task, prompt, params });
    const job = await prisma.aIJob.findUniqueOrThrow({ where: { id } });
    return job.status === 'SUCCEEDED' ? await jobBytes(job) : null;
  } catch (e) {
    if (!(e instanceof UserError)) console.error('[doc-ai]', p.id, e);
    return null; // a cena segue com outra fonte
  }
}

async function buildScene(p: Full, s: VideoScene, h: DocHelpers, deps: DocDeps) {
  const aspect = p.aspect === '16:9' ? '16:9' : '9:16';
  const style = styleOf(p.style);
  let media: { bytes: Uint8Array; kind: 'video' | 'image' } | null = null;
  let credit: string | null = null;
  let source: 'STOCK' | 'AI' | 'CARD' = 'CARD';

  if (p.sourceMode !== 'AI' && s.query) {
    const want = s.mediaKind === 'video' ? 'video' : 'image';
    const kinds = want === 'video' ? (['video', 'image'] as const) : (['image'] as const);
    outer: for (const kind of kinds) {
      const found = await searchStock(s.query, { kind, aspect, needSec: s.seconds, ...deps.stock }).catch(() => []);
      for (const c of found.slice(0, 3)) {
        try {
          const d = await downloadStock(c, deps.stock);
          if (d.bytes.length > 1000) { media = { bytes: d.bytes, kind: c.kind }; credit = c.credit; source = 'STOCK'; break outer; }
        } catch { /* tenta o próximo candidato */ }
      }
    }
  }
  if (!media && p.sourceMode !== 'STOCK') {
    const img = await aiBytes(p, h, 'IMAGE', `${s.prompt}. Cinematic documentary photograph, natural light, no text, no watermark.`, { imageSize: aspect === '9:16' ? '1024x1536' : '1536x1024' });
    if (img) { media = { bytes: img, kind: 'image' }; source = 'AI'; }
  }
  if (!media) media = { bytes: await cardImage(aspect), kind: 'image' };

  let audio: Uint8Array | null = null;
  if (p.voice && p.voice !== 'none' && s.narration) audio = await aiBytes(p, h, 'NARRATION', s.narration, p.voice === 'tts' ? {} : { voice: p.voice });
  const narrated = audio ? await mediaSeconds(audio) : 0;
  const seconds = narrated > 0 ? Math.min(45, Math.max(3, Math.ceil((narrated + 0.5) * 10) / 10)) : s.seconds;
  // sem narração e sem texto próprio, o cartão mostra a fala; com mídia real o texto só aparece se a IA mandou um
  const overlay = s.overlay || (source === 'CARD' ? (s.narration ?? '').slice(0, 160) : null) || (!audio ? (s.narration ?? '').slice(0, 140) : null);

  const seg = await renderSegment({ media, audio, seconds, overlay, aspect, style });
  const stored = await storeOutput({ key: `studio/${p.workspaceId}/${p.id}/s${String(s.index).padStart(3, '0')}.mp4`, bytes: seg, mime: 'video/mp4' });
  const clipUrl = stored.url ?? `local:${stored.storageKey}`;
  await prisma.videoScene.update({ where: { id: s.id }, data: { status: 'DONE', clipUrl, kind: source, credit, seconds: Math.round(seconds), error: null, attempts: { increment: 1 } } });
}

/** Processa cenas pendentes (3 por vez) até o prazo. Devolve se ainda restam cenas. */
export async function docSceneStep(p: Full, h: DocHelpers, deadline: number, deps: DocDeps = {}): Promise<boolean> {
  const pending = p.scenes.filter((s) => s.status === 'PENDING');
  for (let i = 0; i < pending.length && Date.now() < deadline; i += 3) {
    await Promise.all(pending.slice(i, i + 3).map((s) => buildScene(p, s, h, deps).catch((e) =>
      prisma.videoScene.update({ where: { id: s.id }, data: { status: 'FAILED', error: (e instanceof UserError ? e.message : `Falha ao montar a cena: ${(e as Error).message}`).slice(0, 400), attempts: { increment: 1 } } }))));
    await h.setStep(p.id, `Montando as cenas (${p.scenes.length - pending.length + Math.min(pending.length, i + 3)}/${p.scenes.length})…`, 'GENERATING');
  }
  return pending.length > 0;
}

/** Créditos das mídias de terceiros e dos textos, sem repetição. */
export function collectCredits(scenes: Array<{ credit: string | null }>, research: unknown): string[] {
  return [...new Set([...scenes.map((s) => s.credit).filter((c): c is string => !!c), ...sourceCredits(readSaved(research).sources)])];
}

/** Descrição + "Créditos:" (cabe em 1500 caracteres, o limite de edição da descrição). */
export function withCredits(description: string | null, credits: string[]): string {
  if (!credits.length) return description ?? '';
  const base = (description ?? '').trim();
  let out = `${base}\n\nCréditos:`;
  for (const c of credits) {
    if ((out + '\n- ' + c).length > 1500) break;
    out += '\n- ' + c;
  }
  return out.slice(0, 1500);
}

export { avgSceneSeconds, docChapterCount, docSceneCount };
