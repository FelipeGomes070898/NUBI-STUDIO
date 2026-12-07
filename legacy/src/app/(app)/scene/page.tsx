import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { listCharacters } from "@/lib/characters";
import { listUsable } from "@/lib/providers/registry";
import { listSceneClips } from "@/lib/scene";
import ActionForm from "@/components/AuthForm";
import { createSceneAction } from "@/app/actions";

const EXAMPLE = `Create a 10-second ultra-realistic cinematic vertical video, 9:16.

SCENE: A cozy, sophisticated home library. The gentleman walks in, stops as if trying to remember something, looks around slightly confused, then smiles and laughs naturally at the camera.

CAMERA: Medium shot transitioning subtly into a close-up. Warm cinematic lighting.

SPOKEN DIALOGUE IN BRAZILIAN PORTUGUESE:
"Você entra num cômodo decidido a pegar alguma coisa... chega lá e esquece o que foi buscar! Acontece com você também?"

No text on screen, no subtitles, no logos.`;
export default async function Scene() {
  const u = await requireUser(); const chars = listCharacters(u.id), vid = listUsable("video", u.id), past = listSceneClips(u.id);
  return (<div className="max-w-3xl space-y-6"><h1 className="text-2xl font-semibold">Cena com personagem</h1>
    <p className="text-sm text-muted">Gera <b>um clipe</b> por IA a partir do seu prompt, usando a imagem do personagem como referência. Cobrado por segundo pelo provedor; nada é gerado sem você clicar. A <b>voz e a sincronia labial</b> dependem de o modelo gerar áudio — este sistema <b>não clona voz</b>: para manter a mesma voz em todos os vídeos, use um modelo/serviço que ofereça isso.</p>
    {!vid.length && <p className="rounded-lg bg-warn/10 p-3 text-sm text-warn">Nenhum provedor de vídeo configurado. <Link className="underline" href="/settings/providers">Configure o Wan/DashScope</Link>.</p>}
    <div className="card"><ActionForm action={createSceneAction} submit="Gerar cena">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <div className="col-span-2"><label className="label">Personagem</label><select name="characterId" className="input"><option value="">Sem personagem</option>{chars.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
        <div><label className="label">Formato</label><select name="aspect" defaultValue="9:16" className="input"><option value="9:16">9:16 vertical</option><option value="16:9">16:9</option><option value="1:1">1:1</option></select></div>
        <div><label className="label">Duração (2–15 s)</label><input name="duration" type="number" min="2" max="15" defaultValue="10" className="input" /></div>
        <div><label className="label">Resolução</label><select name="resolution" className="input"><option value="480P">480p · ~US$ 0,068/s</option><option value="720P">720p · ~US$ 0,14/s</option><option value="1080P">1080p · ~US$ 0,28/s</option></select></div>
        <div><label className="label">Provedor</label><select name="videoProvider" className="input">{vid.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</select></div></div>
      <div><label className="label">Prompt da cena (o texto de identidade do personagem é adicionado automaticamente)</label><textarea name="prompt" rows={12} required defaultValue={EXAMPLE} className="input font-mono text-xs" /></div>
      <p className="text-xs text-muted">Estimativa de referência: 10 s em 480p ≈ US$ 0,68; em 1080p ≈ US$ 2,80. Confira o preço do seu provedor.</p>
    </ActionForm></div>
    <section><h2 className="mb-2 font-medium">Cenas recentes</h2>{past.length ? <div className="card space-y-1 text-sm">{past.map((c) => <div key={c.id}><Link className="text-accent2" href={`/scene/${c.id}`}>{new Date(c.created_at).toLocaleString("pt-BR")}</Link> · {c.aspect} · {c.duration_sec}s · {c.status}</div>)}</div> : <div className="card text-sm text-muted">Nenhuma cena ainda.</div>}</section></div>);
}
