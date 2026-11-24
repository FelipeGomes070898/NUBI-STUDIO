import { maxSimilarity, repeatedOpening } from "./similarity";
import type { VideoPlan } from "./ai-tasks";

export type Finding = { level: "block" | "review" | "info"; text: string };
export type Report = { status: "APPROVED" | "REVIEW REQUIRED" | "BLOCKED"; findings: Finding[]; similarity: number; checkedAt: string; disclaimer: string };

const CLICKBAIT = /\b(chocante|você não vai acreditar|nunca visto|segredo que|they don't want|shocking|you won't believe)\b/i;

/** Verificações automáticas locais e determinísticas. Não substituem revisão humana nem garantem aprovação do YouTube. */
export function checkVideo(plan: VideoPlan, durationSec: number, previous: { id: string; topic: string; script: string }[]): Report {
  const f: Finding[] = [];
  const sim = maxSimilarity(plan.script, previous);
  if (sim.score >= 0.35) f.push({ level: "block", text: `Roteiro muito similar ao vídeo "${sim.topic}" (${Math.round(sim.score * 100)}%). Reescreva com ângulo próprio.` });
  else if (sim.score >= 0.15) f.push({ level: "review", text: `Similaridade moderada com "${sim.topic}" (${Math.round(sim.score * 100)}%).` });
  if (repeatedOpening(plan.script, previous.map((p) => p.script))) f.push({ level: "review", text: "Abertura idêntica à de outro vídeo (estrutura repetitiva)." });

  const total = plan.scenes.reduce((s, c) => s + (c.seconds || 0), 0);
  if (Math.abs(total - durationSec) > durationSec * 0.15) f.push({ level: "review", text: `Soma das cenas (${total}s) difere da duração pedida (${durationSec}s).` });
  const words = plan.script.split(/\s+/).length;
  const est = words / 2.4;
  if (Math.abs(est - durationSec) > durationSec * 0.25) f.push({ level: "review", text: `Narração estimada em ${Math.round(est)}s não bate com ${durationSec}s.` });

  const unverified = plan.research.facts.filter((x) => /verificar/i.test(x.source) || !x.source.trim());
  if (!plan.research.facts.length) f.push({ level: "block", text: "Nenhuma fonte/fato listado: vídeo informativo sem pesquisa." });
  if (unverified.length) f.push({ level: "review", text: `${unverified.length} afirmação(ões) sem fonte confirmada. Verifique manualmente.` });
  f.push({ level: "info", text: "Fontes sugeridas pela IA NÃO foram checadas automaticamente: confirme cada link/afirmação." });

  if (CLICKBAIT.test(plan.metadata.title)) f.push({ level: "review", text: "Título com padrão de clickbait." });
  if (plan.metadata.title.length > 100) f.push({ level: "block", text: "Título acima de 100 caracteres (limite do YouTube)." });
  if (plan.metadata.tags.join(",").length > 500) f.push({ level: "review", text: "Tags somam mais de 500 caracteres." });
  f.push({ level: "review", text: "Direitos de imagens/áudio/música não verificados: confirme licenças dos assets gerados e usados." });
  f.push({ level: "review", text: "Conteúdo gerado por IA realista exige divulgação de conteúdo sintético ao publicar." });
  f.push({ level: "review", text: "Miniatura ainda não gerada/validada (Estágio 6)." });

  const status = f.some((x) => x.level === "block") ? "BLOCKED" : f.some((x) => x.level === "review") ? "REVIEW REQUIRED" : "APPROVED";
  return { status, findings: f, similarity: sim.score, checkedAt: new Date().toISOString(),
    disclaimer: "Este relatório é uma triagem interna. Nenhum status garante aprovação ou monetização pelo YouTube." };
}
