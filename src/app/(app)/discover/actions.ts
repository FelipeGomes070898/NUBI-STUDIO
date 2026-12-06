"use server";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { db, now, audit } from "@/lib/db";
import { uid } from "@/lib/crypto";
import { AppError, notConfigured, toView } from "@/lib/errors";
import { errQuery } from "@/lib/flash";
import { resolve } from "@/lib/providers/registry";
import { searchCandidates, getDiscovery } from "@/lib/discovery";
import { analyzeReference, buildPlan, createRemodel, getRemodel } from "@/lib/remodel";
import { makeBrandAsset } from "@/lib/brand";
import { reviewChannel } from "@/lib/remodel";
import { ownedChannel } from "@/lib/auth";
import type { Identity, Strategy } from "@/lib/ai-tasks";
import type { FormState } from "@/app/actions";

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const fail = (e: unknown, what: string, userId: string): FormState => { const d = toView(e, { what, integration: "Descoberta", userId }); return { error: `${d.what}: ${d.why}`, details: d }; };

export async function searchAction(_: FormState, f: FormData): Promise<FormState> {
  const user = await requireUser(); let id: string;
  try {
    const age = str(f, "maxAge"); const r = await searchCandidates(user.id, { query: str(f, "query"), maxAgeDays: age === "any" ? null : Math.max(1, Math.min(365, Number(age) || 30)), minSubs: Math.max(0, Number(str(f, "minSubs")) || 0),
      region: str(f, "region") || undefined, language: str(f, "language") || undefined, limit: Math.max(5, Math.min(25, Number(str(f, "limit")) || 15)), minLevel: (["possivel", "provavel", "alta"].includes(str(f, "minLevel")) ? str(f, "minLevel") : undefined) as "possivel" | "provavel" | "alta" | undefined });
    id = r.id;
  } catch (e) { return fail(e, "Buscar canais", user.id); }
  redirect(`/discover?d=${id}`);
}

/** Analisa a referência (+ canais parecidos, opcional) e monta o plano. Nada é criado ainda: só um rascunho para revisão. */
export async function remodelAction(_: FormState, f: FormData): Promise<FormState> {
  const user = await requireUser(); let id: string;
  try {
    const d = getDiscovery(user.id, str(f, "discoveryId")); const src = d?.candidates.find((c) => c.id === str(f, "channelId"));
    if (!d || !src) throw new AppError({ what: "Remodelar", why: "Canal de referência não encontrado na busca.", integration: "Descoberta", fix: "Refaça a busca.", retryable: false });
    if (!resolve("ai", user.id)) throw notConfigured("IA", "Analisar e remodelar", ["provedor de IA de texto"], "Configure em Configurações → Provedores de IA.");
    const language = str(f, "language") || "pt-BR"; let similar: typeof d.candidates = [];
    if (f.get("similar") === "on") { // busca extra (100 unidades de cota) por canais de qualquer idade com a mesma ideia
      const sr = await searchCandidates(user.id, { query: src.title.length > 3 ? `${d.query}` : d.query, maxAgeDays: null, minSubs: 0, limit: 6 });
      similar = sr.candidates.filter((c) => c.id !== src.id).slice(0, 5);
    }
    const analysis = await analyzeReference({ userId: user.id }, { source: src, similar, language });
    const plan = await buildPlan({ userId: user.id }, { analysis, source: src, language });
    id = createRemodel(user.id, { source: src, similar, analysis, plan });
  } catch (e) { return fail(e, "Analisar e remodelar", user.id); }
  redirect(`/discover/${id}`);
}

/** Confirmação explícita: cria o projeto de canal com identidade, estratégia e cronograma do plano e tenta gerar logo e banner. */
export async function confirmRemodelAction(_: FormState, f: FormData): Promise<FormState> {
  const user = await requireUser(); const rid = str(f, "id"); let channelId = ""; const notes: string[] = [];
  try {
    const r = getRemodel(user.id, rid); if (!r) throw new AppError({ what: "Confirmar", why: "Plano não encontrado.", integration: "Remodelagem", fix: "Volte à busca.", retryable: false });
    if (r.status === "confirmed" && r.channel_id) redirect(`/channels/${r.channel_id}`);
    if (f.get("ack") !== "on") throw new AppError({ what: "Confirmar", why: "É preciso confirmar o entendimento antes de criar o canal.", integration: "Remodelagem", fix: "Marque a caixa de confirmação.", retryable: false });
    const start = str(f, "start") || new Date().toISOString().slice(0, 10); if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) throw new AppError({ what: "Confirmar", why: "Data de início inválida.", integration: "Remodelagem", fix: "Use o seletor de data.", retryable: false });
    const p = r.plan, a = r.analysis, language = str(f, "language") === "en-US" ? "en-US" : "pt-BR";
    const idn: Identity = { nameOptions: p.nameOptions, chosenName: p.chosenName, audience: a.audienceHypothesis, competitors: [], opportunities: [a.remodel.differentiator], description: p.description, keywords: p.keywords, visual: p.brand, language };
    const weeks = [1, 2, 3, 4].map((w) => ({ week: w, focus: p.monetization.weeklyGoals.find((g) => g.week === w)?.goal ?? "", videos: p.schedule.filter((i) => Math.ceil(i.day / 7) === w || (w === 4 && i.day > 28)).map((i) => i.title) }));
    const st: Strategy = { cadence: p.cadence, pillars: p.themes, days30: weeks, policyNotes: p.risks };
    channelId = uid();
    db().prepare("INSERT INTO channels(id,user_id,niche,language,name,identity_json,strategy_json,ideas_json,created_at) VALUES(?,?,?,?,?,?,?,?,?)")
      .run(channelId, user.id, `${a.remodel.niche} — ${a.remodel.differentiator}`.slice(0, 300), language, p.chosenName, JSON.stringify(idn), JSON.stringify(st), JSON.stringify(p.schedule.map((i) => ({ title: i.title, angle: i.angle }))), now());
    db().prepare("UPDATE remodels SET status='confirmed', channel_id=?, start_date=? WHERE id=?").run(channelId, start, rid);
    audit(user.id, channelId, "remodel.confirm", rid);
    const ch = ownedChannel(user.id, channelId)!;
    for (const kind of ["logo", "banner"] as const) { // imagem de perfil e capa: só com IA de imagem real; falha não desfaz o canal
      try { await makeBrandAsset(user.id, ch, kind); } catch (e) { notes.push(`${kind === "logo" ? "Imagem de perfil" : "Capa"}: ${toView(e, { what: "Gerar imagem", integration: "Imagem" }).why}`); }
    }
  } catch (e) { if (e instanceof Error && e.message === "NEXT_REDIRECT") throw e; return fail(e, "Criar canal a partir do plano", user.id); }
  redirect(`/channels/${channelId}${notes.length ? `?ok=${encodeURIComponent("Canal criado. Pendências: " + notes.join(" | "))}` : `?ok=${encodeURIComponent("Canal, identidade, estratégia, cronograma, logo e capa criados.")}`}`);
}

export async function reviewAction(f: FormData) {
  const user = await requireUser(); const id = str(f, "channelId"); let v;
  try { if (!ownedChannel(user.id, id)) throw new AppError({ what: "Analisar", why: "Canal não encontrado.", integration: "Revisão", fix: "Abra pelo menu.", retryable: false }); await reviewChannel({ userId: user.id, channelId: id }); }
  catch (e) { v = toView(e, { what: "Analisar desempenho do canal", integration: "IA", userId: user.id, channelId: id }); }
  redirect(`/channels/${id}?${v ? errQuery(v) : "ok=" + encodeURIComponent("Análise de desempenho atualizada.")}`);
}
