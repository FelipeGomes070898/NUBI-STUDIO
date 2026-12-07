import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { AppError, httpError, notConfigured } from "../errors";
import { usage } from "../db";
import { resolve, recordResult } from "./registry";
import { apiUrl } from "./url";

const run = promisify(execFile);
export type Orientation = "landscape" | "portrait" | "square";
export const SIZES: Record<Orientation, [number, number]> = { landscape: [1920, 1080], portrait: [1080, 1920], square: [1080, 1080] };
export const orientationOf = (aspect: string): Orientation => (aspect === "9:16" ? "portrait" : aspect === "1:1" ? "square" : "landscape");

export type ImageResult = { source: "openai" | "local"; model: string };

/** Fundo procedural animável gerado com FFmpeg (gradientes + grão + estrelas opcionais). Não é imagem de IA. */
async function localGraphic(out: string, o: Orientation, seed: number, palette: string[], stars: boolean) {
  const [w, h] = SIZES[o];
  const col = (i: number, d: string) => (palette[i % Math.max(1, palette.length)] ?? d).replace("#", "0x");
  const vf = ["format=rgb24", "noise=alls=10:allf=t", stars ? "geq=r='if(gt(random(0),0.9992),255,r(X,Y))':g='if(gt(random(0),0.9992),255,g(X,Y))':b='if(gt(random(0),0.9992),255,b(X,Y))'" : "null", "vignette=PI/5"].join(",");
  await run("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i",
    `gradients=s=${w}x${h}:c0=${col(seed, "0x0b1030")}:c1=${col(seed + 1, "0x3b1a78")}:c2=${col(seed + 2, "0x0a2a4a")}:x0=${(seed * 137) % w}:y0=0:x1=${w - ((seed * 91) % w)}:y1=${h}:seed=${seed}:type=${seed % 2 ? "linear" : "radial"}:nb_colors=3`,
    "-vf", vf, "-frames:v", "1", out]);
}

export async function generateImage(opts: { userId: string; channelId?: string | null; prompt: string; orientation: Orientation; out: string; provider?: string | null;
  seed?: number; palette?: string[]; stars?: boolean; requireAI?: boolean }): Promise<ImageResult> {
  fs.mkdirSync(path.dirname(opts.out), { recursive: true });
  const p = resolve("image", opts.userId, opts.provider, !!opts.requireAI);
  if (!p) throw notConfigured("Imagem", "Gerar imagem", ["OPENAI_API_KEY (provedor de imagem)"], "Configure um provedor de imagem em Configurações → Provedores de IA.");
  if (p.id === "local") {
    await localGraphic(opts.out, opts.orientation, opts.seed ?? 1, opts.palette ?? [], opts.stars ?? true);
    usage(opts.userId, opts.channelId ?? null, "image", "local", "gradients", 0, 1, true);
    return { source: "local", model: "gradients" };
  }
  const gw = p.id !== "openai";
  const dalle = p.model.startsWith("dall-e");
  const size = dalle ? { landscape: "1792x1024", portrait: "1024x1792", square: "1024x1024" }[opts.orientation] : { landscape: "1536x1024", portrait: "1024x1536", square: "1024x1024" }[opts.orientation];
  const base: Record<string, unknown> = { model: p.model, prompt: opts.prompt.slice(0, 3900), n: 1 };
  if (dalle) base.response_format = "b64_json";
  const ctx = { what: "Gerar imagem", integration: `Imagem: ${p.label}` };
  const post = async (body: Record<string, unknown>) => {
    try { return await fetch(apiUrl(p.baseUrl || "https://api.openai.com", "/images/generations"), { method: "POST", headers: { authorization: `Bearer ${p.apiKey}`, "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(240_000) }); }
    catch (e) { throw new AppError({ ...ctx, why: `Sem resposta: ${e instanceof Error ? e.message : e}`, fix: "Verifique a rede do servidor e tente novamente.", retryable: true }); }
  };
  let res = await post({ ...base, size });
  if (gw && res.status === 400) res = await post(base); // gateway pode não aceitar 'size'/proporção: repete sem; o render recorta para o formato do vídeo
  if (!res.ok) { const err = await httpError(res, ctx); recordResult("image", opts.userId, p.id, false, err.view.why); usage(opts.userId, opts.channelId ?? null, "image", p.id, p.model, 0, 0, false); throw err; }
  const j = (await res.json()) as { data: { b64_json?: string; url?: string }[] };
  const d = j.data?.[0];
  let buf: Buffer;
  if (d?.b64_json) buf = Buffer.from(d.b64_json, "base64");
  else if (d?.url) buf = Buffer.from(await (await fetch(d.url)).arrayBuffer());
  else throw new AppError({ ...ctx, why: "A resposta não trouxe imagem.", fix: "Tente novamente.", retryable: true });
  fs.writeFileSync(opts.out, buf);
  usage(opts.userId, opts.channelId ?? null, "image", p.id, p.model, 0, 1, true);
  recordResult("image", opts.userId, p.id, true);
  return { source: "openai", model: p.id === "openai" ? p.model : `${p.id}:${p.model}` };
}

/** Teste: valida a chave sem gerar imagem (sem custo) consultando o modelo. */
export async function testImage(userId: string, provider: string) {
  const p = resolve("image", userId, provider);
  if (!p || p.id !== provider) throw notConfigured(`Imagem: ${provider}`, "Testar conexão", ["OPENAI_API_KEY"], "Salve a chave em Configurações → Provedores de IA.");
  if (p.id === "local") { await run("ffmpeg", ["-version"]); return { model: "gradients (local)" }; }
  const url = p.id === "openai" ? apiUrl(p.baseUrl || "https://api.openai.com", `/models/${encodeURIComponent(p.model)}`) : apiUrl(p.baseUrl!, "/models");
  const res = await fetch(url, { headers: { authorization: `Bearer ${p.apiKey}` }, signal: AbortSignal.timeout(30_000) }).catch((e) => { throw new AppError({ what: "Testar imagem", why: String(e), integration: `Imagem: ${p.label}`, fix: "Verifique a rede e a URL base.", retryable: true }); });
  if (!res.ok) { const e = await httpError(res, { what: "Testar provedor de imagem", integration: `Imagem: ${p.label}` }); recordResult("image", userId, p.id, false, e.view.why); throw e; }
  recordResult("image", userId, p.id, true);
  return { model: p.model };
}
