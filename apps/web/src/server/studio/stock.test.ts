import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { assertStockHost, downloadStock, searchStock, type StockCandidate } from './stock';

let server: http.Server;
let base = '';
let host = '';
let failPexels = false;
const seen: Array<{ url: string; auth?: string }> = [];

beforeAll(async () => {
  server = http.createServer((req, res) => {
    const u = new URL(req.url!, 'http://x');
    seen.push({ url: req.url!, auth: req.headers.authorization });
    const json = (o: unknown) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(o)); };
    if (u.pathname === '/search') return json({ collection: { items: [{ href: `${base}/nasa/coll`, data: [{ nasa_id: 'PIA123', title: 'Marte' }] }, { data: [{ title: 'sem href' }] }] } });
    if (u.pathname === '/nasa/coll') return json([`${base}/f/PIA123~orig.jpg`, `${base}/f/PIA123~large.jpg`, `${base}/f/PIA123~thumb.jpg`, 'http://x/y~medium.mp4']);
    if (u.pathname === '/w/api.php') {
      return json({ query: { pages: {
        1: { title: 'File:Piramide.jpg', imageinfo: [{ url: `${base}/f/p.jpg`, width: 4000, height: 3000, extmetadata: { LicenseShortName: { value: 'CC BY-SA 4.0' }, Artist: { value: '<a href="#">Maria Silva</a>' } } }] },
        2: { title: 'File:Proibida.jpg', imageinfo: [{ url: `${base}/f/q.jpg`, extmetadata: { LicenseShortName: { value: 'CC BY-NC 4.0' } } }] },
        3: { title: 'File:Livre.jpg', imageinfo: [{ url: `${base}/f/r.jpg`, width: 1000, height: 2000, extmetadata: { LicenseShortName: { value: 'Public domain' } } }] },
      } } });
    }
    if (u.pathname === '/videos/search') {
      if (failPexels) { res.statusCode = 500; return void res.end('x'); }
      return json({ videos: [{ id: 7, url: 'https://pexels.com/v/7', duration: 12, user: { name: 'Ana' }, video_files: [{ file_type: 'video/mp4', link: `${base}/f/a.mp4`, width: 1080, height: 1920 }, { file_type: 'video/webm', link: `${base}/f/a.webm`, height: 1080 }] }] });
    }
    if (u.pathname === '/api/videos/') return json({ hits: [{ id: 9, pageURL: 'https://pixabay.com/v/9', duration: 3, user: 'Bia', videos: { medium: { url: `${base}/f/b.mp4`, width: 1280, height: 720 } } }] });
    if (u.pathname === '/redir') { res.statusCode = 302; res.setHeader('location', 'https://evil.example.com/x.jpg'); return void res.end(); }
    if (u.pathname === '/big') { res.setHeader('content-length', String(200 * 1024 * 1024)); return void res.end('x'); }
    if (u.pathname.startsWith('/f/')) { res.setHeader('content-type', u.pathname.endsWith('.mp4') ? 'video/mp4' : 'image/jpeg'); return void res.end(Buffer.from('conteudo-' + u.pathname)); }
    res.statusCode = 404; res.end();
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  host = `127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => server.close());

const deps = () => ({ bases: { nasa: base, commons: base, pexels: base, pixabay: base }, keys: { pexels: 'PEXELS-KEY', pixabay: 'PIX-KEY' }, extraHosts: [host] });

describe('searchStock', () => {
  it('imagens: NASA + Commons (só licenças livres, com crédito do autor); sem chave não consulta Pexels/Pixabay', async () => {
    seen.length = 0;
    const r = await searchStock('pirâmides', { kind: 'image', aspect: '16:9', bases: deps().bases, keys: {}, extraHosts: [host] });
    expect(r.map((c) => c.provider).sort()).toEqual(['commons', 'commons', 'nasa']);
    const commons = r.find((c) => c.title === 'Piramide.jpg')!;
    expect(commons.credit).toBe('Imagem: Maria Silva, Wikimedia Commons, CC BY-SA 4.0'); // HTML do autor removido
    expect(r.some((c) => c.title === 'Proibida.jpg')).toBe(false); // CC BY-NC fora
    expect(r.find((c) => c.provider === 'nasa')!.credit).toMatch(/NASA \(PIA123\), domínio público/);
    expect(seen.some((s) => s.url.startsWith('/videos/') || s.url.startsWith('/api/'))).toBe(false);
  });

  it('vídeos: Pexels com chave no cabeçalho, Pixabay com a chave na URL; prefere a orientação e a duração certas', async () => {
    seen.length = 0;
    const r = await searchStock('foguete', { kind: 'video', aspect: '9:16', needSec: 8, ...deps() });
    const pexels = r.find((c) => c.provider === 'pexels')!;
    expect(pexels).toMatchObject({ fileUrl: `${base}/f/a.mp4`, durationSec: 12, credit: 'Vídeo: Ana / Pexels' });
    expect(seen.find((s) => s.url.startsWith('/videos/search'))!.auth).toBe('PEXELS-KEY');
    expect(seen.find((s) => s.url.startsWith('/api/videos/'))!.url).toContain('key=PIX-KEY');
    expect(r[0]!.provider).toBe('pexels'); // vertical e longo o bastante vem primeiro
    expect(r.at(-1)!.provider === 'pixabay' || r.at(-1)!.provider === 'commons' || r.at(-1)!.provider === 'nasa').toBe(true);
  });

  it('uma fonte com erro não derruba as outras e termo vazio não busca nada', async () => {
    failPexels = true;
    const r = await searchStock('foguete', { kind: 'video', aspect: '9:16', ...deps() });
    failPexels = false;
    expect(r.some((c) => c.provider === 'pixabay')).toBe(true);
    expect(r.some((c) => c.provider === 'pexels')).toBe(false);
    expect(await searchStock('   ', { kind: 'image', aspect: '9:16', ...deps() })).toEqual([]);
  });
});

describe('downloadStock', () => {
  it('baixa direto e resolve a coleção da NASA escolhendo a versão grande da imagem', async () => {
    const direct = await downloadStock({ provider: 'pexels', kind: 'video', title: 't', fileUrl: `${base}/f/a.mp4`, pageUrl: '', credit: '' }, deps());
    expect(Buffer.from(direct.bytes).toString()).toBe('conteudo-/f/a.mp4');
    expect(direct.mime).toBe('video/mp4');
    const nasa: StockCandidate = { provider: 'nasa', kind: 'image', title: 'Marte', fileUrl: null, collectionUrl: `${base}/nasa/coll`, pageUrl: '', credit: '' };
    expect(Buffer.from((await downloadStock(nasa, deps())).bytes).toString()).toBe('conteudo-/f/PIA123~large.jpg');
  });

  it('recusa host fora das fontes, redirecionamento para fora e arquivo grande demais', async () => {
    const mk = (fileUrl: string, kind: 'video' | 'image' = 'image'): StockCandidate => ({ provider: 'pexels', kind, title: 't', fileUrl, pageUrl: '', credit: '' });
    await expect(downloadStock(mk('https://evil.example.com/a.jpg'), deps())).rejects.toThrow(/fora das fontes permitidas/);
    await expect(downloadStock(mk('http://images.pexels.com/a.jpg'), {})).rejects.toThrow(/https/);
    await expect(downloadStock(mk(`${base}/redir`), deps())).rejects.toThrow(/fora das fontes permitidas/);
    await expect(downloadStock(mk(`${base}/big`), deps())).rejects.toThrow(/grande demais/);
  });

  it('assertStockHost aceita só os bancos conhecidos', () => {
    expect(assertStockHost('https://images-assets.nasa.gov/a.jpg').hostname).toBe('images-assets.nasa.gov');
    expect(assertStockHost('https://upload.wikimedia.org/a.jpg').hostname).toBe('upload.wikimedia.org');
    expect(assertStockHost('https://videos.pexels.com/a.mp4').hostname).toBe('videos.pexels.com');
    expect(assertStockHost('https://cdn.pixabay.com/a.mp4').hostname).toBe('cdn.pixabay.com');
    expect(() => assertStockHost('https://nasa.gov.evil.com/a.jpg')).toThrow();
    expect(() => assertStockHost('https://exemplo.com/a.jpg')).toThrow();
  });
});
