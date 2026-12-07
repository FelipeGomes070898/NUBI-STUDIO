import { describe, expect, it } from 'vitest';
import { DEFAULT_LANGUAGE, imageDirective, isLanguage, languageName, LANGUAGES, normalizeLanguage, textDirective, videoDirective, wikiLang } from './language';

describe('idiomas de geração', () => {
  it('códigos únicos e o padrão existe', () => {
    expect(new Set(LANGUAGES.map((l) => l.code)).size).toBe(LANGUAGES.length);
    expect(isLanguage(DEFAULT_LANGUAGE)).toBe(true);
  });
  it('valida e normaliza: inválido ou antigo cai no padrão', () => {
    expect(isLanguage('en')).toBe(true);
    expect(isLanguage('klingon')).toBe(false);
    expect(isLanguage(undefined)).toBe(false);
    expect(normalizeLanguage('es')).toBe('es');
    expect(normalizeLanguage('xx')).toBe('pt-BR');
    expect(normalizeLanguage(null)).toBe('pt-BR');
  });
  it('nomes e Wikipédia por idioma', () => {
    expect(languageName('pt-BR')).toBe('Brazilian Portuguese');
    expect(languageName('ja')).toBe('Japanese');
    expect(wikiLang('pt-BR')).toBe('pt');
    expect(wikiLang('de')).toBe('de');
    expect(wikiLang('xx')).toBe('pt');
  });
  it('diretivas: vazias no automático, com o idioma quando escolhido', () => {
    expect(textDirective('')).toBe('');
    expect(imageDirective(undefined)).toBe('');
    expect(videoDirective('')).toBe('');
    expect(textDirective('fr')).toContain('French');
    expect(imageDirective('es')).toContain('Spanish');
    expect(videoDirective('en')).toContain('English');
  });
});
