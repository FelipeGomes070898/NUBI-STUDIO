import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { concatSegments, ffmpegPath, fontPath, mediaSeconds, renderSegment, wrapText } from './render';
import { STYLES } from './styles';

const sh = promisify(execFile);
let bin = '';
let png: Uint8Array;
let clip: Uint8Array;
let tone: Uint8Array;

async function make(args: string[], ext: string): Promise<Uint8Array> {
  const dir = await mkdtemp(path.join(tmpdir(), 'fx-'));
  const out = path.join(dir, `o.${ext}`);
  await sh(bin, ['-v', 'error', '-y', ...args, out]);
  const bytes = new Uint8Array(await readFile(out));
  await rm(dir, { recursive: true, force: true });
  return bytes;
}

beforeAll(async () => {
  bin = await ffmpegPath();
  png = await make(['-f', 'lavfi', '-i', 'testsrc=size=1600x900:rate=1:duration=1', '-frames:v', '1'], 'png');
  clip = await make(['-f', 'lavfi', '-i', 'testsrc=size=640x360:rate=24:duration=3', '-c:v', 'libx264', '-pix_fmt', 'yuv420p'], 'mp4'); // sem áudio
  tone = await make(['-f', 'lavfi', '-i', 'sine=frequency=330:duration=2', '-c:a', 'libmp3lame'], 'mp3');
}, 60_000);

const st = STYLES.documentary!;
const base = { aspect: '9:16' as const, style: st };

describe('wrapText', () => {
  it('quebra por palavras, sem passar do limite e com no máximo 4 linhas', () => {
    const t = wrapText('As pirâmides de Gizé foram erguidas há mais de quatro mil anos pelos egípcios antigos às margens do rio Nilo', 24);
    const lines = t.split('\n');
    expect(lines.length).toBeLessThanOrEqual(4);
    expect(lines.every((l) => l.length <= 24)).toBe(true);
    expect(wrapText('  curto  ', 24)).toBe('curto');
  });
});

describe('renderSegment (FFmpeg real)', () => {
  it('imagem + narração + texto: segmento vertical 720x1280 com a duração pedida e som', async () => {
    expect((await fontPath()).endsWith('.ttf')).toBe(true);
    const seg = await renderSegment({ ...base, media: { bytes: png, kind: 'image' }, audio: tone, seconds: 4, overlay: 'Pirâmides de Gizé: 4.500 anos' });
    const secs = await mediaSeconds(seg);
    expect(secs).toBeGreaterThan(3.8);
    expect(secs).toBeLessThan(4.3);
    const r = await concatSegments([seg]);
    expect(r).toMatchObject({ width: 720, height: 1280 });
  }, 60_000);

  it('vídeo curto é repetido para cobrir a cena e vira horizontal 1280x720 no estilo cinematográfico', async () => {
    const seg = await renderSegment({ aspect: '16:9', style: STYLES.cinematic!, media: { bytes: clip, kind: 'video' }, seconds: 5, overlay: null });
    const r = await concatSegments([seg]);
    expect(r).toMatchObject({ width: 1280, height: 720 });
    expect(r.seconds).toBeGreaterThan(4.8);
    expect(r.seconds).toBeLessThan(5.3);
  }, 60_000);

  it('tempo da narração: com atempo 1.25 a fala de 2s cabe sem estourar a cena', async () => {
    const seg = await renderSegment({ ...base, media: { bytes: png, kind: 'image' }, audio: tone, seconds: 3, tempo: 1.25 });
    expect(await mediaSeconds(seg)).toBeGreaterThan(2.8);
  }, 60_000);
});

describe('concatSegments', () => {
  it('une cenas sem reencodar: a duração é a soma e o formato se mantém', async () => {
    const a = await renderSegment({ ...base, media: { bytes: png, kind: 'image' }, audio: tone, seconds: 3, overlay: 'Cena 1' });
    const b = await renderSegment({ ...base, media: { bytes: clip, kind: 'video' }, seconds: 2, overlay: 'Cena 2' });
    const c = await renderSegment({ ...base, media: { bytes: png, kind: 'image' }, seconds: 4 });
    const r = await concatSegments([a, b, c]);
    expect(r.seconds).toBeGreaterThan(8.7);
    expect(r.seconds).toBeLessThan(9.4);
    expect(r).toMatchObject({ width: 720, height: 1280 });
    expect(r.bytes.subarray(4, 8).toString()).toBe('ftyp');
    await expect(concatSegments([])).rejects.toThrow(/Nenhum segmento/);
  }, 120_000);
});
