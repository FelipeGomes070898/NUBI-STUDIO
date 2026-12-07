import { maxSimilarity, repeatedOpening } from "./similarity";
import type { Metadata, Research } from "./ai-tasks";
import { resolve } from "./providers/registry";
import { policyAnalysis } from "./ai-tasks";
import { db } from "./db";

export type Finding = { level: "block" | "review" | "info"; text: string; area?: string; by: "local" | "ai" };
export type Report = { status: "APPROVED" | "REVIEW REQUIRED" | "BLOCKED"; findings: Finding[]; similarity: number; checkedAt: string; aiAnalysis: boolean; disclaimer: string };
const CLICKBAIT = /\b(chocante|você não vai acreditar|nunca visto|segredo que|they don't want|shocking|you won't believe)\b/i;

export type CheckInput = { script: string; sceneSeconds: number[]; durationSec: number; research: Research; metadata: Metadata; hasThumbnail: boolean; usesAIImages: boolean; usesSyntheticVoice: boolean;
  previous: { id: string; topic: string; script: string }[] };

/** Triagem determinística local. Não substitui revisão humana nem garante aprovação do YouTube. */
export function checkLocal(i: CheckInput): { findings: Finding[]; similarity: number } {
  const f: Finding[] = []; const add = (level: Finding["level"], text: string, area?: string) => f.push({ level, text, area, by: "local" });
  const sim = maxSimilarity(i.script, i.previous);
  if (sim.score >= 0.35) add("block", `Roteiro muito similar ao vídeo "${sim.topic}" (${Math.round(sim.score * 100)}%). Reescreva com ângulo próprio.`, "originalidade");
  else if (sim.score >= 0.15) add("review", `Similaridade moderada com "${sim.topic}" (${Math.round(sim.score * 100)}%).`, "originalidade");
  if (repeatedOpening(i.script, i.previous.map((p) => p.script))) add("review", "Abertura idêntica à de outro vídeo (estrutura repetitiva).", "conteúdo inautêntico");
  const total = i.sceneSeconds.reduce((a, b) => a + b, 0);
  if (Math.abs(total - i.durationSec) > i.durationSec * 0.2) add("review", `Duração real (${Math.round(total)}s) difere da pedida (${i.durationSec}s).`);
  const unverified = i.research.facts.filter((x) => /verificar/i.test(x.source) || !x.source.trim());
  if (!i.research.facts.length) add("review", "Sem fatos/fontes registrados: se o vídeo for informativo, confirme as afirmações manualmente.", "desinformação");
  if (unverified.length) add("review", `${unverified.length} afirmação(ões) sem fonte confirmada.`, "desinformação");
  add("info", "Fontes sugeridas por IA não são checadas automaticamente: confirme cada afirmação.");
  if (CLICKBAIT.test(i.metadata.title)) add("review", "Título com padrão de clickbait.", "metadados enganosos");
  if (i.metadata.title.length > 100) add("block", "Título acima de 100 caracteres (limite do YouTube).", "metadados");
  if (i.metadata.tags.join(",").length > 500) add("review", "Tags somam mais de 500 caracteres.", "metadados");
  if (i.metadata.source === "basic") add("review", "Metadados básicos (sem IA): revise título, descrição e tags antes de publicar.", "metadados");
  add("review", "Direitos de imagens/áudio: confirme licenças dos assets e do provedor usado.", "direitos autorais");
  if (i.usesAIImages || i.usesSyntheticVoice) add("review", "Há imagens/voz sintéticas: divulgue conteúdo alterado/sintético ao publicar quando for realista.", "divulgação de IA");
  if (!i.hasThumbnail) add("review", "Miniatura não gerada/aprovada.", "metadados");
  return { findings: f, similarity: sim.score };
}

export async function buildReport(userId: string, channelId: string, i: CheckInput): Promise<Report> {
  const local = checkLocal(i);
  const findings = [...local.findings];
  let ai = false;
  if (resolve("ai", userId)) {
    try {
      const pol = (db().prepare("SELECT name FROM policies").all() as { name: string }[]).map((p) => p.name);
      const r = await policyAnalysis({ userId, channelId }, { script: i.script, metadata: i.metadata, policies: pol });
      for (const x of r.findings ?? []) findings.push({ level: x.level, text: x.text, area: x.area, by: "ai" });
      ai = true;
    } catch (e) { findings.push({ level: "review", text: `Análise por IA indisponível: ${e instanceof Error ? e.message : e}. Revise manualmente.`, by: "local" }); }
  } else findings.push({ level: "review", text: "Sem provedor de IA: análise semântica de políticas não executada (apenas verificações locais).", by: "local" });
  const status = findings.some((x) => x.level === "block") ? "BLOCKED" : findings.some((x) => x.level === "review") ? "REVIEW REQUIRED" : "APPROVED";
  return { status, findings, similarity: local.similarity, checkedAt: new Date().toISOString(), aiAnalysis: ai,
    disclaimer: "Triagem interna. Nenhum status garante aprovação ou monetização pelo YouTube." };
}
