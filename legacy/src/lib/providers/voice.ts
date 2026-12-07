import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { AppError, httpError, notConfigured } from "../errors";
import { usage } from "../db";
import { resolve, recordResult } from "./registry";
import { probe } from "../storage";
import { apiUrl } from "./url";

const run = promisify(execFile);
export const OPENAI_VOICES = ["alloy", "ash", "coral", "echo", "fable", "nova", "onyx", "sage", "shimmer"];
export const LOCAL_VOICES = [["m1", "Masculina 1"], ["m3", "Masculina grave"], ["f2", "Feminina 1"], ["f4", "Feminina 2"], ["whisper", "Sussurrada"]] as const;
export const VOICE_STYLES = ["neutra", "documentário", "enérgica", "calma"] as const;
const LANG: Record<string, string> = { "pt-BR": "pt-br", "en-US": "en-us", "es-ES": "es" };

export type VoiceOpts = { userId: string; channelId?: string | null; text: string; language: string; voice: string; speed: number; style: string; out: string; provider?: string | null };

/** Sintetiza fala real. Retorna a duração medida do áudio gerado. */
export async function synthesize(o: VoiceOpts): Promise<{ file: string; duration: number; source: string }> {
  const p = resolve("voice", o.userId, o.provider);
  if (!p) throw notConfigured("Voz", "Gerar narração", ["OPENAI_API_KEY (TTS) ou espeak-ng instalado"], "Configure um provedor de voz em Configurações → Provedores de IA.");
  fs.mkdirSync(path.dirname(o.out), { recursive: true });
  if (p.id === "local") {
    const base = LANG[o.language] ?? "en-us";
    const style = { neutra: [50, 1], "documentário": [38, 0.95], "enérgica": [58, 1.12], calma: [45, 0.88] }[o.style] ?? [50, 1];
    const variant = o.voice === "whisper" ? "+whisper" : /^[mf]\d$/.test(o.voice) ? `+${o.voice}` : "";
    const wpm = Math.round(165 * o.speed * style[1]);
    const child = run("espeak-ng", ["-v", base + variant, "-s", String(wpm), "-p", String(style[0]), "-w", o.out, "--stdin"], { maxBuffer: 1 << 24 });
    child.child.stdin?.end(o.text);
    await child;
  } else {
    const model = p.model;
    const body: Record<string, unknown> = { model, voice: OPENAI_VOICES.includes(o.voice) ? o.voice : "alloy", input: o.text.slice(0, 4000), speed: Math.min(4, Math.max(0.25, o.speed)), response_format: "mp3" };
    if (model.includes("gpt-4o")) { body.instructions = `Narre em ${o.language} com estilo ${o.style}.`; delete body.speed; }
    const ctx = { what: "Gerar narração", integration: `Voz: ${p.label}` };
    let res: Response;
    try { res = await fetch(apiUrl(p.baseUrl || "https://api.openai.com", "/audio/speech"), { method: "POST", headers: { authorization: `Bearer ${p.apiKey}`, "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(180_000) }); }
    catch (e) { throw new AppError({ ...ctx, why: String(e), fix: "Verifique a rede e tente novamente.", retryable: true }); }
    if (!res.ok) { const e = await httpError(res, ctx); recordResult("voice", o.userId, p.id, false, e.view.why); usage(o.userId, o.channelId ?? null, "voice", p.id, model, 0, 0, false); throw e; }
    fs.writeFileSync(o.out, Buffer.from(await res.arrayBuffer()));
    recordResult("voice", o.userId, p.id, true);
  }
  const d = probe(o.out).duration;
  if (!d || d < 0.2) throw new AppError({ what: "Gerar narração", why: "O áudio gerado está vazio.", integration: `Voz: ${p.label}`, fix: "Verifique o texto da cena e o provedor.", retryable: true });
  usage(o.userId, o.channelId ?? null, "voice", p.id, p.model, o.text.length, Math.round(d), true);
  return { file: o.out, duration: d, source: p.id };
}

export async function testVoice(userId: string, provider: string, language = "pt-BR") {
  const p = resolve("voice", userId, provider);
  if (!p || p.id !== provider) throw notConfigured(`Voz: ${provider}`, "Testar conexão", [provider === "openai" ? "OPENAI_API_KEY" : "espeak-ng"], "Salve a chave ou instale o espeak-ng no servidor.");
  const tmp = path.join(process.env.MEDIA_DIR ?? path.join(process.env.VERCEL ? "/tmp/social-manager" : path.join(process.cwd(), "data"), "media"), "_tests", `voice-${Date.now()}.${p.id === "local" ? "wav" : "mp3"}`);
  const r = await synthesize({ userId, text: "Teste de voz.", language, voice: p.id === "local" ? "m1" : "alloy", speed: 1, style: "neutra", out: tmp, provider });
  fs.rmSync(tmp, { force: true });
  return { model: p.model, seconds: Math.round(r.duration * 10) / 10 };
}
