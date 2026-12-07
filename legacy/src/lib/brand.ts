import fs from "node:fs";
import path from "node:path";
import { notConfigured } from "./errors";
import { generateImage } from "./providers/image";
import { ffmpeg } from "./render";
import { registerAsset, workDir } from "./storage";
import type { Identity } from "./ai-tasks";
import type { ChannelRow } from "./auth";

/** Gera logo (800×800) ou banner (2560×1440) com IA de imagem real (nunca com fallback local). */
export async function makeBrandAsset(userId: string, ch: ChannelRow, kind: "logo" | "banner") {
  const idn: Identity | null = ch.identity_json ? JSON.parse(ch.identity_json) : null;
  if (!idn) throw notConfigured("IA", "Gerar logo/banner", ["identidade do canal"], "Gere a identidade do canal primeiro.");
  const dir = workDir(userId, `brand-${ch.id}`);
  const raw = path.join(dir, `${kind}_raw_${Date.now()}.png`);
  const brief = kind === "logo" ? idn.visual.logoBrief : idn.visual.bannerBrief;
  const r = await generateImage({ userId, channelId: ch.id, prompt: `${kind === "logo" ? "Channel logo, centered emblem, simple, high contrast, no text" : "YouTube channel banner artwork, wide, important content in the center safe area, no text"}: ${brief}. Palette: ${idn.visual.palette.join(", ")}. Style: ${idn.visual.style}.`, orientation: kind === "logo" ? "square" : "landscape", out: raw, requireAI: true });
  const out = path.join(dir, `${kind}_${Date.now()}.${kind === "logo" ? "png" : "jpg"}`);
  await ffmpeg(kind === "logo" ? ["-i", raw, "-vf", "scale=800:800:force_original_aspect_ratio=increase,crop=800:800", "-frames:v", "1", out]
    : ["-i", raw, "-vf", "scale=2560:1440:force_original_aspect_ratio=increase,crop=2560:1440", "-q:v", "3", "-frames:v", "1", out]);
  fs.rmSync(raw, { force: true });
  return registerAsset({ userId, channelId: ch.id, kind, file: out, source: `ai:${r.model}`, meta: { brief } });
}
