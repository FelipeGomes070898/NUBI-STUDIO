import { execFile } from 'node:child_process';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { UserError } from '@/server/errors';
import { ffmpegPath } from '@/server/studio/render';

export const CHUNK_SEC = 600;

/** Extrai só o áudio (mono, 16 kHz, MP3 de 32 kbps ≈ 14 MB/hora) e divide em partes de 10 min: cabe no limite de 25 MB dos provedores. */
export async function splitAudio(input: Uint8Array): Promise<{ chunks: Array<{ bytes: Uint8Array; offset: number }>; totalSec: number }> {
  const bin = await ffmpegPath();
  const dir = await mkdtemp(path.join(tmpdir(), 'tr-'));
  try {
    await writeFile(path.join(dir, 'in.bin'), input);
    const log = await new Promise<string>((resolve, reject) => {
      execFile(bin, ['-hide_banner', '-y', '-i', path.join(dir, 'in.bin'), '-vn', '-ac', '1', '-ar', '16000', '-b:a', '32k', '-f', 'segment', '-segment_time', String(CHUNK_SEC), '-reset_timestamps', '1', path.join(dir, 'p%03d.mp3')],
        { timeout: 600_000, maxBuffer: 16 * 1024 * 1024 }, (err, _o, stderr) => (err ? reject(new UserError(`Não consegui ler o áudio deste arquivo (${String(stderr || err.message).split('\n').filter(Boolean).slice(-1)[0]?.slice(0, 160)}).`)) : resolve(String(stderr))));
    });
    const files = (await readdir(dir)).filter((f) => /^p\d+\.mp3$/.test(f)).sort();
    if (!files.length) throw new UserError('Este arquivo não tem áudio para transcrever.');
    const chunks = await Promise.all(files.map(async (f, i) => ({ bytes: new Uint8Array(await readFile(path.join(dir, f))), offset: i * CHUNK_SEC })));
    // tempo total: último "time=" impresso pelo ffmpeg
    const times = [...log.matchAll(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/g)].pop();
    const totalSec = times ? Number(times[1]) * 3600 + Number(times[2]) * 60 + Number(times[3]) : files.length * CHUNK_SEC;
    return { chunks, totalSec };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
