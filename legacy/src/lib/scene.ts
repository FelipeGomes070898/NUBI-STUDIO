import path from "node:path";
import { db, now, logSystem } from "./db";
import { uid } from "./crypto";
import { AppError, toView } from "./errors";
import { generateClip, CLIP_MAX, CLIP_MIN } from "./providers/video";
import { resolve } from "./providers/registry";
import { getCharacter, identityLock, characterRefFile, AI_DISCLOSURE_PT } from "./characters";
import { registerAsset, workDir } from "./storage";

export type SceneClipRow = { id: string; user_id: string; character_id: string | null; prompt: string; aspect: string; duration_sec: number; resolution: string; provider: string | null;
  status: string; task_id: string | null; asset_id: string | null; error_json: string | null; created_at: string; finished_at: string | null };
type G = { __sceneQueue?: Promise<void> }; const g = globalThis as unknown as G;

/** Cria um job de cena (um clipe) e o executa em segundo plano. Nunca roda sem pedido explícito do usuário. */
export function startSceneClip(userId: string, a: { characterId?: string | null; prompt: string; aspect: string; durationSec: number; resolution: string; provider?: string | null }) {
  const bad = (why: string) => new AppError({ what: "Gerar cena", why, integration: "Cena com personagem", fix: "Revise os dados.", retryable: false });
  if (a.prompt.trim().length < 10) throw bad("Descreva a cena (mínimo 10 caracteres).");
  if (!["16:9", "9:16", "1:1"].includes(a.aspect)) throw bad("Formato inválido.");
  if (!["480P", "720P", "1080P"].includes(a.resolution)) throw bad("Resolução inválida.");
  if (a.characterId && !getCharacter(userId, a.characterId)) throw bad("Personagem não encontrado.");
  if (!resolve("video", userId, a.provider ?? undefined, true)) throw new AppError({ what: "Gerar cena", why: "Nenhum provedor de vídeo configurado.", integration: "Vídeo por IA", missing: ["provedor de vídeo"], fix: "Configure em Configurações → Provedores de IA → Vídeo generativo.", retryable: false });
  const id = uid(); const dur = Math.max(CLIP_MIN, Math.min(CLIP_MAX, Math.round(a.durationSec)));
  db().prepare("INSERT INTO scene_clips(id,user_id,character_id,prompt,aspect,duration_sec,resolution,provider,status,created_at) VALUES(?,?,?,?,?,?,?,?,'queued',?)")
    .run(id, userId, a.characterId || null, a.prompt.trim().slice(0, 4000), a.aspect, dur, a.resolution, a.provider || null, now());
  enqueue(id); return id;
}
/** Retoma (sem criar outra tarefa no provedor, se já houver task_id) e, portanto, sem nova cobrança. */
export function retrySceneClip(userId: string, id: string) {
  const r = db().prepare("SELECT status FROM scene_clips WHERE id=? AND user_id=?").get(id, userId) as { status: string } | undefined;
  if (!r || r.status !== "failed") return;
  db().prepare("UPDATE scene_clips SET status='queued', error_json=NULL WHERE id=?").run(id); enqueue(id);
}
function enqueue(id: string) { g.__sceneQueue = (g.__sceneQueue ?? Promise.resolve()).then(() => run(id)).catch(() => undefined); }
export const getSceneClip = (userId: string, id: string) => db().prepare("SELECT * FROM scene_clips WHERE id=? AND user_id=?").get(id, userId) as SceneClipRow | undefined;
export const listSceneClips = (userId: string) => db().prepare("SELECT * FROM scene_clips WHERE user_id=? ORDER BY created_at DESC LIMIT 30").all(userId) as SceneClipRow[];

async function run(id: string) {
  const j = db().prepare("SELECT * FROM scene_clips WHERE id=?").get(id) as SceneClipRow | undefined; if (!j) return;
  db().prepare("UPDATE scene_clips SET status='running' WHERE id=?").run(id);
  try {
    const ch = getCharacter(j.user_id, j.character_id);
    const prompt = ch ? `${identityLock(ch)}\n\n${j.prompt}` : j.prompt;
    const out = path.join(workDir(j.user_id, `scene_${id}`), "scene.mp4");
    const r = await generateClip({ userId: j.user_id, prompt, durationSec: j.duration_sec, resolution: j.resolution as "480P", aspect: j.aspect as "9:16", out, provider: j.provider,
      imageFile: ch?.ref_asset_id ? characterRefFile(ch) : null, taskId: j.task_id, onTask: (t) => db().prepare("UPDATE scene_clips SET task_id=? WHERE id=?").run(t, id) });
    const asset = registerAsset({ userId: j.user_id, kind: "scene_clip", file: r.file, source: `ai:${r.model}`, meta: { sceneClip: id, character: ch?.id ?? null, seconds: r.seconds, aiGenerated: true, disclosure: AI_DISCLOSURE_PT } });
    db().prepare("UPDATE scene_clips SET status='done', asset_id=?, finished_at=? WHERE id=?").run(asset, now(), id);
  } catch (e) {
    const view = toView(e, { what: "Gerar cena com personagem", integration: "Vídeo por IA", userId: j.user_id });
    db().prepare("UPDATE scene_clips SET status='failed', error_json=?, finished_at=? WHERE id=?").run(JSON.stringify(view), now(), id);
    logSystem("error", "scene", "run", view.why, { userId: j.user_id });
  }
}
