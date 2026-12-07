import { requireUser } from "@/lib/auth";
import { listCharacters } from "@/lib/characters";
import ActionForm from "@/components/AuthForm";
import { createCharacterAction, deleteCharacterAction } from "@/app/actions";
import { Flash } from "@/components/ErrorBox";
import { parseErr } from "@/lib/flash";
import { OPENAI_VOICES, LOCAL_VOICES, VOICE_STYLES } from "@/lib/providers/voice";

export default async function Characters({ searchParams }: { searchParams: Promise<{ e?: string; ok?: string }> }) {
  const sp = await searchParams; const u = await requireUser(); const list = listCharacters(u.id);
  return (<div className="max-w-4xl space-y-6"><h1 className="text-2xl font-semibold">Personagens</h1><Flash e={parseErr(sp.e)} ok={sp.ok} />
    <p className="text-sm text-muted">Cadastre um personagem com imagem de referência para reutilizá-lo em cenas e vídeos (ex.: apresentador de um canal). A imagem é enviada ao provedor de vídeo como referência de identidade; <b>o parecido não é garantido idêntico</b> — depende do modelo.</p>
    <div className="grid gap-3 md:grid-cols-2">{list.map((c) => (<div key={c.id} className="card flex gap-3">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {c.ref_asset_id && <img alt={c.name} src={`/api/media/${c.ref_asset_id}`} className="h-28 w-24 rounded-lg object-cover" />}
      <div className="min-w-0 flex-1 text-sm"><b>{c.name}</b><p className="text-xs text-muted">{c.description || "sem descrição"}</p><p className="text-xs text-muted">Roupa: {c.wardrobe || "—"}</p><p className="text-xs text-muted">Voz: {c.voice ? `${c.voice_provider ?? "auto"} · ${c.voice}` : "padrão do vídeo"}</p>
        <form action={deleteCharacterAction} className="mt-2"><input type="hidden" name="id" value={c.id} /><button className="btn-ghost text-bad">Remover</button></form></div></div>))}
      {!list.length && <div className="card text-sm text-muted">Nenhum personagem ainda.</div>}</div>
    <div className="card"><h2 className="mb-3 font-medium">Novo personagem</h2>
      <ActionForm action={createCharacterAction} submit="Salvar personagem">
        <div className="grid gap-3 md:grid-cols-2"><div><label className="label">Nome</label><input name="name" required className="input" placeholder="Ex.: Luciano ZEEN" /></div>
          <div><label className="label">Imagem de referência (PNG, JPG ou WEBP, até 8 MB)</label><input name="image" type="file" accept="image/png,image/jpeg,image/webp" required className="input" /></div></div>
        <div><label className="label">Descrição fixa da identidade</label><textarea name="description" rows={2} className="input" placeholder="Ex.: senhor idoso, barba e bigode brancos, cabelo grisalho penteado para trás" /></div>
        <div><label className="label">Roupa padrão</label><input name="wardrobe" className="input" placeholder="Ex.: terno elegante cinza-chumbo" /></div>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4"><div><label className="label">Voz (narração do vídeo)</label><select name="voice" className="input"><option value="">Padrão do vídeo</option><optgroup label="espeak-ng (local)">{LOCAL_VOICES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</optgroup><optgroup label="OpenAI">{OPENAI_VOICES.map((v) => <option key={v}>{v}</option>)}</optgroup></select></div>
          <div><label className="label">Estilo</label><select name="voiceStyle" className="input"><option value="">Padrão</option>{VOICE_STYLES.map((s) => <option key={s}>{s}</option>)}</select></div>
          <div><label className="label">Velocidade</label><input name="speed" type="number" step="0.05" min="0.7" max="1.5" className="input" placeholder="1" /></div></div>
        <label className="flex items-start gap-2 rounded-lg border border-warn/40 bg-warn/10 p-3 text-sm"><input type="checkbox" name="consent" required className="mt-1" /><span>Confirmo que este personagem é <b>fictício/gerado por IA</b> ou que tenho <b>autorização</b> da pessoa retratada para usar a imagem e a semelhança. Entendo que vídeos com pessoas realistas geradas por IA devem ser <b>rotulados como conteúdo sintético</b> nas plataformas.</span></label>
      </ActionForm></div></div>);
}
