import type { Kind } from "./registry";

/** Modalidade de um modelo, deduzida do ID. É uma SUGESTÃO conservadora: serve para esconder o que claramente não serve à tarefa
 *  (ex.: Whisper para roteiro). Nunca marca um modelo como "vídeo" só pelo nome — vídeo só existe se o provedor de vídeo for configurado de fato. */
export type Modality = "text" | "image" | "voice" | "stt" | "moderation" | "embedding" | "unknown";
export function classifyModel(id: string): Modality {
  const s = id.toLowerCase();
  if (/whisper|transcri|\bstt\b/.test(s)) return "stt";                       // fala → texto (entrada de áudio), não gera texto de roteiro
  if (/guard|moderation|safeguard|shield/.test(s)) return "moderation";        // classificadores de segurança
  if (/embed|rerank/.test(s)) return "embedding";
  if (/orpheus|\btts\b|tts-|-tts|text-to-speech|speech|playai|elevenlabs|voice/.test(s)) return "voice";
  if (/image|imagen|dall-e|dalle|flux|sdxl|stable-diffusion|seedream|midjourney/.test(s)) return "image";
  if (/allam/.test(s)) return "unknown";                                       // modelo regional: não presumir
  return "text";
}
const OK: Record<Kind, Modality[]> = { ai: ["text", "unknown"], image: ["image"], voice: ["voice"], video: [] };
export const compatible = (kind: Kind, id: string) => OK[kind].includes(classifyModel(id));
export const MODALITY_LABEL: Record<Modality, string> = { text: "texto", image: "imagem", voice: "voz (TTS)", stt: "transcrição de áudio (Whisper)", moderation: "moderação de segurança", embedding: "embeddings", unknown: "desconhecida" };
export const KIND_LABEL: Record<Kind, string> = { ai: "texto", image: "imagem", voice: "voz (TTS)", video: "vídeo" };
/** Separa a lista do gateway no que serve ao tipo escolhido e no que foi ocultado (com o motivo). */
export function filterModels(kind: Kind, ids: string[]) {
  const ok = [...new Set(ids.filter((id) => compatible(kind, id)))];
  const hidden = ids.filter((id) => !compatible(kind, id)).map((id) => ({ id, why: MODALITY_LABEL[classifyModel(id)] }));
  return { ok, hidden };
}
