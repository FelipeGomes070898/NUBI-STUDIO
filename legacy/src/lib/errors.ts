import { logSystem } from "./db";

/** Erro padronizado exibido ao usuário: o que falhou, por quê, qual integração, o que falta, como corrigir, se pode repetir. */
export type ErrView = { what: string; why: string; integration: string; missing?: string[]; fix: string; retryable: boolean };

export class AppError extends Error {
  constructor(public view: ErrView) { super(`${view.what}: ${view.why}`); }
}
export const notConfigured = (integration: string, what: string, missing: string[], fix: string) =>
  new AppError({ what, why: "Integração não configurada.", integration, missing, fix, retryable: false });

export function toView(e: unknown, ctx: { what: string; integration: string; userId?: string | null; channelId?: string | null }): ErrView {
  let v: ErrView;
  if (e instanceof AppError) v = e.view;
  else {
    const msg = e instanceof Error ? e.message : String(e);
    const net = /fetch failed|ECONN|ENOTFOUND|ETIMEDOUT|network|socket|EAI_AGAIN/i.test(msg);
    v = { what: ctx.what, why: net ? `Falha de rede: ${msg}` : msg, integration: ctx.integration,
      fix: net ? "Verifique a conexão/host liberado e tente novamente." : "Veja os detalhes e os logs do sistema.", retryable: net };
  }
  logSystem("error", v.integration, v.what, v.why, { userId: ctx.userId, channelId: ctx.channelId, detail: v });
  return v;
}

/** fetch com erro padronizado por status HTTP. */
export async function httpJson<T = unknown>(url: string, init: RequestInit & { timeoutMs?: number }, ctx: { what: string; integration: string }): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, signal: init.signal ?? AbortSignal.timeout(init.timeoutMs ?? 120_000) });
  } catch (e) {
    throw new AppError({ what: ctx.what, why: `Sem resposta de ${new URL(url).host}: ${e instanceof Error ? e.message : e}`, integration: ctx.integration,
      fix: "Confirme que o host está acessível a partir do servidor e tente novamente.", retryable: true });
  }
  if (res.ok) return (res.status === 204 ? {} : await res.json()) as T;
  throw await httpError(res, ctx);
}
export async function httpError(res: Response, ctx: { what: string; integration: string }) {
  const body = (await res.text()).slice(0, 600);
  let reason = body;
  try { const j = JSON.parse(body); reason = j.error?.message ?? j.error_description ?? j.error ?? body; if (typeof reason !== "string") reason = JSON.stringify(reason); } catch { /* texto */ }
  const s = res.status;
  const fix = s === 401 ? "Credencial inválida ou expirada: reconfigure a chave/reconecte a conta." :
    s === 403 ? "Permissão/cota negada: verifique escopos, APIs habilitadas e limites no provedor." :
    s === 404 ? "Recurso ou modelo não encontrado: confira o nome do modelo/ID." :
    s === 429 ? "Limite de taxa/cota atingido: aguarde e tente novamente." :
    s >= 500 ? "Erro temporário do provedor: tente novamente em instantes." : "Revise os parâmetros enviados.";
  return new AppError({ what: ctx.what, why: `HTTP ${s}: ${reason}`, integration: ctx.integration, fix, retryable: s === 429 || s >= 500 });
}
