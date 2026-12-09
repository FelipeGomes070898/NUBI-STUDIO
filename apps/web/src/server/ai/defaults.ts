import type { AIAdapterType, AIModality } from '@social-manager/db';
import type { ModelPricing } from './types';

/**
 * Configuração recomendada dos modelos mais usados: modalidade certa, preço de REFERÊNCIA (em USD, aproximado;
 * confira na página de preços do provedor e ajuste se for diferente) e se já entra ativado.
 * Modelos que não casam com nenhuma regra continuam entrando desativados e sem preço, como antes.
 * Na dúvida o preço é arredondado PARA CIMA: o controle de custos erra para o lado seguro.
 */
export interface ModelDefault {
  modalities: AIModality[];
  pricing: ModelPricing;
  /** Já entra ativado e pronto para uso (os mais baratos/equilibrados; os caros ficam só cadastrados). */
  activate: boolean;
  label: string;
}

interface Rule { adapter: AIAdapterType; re: RegExp; not?: RegExp; def: ModelDefault }

const SKIP = /live|tts|audio|embed|computer-use|robotics|deep-research|customtools|aqa|antigravity|agent/i;
const text = (inputPerMTok: number, outputPerMTok: number, activate: boolean, label: string): ModelDefault => ({ modalities: ['TEXT'], pricing: { inputPerMTok, outputPerMTok }, activate, label });
const image = (perImage: number, activate: boolean, label: string): ModelDefault => ({ modalities: ['IMAGE'], pricing: { perImage }, activate, label });
const video = (perSecond: number, activate: boolean, label: string): ModelDefault => ({ modalities: ['VIDEO'], pricing: { perSecond }, activate, label });

// A ordem importa: a primeira regra que casar vale.
const RULES: Rule[] = [
  // Claude
  { adapter: 'ANTHROPIC', re: /claude-.*opus/i, def: text(15, 75, false, 'Claude Opus: o mais capaz e o mais caro') },
  { adapter: 'ANTHROPIC', re: /claude-.*sonnet/i, def: text(3, 15, true, 'Claude Sonnet: roteiro e textos') },
  { adapter: 'ANTHROPIC', re: /claude-.*haiku/i, def: text(1, 5, true, 'Claude Haiku: rápido e barato') },
  // Google: vídeo (Veo), imagem (Imagen / Gemini Image) e texto (Gemini)
  { adapter: 'GOOGLE_GEMINI', re: /^veo-.*fast/i, def: video(0.4, false, 'Veo rápido') },
  { adapter: 'GOOGLE_GEMINI', re: /^veo-[3-9]/i, def: video(0.75, true, 'Veo: vídeo com áudio') },
  { adapter: 'GOOGLE_GEMINI', re: /^veo-/i, def: video(0.5, false, 'Veo (versão anterior)') },
  { adapter: 'GOOGLE_GEMINI', re: /^imagen-.*ultra/i, def: image(0.06, false, 'Imagen Ultra') },
  { adapter: 'GOOGLE_GEMINI', re: /^imagen-.*fast/i, def: image(0.02, false, 'Imagen rápido') },
  { adapter: 'GOOGLE_GEMINI', re: /^imagen-/i, def: image(0.04, true, 'Imagen: imagens e thumbnails') },
  { adapter: 'GOOGLE_GEMINI', re: /^gemini-2\.5-flash-image/i, def: image(0.039, true, 'Gemini Image: imagens com o personagem de referência') },
  { adapter: 'GOOGLE_GEMINI', re: /^gemini-.*image/i, def: image(0.14, true, 'Gemini Image: imagens com o personagem de referência') },
  { adapter: 'GOOGLE_GEMINI', re: /^gemini-\d+(\.\d+)?-flash-lite/i, not: SKIP, def: text(0.1, 0.4, true, 'Gemini Flash Lite: texto rápido e barato') },
  { adapter: 'GOOGLE_GEMINI', re: /^gemini-\d+(\.\d+)?-flash/i, not: SKIP, def: text(0.3, 2.5, true, 'Gemini Flash: texto') },
  { adapter: 'GOOGLE_GEMINI', re: /^gemini-\d+(\.\d+)?-pro/i, not: SKIP, def: text(2, 12, false, 'Gemini Pro: texto mais capaz') },
  // OpenAI e xAI (gateways compatíveis com a API da OpenAI)
  { adapter: 'OPENAI_COMPATIBLE', re: /^gpt-image/i, def: image(0.07, true, 'ChatGPT Image: imagens e thumbnails') },
  { adapter: 'OPENAI_COMPATIBLE', re: /^dall-e-3/i, def: image(0.08, false, 'DALL·E 3') },
  { adapter: 'OPENAI_COMPATIBLE', re: /^tts-1-hd/i, def: { modalities: ['AUDIO'], pricing: { perMChar: 30 }, activate: false, label: 'Narração HD' } },
  { adapter: 'OPENAI_COMPATIBLE', re: /^tts-1/i, def: { modalities: ['AUDIO'], pricing: { perMChar: 15 }, activate: true, label: 'Narração (voz)' } },
  { adapter: 'OPENAI_COMPATIBLE', re: /^gpt-4o-mini$/i, def: text(0.15, 0.6, true, 'GPT-4o mini: texto barato') },
  { adapter: 'OPENAI_COMPATIBLE', re: /^gpt-4\.1-mini/i, def: text(0.4, 1.6, true, 'GPT-4.1 mini: texto') },
  { adapter: 'OPENAI_COMPATIBLE', re: /^gpt-4\.1$/i, def: text(2, 8, false, 'GPT-4.1') },
  { adapter: 'OPENAI_COMPATIBLE', re: /^gpt-4o$/i, def: text(2.5, 10, false, 'GPT-4o') },
  // Groq / NVIDIA / Mistral (gateways compatíveis): preços de REFERÊNCIA aproximados, confira na página do provedor
  { adapter: 'OPENAI_COMPATIBLE', re: /orpheus/i, def: { modalities: ['AUDIO'], pricing: { perMChar: 22 }, activate: true, label: 'Orpheus: voz' } },
  { adapter: 'OPENAI_COMPATIBLE', re: /gpt-oss-120b/i, not: /safeguard/i, def: text(0.15, 0.6, true, 'gpt-oss 120B: texto barato e capaz') },
  { adapter: 'OPENAI_COMPATIBLE', re: /gpt-oss-20b/i, not: /safeguard/i, def: text(0.075, 0.3, true, 'gpt-oss 20B: texto muito barato') },
  { adapter: 'OPENAI_COMPATIBLE', re: /llama-3\.3-70b/i, def: text(0.59, 0.79, true, 'Llama 3.3 70B: texto') },
  { adapter: 'OPENAI_COMPATIBLE', re: /llama-3\.1-8b/i, def: text(0.05, 0.08, true, 'Llama 3.1 8B: texto rápido e barato') },
  { adapter: 'OPENAI_COMPATIBLE', re: /mistral-large/i, def: text(2, 6, false, 'Mistral Large: texto mais capaz') },
  { adapter: 'OPENAI_COMPATIBLE', re: /mistral-small/i, def: text(0.1, 0.3, true, 'Mistral Small: texto barato') },
  // Meta Model API (Muse): preços de referência publicados pela Meta (confira em dev.meta.ai)
  { adapter: 'OPENAI_COMPATIBLE', re: /^muse-image/i, def: image(0.01, true, 'Muse Image: imagens e thumbnails') },
  { adapter: 'OPENAI_COMPATIBLE', re: /^muse-spark/i, def: text(1.25, 4.25, true, 'Muse Spark: roteiro e textos') },
  { adapter: 'OPENAI_COMPATIBLE', re: /^grok-.*image/i, def: image(0.07, true, 'Grok Imagine: imagens') },
  { adapter: 'OPENAI_COMPATIBLE', re: /^grok-.*(mini|fast)/i, def: text(0.3, 0.5, true, 'Grok rápido: texto barato') },
  { adapter: 'OPENAI_COMPATIBLE', re: /^grok-\d/i, def: text(3, 15, false, 'Grok: texto mais capaz') },
];

export function defaultFor(adapter: AIAdapterType, providerModelId: string): ModelDefault | null {
  return RULES.find((r) => r.adapter === adapter && r.re.test(providerModelId) && !(r.not && r.not.test(providerModelId)))?.def ?? null;
}
