import { execFile } from 'node:child_process';
import { constants } from 'node:fs';
import { access, chmod, copyFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

/** Locais onde o build deixa o binário (.ffmpeg/ffmpeg): depende de onde a função considera ser a pasta atual. */
function bundledCandidates(): string[] {
  const cwd = process.cwd();
  return [path.join(cwd, '.ffmpeg', 'ffmpeg'), path.join(cwd, 'apps', 'web', '.ffmpeg', 'ffmpeg'), '/var/task/apps/web/.ffmpeg/ffmpeg', '/var/task/.ffmpeg/ffmpeg'];
}

let resolved: string | null = null;

/** Garante um binário executável: se o arquivo empacotado perdeu a permissão de execução, usa uma cópia em /tmp. */
async function executable(file: string): Promise<string> {
  try {
    await access(file, constants.X_OK);
    return file;
  } catch {
    const copy = path.join(tmpdir(), `ffmpeg-${process.pid}`);
    await copyFile(file, copy);
    await chmod(copy, 0o755);
    return copy;
  }
}

/** FFmpeg: FFMPEG_PATH (se definido) → binário empacotado no deploy (.ffmpeg/ffmpeg) → binário do pacote @ffmpeg-installer. */
export async function ffmpegPath(): Promise<string> {
  if (process.env.FFMPEG_PATH) return process.env.FFMPEG_PATH;
  if (resolved) return resolved;
  for (const c of bundledCandidates()) {
    try {
      await access(c, constants.R_OK);
      return (resolved = await executable(c));
    } catch { /* próximo */ }
  }
  // Nome montado em tempo de execução de propósito: assim o empacotador da Vercel NÃO tenta seguir os links do pnpm até o binário
  // (isso quebrava o deploy). Esse caminho só serve em desenvolvimento/testes; no deploy vale o .ffmpeg/ffmpeg.
  const name = process.env.FFMPEG_PACKAGE || ['@ffmpeg-installer', 'ffmpeg'].join('/');
  const mod = (await import(/* webpackIgnore: true */ name)) as { default?: { path: string }; path?: string };
  return (resolved = await executable((mod.default?.path ?? mod.path) as string));
}

/** Só para testes: esquece o caminho já resolvido. */
export const _resetFfmpegPath = () => { resolved = null; };

type FfmpegError = Error & { stderr: string };

function run(bin: string, args: string[], timeoutMs: number): Promise<{ stderr: string }> {
  return new Promise((resolve, reject) => {
    execFile(bin, args, { timeout: timeoutMs, maxBuffer: 16 * 1024 * 1024 }, (err, _stdout, stderr) => {
      if (err) {
        const e = new Error(`FFmpeg falhou: ${String(stderr || err.message).split('\n').filter(Boolean).slice(-3).join(' | ').slice(0, 400)}`) as FfmpegError;
        e.stderr = String(stderr);
        reject(e);
      } else resolve({ stderr });
    });
  });
}

/** `ffmpeg -i arquivo` sem saída "falha" de propósito, mas imprime duração, trilhas e dimensões. */
async function probe(bin: string, file: string): Promise<string> {
  try {
    return (await run(bin, ['-hide_banner', '-i', file], 30_000)).stderr;
  } catch (e) {
    return (e as FfmpegError).stderr ?? '';
  }
}

export interface RenderResult {
  bytes: Buffer;
  width: number;
  height: number;
  /** Duração real do arquivo final. */
  seconds: number;
  /** Aviso não fatal (ex.: clipes mais curtos que o pedido, áudio descartado). */
  note?: string;
}

const dims = (log: string) => {
  const m = /Video:[^\n]*?(\d{2,5})x(\d{2,5})/.exec(log);
  return m ? { width: Number(m[1]), height: Number(m[2]) } : { width: 0, height: 0 };
};
const duration = (log: string) => {
  const m = /Duration: (\d+):(\d+):(\d+(?:\.\d+)?)/.exec(log);
  return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : 0;
};

/**
 * Une os clipes na ordem e corta na duração exata pedida. Reencoda (H.264 + AAC, faststart) para o corte ser preciso e
 * o arquivo servir em todas as redes. Se a união direta falhar (clipes com parâmetros diferentes), refaz sem áudio.
 */
export async function renderFinal(o: { clips: Uint8Array[]; targetSeconds: number }): Promise<RenderResult> {
  if (o.clips.length === 0) throw new Error('Nenhum clipe para montar.');
  const bin = await ffmpegPath();
  const dir = await mkdtemp(path.join(tmpdir(), 'studio-'));
  try {
    const files: string[] = [];
    for (let i = 0; i < o.clips.length; i++) {
      const f = path.join(dir, `clip${i}.mp4`);
      await writeFile(f, o.clips[i]!);
      files.push(f);
    }
    // cada clipe precisa ser um vídeo legível: um clipe quebrado não pode sumir em silêncio do resultado
    for (let i = 0; i < files.length; i++) {
      const info = await probe(bin, files[i]!);
      const d = duration(info);
      if (!/Video:/.test(info) || d <= 0) throw new Error(`O clipe ${i + 1} está corrompido ou não é um vídeo.`);
    }
    const out = path.join(dir, 'final.mp4');
    const enc = ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-pix_fmt', 'yuv420p'];
    const t = String(Math.max(1, o.targetSeconds));
    let note: string | undefined;

    await writeFile(path.join(dir, 'list.txt'), files.map((f) => `file '${f.replace(/'/g, "'\\''")}'`).join('\n'));
    try {
      await run(bin, ['-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', path.join(dir, 'list.txt'), '-t', t, ...enc, '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', out], 240_000);
    } catch {
      const inputs = files.flatMap((f) => ['-i', f]);
      const chain = files.map((_, i) => `[${i}:v:0]`).join('') + `concat=n=${files.length}:v=1:a=0[v]`;
      await run(bin, ['-v', 'error', '-y', ...inputs, '-filter_complex', chain, '-map', '[v]', '-t', t, ...enc, '-an', '-movflags', '+faststart', out], 240_000);
      note = 'Os clipes não puderam ser unidos com áudio; o vídeo final saiu sem som.';
    }

    const info = await probe(bin, out);
    const bytes = await readFile(out);
    const seconds = Math.round(duration(info) * 10) / 10;
    const short = seconds > 0 && seconds < o.targetSeconds - 0.5;
    return {
      bytes,
      ...dims(info),
      seconds,
      note: [note, short ? `Os clipes geraram só ${seconds}s dos ${o.targetSeconds}s pedidos.` : null].filter(Boolean).join(' ') || undefined,
    };
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/** Reduz uma imagem (JPEG) até caber em `maxBytes` — o YouTube só aceita thumbnail de até 2 MB. Devolve a original se já couber. */
export async function fitImage(bytes: Uint8Array, maxBytes: number): Promise<{ bytes: Uint8Array; mime: string } | null> {
  const isPng = bytes[0] === 0x89 && bytes[1] === 0x50;
  const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8;
  if (bytes.length <= maxBytes && (isPng || isJpeg)) return { bytes, mime: isPng ? 'image/png' : 'image/jpeg' };
  const bin = await ffmpegPath();
  const dir = await mkdtemp(path.join(tmpdir(), 'img-'));
  try {
    await writeFile(path.join(dir, 'in'), bytes);
    for (const q of ['3', '6', '10', '16']) {
      const out = path.join(dir, `out${q}.jpg`);
      await run(bin, ['-v', 'error', '-y', '-i', path.join(dir, 'in'), '-q:v', q, '-frames:v', '1', out], 30_000);
      const b = await readFile(out);
      if (b.length <= maxBytes) return { bytes: new Uint8Array(b), mime: 'image/jpeg' };
    }
    return null;
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

// ── Edição do Modo Documentário: um segmento por cena + união sem reencodar ─────────────

export const FORMAT_SIZE = { '9:16': { w: 720, h: 1280 }, '16:9': { w: 1280, h: 720 } } as const;
const FPS = 30;

/** Fonte do texto na tela (vai junto no deploy, em assets/fonts). FONT_PATH troca por outra. */
export async function fontPath(): Promise<string> {
  if (process.env.FONT_PATH) return process.env.FONT_PATH;
  const cwd = process.cwd();
  for (const c of [path.join(cwd, 'assets', 'fonts', 'DejaVuSans-Bold.ttf'), path.join(cwd, 'apps', 'web', 'assets', 'fonts', 'DejaVuSans-Bold.ttf'), '/var/task/apps/web/assets/fonts/DejaVuSans-Bold.ttf']) {
    try { await access(c, constants.R_OK); return c; } catch { /* próxima */ }
  }
  throw new Error('Fonte do texto na tela não encontrada (assets/fonts).');
}

/** Duração (s) de um arquivo de áudio/vídeo/imagem em memória; 0 se não der para ler. */
export async function mediaSeconds(bytes: Uint8Array): Promise<number> {
  const dir = await mkdtemp(path.join(tmpdir(), 'probe-'));
  try {
    await writeFile(path.join(dir, 'in'), bytes);
    return duration(await probe(await ffmpegPath(), path.join(dir, 'in')));
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/** Quebra o texto em linhas de até `max` caracteres (sem cortar palavras) para caber na tela. */
export function wrapText(text: string, max: number): string {
  const lines: string[] = [];
  let cur = '';
  for (const w of text.replace(/\s+/g, ' ').trim().split(' ')) {
    if (cur && (cur + ' ' + w).length > max) { lines.push(cur); cur = w; } else cur = cur ? `${cur} ${w}` : w;
  }
  if (cur) lines.push(cur);
  return lines.slice(0, 4).join('\n');
}

export interface SegmentInput {
  media: { bytes: Uint8Array; kind: 'video' | 'image' };
  /** Narração da cena (já pronta); sem ela, mantém o som do clipe (se tiver) ou fica mudo. */
  audio?: Uint8Array | null;
  seconds: number;
  overlay?: string | null;
  aspect: '9:16' | '16:9';
  style: { fade: number; zoom: number; textSize: number; textBox: boolean; bars: boolean };
  /** Acelera/desacelera a narração (0.8 a 1.25) para o total fechar na duração pedida. */
  tempo?: number;
}

/** Renderiza UMA cena já editada: enquadra no formato, zoom lento nas imagens, texto animado na tela, fades e áudio. */
export async function renderSegment(o: SegmentInput): Promise<Buffer> {
  const bin = await ffmpegPath();
  const { w, h } = FORMAT_SIZE[o.aspect];
  const D = Math.max(1, Math.round(o.seconds * 100) / 100);
  const fade = Math.min(o.style.fade, D / 4);
  const dir = await mkdtemp(path.join(tmpdir(), 'seg-'));
  try {
    const mediaFile = path.join(dir, 'media');
    await writeFile(mediaFile, o.media.bytes);
    const args = ['-v', 'error', '-y'];
    let vf: string;
    if (o.media.kind === 'image') {
      const bw = Math.round((w * 1.5) / 2) * 2, bh = Math.round((h * 1.5) / 2) * 2, frames = Math.round(D * FPS);
      args.push('-loop', '1', '-framerate', String(FPS), '-i', mediaFile);
      vf = `scale=${bw}:${bh}:force_original_aspect_ratio=increase,crop=${bw}:${bh},zoompan=z='1+${o.style.zoom}*on/${frames}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s=${w}x${h}:fps=${FPS},setsar=1`;
    } else {
      args.push('-stream_loop', '-1', '-i', mediaFile);
      vf = `scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h},setsar=1,fps=${FPS}`;
    }
    const hasClipAudio = o.media.kind === 'video' && /Audio:/.test(await probe(bin, mediaFile));
    let audioChain: string;
    if (o.audio) {
      const af = path.join(dir, 'narration');
      await writeFile(af, o.audio);
      args.push('-i', af);
      audioChain = `[1:a]${o.tempo && Math.abs(o.tempo - 1) > 0.01 ? `atempo=${Math.min(1.25, Math.max(0.8, o.tempo))},` : ''}aresample=44100,apad,atrim=0:${D},asetpts=PTS-STARTPTS`;
    } else if (hasClipAudio) {
      audioChain = `[0:a]aresample=44100,apad,atrim=0:${D},asetpts=PTS-STARTPTS`;
    } else {
      args.push('-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo');
      audioChain = `[1:a]atrim=0:${D},asetpts=PTS-STARTPTS`;
    }
    if (o.overlay?.trim()) {
      const tf = path.join(dir, 'overlay.txt');
      await writeFile(tf, wrapText(o.overlay, o.aspect === '9:16' ? 24 : 44));
      const font = await fontPath();
      const a = `if(lt(t,0.5),t/0.5,if(gt(t,${D - 0.5}),(${D}-t)/0.5,1))`;
      vf += `,drawtext=fontfile='${font}':textfile='${tf}':fontsize=${Math.round(h * o.style.textSize)}:fontcolor=white:x=(w-text_w)/2:y=h-text_h-${Math.round(h * (o.style.bars ? 0.14 : 0.1))}:line_spacing=8:${o.style.textBox ? 'box=1:boxcolor=black@0.6:boxborderw=16:' : 'shadowcolor=black@0.8:shadowx=2:shadowy=2:'}alpha='${a}'`;
    }
    if (o.style.bars) vf += ',drawbox=x=0:y=0:w=iw:h=ih*0.09:color=black:t=fill,drawbox=x=0:y=ih*0.91:w=iw:h=ih*0.09:color=black:t=fill';
    if (fade > 0) vf += `,fade=t=in:st=0:d=${fade},fade=t=out:st=${D - fade}:d=${fade}`;
    const af = fade > 0 ? `${audioChain},afade=t=in:st=0:d=${fade},afade=t=out:st=${D - fade}:d=${fade}[a]` : `${audioChain}[a]`;
    const out = path.join(dir, 'seg.mp4');
    await run(bin, [...args, '-filter_complex', `[0:v]${vf}[v];${af}`, '-map', '[v]', '-map', '[a]', '-t', String(D), '-r', String(FPS), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-ar', '44100', '-ac', '2', '-b:a', '128k', '-movflags', '+faststart', out], 180_000);
    return await readFile(out);
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/** Une os segmentos (todos com os mesmos parâmetros) SEM reencodar: rápido mesmo para vídeos longos. */
export async function concatSegments(segments: Uint8Array[]): Promise<RenderResult> {
  if (!segments.length) throw new Error('Nenhum segmento para unir.');
  const bin = await ffmpegPath();
  const dir = await mkdtemp(path.join(tmpdir(), 'cat-'));
  try {
    const files: string[] = [];
    for (let i = 0; i < segments.length; i++) { const f = path.join(dir, `s${String(i).padStart(5, '0')}.mp4`); await writeFile(f, segments[i]!); files.push(f); }
    await writeFile(path.join(dir, 'list.txt'), files.map((f) => `file '${f}'`).join('\n'));
    const out = path.join(dir, 'final.mp4');
    await run(bin, ['-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', path.join(dir, 'list.txt'), '-c', 'copy', '-movflags', '+faststart', out], 280_000);
    const info = await probe(bin, out);
    return { bytes: await readFile(out), ...dims(info), seconds: Math.round(duration(info) * 10) / 10 };
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/** Imagem lisa (cartão de fundo) para a cena que não achou mídia: o texto da cena aparece por cima. */
export async function cardImage(aspect: '9:16' | '16:9'): Promise<Uint8Array> {
  const { w, h } = FORMAT_SIZE[aspect];
  const dir = await mkdtemp(path.join(tmpdir(), 'card-'));
  try {
    const out = path.join(dir, 'card.png');
    await run(await ffmpegPath(), ['-v', 'error', '-y', '-f', 'lavfi', '-i', `color=c=0x141b2d:s=${w}x${h}`, '-frames:v', '1', out], 30_000);
    return new Uint8Array(await readFile(out));
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}
