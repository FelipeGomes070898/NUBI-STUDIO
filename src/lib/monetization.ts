import type { YtStats } from "./youtube";

export type Req = { key: string; label: string; target: number | null; current: number | null; unit: string;
  source: "api" | "manual"; met: boolean | null };
export type Milestone = { id: string; title: string; reqs: Req[]; checks: Req[]; note: string };

export const MANUAL_KEYS = [
  ["twoStep", "Verificação em duas etapas ativada"],
  ["advanced", "Recursos avançados liberados"],
  ["adsense", "AdSense vinculado ao YouTube"],
  ["noStrikes", "Sem avisos/strikes ativos de políticas"],
  ["applied", "Inscrição no YPP enviada"],
  ["shorts500", "Views qualificadas de Shorts em 90 dias (informe o número do YouTube Studio)"],
] as const;

const mk = (key: string, label: string, target: number, current: number | null, unit: string, source: "api" | "manual"): Req =>
  ({ key, label, target, current, unit, source, met: current == null ? null : current >= target });

/** Limiares oficiais do YPP (confirmar sempre em support.google.com/youtube/answer/72851). */
export function evaluate(stats: YtStats | null, manual: Record<string, number>): Milestone[] {
  const subs = stats?.subscribers ?? null;
  const hours = stats?.watchHours12m ?? null;
  const uploads = stats?.publicUploads90d ?? null;
  const shorts = manual.shorts500 ?? null;
  const checks: Req[] = MANUAL_KEYS.filter(([k]) => k !== "shorts500").map(([key, label]) => ({
    key, label, target: 1, current: manual[key] ?? null, unit: "", source: "manual" as const,
    met: manual[key] == null ? null : manual[key] === 1 }));
  const either = (h: number, s: number) => {
    const hm = hours == null ? null : hours >= h, sm = shorts == null ? null : shorts >= s;
    return hm === true || sm === true ? true : hm === null && sm === null ? null : hm === false && sm === false ? false : null;
  };
  const build = (id: string, title: string, sub: number, up: number | null, h: number, s: number, note: string): Milestone => {
    const reqs = [mk("subs", "Inscritos", sub, subs, "", "api")];
    if (up != null) reqs.push(mk("uploads", "Uploads públicos válidos (90 dias)", up, uploads, "", "api"));
    reqs.push(mk("hours", "Horas de exibição públicas (12 meses) — OU Shorts", h, hours, "h", "api"));
    reqs.push({ ...mk("shorts", "Views qualificadas de Shorts (90 dias) — alternativa às horas", s, shorts, "", "manual"), met: shorts == null ? null : shorts >= s });
    return { id, title, reqs, checks, note };
  };
  void either;
  return [
    build("early", "Acesso antecipado ao YPP", 500, 3, 3000, 3_000_000,
      "Atingir números NÃO garante aprovação: o YouTube revisa o canal manualmente."),
    build("ads", "Elegibilidade a receita de anúncios", 1000, null, 4000, 10_000_000,
      "A aprovação final depende da revisão do YouTube e das políticas de conteúdo reutilizado/inautêntico."),
  ];
}
export const progress = (r: Req) => (r.current == null || !r.target ? null : Math.min(100, Math.round((r.current / r.target) * 100)));
