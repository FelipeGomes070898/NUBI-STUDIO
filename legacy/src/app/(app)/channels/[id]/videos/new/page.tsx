import { notFound } from "next/navigation";
import Link from "next/link";
import { ownedChannel, requireUser } from "@/lib/auth";
import ActionForm from "@/components/AuthForm";
import { createVideo } from "@/app/actions";
import { listUsable } from "@/lib/providers/registry";
import { STYLES } from "@/lib/pipeline";
import { PRESETS } from "@/lib/ai-tasks";
import { listCharacters } from "@/lib/characters";
import { quota, ensureMonthlyGrant } from "@/lib/plans";
import { OPENAI_VOICES, LOCAL_VOICES, VOICE_STYLES } from "@/lib/providers/voice";

const DURS: [number, string][] = [[30, "30 s"], [60, "1 min"], [180, "3 min"], [300, "5 min"], [480, "8 min"], [600, "10 min"], [900, "15 min"], [1200, "20 min"], [1800, "30 min"]];
export default async function NewVideo({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ topic?: string; preset?: string; duration?: string }> }) {
  const { id } = await params; const { topic, preset, duration } = await searchParams;
  const u = await requireUser(); const ch = ownedChannel(u.id, id); if (!ch) notFound();
  ensureMonthlyGrant(u.id); const q = quota(u.id); const chars = listCharacters(u.id); const durs = DURS.filter(([sec]) => !q.maxDurationSec || sec <= q.maxDurationSec); const ai = listUsable("ai", u.id), img = listUsable("image", u.id), voice = listUsable("voice", u.id), vid = listUsable("video", u.id);
  return (<div className="max-w-3xl"><h1 className="mb-2 text-2xl font-semibold">Estúdio de vídeo — {ch.name ?? "canal"}</h1>
    {!ai.length && <p className="mb-3 rounded-lg bg-warn/10 p-3 text-sm text-warn">Sem provedor de IA: <b>cole um roteiro</b> (renderizado sem IA) ou <Link className="underline" href="/settings/providers">configure um provedor</Link> para gerar por tema.</p>}
    {!img.some((p) => p.source !== "local") && <p className="mb-3 rounded-lg bg-warn/10 p-3 text-sm text-warn">Sem provedor de imagem de IA: as cenas usarão <b>fundos procedurais locais (FFmpeg)</b> com movimento — claramente rotulados como não-IA.</p>}
    {voice.length === 0 && <p className="mb-3 rounded-lg bg-bad/10 p-3 text-sm text-bad">Nenhum provedor de voz disponível. Configure OpenAI TTS ou instale espeak-ng no servidor.</p>}
    <div className="card mb-3 text-sm"><b>Seu plano{q.plan ? `: ${q.plan.name}` : q.owner ? ": proprietário (sem limites)" : ""}</b> · Saldo: <b>{q.balance.toLocaleString("pt-BR")}</b> créditos · Esta semana: <b>{q.weeklyUsed}{q.weeklyMax ? ` / ${q.weeklyMax}` : ""}</b> vídeos{q.maxDurationSec ? ` · Máx. ${Math.floor(q.maxDurationSec / 60)} min por vídeo` : ""}
      <p className="mt-1 text-xs text-muted">Custo: <b>1 crédito por minuto</b> de vídeo (ex.: 10 min = 10 créditos), descontado ao criar; refazer uma etapa que falhou não cobra de novo. Os custos dos provedores de IA com a sua própria chave são cobrados por eles, não em créditos.{q.nextSlotAt && q.weeklyMax && q.weeklyUsed >= q.weeklyMax ? ` Limite semanal atingido: próxima vaga em ${new Date(q.nextSlotAt).toLocaleString("pt-BR")}.` : ""}</p></div>
    <div className="card"><ActionForm action={createVideo} submit="Gerar vídeo completo">
      <input type="hidden" name="channelId" value={id} />
      <div><label className="label">Tema do vídeo</label><input name="topic" required className="input" defaultValue={topic} placeholder="E se a Terra parasse de girar?" /></div>
      <div><label className="label">Roteiro (opcional — se preenchido, é usado como está e vira plano de produção)</label><textarea name="script" rows={6} className="input" /></div>
      <div className="grid grid-cols-2 gap-3">
        <div><label className="label">Tipo de conteúdo</label><select name="preset" defaultValue={preset ?? "documentary"} className="input">{Object.entries(PRESETS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></div>
        <div><label className="label">Personagem (opcional)</label><select name="characterId" className="input"><option value="">Sem personagem</option>{chars.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div></div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <div><label className="label">Duração-alvo</label><select name="duration" defaultValue={Number(duration) || 60} className="input">{durs.map(([s, l]) => <option key={s} value={s}>{l}</option>)}</select></div>
        <div><label className="label">Formato</label><select name="aspect" className="input"><option value="16:9">16:9 · 1920×1080</option><option value="9:16">9:16 · 1080×1920</option><option value="1:1">1:1 · 1080×1080</option></select></div>
        <div><label className="label">FPS</label><select name="fps" defaultValue={30} className="input"><option>24</option><option>30</option><option>60</option></select></div>
        <div><label className="label">Idioma</label><select name="language" defaultValue={ch.language} className="input"><option>pt-BR</option><option>en-US</option><option>es-ES</option></select></div>
        <div><label className="label">Estilo visual</label><select name="style" className="input">{STYLES.map((s) => <option key={s}>{s}</option>)}</select></div>
        <div><label className="label">Provedor de imagem</label><select name="imageProvider" className="input"><option value="">Automático</option>{img.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</select></div>
        <div><label className="label">Provedor de voz</label><select name="voiceProvider" className="input"><option value="">Automático</option>{voice.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</select></div>
        <div><label className="label">Voz</label><select name="voice" className="input"><optgroup label="espeak-ng (local)">{LOCAL_VOICES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</optgroup><optgroup label="OpenAI">{OPENAI_VOICES.map((v) => <option key={v}>{v}</option>)}</optgroup></select></div>
        <div><label className="label">Velocidade</label><input name="speed" type="number" step="0.05" min="0.7" max="1.5" defaultValue="1" className="input" /></div>
        <div><label className="label">Estilo da voz</label><select name="voiceStyle" className="input">{VOICE_STYLES.map((s) => <option key={s}>{s}</option>)}</select></div></div>
      <fieldset className="rounded-lg border border-white/10 p-3"><legend className="px-1 text-sm">Clipes de vídeo por IA (opcional, cobrado por segundo)</legend>
        {vid.length ? <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <div><label className="label">Clipes (0 = nenhum)</label><input name="aiClips" type="number" min="0" max="12" defaultValue="0" className="input" /></div>
          <div><label className="label">Resolução</label><select name="clipResolution" className="input"><option value="480P">480p · ~US$ 0,068/s</option><option value="720P">720p · ~US$ 0,14/s</option><option value="1080P">1080p · ~US$ 0,28/s</option></select></div>
          <div><label className="label">Provedor</label><select name="videoProvider" className="input">{vid.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</select></div>
          <p className="col-span-2 self-end text-xs text-muted md:col-span-1">Cada clipe dura a cena (até 15 s). Ex.: 4 clipes × 10 s em 480p ≈ US$ 2,72. Valores de referência; confira o preço do seu provedor. Só as cenas-chave viram clipe; as demais usam imagem animada.</p></div>
          : <p className="text-sm text-muted">Nenhum provedor de vídeo configurado. <Link className="underline" href="/settings/providers">Configure</Link> para gerar clipes; sem ele, o vídeo usa imagens animadas (FFmpeg).</p>}
      </fieldset>
      <div className="flex flex-wrap gap-5 text-sm">
        <label className="flex items-center gap-2"><input type="checkbox" name="subtitles" defaultChecked />Legendas</label>
        <label className="flex items-center gap-2"><input type="checkbox" name="music" />Trilha ambiente sintetizada (original, sem direitos)</label>
        <label className="flex items-center gap-2"><input type="checkbox" name="sfx" defaultChecked />Efeito sonoro nas transições</label></div>
    </ActionForm></div></div>);
}
