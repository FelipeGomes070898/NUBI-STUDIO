import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { factsBlock, sourceCredits, wikiResearch } from './research';

const LONG = 'A Pirâmide de Quéops foi construída há mais de quatro mil anos, no Egito. '.repeat(6);
let server: http.Server;
let base = '';
const hits: string[] = [];

beforeAll(async () => {
  server = http.createServer((req, res) => {
    hits.push(req.url ?? '');
    const u = new URL(req.url!, 'http://x');
    res.setHeader('content-type', 'application/json');
    if (u.searchParams.get('list') === 'search') return void res.end(JSON.stringify({ query: { search: [{ title: 'Pirâmide de Quéops' }, { title: 'Desambiguação' }] } }));
    const title = u.searchParams.get('titles');
    res.end(JSON.stringify({ query: { pages: { 1: { extract: title === 'Desambiguação' ? 'curto' : LONG } } } }));
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => server.close());

describe('wikiResearch', () => {
  it('traz o texto limpo com fonte, ignora esboços e continua se uma língua cair', async () => {
    // a língua "en" aponta para um endereço fora do ar: a pesquisa segue só com o português
    const r = await wikiResearch('pirâmides do Egito', { langs: ['pt', 'en'], base: (lang) => (lang === 'pt' ? base : 'http://127.0.0.1:1') });
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ title: 'Pirâmide de Quéops', lang: 'pt' });
    expect(r[0]!.url).toBe('https://pt.wikipedia.org/wiki/Pir%C3%A2mide_de_Qu%C3%A9ops');
    expect(r[0]!.extract.length).toBeLessThanOrEqual(4500);
    expect(r[0]!.extract).toMatch(/quatro mil anos/);
  });

  it('respeita maxChars e nunca derruba a pesquisa quando tudo falha', async () => {
    const small = await wikiResearch('x', { langs: ['pt'], maxChars: 120, base: () => base });
    expect(small[0]!.extract.length).toBe(120);
    const none = await wikiResearch('x', { langs: ['pt'], base: () => 'http://127.0.0.1:1' });
    expect(none).toEqual([]);
  });

  it('factsBlock numera as fontes e sourceCredits cita a Wikipédia', () => {
    const src = [{ title: 'Lua', url: 'https://pt.wikipedia.org/wiki/Lua', lang: 'pt' as const, extract: 'texto da lua' }];
    expect(factsBlock(src)).toContain('[Fonte 1] Lua (pt.wikipedia.org)');
    expect(factsBlock([])).toBe('');
    expect(sourceCredits(src)[0]).toMatch(/Wikipédia.*CC BY-SA/);
  });
});
