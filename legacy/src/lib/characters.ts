import fs from "node:fs";
import path from "node:path";
import { db, now, audit } from "./db";
import { uid } from "./crypto";
import { AppError } from "./errors";
import { ffmpeg } from "./render";
import { registerAsset, workDir, assetFile, getAsset } from "./storage";

export type Character = { id: string; user_id: string; name: string; description: string; wardrobe: string; voice_provider: string | null; voice: string | null; voice_style: string | null; speed: number | null; ref_asset_id: string | null; consent_at: string; created_at: string };
const bad = (why: string, fix = "Revise os dados e tente de novo.") => new AppError({ what: "Salvar personagem", why, integration: "Personagens", fix, retryable: false });

/** Confere pelos bytes (não pela extensão) se é PNG, JPEG ou WEBP. */
export function sniffImage(buf: Buffer): "png" | "jpg" | "webp" | null {
  if (buf.length > 12 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "jpg";
  if (buf.length > 12 && buf.subarray(0, 4).toString() === "RIFF" && buf.subarray(8, 12).toString() === "WEBP") return "webp";
  return null;
}
export const MAX_REF_BYTES = 8 * 1024 * 1024;

export async function createCharacter(userId: string, a: { name: string; description: string; wardrobe: string; image: Buffer; consent: boolean;
  voiceProvider?: string; voice?: string; voiceStyle?: string; speed?: number }) {
  if (a.name.trim().length < 2) throw bad("Informe o nome do personagem.");
  if (!a.consent) throw bad("É obrigatório confirmar que o personagem é fictício/gerado por IA ou que você tem autorização da pessoa retratada.", "Marque a confirmação de uso da imagem.");
  if (!a.image.length) throw bad("Envie a imagem de referência.");
  if (a.image.length > MAX_REF_BYTES) throw bad("Imagem maior que 8 MB.", "Reduza a imagem e envie novamente.");
  const kind = sniffImage(a.image);
  if (!kind) throw bad("O arquivo não é uma imagem PNG, JPEG ou WEBP válida.", "Envie PNG, JPG ou WEBP.");
  const id = uid(); const dir = workDir(userId, `char_${id}`);
  const raw = path.join(dir, `ref_raw.${kind}`), out = path.join(dir, "ref.png");
  fs.writeFileSync(raw, a.image);
  // normaliza: remove metadados (EXIF/GPS), limita a 1536 px e padroniza em PNG
  await ffmpeg(["-y", "-i", raw, "-vf", "scale=w='min(1536,iw)':h=-2", "-frames:v", "1", "-map_metadata", "-1", out], { cwd: dir }).catch(() => { throw bad("Não foi possível ler a imagem (arquivo corrompido?)."); });
  fs.rmSync(raw, { force: true });
  const asset = registerAsset({ userId, kind: "character_ref", file: out, source: "upload", meta: { character: id } });
  db().prepare("INSERT INTO characters(id,user_id,name,description,wardrobe,voice_provider,voice,voice_style,speed,ref_asset_id,consent_at,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)")
    .run(id, userId, a.name.trim().slice(0, 60), a.description.trim().slice(0, 600), a.wardrobe.trim().slice(0, 300), a.voiceProvider || null, a.voice || null, a.voiceStyle || null, a.speed ?? null, asset, now(), now());
  audit(userId, null, "character.create", id);
  return id;
}
export const listCharacters = (userId: string) => db().prepare("SELECT * FROM characters WHERE user_id=? ORDER BY created_at DESC").all(userId) as Character[];
/** Isolamento: só devolve o personagem se for do usuário. */
export const getCharacter = (userId: string, id: string | null | undefined) => id ? db().prepare("SELECT * FROM characters WHERE id=? AND user_id=?").get(id, userId) as Character | undefined : undefined;
export function deleteCharacter(userId: string, id: string) {
  const c = getCharacter(userId, id); if (!c) return;
  db().prepare("DELETE FROM characters WHERE id=?").run(id);
  if (c.ref_asset_id) { const a = getAsset(c.ref_asset_id); if (a) { try { fs.rmSync(assetFile(a.id), { force: true }); } catch { /* arquivo já removido */ } db().prepare("DELETE FROM media_assets WHERE id=?").run(a.id); } }
  audit(userId, null, "character.delete", id);
}
export const characterRefFile = (c: Character) => assetFile(c.ref_asset_id!);

/** Texto que ancora a identidade no prompt (a imagem de referência é enviada junto quando o provedor aceita imagem→vídeo). */
export function identityLock(c: Character) {
  return `CHARACTER: use the exact same character from the provided reference image ("${c.name}"). Preserve exact facial identity, age, hairstyle, skin texture and proportions.${c.description ? ` ${c.description}` : ""}${c.wardrobe ? ` Wardrobe: ${c.wardrobe}.` : ""}`;
}
export const AI_DISCLOSURE_PT = "Personagem e cenas gerados por inteligência artificial (conteúdo sintético).";
