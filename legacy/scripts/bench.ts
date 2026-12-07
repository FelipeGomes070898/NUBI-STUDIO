// Benchmark de tempo de produção: mede imagens + voz + render FFmpeg (provedores locais reais) por duração-alvo.
// Não mede latência de LLM/imagem/voz/vídeo de provedores externos (depende da rede e do provedor).
import fs from "node:fs";
import path from "node:path";
import { generateImage } from "../src/lib/providers/image";
import { synthesize } from "../src/lib/providers/voice";
import { renderVideo, validateMp4, FORMATS } from "../src/lib/render";

const mins = Number(process.argv[2] ?? 1), aspect = process.argv[3] ?? "16:9", fps = Number(process.argv[4] ?? 30);
const f = FORMATS[aspect]; const dir = path.resolve("data/_bench", `${mins}m`);
fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
const WORDS = "gravidade estrelas universo energia matéria tempo espaço luz órbita planeta galáxia radiação massa horizonte colapso fusão núcleo campo sinal onda".split(" ");
const sentence = (i: number) => Array.from({ length: 34 }, (_, k) => WORDS[(i * 7 + k * 3) % WORDS.length]).join(" ") + ".";
const nScenes = Math.max(1, Math.round((mins * 60) / 13)); // ~13 s de fala por cena
const T = { img: 0, tts: 0, render: 0 }; const t00 = Date.now();
async function main() {
  const scenes = [];
  for (let i = 0; i < nScenes; i++) {
    const img = path.join(dir, `img${i}.png`), aud = path.join(dir, `aud${i}.wav`), text = sentence(i);
    let t = Date.now(); await generateImage({ userId: "b", prompt: "x", orientation: "landscape", out: img, seed: i + 1, palette: ["#0b1030", "#5b21b6", "#0e7490"], provider: "local" }); T.img += Date.now() - t;
    t = Date.now(); const v = await synthesize({ userId: "b", text, language: "pt-BR", voice: "m1", speed: 1, style: "documentário", out: aud, provider: "local" }); T.tts += Date.now() - t;
    scenes.push({ n: i + 1, narration: text, imageFile: img, audioFile: aud, audioDur: v.duration, overlay: i % 4 === 0 ? `Cena ${i + 1}` : "", transition: "" });
  }
  const t = Date.now();
  const r = await renderVideo(scenes, { dir, w: f.w, h: f.h, fps, title: "bench", subtitles: true, music: "ambient", sfx: true, accent: "#22d3ee" });
  T.render = Date.now() - t;
  const v = await validateMp4(r.file, { w: f.w, h: f.h, fps, duration: r.total });
  const s = (ms: number) => (ms / 1000).toFixed(1);
  console.log(JSON.stringify({ alvoMin: mins, cenas: nScenes, videoSeg: +r.total.toFixed(1), formato: `${f.w}x${f.h}@${fps}`, imagensSeg: +s(T.img), vozSeg: +s(T.tts), renderSeg: +s(T.render), totalSeg: +s(Date.now() - t00), tempoRealX: +((Date.now() - t00) / 1000 / r.total).toFixed(2), tamanhoMB: +(fs.statSync(r.file).size / 1e6).toFixed(1), valido: v.ok }));
  fs.rmSync(dir, { recursive: true, force: true });
  process.exit(v.ok ? 0 : 1);
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
