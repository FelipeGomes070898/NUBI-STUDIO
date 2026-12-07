import { AppError, httpJson, notConfigured } from "../errors";
import { usage } from "../db";
import { resolve, recordResult, type Resolved } from "./registry";
import { apiUrl } from "./url";

export const llmConfigured = (userId: string) => !!resolve("ai", userId);
export const NO_LLM_FIX = "Configure um provedor em Configurações → Provedores de IA (ou defina ANTHROPIC_API_KEY / OPENAI_API_KEY no servidor).";

async function callProvider(p: Resolved, system: string, prompt: string, maxTokens: number): Promise<{ text: string; tin: number; tout: number }> {
  const ctx = { what: "Chamada ao modelo de linguagem", integration: `IA: ${p.label}` };
  if (p.id === "anthropic") {
    const base = p.baseUrl || "https://api.anthropic.com";
    const j = await httpJson<{ content: { text?: string }[]; usage?: { input_tokens: number; output_tokens: number } }>(apiUrl(base, "/messages"), {
      method: "POST", headers: { "x-api-key": p.apiKey!, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({ model: p.model, max_tokens: maxTokens, system, messages: [{ role: "user", content: prompt }] }), timeoutMs: 300_000,
    }, ctx);
    return { text: j.content.map((b) => b.text ?? "").join(""), tin: j.usage?.input_tokens ?? 0, tout: j.usage?.output_tokens ?? 0 };
  }
  const url = apiUrl(p.baseUrl || "https://api.openai.com", "/chat/completions");
  type Resp = { choices: { message: { content: string } }[]; usage?: { prompt_tokens: number; completion_tokens: number } };
  const call = (jsonMode: boolean) => httpJson<Resp>(url, {
    method: "POST", headers: { authorization: `Bearer ${p.apiKey}`, "content-type": "application/json" },
    body: JSON.stringify({ model: p.model, [p.id === "openai" ? "max_completion_tokens" : "max_tokens"]: maxTokens, ...(jsonMode ? { response_format: { type: "json_object" } } : {}),
      messages: [{ role: "system", content: system }, { role: "user", content: prompt }] }), timeoutMs: 300_000,
  }, ctx);
  let j: Resp;
  try { j = await call(true); }
  catch (e) { // alguns gateways/modelos (ex.: Gemini via gateway) não aceitam response_format: repete sem ele
    if (e instanceof AppError && /HTTP 400/.test(e.view.why) && /response_format|json_object|json mode|unsupported/i.test(e.view.why)) j = await call(false); else throw e;
  }
  return { text: j.choices[0]?.message?.content ?? "", tin: j.usage?.prompt_tokens ?? 0, tout: j.usage?.completion_tokens ?? 0 };
}

export function extractJSON<T>(text: string): T {
  const t = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  try { return JSON.parse(t) as T; } catch { /* tenta recortar */ }
  const m = t.match(/[\[{][\s\S]*[\]}]/);
  if (!m) throw new AppError({ what: "Ler resposta da IA", why: "A resposta não contém JSON.", integration: "IA", fix: "Tente novamente; se persistir, troque de modelo.", retryable: true });
  return JSON.parse(m[0]) as T;
}

/** Gera JSON com o provedor de IA configurado (Anthropic ou OpenAI). Nunca simula: sem provedor, lança erro de configuração. */
export async function generateJSON<T>(opts: { system: string; prompt: string; userId: string; channelId?: string; maxTokens?: number; provider?: string | null }): Promise<T> {
  const p = resolve("ai", opts.userId, opts.provider);
  if (!p) throw notConfigured("IA", "Gerar conteúdo com IA", ["ANTHROPIC_API_KEY ou OPENAI_API_KEY"], NO_LLM_FIX);
  const system = opts.system + "\nResponda SOMENTE com um objeto JSON válido, sem markdown nem comentários.";
  let last: unknown;
  for (let i = 0; i < 3; i++) {
    try {
      const r = await callProvider(p, system, opts.prompt, opts.maxTokens ?? 4096);
      usage(opts.userId, opts.channelId ?? null, "llm", p.id, p.model, r.tin, r.tout, true);
      const out = extractJSON<T>(r.text);
      recordResult("ai", opts.userId, p.id, true);
      return out;
    } catch (e) {
      last = e;
      usage(opts.userId, opts.channelId ?? null, "llm", p.id, p.model, 0, 0, false);
      if (e instanceof AppError && !e.view.retryable) { recordResult("ai", opts.userId, p.id, false, e.view.why); throw e; }
      await new Promise((r) => setTimeout(r, 1000 * 2 ** i));
    }
  }
  recordResult("ai", opts.userId, p.id, false, last instanceof Error ? last.message : String(last));
  throw last;
}

/** Teste real: uma chamada mínima ao provedor. */
export async function testLLM(userId: string, provider: string) {
  const p = resolve("ai", userId, provider);
  if (!p || p.id !== provider) throw notConfigured(`IA: ${provider}`, "Testar conexão", [provider === "openai" ? "OPENAI_API_KEY" : "ANTHROPIC_API_KEY"], NO_LLM_FIX);
  try {
    const r = await callProvider(p, 'Responda apenas com o JSON {"ok":true}.', "ping", 50);
    usage(userId, null, "llm", p.id, p.model, r.tin, r.tout, true);
    recordResult("ai", userId, p.id, true);
    return { model: p.model, sample: r.text.slice(0, 80) };
  } catch (e) { recordResult("ai", userId, p.id, false, e instanceof AppError ? e.view.why : String(e)); throw e; }
}
