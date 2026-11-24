import { notFound } from "next/navigation";
import { ownedChannel, requireUser } from "@/lib/auth";
import ActionForm from "@/components/AuthForm";
import { createVideo } from "@/app/actions";
import { llmConfigured } from "@/lib/providers/llm";

const DURS: [number, string][] = [[30, "30 s"], [60, "1 min"], [180, "3 min"], [300, "5 min"], [480, "8 min"], [600, "10 min"], [900, "15 min"], [1200, "20 min"], [1800, "30 min"]];
export default async function NewVideo({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ topic?: string }> }) {
  const { id } = await params; const { topic } = await searchParams;
  const u = await requireUser(); const ch = ownedChannel(u.id, id); if (!ch) notFound();
  return (<div className="max-w-2xl"><h1 className="mb-2 text-2xl font-semibold">Gerar vídeo — {ch.name ?? "canal"}</h1>
    <p className="mb-4 text-sm text-muted">Estágio atual: pesquisa, roteiro, cenas, metadados e relatório de conformidade. Imagens, voz, clipes e renderização MP4 ainda não estão ligados (Estágios 4–5).</p>
    {!llmConfigured() && <p className="mb-4 rounded-lg bg-warn/10 p-3 text-sm text-warn">ANTHROPIC_API_KEY não configurada: a geração está desativada.</p>}
    <div className="card"><ActionForm action={createVideo} submit="Gerar plano completo">
      <input type="hidden" name="channelId" value={id} />
      <div><label className="label">Tema do vídeo</label><input name="topic" required className="input" defaultValue={topic} placeholder="E se a Terra parasse de girar?" /></div>
      <div><label className="label">Roteiro (opcional — vira plano de produção)</label><textarea name="script" rows={6} className="input" /></div>
      <div className="grid grid-cols-2 gap-3"><div><label className="label">Duração</label><select name="duration" defaultValue={180} className="input">{DURS.map(([s, l]) => <option key={s} value={s}>{l}</option>)}</select></div>
        <div><label className="label">Proporção</label><select name="aspect" className="input"><option>16:9</option><option>9:16</option><option>1:1</option></select></div></div>
    </ActionForm></div></div>);
}
