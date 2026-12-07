/** Vídeo longo (Modo Documentário) de ponta a ponta: Claude simulado + bancos de mídia simulados + FFmpeg REAL + Postgres real. Requer TEST_DATABASE_URL. */
import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const url = process.env.TEST_DATABASE_URL;
const d = url ? describe : describe.skip;
const sh = promisify(execFile);
const COPY = JSON.stringify({ titles: ['Como nascem as galáxias', 'Galáxias: o guia'], description: 'Um passeio pelas galáxias.', tags: ['galáxias'], hashtags: ['galaxias'] });

d('vídeo longo / documentário (ponta a ponta)', () => {
  let db: typeof import('@social-manager/db');
  let studio: typeof import('./pipeline');
  let prov: typeof import('../ai/providers');
  let wallet: typeof import('../billing/wallet');
  let PNG: Buffer, CLIP: Buffer, MP3: Buffer;
  let oa: http.Server, media: http.Server;
  let oaBase = '', mediaBase = '', mediaHost = '';
  const ws = 'ws_default';
  const noSleep = { sleep: async () => {} };
  let chat: Array<{ system: string; user: string }>;
  let speech: string[];
  let wiki: string[];
  let wikiLangs: string[];

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    process.env.ENCRYPTION_KEY = randomBytes(32).toString('base64');
    process.env.STORAGE_DIR = `/tmp/sm-test-doc-${process.pid}`;
    delete process.env.BLOB_READ_WRITE_TOKEN;
    db = await import('@social-manager/db');
    studio = await import('./pipeline');
    prov = await import('../ai/providers');
    wallet = await import('../billing/wallet');
    const { ffmpegPath } = await import('./render');
    const bin = await ffmpegPath();
    const dir = await mkdtemp(path.join(tmpdir(), 'doc-'));
    await sh(bin, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=1600x900:rate=1:duration=1', '-frames:v', '1', path.join(dir, 'p.png')]);
    await sh(bin, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=1280x720:rate=24:duration=6', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', path.join(dir, 'c.mp4')]);
    await sh(bin, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=frequency=330:duration=2', '-c:a', 'libmp3lame', path.join(dir, 't.mp3')]);
    [PNG, CLIP, MP3] = await Promise.all([readFile(path.join(dir, 'p.png')), readFile(path.join(dir, 'c.mp4')), readFile(path.join(dir, 't.mp3'))]);
    await rm(dir, { recursive: true, force: true });

    // Claude (gateway compatível com a OpenAI) + voz
    oa = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        const raw = Buffer.concat(chunks);
        const j = (o: unknown) => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(o));
        if (req.headers.authorization !== 'Bearer sk-doc-key-1') return void res.writeHead(401).end('{"error":{"message":"no"}}');
        if (req.url === '/v1/models') return j({ data: [{ id: 'claude-test' }, { id: 'tts-test' }] });
        if (req.url === '/v1/audio/speech') { speech.push(JSON.parse(raw.toString()).input); return void res.writeHead(200, { 'content-type': 'audio/mpeg' }).end(MP3); }
        if (req.url === '/v1/chat/completions') {
          const body = JSON.parse(raw.toString());
          const system: string = body.messages.find((m: any) => m.role === 'system')?.content ?? '';
          const user: string = body.messages.find((m: any) => m.role === 'user')?.content ?? '';
          chat.push({ system, user });
          let content = COPY;
          if (system.includes('documentarista')) {
            const outline = /somam EXATAMENTE (\d+)/.exec(user);
            if (outline) {
              const total = Number(outline[1]); const k = Number(/Divida em (\d+) cap/.exec(user)![1]);
              const base = Math.floor(total / k);
              // erra a conta de propósito (a soma não fecha): o sistema precisa ajustar
              content = JSON.stringify({ chapters: Array.from({ length: k }, (_, i) => ({ title: `Capítulo ${i + 1}`, focus: 'foco', scenes: base + (i === 0 ? 1 : 0) })) });
            } else {
              const n = Number(/Escreva EXATAMENTE (\d+) cena/.exec(user)![1]);
              const ch = Number(/CAPÍTULO (\d+) de/.exec(user)![1]);
              content = JSON.stringify({ scenes: Array.from({ length: n }, (_, i) => ({
                narration: `Narração do capítulo ${ch}, cena ${i + 1}.`, overlay: i === 0 ? `Capítulo ${ch}` : '', query: i === 1 ? 'zzz nada encontrado' : 'galaxy stars', visual: 'a spiral galaxy in deep space', kind: i % 2 === 0 ? 'video' : 'image', seconds: 4,
              })) });
            }
          }
          return j({ id: 'c', choices: [{ message: { content } }], usage: { prompt_tokens: 100, completion_tokens: 100 } });
        }
        res.writeHead(404).end('{}');
      });
    });
    // bancos de mídia + Wikipédia
    media = http.createServer((req, res) => {
      const u = new URL(req.url!, 'http://x');
      const json = (o: unknown) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(o)); };
      const q = u.searchParams.get('q') ?? u.searchParams.get('query') ?? u.searchParams.get('gsrsearch') ?? u.searchParams.get('srsearch') ?? '';
      if (u.pathname === '/w/api.php' && u.searchParams.get('list') === 'search') { wiki.push(q); return json({ query: { search: [{ title: 'Galáxia' }] } }); }
      if (u.pathname === '/w/api.php' && u.searchParams.get('prop') === 'extracts') return json({ query: { pages: { 1: { extract: 'Uma galáxia é um conjunto de estrelas, gás e poeira unido pela gravidade. '.repeat(8) } } } });
      if (u.pathname === '/w/api.php') {
        if (!q.includes('galaxy')) return json({ query: { pages: {} } });
        return json({ query: { pages: { 1: { title: 'File:Galaxy.png', imageinfo: [{ url: `${mediaBase}/f/galaxy.png`, width: 1600, height: 900, extmetadata: { LicenseShortName: { value: 'Public domain' }, Artist: { value: 'NASA' } } }] } } } });
      }
      if (u.pathname === '/videos/search') return q.includes('galaxy') ? json({ videos: [{ id: 7, url: 'https://pexels.com/v/7', duration: 6, user: { name: 'Ana' }, video_files: [{ file_type: 'video/mp4', link: `${mediaBase}/f/a.mp4`, width: 1280, height: 720 }] }] }) : json({ videos: [] });
      if (u.pathname.startsWith('/f/')) { res.setHeader('content-type', u.pathname.endsWith('.mp4') ? 'video/mp4' : 'image/png'); return void res.end(u.pathname.endsWith('.mp4') ? CLIP : PNG); }
      json({});
    });
    await Promise.all([new Promise<void>((r) => oa.listen(0, '127.0.0.1', r)), new Promise<void>((r) => media.listen(0, '127.0.0.1', r))]);
    oaBase = `http://127.0.0.1:${(oa.address() as AddressInfo).port}`;
    mediaBase = `http://127.0.0.1:${(media.address() as AddressInfo).port}`;
    mediaHost = mediaBase.replace('http://', '');
  });
  afterAll(async () => { oa?.close(); media?.close(); await db?.prisma.$disconnect(); });

  beforeEach(async () => {
    chat = []; speech = []; wiki = []; wikiLangs = [];
    await db.prisma.$executeRawUnsafe(`TRUNCATE "Workspace" CASCADE`);
    await db.prisma.workspace.create({ data: { id: ws, name: 't', wallet: { create: {} } } });
    const a = await prov.createProvider({ workspaceId: ws, name: 'Gateway', kind: 'UNIFIED', baseUrl: `${oaBase}/v1`, apiKey: 'sk-doc-key-1' });
    await prov.syncProviderModels(ws, a.id);
    const price = { 'claude-test': { inputPerMTok: 3, outputPerMTok: 15 }, 'tts-test': { perMChar: 15 } } as Record<string, object>;
    for (const m of await db.prisma.aIModel.findMany()) await prov.updateModel(ws, m.id, { isActive: true, pricing: price[m.providerModelId] as never });
    await wallet.creditWallet(ws, 100, 'x');
  });

  const deps = () => ({ ...noSleep, doc: { stock: { bases: { nasa: mediaBase, commons: mediaBase, pexels: mediaBase, pixabay: mediaBase }, keys: { pexels: 'k' }, extraHosts: [mediaHost] }, research: { base: (l: string) => { wikiLangs.push(l); return mediaBase; } } } });
  const create = (o: Partial<Parameters<typeof studio.createVideoProject>[0]> = {}) => studio.createVideoProject({ workspaceId: ws, prompt: 'Documentário sobre galáxias: como nascem e do que são feitas', targetSeconds: 60, mode: 'DOC', sourceMode: 'STOCK', style: 'dynamic', aspect: '16:9', ...o });
  const run = (id: string) => studio.advanceProject(id, { deadlineMs: 120_000, deps: deps() });

  it('só com Claude: pesquisa, estrutura em capítulos (soma ajustada), mídia real, cartão quando não acha, créditos na descrição, 60s montados', async () => {
    const r = await create();
    expect(r.scenes).toBe(15); // 60s ÷ 4s do estilo "dinâmico"
    expect(r.durations).toEqual([]);
    const p0 = await db.prisma.videoProject.findUniqueOrThrow({ where: { id: r.id } });
    expect(p0).toMatchObject({ mode: 'DOC', sourceMode: 'STOCK', style: 'dynamic', voice: 'none', autoCast: false, characterId: null });

    const p = await run(r.id);
    expect(p.status).toBe('READY');
    expect(p.error).toBeNull();
    expect(p.titles).toHaveLength(2);
    expect(p.scenes).toHaveLength(15);
    expect(p.scenes.every((s) => s.status === 'DONE' && s.clipUrl && s.narration && s.mediaKind)).toBe(true);
    // pesquisa e roteiro: a Wikipédia foi consultada e o texto foi para o Claude; a estrutura errada foi corrigida para somar 15
    expect(wiki.length).toBeGreaterThan(0);
    const outline = chat.find((c) => c.user.includes('somam EXATAMENTE'))!;
    expect(outline.user).toContain('Divida em 2 capítulo');
    expect(outline.user).toContain('Uma galáxia é um conjunto de estrelas');
    expect(chat.filter((c) => c.user.includes('Escreva EXATAMENTE'))).toHaveLength(2);
    expect(p.scenes.map((s) => s.chapter)).toEqual([...Array(8).fill(0), ...Array(7).fill(1)]);
    // mídia: busca real nas cenas com "galaxy" e cartão na que não achou nada (sourceMode STOCK não usa IA de imagem)
    const kinds = p.scenes.map((s) => s.kind);
    expect(kinds.filter((k) => k === 'CARD')).toHaveLength(2); // a cena 2 de cada capítulo
    expect(kinds.filter((k) => k === 'STOCK')).toHaveLength(13);
    expect(p.scenes.find((s) => s.kind === 'STOCK' && s.mediaKind === 'video')!.credit).toBe('Vídeo: Ana / Pexels');
    expect(p.scenes.find((s) => s.kind === 'STOCK' && s.mediaKind === 'image')!.credit).toMatch(/Wikimedia Commons/);
    // créditos vão para a descrição
    expect(p.credits.length).toBeGreaterThanOrEqual(3);
    expect(p.description).toMatch(/Um passeio pelas galáxias\.\n\nCréditos:\n- /);
    expect(p.description).toMatch(/Ana \/ Pexels/);
    expect(p.description).toMatch(/Wikipédia/);
    // vídeo final horizontal com ~60s e sem nenhum job de vídeo/imagem de IA
    const m = await db.prisma.mediaAsset.findUniqueOrThrow({ where: { id: p.finalMediaId! } });
    expect(m).toMatchObject({ format: 'HORIZONTAL_16_9', width: 1280, height: 720, mimeType: 'video/mp4' });
    expect(Math.abs(m.durationSec! - 60)).toBeLessThan(2.5);
    const jobs = (await db.prisma.aIJob.findMany({ where: { requestedBy: `studio:${r.id}` } })).map((j) => j.task).sort();
    expect(jobs).toEqual(['CAPTION', ...Array(3).fill('SCRIPT')].sort());
    expect(p.thumbError).toMatch(/modelo/i); // sem modelo de imagem: sem thumbnail, o vídeo sai igual
    expect((await studio.getProject(ws, r.id))!.reserved.toString()).toBe('0');
  }, 120_000);

  it('idioma: salvo no projeto, vai para o roteiro e a pesquisa usa a Wikipédia dele (+ inglês); inválido cai em pt-BR', async () => {
    const r = await create({ targetSeconds: 20, language: 'es' });
    expect((await db.prisma.videoProject.findUniqueOrThrow({ where: { id: r.id } })).language).toBe('es');
    await run(r.id);
    expect([...new Set(wikiLangs)].sort()).toEqual(['en', 'es']);
    const outline = chat.find((c) => c.user.includes('somam EXATAMENTE'))!;
    expect(outline.system).toContain('Spanish');
    expect(chat.filter((c) => c.system.includes('Spanish')).length).toBeGreaterThanOrEqual(2); // estrutura, capítulo(s) e títulos

    wikiLangs = [];
    const d = await create({ targetSeconds: 20, language: 'klingon' });
    expect((await db.prisma.videoProject.findUniqueOrThrow({ where: { id: d.id } })).language).toBe('pt-BR');
    await run(d.id);
    expect([...new Set(wikiLangs)].sort()).toEqual(['en', 'pt']);
  }, 120_000);

  it('editor: refaz só uma cena (narração/busca), remonta o final e não cobra minutos de vídeo de novo; bloqueia fora de READY e acima do limite', async () => {
    const r = await create({ targetSeconds: 20 });
    const p = await run(r.id);
    expect(p.status).toBe('READY');
    const target = p.scenes[1], other = p.scenes[0];
    const otherClip = other.clipUrl, firstFinal = p.finalMediaId;
    await studio.regenerateScene(ws, r.id, target.id, { narration: 'Nova narração <b>editada</b> da cena', query: 'galaxy spiral' });
    const mid = await db.prisma.videoProject.findUniqueOrThrow({ where: { id: r.id }, include: { scenes: { orderBy: { index: 'asc' } } } });
    expect(mid.status).toBe('GENERATING');
    expect(mid.scenes[1]).toMatchObject({ status: 'PENDING', clipUrl: null, narration: 'Nova narração beditada/b da cena'.replace('beditada/b', 'beditada/b'), query: 'galaxy spiral' });
    expect(mid.scenes[0].status).toBe('DONE');
    await expect(studio.regenerateScene(ws, r.id, target.id, { narration: 'x' })).rejects.toThrow(/terminar/);
    const after = await run(r.id);
    expect(after.status).toBe('READY');
    expect(after.scenes[0].clipUrl).toBe(otherClip);
    expect(after.scenes[1].status).toBe('DONE');
    expect(after.finalMediaId).not.toBe(firstFinal);
    await expect(studio.regenerateScene(ws, r.id, 'nope', {})).rejects.toThrow(/não encontrada/);
    await expect(studio.regenerateScene('outro-ws', r.id, target.id, {})).rejects.toThrow(/não encontrado/);
    await db.prisma.videoScene.update({ where: { id: target.id }, data: { attempts: 6 } });
    await expect(studio.regenerateScene(ws, r.id, target.id, {})).rejects.toThrow(/muitas vezes/);
  }, 120_000);

  it('com narração por IA: a cena dura o tempo da fala e a voz é cobrada; sem modelo de voz o Estúdio avisa antes', async () => {
    const r = await create({ targetSeconds: 20, voice: 'tts' });
    const p = await run(r.id);
    expect(p.status).toBe('READY');
    expect(speech).toHaveLength(5);
    // as cenas são montadas em lotes paralelos: a ordem das requisições de fala não é garantida
    expect(speech).toContain('Narração do capítulo 1, cena 1.');
    // fala de 2 s + 0,5 s de respiro → cena de 3 s (mínimo): 5 cenas ≈ 15 s
    expect(p.scenes.every((s) => s.seconds === 3)).toBe(true);
    const m = await db.prisma.mediaAsset.findUniqueOrThrow({ where: { id: p.finalMediaId! } });
    expect(Math.abs(m.durationSec! - 15)).toBeLessThan(2);
    expect(await db.prisma.aIJob.count({ where: { requestedBy: `studio:${r.id}`, task: 'NARRATION' } })).toBe(5);

    const tts = await db.prisma.aIModel.findFirstOrThrow({ where: { providerModelId: 'tts-test' } });
    await db.prisma.aIModel.update({ where: { id: tts.id }, data: { isActive: false } });
    await expect(create({ voice: 'tts' })).rejects.toThrow(/Estúdio:.*(narra|NARRATION|AUDIO)/i);
    const rd = await studio.studioReadiness(ws, ['SCRIPT', 'NARRATION']);
    expect(rd.map((x) => [x.task, x.ok])).toEqual([['SCRIPT', true], ['NARRATION', false]]);
  }, 120_000);

  it('limites e custo: 20 s a 20 min; só IA de imagem exige modelo de imagem; o custo estimado cobre o real', async () => {
    await expect(create({ targetSeconds: 10 })).rejects.toThrow(/entre 20 segundos e 20 minutos/);
    await expect(create({ targetSeconds: 1300 })).rejects.toThrow(/entre 20 segundos e 20 minutos/);
    await expect(create({ sourceMode: 'AI' })).rejects.toThrow(/Estúdio:/); // não há modelo de imagem ativo
    const r = await create({ targetSeconds: 20 });
    const p = await run(r.id);
    expect(p.status).toBe('READY');
    const got = (await studio.getProject(ws, r.id))!;
    expect(got.spent.lte(r.estimatedCost)).toBe(true);
    expect(r.estimatedCost.gt(0)).toBe(true);
    await wallet.adjustWallet(ws, -99.999, 'quase zera');
    await expect(create()).rejects.toThrow(/Saldo insuficiente/);
  }, 120_000);

  it('sem rede para as mídias, todas as cenas caem em cartão de texto e o vídeo sai mesmo assim', async () => {
    const r = await create({ targetSeconds: 20 });
    await studio.advanceProject(r.id, { deadlineMs: 120_000, deps: { ...deps(), doc: { ...deps().doc, stock: { ...deps().doc.stock, fetch: async () => { throw new Error('rede caiu'); } } } } });
    // sem rede para as mídias, todas caem em cartão de texto (o vídeo sai mesmo assim)
    const p = await db.prisma.videoProject.findUniqueOrThrow({ where: { id: r.id }, include: { scenes: true } });
    expect(p.status).toBe('READY');
    expect(p.scenes.every((s) => s.kind === 'CARD')).toBe(true);
  }, 120_000);
});
