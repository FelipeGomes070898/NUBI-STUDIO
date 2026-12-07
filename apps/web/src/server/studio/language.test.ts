import { describe, expect, it } from 'vitest';
import { chapterPrompt, outlinePrompt } from './docPrompts';
import { copyPrompt, planPrompt } from './prompts';
import { STYLES } from './styles';

const style = Object.values(STYLES)[0]!;
const dur = [8, 8];

describe('idioma nos prompts do Estúdio', () => {
  it('padrão (sem idioma): português do Brasil, como antes', () => {
    expect(outlinePrompt({ idea: 'x', facts: '', scenes: 4, seconds: 40 }).system).toContain('Brazilian Portuguese');
    expect(copyPrompt({ idea: 'x', character: null, scenes: ['a'] }).system).toContain('Brazilian Portuguese');
  });
  it('vídeo longo: capítulo e estrutura no idioma escolhido, busca de mídia segue em inglês', () => {
    const o = outlinePrompt({ language: 'es', idea: 'x', facts: '', scenes: 4, seconds: 40 });
    expect(o.system).toContain('Spanish');
    const c = chapterPrompt({ language: 'ja', idea: 'x', facts: '', chapter: { title: 't', focus: 'f', scenes: 2 }, index: 0, total: 1, count: 2, prev: [], style, sourceMode: 'MIXED' });
    expect(c.system).toContain('Japanese');
    expect(c.prompt).toContain('a fala em Japanese');
    expect(c.prompt).toContain('texto curto na tela em Japanese');
    expect(c.prompt).toContain('em INGLÊS para buscar foto/vídeo real'); // a busca nos bancos continua em inglês
  });
  it('títulos, descrição e hashtags no idioma escolhido', () => {
    expect(copyPrompt({ language: 'de', idea: 'x', character: null, scenes: ['a'] }).system).toContain('German');
  });
  it('roteiro de cenas de IA: falas no idioma escolhido, descrição visual em inglês', () => {
    const free = planPrompt({ language: 'fr', idea: 'x', character: null, durations: dur, aspect: '9:16' });
    expect(free.system).toContain('French');
    expect(free.system).toContain('INGLÊS');
  });
});
