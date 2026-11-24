import fs from "node:fs";
import path from "node:path";
import { generateImage } from "../src/lib/providers/image";
import { synthesize } from "../src/lib/providers/voice";
import { renderVideo, validateMp4, FORMATS } from "../src/lib/render";
import { probe } from "../src/lib/storage";

async function main() {
// Smoke test do render, sem banco: provedores locais reais (FFmpeg + espeak-ng).
const aspect = process.argv[2] ?? "16:9", fps = Number(process.argv[3] ?? 30);
const dir = path.resolve("data/_smoke", aspect.replace(":", "x"));
fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
const f = FORMATS[aspect];
const texts = ["Os buracos negros são regiões do espaço onde a gravidade é tão intensa que nem a luz consegue escapar.",
  "Eles se formam quando estrelas muito massivas colapsam no fim da vida.", "O limite sem retorno é chamado de horizonte de eventos."];
const scenes = [];
for (let i = 0; i < texts.length; i++) {
  const img = path.join(dir, `img${i}.png`), aud = path.join(dir, `aud${i}.wav`);
  await generateImage({ userId: "t", prompt: "x", orientation: aspect === "9:16" ? "portrait" : aspect === "1:1" ? "square" : "landscape", out: img, seed: i + 1, palette: ["#0b1030", "#5b21b6", "#0e7490"], provider: "local" });
  const v = await synthesize({ userId: "t", text: texts[i], language: "pt-BR", voice: "m1", speed: 1, style: "documentário", out: aud, provider: "local" });
  scenes.push({ n: i + 1, narration: texts[i], imageFile: img, audioFile: aud, audioDur: v.duration, overlay: ["Buracos Negros", "", "Horizonte de eventos"][i], transition: "" });
}
const t0 = Date.now();
const r = await renderVideo(scenes, { dir, w: f.w, h: f.h, fps, title: "t", subtitles: true, music: "ambient", sfx: true, accent: "#22d3ee", onProgress: (p, l) => process.stdout.write(`\r${Math.round(p * 100)}% ${l}      `) });
console.log(`\nrender ${((Date.now() - t0) / 1000).toFixed(1)}s total=${r.total.toFixed(2)}`);
const v = await validateMp4(r.file, { w: f.w, h: f.h, fps, duration: r.total });
console.log(JSON.stringify(v.checks, null, 1), v.ok ? "VALID" : "INVALID", probe(r.file).duration);
process.exit(v.ok ? 0 : 1);
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e, e?.view ?? ""); process.exit(1); });
