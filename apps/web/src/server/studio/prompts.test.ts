import { describe, expect, it } from 'vitest';
import { captionWithHashtags, castInScene, castPrompt, characterBlock, extractJson, matchLibrary, parseCast, parseCopy, parsePlan, parseScript, planDurations, planPrompt, planScript, portraitPrompt, sceneVideoPrompt, thumbPrompt } from './prompts';

const luciano = { name: 'Luciano ZEEN', description: 'Menino de 8 anos, cabelo cacheado castanho, camiseta amarela com raio, tênis vermelho', referenceUrls: [] };

describe('planDurations', () => {
  it('10s → 6 + 4 (soma exata, sem desperdício); 30s fecha exato; 8s é um clipe só', () => {
    expect(planDurations(10, [4, 6, 8])).toEqual([6, 4]);
    expect(planDurations(12, [4, 6, 8])).toEqual([8, 4]);
    expect(planDurations(14, [4, 6, 8])).toEqual([8, 6]);
    expect(planDurations(30, [4, 6, 8])).toEqual([8, 8, 8, 6]);
    expect(planDurations(8, [4, 6, 8])).toEqual([8]);
    expect(planDurations(16, [4, 6, 8])).toEqual([8, 8]);
    expect(planDurations(60, [4, 6, 8])).toEqual([8, 8, 8, 8, 8, 8, 8, 4]);
  });
  it('a soma sempre cobre a duração pedida; nas pares a partir de 4 é EXATA; nunca passa de um clipe a mais', () => {
    for (let t = 1; t <= 120; t++) {
      const d = planDurations(t, [4, 6, 8]);
      const sum = d.reduce((a, b) => a + b, 0);
      expect(sum).toBeGreaterThanOrEqual(t);
      expect(sum - t).toBeLessThan(4);
      if (t >= 4 && t % 2 === 0) expect(sum).toBe(t);
      expect(d.every((x) => [4, 6, 8].includes(x))).toBe(true);
    }
  });
  it('modelo que só faz 8s: sempre clipes de 8', () => {
    expect(planDurations(10, [8])).toEqual([8, 8]);
    expect(planDurations(3, [8])).toEqual([8]);
    expect(planDurations(1, [4, 6, 8])).toEqual([4]);
  });
  it('lê VEO_ALLOWED_SECONDS do ambiente', async () => {
    const { allowedClipSeconds } = await import('./prompts');
    process.env.VEO_ALLOWED_SECONDS = '8, 4,x,99';
    expect(allowedClipSeconds()).toEqual([4, 8]);
    process.env.VEO_ALLOWED_SECONDS = 'lixo';
    expect(allowedClipSeconds()).toEqual([4, 6, 8]);
    delete process.env.VEO_ALLOWED_SECONDS;
  });
});

describe('personagem fixo nos prompts', () => {
  it('o mesmo bloco do personagem entra, palavra por palavra, em TODAS as cenas e na thumbnail', () => {
    const block = characterBlock(luciano);
    expect(block).toContain('FIXED CHARACTER "Luciano ZEEN"');
    expect(block).toContain('camiseta amarela com raio');
    const scenes = [0, 1, 2].map((i) => sceneVideoPrompt({ visual: `ação ${i}`, character: luciano, index: i, total: 3 }));
    for (const s of scenes) expect(s).toContain(block);
    expect(thumbPrompt({ title: 'T', character: luciano, scene: 's', aspect: '9:16' })).toContain(block);
    expect(scenes[1]).toContain('continues directly from the previous scene');
    expect(scenes[0]).not.toContain('continues directly');
  });
  it('sem personagem não inventa nada', () => {
    expect(characterBlock(null)).toBe('');
    expect(sceneVideoPrompt({ visual: 'v', character: null, index: 0, total: 1 })).not.toContain('FIXED CHARACTER');
  });
  it('o pedido do roteiro diz quantas cenas e quais durações, e não pede para reescrever o personagem', () => {
    const p = planPrompt({ idea: 'corrida no parque', character: luciano, durations: [8, 8, 4], aspect: '9:16' });
    expect(p.prompt).toContain('EXATAMENTE 3 item');
    expect(p.prompt).toContain('8s, 8s, 4s');
    expect(p.prompt).toContain('vertical 9:16');
    expect(p.prompt).toContain('NÃO reescreva a aparência');
    expect(p.system).toContain('JSON');
  });
});

describe('leitura das respostas da IA', () => {
  it('extrai JSON de cerca de código, de texto em volta e com chaves dentro de strings', () => {
    expect(extractJson('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(extractJson('Claro! Aqui está: {"a":{"b":"x } y"}} Espero que ajude.')).toEqual({ a: { b: 'x } y' } });
    expect(() => extractJson('sem json')).toThrow();
    expect(() => extractJson('{"a":')).toThrow();
  });
  it('roteiro: exatamente uma cena por clipe (sobra é cortada, falta é erro)', () => {
    const t = '{"scenes":[{"visual":"a boy runs through the park"},{"visual":"he jumps over a puddle"},{"visual":"he waves at the camera"}]}';
    expect(parsePlan(t, 2)).toEqual(['a boy runs through the park', 'he jumps over a puddle']);
    expect(() => parsePlan(t, 4)).toThrow(/esperado 4/);
    expect(() => parsePlan('{"scenes":[]}', 1)).toThrow();
  });
  it('copy: limpa < >, limita título a 100, tags sem # e ≤500 caracteres, hashtags com # e sem espaço, sem duplicatas', () => {
    const r = parseCopy(JSON.stringify({
      titles: ['A <b>incrível</b> corrida', 'a incrível corrida'.toUpperCase(), 'x'.repeat(150), 'A <b>incrível</b> corrida'],
      description: '  Linha 1\n\nLinha 2  ',
      tags: ['#corrida', 'corrida', 'parque infantil', 'y'.repeat(600)],
      hashtags: ['corrida', '#Corrida Divertida', '#', '#corrida'],
    }));
    expect(r.titles[0]).toBe('A bincrível/b corrida'); // < e > removidos
    expect(r.titles.every((t) => t.length <= 100 && !/[<>]/.test(t))).toBe(true);
    expect(new Set(r.titles).size).toBe(r.titles.length);
    expect(r.tags).toEqual(['corrida', 'parque infantil']); // # removido, duplicada e gigante descartadas
    expect(r.hashtags).toEqual(['#corrida', '#CorridaDivertida']);
    expect(r.description).toBe('Linha 1 Linha 2');
    expect(() => parseCopy('{"titles":[]}')).toThrow();
  });
  it('legenda final = descrição + hashtags', () => {
    expect(captionWithHashtags('Texto', ['#a', '#b'])).toBe('Texto\n\n#a #b');
    expect(captionWithHashtags('', ['#a'])).toBe('#a');
  });
});

const ROTEIRO = `VÍDEO 01 — A CHEGADA DE JÚLIA
EPISÓDIO 01 · 3 CENAS

CENA 01 — O PAI
Duração: 10 segundos.
Local: porta do quarto de Clara.
GABRIEL: "Minha filha não fala com estranhos."
Câmera: close em Gabriel e depois em Júlia.

CENA 02 — A DESCONFIANÇA
Duração: 10 segundos.
Continuação no quarto.
JÚLIA: "Talvez ela só precise de alguém que a escute."

CENA 03 — O SEGREDO
Duração: 8 segundos.
Clara toca no braço de Júlia.
FINAL: cortar imediatamente para preto.

REGRA DE CONTINUIDADE:
Não alterar rostos, roupas, idades ou vozes dos personagens.

VÍDEO 02 — O SEGREDO DO DESENHO
EPISÓDIO 02 · 12 CENAS
CENA 01 — OUTRA COISA
Duração: 10 segundos.
Isto é do próximo vídeo.`;

describe('roteiro pronto (CENA 01 … Duração: 10 segundos)', () => {
  it('reconhece cenas, durações, falas, regras gerais e ignora o vídeo seguinte', () => {
    const r = parseScript(ROTEIRO)!;
    expect(r.scenes.map((s) => [s.number, s.title, s.seconds])).toEqual([[1, 'O PAI', 10], [2, 'A DESCONFIANÇA', 10], [3, 'O SEGREDO', 8]]);
    expect(r.scenes[0]!.text).toContain('GABRIEL: "Minha filha não fala com estranhos."');
    expect(r.scenes[0]!.text).not.toMatch(/Dura[çc][ãa]o/);
    expect(r.scenes[2]!.text).toContain('FINAL: cortar imediatamente para preto.');
    expect(r.scenes.some((s) => s.text.includes('próximo vídeo'))).toBe(false);
    expect(r.preamble).toContain('A CHEGADA DE JÚLIA');
    expect(r.notes).toContain('Não alterar rostos');
    expect(r.extraVideos).toBe(true);
  });
  it('uma ideia comum (ou uma cena só) NÃO é roteiro', () => {
    expect(parseScript('O Luciano encontra um foguete e voa até a Lua.')).toBeNull();
    expect(parseScript('CENA 01 — única\nDuração: 10 segundos.\ncoisa')).toBeNull();
  });
  it('cena sem duração usa 8s; numeração que recomeça é outro vídeo', () => {
    const r = parseScript('CENA 1 — a\nalgo\nCENA 2 — b\noutro\nCENA 1 — c\nde novo')!;
    expect(r.scenes.map((s) => [s.number, s.seconds])).toEqual([[1, 8], [2, 8]]);
    expect(r.extraVideos).toBe(true);
  });
  it('cada cena vira clipes que somam a duração dela (10s = 6+4); total e prompt de planejamento respeitam o roteiro', () => {
    const r = parseScript(ROTEIRO)!;
    const plan = planScript(r, [4, 6, 8]);
    expect(plan.perScene).toEqual([[6, 4], [6, 4], [8]]);
    expect(plan.durations).toEqual([6, 4, 6, 4, 8]);
    expect(plan.totalSeconds).toBe(28);
    const q = planPrompt({ idea: ROTEIRO, character: luciano, durations: plan.durations, aspect: '9:16', script: { parsed: r, perScene: plan.perScene } });
    expect(q.system).toContain('NÃO invente');
    expect(q.prompt).toContain('EXATAMENTE 5 item');
    expect(q.prompt).toContain('GABRIEL: "Minha filha não fala com estranhos."');
    expect(q.prompt).toContain('CENA 01 — O PAI (10s = 2 clipe(s) de 6s + 4s)');
    expect(q.prompt).toContain('Regras gerais');
    expect(q.prompt).not.toContain('próximo vídeo');
  });
});

describe('elenco (personagens detectados no roteiro)', () => {
  const lib = [{ id: '1', name: 'Luciano ZEEN' }, { id: '2', name: 'Júlia Alves' }, { id: '3', name: 'Júlia Costa' }];

  it('parseCast limpa nomes, aceita idade numérica, ignora duplicados e "null" textual', () => {
    const r = parseCast('```json\n{"characters":[{"name":" Dona  Dora ","age":72,"role":"avó","description":"elderly woman"},{"name":"dona dora","description":"dup"},{"name":"Rex","age":"null","existing":"null"}]}\n```');
    expect(r).toHaveLength(2);
    expect(r[0]).toMatchObject({ name: 'Dona Dora', age: '72', role: 'avó' });
    expect(r[1]).toMatchObject({ name: 'Rex', age: null, existing: null });
    expect(parseCast('{"characters":[]}')).toEqual([]);
    expect(() => parseCast('sem json')).toThrow();
  });

  it('matchLibrary: "existing" da IA, nome sem acento/maiúscula, primeiro nome único; ambíguo não junta', () => {
    expect(matchLibrary({ name: 'Menino', existing: 'luciano zeen' }, lib)?.id).toBe('1');
    expect(matchLibrary({ name: 'JULIA ALVES', existing: null }, lib)?.id).toBe('2');
    expect(matchLibrary({ name: 'Luciano', existing: null }, lib)?.id).toBe('1');
    expect(matchLibrary({ name: 'Júlia', existing: null }, lib)).toBeNull(); // duas Júlias: cria nova em vez de adivinhar
    expect(matchLibrary({ name: 'Rex', existing: 'Inexistente' }, lib)).toBeNull();
  });

  it('castInScene: usa o que a IA marcou e o nome citado no texto (inclusive só o primeiro nome)', () => {
    const cast = [{ name: 'Luciano ZEEN' }, { name: 'Dona Dora' }];
    expect(castInScene({ visual: 'the boy runs', marked: ['Dona Dora'], cast })).toEqual(['Dona Dora']);
    expect(castInScene({ visual: 'a kid waves', sceneText: 'Luciano acena', cast })).toEqual(['Luciano ZEEN']);
    expect(castInScene({ visual: 'empty street at dawn', cast })).toEqual([]);
  });

  it('portraitPrompt descreve o personagem, idade e proporção; castPrompt marca o elenco do canal', () => {
    const t = portraitPrompt({ name: 'Dona Dora', description: 'elderly woman with white curls', age: '72 anos', aspect: '9:16' });
    expect(t).toMatch(/Dona Dora/); expect(t).toMatch(/vertical 9:16/); expect(t).toMatch(/white curls/); expect(t).toMatch(/72 anos/);
    const c = castPrompt({ script: 'roteiro x', library: [{ id: '1', name: 'Rex', description: 'dog', inChannelCast: true }] });
    expect(c.prompt).toContain('★ Rex');
    expect(castPrompt({ script: 'x', library: [] }).prompt).toContain('BIBLIOTECA DE PERSONAGENS: vazia');
  });
});
