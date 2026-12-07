import type { AIModality } from '@social-manager/db';
import type { ModelPricing } from './types';

/**
 * `/models` no padrão OpenAI não informa modalidade. Inferimos pelo id e pelos metadados quando existem
 * (ex.: OpenRouter envia architecture.output_modalities). É só um PONTO DE PARTIDA: o usuário confirma/edita
 * as modalidades na tela, e a sincronização nunca sobrescreve o que ele editou.
 */
const IMAGE_HINT = /(image|dall-?e|imagen|flux|stable-?diffusion|sdxl|midjourney|ideogram|recraft|gpt-image|seedream)/i;
const VOICE_HINT = /(orpheus|\btts\b|tts-|-tts|text-to-speech|speech|playai|eleven|voice|suno|musicgen)/i;
/** Modelos que NÃO geram conteúdo para o usuário: transcrição (entrada de áudio), classificadores de segurança, embeddings. */
const NON_GENERATIVE = /(whisper|transcri|\bstt\b|guard|moderation|safeguard|shield|embed|rerank)/i;
/** Geração de vídeo por nome (não confiável: só vale se o provedor tiver adapter de vídeo, ver google-gemini). */
const VIDEO_NAME = /(video|veo|kling|sora|seedance|runway|luma|hailuo|wan-?\d|pika|ray-?\d)/i;

/** Modelos que existem mas não servem a nenhuma tarefa de geração: ficam cadastrados, sem modalidade e desativados. */
export const isNonGenerative = (id: string) => NON_GENERATIVE.test(id);

export function inferModalities(id: string, raw?: unknown): AIModality[] {
  const meta = raw as { architecture?: { output_modalities?: unknown } } | undefined;
  const declared = meta?.architecture?.output_modalities;
  if (Array.isArray(declared)) {
    const map: Record<string, AIModality> = { text: 'TEXT', image: 'IMAGE', video: 'VIDEO', audio: 'AUDIO' };
    const out = [...new Set(declared.map((d) => map[String(d).toLowerCase()]).filter(Boolean))];
    if (out.length && !NON_GENERATIVE.test(id)) return out;
  }
  if (NON_GENERATIVE.test(id)) return [];
  if (VOICE_HINT.test(id)) return ['AUDIO'];
  if (IMAGE_HINT.test(id)) return ['IMAGE'];
  // Vídeo só existe de verdade com adapter de vídeo (Google/Veo). Em gateway compatível com OpenAI, um nome
  // como "sora" ou "wan-2" não vira "Vídeo" (o modelo ficaria selecionável e falharia na hora de gerar).
  if (VIDEO_NAME.test(id)) return [];
  return ['TEXT'];
}

/** Corrige modalidade de modelo JÁ cadastrado quando a classificação antiga errou (ex.: Orpheus/Whisper marcados como texto). */
export function correctedModalities(id: string, current: AIModality[]): AIModality[] | null {
  const now = inferModalities(id);
  const same = now.length === current.length && now.every((m) => current.includes(m));
  if (same) return null;
  const wasDefaultGuess = current.length === 1 && (current[0] === 'TEXT' || current[0] === 'VIDEO');
  // Só mexe no que parece palpite antigo (TEXT/VIDEO) e nunca troca para TEXT: mudanças do usuário ficam como estão.
  return wasDefaultGuess && !now.includes('TEXT') && !now.includes('VIDEO') ? now : null;
}

/** Catálogos estilo OpenRouter trazem pricing.prompt/completion em USD por TOKEN (string). */
export function pricingFromCatalog(raw: unknown): ModelPricing | undefined {
  const p = (raw as { pricing?: Record<string, unknown> } | undefined)?.pricing;
  if (!p) return undefined;
  const prompt = Number(p.prompt);
  const completion = Number(p.completion);
  if (!Number.isFinite(prompt) || !Number.isFinite(completion) || prompt < 0 || completion < 0) return undefined;
  if (prompt === 0 && completion === 0) return undefined; // 0/0 costuma significar "não informado"
  return { inputPerMTok: prompt * 1e6, outputPerMTok: completion * 1e6 };
}
