"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { audit, db, now } from "@/lib/db";
import { hashPassword, uid, verifyPassword } from "@/lib/crypto";
import { createSession, destroySession, getUser, ownedChannel, requireUser } from "@/lib/auth";
import { generateChannelPackage, generateVideoPlan } from "@/lib/ai-tasks";
import { NotConfigured } from "@/lib/providers/llm";
import { checkVideo } from "@/lib/compliance";
import { authUrl, fetchStats, newState, ytConfigured } from "@/lib/youtube";

export type FormState = { error?: string } | undefined;
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const errMsg = (e: unknown) => (e instanceof Error ? e.message : "Erro inesperado");

export async function register(_: FormState, f: FormData): Promise<FormState> {
  const email = str(f, "email").toLowerCase(), pw = str(f, "password");
  if (!/^\S+@\S+\.\S+$/.test(email)) return { error: "E-mail inválido." };
  if (pw.length < 10) return { error: "Senha precisa ter ao menos 10 caracteres." };
  if (db().prepare("SELECT 1 FROM users WHERE email=?").get(email)) return { error: "E-mail já cadastrado." };
  const id = uid();
  db().prepare("INSERT INTO users(id,email,password_hash,created_at) VALUES(?,?,?,?)").run(id, email, hashPassword(pw), now());
  await createSession(id); audit(id, null, "register");
  redirect("/");
}
export async function login(_: FormState, f: FormData): Promise<FormState> {
  const email = str(f, "email").toLowerCase();
  const u = db().prepare("SELECT id,password_hash FROM users WHERE email=?").get(email) as { id: string; password_hash: string } | undefined;
  if (!u || !verifyPassword(str(f, "password"), u.password_hash)) return { error: "E-mail ou senha incorretos." };
  await createSession(u.id); audit(u.id, null, "login");
  redirect("/");
}
export async function logout() { await destroySession(); redirect("/login"); }

export async function createChannel(_: FormState, f: FormData): Promise<FormState> {
  const user = await requireUser();
  const niche = str(f, "niche"), language = str(f, "language") || "pt-BR";
  if (niche.length < 5) return { error: "Descreva o nicho com mais detalhes." };
  const id = uid();
  db().prepare("INSERT INTO channels(id,user_id,niche,language,created_at) VALUES(?,?,?,?,?)").run(id, user.id, niche, language, now());
  audit(user.id, id, "channel.create", niche);
  try {
    const r = await generateChannelPackage(user.id, id, niche, language);
    db().prepare("UPDATE channels SET name=?, identity_json=?, strategy_json=?, ideas_json=? WHERE id=?")
      .run(r.identity.chosenName, JSON.stringify(r.identity), JSON.stringify(r.strategy), JSON.stringify(r.ideas), id);
  } catch (e) {
    // O canal é criado mesmo sem IA; identidade fica pendente (nada simulado).
    if (!(e instanceof NotConfigured)) return { error: "Canal criado, mas a geração de identidade falhou: " + errMsg(e) };
  }
  redirect(`/channels/${id}`);
}
export async function regenerateIdentity(channelId: string) {
  const user = await requireUser();
  const ch = ownedChannel(user.id, channelId); if (!ch) redirect("/channels");
  const r = await generateChannelPackage(user.id, ch.id, ch.niche, ch.language);
  db().prepare("UPDATE channels SET name=?, identity_json=?, strategy_json=?, ideas_json=? WHERE id=?")
    .run(r.identity.chosenName, JSON.stringify(r.identity), JSON.stringify(r.strategy), JSON.stringify(r.ideas), ch.id);
  revalidatePath(`/channels/${ch.id}`);
}
export async function toggleChecklist(channelId: string, item: string) {
  const user = await requireUser();
  const ch = ownedChannel(user.id, channelId); if (!ch) return;
  const c = JSON.parse(ch.checklist_json); c[item] = !c[item];
  db().prepare("UPDATE channels SET checklist_json=? WHERE id=?").run(JSON.stringify(c), ch.id);
  revalidatePath(`/channels/${ch.id}`);
}
export async function deleteChannel(channelId: string) {
  const user = await requireUser();
  if (!ownedChannel(user.id, channelId)) return;
  db().prepare("DELETE FROM channels WHERE id=?").run(channelId); audit(user.id, channelId, "channel.delete");
  redirect("/channels");
}

export async function connectYouTube(channelId: string) {
  const user = await requireUser();
  if (!ownedChannel(user.id, channelId)) redirect("/channels");
  if (!ytConfigured()) redirect(`/channels/${channelId}?err=${encodeURIComponent("GOOGLE_CLIENT_ID/SECRET não configurados (veja Integrações).")}`);
  const state = newState();
  (await cookies()).set("yt_oauth", `${state}.${channelId}`, { httpOnly: true, sameSite: "lax", maxAge: 600, path: "/" });
  redirect(authUrl(state));
}
export async function refreshStats(channelId: string) {
  const user = await requireUser();
  const ch = ownedChannel(user.id, channelId); if (!ch) return;
  try {
    const s = await fetchStats(ch);
    db().prepare("UPDATE channels SET yt_stats_json=? WHERE id=?").run(JSON.stringify(s), ch.id);
  } catch (e) { redirect(`/channels/${channelId}/monetization?err=${encodeURIComponent(errMsg(e))}`); }
  revalidatePath(`/channels/${channelId}/monetization`);
}
export async function setManual(channelId: string, key: string, value: number) {
  const user = await requireUser();
  if (!ownedChannel(user.id, channelId)) return;
  db().prepare("INSERT INTO ypp_manual(channel_id,key,value) VALUES(?,?,?) ON CONFLICT(channel_id,key) DO UPDATE SET value=excluded.value").run(channelId, key, value);
  revalidatePath(`/channels/${channelId}/monetization`);
}
export async function setManualForm(f: FormData) {
  await setManual(str(f, "channelId"), str(f, "key"), Math.max(0, Number(str(f, "value")) || 0));
}

export async function createVideo(_: FormState, f: FormData): Promise<FormState> {
  const user = await requireUser();
  const ch = ownedChannel(user.id, str(f, "channelId")); if (!ch) return { error: "Canal não encontrado." };
  const topic = str(f, "topic"), script = str(f, "script");
  const duration = Math.max(30, Math.min(3600, Number(str(f, "duration")) || 180));
  const aspect = ["16:9", "9:16", "1:1"].includes(str(f, "aspect")) ? str(f, "aspect") : "16:9";
  if (topic.length < 5) return { error: "Informe o tema do vídeo." };
  const prev = db().prepare("SELECT id,topic,script FROM videos WHERE channel_id=? AND script IS NOT NULL").all(ch.id) as { id: string; topic: string; script: string }[];
  let plan;
  try {
    plan = await generateVideoPlan(user.id, ch.id, { niche: ch.niche, language: ch.language, topic, userScript: script || undefined, durationSec: duration, aspect, previousTitles: prev.map((p) => p.topic) });
  } catch (e) { return { error: errMsg(e) }; }
  const report = checkVideo(plan, duration, prev);
  const id = uid();
  db().prepare("INSERT INTO videos(id,channel_id,topic,mode,duration_sec,aspect,script,plan_json,research_json,metadata_json,compliance_json,status,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)")
    .run(id, ch.id, topic, script ? "SCRIPT" : "TOPIC", duration, aspect, plan.script, JSON.stringify(plan.scenes), JSON.stringify(plan.research),
      JSON.stringify(plan.metadata), JSON.stringify(report), "PLANNED", now());
  audit(user.id, ch.id, "video.plan", id);
  redirect(`/channels/${ch.id}/videos/${id}`);
}
export async function verifyPolicy(id: string) {
  const user = await requireUser();
  db().prepare("UPDATE policies SET last_verified=? WHERE id=?").run(now(), id);
  audit(user.id, null, "policy.verified", id);
  revalidatePath("/policies");
}
export async function currentUser() { return getUser(); }
