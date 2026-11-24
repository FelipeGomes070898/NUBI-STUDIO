import { notFound } from "next/navigation";
const S: Record<string, [string, string, string]> = {
  "video-generator": ["Gerador de vídeo", "Disponível por canal", "Abra um projeto de canal e use “Gerar vídeo”: roteiro → cenas → imagens → narração → render MP4 → miniaturas → conformidade → upload."],
  thumbnails: ["Miniaturas", "Disponível por vídeo", "As 3 variações são geradas automaticamente na página de cada vídeo, onde você seleciona, edita o texto e regenera."],
  scripts: ["Roteiros", "Disponível por vídeo", "Roteiros (IA ou colados por você) são versionados na tabela scripts e exibidos na página de cada vídeo."],
  research: ["Pesquisa de conteúdo", "Estágio 3", "Requer API de busca/fontes. Não implementado."],
  analytics: ["Analytics", "Estágio 8", "Hoje: inscritos, views, horas e uploads no Monitor de monetização. Retenção, CTR e tráfego ainda não."],
  media: ["Biblioteca de mídia", "Parcial", "Todos os assets (imagens, áudios, MP4, SRT, miniaturas, logo, banner) são registrados em media_assets e acessíveis nas páginas de vídeo/projeto. Galeria dedicada ainda não existe."],
};
export default async function Stage({ params }: { params: Promise<{ slug: string }> }) {
  const s = S[(await params).slug]; if (!s) notFound();
  return (<div className="max-w-xl"><h1 className="mb-2 text-2xl font-semibold">{s[0]}</h1><div className="card"><span className="badge bg-white/10 text-muted">{s[1]}</span><p className="mt-3 text-sm">{s[2]}</p></div></div>);
}
