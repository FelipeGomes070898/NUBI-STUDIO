import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { db, now } from "./db";
import { uid } from "./crypto";

/** Driver local de armazenamento. Aponte MEDIA_DIR para um volume persistente (disco montado/NFS). */
export const mediaRoot = () => path.resolve(process.env.MEDIA_DIR ?? path.join(process.env.VERCEL ? "/tmp/social-manager" : path.join(process.cwd(), "data"), "media"));

export type AssetRow = { id: string; user_id: string; channel_id: string | null; video_id: string | null; kind: string; path: string; mime: string;
  bytes: number; duration: number | null; width: number | null; height: number | null; source: string | null; meta_json: string | null };

export function absPath(rel: string) {
  const root = mediaRoot(), p = path.resolve(root, rel);
  if (!p.startsWith(root + path.sep)) throw new Error("Caminho de mídia inválido.");
  return p;
}
export function workDir(userId: string, videoId: string) {
  const d = absPath(path.join(userId, videoId));
  fs.mkdirSync(d, { recursive: true });
  return d;
}
export function probe(file: string) {
  try {
    const j = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-print_format", "json", "-show_format", "-show_streams", file], { maxBuffer: 1 << 24 }).toString());
    const v = j.streams?.find((s: { codec_type: string }) => s.codec_type === "video");
    return { duration: j.format?.duration ? Number(j.format.duration) : null, width: v?.width ?? null, height: v?.height ?? null, raw: j };
  } catch { return { duration: null, width: null, height: null, raw: null }; }
}
const MIME: Record<string, string> = { ".mp4": "video/mp4", ".mp3": "audio/mpeg", ".wav": "audio/wav", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".srt": "text/plain" };

/** Registra um arquivo (já dentro de mediaRoot) como asset persistente com metadados reais (ffprobe). */
export function registerAsset(a: { userId: string; channelId?: string | null; videoId?: string | null; kind: string; file: string; source?: string; meta?: unknown }) {
  const st = fs.statSync(a.file);
  const rel = path.relative(mediaRoot(), a.file);
  const ext = path.extname(a.file).toLowerCase();
  const isMedia = ext !== ".srt";
  const p = isMedia ? probe(a.file) : { duration: null, width: null, height: null };
  const id = uid();
  db().prepare("INSERT INTO media_assets(id,user_id,channel_id,video_id,kind,path,mime,bytes,duration,width,height,source,meta_json,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
    .run(id, a.userId, a.channelId ?? null, a.videoId ?? null, a.kind, rel, MIME[ext] ?? "application/octet-stream", st.size, p.duration, p.width, p.height, a.source ?? null, a.meta ? JSON.stringify(a.meta) : null, now());
  return id;
}
export const getAsset = (id: string | null | undefined) => id ? db().prepare("SELECT * FROM media_assets WHERE id=?").get(id) as AssetRow | undefined : undefined;
export const assetFile = (id: string) => { const a = getAsset(id); if (!a) throw new Error("Asset não encontrado: " + id); return absPath(a.path); };
