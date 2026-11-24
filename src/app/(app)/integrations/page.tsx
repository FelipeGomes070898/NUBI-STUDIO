import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { listUsable } from "@/lib/providers/registry";
import { getCreds } from "@/lib/youtube";
import { mediaRoot } from "@/lib/storage";
import { execFileSync } from "node:child_process";

function ffv() { try { return execFileSync("ffmpeg", ["-version"]).toString().split("\n")[0]; } catch { return null; } }
export default async function Integrations() {
  const u = await requireUser();
  const real = (k: "ai" | "image" | "voice") => listUsable(k, u.id).filter((p) => p.source !== "local");
  const local = (k: "image" | "voice") => listUsable(k, u.id).some((p) => p.source === "local");
  const accs = db().prepare("SELECT channel_title,status,public_publish FROM youtube_accounts WHERE user_id=?").all(u.id) as { channel_title: string; status: string; public_publish: string }[];
  const pp = accs.some((a) => a.public_publish === "allowed") ? ["ok", "Publicação pública confirmada (um upload público foi aceito)."] : accs.some((a) => a.public_publish === "restricted") ? ["warn", "RESTRITA: o YouTube forçou vídeos a privado. Projetos de API não verificados só enviam privado até passarem pela auditoria. Não há como contornar."] : ["off", "Ainda não testada. Será detectada no primeiro upload público (o YouTube informa o estado real)."];
  const rows: [string, string, string][] = [
    ["Segredo da aplicação (APP_SECRET)", process.env.APP_SECRET && process.env.APP_SECRET.length >= 32 ? "ok" : "off", "Criptografa chaves e tokens."],
    ["IA de texto", real("ai").length ? "ok" : "off", real("ai").length ? real("ai").map((p) => `${p.label} (${p.model})`).join(", ") : "Configure Anthropic ou OpenAI em Provedores de IA."],
    ["Imagens de IA", real("image").length ? "ok" : "off", real("image").length ? "OpenAI Images" : `Sem provedor real. ${local("image") ? "Fallback: fundos procedurais FFmpeg (não-IA)." : ""}`],
    ["Voz", real("voice").length ? "ok" : local("voice") ? "warn" : "off", real("voice").length ? "OpenAI TTS" : local("voice") ? "Somente espeak-ng local (robótica)." : "Indisponível."],
    ["Vídeo generativo", "todo", "Sem provedor implementado; render FFmpeg com imagens animadas é usado."],
    ["FFmpeg", ffv() ? "ok" : "off", ffv() ?? "Instale o FFmpeg."],
    ["Armazenamento de mídia", "ok", `Diretório: ${mediaRoot()} — aponte MEDIA_DIR para volume persistente. (Driver S3/GCS ainda não implementado.)`],
    ["Google OAuth", getCreds(u.id) ? "ok" : "off", getCreds(u.id) ? "Credenciais configuradas." : "Configure em Google / YouTube."],
    ["Contas YouTube", accs.length ? (accs.every((a) => a.status === "connected") ? "ok" : "warn") : "off", accs.length ? accs.map((a) => `${a.channel_title}: ${a.status}`).join("; ") : "Nenhum canal conectado."],
    ["Publicação pública no YouTube", pp[0], pp[1]],
  ];
  const C: Record<string, string> = { ok: "bg-ok/20 text-ok", off: "bg-bad/20 text-bad", warn: "bg-warn/20 text-warn", todo: "bg-white/10 text-muted" };
  const L: Record<string, string> = { ok: "OK", off: "Não configurado", warn: "Atenção", todo: "Não implementado" };
  return (<div><h1 className="mb-4 text-2xl font-semibold">Integrações</h1><div className="space-y-3">{rows.map(([n, s, d]) => (
    <div key={n} className="card flex items-start justify-between gap-4"><div><b>{n}</b><p className="text-sm text-muted">{d}</p></div><span className={`badge ${C[s]}`}>{L[s]}</span></div>))}</div></div>);
}
