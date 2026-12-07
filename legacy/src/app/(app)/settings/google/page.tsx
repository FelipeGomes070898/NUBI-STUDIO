import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { getCreds, defaultRedirect, SCOPES } from "@/lib/youtube";
import { saveGoogleCreds } from "@/app/actions";
import { Flash } from "@/components/ErrorBox";
import { parseErr } from "@/lib/flash";

export default async function GoogleSettings({ searchParams }: { searchParams: Promise<{ e?: string; ok?: string }> }) {
  const sp = await searchParams; const u = await requireUser(); const c = getCreds(u.id);
  const accs = db().prepare("SELECT channel_title,channel_id,status,last_error,public_publish,last_verified_at FROM youtube_accounts WHERE user_id=?").all(u.id) as Record<string, string | null>[];
  return (<div className="max-w-3xl space-y-6">
    <h1 className="text-2xl font-semibold">Google / YouTube</h1><Flash e={parseErr(sp.e)} ok={sp.ok} />
    <section className="card space-y-3"><h2 className="font-medium">Credenciais OAuth (Web application)</h2>
      <p className="text-sm text-muted">Status: {c ? <span className="text-ok">configuradas ({c.source === "env" ? "variáveis de ambiente" : "salvas aqui"})</span> : <span className="text-bad">não configuradas</span>}. O Client Secret é criptografado no servidor e nunca volta ao navegador.</p>
      <form action={saveGoogleCreds} className="space-y-3">
        <div><label className="label">GOOGLE_CLIENT_ID</label><input className="input" name="clientId" defaultValue={c?.clientId ?? ""} required autoComplete="off" /></div>
        <div><label className="label">GOOGLE_CLIENT_SECRET</label><input className="input" name="clientSecret" type="password" autoComplete="off" placeholder={c ? "•••••• (vazio mantém o atual)" : ""} /></div>
        <div><label className="label">GOOGLE_REDIRECT_URI (exatamente como cadastrado no Google Cloud)</label><input className="input" name="redirectUri" defaultValue={c?.redirectUri ?? defaultRedirect()} /></div>
        <button className="btn">Salvar credenciais</button></form>
      <p className="text-xs text-muted">Escopos solicitados: {SCOPES.map((s) => s.replace("https://www.googleapis.com/auth/", "")).join(", ")}. Guia completo: docs/GOOGLE_SETUP.md.</p></section>
    <section className="card"><h2 className="mb-2 font-medium">Contas conectadas</h2>
      {accs.length ? <ul className="space-y-2 text-sm">{accs.map((a) => <li key={a.channel_id}><b>{a.channel_title}</b> ({a.channel_id}) · {a.status}{a.last_error ? ` · ${a.last_error}` : ""} · publicação pública: {a.public_publish === "allowed" ? "permitida" : a.public_publish === "restricted" ? "RESTRITA a privado (API não verificada)" : "ainda não testada"}</li>)}</ul> : <p className="text-sm text-muted">Nenhuma. Conecte pela página de um projeto de canal.</p>}</section>
  </div>);
}
