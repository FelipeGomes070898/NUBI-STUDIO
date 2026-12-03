import { describe, expect, it } from 'vitest';
import { describePreset, readPreset } from './preset';
import { styleOf } from './styles';

describe('perfil de vídeo salvo', () => {
  it('lê um perfil válido e descarta lixo sem quebrar', () => {
    expect(readPreset({ aspect: '16:9', seconds: 600, mode: 'DOC', style: 'cinematic' })).toEqual({ aspect: '16:9', seconds: 600, mode: 'DOC', style: 'cinematic' });
    expect(readPreset(null)).toBeNull();
    expect(readPreset({})).toBeNull();
    expect(readPreset({ aspect: '4:3' })).toBeNull();
    expect(readPreset({ style: 'inexistente' })).toBeNull();
    expect(readPreset({ seconds: 2 })).toBeNull(); // abaixo do mínimo
    expect(readPreset('texto')).toBeNull();
  });

  it('aceita durações longas (sem teto de 120 s) e descreve o perfil', () => {
    expect(readPreset({ seconds: 1800 })).toEqual({ seconds: 1800 });
    expect(describePreset(readPreset({ aspect: '9:16', seconds: 60, mode: 'DOC', style: 'dynamic' }))).toBe('vertical 9:16 · 60s · documentário · Curiosidades (dinâmico)');
    expect(describePreset(null)).toBe('sem perfil salvo');
  });

  it('estilo desconhecido cai no documentário', () => {
    expect(styleOf('xyz').key).toBe('documentary');
    expect(styleOf(null).key).toBe('documentary');
    expect(styleOf('dynamic').maxScene).toBeLessThan(styleOf('cinematic').maxScene);
  });
});
