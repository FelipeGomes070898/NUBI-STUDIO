/** Integração (Postgres + FFmpeg reais, provedor simulado): transcrição de arquivo e legendas do canal. Requer TEST_DATABASE_URL. */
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

d('transcrição (Postgres + FFmpeg reais)', () => {
  let db: typeof import('@social-manager/db');
  let svc: typeof import('./service');
  let prov: typeof import('../ai/providers');
  let crypto: typeof import('../crypto');
  let server: http.Server; let base = '';
  let calls: Array<{ lang: string | null; model: string | null; bytes: number }> = [];
  let clip: Uint8Array;
  const BLOB = 'https://abc123.public.blob.vercel-storage.com/transcribe/x.mp4';

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    process.env.ENCRYPTION_KEY = randomBytes(32).toString('base64');
    process.env.GOOGLE_CLIENT_ID = 'id'; process.env.GOOGLE_CLIENT_SECRET = 'secret';
    db = await import('@social-manager/db'); svc = await import('./service'); prov = await import('../ai/providers'); crypto = await import('../crypto');
    const { ffmpegPath } = await import('../studio/render');
    const dir = await mkdtemp(path.join(tmpdir(), 'trt-'));
    await sh(await ffmpegPath(), ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=frequency=300:duration=12', '-f', 'lavfi', '-i', 'testsrc=size=160x120:rate=10:duration=12', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', path.join(dir, 'a.mp4')]);
    clip = new Uint8Array(await readFile(path.join(dir, 'a.mp4'))); await rm(dir, { recursive: true, force: true });
    server = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        res.setHeader('content-type', 'application/json');
        if (req.url?.endsWith('/models')) return void res.end(JSON.stringify({ data: [{ id: 'whisper-large-v3' }, { id: 'llama-3.3-70b' }] }));
        if (req.url?.endsWith('/audio/transcriptions')) {
          const body = Buffer.concat(chunks).toString('latin1');
          calls.push({ lang: /name="language"\r\n\r\n([^\r]+)/.exec(body)?.[1] ?? null, model: /name="model"\r\n\r\n([^\r]+)/.exec(body)?.[1] ?? null, bytes: chunks.reduce((a, c) => a + c.length, 0) });
          return void res.end(JSON.stringify({ text: 'Olá mundo. Segunda frase.', language: 'portuguese', duration: 12, segments: [{ start: 0, end: 4, text: ' Olá mundo.' }, { start: 4, end: 9, text: ' Segunda frase.' }] }));
        }
        res.statusCode = 404; res.end('{}');
      });
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(async () => { server?.close(); await db?.prisma.$disconnect(); });
  beforeEach(async () => {
    calls = [];
    await db.prisma.$executeRawUnsafe(`TRUNCATE "Workspace" CASCADE`);
    for (const id of ['wsA', 'wsB']) await db.prisma.workspace.create({ data: { id, name: id, wallet: { create: {} } } });
  });
  const fetcher = (async () => new Response(clip as unknown as BodyInit, { status: 200 })) as unknown as typeof fetch;
  const connect = async (ws: string) => { const p = await prov.createProvider({ workspaceId: ws, name: 'G', kind: 'UNIFIED', baseUrl: `${base}/v1`, apiKey: 'sk-test-key-1' }); await prov.syncProviderModels(ws, p.id); };

  it('transcreve um arquivo: extrai áudio, chama o Whisper, salva texto, segmentos, idioma e duração', async () => {
    await connect('wsA');
    const id = await svc.transcribeUpload('wsA', { url: BLOB, title: 'Teste <b>1</b>', language: 'pt-BR' }, { fetcher });
    const t = await db.prisma.transcription.findUniqueOrThrow({ where: { id } });
    expect(t).toMatchObject({ status: 'DONE', title: 'Teste b1/b', source: 'upload', model: 'whisper-large-v3', language: 'pt-BR' });
    expect(t.text).toBe('Olá mundo. Segunda frase.');
    expect(t.durationSec).toBeGreaterThan(10);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ lang: 'pt', model: 'whisper-large-v3' });
    expect(calls[0]!.bytes).toBeLessThan(200_000); // só o áudio comprimido foi enviado
    expect(svc.transcriptionSrt(t.segments)).toContain('00:00:04,000 --> 00:00:09,000\nSegunda frase.');
  }, 60_000);

  it('erros claros: sem modelo de transcrição, URL fora do armazenamento e isolamento entre workspaces', async () => {
    await expect(svc.transcribeUpload('wsA', { url: BLOB }, { fetcher })).rejects.toThrow(/Nenhum modelo de transcrição/);
    await connect('wsA');
    await expect(svc.transcribeUpload('wsA', { url: 'https://evil.com/x.mp4' }, { fetcher })).rejects.toThrow(/enviado pelo próprio sistema/);
    await expect(svc.transcribeUpload('wsA', { url: BLOB, language: 'klingon' }, { fetcher })).rejects.toThrow(/Idioma/);
    await expect(svc.transcribeUpload('wsB', { url: BLOB }, { fetcher })).rejects.toThrow(/Nenhum modelo/); // o provedor de A não serve a B
    const bad = (async () => new Response(new Uint8Array([1, 2, 3, 4]) as unknown as BodyInit)) as unknown as typeof fetch;
    await expect(svc.transcribeUpload('wsA', { url: BLOB }, { fetcher: bad })).rejects.toThrow(/áudio/);
    expect(await db.prisma.transcription.count({ where: { workspaceId: 'wsA', status: 'FAILED' } })).toBe(1);
    expect(await svc.getTranscription('wsB', (await db.prisma.transcription.findFirstOrThrow()).id)).toBeNull();
  }, 60_000);

  it('legendas oficiais: só do canal conectado, com a permissão nova; erros 403 viram orientação', async () => {
    const mk = (scopes: string[]) => db.prisma.socialAccount.create({ data: { workspaceId: 'wsA', platform: 'YOUTUBE', displayName: `C${scopes.length}`, platformAccountId: `UC${scopes.length}`, connectionStatus: 'CONNECTED', tokenCiphertext: crypto.encryptSecret('t'), refreshTokenCiphertext: crypto.encryptSecret('r'), tokenExpiresAt: new Date(Date.now() + 3600_000), scopes } });
    const old = await mk(['https://www.googleapis.com/auth/youtube.upload']);
    await expect(svc.importOwnCaptions('wsA', { accountId: old.id, video: 'dQw4w9WgXcQ' })).rejects.toThrow(/reconecte/i);
    const acc = await mk(['https://www.googleapis.com/auth/youtube.upload', 'https://www.googleapis.com/auth/youtube.readonly', 'https://www.googleapis.com/auth/youtube.force-ssl']);
    await expect(svc.importOwnCaptions('wsA', { accountId: acc.id, video: 'lixo' })).rejects.toThrow(/link ou o ID/);
    const ok = (async (u: string) => {
      if (u.includes('/captions?')) return new Response(JSON.stringify({ items: [{ id: 'asr1', snippet: { language: 'en', trackKind: 'asr' } }, { id: 'pt1', snippet: { language: 'pt', trackKind: 'standard' } }] }));
      expect(u).toContain('/captions/pt1?tfmt=srt');
      return new Response('1\n00:00:00,000 --> 00:00:02,000\nOlá\n\n2\n00:00:02,000 --> 00:00:05,000\nmundo\n');
    }) as unknown as typeof fetch;
    const id = await svc.importOwnCaptions('wsA', { accountId: acc.id, video: 'https://youtu.be/dQw4w9WgXcQ', language: 'pt-BR' }, { fetcher: ok });
    expect(await db.prisma.transcription.findUniqueOrThrow({ where: { id } })).toMatchObject({ source: 'youtube', status: 'DONE', text: 'Olá mundo', language: 'pt', durationSec: 5 });
    const forbidden = (async () => new Response('{}', { status: 403 })) as unknown as typeof fetch;
    await expect(svc.importOwnCaptions('wsA', { accountId: acc.id, video: 'dQw4w9WgXcQ' }, { fetcher: forbidden })).rejects.toThrow(/só entrega legendas de vídeos do canal/);
    await expect(svc.importOwnCaptions('wsB', { accountId: acc.id, video: 'dQw4w9WgXcQ' }, { fetcher: ok })).rejects.toThrow(/Canal não encontrado/);
  });
});
