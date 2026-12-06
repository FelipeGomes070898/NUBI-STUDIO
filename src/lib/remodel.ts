import { db, now, audit } from "./db";
import { uid } from "./crypto";
import { AppError } from "./errors";
import { generateJSON } from "./providers/llm";
import { evaluate } from "./monetization";
import type { Candidate } from "./discovery";
import type { YtStats } from "./youtube";

type Ctx = { userId: string; channelId?: string; provider?: string | null };
const HONEST = "Use APENAS os dados fornecidos; não invente números, nomes de canais, receitas nem prazos garantidos. Hipóteses devem ser rotuladas como hipóteses. Nunca prometa monetização: o YPP depende de requisitos e da aprovação do YouTube.";

// ---------- anti-cópia (verificações determinísticas, além do que a IA foi instruída a fazer)
const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
function lev(a: string, b: string) { const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]); for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); return d[a.length][b.length]; }
/** Nome igual, contido no outro ou quase igual (distância de edição) = perto demais da referência. */
export function nameTooClose(name: string, source: string) {
  const a = norm(name).replace(/ /g, ""), b = norm(source).replace(/ /g, ""); if (!a || !b) return false;
  if (a === b || (a.length >= 4 && b.includes(a)) || (b.length >= 4 && a.includes(b))) return true;
  return lev(a, b) / Math.max(a.length, b.length) < 0.34;
}
const words = (s: string) => new Set(norm(s).split(" ").filter((w) => w.length > 2));
/** Sobreposição de palavras (Jaccard) entre dois títulos. */
export function titleOverlap(a: string, b: string) { const A = words(a), B = words(b); if (!A.size || !B.size) return 0; let i = 0; for (const x of A) if (B.has(x)) i++; return i / (A.size + B.size - i); }
export const titleTooClose = (t: string, sources: string[]) => sources.some((s) => titleOverlap(t, s) >= 0.55);

export type Analysis = {
  whatWorks: string[]; format: string; audienceHypothesis: string; hookPatterns: string[]; cadenceObserved: string; risks: string[];
  remodel: { concept: string; niche: string; differentiator: string; nameIdeas: string[]; pillars: string[]; formatRules: string[]; doNotCopy: string[] };
};
export type PlanItem = { day: number; format: "long" | "short"; title: string; angle: string };
export type Plan = {
  positioning: string; nameOptions: string[]; chosenName: string; description: string; keywords: string[]; brand: { palette: string[]; style: string; logoBrief: string; bannerBrief: string };
  cadence: string; themes: string[]; schedule: PlanItem[]; scriptTemplate: { hook: string; structure: string[]; cta: string };
  monetization: { primary: string; weeklyGoals: { week: number; goal: string }[]; additional: string[]; honestNote: string }; kpis: { metric: string; target30d: string; why: string }[]; risks: string[]; checklist: string[];
  removed?: { names: string[]; titles: string[] };
};

const brief = (c: Candidate) => ({ nome: c.title, descricao: c.description, criadoHaDias: c.ageDays, inscritos: c.subs, visualizacoes: c.views, videos: c.videos, viewsPorDia: c.viewsPerDay, viewsPorVideo: c.viewsPerVideo, parcelaShorts: c.shortsShare, elegibilidadeYPPDeduzida: { nivel: c.eligibility.level, horasEstimadas: [c.eligibility.hoursLow, c.eligibility.hoursHigh], base: c.eligibility.basis }, maisVistos: c.topVideos.map((v) => ({ titulo: v.title, views: v.views, duracaoSeg: v.durationSec })) });

/** Analisa por que o canal funciona e propõe uma IDEIA NOVA (transformação), nunca uma cópia. */
export async function analyzeReference(c: Ctx, a: { source: Candidate; similar: Candidate[]; language: string }) {
  const r = await generateJSON<Analysis>({ ...c, maxTokens: 5000,
    system: `Você é estrategista de canais do YouTube. ${HONEST} REMODELAR ≠ COPIAR: extraia princípios (formato, gancho, ritmo, promessa ao público) e crie um conceito ORIGINAL — outro nome, outra identidade visual, outro ângulo/público/época/região/formato, roteiros próprios. Nunca reaproveite títulos, nome, bordões, roteiros, miniaturas ou estrutura episódica idêntica. Liste em doNotCopy o que NÃO deve ser reproduzido. Aponte riscos de políticas do YouTube (conteúdo reutilizado/inautêntico, produção em massa, desinformação, divulgação de IA).`,
    prompt: `Idioma do novo canal: ${a.language}\nCanal de referência (dados públicos): ${JSON.stringify(brief(a.source))}\nCanais com ideia parecida (para diferenciar ainda mais; dados públicos): ${JSON.stringify(a.similar.map(brief))}\nRetorne JSON {whatWorks[], format, audienceHypothesis, hookPatterns[], cadenceObserved, risks[], remodel:{concept, niche (frase curta para criar o canal), differentiator, nameIdeas[8], pillars[], formatRules[], doNotCopy[]}}.` });
  if (!r.remodel?.concept || !r.remodel.niche) throw new AppError({ what: "Analisar canal de referência", why: "A IA devolveu uma análise incompleta.", integration: "IA", fix: "Tente novamente.", retryable: true });
  return r;
}

/** Plano completo de 30 dias. Filtra, de forma determinística, nomes e títulos parecidos com a referência. */
export async function buildPlan(c: Ctx, a: { analysis: Analysis; source: Candidate; language: string }) {
  const p = await generateJSON<Plan>({ ...c, maxTokens: 9000,
    system: `Você é estrategista de crescimento e monetização do YouTube. ${HONEST} Cronograma realista e original. O YPP exige requisitos oficiais (inscritos + horas/visualizações) e aprovação: apresente o plano como TENTATIVA de acelerar, jamais como garantia em 30 dias. Cada título deve ser inédito e sem parentesco com os títulos da referência. Inclua divulgação de conteúdo sintético quando houver mídia gerada por IA.`,
    prompt: `Idioma: ${a.language}\nConceito remodelado: ${JSON.stringify(a.analysis.remodel)}\nTítulos da referência (NÃO parecer com eles): ${a.source.topVideos.map((v) => v.title).join(" | ") || "n/d"}\nNome da referência (NÃO usar nem parecido): ${a.source.title}\nRetorne JSON {positioning, nameOptions[8], chosenName, description, keywords[], brand:{palette[3-4 hex],style,logoBrief,bannerBrief}, cadence, themes[], schedule:[{day (1-30), format ("long"|"short"), title, angle}] com ao menos 20 itens bem distribuídos, scriptTemplate:{hook,structure[],cta}, monetization:{primary,weeklyGoals:[{week,goal}] (4 semanas),additional[],honestNote}, kpis:[{metric,target30d,why}], risks[], checklist[]}.` });
  const removed = { names: [] as string[], titles: [] as string[] };
  const okName = (n: string) => !nameTooClose(n, a.source.title);
  p.nameOptions = (p.nameOptions ?? []).filter((n) => okName(n) || (removed.names.push(n), false));
  if (!p.chosenName || !okName(p.chosenName)) { if (p.chosenName) removed.names.push(p.chosenName); p.chosenName = p.nameOptions[0] ?? ""; }
  if (!p.chosenName) throw new AppError({ what: "Criar plano do canal", why: "Todos os nomes sugeridos eram parecidos demais com o canal de referência.", integration: "IA", fix: "Gere o plano novamente.", retryable: true });
  const src = a.source.topVideos.map((v) => v.title);
  p.schedule = (p.schedule ?? []).filter((i) => Number.isInteger(i.day) && i.day >= 1 && i.day <= 30 && !(titleTooClose(i.title, src) && (removed.titles.push(i.title), true))).sort((x, y) => x.day - y.day);
  if (p.schedule.length < 8) throw new AppError({ what: "Criar plano do canal", why: "Cronograma curto demais após remover títulos parecidos com a referência.", integration: "IA", fix: "Gere novamente.", retryable: true });
  p.removed = removed; return p;
}

export function createRemodel(userId: string, a: { source: Candidate; similar: Candidate[]; analysis: Analysis; plan: Plan }) {
  const id = uid();
  db().prepare("INSERT INTO remodels(id,user_id,source_json,similar_json,analysis_json,plan_json,status,created_at) VALUES(?,?,?,?,?,?,'draft',?)")
    .run(id, userId, JSON.stringify(a.source), JSON.stringify(a.similar), JSON.stringify(a.analysis), JSON.stringify(a.plan), now());
  audit(userId, null, "remodel.create", id); return id;
}
export type RemodelRow = { id: string; user_id: string; source: Candidate; similar: Candidate[]; analysis: Analysis; plan: Plan; status: string; channel_id: string | null; start_date: string | null; created_at: string };
export function getRemodel(userId: string, id: string): RemodelRow | undefined {
  const r = db().prepare("SELECT * FROM remodels WHERE id=? AND user_id=?").get(id, userId) as { id: string; user_id: string; source_json: string; similar_json: string | null; analysis_json: string; plan_json: string; status: string; channel_id: string | null; start_date: string | null; created_at: string } | undefined;
  return r ? { id: r.id, user_id: r.user_id, source: JSON.parse(r.source_json), similar: r.similar_json ? JSON.parse(r.similar_json) : [], analysis: JSON.parse(r.analysis_json), plan: JSON.parse(r.plan_json), status: r.status, channel_id: r.channel_id, start_date: r.start_date, created_at: r.created_at } : undefined;
}
export const remodelForChannel = (userId: string, channelId: string) => {
  const r = db().prepare("SELECT id FROM remodels WHERE user_id=? AND channel_id=? ORDER BY created_at DESC LIMIT 1").get(userId, channelId) as { id: string } | undefined; return r ? getRemodel(userId, r.id) : undefined;
};
export const listRemodels = (userId: string) => db().prepare("SELECT id,source_json,status,channel_id,created_at FROM remodels WHERE user_id=? ORDER BY created_at DESC LIMIT 20").all(userId) as { id: string; source_json: string; status: string; channel_id: string | null; created_at: string }[];
export const scheduleDate = (start: string, day: number) => new Date(Date.parse(start) + (day - 1) * 864e5).toISOString().slice(0, 10);

// ---------- revisão de desempenho (dados reais + IA só interpreta)
export type Review = { verdict: "on_track" | "behind" | "insufficient_data"; summary: string; wins: string[]; problems: string[]; adjustments: string[]; nextActions: string[]; data: Record<string, unknown> };
export async function reviewChannel(c: Ctx & { channelId: string }) {
  const ch = db().prepare("SELECT yt_stats_json, name FROM channels WHERE id=? AND user_id=?").get(c.channelId, c.userId) as { yt_stats_json: string | null; name: string | null } | undefined;
  if (!ch) throw new AppError({ what: "Analisar desempenho", why: "Canal não encontrado.", integration: "Revisão", fix: "Abra o canal pelo menu.", retryable: false });
  const stats: YtStats | null = ch.yt_stats_json ? JSON.parse(ch.yt_stats_json) : null;
  const rem = remodelForChannel(c.userId, c.channelId); const today = new Date().toISOString().slice(0, 10);
  const due = rem?.start_date ? rem.plan.schedule.filter((i) => scheduleDate(rem.start_date!, i.day) <= today).length : null;
  const made = (db().prepare("SELECT COUNT(*) n FROM videos WHERE channel_id=? AND status IN ('SCHEDULED','PUBLISHED')").get(c.channelId) as { n: number }).n;
  const ms = evaluate(stats, {}).map((m) => ({ marco: m.title, requisitos: m.reqs.map((r) => ({ item: r.label, meta: r.target, atual: r.current, cumprido: r.met })) }));
  const data = { statsDoYouTube: stats, planejadosAteHoje: due, publicadosOuAgendados: made, marcosYPP: ms, diasDesdeInicio: rem?.start_date ? Math.floor((Date.parse(today) - Date.parse(rem.start_date)) / 864e5) : null };
  if (!stats) { const r: Review = { verdict: "insufficient_data", summary: "Sem métricas reais do YouTube ainda: conecte a conta e use “Atualizar métricas”. Não há como avaliar o desempenho sem esses dados.", wins: [], problems: ["Sem dados do YouTube."], adjustments: [], nextActions: ["Conectar a conta Google e atualizar as métricas."], data }; save(c, r); return r; }
  const r = await generateJSON<Omit<Review, "data">>({ ...c, maxTokens: 3000,
    system: `Você é analista de canais do YouTube. ${HONEST} Compare os números fornecidos com os marcos do YPP e com o cronograma; seja específico e prático. Se um número for null, diga que não há dado.`,
    prompt: `Dados reais: ${JSON.stringify(data)}\nRetorne JSON {verdict ("on_track"|"behind"|"insufficient_data"), summary, wins[], problems[], adjustments[], nextActions[]}.` });
  const out: Review = { ...r, data }; save(c, out); return out;
}
function save(c: Ctx & { channelId: string }, r: Review) { db().prepare("INSERT INTO channel_reports(id,user_id,channel_id,json,created_at) VALUES(?,?,?,?,?)").run(uid(), c.userId, c.channelId, JSON.stringify(r), now()); }
export const lastReport = (userId: string, channelId: string) => { const r = db().prepare("SELECT json,created_at FROM channel_reports WHERE user_id=? AND channel_id=? ORDER BY created_at DESC LIMIT 1").get(userId, channelId) as { json: string; created_at: string } | undefined; return r ? { ...(JSON.parse(r.json) as Review), at: r.created_at } : undefined; };
