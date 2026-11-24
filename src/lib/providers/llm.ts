import { db, now } from "../db";

export class NotConfigured extends Error {}
export const llmConfigured = () => !!process.env.ANTHROPIC_API_KEY;

/** Provedor de LLM substituível: troque esta função para usar outro fornecedor. */
export async function generateJSON<T>(opts: {
  system: string; prompt: string; userId: string; channelId?: string; maxTokens?: number;
}): Promise<T> {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new NotConfigured("ANTHROPIC_API_KEY não configurada. Nenhum conteúdo foi gerado.");
  const model = process.env.ANTHROPIC_MODEL ?? "claude-sonnet-5-5";
  let lastErr: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
        body: JSON.stringify({
          model, max_tokens: opts.maxTokens ?? 4096,
          system: opts.system + "\nResponda SOMENTE com JSON válido, sem markdown.",
          messages: [{ role: "user", content: opts.prompt }],
        }),
      });
      if (res.status === 429 || res.status >= 500) throw new Error(`LLM HTTP ${res.status}`);
      if (!res.ok) throw new NotConfigured(`LLM HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
      const j = await res.json();
      db().prepare("INSERT INTO ai_costs(user_id,channel_id,provider,model,input_tokens,output_tokens,at) VALUES(?,?,?,?,?,?,?)")
        .run(opts.userId, opts.channelId ?? null, "anthropic", model, j.usage?.input_tokens ?? 0, j.usage?.output_tokens ?? 0, now());
      const text: string = j.content.map((b: { text?: string }) => b.text ?? "").join("");
      const m = text.match(/[\[{][\s\S]*[\]}]/);
      return JSON.parse(m ? m[0] : text) as T;
    } catch (e) {
      if (e instanceof NotConfigured) throw e;
      lastErr = e;
      await new Promise((r) => setTimeout(r, 800 * 2 ** attempt)); // retry com backoff
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error("Falha no LLM");
}
