import fs from "node:fs";
import path from "node:path";
import { AppError, httpError, httpJson, notConfigured } from "../errors";
import { db, usage } from "../db";
import { resolve, recordResult, type Resolved } from "./registry";

/**
 * Vídeo generativo por API assíncrona no padrão DashScope (Wan): POST cria a tarefa (X-DashScope-Async: enable),
 * GET /tasks/{id} consulta até SUCCEEDED e entrega output.video_url. Funciona com o endpoint direto ou com um gateway que repasse esse protocolo.
 * Os caminhos seguem a documentação pública do DashScope; confirme com a documentação do seu gateway.
 */
export const VIDEO_PATH = "/api/v1/services/aigc/video-generation/video-synthesis";
export const TASK_PATH = "/api/v1/tasks/";
/** Preço de referência por segundo (tela do modelo wan3.0-video-prime). Estimativa, não garantia de cobrança. */
export const WAN_PRICE: Record<string, number> = { "480P": 0.068, "720P": 0.14, "1080P": 0.28 };
export const CLIP_MIN = 2, CLIP_MAX = 15;

/** Remove sufixos de caminho que o usuário possa ter colado junto com a URL base. */
export function videoBase(base: string) {
  return base.trim().replace(/\/+$/, "").replace(/\/api\/v1(\/.*)?$/i, "");
}
const ctxOf = (p: Resolved, what: string) => ({ what, integration: `Vídeo: ${p.label}` });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export type ClipOpts = {
  userId: string; channelId?: string | null; prompt: string; durationSec: number; resolution: "480P" | "720P" | "1080P"; aspect: "16:9" | "9:16" | "1:1";
  out: string; provider?: string | null; imageFile?: string | null; taskId?: string | null; onTask?: (id: string) => void;
};
type Task = { output?: { task_id?: string; task_status?: string; video_url?: string; message?: string; code?: string }; code?: string; message?: string; usage?: { duration?: number; video_duration?: number } };

function need(p: Resolved | null): Resolved {
  if (!p || p.id !== "dashscope" || !p.baseUrl) throw notConfigured("Vídeo por IA", "Gerar clipe", ["provedor de vídeo (URL base, chave, modelo)"], "Configure em Configurações → Provedores de IA → Vídeo generativo.");
  return p;
}

/** Gera um clipe real por IA. Se `taskId` já existir (retomada), continua consultando a tarefa sem criar nem cobrar outra. */
export async function generateClip(o: ClipOpts): Promise<{ file: string; model: string; seconds: number; taskId: string }> {
  const p = need(resolve("video", o.userId, o.provider ?? undefined, true));
  const base = videoBase(p.baseUrl!); const c = ctxOf(p, "Gerar clipe de vídeo por IA");
  const headers = { authorization: `Bearer ${p.apiKey}`, "content-type": "application/json" };
  // Personagem de referência: imagem→vídeo (img_url como data URI base64). O modelo i2v pode ser outro, configurado no provedor.
  const img = o.imageFile ? `data:image/${/\.jpe?g$/i.test(o.imageFile) ? "jpeg" : "png"};base64,${fs.readFileSync(o.imageFile).toString("base64")}` : null;
  const model = img && typeof p.options.i2vModel === "string" && p.options.i2vModel ? p.options.i2vModel : p.model;
  const dur = Math.max(CLIP_MIN, Math.min(CLIP_MAX, Math.round(o.durationSec)));
  let taskId = o.taskId ?? "";
  if (!taskId) {
    const create = (ratio: string) => fetch(base + VIDEO_PATH, { method: "POST", headers: { ...headers, "X-DashScope-Async": "enable" },
      body: JSON.stringify({ model, input: { prompt: o.prompt.slice(0, 1500), ...(img ? { img_url: img } : {}) }, parameters: { resolution: o.resolution, ratio, duration: dur } }), signal: AbortSignal.timeout(60_000) })
      .catch((e) => { throw new AppError({ ...c, why: `Sem resposta: ${e instanceof Error ? e.message : e}`, fix: "Verifique a rede e a URL base.", retryable: true }); });
    let res = await create(o.aspect);
    if (res.status === 400 && o.aspect !== "16:9") res = await create("adaptive"); // o gateway pode não aceitar a proporção pedida; o render recorta para o formato final
    if (!res.ok) { const e = await httpError(res, c); recordResult("video", o.userId, p.id, false, e.view.why); usage(o.userId, o.channelId ?? null, "video", p.id, p.model, 0, 0, false); throw e; }
    const j = (await res.json().catch(() => ({}))) as Task;
    taskId = j.output?.task_id ?? "";
    if (!taskId) throw new AppError({ ...c, why: `A API aceitou o pedido mas não devolveu task_id (${JSON.stringify(j).slice(0, 200)}).`, fix: "Confirme com a documentação do gateway se ele usa o protocolo DashScope assíncrono.", retryable: false });
    o.onTask?.(taskId);
  }
  const every = Number(process.env.VIDEO_POLL_MS) || 10_000, deadline = Date.now() + (Number(process.env.VIDEO_TIMEOUT_MS) || 15 * 60_000);
  for (;;) {
    const t = await httpJson<Task>(base + TASK_PATH + encodeURIComponent(taskId), { headers: { authorization: `Bearer ${p.apiKey}` }, timeoutMs: 30_000 }, { what: "Consultar tarefa de vídeo", integration: c.integration });
    const st = t.output?.task_status;
    if (st === "SUCCEEDED") {
      const url = t.output?.video_url;
      if (!url || !/^https?:\/\//i.test(url)) throw new AppError({ ...c, why: "Tarefa concluída sem video_url válido.", fix: "Tente novamente; se persistir, confira o modelo no gateway.", retryable: true });
      const dl = await fetch(url, { signal: AbortSignal.timeout(300_000) }).catch((e) => { throw new AppError({ ...c, why: `Falha ao baixar o clipe: ${e instanceof Error ? e.message : e}`, fix: "A URL do clipe expira; gere novamente.", retryable: true }); });
      if (!dl.ok) throw await httpError(dl, { ...c, what: "Baixar clipe gerado" }); // a chave NÃO é enviada ao host do arquivo
      fs.mkdirSync(path.dirname(o.out), { recursive: true });
      fs.writeFileSync(o.out, Buffer.from(await dl.arrayBuffer()));
      const secs = t.usage?.video_duration ?? t.usage?.duration ?? dur;
      usage(o.userId, o.channelId ?? null, "video", p.id, p.model, 0, Math.round(secs), true); recordResult("video", o.userId, p.id, true);
      return { file: o.out, model, seconds: secs, taskId };
    }
    if (st === "FAILED" || st === "CANCELED" || st === "UNKNOWN") {
      const why = `${t.output?.code ?? t.code ?? st}: ${t.output?.message ?? t.message ?? "tarefa falhou no provedor"}`;
      recordResult("video", o.userId, p.id, false, why); usage(o.userId, o.channelId ?? null, "video", p.id, p.model, 0, 0, false);
      throw new AppError({ ...c, why, fix: "Ajuste o prompt (conteúdo bloqueado por moderação é comum) e tente novamente.", retryable: st !== "UNKNOWN" });
    }
    if (Date.now() > deadline) throw new AppError({ ...c, why: `A tarefa ${taskId} não terminou no prazo (${Math.round((Number(process.env.VIDEO_TIMEOUT_MS) || 900_000) / 60000)} min).`, fix: "Tente novamente; a tarefa continua no provedor e será retomada sem nova cobrança.", retryable: true });
    await sleep(every);
  }
}

/** Teste barato: confere URL base e autenticação consultando uma tarefa inexistente. NÃO gera vídeo (não consome créditos). */
export async function testVideo(userId: string, provider: string) {
  const p = need(resolve("video", userId, provider, true));
  const res = await fetch(videoBase(p.baseUrl!) + TASK_PATH + "connection-test", { headers: { authorization: `Bearer ${p.apiKey}` }, signal: AbortSignal.timeout(30_000) })
    .catch((e) => { throw new AppError({ ...ctxOf(p, "Testar provedor de vídeo"), why: String(e), fix: "Verifique a rede e a URL base.", retryable: true }); });
  if (res.status === 401 || res.status === 403 || res.status >= 500) { const e = await httpError(res, ctxOf(p, "Testar provedor de vídeo")); recordResult("video", userId, p.id, false, e.view.why); throw e; }
  recordResult("video", userId, p.id, true);
  return { model: p.model, note: "Autenticação aceita. O teste não gera vídeo (evita custo); o modelo só é validado na primeira geração." };
}

export function estimateClipCost(clips: number, secondsEach: number, resolution: keyof typeof WAN_PRICE) { return clips * secondsEach * (WAN_PRICE[resolution] ?? 0); }
void db;
