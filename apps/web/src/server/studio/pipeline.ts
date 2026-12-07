import Decimal from 'decimal.js';
import { prisma, Prisma, type VideoProject, type VideoProjectStatus, type VideoScene } from '@social-manager/db';
import { aiContext, PLATFORM_EMPTY_HINT } from '../ai/context';
import { normalizeLanguage } from '../ai/language';
import { isSupported } from '../ai/adapters';
import { pollVideoJob, runAIJob } from '../ai/jobs';
import { ensureReferencePrices } from '../ai/providers';
import { resolveCharacter } from './characters';
import { readPreset } from './preset';
import { estimateCost, parsePricing } from '../ai/pricing';
import { planRoute, RoutingError } from '../ai/routing';
import { TASK_LABEL } from '../ai/types';
import { dec, readSpend } from '../billing/wallet';
import { assertOwnBlobUrl, isOwnBlobUrl } from '../blobUrl';
import { authorizeVideo, refundIfNoSpend } from '../billing/plans';
import { UserError } from '../errors';
import { storeOutput } from '../outputs';
import { mediaStore } from '../storage';
import { autoSchedulePublication, DEFAULT_POST_TIME, type PublishMode } from '../publishing/auto';
import { isValidClock, isValidTimeZone } from '../publishing/time';
import { collectCredits, docPlanStep, docSceneStep, withCredits, type DocDeps } from './doc';
import { docChapterCount, docSceneCount, maxDocSeconds } from './docPrompts';
import { styleOf, STYLES } from './styles';
import { concatSegments, fitImage, renderFinal } from './render';
import {
  MAX_PROMPT_CHARS, NEGATIVE_PROMPT, allowedClipSeconds, castInScene, castPrompt, copyPrompt, matchLibrary, maxStudioScenes, maxStudioSeconds, parseCast, parseCopy, parsePlanScenes, parseScript, planDurations, planPrompt, planScript, portraitPrompt, sceneVideoPrompt, thumbPrompt, type CharacterInfo, type DetectedCharacter,
} from './prompts';

const ACTIVE: VideoProjectStatus[] = ['QUEUED', 'PLANNING', 'GENERATING', 'RENDERING'];
const LOCK_MS = 6 * 60_000;
const MAX_IN_FLIGHT = 3;
const THUMB_MAX_BYTES = 2 * 1024 * 1024;

export interface PipelineDeps {
  /** Modo Documentário: troca as fontes de pesquisa e de mídia (testes). */
  doc?: DocDeps;
  sleep?: (ms: number) => Promise<void>;
  render?: typeof renderFinal;
}
const wait = (d: PipelineDeps) => d.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));

export type Full = VideoProject & {
  scenes: VideoScene[];
  character: { name: string; description: string; referenceUrls: string[]; age: string | null } | null;
  group: { clientId: string | null; defaultFormat: string } | null;
};

const load = (id: string): Promise<Full> =>
  prisma.videoProject.findUniqueOrThrow({
    where: { id },
    include: { scenes: { orderBy: { index: 'asc' } }, character: { select: { name: true, description: true, referenceUrls: true, age: true } }, group: { select: { clientId: true, defaultFormat: true } } },
  });

const charInfo = (p: Full): CharacterInfo | null => (p.character ? { name: p.character.name, description: p.character.description, referenceUrls: p.character.referenceUrls, age: p.character.age } : null);

// ── Elenco do vídeo ───────────────────────────────────────

export interface CastEntry { id: string; name: string; isNew: boolean; portrait: 'pending' | 'done' | 'none' }
export function readCast(raw: unknown): CastEntry[] | null {
  if (!Array.isArray(raw)) return null;
  return raw.flatMap((x): CastEntry[] => (x && typeof x === 'object' && typeof (x as CastEntry).id === 'string' && typeof (x as CastEntry).name === 'string'
    ? [{ id: (x as CastEntry).id, name: (x as CastEntry).name, isNew: !!(x as CastEntry).isNew, portrait: (['pending', 'done', 'none'] as const).includes((x as CastEntry).portrait) ? (x as CastEntry).portrait : 'none' }]
    : []));
}
const jobTag = (p: { id: string }) => `studio:${p.id}`;
/** Espaço da resposta do roteiro: ~250 tokens por clipe (cada clipe vira um prompt de cena), no mínimo 2000. */
const scriptTokens = (clips: number) => Math.min(16_000, Math.max(2000, clips * 250));

// ── Estimativa e criação ──────────────────────────────────

async function routeEstimate(workspaceId: string, task: Parameters<typeof planRoute>[0]['task'], request: Parameters<typeof planRoute>[0]['request']) {
  const ctx = await aiContext(workspaceId);
  await ensureReferencePrices(ctx.prefWorkspaceId);
  const [providers, models, pref] = await Promise.all([
    prisma.aIProvider.findMany({ where: ctx.providerWhere }),
    prisma.aIModel.findMany({ where: { provider: ctx.providerWhere } }),
    prisma.aITaskPreference.findUnique({ where: { workspaceId_task: { workspaceId: ctx.prefWorkspaceId, task } } }),
  ]);
  if (ctx.platformPaid && providers.length === 0) throw new UserError(PLATFORM_EMPTY_HINT);
  try {
    const plan = planRoute({ task, request, providers, models: models.map((m) => ({ ...m, pricing: parsePricing(m.pricing) })), preference: pref, isSupported });
    return { model: plan.entries[0]!.model.displayName, estimate: plan.entries[0]!.estimate };
  } catch (e) {
    if (e instanceof RoutingError) throw new UserError(`Estúdio: ${e.message}`);
    throw e;
  }
}

export interface Readiness { task: 'SCRIPT' | 'CAPTION' | 'IMAGE' | 'VIDEO' | 'NARRATION'; label: string; ok: boolean; model?: string; problem?: string }

/** Confere, ANTES de o usuário clicar em Gerar, se existe modelo ativo para cada etapa do Estúdio. */
export async function studioReadiness(workspaceId: string, tasks: ReadonlyArray<Readiness['task']> = ['SCRIPT', 'CAPTION', 'IMAGE', 'VIDEO']): Promise<Readiness[]> {
  return Promise.all(tasks.map(async (task): Promise<Readiness> => {
    try {
      const r = await routeEstimate(workspaceId, task, { prompt: 'x', params: task === 'VIDEO' ? { durationSec: 1 } : task === 'IMAGE' ? { imageCount: 1 } : task === 'NARRATION' ? {} : { maxOutputTokens: 500 } });
      return { task, label: TASK_LABEL[task], ok: true, model: r.model };
    } catch (e) {
      if (e instanceof UserError) return { task, label: TASK_LABEL[task], ok: false, problem: 'nenhum modelo ativo' };
      throw e;
    }
  }));
}

/** Custo máximo do vídeo inteiro (roteiro + textos + thumbnail + clipes) e checagem de saldo ANTES de gastar qualquer coisa. */
export async function estimateProject(workspaceId: string, o: { idea: string; durations: number[]; scriptMode?: boolean; autoCast?: boolean; doc?: { scenes: number; seconds: number; sourceMode: string; voice: boolean } }) {
  const totalSeconds = o.durations.reduce((a, b) => a + b, 0);
  type Item = { task: Parameters<typeof planRoute>[0]['task']; req: Parameters<typeof planRoute>[0]['request']; optional?: boolean };
  const items: Item[] = o.doc
    ? [
        // estrutura + um chamado por capítulo; textos; thumbnail (opcional: sem modelo de imagem o vídeo sai sem ela); imagens de IA; narração
        ...Array.from({ length: 1 + docChapterCount(o.doc.scenes) }, (): Item => ({ task: 'SCRIPT', req: { prompt: o.idea, params: { maxOutputTokens: 5300 } } })),
        { task: 'CAPTION', req: { prompt: o.idea, params: { maxOutputTokens: 1000 } } },
        { task: 'IMAGE', req: { prompt: o.idea, params: { imageCount: 1 } }, optional: o.doc.sourceMode === 'STOCK' },
        ...(o.doc.sourceMode === 'AI' || o.doc.sourceMode === 'MIXED'
          ? [{ task: 'IMAGE' as const, req: { prompt: o.idea, params: { imageCount: o.doc.sourceMode === 'AI' ? o.doc.scenes : Math.ceil(o.doc.scenes / 3) } }, optional: o.doc.sourceMode === 'MIXED' }]
          : []),
        ...(o.doc.voice ? [{ task: 'NARRATION' as const, req: { prompt: 'x'.repeat(Math.round(o.doc.seconds * 15)), params: {} } }] : []),
      ]
    : [
        { task: 'SCRIPT', req: { prompt: o.idea, params: { maxOutputTokens: scriptTokens(o.durations.length) } } },
        { task: 'CAPTION', req: { prompt: o.idea, params: { maxOutputTokens: 1000 } } },
        { task: 'IMAGE', req: { prompt: o.idea, params: { imageCount: 1 } } },
        { task: 'VIDEO', req: { prompt: o.idea, params: { durationSec: totalSeconds } } },
        // elenco: uma leitura do roteiro + (no máximo) 3 retratos de personagens novos
        ...(o.autoCast === false ? [] : [
          { task: 'SCRIPT' as const, req: { prompt: o.idea, params: { maxOutputTokens: 1800 } } },
          ...[0, 1, 2].map((): Item => ({ task: 'IMAGE', req: { prompt: 'retrato do personagem', params: { imageCount: 1 } } })),
        ]),
      ];
  const wallet = await prisma.wallet.findUniqueOrThrow({ where: { workspaceId } });
  const platformPaid = (await aiContext(workspaceId)).platformPaid;
  let total = new Decimal(0);
  const parts: Record<string, { model: string; cost: Decimal | null }> = {};
  for (const it of items) {
    let r: Awaited<ReturnType<typeof routeEstimate>>;
    try {
      r = await routeEstimate(workspaceId, it.task, it.req);
    } catch (e) {
      if (it.optional && e instanceof UserError) continue; // sem modelo para uma etapa opcional: segue sem ela
      throw e;
    }
    // Modelo da plataforma sem preço: o custo não seria controlado, então bloqueia (a equipe precisa cadastrar o preço).
    if (r.estimate === null && (platformPaid || !wallet.allowUnpricedModels)) {
      throw new UserError(`O modelo "${r.model}" (${TASK_LABEL[it.task]}) não tem preço cadastrado. Informe o preço em Central de IA → Modelos para o custo poder ser controlado.`);
    }
    parts[it.task] = { model: r.model, cost: parts[it.task] ? (parts[it.task]!.cost ?? new Decimal(0)).add(r.estimate ?? 0) : r.estimate };
    total = total.add(r.estimate ?? 0);
  }
  const spend = await readSpend(prisma, workspaceId);
  const free = dec(wallet.balance).sub(spend.reserved);
  return { total, free, parts, totalSeconds, platformPaid };
}

export interface CreateProjectInput {
  workspaceId: string;
  prompt: string;
  targetSeconds: number;
  groupId?: string | null;
  /** Perfil/canal para o qual o vídeo é criado: define o personagem (e o destino sugerido ao publicar). */
  accountId?: string | null;
  /** undefined = usa o personagem fixo do perfil/canal ou do grupo; null = sem personagem; id = este personagem. */
  characterId?: string | null;
  aspect?: '9:16' | '16:9';
  /** A IA lê o roteiro, reaproveita personagens da biblioteca pelo nome e cria os novos (padrão: sim). */
  autoCast?: boolean;
  /** Quando o vídeo ficar pronto: NONE (padrão aqui) | NEXT_DAY (dia seguinte no horário padrão) | AT (data e hora escolhidas). Precisa de perfil/canal ou grupo. */
  publishMode?: PublishMode;
  /** NEXT_DAY: "HH:MM" no fuso do usuário (padrão 08:30). */
  publishTime?: string;
  /** AT: instante escolhido. */
  publishAt?: Date | null;
  /** Fuso do usuário (para "amanhã às 8h30" ser o amanhã dele). */
  timezone?: string;
  /** "AI" (padrão) = cenas de vídeo de IA (Veo); "DOC" = vídeo longo montado com mídia real da internet, imagens de IA e narração opcional. */
  mode?: 'AI' | 'DOC';
  /** DOC: de onde vêm as imagens/vídeos: STOCK (internet), AI (imagens de IA) ou MIXED (internet e, se faltar, IA). */
  sourceMode?: 'STOCK' | 'AI' | 'MIXED';
  /** DOC: estilo de edição (chave de STYLES). */
  style?: string;
  /** DOC: "none" (texto na tela) ou "tts" (narração por IA). */
  voice?: string;
  /** Idioma do roteiro, da narração, dos títulos e da pesquisa (código de LANGUAGES; padrão pt-BR). */
  language?: string;
}

export async function createVideoProject(input: CreateProjectInput) {
  const prompt = input.prompt.trim();
  if (prompt.length < 5) throw new UserError('Escreva a ideia do vídeo (pelo menos 5 caracteres).');
  if (prompt.length > MAX_PROMPT_CHARS) throw new UserError(`O texto passa de ${MAX_PROMPT_CHARS} caracteres.`);
  const max = maxStudioSeconds();

  const isDoc = input.mode === 'DOC';
  const docMax = maxDocSeconds();
  // Roteiro pronto (CENA 01 … Duração: N segundos): as cenas e as durações vêm do próprio roteiro. (Modo vídeo longo: o texto é o tema/roteiro livre.)
  const script = isDoc ? null : parseScript(prompt);
  const plan = script ? planScript(script, allowedClipSeconds()) : null;
  let target = Math.round(input.targetSeconds);
  if (isDoc) {
    if (!Number.isFinite(target) || target < 20 || target > docMax) throw new UserError(`O vídeo longo deve ter entre 20 segundos e ${Math.round(docMax / 60)} minutos.`);
  } else if (plan) {
    target = plan.totalSeconds;
    if (target > max) throw new UserError(`O roteiro soma ${target}s e o máximo por vídeo é ${max}s. Divida em dois vídeos (ou aumente STUDIO_MAX_SECONDS no servidor).`);
    if (plan.durations.length > maxStudioScenes()) throw new UserError(`O roteiro precisa de ${plan.durations.length} clipes e o máximo é ${maxStudioScenes()}. Divida em dois vídeos.`);
  } else if (!Number.isFinite(target) || target < 3 || target > max) {
    throw new UserError(`A duração deve ficar entre 3 e ${max} segundos.`);
  }

  const group = input.groupId ? await prisma.accountGroup.findFirst({ where: { id: input.groupId, workspaceId: input.workspaceId } }) : null;
  if (input.groupId && !group) throw new UserError('Grupo não encontrado.');
  const account = input.accountId ? await prisma.socialAccount.findFirst({ where: { id: input.accountId, workspaceId: input.workspaceId }, select: { id: true, videoPreset: true } }) : null;
  if (input.accountId && !account) throw new UserError('Perfil/canal não encontrado.');
  const characterId = input.characterId === undefined ? (await resolveCharacter(input.workspaceId, { accountId: account?.id, groupId: group?.id })).characterId : input.characterId;
  if (characterId && !(await prisma.character.count({ where: { id: characterId, workspaceId: input.workspaceId } }))) throw new UserError('Personagem não encontrado.');
  // formato: o escolhido > o perfil de vídeo salvo do perfil/canal > o do grupo > vertical
  const savedAspect = readPreset(account?.videoPreset)?.aspect ?? readPreset(group?.videoPreset)?.aspect;
  const aspect = input.aspect ?? savedAspect ?? (group?.defaultFormat === 'HORIZONTAL_16_9' ? '16:9' : '9:16');

  const publishMode: PublishMode = input.publishMode ?? 'NONE';
  if (publishMode !== 'NONE' && !group && !account) throw new UserError('Para deixar o vídeo agendado, escolha o perfil, canal ou grupo em "Para qual perfil, canal ou grupo?".');
  if (publishMode === 'AT' && (!input.publishAt || Number.isNaN(input.publishAt.getTime()) || input.publishAt.getTime() < Date.now() + 60_000)) throw new UserError('Escolha uma data e hora de postagem no futuro (ou deixe "amanhã").');
  const publishTime = isValidClock(input.publishTime) ? input.publishTime : DEFAULT_POST_TIME;

  const sourceMode = input.sourceMode === 'STOCK' || input.sourceMode === 'AI' ? input.sourceMode : 'MIXED';
  const style = STYLES[input.style ?? ''] ? input.style! : 'documentary';
  const voice = input.voice && input.voice !== 'none' ? 'tts' : 'none';
  const docScenes = isDoc ? docSceneCount(target, styleOf(style)) : 0;
  const durations = isDoc ? [] : plan ? plan.durations : planDurations(target, allowedClipSeconds());
  const autoCast = !isDoc && input.autoCast !== false; // vídeo longo não usa elenco de personagens
  const est = await estimateProject(input.workspaceId, { idea: prompt, durations, scriptMode: !!plan, autoCast, ...(isDoc ? { doc: { scenes: docScenes, seconds: target, sourceMode, voice: voice === 'tts' } } : {}) });
  if (!est.platformPaid && est.free.lt(est.total)) {
    throw new UserError(`Saldo insuficiente para este vídeo: custo máximo estimado US$ ${est.total.toFixed(2)} (${durations.length} cena(s), ${est.totalSeconds}s de vídeo); disponível US$ ${est.free.toFixed(2)}. Registre crédito em Custos.`);
  }

  // Cria o projeto e cobra os créditos do plano NA MESMA transação: se o plano negar, nada é criado e nada é cobrado.
  const p = await prisma.$transaction(async (tx) => {
    const created = await tx.videoProject.create({
    data: {
      workspaceId: input.workspaceId, groupId: group?.id ?? null, accountId: account?.id ?? null, characterId: isDoc ? null : characterId, prompt, targetSeconds: target, aspect,
      status: 'QUEUED', step: 'Na fila', estimatedCost: est.total.toString(), autoCast,
      language: normalizeLanguage(input.language),
      ...(isDoc ? { mode: 'DOC', sourceMode, style, voice } : {}),
      publishMode, publishTime, publishAt: publishMode === 'AT' ? input.publishAt! : null, timezone: isValidTimeZone(input.timezone) ? input.timezone : null,
      ...(autoCast ? {} : { cast: [] }),
      ...(isDoc ? {} : { scenes: { create: durations.map((seconds, index) => ({ index, seconds, prompt: '' })) } }),
    },
    select: { id: true },
    });
    await authorizeVideo(tx, { workspaceId: input.workspaceId, projectId: created.id, durationSec: isDoc ? target : durations.reduce((a, b) => a + b, 0) || target });
    return created;
  });
  return { id: p.id, estimatedCost: est.total, durations, scenes: isDoc ? docScenes : durations.length };
}

// ── Avanço ────────────────────────────────────────────────

const setStep = (id: string, step: string, status?: VideoProjectStatus) => prisma.videoProject.update({ where: { id }, data: { step, ...(status ? { status } : {}) } });
const fail = async (id: string, message: string) => {
  const p = await prisma.videoProject.update({ where: { id }, data: { status: 'FAILED', step: 'Falhou', error: message.slice(0, 500) }, select: { workspaceId: true } });
  // Falhou antes de o provedor gerar qualquer coisa: devolve os créditos (o "Tentar de novo" cobra de novo, uma vez).
  await refundIfNoSpend(p.workspaceId, id, 'Estorno: vídeo falhou antes de gerar mídia').catch(() => {});
  return p;
};

/**
 * Avança o projeto o máximo possível até `deadlineMs`. Seguro para chamar de vários lugares ao mesmo tempo (cron, navegador):
 * só um executa por vez (trava com validade). Cada chamada é idempotente e retoma de onde parou.
 */
export async function advanceProject(projectId: string, opts: { deadlineMs?: number; deps?: PipelineDeps } = {}): Promise<Full> {
  const now = new Date();
  const claimed = await prisma.videoProject.updateMany({
    where: { id: projectId, status: { in: ACTIVE }, OR: [{ lockedUntil: null }, { lockedUntil: { lt: now } }] },
    data: { lockedUntil: new Date(now.getTime() + LOCK_MS) },
  });
  if (claimed.count === 0) return load(projectId);

  const deps = opts.deps ?? {};
  const deadline = Date.now() + (opts.deadlineMs ?? 25_000);
  try {
    await runSteps(projectId, deadline, deps);
  } catch (e) {
    const known = e instanceof UserError;
    if (!known) console.error('[studio]', projectId, e);
    await fail(projectId, known ? (e as Error).message : 'Falha interna no estúdio. Veja os logs do servidor.');
  } finally {
    await prisma.videoProject.update({ where: { id: projectId }, data: { lockedUntil: null } }).catch(() => {});
  }
  return load(projectId);
}

const docHelpers = { askJson, setStep, jobTag };

/** Um passo do vídeo longo. Devolve true quando a rodada acabou (pronto, falhou ou sem tempo); false = chame de novo. */
async function runDocSteps(p: Full, deadline: number, deps: PipelineDeps): Promise<boolean> {
  if (p.scenes.length === 0) { await docPlanStep(p, docHelpers, deps.doc); return false; }
  if (!p.thumbJobId && !p.thumbError && p.titles.length) await thumbStep(p);
  p = await load(p.id);
  await docSceneStep(p, docHelpers, deadline, deps.doc);
  p = await load(p.id);
  const sc = p.scenes;
  if (sc.every((s) => s.status === 'DONE')) { await renderStep(p, deps); return true; }
  if (!sc.some((s) => s.status === 'PENDING') && sc.some((s) => s.status === 'FAILED')) {
    await fail(p.id, `${sc.filter((s) => s.status === 'FAILED').length} cena(s) falharam. Veja o motivo em cada cena e use "Tentar de novo".`);
    return true;
  }
  return Date.now() >= deadline - 2000;
}

async function runSteps(projectId: string, deadline: number, deps: PipelineDeps) {
  for (;;) {
    let p = await load(projectId);
    if (!ACTIVE.includes(p.status)) return;

    if (p.mode === 'DOC') { if (await runDocSteps(p, deadline, deps)) return; continue; }

    if (p.autoCast && p.cast === null) { await castStep(p); continue; }
    const pendingPortrait = readCast(p.cast)?.find((c) => c.portrait === 'pending');
    if (pendingPortrait) { await portraitStep(p, pendingPortrait); continue; }
    if (p.scenes.some((s) => !s.prompt)) { await planStep(p); continue; }
    if (!p.thumbJobId && !p.thumbError && p.titles.length) await thumbStep(p);

    p = await load(projectId);
    const inflight = p.scenes.filter((s) => s.status === 'SUBMITTED').length;
    let slots = MAX_IN_FLIGHT - inflight;
    for (const s of p.scenes.filter((x) => x.status === 'PENDING')) {
      if (slots-- <= 0) break;
      await submitScene(p, s);
    }

    p = await load(projectId);
    for (const s of p.scenes.filter((x) => x.status === 'SUBMITTED')) await pollScene(s);

    p = await load(projectId);
    const sc = p.scenes;
    if (sc.every((s) => s.status === 'DONE')) { await renderStep(p, deps); return; }
    if (!sc.some((s) => s.status === 'PENDING' || s.status === 'SUBMITTED') && sc.some((s) => s.status === 'FAILED')) {
      await fail(projectId, `${sc.filter((s) => s.status === 'FAILED').length} cena(s) falharam. Veja o motivo em cada cena e use "Tentar de novo".`);
      return;
    }
    const left = deadline - Date.now();
    if (left <= 2000) return;
    await setStep(projectId, `Gerando as cenas (${sc.filter((s) => s.status === 'DONE').length}/${sc.length} prontas)…`, 'GENERATING');
    await wait(deps)(Math.min(Number(process.env.STUDIO_POLL_INTERVAL_MS) > 0 ? Number(process.env.STUDIO_POLL_INTERVAL_MS) : 10_000, left - 1000));
  }
}

/** Pede o JSON à IA; se vier inválido, tenta mais uma vez dizendo o que faltou. */
async function askJson<T>(p: Full, task: 'SCRIPT' | 'CAPTION', req: { system: string; prompt: string }, parse: (text: string) => T, maxOutputTokens = 2000): Promise<T> {
  let prompt = req.prompt;
  let lastError = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    const id = await runAIJob({
      workspaceId: p.workspaceId, clientId: p.group?.clientId ?? null, requestedBy: jobTag(p), task, prompt,
      params: { system: req.system, maxOutputTokens, temperature: 0.8 },
    });
    const job = await prisma.aIJob.findUniqueOrThrow({ where: { id } });
    if (job.status !== 'SUCCEEDED' || !job.outputText) throw new UserError(`${TASK_LABEL[task]}: ${job.errorMessage ?? 'a IA não respondeu'}`);
    try {
      return parse(job.outputText);
    } catch (e) {
      lastError = (e as Error).message;
      prompt = `${req.prompt}\n\nA resposta anterior foi recusada (${lastError}). Refaça seguindo EXATAMENTE o formato JSON pedido.`;
    }
  }
  throw new UserError(`${TASK_LABEL[task]}: a IA não devolveu o formato esperado (${lastError}). Tente de novo ou escolha outro modelo em Central de IA.`);
}

/** Elenco: a IA lê o roteiro, reaproveita personagens da biblioteca pelo nome e cria os novos (descrição + idade). */
async function castStep(p: Full) {
  await setStep(p.id, 'Montando o elenco (personagens do roteiro)…', 'PLANNING');
  const library = await prisma.character.findMany({ where: { workspaceId: p.workspaceId }, orderBy: { name: 'asc' }, select: { id: true, name: true, description: true, age: true, homeAccountId: true, homeGroupId: true } });
  const inChannel = (c: { homeAccountId: string | null; homeGroupId: string | null }) => (!!p.accountId && c.homeAccountId === p.accountId) || (!!p.groupId && c.homeGroupId === p.groupId);
  const lib = library.map((c) => ({ id: c.id, name: c.name, description: c.description, age: c.age, inChannelCast: inChannel(c) })).sort((a, z) => Number(!!z.inChannelCast) - Number(!!a.inChannelCast));

  let detected: DetectedCharacter[] = [];
  try {
    detected = await askJson(p, 'SCRIPT', castPrompt({ script: p.prompt, library: lib }), parseCast, 1800);
  } catch (e) {
    if (!(e instanceof UserError)) throw e; // o elenco é um extra: se a IA falhar aqui o vídeo segue com o personagem fixo
  }

  const pool: Array<{ id: string; name: string }> = [...library];
  const entries: CastEntry[] = [];
  let portraits = 0;
  for (const d of detected) {
    const hit = matchLibrary(d, pool);
    if (hit) {
      if (!entries.some((x) => x.id === hit.id)) entries.push({ id: hit.id, name: hit.name, isNew: false, portrait: 'none' });
      continue;
    }
    const description = d.description.length >= 10 ? d.description : `Character named ${d.name}${d.role ? `, ${d.role}` : ''}, with a consistent recognizable look in every scene`;
    let created: { id: string; name: string };
    try {
      created = await prisma.character.create({ data: { workspaceId: p.workspaceId, name: d.name, description, age: d.age, homeAccountId: p.accountId, homeGroupId: p.groupId }, select: { id: true, name: true } });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') { // outro vídeo criou o mesmo nome agora: usa esse
        const same = await prisma.character.findFirst({ where: { workspaceId: p.workspaceId, name: d.name }, select: { id: true, name: true } });
        if (same) { if (!entries.some((x) => x.id === same.id)) entries.push({ id: same.id, name: same.name, isNew: false, portrait: 'none' }); continue; }
      }
      throw e;
    }
    pool.push(created);
    entries.push({ id: created.id, name: created.name, isNew: true, portrait: portraits++ < 3 ? 'pending' : 'none' });
  }
  await prisma.videoProject.update({
    where: { id: p.id },
    data: { cast: entries as unknown as Prisma.InputJsonValue, ...(!p.characterId && entries[0] ? { characterId: entries[0].id } : {}) },
  });
}

/** Retrato do personagem novo (opcional): vira a imagem de referência quando a cena tem só ele. Falhar aqui não derruba o vídeo. */
async function portraitStep(p: Full, entry: CastEntry) {
  await setStep(p.id, `Criando a imagem de ${entry.name}…`, 'PLANNING');
  let portrait: CastEntry['portrait'] = 'none';
  try {
    const c = await prisma.character.findUnique({ where: { id: entry.id } });
    if (c) {
      const id = await runAIJob({
        workspaceId: p.workspaceId, clientId: p.group?.clientId ?? null, requestedBy: jobTag(p), task: 'IMAGE',
        prompt: portraitPrompt({ name: c.name, description: c.description, age: c.age, aspect: p.aspect }),
        params: { imageSize: p.aspect === '9:16' ? '1024x1536' : '1536x1024' },
      });
      const job = await prisma.aIJob.findUniqueOrThrow({ where: { id } });
      // só imagens guardadas no nosso Blob servem de referência para o vídeo (o Google precisa de um endereço público)
      if (job.status === 'SUCCEEDED' && job.outputUrl && isOwnBlobUrl(job.outputUrl)) {
        await prisma.character.update({ where: { id: c.id }, data: { referenceUrls: [job.outputUrl] } });
        portrait = 'done';
      }
    }
  } catch (e) {
    if (!(e instanceof UserError)) console.error('[studio-portrait]', p.id, e);
  }
  const cast = (readCast(p.cast) ?? []).map((x) => (x.id === entry.id ? { ...x, portrait } : x));
  await prisma.videoProject.update({ where: { id: p.id }, data: { cast: cast as unknown as Prisma.InputJsonValue } });
}

async function planStep(p: Full) {
  await setStep(p.id, 'Escrevendo o roteiro das cenas…', 'PLANNING');
  const fixed = charInfo(p);
  const cast = readCast(p.cast) ?? [];
  const members = cast.length
    ? await prisma.character.findMany({ where: { id: { in: cast.map((c) => c.id) }, workspaceId: p.workspaceId }, select: { id: true, name: true, description: true, referenceUrls: true, age: true } })
    : [];
  // quem entra no prompt do roteirista: o elenco; o personagem fixo que ficou fora do elenco vale em TODAS as cenas (como sempre)
  const fixedOutsideCast = fixed && p.characterId && !cast.some((c) => c.id === p.characterId) ? fixed : null;
  const roster: Array<CharacterInfo & { id: string }> = cast.flatMap((c) => { const m = members.find((x) => x.id === c.id); return m ? [{ id: m.id, name: m.name, description: m.description, referenceUrls: m.referenceUrls, age: m.age }] : []; });
  const durations = p.scenes.map((s) => s.seconds);
  const parsed = parseScript(p.prompt);
  const script = parsed ? { parsed, perScene: planScript(parsed, allowedClipSeconds()).perScene } : undefined;
  // se as cenas gravadas não batem com o roteiro (configuração do Veo mudou), trata como ideia livre
  const useScript = script && script.perScene.flat().join() === durations.join() ? script : undefined;
  const castForPrompt = [...(fixedOutsideCast ? [fixedOutsideCast] : []), ...roster];
  const visuals = await askJson(p, 'SCRIPT', planPrompt({ language: p.language, idea: p.prompt, character: fixed, cast: castForPrompt.length ? castForPrompt : undefined, durations, aspect: p.aspect, script: useScript }), (t) => parsePlanScenes(t, durations.length), scriptTokens(durations.length));
  await setStep(p.id, 'Escrevendo título, descrição, tags e hashtags…');
  const copy = await askJson(p, 'CAPTION', copyPrompt({ language: p.language, idea: p.prompt, character: fixed, scenes: visuals.map((v) => v.visual) }), parseCopy);

  // texto do roteiro de cada clipe (para achar quem aparece mesmo que a IA esqueça de marcar)
  const clipText: string[] = useScript ? useScript.parsed.scenes.flatMap((sc, i) => useScript.perScene[i]!.map(() => sc.text)) : [];
  const perScene = visuals.map((v, i) => {
    const names = castInScene({ visual: v.visual, sceneText: clipText[i], marked: v.characters, cast: roster });
    const inScene = roster.filter((r) => names.includes(r.name));
    const chars: CharacterInfo[] = [...(fixedOutsideCast ? [fixedOutsideCast] : []), ...inScene];
    // imagem de referência só quando há UM personagem na cena (com mais de um, a imagem de um deles apagaria o outro)
    const ref = chars.length === 1 ? chars[0]!.referenceUrls[0] ?? null : null;
    return { chars, ref };
  });

  await prisma.$transaction([
    ...p.scenes.map((s, i) => prisma.videoScene.update({ where: { id: s.id }, data: { prompt: sceneVideoPrompt({ visual: visuals[i]!.visual, characters: perScene[i]!.chars, index: i, total: durations.length }), castNames: perScene[i]!.chars.map((c) => c.name), refUrl: perScene[i]!.ref } })),
    prisma.videoProject.update({
      where: { id: p.id },
      data: { titles: copy.titles, selectedTitle: copy.titles[0], description: copy.description, tags: copy.tags, hashtags: copy.hashtags, status: 'GENERATING', step: 'Gerando as cenas…' },
    }),
  ]);
}

export async function makeThumbnail(p: Full) {
  const title = p.selectedTitle ?? p.titles[0] ?? p.prompt.slice(0, 80);
  const firstScene = p.scenes[0]?.prompt.split('\n').slice(-2, -1)[0] ?? p.prompt;
  try {
    const id = await runAIJob({
      workspaceId: p.workspaceId, clientId: p.group?.clientId ?? null, requestedBy: jobTag(p), task: 'IMAGE',
      prompt: thumbPrompt({ title, character: charInfo(p), scene: firstScene, aspect: p.aspect }),
      params: { imageSize: p.aspect === '9:16' ? '1024x1536' : '1536x1024', referenceImageUrls: p.character?.referenceUrls ?? [] },
    });
    const job = await prisma.aIJob.findUniqueOrThrow({ where: { id } });
    if (job.status !== 'SUCCEEDED') throw new UserError(job.errorMessage ?? 'a IA de imagem falhou');
    let url = job.outputUrl ?? `/api/ai/jobs/${job.id}/output`;
    // O YouTube só aceita thumbnail de até 2 MB e a imagem da IA costuma passar disso: comprime aqui (onde há FFmpeg),
    // assim a publicação nunca depende dele.
    try {
      const original = job.outputUrl ? new Uint8Array(await (await fetch(assertOwnBlobUrl(job.outputUrl, 'thumbnail'), { signal: AbortSignal.timeout(30_000), redirect: 'error' })).arrayBuffer()) : job.outputStorageKey ? await mediaStore.get(job.outputStorageKey) : null;
      if (original) {
        const fit = await fitImage(original, THUMB_MAX_BYTES);
        if (fit && fit.bytes !== original) {
          const stored = await storeOutput({ key: `studio/${p.workspaceId}/${p.id}-thumb.jpg`, bytes: fit.bytes, mime: fit.mime });
          url = stored.url ?? url;
        }
      }
    } catch (e) {
      console.error('[studio-thumb-fit]', p.id, e); // mantém a original: o YouTube avisará se não couber
    }
    await prisma.videoProject.update({ where: { id: p.id }, data: { thumbJobId: job.id, thumbUrl: url, thumbError: null } });
  } catch (e) {
    // a thumbnail não é essencial: o vídeo segue, e dá para regenerar depois
    await prisma.videoProject.update({ where: { id: p.id }, data: { thumbError: (e instanceof UserError ? e.message : 'Falha ao gerar a thumbnail.').slice(0, 300) } });
  }
}
const thumbStep = (p: Full) => makeThumbnail(p);

/** Imagem de referência da cena: a gravada no planejamento; projetos antigos (sem elenco) usam a do personagem fixo. */
const sceneReference = (p: Full, s: VideoScene): string[] => (s.refUrl ? [s.refUrl] : p.cast === null ? p.character?.referenceUrls.slice(0, 1) ?? [] : []);

async function submitScene(p: Full, s: VideoScene) {
  try {
    const jobId = await runAIJob({
      workspaceId: p.workspaceId, clientId: p.group?.clientId ?? null, requestedBy: jobTag(p), task: 'VIDEO', prompt: s.prompt,
      params: { durationSec: s.seconds, aspectRatio: p.aspect, negativePrompt: NEGATIVE_PROMPT, referenceImageUrls: sceneReference(p, s) },
    });
    const job = await prisma.aIJob.findUniqueOrThrow({ where: { id: jobId } });
    if (job.status === 'FAILED') throw new UserError(job.errorMessage ?? 'o envio da cena falhou');
    await prisma.videoScene.update({ where: { id: s.id }, data: { status: 'SUBMITTED', aiJobId: jobId, error: null, attempts: { increment: 1 } } });
  } catch (e) {
    await prisma.videoScene.update({ where: { id: s.id }, data: { status: 'FAILED', error: (e instanceof UserError ? e.message : 'Falha ao enviar a cena.').slice(0, 400), attempts: { increment: 1 } } });
  }
}

async function pollScene(s: VideoScene) {
  if (!s.aiJobId) { await prisma.videoScene.update({ where: { id: s.id }, data: { status: 'FAILED', error: 'Cena sem job de vídeo.' } }); return; }
  const state = await pollVideoJob(s.aiJobId);
  if (state === 'RUNNING') return;
  const job = await prisma.aIJob.findUniqueOrThrow({ where: { id: s.aiJobId } });
  if (state === 'SUCCEEDED') {
    const clipUrl = job.outputUrl ?? (job.outputStorageKey ? `local:${job.outputStorageKey}` : null);
    await prisma.videoScene.update({ where: { id: s.id }, data: clipUrl ? { status: 'DONE', clipUrl, error: null } : { status: 'FAILED', error: 'O clipe foi gerado mas não foi guardado.' } });
  } else {
    await prisma.videoScene.update({ where: { id: s.id }, data: { status: 'FAILED', error: (job.errorMessage ?? 'A cena falhou.').slice(0, 400) } });
  }
}

async function readClip(url: string): Promise<Uint8Array> {
  if (url.startsWith('local:')) {
    const b = await mediaStore.get(url.slice(6));
    if (!b) throw new UserError('Um clipe sumiu do armazenamento. Gere a cena de novo.');
    return b;
  }
  assertOwnBlobUrl(url, 'clipe');
  const res = await fetch(url, { signal: AbortSignal.timeout(120_000), redirect: 'error' }).catch((e: Error) => { throw new UserError(`Não foi possível baixar um clipe: ${e.message}`); });
  if (!res.ok) throw new UserError(`Não foi possível baixar um clipe (HTTP ${res.status}).`);
  return new Uint8Array(await res.arrayBuffer());
}

async function renderStep(p: Full, deps: PipelineDeps) {
  await setStep(p.id, 'Montando o vídeo final…', 'RENDERING');
  try {
    const clips = await Promise.all(p.scenes.map((s) => readClip(s.clipUrl!)));
    // vídeo longo: as cenas já vêm editadas e se juntam sem recortar; cenas de IA (Veo): ajusta à duração pedida
    const out = p.mode === 'DOC' ? await concatSegments(clips) : await (deps.render ?? renderFinal)({ clips, targetSeconds: p.targetSeconds });
    const stored = await storeOutput({ key: `studio/${p.workspaceId}/${p.id}.mp4`, bytes: out.bytes, mime: 'video/mp4' });
    const title = (p.selectedTitle ?? p.titles[0] ?? 'video').replace(/[^\p{L}\p{N} _-]+/gu, '').trim().slice(0, 80) || 'video';
    const media = await prisma.mediaAsset.create({
      data: {
        workspaceId: p.workspaceId, name: `${title}.mp4`, storageKey: stored.url ? new URL(stored.url).pathname.replace(/^\//, '') : stored.storageKey!, url: stored.url ?? null,
        mimeType: 'video/mp4', sizeBytes: BigInt(out.bytes.length), width: out.width || null, height: out.height || null, durationSec: out.seconds || p.targetSeconds,
        format: p.aspect === '9:16' ? 'VERTICAL_9_16' : 'HORIZONTAL_16_9',
      },
    });
    await prisma.videoProject.update({
      where: { id: p.id },
      data: {
        status: 'READY', step: 'Pronto', error: out.note ?? null, finalUrl: stored.url ?? `/api/studio/projects/${p.id}/final`, finalMediaId: media.id,
        ...(p.mode === 'DOC' ? (() => { const credits = collectCredits(p.scenes, p.research); return { credits, description: withCredits(p.description, credits) }; })() : {}),
      },
    });
    // com título, descrição, tags e hashtags prontos, o vídeo já entra na agenda (nunca derruba o vídeo)
    await autoSchedulePublication(p.id).catch((e) => console.error('[studio-auto-schedule]', p.id, e));
  } catch (e) {
    await fail(p.id, e instanceof UserError ? e.message : `Não foi possível montar o vídeo: ${(e as Error).message}`);
  }
}

// ── Ações do usuário ──────────────────────────────────────

/** Tenta de novo o que falhou: cenas com falha voltam para a fila; sem cena falha, refaz a montagem. */
export async function resumeProject(workspaceId: string, id: string) {
  const p = await prisma.videoProject.findFirst({ where: { id, workspaceId }, include: { scenes: true } });
  if (!p) throw new UserError('Projeto não encontrado.');
  if (p.status !== 'FAILED') throw new UserError('Só dá para retomar um projeto que falhou.');
  const failed = p.scenes.filter((s) => s.status === 'FAILED');
  const unplanned = p.scenes.length === 0 || p.scenes.some((s) => !s.prompt);
  await prisma.$transaction(async (tx) => {
    // Se os créditos já foram devolvidos, retomar cobra de novo (uma única vez); com cobrança ativa não cobra nada.
    // Se o plano negar (limite semanal, saldo), nada muda e o projeto continua "falhou".
    await authorizeVideo(tx, { workspaceId, projectId: id, durationSec: p.targetSeconds });
    if (failed.length) await tx.videoScene.updateMany({ where: { id: { in: failed.map((s) => s.id) } }, data: { status: 'PENDING', error: null } });
    await tx.videoProject.update({ where: { id }, data: { status: unplanned ? 'QUEUED' : failed.length ? 'GENERATING' : 'RENDERING', error: null, step: 'Retomando…', lockedUntil: null } });
  });
}

export const MAX_SCENE_ATTEMPTS = 6;

/** Editor: refaz UMA cena de um vídeo longo (narração, busca de mídia e/ou descrição visual) e remonta o final. Não cobra minutos de vídeo de novo. */
export async function regenerateScene(workspaceId: string, projectId: string, sceneId: string, edit: { narration?: string; query?: string; visual?: string }) {
  const p = await prisma.videoProject.findFirst({ where: { id: projectId, workspaceId }, include: { scenes: true } });
  if (!p) throw new UserError('Projeto não encontrado.');
  if (p.mode !== 'DOC') throw new UserError('Refazer cena avulsa está disponível para vídeos longos (documentário).');
  if (p.status !== 'READY' && p.status !== 'FAILED') throw new UserError('Espere o vídeo terminar para refazer uma cena.');
  const s = p.scenes.find((x) => x.id === sceneId);
  if (!s) throw new UserError('Cena não encontrada.');
  if (s.attempts >= MAX_SCENE_ATTEMPTS) throw new UserError('Esta cena já foi refeita muitas vezes. Ajuste o texto ou crie um novo vídeo.');
  const clean = (v: string | undefined, max: number) => (v ?? '').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);
  const narration = clean(edit.narration, 1200), query = clean(edit.query, 120), visual = clean(edit.visual, 400);
  const data: Prisma.VideoSceneUpdateInput = { status: 'PENDING', error: null, clipUrl: null, segmentUrl: null, audioJobId: null };
  if (narration) data.narration = narration;
  if (query) data.query = query;
  if (visual) data.prompt = visual;
  const r = await prisma.videoProject.updateMany({
    where: { id: projectId, workspaceId, status: { in: ['READY', 'FAILED'] } },
    data: { status: 'GENERATING', step: `Refazendo a cena ${s.index + 1}…`, error: null, lockedUntil: null },
  });
  if (r.count === 0) throw new UserError('Espere o vídeo terminar para refazer uma cena.');
  await prisma.videoScene.update({ where: { id: sceneId }, data });
}

/** Cancela: para de criar cenas novas. Cenas já enviadas ao Google continuam e são cobradas por ele. */
export async function cancelProject(workspaceId: string, id: string) {
  const r = await prisma.videoProject.updateMany({ where: { id, workspaceId, status: { in: ACTIVE } }, data: { status: 'CANCELLED', step: 'Cancelado' } });
  if (r.count === 0) throw new UserError('Só dá para cancelar um projeto em andamento.');
  await refundIfNoSpend(workspaceId, id, 'Estorno: vídeo cancelado antes de gerar mídia').catch(() => {});
}

export async function updateProjectCopy(workspaceId: string, id: string, c: { selectedTitle: string; description: string; tags: string; hashtags: string }) {
  const clean = (s: string) => s.replace(/[<>]/g, '').replace(/\s+/g, ' ').trim();
  const title = clean(c.selectedTitle).slice(0, 100);
  if (!title) throw new UserError('O título não pode ficar vazio.');
  const tags = [...new Set(c.tags.split(',').map((t) => clean(t).replace(/^#+/, '')).filter(Boolean))];
  if (tags.join(',').length > 480) throw new UserError('As tags passam de 500 caracteres (limite do YouTube).');
  const hashtags = [...new Set(c.hashtags.split(/[\s,]+/).map((h) => '#' + clean(h).replace(/^#+/, '').replace(/\s+/g, '')).filter((h) => h.length > 1))].slice(0, 15);
  const r = await prisma.videoProject.updateMany({ where: { id, workspaceId }, data: { selectedTitle: title, description: c.description.replace(/[<>]/g, '').trim().slice(0, 1500), tags: tags.slice(0, 20), hashtags } });
  if (r.count === 0) throw new UserError('Projeto não encontrado.');
}

/** Gera outra thumbnail (cobra de novo). Funciona também com o vídeo pronto. */
export async function regenerateThumbnail(workspaceId: string, id: string) {
  const owned = await prisma.videoProject.count({ where: { id, workspaceId } });
  if (!owned) throw new UserError('Projeto não encontrado.');
  await prisma.videoProject.update({ where: { id }, data: { thumbJobId: null, thumbError: null } });
  await makeThumbnail(await load(id));
  const p = await prisma.videoProject.findUniqueOrThrow({ where: { id } });
  if (p.thumbError) throw new UserError(`Thumbnail: ${p.thumbError}`);
}

export async function getProject(workspaceId: string, id: string) {
  const p = await prisma.videoProject.findFirst({ where: { id, workspaceId }, include: { scenes: { orderBy: { index: 'asc' } }, character: true, group: { select: { id: true, name: true } } } });
  if (!p) return null;
  const cost = await prisma.aIJob.aggregate({ where: { workspaceId, requestedBy: jobTag(p) }, _sum: { actualCost: true, reservedAmount: true } });
  return { ...p, spent: dec(cost._sum.actualCost), reserved: dec(cost._sum.reservedAmount) };
}

export function listProjects(workspaceId: string) {
  return prisma.videoProject.findMany({ where: { workspaceId }, orderBy: { createdAt: 'desc' }, take: 30, include: { group: { select: { name: true } }, character: { select: { name: true } }, scenes: { select: { status: true } } } });
}

/** Avança todos os projetos em andamento (usado pelo agendador). */
export async function advanceAll(opts: { deadlineMs?: number; deps?: PipelineDeps } = {}) {
  const end = Date.now() + (opts.deadlineMs ?? 230_000);
  const now = new Date();
  const projects = await prisma.videoProject.findMany({
    where: { status: { in: ACTIVE }, OR: [{ lockedUntil: null }, { lockedUntil: { lt: now } }] },
    orderBy: { createdAt: 'asc' }, take: 10, select: { id: true },
  });
  const results = await Promise.all(projects.map((p) => advanceProject(p.id, { deadlineMs: Math.max(5000, end - Date.now()), deps: opts.deps }).then((r) => r.status).catch(() => 'FAILED' as const)));
  return { projects: projects.length, ready: results.filter((s) => s === 'READY').length, failed: results.filter((s) => s === 'FAILED').length };
}

/** Preço do modelo de vídeo que seria usado (para mostrar a estimativa no formulário). null se não houver modelo/preço. */
export async function previewVideoPrice(workspaceId: string): Promise<{ model: string; perSecond: number } | null> {
  try {
    const r = await routeEstimate(workspaceId, 'VIDEO', { prompt: 'x', params: { durationSec: 1 } });
    return r.estimate ? { model: r.model, perSecond: Number(r.estimate.toString()) } : null;
  } catch {
    return null;
  }
}
