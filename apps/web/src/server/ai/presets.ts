import type { AIAdapterType, AIModality } from '@social-manager/db';

/** Provedores prontos para cadastrar: só falta a chave. `keyUrl` é a página oficial onde a chave é criada. */
export interface ProviderPreset {
  id: string;
  name: string;
  adapter: AIAdapterType;
  baseUrl: string;
  keyUrl: string;
  does: AIModality[];
  note: string;
}

export const PRESETS: ProviderPreset[] = [
  {
    id: 'claude', name: 'Claude (Anthropic)', adapter: 'ANTHROPIC', baseUrl: 'https://api.anthropic.com',
    keyUrl: 'https://console.anthropic.com/settings/keys', does: ['TEXT'],
    note: 'Roteiro, títulos, descrição, tags e hashtags. Precisa de créditos na conta da Anthropic.',
  },
  {
    id: 'veo', name: 'Google Gemini / Veo 3', adapter: 'GOOGLE_GEMINI', baseUrl: 'https://generativelanguage.googleapis.com',
    keyUrl: 'https://aistudio.google.com/apikey', does: ['TEXT', 'IMAGE', 'VIDEO'],
    note: 'Vídeo com o Veo 3, imagens (Gemini Image e Imagen, com o personagem de referência) e texto com o Gemini. Vídeo e imagem exigem faturamento ativo no Google AI Studio.',
  },
  {
    id: 'grok', name: 'Grok (xAI)', adapter: 'OPENAI_COMPATIBLE', baseUrl: 'https://api.x.ai/v1',
    keyUrl: 'https://console.x.ai', does: ['TEXT', 'IMAGE'],
    note: 'Texto e imagem (thumbnail) do Grok. Crie a chave no console da xAI e adicione créditos.',
  },
  {
    id: 'openai', name: 'ChatGPT (OpenAI)', adapter: 'OPENAI_COMPATIBLE', baseUrl: 'https://api.openai.com/v1',
    keyUrl: 'https://platform.openai.com/api-keys', does: ['TEXT', 'IMAGE', 'AUDIO'],
    note: 'Texto, imagem (thumbnail com o modelo de imagem do ChatGPT) e narração. Precisa de saldo na conta da OpenAI.',
  },
  {
    id: 'groq', name: 'Groq', adapter: 'OPENAI_COMPATIBLE', baseUrl: 'https://api.groq.com/openai/v1',
    keyUrl: 'https://console.groq.com/keys', does: ['TEXT', 'AUDIO'],
    note: 'Texto muito rápido (Llama, gpt-oss) e voz (Orpheus). O plano gratuito tem limite de tokens por minuto: se passar, o sistema espera o tempo que o Groq mandar e tenta de novo. Modelos Whisper e guard não geram conteúdo e ficam desativados.',
  },
  {
    id: 'nvidia', name: 'NVIDIA NIM', adapter: 'OPENAI_COMPATIBLE', baseUrl: 'https://integrate.api.nvidia.com/v1',
    keyUrl: 'https://build.nvidia.com/settings/api-keys', does: ['TEXT'],
    note: 'Texto com Llama, Mistral, Nemotron e outros hospedados pela NVIDIA. Crie a chave em build.nvidia.com.',
  },
  {
    id: 'mistral', name: 'Mistral AI', adapter: 'OPENAI_COMPATIBLE', baseUrl: 'https://api.mistral.ai/v1',
    keyUrl: 'https://console.mistral.ai/api-keys', does: ['TEXT'],
    note: 'Texto com os modelos Mistral. Funciona bem para roteiro e legendas em vários idiomas.',
  },
  {
    id: 'meta', name: 'Meta Model API (Muse)', adapter: 'OPENAI_COMPATIBLE', baseUrl: 'https://api.meta.ai/v1',
    keyUrl: 'https://dev.meta.ai/api-keys', does: ['TEXT', 'IMAGE'],
    note: 'Muse Spark (texto: roteiro, título, descrição, tags) e Muse Image (imagens e thumbnails, cerca de US$ 0,01 por imagem). O Muse Spark está em prévia pública só para desenvolvedores nos EUA. O Muse Video ainda não tem API oficial. Crie a chave em dev.meta.ai.',
  },
  {
    id: 'openrouter', name: 'OpenRouter', adapter: 'OPENAI_COMPATIBLE', baseUrl: 'https://openrouter.ai/api/v1',
    keyUrl: 'https://openrouter.ai/keys', does: ['TEXT', 'IMAGE'],
    note: 'Uma chave para centenas de modelos de vários provedores (texto e imagem). Serve também de reserva quando um provedor está no limite.',
  },
];

export function defaultBaseUrl(adapter: AIAdapterType): string {
  return PRESETS.find((p) => p.adapter === adapter && adapter !== 'OPENAI_COMPATIBLE')?.baseUrl ?? '';
}

/** Descobre a página oficial de chaves de um provedor já cadastrado, pelo endereço dele (null se for um gateway próprio). */
export function keyUrlFor(baseUrl: string): string | null {
  try {
    const host = new URL(baseUrl).hostname;
    return PRESETS.find((p) => new URL(p.baseUrl).hostname === host)?.keyUrl ?? null;
  } catch {
    return null;
  }
}
