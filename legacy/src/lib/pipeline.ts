import fs from "node:fs";
import path from "node:path";
import { db, now, logSystem, audit } from "./db";
import { uid } from "./crypto";
import { AppError, toView, notConfigured, type ErrView } from "./errors";
import { resolve } from "./providers/registry";
import { NO_LLM_FIX } from "./providers/llm";
import { generateImage, orientationOf } from "./providers/image";
import { synthesize } from "./providers/voice";
import { generateClip } from "./providers/video";
import { getCharacter, identityLock, characterRefFile, AI_DISCLOSURE_PT } from "./characters";
import { FORMATS, renderVideo, validateMp4, type RenderScene } from "./render";
import { makeThumbnails } from "./thumbs";
import { registerAsset, workDir, assetFile, getAsset } from "./storage";
import { splitScript, researchTopic, writeScript, planScenes, generateMetadata, type Identity, type Metadata, type Research, type ScenePlan } from "./ai-tasks";
import { buildReport } from "./compliance";
import type { ChannelRow } from "./auth";

export type VideoOptions = {
  language: string; aspect: "16:9" | "9:16" | "1:1"; fps: 24 | 30 | 60; durationSec: number; visualStyle: string;
  voiceProvider?: string; voice: string; speed: number; voiceStyle: string; subtitles: boolean; music: "none" | "ambient"; sfx: boolean; imageProvider?: string; aiProvider?: string;
  /** Clipes de vídeo por IA (opcional; 0 = nenhum). Gera só nas cenas-chave, para controlar custo. */
  preset?: string; characterId?: string; aiClips?: number; clipResolution?: "480P" | "720P" | "1080P"; videoProvider?: string;
};
export const STAGES: [string, string][] = [
  ["researching", "Pesquisando"], ["writing_script", "Escrevendo roteiro"], ["planning", "Planejando cenas"], ["generating_images", "Gerando imagens"],
  ["generating_narration", "Gerando narração"], ["generating_clips", "Gerando clipes de vídeo por IA"], ["building_scenes", "Montando cenas"], ["rendering", "Renderizando vídeo"], ["validating", "Validando MP4"],
  ["thumbnails", "Gerando miniaturas"], ["compliance", "Relatório de conformidade"], ["completed", "Concluído"],
];
export const STYLES = ["Cinematográfico", "Fotorrealista", "Documentário", "Animação 2D", "Animação 3D", "Visualização científica", "Minimalista"];

type VideoRow = { id: string; channel_id: string; topic: string; mode: string; duration_sec: number; aspect: string; script: string | null; research_json: string | null;
  metadata_json: string | null; options_json: string; status: string };
const stageIndex = (s: string) => STAGES.findIndex((x) => x[0] === s);

function setStage(jobId: string, videoId: string, stage: string, frac = 0) {
  const i = stageIndex(stage);
  const progress = Math.min(100, Math.round(((i + frac) / (STAGES.length - 1)) * 100));
  db().prepare("UPDATE render_jobs SET stage=?, progress=? WHERE id=?").run(stage, progress, jobId);
  db().prepare("UPDATE videos SET stage=? WHERE id=?").run(stage, videoId);
}

type G = { __queue?: Promise<void>; __running?: Set<string> };
const g = globalThis as unknown as G;

/** Enfileira a produção (um render por vez para proteger a CPU). Retorna o id do job. */
export function startRenderJob(videoId: string): string {
  const jobId = uid();
  const prev = db().prepare("SELECT COALESCE(MAX(attempts),0) a FROM render_jobs WHERE video_id=?").get(videoId) as { a: number };
  db().prepare("INSERT INTO render_jobs(id,video_id,status,stage,progress,attempts,created_at) VALUES(?,?,'queued','researching',0,?,?)").run(jobId, videoId, prev.a + 1, now());
  db().prepare("UPDATE videos SET status='QUEUED', stage='researching' WHERE id=?").run(videoId);
  g.__running ??= new Set();
  g.__queue = (g.__queue ?? Promise.resolve()).then(() => runJob(jobId, videoId)).catch(() => undefined);
  return jobId;
}

async function pool<T>(items: T[], n: number, fn: (x: T) => Promise<void>) {
  const q = [...items]; const err: unknown[] = [];
  await Promise.all(Array.from({ length: Math.min(n, q.length) }, async () => { while (q.length) { const x = q.shift()!; try { await fn(x); } catch (e) { err.push(e); q.length = 0; } } }));
  if (err.length) throw err[0];
}

async function runJob(jobId: string, videoId: string) {
  const v = db().prepare("SELECT * FROM videos WHERE id=?").get(videoId) as VideoRow | undefined;
  if (!v) return;
  const ch = db().prepare("SELECT * FROM channels WHERE id=?").get(v.channel_id) as ChannelRow;
  const userId = ch.user_id;
  const o = JSON.parse(v.options_json) as VideoOptions;
  db().prepare("UPDATE render_jobs SET status='running', started_at=? WHERE id=?").run(now(), jobId);
  db().prepare("UPDATE videos SET status='PRODUCING' WHERE id=?").run(videoId);
  const ctx = { userId, channelId: ch.id, provider: o.aiProvider };
  const hasLLM = !!resolve("ai", userId, o.aiProvider);
  const identity: Identity | null = ch.identity_json ? JSON.parse(ch.identity_json) : null;
  const palette = identity?.visual.palette?.length ? identity.visual.palette : ["#0b1030", "#5b21b6", "#0e7490"];
  const accent = palette[2] ?? palette[0];
  const dir = workDir(userId, videoId);
  const log = (m: string) => logSystem("info", "pipeline", "job", `[${videoId.slice(0, 8)}] ${m}`, { userId, channelId: ch.id });
  try {
    // 1) Pesquisa
    setStage(jobId, videoId, "researching");
    let research: Research;
    if (v.research_json) research = JSON.parse(v.research_json);
    else if (v.mode === "TOPIC") {
      if (!hasLLM) throw notConfigured("IA", "Pesquisar e escrever o roteiro", ["ANTHROPIC_API_KEY ou OPENAI_API_KEY"], `${NO_LLM_FIX} Alternativa: cole um roteiro próprio e gere sem IA.`);
      const prev = db().prepare("SELECT topic FROM videos WHERE channel_id=? AND id<>?").all(ch.id, videoId) as { topic: string }[];
      research = await researchTopic(ctx, { niche: ch.niche, language: o.language, topic: v.topic, previousTitles: prev.map((p) => p.topic) });
    } else research = { facts: [], hypotheses: [], unverifiedNote: "Roteiro fornecido pelo usuário; nenhuma pesquisa de fontes foi feita pelo sistema." };
    db().prepare("UPDATE videos SET research_json=? WHERE id=?").run(JSON.stringify(research), videoId);

    // 2) Roteiro
    setStage(jobId, videoId, "writing_script");
    let script = v.script;
    if (!script) {
      const words = Math.round(o.durationSec * 2.6 * o.speed);
      const r = await writeScript(ctx, { niche: ch.niche, language: o.language, topic: v.topic, research, words, preset: o.preset });
      script = r.script;
      db().prepare("UPDATE videos SET script=? WHERE id=?").run(script, videoId);
      db().prepare("INSERT INTO scripts(id,video_id,version,source,body,created_at) VALUES(?,?,1,'ai',?,?)").run(uid(), videoId, script, now());
    } else if (!db().prepare("SELECT 1 FROM scripts WHERE video_id=?").get(videoId))
      db().prepare("INSERT INTO scripts(id,video_id,version,source,body,created_at) VALUES(?,?,1,'user',?,?)").run(uid(), videoId, script, now());

    // 3) Cenas
    setStage(jobId, videoId, "planning");
    if (!db().prepare("SELECT 1 FROM scenes WHERE video_id=?").get(videoId)) {
      const chunks = splitScript(script);
      if (!chunks.length) throw new AppError({ what: "Dividir roteiro em cenas", why: "Roteiro vazio.", integration: "pipeline", fix: "Informe um roteiro com frases completas.", retryable: false });
      let plans: ScenePlan[] | null = null;
      if (hasLLM) { try { plans = await planScenes(ctx, { niche: ch.niche, language: o.language, style: o.visualStyle, chunks }); } catch (e) { log("planScenes falhou: " + (e instanceof Error ? e.message : e)); } }
      const ins = db().prepare("INSERT INTO scenes(id,video_id,n,narration,visual,image_prompt,video_prompt,camera,animation,overlays,sfx,transition) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)");
      chunks.forEach((t, i) => {
        const p = plans && plans.length === chunks.length ? plans[i] : null;
        ins.run(uid(), videoId, i + 1, t, p?.visual ?? "(sem IA: visual procedural)", p?.imagePrompt ?? `${o.visualStyle} illustration for: ${t.slice(0, 200)}`, p?.videoPrompt ?? "", p?.camera ?? "zoom/pan lento", p?.animation ?? "", i === 0 ? v.topic : p?.overlay ?? "", p?.sfx ?? "", p?.transition ?? "");
      });
    }
    // Metadados
    let metadata: Metadata;
    if (v.metadata_json) metadata = JSON.parse(v.metadata_json);
    else {
      if (hasLLM) { try { metadata = await generateMetadata(ctx, { niche: ch.niche, language: o.language, topic: v.topic, script, durationSec: o.durationSec }); } catch { metadata = basicMetadata(v.topic, script); } }
      else metadata = basicMetadata(v.topic, script);
      if (o.characterId && getCharacter(userId, o.characterId)) { metadata.aiDisclosure = AI_DISCLOSURE_PT; if (!metadata.description.includes(AI_DISCLOSURE_PT)) metadata.description += `\n\n${AI_DISCLOSURE_PT}`; }
      db().prepare("UPDATE videos SET metadata_json=? WHERE id=?").run(JSON.stringify(metadata), videoId);
    }

    const loadScenes = () => db().prepare("SELECT * FROM scenes WHERE video_id=? ORDER BY n").all(videoId) as SceneRow[];
    let scenes = loadScenes();
    const fmt = FORMATS[o.aspect];

    // 4) Imagens
    setStage(jobId, videoId, "generating_images");
    let aiImages = false; let done = 0;
    await pool(scenes, 2, async (s) => {
      if (s.image_asset_id && getAsset(s.image_asset_id)) { done++; return; }
      const out = path.join(dir, `scene_${s.n}.png`);
      const prompt = `${s.image_prompt}. Style: ${o.visualStyle}. No text, no watermarks, no logos.`;
      const r = await generateImage({ userId, channelId: ch.id, prompt, orientation: orientationOf(o.aspect), out, provider: o.imageProvider, seed: s.n, palette, stars: /espa|astro|cosm|univers|planet|gal[aá]x/i.test(ch.niche + v.topic) });
      if (r.source !== "local") aiImages = true;
      const id = registerAsset({ userId, channelId: ch.id, videoId, kind: "scene_image", file: out, source: r.source === "local" ? "local-graphics" : `ai:${r.model}`, meta: { scene: s.n, prompt } });
      db().prepare("UPDATE scenes SET image_asset_id=? WHERE id=?").run(id, s.id);
      setStage(jobId, videoId, "generating_images", ++done / scenes.length);
    });
    if (!aiImages) aiImages = scenes.some((s) => getAsset(s.image_asset_id)?.source?.startsWith("ai:"));

    // 5) Narração
    setStage(jobId, videoId, "generating_narration");
    let synthetic = false; done = 0;
    await pool(scenes, 3, async (s) => {
      if (s.audio_asset_id && getAsset(s.audio_asset_id)) { done++; return; }
      const prov = resolve("voice", userId, o.voiceProvider);
      const out = path.join(dir, `scene_${s.n}.${prov?.id === "local" ? "wav" : "mp3"}`);
      const r = await synthesize({ userId, channelId: ch.id, text: s.narration, language: o.language, voice: o.voice, speed: o.speed, style: o.voiceStyle, out, provider: o.voiceProvider });
      synthetic = true;
      const id = registerAsset({ userId, channelId: ch.id, videoId, kind: "scene_audio", file: out, source: r.source === "local" ? "espeak-ng" : "openai-tts", meta: { scene: s.n } });
      db().prepare("UPDATE scenes SET audio_asset_id=? WHERE id=?").run(id, s.id);
      setStage(jobId, videoId, "generating_narration", ++done / scenes.length);
    });

    // 5b) Clipes de vídeo por IA (opcional; só nas cenas-chave, duração conhecida pela narração real)
    setStage(jobId, videoId, "generating_clips");
    scenes = loadScenes();
    const nClips = Math.max(0, Math.min(scenes.length, Math.floor(o.aiClips ?? 0)));
    if (nClips > 0) {
      const picks = new Set(Array.from({ length: nClips }, (_, k) => Math.min(scenes.length - 1, Math.floor((k * scenes.length) / nClips))));
      done = 0;
      await pool(scenes.filter((_, i) => picks.has(i)), 2, async (s) => {
        if (s.video_asset_id && getAsset(s.video_asset_id)) { done++; return; }
        const secs = (getAsset(s.audio_asset_id)?.duration ?? 5) + 1;
        const out = path.join(dir, `clip_ai_${s.n}.mp4`);
        const chr = getCharacter(userId, o.characterId);
        const base = `${s.video_prompt || s.image_prompt}. Style: ${o.visualStyle}. No text, no watermarks.`;
        const prompt = chr ? `${identityLock(chr)}\n\n${base}` : base;
        const r = await generateClip({ userId, channelId: ch.id, prompt, durationSec: secs, resolution: o.clipResolution ?? "480P", aspect: o.aspect, out, provider: o.videoProvider, imageFile: chr?.ref_asset_id ? characterRefFile(chr) : null,
          taskId: s.video_task_id, onTask: (t) => db().prepare("UPDATE scenes SET video_task_id=? WHERE id=?").run(t, s.id) });
        const id = registerAsset({ userId, channelId: ch.id, videoId, kind: "scene_clip", file: r.file, source: `ai:${r.model}`, meta: { scene: s.n, prompt, seconds: r.seconds, taskId: r.taskId } });
        db().prepare("UPDATE scenes SET video_asset_id=? WHERE id=?").run(id, s.id);
        setStage(jobId, videoId, "generating_clips", ++done / nClips);
      });
    }

    // 6) Montagem (timeline com durações reais do áudio)
    setStage(jobId, videoId, "building_scenes");
    scenes = loadScenes(); // reler: os ids dos assets foram gravados nos estágios anteriores
    const rs: RenderScene[] = scenes.map((s, i) => {
      const a = getAsset(s.audio_asset_id)!;
      return { n: s.n, narration: s.narration, imageFile: assetFile(s.image_asset_id!), videoFile: s.video_asset_id && getAsset(s.video_asset_id) ? assetFile(s.video_asset_id) : undefined, audioFile: assetFile(a.id), audioDur: a.duration ?? 3, overlay: s.overlays ?? "", transition: s.transition ?? "" } as RenderScene;
    });

    // 7) Render
    setStage(jobId, videoId, "rendering");
    const r = await renderVideo(rs, { dir, w: fmt.w, h: fmt.h, fps: o.fps, title: metadata.title, subtitles: o.subtitles, music: o.music, sfx: o.sfx, accent,
      onProgress: (f) => setStage(jobId, videoId, "rendering", f) });
    r.timeline.starts.forEach((st, i) => db().prepare("UPDATE scenes SET start_sec=?, duration_sec=? WHERE id=?").run(st, r.timeline.durs[i], scenes[i].id));
    const mp4 = registerAsset({ userId, channelId: ch.id, videoId, kind: "final_video", file: r.file, source: "ffmpeg", meta: { fps: o.fps, aspect: o.aspect } });
    registerAsset({ userId, channelId: ch.id, videoId, kind: "narration_mp3", file: r.narrationMp3, source: "ffmpeg" });
    registerAsset({ userId, channelId: ch.id, videoId, kind: "narration_wav", file: r.narrationWav, source: "ffmpeg" });
    registerAsset({ userId, channelId: ch.id, videoId, kind: "subtitles_srt", file: r.srt, source: "ffmpeg" });

    // 8) Validação real do MP4
    setStage(jobId, videoId, "validating");
    const val = await validateMp4(r.file, { w: fmt.w, h: fmt.h, fps: o.fps, duration: r.total });
    const dev = Math.abs(r.total - o.durationSec) / o.durationSec;
    if (dev > 0.15) val.warnings.push(`Duração final ${r.total.toFixed(1)}s difere ${Math.round(dev * 100)}% da pedida (${o.durationSec}s).`);
    db().prepare("DELETE FROM generated_videos WHERE video_id=?").run(videoId);
    db().prepare("INSERT INTO generated_videos(id,video_id,asset_id,width,height,fps,duration,bytes,validation_json,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)")
      .run(uid(), videoId, mp4, fmt.w, fmt.h, o.fps, val.duration, fs.statSync(r.file).size, JSON.stringify(val), now());
    if (!val.ok) throw new AppError({ what: "Validar MP4", why: val.checks.filter((c) => !c.ok).map((c) => `${c.name}: ${c.detail}`).join("; "), integration: "FFmpeg", fix: "Tente renderizar novamente.", retryable: true });
    db().prepare("UPDATE videos SET final_asset_id=? WHERE id=?").run(mp4, videoId);

    // 9) Miniaturas (3 variações; fundo = imagem de cena 1, ou imagem dedicada se houver provedor de IA)
    setStage(jobId, videoId, "thumbnails");
    let bg = assetFile(scenes[0].image_asset_id!);
    const realImg = resolve("image", userId, o.imageProvider, true);
    if (realImg && metadata.thumbnailPrompt) {
      try { const tb = path.join(dir, "thumb_bg.png"); await generateImage({ userId, channelId: ch.id, prompt: `${metadata.thumbnailPrompt}. No text.`, orientation: "landscape", out: tb, provider: realImg.id, requireAI: true }); bg = tb; } catch (e) { log("thumb bg IA falhou: " + (e instanceof Error ? e.message : e)); }
    }
    db().prepare("DELETE FROM thumbnails WHERE video_id=?").run(videoId);
    const thumbs = await makeThumbnails({ dir, bg, text: metadata.thumbnailText || metadata.title.split(/\s+/).slice(0, 4).join(" "), accent });
    thumbs.forEach((f, i) => {
      const aid = registerAsset({ userId, channelId: ch.id, videoId, kind: "thumbnail", file: f, source: "ffmpeg", meta: { variant: i + 1 } });
      db().prepare("INSERT INTO thumbnails(id,video_id,asset_id,variant,selected,created_at) VALUES(?,?,?,?,?,?)").run(uid(), videoId, aid, i + 1, i === 0 ? 1 : 0, now());
    });

    // 10) Conformidade
    setStage(jobId, videoId, "compliance");
    const prevRows = db().prepare("SELECT id,topic,script FROM videos WHERE channel_id=? AND id<>? AND script IS NOT NULL").all(ch.id, videoId) as { id: string; topic: string; script: string }[];
    const rep = await buildReport(userId, ch.id, { script, sceneSeconds: [r.total], durationSec: o.durationSec, research, metadata, hasThumbnail: true, usesAIImages: aiImages, usesSyntheticVoice: synthetic, previous: prevRows });
    db().prepare("INSERT INTO compliance_reports(id,video_id,status,report_json,created_at) VALUES(?,?,?,?,?)").run(uid(), videoId, rep.status, JSON.stringify(rep), now());
    db().prepare("UPDATE videos SET compliance_json=?, status='RENDERED' WHERE id=?").run(JSON.stringify(rep), videoId);
    setStage(jobId, videoId, "completed");
    db().prepare("UPDATE render_jobs SET status='done', progress=100, finished_at=? WHERE id=?").run(now(), jobId);
    audit(userId, ch.id, "video.rendered", videoId);
  } catch (e) {
    const view: ErrView = toView(e, { what: "Produzir vídeo", integration: "pipeline", userId, channelId: ch.id });
    db().prepare("UPDATE render_jobs SET status='failed', error_json=?, finished_at=? WHERE id=?").run(JSON.stringify(view), now(), jobId);
    db().prepare("UPDATE videos SET status='FAILED' WHERE id=?").run(videoId);
  }
}

type SceneRow = { id: string; n: number; narration: string; image_prompt: string; overlays: string | null; transition: string | null; image_asset_id: string | null; audio_asset_id: string | null; video_prompt: string | null; video_asset_id: string | null; video_task_id: string | null };

export function basicMetadata(topic: string, script: string): Metadata {
  return { title: topic.slice(0, 100), altTitles: [], description: `${script.slice(0, 280).trim()}…\n\nVídeo produzido com apoio de ferramentas de IA (narração/visuais sintéticos).`,
    shortDescription: script.slice(0, 120), tags: [], hashtags: [], chapters: [], category: "27", playlist: "", aiDisclosure: "Divulgue conteúdo sintético quando realista.", madeForKids: false,
    thumbnailText: topic.split(/\s+/).slice(0, 4).join(" "), thumbnailPrompt: "", source: "basic" };
}
