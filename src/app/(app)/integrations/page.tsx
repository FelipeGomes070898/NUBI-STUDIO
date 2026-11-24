import { llmConfigured } from "@/lib/providers/llm";
import { ytConfigured } from "@/lib/youtube";
import { execFileSync } from "node:child_process";

function ffmpeg() { try { return execFileSync("ffmpeg", ["-version"]).toString().split("\n")[0]; } catch { return null; } }
export default function Integrations() {
  const rows: [string, "ok" | "off" | "todo", string][] = [
    ["Segredo da aplicação (APP_SECRET)", process.env.APP_SECRET && process.env.APP_SECRET.length >= 32 ? "ok" : "off", "Necessário para criptografar tokens OAuth."],
    ["LLM (Anthropic)", llmConfigured() ? "ok" : "off", "ANTHROPIC_API_KEY. Chave só no servidor."],
    ["Google OAuth / YouTube Data + Analytics", ytConfigured() ? "ok" : "off", `GOOGLE_CLIENT_ID/SECRET. Redirect URI: ${process.env.APP_URL ?? "http://localhost:3000"}/api/youtube/callback`],
    ["FFmpeg (render)", ffmpeg() ? "ok" : "off", ffmpeg() ?? "FFmpeg não encontrado no servidor."],
    ["Geração de imagens", "todo", "Estágio 4 — provedor ainda não implementado."],
    ["Geração de vídeo (clipes)", "todo", "Estágio 4 — não implementado."],
    ["Voz / TTS", "todo", "Estágio 4 — não implementado."],
    ["Música/SFX licenciados", "todo", "Estágio 5 — não implementado."],
    ["Upload/agendamento no YouTube", "todo", "Estágio 7 — não implementado (OAuth e leitura de métricas já existem)."],
    ["Pesquisa web (fontes)", "todo", "Estágio 3 — não implementado; fontes do roteiro são sugeridas pela IA e NÃO verificadas."],
  ];
  const C = { ok: "bg-ok/20 text-ok", off: "bg-bad/20 text-bad", todo: "bg-white/10 text-muted" };
  const L = { ok: "Conectado", off: "Não configurado", todo: "Não implementado" };
  return (<div><h1 className="mb-4 text-2xl font-semibold">Integrações</h1><div className="space-y-3">{rows.map(([n, s, d]) => (
    <div key={n} className="card flex items-start justify-between gap-4"><div><b>{n}</b><p className="text-sm text-muted">{d}</p></div><span className={`badge ${C[s]}`}>{L[s]}</span></div>))}</div>
    <p className="mt-4 text-xs text-muted">Copie .env.example para .env.local e preencha. Nunca exponha chaves no frontend.</p></div>);
}
