import { notFound } from "next/navigation";
const S: Record<string, [string, string, string]> = {
  "video-generator": ["Gerador de vídeo", "Estágios 4–5", "O plano (roteiro, cenas, prompts) já é gerado por canal em “Gerar vídeo”. Imagens, voz, clipes e render FFmpeg a MP4 ainda não estão implementados."],
  thumbnails: ["Miniaturas", "Estágio 6", "Requer provedor de imagem. Não implementado."],
  scripts: ["Roteiros", "Estágio 4", "Roteiros são gerados dentro do fluxo de vídeo de cada canal."],
  research: ["Pesquisa de conteúdo", "Estágio 3", "Requer API de busca/fontes. Não implementado."],
  analytics: ["Analytics", "Estágio 8", "Hoje: inscritos, views, horas e uploads no Monitor de monetização. Retenção, CTR e tráfego ainda não."],
  media: ["Biblioteca de mídia", "Estágio 4", "Depende de armazenamento e provedores de mídia. Não implementado."],
};
export default async function Stage({ params }: { params: Promise<{ slug: string }> }) {
  const s = S[(await params).slug]; if (!s) notFound();
  return (<div className="max-w-xl"><h1 className="mb-2 text-2xl font-semibold">{s[0]}</h1><div className="card"><span className="badge bg-white/10 text-muted">{s[1]} — pendente</span><p className="mt-3 text-sm">{s[2]}</p></div></div>);
}
