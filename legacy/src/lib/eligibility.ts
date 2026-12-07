/**
 * Estimativa DEDUZIDA de elegibilidade ao YPP a partir de números públicos.
 * Não é confirmação: horas de exibição reais, AdSense, revisão do YouTube e políticas são privados/externos.
 * As suposições (retenção) ficam explícitas e o resultado é sempre um intervalo.
 */
export const YPP = { ads: { subs: 1000, hours: 4000, shortsViews: 10_000_000 }, early: { subs: 500, uploads: 3, hours: 3000, shortsViews: 3_000_000 } } as const;
/** Retenção média assumida (fração do vídeo assistida): faixa conservadora–otimista. Hipótese, não dado. */
export const RETENTION = { low: 0.25, high: 0.6 } as const;

export type Level = "alta" | "provavel" | "possivel" | "baixa" | "sem_dado";
export const LEVEL_RANK: Record<Level, number> = { sem_dado: 0, baixa: 1, possivel: 2, provavel: 3, alta: 4 };
export const LEVEL_LABEL: Record<Level, string> = { alta: "Alta probabilidade", provavel: "Provável", possivel: "Possível", baixa: "Baixa", sem_dado: "Sem dado suficiente" };
export type Eligibility = { level: Level; hoursLow: number | null; hoursHigh: number | null; shortsViewsEst: number | null; subsOk: boolean | null; basis: string[] };
export type EligInput = { subs: number | null; totalViews: number; videos: number; sample: { views: number; durationSec: number }[]; shortsShare: number | null };

export function estimateEligibility(i: EligInput): Eligibility {
  const basis: string[] = [];
  const subsOk = i.subs == null ? null : i.subs >= YPP.ads.subs;
  basis.push(i.subs == null ? "Inscritos ocultos: não dá para checar o requisito de 1.000." : `${i.subs.toLocaleString("pt-BR")} inscritos ${subsOk ? "(≥ 1.000: requisito atendido)" : "(< 1.000)"}.`);
  // horas: usa a duração média dos vídeos recentes amostrados × views totais do canal × retenção assumida
  const long = i.sample.filter((v) => v.durationSec > 60);
  let hoursLow: number | null = null, hoursHigh: number | null = null;
  if (long.length && i.totalViews > 0) {
    const longShare = i.shortsShare == null ? 1 : 1 - i.shortsShare;
    const avgDur = long.reduce((a, v) => a + v.durationSec, 0) / long.length;
    const longViews = i.totalViews * longShare;
    hoursLow = Math.round((longViews * avgDur * RETENTION.low) / 3600); hoursHigh = Math.round((longViews * avgDur * RETENTION.high) / 3600);
    basis.push(`Horas estimadas: ${hoursLow.toLocaleString("pt-BR")}–${hoursHigh.toLocaleString("pt-BR")} h (views em vídeos longos × duração média ${Math.round(avgDur / 60)} min × retenção assumida ${RETENTION.low * 100}–${RETENTION.high * 100}%; meta ${YPP.ads.hours.toLocaleString("pt-BR")} h).`);
  } else basis.push("Sem vídeos longos amostrados: horas de exibição não estimáveis.");
  const shortsViewsEst = i.shortsShare != null && i.shortsShare > 0 ? Math.round(i.totalViews * i.shortsShare) : null;
  if (shortsViewsEst != null) basis.push(`Views estimadas em Shorts: ~${shortsViewsEst.toLocaleString("pt-BR")} (meta ${YPP.ads.shortsViews.toLocaleString("pt-BR")} em 90 dias).`);
  const hoursMeet = hoursLow != null && hoursHigh != null ? (hoursLow >= YPP.ads.hours ? "sure" : hoursHigh >= YPP.ads.hours ? "maybe" : "no") : null;
  const shortsMeet = shortsViewsEst != null ? (shortsViewsEst >= YPP.ads.shortsViews ? "sure" : "no") : null;
  const reach = hoursMeet === "sure" || shortsMeet === "sure" ? "sure" : hoursMeet === "maybe" ? "maybe" : hoursMeet === null && shortsMeet === null ? null : "no";
  let level: Level;
  if (reach === null && subsOk == null) level = "sem_dado";
  else if (subsOk === true && reach === "sure") level = "alta";
  else if (subsOk === true && reach === "maybe") level = "provavel";
  else if (subsOk === null && reach === "sure") level = "possivel"; // inscritos ocultos limitam a confiança
  else if (subsOk === true || reach === "sure" || reach === "maybe") level = "possivel";
  else level = "baixa";
  basis.push("Dedução a partir de dados públicos: não confirma monetização (AdSense, revisão e políticas do YouTube são privados).");
  return { level, hoursLow, hoursHigh, shortsViewsEst, subsOk, basis };
}
