/** Monta a URL de um endpoint compatível com OpenAI. Bases que já terminam em /v1, /v1beta/openai etc. não recebem /v1 de novo. */
export function apiUrl(base: string, p: string) {
  const b = base.trim().replace(/\/+$/, "");
  return /\/v\d+[a-z]*(\/.*)?$/i.test(b) ? b + p : `${b}/v1${p}`;
}
