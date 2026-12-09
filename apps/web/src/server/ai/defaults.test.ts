import { describe, expect, it } from 'vitest';
import { defaultFor } from './defaults';

describe('configuração recomendada dos modelos', () => {
  it('Claude: Sonnet e Haiku já ativos com preço; Opus só cadastrado', () => {
    expect(defaultFor('ANTHROPIC', 'claude-sonnet-4-6')).toMatchObject({ modalities: ['TEXT'], activate: true, pricing: { inputPerMTok: 3, outputPerMTok: 15 } });
    expect(defaultFor('ANTHROPIC', 'claude-haiku-4-5-20251001')!.activate).toBe(true);
    expect(defaultFor('ANTHROPIC', 'claude-opus-4-1')!.activate).toBe(false);
  });

  it('Google: Veo é vídeo, Imagen e Gemini Image são imagem, Gemini é texto; agentes e áudio ficam de fora', () => {
    expect(defaultFor('GOOGLE_GEMINI', 'veo-3.0-generate-001')).toMatchObject({ modalities: ['VIDEO'], activate: true, pricing: { perSecond: 0.75 } });
    expect(defaultFor('GOOGLE_GEMINI', 'veo-3.0-fast-generate-001')!.activate).toBe(false);
    expect(defaultFor('GOOGLE_GEMINI', 'imagen-4.0-generate-001')).toMatchObject({ modalities: ['IMAGE'], activate: true });
    expect(defaultFor('GOOGLE_GEMINI', 'gemini-2.5-flash-image')).toMatchObject({ modalities: ['IMAGE'], pricing: { perImage: 0.039 } });
    expect(defaultFor('GOOGLE_GEMINI', 'gemini-3.1-flash-lite-preview')).toMatchObject({ modalities: ['TEXT'], activate: true, pricing: { inputPerMTok: 0.1 } });
    expect(defaultFor('GOOGLE_GEMINI', 'gemini-2.5-flash')).toMatchObject({ modalities: ['TEXT'], pricing: { inputPerMTok: 0.3 } });
    expect(defaultFor('GOOGLE_GEMINI', 'gemini-2.5-pro')!.activate).toBe(false);
    expect(defaultFor('GOOGLE_GEMINI', 'antigravity-preview-09-2026')).toBeNull();
    expect(defaultFor('GOOGLE_GEMINI', 'gemini-2.5-flash-live')).toBeNull();
    expect(defaultFor('GOOGLE_GEMINI', 'gemini-2.5-flash-preview-tts')).toBeNull();
  });

  it('OpenAI/xAI: imagem, narração e texto; o adapter errado não casa', () => {
    expect(defaultFor('OPENAI_COMPATIBLE', 'gpt-image-1')).toMatchObject({ modalities: ['IMAGE'], activate: true });
    expect(defaultFor('OPENAI_COMPATIBLE', 'tts-1')).toMatchObject({ modalities: ['AUDIO'], pricing: { perMChar: 15 } });
    expect(defaultFor('OPENAI_COMPATIBLE', 'grok-2-image')).toMatchObject({ modalities: ['IMAGE'] });
    expect(defaultFor('OPENAI_COMPATIBLE', 'grok-3-mini')!.activate).toBe(true);
    expect(defaultFor('OPENAI_COMPATIBLE', 'grok-4')!.activate).toBe(false);
    expect(defaultFor('ANTHROPIC', 'gpt-image-1')).toBeNull();
    expect(defaultFor('OPENAI_COMPATIBLE', 'modelo-desconhecido')).toBeNull();
  });

  it('Meta Muse: Muse Image é imagem (US$ 0,01) e Muse Spark é texto; o adapter errado não casa', () => {
    expect(defaultFor('OPENAI_COMPATIBLE', 'muse-image-1.0')).toMatchObject({ modalities: ['IMAGE'], activate: true, pricing: { perImage: 0.01 } });
    expect(defaultFor('OPENAI_COMPATIBLE', 'muse-spark-1.1')).toMatchObject({ modalities: ['TEXT'], activate: true, pricing: { inputPerMTok: 1.25, outputPerMTok: 4.25 } });
    expect(defaultFor('ANTHROPIC', 'muse-spark-1.1')).toBeNull();
  });
});
