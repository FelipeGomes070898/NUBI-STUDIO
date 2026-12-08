import { prisma, Prisma } from '@social-manager/db';
import { decryptSecret } from '@/server/crypto';
import { createAdapter } from '@/server/ai/adapters';
import { aiContext } from '@/server/ai/context';
import { isLanguage } from '@/server/ai/language';
import { ProviderError } from '@/server/ai/types';
import { assertOwnBlobUrl } from '@/server/blobUrl';
import { UserError } from '@/server/errors';
import { getYoutubeAccessToken } from '@/server/oauth/connect';
import { splitAudio } from './audio';
import { mergeChunks, parseSrt, parseVideoId, toSrt, type Segment } from './srt';

const STT_MODEL = /(whisper|transcri)/i;
export const MAX_UPLOAD_BYTES = 150 * 1024 * 1024;
/** Cliente na plataforma (a plataforma paga): teto por dia para não gerar custo ilimitado. */
export const PLATFORM_DAILY_SECONDS = 120 * 60;

async function pickModel(workspaceId: string) {
  const ctx = await aiContext(workspaceId);
  const models = await prisma.aIModel.findMany({
    where: { provider: { ...ctx.providerWhere, isActive: true, adapter: 'OPENAI_COMPATIBLE' } },
    include: { provider: true }, orderBy: { createdAt: 'asc' },
  });
  const m = models.find((x) => STT_MODEL.test(x.providerModelId));
  if (!m) throw new UserError(ctx.mode === 'PLATFORM'
    ? 'A plataforma ainda não tem um modelo de transcrição liberado. Peça ao administrador.'
    : 'Nenhum modelo de transcrição encontrado. Em Central de IA, conecte um provedor com Whisper (ex.: Groq ou OpenAI) e sincronize os modelos.');
  return { ctx, model: m };
}

const cleanTitle = (s: string) => s.replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 150) || 'Transcrição';

/** Transcreve um arquivo já enviado ao armazenamento do sistema (Vercel Blob). */
export async function transcribeUpload(workspaceId: string, input: { url: string; title?: string; language?: string }, deps: { fetcher?: typeof fetch } = {}): Promise<string> {
  const url = assertOwnBlobUrl(input.url);
  if (input.language && !isLanguage(input.language)) throw new UserError('Idioma inválido.');
  const { ctx, model } = await pickModel(workspaceId);
  if (ctx.mode === 'PLATFORM') {
    const used = await prisma.transcription.aggregate({ where: { workspaceId, createdAt: { gt: new Date(Date.now() - 86400_000) }, status: { not: 'FAILED' } }, _sum: { durationSec: true } });
    if ((used._sum.durationSec ?? 0) >= PLATFORM_DAILY_SECONDS) throw new UserError('Limite diário de transcrição atingido (2 horas). Tente amanhã ou use a sua própria chave em Minhas APIs.');
  }
  const row = await prisma.transcription.create({ data: { workspaceId, source: 'upload', sourceRef: url.toString(), title: cleanTitle(input.title ?? 'Transcrição'), language: input.language ?? null, model: model.providerModelId } });
  try {
    const r = await (deps.fetcher ?? fetch)(url, { signal: AbortSignal.timeout(120_000), redirect: 'error' });
    if (!r.ok) throw new UserError('Não consegui abrir o arquivo enviado.');
    const bytes = new Uint8Array(await r.arrayBuffer());
    if (bytes.byteLength > MAX_UPLOAD_BYTES) throw new UserError('Arquivo grande demais (máx. 150 MB).');
    const { chunks, totalSec } = await splitAudio(bytes);
    const adapter = createAdapter(model.provider.adapter, { baseUrl: model.provider.baseUrl, apiKey: decryptSecret(model.provider.secretCiphertext) });
    if (!adapter.transcribe) throw new UserError('Este provedor não suporta transcrição.');
    const parts: Array<{ offset: number; segments: Segment[] }> = [];
    let lang = input.language;
    for (const [i, c] of chunks.entries()) {
      const t = await adapter.transcribe({ model: model.providerModelId, audio: c.bytes, filename: `parte${i}.mp3`, mime: 'audio/mpeg', language: input.language?.split('-')[0] });
      lang ??= t.language;
      parts.push({ offset: c.offset, segments: t.segments.length ? t.segments : t.text ? [{ start: 0, end: Math.min(600, totalSec - c.offset), text: t.text }] : [] });
    }
    const segments = mergeChunks(parts);
    const text = segments.map((s) => s.text).join(' ').replace(/\s+/g, ' ').trim();
    if (!text) throw new UserError('Não foi detectada fala neste arquivo.');
    const pricing = (model.pricing ?? null) as { perSecond?: number } | null;
    await prisma.transcription.update({ where: { id: row.id }, data: { status: 'DONE', text, segments: segments as unknown as Prisma.InputJsonValue, durationSec: totalSec, language: lang ?? null, costUsd: pricing?.perSecond ? pricing.perSecond * totalSec : null } });
  } catch (e) {
    const msg = e instanceof UserError || e instanceof ProviderError ? e.message : 'Falha ao transcrever o arquivo.';
    await prisma.transcription.update({ where: { id: row.id }, data: { status: 'FAILED', error: msg.slice(0, 300) } });
    throw e instanceof UserError ? e : new UserError(msg);
  }
  return row.id;
}

/** Legendas oficiais de um vídeo do PRÓPRIO canal conectado (captions.list/download). Vídeos de terceiros não são permitidos pela API. */
export async function importOwnCaptions(workspaceId: string, input: { accountId: string; video: string; language?: string }, deps: { fetcher?: typeof fetch } = {}): Promise<string> {
  const id = parseVideoId(input.video);
  if (!id) throw new UserError('Cole o link ou o ID do vídeo do YouTube.');
  const acc = await prisma.socialAccount.findFirst({ where: { id: input.accountId, workspaceId, platform: 'YOUTUBE' } });
  if (!acc) throw new UserError('Canal não encontrado.');
  if (!acc.scopes.some((s) => s.endsWith('youtube.force-ssl'))) throw new UserError('Para ler legendas, reconecte este canal em Contas sociais (nova permissão do YouTube).');
  const f = deps.fetcher ?? fetch;
  const token = await getYoutubeAccessToken(workspaceId, acc.id);
  const H = { Authorization: `Bearer ${token}` };
  const API = 'https://www.googleapis.com/youtube/v3';
  const list = await f(`${API}/captions?part=snippet&videoId=${id}`, { headers: H, signal: AbortSignal.timeout(20_000) });
  if (list.status === 403 || list.status === 404) throw new UserError('O YouTube só entrega legendas de vídeos do canal conectado. Este vídeo não é dele (ou não tem legendas). Para outros vídeos, envie o arquivo.');
  if (!list.ok) throw new UserError(`O YouTube recusou a consulta de legendas (HTTP ${list.status}).`);
  const tracks = ((await list.json()) as { items?: Array<{ id: string; snippet: { language: string; trackKind: string; name?: string } }> }).items ?? [];
  if (!tracks.length) throw new UserError('Este vídeo não tem legendas. Envie o arquivo para transcrever.');
  const want = input.language?.split('-')[0];
  const track = tracks.find((t) => t.snippet.trackKind === 'standard' && (!want || t.snippet.language.startsWith(want))) ?? tracks.find((t) => !want || t.snippet.language.startsWith(want)) ?? tracks[0]!;
  const dl = await f(`${API}/captions/${track.id}?tfmt=srt`, { headers: H, signal: AbortSignal.timeout(30_000) });
  if (!dl.ok) throw new UserError(`Não consegui baixar a legenda (HTTP ${dl.status}). Só o dono do vídeo pode baixar.`);
  const segments = parseSrt(await dl.text());
  if (!segments.length) throw new UserError('A legenda veio vazia.');
  const row = await prisma.transcription.create({
    data: {
      workspaceId, source: 'youtube', sourceRef: id, title: cleanTitle(`Vídeo ${id}`), language: track.snippet.language, status: 'DONE', model: `legendas ${track.snippet.trackKind}`,
      text: segments.map((s) => s.text).join(' '), segments: segments as unknown as Prisma.InputJsonValue, durationSec: segments[segments.length - 1]!.end, costUsd: 0,
    },
  });
  return row.id;
}

export const listTranscriptions = (workspaceId: string) => prisma.transcription.findMany({ where: { workspaceId }, orderBy: { createdAt: 'desc' }, take: 20, select: { id: true, title: true, source: true, status: true, language: true, durationSec: true, error: true, createdAt: true, model: true } });
export const getTranscription = (workspaceId: string, id: string) => prisma.transcription.findFirst({ where: { id, workspaceId } });
export const transcriptionSrt = (segments: unknown) => toSrt(Array.isArray(segments) ? (segments as Segment[]) : []);
