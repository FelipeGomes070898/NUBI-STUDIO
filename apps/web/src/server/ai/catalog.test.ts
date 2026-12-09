import { describe, expect, it } from 'vitest';
import { correctedModalities, inferModalities, isNonGenerative } from './catalog';

describe('classificação de modelos (gateways compatíveis com OpenAI)', () => {
  it('Whisper, guard/safeguard e embeddings não são texto nem vídeo: não geram conteúdo', () => {
    for (const id of ['whisper-large-v3', 'whisper-large-v3-turbo', 'llama-guard-4-12b', 'openai/gpt-oss-safeguard-20b', 'text-embedding-3-small', 'nvidia/nv-embedqa-e5-v5', 'bge-reranker'])
      expect([id, inferModalities(id)]).toEqual([id, []]);
    expect(isNonGenerative('whisper-large-v3')).toBe(true);
    expect(isNonGenerative('llama-3.3-70b-versatile')).toBe(false);
  });
  it('Orpheus e TTS são voz (AUDIO)', () => {
    for (const id of ['canopylabs/orpheus-v1-english', 'playai-tts', 'tts-1', 'tts-1-hd', 'elevenlabs/eleven-turbo']) expect(inferModalities(id)).toEqual(['AUDIO']);
  });
  it('modelos de texto comuns continuam texto', () => {
    for (const id of ['llama-3.3-70b-versatile', 'openai/gpt-oss-120b', 'mistral-large-latest', 'meta/llama-3.1-405b-instruct', 'gpt-4o-mini', 'qwen/qwen3-32b', 'moonshotai/kimi-k2-instruct'])
      expect([id, inferModalities(id)]).toEqual([id, ['TEXT']]);
  });
  it('imagem por nome', () => {
    for (const id of ['gpt-image-1', 'dall-e-3', 'black-forest-labs/flux.1-dev', 'stabilityai/stable-diffusion-3']) expect(inferModalities(id)).toEqual(['IMAGE']);
  });
  it('nunca "Vídeo" só pelo nome: gateway compatível não tem adapter de vídeo', () => {
    for (const id of ['sora-2', 'kling-v1', 'wan-2.1', 'runway-gen3', 'luma-ray-2', 'veo-3']) expect([id, inferModalities(id)]).toEqual([id, []]);
  });
  it('metadado declarado pelo provedor (OpenRouter) vale, exceto para modelo que não gera conteúdo', () => {
    expect(inferModalities('x/modelo', { architecture: { output_modalities: ['image'] } })).toEqual(['IMAGE']);
    expect(inferModalities('whisper-x', { architecture: { output_modalities: ['text'] } })).toEqual([]);
  });
  it('corrige cadastros antigos errados, sem mexer em edição do usuário', () => {
    expect(correctedModalities('canopylabs/orpheus-v1-english', ['TEXT'])).toEqual(['AUDIO']);
    expect(correctedModalities('whisper-large-v3', ['TEXT'])).toEqual([]);
    expect(correctedModalities('sora-2', ['VIDEO'])).toEqual([]);
    expect(correctedModalities('llama-3.3-70b-versatile', ['TEXT'])).toBeNull(); // já certo
    expect(correctedModalities('orpheus-x', ['AUDIO'])).toBeNull(); // já certo
    expect(correctedModalities('orpheus-x', ['TEXT', 'IMAGE'])).toBeNull(); // o usuário editou: não mexe
    expect(correctedModalities('gpt-image-1', ['TEXT'])).toEqual(['IMAGE']);
  });

  it('Meta Muse: muse-image vira imagem e muse-spark vira texto; vídeo nunca por nome', () => {
    expect(inferModalities('muse-image-1.0')).toEqual(['IMAGE']);
    expect(inferModalities('muse-spark-1.3')).toEqual(['TEXT']);
    expect(inferModalities('muse-video-ext')).toEqual([]);
  });
});
