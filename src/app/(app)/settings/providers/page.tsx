import { requireUser } from "@/lib/auth";
import { CATALOG, listUsable, providerRows, type Kind } from "@/lib/providers/registry";
import { saveProviderForm, removeProviderForm, testProviderForm, syncModelsForm } from "@/app/actions";
import { Flash } from "@/components/ErrorBox";
import { parseErr } from "@/lib/flash";

const KINDS: [Kind, string, string][] = [
  ["ai", "Provedores de IA (texto)", "Pesquisa, roteiro, cenas, SEO e análise de políticas."],
  ["image", "Imagens", "Cenas, logo, banner e miniaturas."],
  ["voice", "Voz (TTS)", "Narração com áudio real."],
  ["video", "Vídeo generativo", "Clipes gerados por IA."],
];
export default async function Providers({ searchParams }: { searchParams: Promise<{ e?: string; ok?: string }> }) {
  const sp = await searchParams; const u = await requireUser();
  return (<div className="max-w-4xl space-y-8">
    <h1 className="text-2xl font-semibold">Provedores de IA</h1>
    <Flash e={parseErr(sp.e)} ok={sp.ok} />
    <p className="text-sm text-muted">As chaves são salvas criptografadas (AES-256-GCM) no servidor e nunca voltam ao navegador. Também funcionam via variáveis de ambiente (ANTHROPIC_API_KEY, OPENAI_API_KEY). Nada é simulado: sem provedor, a função fica indisponível com instruções.</p>
    {KINDS.map(([kind, title, desc]) => { const rows = providerRows(kind, u.id); const usable = listUsable(kind, u.id);
      return (<section key={kind} className="space-y-3"><div><h2 className="text-lg font-medium">{title}</h2><p className="text-sm text-muted">{desc}</p></div>
        {kind === "video" && <div className="card text-sm text-muted">Vídeo generativo é opcional e cobrado por segundo de clipe. Sem provedor (ou com "Clipes de vídeo por IA = 0"), o render usa FFmpeg com imagens animadas e não apresenta isso como vídeo de IA. O teste de conexão só confere URL e autenticação — não gera vídeo, para não gastar créditos.</div>}
        {!usable.some((x) => x.source !== "local") && kind !== "video" && <p className="rounded-lg bg-warn/10 p-3 text-sm text-warn">Nenhum provedor real configurado para {title.toLowerCase()}. Cole uma chave abaixo.</p>}
        {CATALOG[kind].map((c) => { const r = rows.find((x) => x.provider === c.id); const env = c.envKey && process.env[c.envKey]; const active = usable.find((x) => x.id === c.id); const opts = r?.options_json ? JSON.parse(r.options_json) as { name?: string; models?: string[]; i2vModel?: string } : {}; const incomplete = !!c.custom && !!r?.has_key && (!r.base_url || !r.model);
          const status = c.local ? (active ? "ok" : "off") : r?.status === "ok" ? "ok" : r?.status === "error" ? "error" : incomplete ? "off" : r?.has_key || env ? "untested" : "off";
          const col = { ok: "bg-ok/20 text-ok", error: "bg-bad/20 text-bad", untested: "bg-warn/20 text-warn", off: "bg-white/10 text-muted" }[status];
          const lbl = { ok: c.local ? "Disponível" : "Conectado", error: "Erro", untested: "Salvo, não testado", off: c.local ? "Indisponível no servidor" : incomplete ? "Incompleto" : "Não configurado" }[status];
          return (<div key={c.id} className="card space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2"><b>{c.custom && opts.name ? `${opts.name} (gateway)` : c.label}</b><span className={`badge ${col}`}>{lbl}</span></div>
            {c.note && <p className="text-xs text-muted">{c.note}</p>}
            <p className="text-xs text-muted">Último sucesso: {r?.last_ok_at ? new Date(r.last_ok_at).toLocaleString("pt-BR") : "nunca"}{env ? " · chave detectada em variável de ambiente" : ""}{r?.is_default ? " · padrão" : ""}</p>
            {r?.last_error && <p className="rounded bg-bad/10 p-2 text-xs text-bad">Último erro: {r.last_error}</p>}
            <form action={saveProviderForm} className="grid gap-2 md:grid-cols-4"><input type="hidden" name="kind" value={kind} /><input type="hidden" name="provider" value={c.id} />
              {c.custom && <input className="input" name="name" defaultValue={opts.name ?? ""} placeholder="Nome (ex.: APIPROMAX)" />}
              {c.custom && <input className="input md:col-span-3" name="baseUrl" required defaultValue={r?.base_url ?? ""} placeholder={kind === "video" ? "URL base — https://SEU-ENDPOINT (sem /api/v1/…; confirme na documentação)" : "URL base — https://SEU-GATEWAY/v1 (confirme na documentação do gateway)"} />}
              {kind === "video" && <input className="input md:col-span-4" name="i2vModel" defaultValue={(opts as { i2vModel?: string }).i2vModel ?? ""} placeholder="Modelo imagem→vídeo (opcional; usado quando a cena tem personagem de referência — confira o ID na documentação)" />}
              {!c.local && <input className="input md:col-span-2" name="apiKey" type="password" autoComplete="off" placeholder={r?.has_key ? "•••••• (deixe vazio para manter)" : "Cole a API key"} />}
              <div><input className="input" name="model" list={`m-${kind}-${c.id}`} defaultValue={r?.model ?? c.defaultModel} /><datalist id={`m-${kind}-${c.id}`}>{[...c.models, ...(opts.models ?? [])].map((m) => <option key={m} value={m} />)}</datalist></div>
              {!c.local && !c.custom && <input className="input" name="baseUrl" defaultValue={r?.base_url ?? ""} placeholder="Base URL (opcional)" />}
              <label className="flex items-center gap-2 text-xs"><input type="checkbox" name="makeDefault" defaultChecked={!!r?.is_default} />Padrão</label>
              <div className="flex gap-2 md:col-span-4"><button className="btn">Salvar</button></div></form>
            <div className="flex gap-2">
              <form action={testProviderForm}><input type="hidden" name="kind" value={kind} /><input type="hidden" name="provider" value={c.id} /><button className="btn-ghost">Testar conexão</button></form>
              {c.custom && kind !== "video" && r?.has_key && <form action={syncModelsForm}><input type="hidden" name="kind" value={kind} /><input type="hidden" name="provider" value={c.id} /><button className="btn-ghost">Listar modelos</button></form>}
              {r && <form action={removeProviderForm}><input type="hidden" name="kind" value={kind} /><input type="hidden" name="provider" value={c.id} /><button className="btn-ghost text-bad">Remover</button></form>}</div></div>); })}</section>); })}
  </div>);
}
