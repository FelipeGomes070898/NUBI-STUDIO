export type Segment = { start: number; end: number; text: string };

const pad = (n: number, l = 2) => String(n).padStart(l, '0');
export function srtTime(sec: number): string {
  const ms = Math.max(0, Math.round(sec * 1000));
  return `${pad(Math.floor(ms / 3600000))}:${pad(Math.floor(ms / 60000) % 60)}:${pad(Math.floor(ms / 1000) % 60)},${pad(ms % 1000, 3)}`;
}
export function toSrt(segments: Segment[]): string {
  return segments.map((s, i) => `${i + 1}\n${srtTime(s.start)} --> ${srtTime(Math.max(s.end, s.start + 0.5))}\n${s.text.trim()}\n`).join('\n');
}

/** Lê um .srt (legendas baixadas do YouTube) em segmentos. */
export function parseSrt(srt: string): Segment[] {
  const out: Segment[] = [];
  const t = (h: string, m: string, s: string, ms: string) => Number(h) * 3600 + Number(m) * 60 + Number(s) + Number(ms) / 1000;
  for (const block of srt.replace(/\r/g, '').split(/\n{2,}/)) {
    const lines = block.split('\n').filter(Boolean);
    const i = lines.findIndex((l) => l.includes('-->'));
    if (i < 0) continue;
    const m = /(\d+):(\d+):(\d+)[,.](\d+)\s*-->\s*(\d+):(\d+):(\d+)[,.](\d+)/.exec(lines[i]!);
    if (!m) continue;
    const text = lines.slice(i + 1).join(' ').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
    if (text) out.push({ start: t(m[1]!, m[2]!, m[3]!, m[4]!), end: t(m[5]!, m[6]!, m[7]!, m[8]!), text });
  }
  return out;
}

/** Junta os segmentos de partes diferentes somando o deslocamento de cada parte. */
export function mergeChunks(chunks: Array<{ offset: number; segments: Segment[] }>): Segment[] {
  return chunks.flatMap((c) => c.segments.map((s) => ({ start: s.start + c.offset, end: s.end + c.offset, text: s.text })));
}

/** ID do vídeo a partir de link (watch, youtu.be, shorts, embed) ou do próprio ID. */
export function parseVideoId(input: string): string | null {
  const v = input.trim();
  if (/^[\w-]{11}$/.test(v)) return v;
  try {
    const u = new URL(v);
    const host = u.hostname.replace(/^www\.|^m\./, '');
    if (host === 'youtu.be') return /^[\w-]{11}$/.test(u.pathname.slice(1, 12)) ? u.pathname.slice(1, 12) : null;
    if (host === 'youtube.com') {
      const id = u.searchParams.get('v') ?? /^\/(?:shorts|embed|live)\/([\w-]{11})/.exec(u.pathname)?.[1] ?? null;
      return id && /^[\w-]{11}$/.test(id) ? id : null;
    }
  } catch { /* não é URL */ }
  return null;
}
