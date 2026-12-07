import fs from "node:fs";
import path from "node:path";
import { spawn, execFile } from "node:child_process";
import { promisify } from "node:util";
import { AppError } from "./errors";
import { probe } from "./storage";

const run = promisify(execFile);

export const FORMATS: Record<string, { w: number; h: number; label: string }> = {
  "16:9": { w: 1920, h: 1080, label: "Horizontal 1920×1080" },
  "9:16": { w: 1080, h: 1920, label: "Vertical 1080×1920" },
  "1:1": { w: 1080, h: 1080, label: "Quadrado 1080×1080" },
};
export const TRANSITION_T = 0.5; // duração do crossfade, também usada como respiro antes/depois da fala

export type RenderScene = { n: number; narration: string; imageFile: string; videoFile?: string; audioFile: string; audioDur: number; overlay: string; transition: string };
export type RenderOpts = {
  dir: string; w: number; h: number; fps: number; title: string; subtitles: boolean; music: "none" | "ambient"; sfx: boolean;
  accent: string; onProgress?: (fraction: number, label: string) => void;
};

export function findFont(bold = true): string {
  const c = [process.env.FONT_FILE, bold ? "/usr/share/fonts/opentype/inter/Inter-Bold.otf" : "/usr/share/fonts/opentype/inter/Inter-Regular.otf",
    bold ? "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf" : "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", "/usr/share/fonts/truetype/freefont/FreeSansBold.ttf"]
    .filter(Boolean) as string[];
  const f = c.find((x) => fs.existsSync(x));
  if (!f) throw new AppError({ what: "Renderizar vídeo", why: "Nenhuma fonte TTF/OTF encontrada.", integration: "FFmpeg", missing: ["FONT_FILE"], fix: "Instale fontes (ex.: fonts-dejavu-core) ou defina FONT_FILE.", retryable: false });
  return f;
}

/** Executa ffmpeg com leitura de progresso; em caso de falha devolve erro padronizado com o fim do log. */
export async function ffmpeg(args: string[], opt: { cwd?: string; totalSec?: number; onFrac?: (f: number) => void } = {}) {
  await new Promise<void>((resolve, reject) => {
    const p = spawn("ffmpeg", ["-y", "-hide_banner", "-nostats", "-progress", "pipe:1", ...args], { cwd: opt.cwd });
    let err = "";
    p.stderr.on("data", (d) => { err = (err + d).slice(-4000); });
    p.stdout.on("data", (d) => {
      const m = String(d).match(/out_time_us=(\d+)/g);
      if (m && opt.totalSec && opt.onFrac) opt.onFrac(Math.min(1, Number(m[m.length - 1].split("=")[1]) / 1e6 / opt.totalSec));
    });
    p.on("error", (e) => reject(new AppError({ what: "Executar FFmpeg", why: e.message, integration: "FFmpeg", missing: ["ffmpeg"], fix: "Instale o FFmpeg no servidor.", retryable: false })));
    p.on("close", (code) => code === 0 ? resolve() : reject(new AppError({ what: "Renderizar com FFmpeg", why: err.trim().split("\n").slice(-6).join(" | "), integration: "FFmpeg", fix: "Veja o log do sistema; verifique os assets da cena.", retryable: true })));
  });
}

export function wrap(text: string, max: number): string {
  const words = text.split(/\s+/).filter(Boolean), lines: string[] = [];
  let cur = "";
  for (const w of words) { if ((cur + " " + w).trim().length > max && cur) { lines.push(cur); cur = w; } else cur = (cur + " " + w).trim(); }
  if (cur) lines.push(cur);
  return lines.join("\n");
}

const TRANSITIONS = ["fade", "dissolve", "wipeleft", "slideleft", "circleopen", "smoothleft", "fadeblack"];
export function pickTransition(hint: string, i: number): string {
  const h = (hint || "").toLowerCase();
  if (/dissolv/.test(h)) return "dissolve"; if (/wipe|cortina/.test(h)) return "wipeleft"; if (/slide|desliz/.test(h)) return "slideleft";
  if (/zoom|circ/.test(h)) return "circleopen"; if (/black|preto/.test(h)) return "fadeblack"; if (/fade/.test(h)) return "fade";
  return TRANSITIONS[i % TRANSITIONS.length];
}

const ts = (s: number) => { const ms = Math.round(s * 1000); const p = (n: number, l = 2) => String(n).padStart(l, "0");
  return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`; };

/** Linhas de legenda sincronizadas ao áudio real de cada cena (tempo proporcional ao nº de caracteres). */
export function buildSrt(scenes: { narration: string; start: number; dur: number }[], maxChars: number): string {
  const out: string[] = []; let k = 1;
  for (const s of scenes) {
    const chunks: string[] = []; let cur = "";
    for (const w of s.narration.replace(/\s+/g, " ").trim().split(" ")) {
      if ((cur + " " + w).trim().length > maxChars && cur) { chunks.push(cur); cur = w; } else cur = (cur + " " + w).trim();
    }
    if (cur) chunks.push(cur);
    const total = chunks.reduce((a, c) => a + c.length, 0) || 1;
    let t = s.start;
    for (const c of chunks) {
      const d = (c.length / total) * s.dur;
      out.push(`${k++}\n${ts(t)} --> ${ts(t + d - 0.02)}\n${c}\n`);
      t += d;
    }
  }
  return out.join("\n");
}

export type Timeline = { starts: number[]; durs: number[]; total: number; narrStarts: number[] };
export function timeline(scenes: { audioDur: number }[]): Timeline {
  const durs = scenes.map((s) => TRANSITION_T + s.audioDur + TRANSITION_T);
  const starts: number[] = []; const narrStarts: number[] = [];
  let acc = 0;
  durs.forEach((d, i) => { const s = i === 0 ? 0 : acc; starts.push(s); narrStarts.push(s + TRANSITION_T); acc = s + d - TRANSITION_T; });
  return { starts, durs, total: durs.reduce((a, b) => a + b, 0) - (scenes.length - 1) * TRANSITION_T, narrStarts };
}

const MOVES = [
  (N: number) => ({ z: `1+0.12*on/${N}`, x: "iw/2-(iw/zoom/2)", y: "ih/2-(ih/zoom/2)" }),
  (N: number) => ({ z: "1.12", x: `(iw-iw/zoom)*on/${N}`, y: "ih/2-(ih/zoom/2)" }),
  (N: number) => ({ z: `1.12-0.12*on/${N}`, x: "iw/2-(iw/zoom/2)", y: "ih/2-(ih/zoom/2)" }),
  (N: number) => ({ z: "1.12", x: `(iw-iw/zoom)*(1-on/${N})`, y: "ih/2-(ih/zoom/2)" }),
];

async function renderSceneClip(i: number, s: RenderScene, o: RenderOpts, dur: number, font: string): Promise<string> {
  const out = `clip_${i}.mp4`;
  const N = Math.ceil(dur * o.fps);
  const mv = MOVES[i % MOVES.length](N);
  const chain = s.videoFile
    // clipe gerado por IA: enquadra no formato final e, se for mais curto que a cena, congela o último quadro
    ? [`[0:v]scale=${o.w}:${o.h}:force_original_aspect_ratio=increase,crop=${o.w}:${o.h}`, `fps=${o.fps}`, `tpad=stop_mode=clone:stop_duration=${dur.toFixed(2)}`,
      `trim=duration=${dur.toFixed(2)}`, "setpts=PTS-STARTPTS", "setsar=1,format=yuv420p"].join(",")
    : [`[0:v]scale=${o.w * 2}:${o.h * 2}:force_original_aspect_ratio=increase,crop=${o.w * 2}:${o.h * 2}`,
    `zoompan=z='${mv.z}':x='${mv.x}':y='${mv.y}':d=${N}:s=${o.w}x${o.h}:fps=${o.fps}`, "setsar=1,format=yuv420p"].join(",");
  let g = `${chain}[bg]`;
  let last = "bg";
  if (s.overlay.trim()) {
    const tf = `title_${i}.txt`;
    fs.writeFileSync(path.join(o.dir, tf), wrap(s.overlay.trim(), o.w < o.h ? 16 : 30));
    const fs1 = Math.round(o.h * (o.w < o.h ? 0.04 : 0.065));
    const a = `if(lt(t,0.6),0,if(lt(t,1.2),(t-0.6)/0.6,if(lt(t,${(dur - 1.2).toFixed(2)}),1,max(0,(${(dur - 0.7).toFixed(2)}-t)/0.5))))`;
    g += `;[bg]drawtext=fontfile=${font}:textfile=${tf}:fontsize=${fs1}:fontcolor=white:alpha='${a}':x=(w-text_w)/2:y='h*0.1+24*(1-min(1,max(0,(t-0.6)/0.6)))':box=1:boxcolor=black@0.4:boxborderw=${Math.round(fs1 * 0.4)}:line_spacing=${Math.round(fs1 * 0.2)}[tt]`;
    last = "tt";
  }
  const bar = Math.max(6, Math.round(o.h * 0.006));
  g += `;color=c=${o.accent.replace("#", "0x")}:s=${o.w}x${bar}:r=${o.fps}:d=${dur.toFixed(2)}[bar];[${last}][bar]overlay=x='-w+w*t/${dur.toFixed(2)}':y=${o.h - bar}:shortest=1[v]`;
  await ffmpeg(["-i", s.videoFile ?? s.imageFile, "-filter_complex", g, "-map", "[v]", "-t", dur.toFixed(2), "-an", "-r", String(o.fps),
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "19", "-pix_fmt", "yuv420p", out], { cwd: o.dir });
  return out;
}

export type RenderResult = { file: string; narrationWav: string; narrationMp3: string; srt: string; total: number; timeline: Timeline };

export async function renderVideo(scenes: RenderScene[], o: RenderOpts): Promise<RenderResult> {
  if (!scenes.length) throw new AppError({ what: "Renderizar vídeo", why: "Nenhuma cena para renderizar.", integration: "FFmpeg", fix: "Gere o roteiro/cenas primeiro.", retryable: false });
  const font = findFont(true);
  const tl = timeline(scenes);
  const N = scenes.length;
  // ---- 1) clips por cena (movimento de câmera + título animado + barra de progresso)
  const clips: string[] = [];
  for (let i = 0; i < N; i++) {
    o.onProgress?.(0.05 + 0.5 * (i / N), `Cena ${i + 1}/${N}`);
    clips.push(await renderSceneClip(i, scenes[i], o, tl.durs[i], font));
  }
  // ---- 2) narração posicionada na linha do tempo (sincronização pelo áudio real)
  const narr = scenes.map((_, i) => `[${i}:a]aformat=sample_rates=48000:channel_layouts=stereo,adelay=${Math.round(tl.narrStarts[i] * 1000)}|${Math.round(tl.narrStarts[i] * 1000)}[a${i}]`).join(";");
  const mixIn = scenes.map((_, i) => `[a${i}]`).join("");
  await ffmpeg([...scenes.flatMap((s) => ["-i", s.audioFile]), "-filter_complex",
    `${narr};${mixIn}amix=inputs=${N}:normalize=0:duration=longest,apad=whole_dur=${tl.total.toFixed(2)},atrim=0:${tl.total.toFixed(2)},loudnorm=I=-16:TP=-1.5:LRA=11[nar]`,
    "-map", "[nar]", "-ar", "48000", "narration.wav"], { cwd: o.dir });
  await ffmpeg(["-i", "narration.wav", "-c:a", "libmp3lame", "-q:a", "2", "narration.mp3"], { cwd: o.dir });
  o.onProgress?.(0.62, "Narração mixada");
  // ---- 3) legendas (SRT) sincronizadas
  const max = o.w < o.h ? 22 : o.w === o.h ? 30 : 42;
  fs.writeFileSync(path.join(o.dir, "subs.srt"), buildSrt(scenes.map((s, i) => ({ narration: s.narration, start: tl.narrStarts[i], dur: s.audioDur })), max));
  // ---- 4) montagem final: xfade + legendas + música com ducking + whoosh nas transições
  const parts: string[] = [];
  let prev = "0:v";
  for (let k = 1; k < N; k++) {
    const off = tl.durs.slice(0, k).reduce((a, b) => a + b, 0) - k * TRANSITION_T;
    parts.push(`[${prev}][${k}:v]xfade=transition=${pickTransition(scenes[k].transition, k)}:duration=${TRANSITION_T}:offset=${off.toFixed(3)}[x${k}]`);
    prev = `x${k}`;
  }
  const fsz = o.w < o.h ? 12 : o.w === o.h ? 14 : 16;
  const sub = o.subtitles ? `subtitles=subs.srt:force_style='FontName=Inter,FontSize=${fsz},Bold=1,PrimaryColour=&H00FFFFFF,OutlineColour=&H90000000,BorderStyle=1,Outline=2,Shadow=0,MarginV=${Math.round(o.h * 0.04)}'` : "null";
  parts.push(`[${prev}]${sub}[vout]`);
  const inputs: string[] = clips.flatMap((c) => ["-i", c]);
  inputs.push("-i", "narration.wav");
  const narIdx = N; let nextIdx = N + 1;
  const labels: string[] = [];
  if (o.music === "ambient") {
    inputs.push("-f", "lavfi", "-t", (tl.total + 1).toFixed(1), "-i",
      "aevalsrc=0.12*sin(2*PI*110*t)+0.08*sin(2*PI*164.81*t)+0.06*sin(2*PI*220.5*t+0.5*sin(2*PI*0.13*t))|0.12*sin(2*PI*110.4*t)+0.08*sin(2*PI*165.2*t)+0.06*sin(2*PI*219.8*t+0.5*sin(2*PI*0.11*t)):s=48000");
    parts.push(`[${narIdx}:a]asplit=2[narA][narB]`);
    parts.push(`[${nextIdx}:a]lowpass=f=1200,aecho=0.8:0.8:700|1100:0.35|0.25,volume=0.55,afade=t=in:d=3,afade=t=out:st=${Math.max(0, tl.total - 3).toFixed(2)}:d=3[mus]`);
    parts.push(`[mus][narB]sidechaincompress=threshold=0.03:ratio=10:attack=15:release=500[duck]`);
    labels.push("[narA]", "[duck]"); nextIdx++;
  } else labels.push(`[${narIdx}:a]`);
  if (o.sfx && N > 1) {
    inputs.push("-f", "lavfi", "-t", "0.8", "-i", "anoisesrc=d=0.8:c=pink:a=0.6");
    const K = N - 1;
    parts.push(`[${nextIdx}:a]highpass=f=300,lowpass=f=4500,afade=t=in:d=0.4,afade=t=out:st=0.4:d=0.4,volume=0.45,aformat=channel_layouts=stereo,asplit=${K}${Array.from({ length: K }, (_, k) => `[w${k}]`).join("")}`);
    for (let k = 1; k < N; k++) {
      const ms = Math.max(0, Math.round((tl.durs.slice(0, k).reduce((a, b) => a + b, 0) - k * TRANSITION_T - 0.1) * 1000));
      parts.push(`[w${k - 1}]adelay=${ms}|${ms}[wd${k}]`);
      labels.push(`[wd${k}]`);
    }
  }
  parts.push(`${labels.join("")}amix=inputs=${labels.length}:normalize=0:duration=first,alimiter=limit=0.95[aout]`);
  const fin = "final.mp4";
  await ffmpeg([...inputs, "-filter_complex", parts.join(";"), "-map", "[vout]", "-map", "[aout]", "-t", tl.total.toFixed(2),
    "-c:v", "libx264", "-preset", process.env.RENDER_PRESET ?? "veryfast", "-crf", "19", "-pix_fmt", "yuv420p", "-r", String(o.fps),
    "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-movflags", "+faststart", fin],
    { cwd: o.dir, totalSec: tl.total, onFrac: (f) => o.onProgress?.(0.65 + 0.35 * f, "Montagem final") });
  for (const c of clips) fs.rmSync(path.join(o.dir, c), { force: true });
  return { file: path.join(o.dir, fin), narrationWav: path.join(o.dir, "narration.wav"), narrationMp3: path.join(o.dir, "narration.mp3"), srt: path.join(o.dir, "subs.srt"), total: tl.total, timeline: tl };
}

export type Validation = { ok: boolean; checks: { name: string; ok: boolean; detail: string }[]; warnings: string[]; duration: number | null };

/** Valida o MP4 de verdade: codecs, resolução, fps, duração, tamanho, decodificação completa e áudio audível. */
export async function validateMp4(file: string, expect: { w: number; h: number; fps: number; duration: number }): Promise<Validation> {
  const checks: Validation["checks"] = []; const warnings: string[] = [];
  const add = (name: string, ok: boolean, detail: string) => checks.push({ name, ok, detail });
  const size = fs.existsSync(file) ? fs.statSync(file).size : 0;
  add("Arquivo existe e não está vazio", size > 10_000, `${size} bytes`);
  const raw = probe(file).raw as { streams?: Record<string, string>[]; format?: { duration?: string } } | null;
  const v = raw?.streams?.find((s) => s.codec_type === "video"), a = raw?.streams?.find((s) => s.codec_type === "audio");
  add("Vídeo H.264", v?.codec_name === "h264", String(v?.codec_name));
  add("Áudio AAC", a?.codec_name === "aac", String(a?.codec_name));
  add("Resolução", Number(v?.width) === expect.w && Number(v?.height) === expect.h, `${v?.width}x${v?.height} (esperado ${expect.w}x${expect.h})`);
  const [fn, fd] = String(v?.r_frame_rate ?? "0/1").split("/").map(Number);
  add("FPS", Math.abs(fn / (fd || 1) - expect.fps) < 0.5, `${(fn / (fd || 1)).toFixed(2)} (esperado ${expect.fps})`);
  const dur = raw?.format?.duration ? Number(raw.format.duration) : null;
  add("Duração coerente com a timeline", dur != null && Math.abs(dur - expect.duration) < 0.6, `${dur?.toFixed(2)}s (esperado ${expect.duration.toFixed(2)}s)`);
  try {
    const r = await run("ffmpeg", ["-v", "error", "-i", file, "-f", "null", "-"], { maxBuffer: 1 << 24 });
    add("Decodificação completa sem erros", !r.stderr.trim(), r.stderr.trim().slice(0, 200) || "ok");
  } catch (e) { add("Decodificação completa sem erros", false, e instanceof Error ? e.message.slice(0, 200) : "falha"); }
  try {
    const r = await run("ffmpeg", ["-i", file, "-vn", "-af", "volumedetect", "-f", "null", "-"], { maxBuffer: 1 << 24 });
    const m = r.stderr.match(/mean_volume: (-?[\d.]+) dB/);
    add("Áudio audível", !!m && Number(m[1]) > -60, m ? `${m[1]} dB médio` : "não medido");
  } catch { add("Áudio audível", false, "falha ao medir"); }
  return { ok: checks.every((c) => c.ok), checks, warnings, duration: dur };
}
