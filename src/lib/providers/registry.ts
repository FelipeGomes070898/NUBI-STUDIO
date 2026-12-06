import { classifyModel, compatible, KIND_LABEL, MODALITY_LABEL } from "./modality";
import { execFileSync } from "node:child_process";
import { db, now } from "../db";
import { decrypt, encrypt, uid } from "../crypto";

export type Kind = "ai" | "image" | "video" | "voice";
export const TABLE: Record<Kind, string> = { ai: "ai_providers", image: "image_providers", video: "video_providers", voice: "voice_providers" };

export type CatalogItem = { id: string; label: string; needsKey: boolean; envKey?: string; defaultModel: string; models: string[]; note?: string; local?: boolean; custom?: boolean };
const GATEWAY = (what: string, id = "gateway", n = ""): CatalogItem => ({ id, label: `Gateway de terceiros${n} (compatível com OpenAI)`, needsKey: true, defaultModel: "", models: [], custom: true,
  note: `Qualquer serviço que fale o protocolo OpenAI (APIPROMAX, OpenRouter, etc.): informe nome, URL base (normalmente termina em /v1; confira na documentação do gateway), chave e o ID exato do modelo. Use "Listar modelos" para ver os modelos que o gateway oferece para ${what}.` });
export const CATALOG: Record<Kind, CatalogItem[]> = {
  ai: [
    { id: "anthropic", label: "Anthropic (Claude)", needsKey: true, envKey: "ANTHROPIC_API_KEY", defaultModel: "claude-sonnet-5-5", models: ["claude-sonnet-5-5", "claude-opus-5-5", "claude-haiku-5-5"] },
    { id: "openai", label: "OpenAI", needsKey: true, envKey: "OPENAI_API_KEY", defaultModel: "gpt-4o", models: ["gpt-4o", "gpt-4o-mini", "gpt-4.1"], note: "Digite qualquer modelo de chat disponível na sua conta." },
    GATEWAY("texto (ex.: modelos Gemini)"),
    GATEWAY("texto (um segundo gateway, ex.: Groq)", "gateway2", " 2"),
  ],
  image: [
    { id: "openai", label: "OpenAI Images", needsKey: true, envKey: "OPENAI_API_KEY", defaultModel: "gpt-image-1", models: ["gpt-image-1", "dall-e-3"] },
    GATEWAY("imagens"),
    { id: "local", label: "Gráficos locais (FFmpeg) — NÃO é IA", needsKey: false, defaultModel: "gradients", models: ["gradients"], local: true,
      note: "Fundos procedurais animados gerados no servidor. Usado só como fallback de render; nunca apresentado como imagem de IA." },
  ],
  voice: [
    { id: "openai", label: "OpenAI TTS", needsKey: true, envKey: "OPENAI_API_KEY", defaultModel: "tts-1", models: ["tts-1", "tts-1-hd", "gpt-4o-mini-tts"] },
    GATEWAY("voz (TTS)"),
    { id: "local", label: "espeak-ng (voz local, robótica)", needsKey: false, defaultModel: "espeak-ng", models: ["espeak-ng"], local: true,
      note: "Voz sintética real, mas robótica. Para narração profissional configure OpenAI TTS." },
  ],
  video: [
    { id: "dashscope", label: "Wan / DashScope (vídeo por IA, assíncrono)", needsKey: true, defaultModel: "wan3.0-video-prime", models: ["wan3.0-video-prime"], custom: true,
      note: "Protocolo DashScope: informe a URL base do endpoint (ex.: https://ap-southeast-1.maas.qwencloudapi.com, ou a do seu gateway — sem o caminho /api/v1/...), a chave e o modelo. Cada clipe é cobrado por segundo (referência: US$ 0,068/s em 480p, 0,14 em 720p, 0,28 em 1080p)." },
  ],
};

export type Resolved = { id: string; label: string; apiKey: string | null; model: string; baseUrl: string | null; options: Record<string, unknown>; source: "db" | "env" | "local" };
type Row = { id: string; provider: string; api_key_enc: string | null; model: string | null; base_url: string | null; options_json: string | null; is_default: number; status: string };

const localAvailable = (kind: Kind, id: string): boolean => {
  if (id !== "local") return false;
  try {
    execFileSync(kind === "voice" ? "espeak-ng" : "ffmpeg", [kind === "voice" ? "--version" : "-version"], { stdio: "ignore" });
    return true;
  } catch { return false; }
};

/** Lista provedores utilizáveis do usuário (banco primeiro, depois variáveis de ambiente, depois locais). */
export function listUsable(kind: Kind, userId: string): Resolved[] {
  const out: Resolved[] = [];
  const rows = db().prepare(`SELECT * FROM ${TABLE[kind]} WHERE user_id=? ORDER BY is_default DESC, updated_at DESC`).all(userId) as Row[];
  for (const r of rows) {
    const c = CATALOG[kind].find((x) => x.id === r.provider); if (!c) continue;
    if (c.needsKey && !r.api_key_enc) continue;
    if (c.custom && (!r.base_url || !r.model)) continue; // gateway incompleto não é utilizável
    const options = r.options_json ? JSON.parse(r.options_json) : {};
    out.push({ id: c.id, label: c.custom && options.name ? `${options.name} (gateway)` : c.label, apiKey: r.api_key_enc ? decrypt(r.api_key_enc) : null, model: r.model || c.defaultModel, baseUrl: r.base_url,
      options, source: "db" });
  }
  for (const c of CATALOG[kind]) {
    if (out.some((o) => o.id === c.id)) continue;
    if (c.envKey && process.env[c.envKey]) out.push({ id: c.id, label: c.label, apiKey: process.env[c.envKey]!, model: c.defaultModel, baseUrl: null, options: {}, source: "env" });
    else if (c.local && localAvailable(kind, c.id)) out.push({ id: c.id, label: c.label, apiKey: null, model: c.defaultModel, baseUrl: null, options: {}, source: "local" });
  }
  return out;
}
/** Resolve um provedor: o pedido explicitamente ou o primeiro utilizável. `skipLocal` evita fallback local quando a IA real é obrigatória. */
export function resolve(kind: Kind, userId: string, preferred?: string | null, skipLocal = false): Resolved | null {
  const all = listUsable(kind, userId).filter((p) => !(skipLocal && p.source === "local"));
  if (preferred) { const p = all.find((x) => x.id === preferred); if (p) return p; }
  return all.find((p) => p.source !== "local") ?? all[0] ?? null;
}

export function saveProvider(kind: Kind, userId: string, f: { provider: string; apiKey?: string; model?: string; baseUrl?: string; makeDefault?: boolean; name?: string; i2vModel?: string }) {
  const c = CATALOG[kind].find((x) => x.id === f.provider);
  if (!c) throw new Error("Provedor desconhecido.");
  const t = TABLE[kind];
  const ex = db().prepare(`SELECT id, api_key_enc, options_json FROM ${t} WHERE user_id=? AND provider=?`).get(userId, f.provider) as { id: string; api_key_enc: string | null; options_json: string | null } | undefined;
  if (c.custom) {
    if (!f.baseUrl?.trim() || !/^https?:\/\//i.test(f.baseUrl.trim())) throw new Error("Informe a URL base do gateway (começando com https://).");
    if (!f.model?.trim()) throw new Error("Informe o ID do modelo (use Listar modelos depois de salvar, se não souber).");
    if (!f.apiKey && !ex?.api_key_enc) throw new Error("Informe a chave de API do gateway.");
  }
  if (f.model?.trim() && kind !== "video" && !c.local && !compatible(kind, f.model.trim()))
    throw new Error(`O modelo "${f.model.trim()}" é de ${MODALITY_LABEL[classifyModel(f.model.trim())]}, não de ${KIND_LABEL[kind]}. Escolha um modelo de ${KIND_LABEL[kind]} (use Listar modelos: a lista já mostra só os compatíveis).`);
  const opts = { ...(ex?.options_json ? JSON.parse(ex.options_json) : {}), ...(f.name ? { name: f.name.slice(0, 40) } : {}), ...(f.i2vModel !== undefined ? { i2vModel: f.i2vModel.trim().slice(0, 80) } : {}) };
  const key = f.apiKey ? encrypt(f.apiKey) : ex?.api_key_enc ?? null; // vazio mantém a chave atual
  if (f.makeDefault) db().prepare(`UPDATE ${t} SET is_default=0 WHERE user_id=?`).run(userId);
  if (ex) db().prepare(`UPDATE ${t} SET api_key_enc=?, model=?, base_url=?, options_json=?, is_default=CASE WHEN ? THEN 1 ELSE is_default END, status='untested', updated_at=? WHERE id=?`)
    .run(key, f.model || null, f.baseUrl?.trim() || null, JSON.stringify(opts), f.makeDefault ? 1 : 0, now(), ex.id);
  else db().prepare(`INSERT INTO ${t}(id,user_id,provider,api_key_enc,model,base_url,options_json,is_default,status,updated_at) VALUES(?,?,?,?,?,?,?,?,'untested',?)`)
    .run(uid(), userId, f.provider, key, f.model || null, f.baseUrl?.trim() || null, JSON.stringify(opts), f.makeDefault ? 1 : 0, now());
}
export function removeProvider(kind: Kind, userId: string, provider: string) {
  db().prepare(`DELETE FROM ${TABLE[kind]} WHERE user_id=? AND provider=?`).run(userId, provider);
}
export function recordResult(kind: Kind, userId: string, provider: string, ok: boolean, err?: string) {
  const t = TABLE[kind];
  const ex = db().prepare(`SELECT id FROM ${t} WHERE user_id=? AND provider=?`).get(userId, provider) as { id: string } | undefined;
  if (!ex) return;
  if (ok) db().prepare(`UPDATE ${t} SET status='ok', last_ok_at=?, last_error=NULL WHERE id=?`).run(now(), ex.id);
  else db().prepare(`UPDATE ${t} SET status='error', last_error=? WHERE id=?`).run((err ?? "").slice(0, 500), ex.id);
}
export function providerRows(kind: Kind, userId: string) {
  return db().prepare(`SELECT provider,model,base_url,options_json,is_default,status,last_ok_at,last_error,api_key_enc IS NOT NULL AS has_key FROM ${TABLE[kind]} WHERE user_id=?`).all(userId) as
    { provider: string; options_json: string | null; model: string | null; base_url: string | null; is_default: number; status: string; last_ok_at: string | null; last_error: string | null; has_key: number }[];
}

/** Guarda a lista de modelos descoberta no gateway (para sugestão na UI). */
export function setModels(kind: Kind, userId: string, provider: string, models: string[]) {
  const t = TABLE[kind];
  const ex = db().prepare(`SELECT id, options_json FROM ${t} WHERE user_id=? AND provider=?`).get(userId, provider) as { id: string; options_json: string | null } | undefined;
  if (!ex) return;
  db().prepare(`UPDATE ${t} SET options_json=? WHERE id=?`).run(JSON.stringify({ ...(ex.options_json ? JSON.parse(ex.options_json) : {}), models: models.slice(0, 500) }), ex.id);
}
