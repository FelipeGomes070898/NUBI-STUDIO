"use server";
import fs from "node:fs";
import path from "node:path";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { audit, db, now, syncOwner } from "@/lib/db";
import { hashPassword, uid, verifyPassword } from "@/lib/crypto";
import { createSession, destroySession, ownedChannel, requireUser } from "@/lib/auth";
import { generateChannelPackage, generateSyllabus, PRESETS, type Identity, type Metadata } from "@/lib/ai-tasks";
import { createCharacter, deleteCharacter, getCharacter } from "@/lib/characters";
import { startSceneClip, retrySceneClip } from "@/lib/scene";
import { AppError, toView, notConfigured, httpJson, type ErrView } from "@/lib/errors";
import { errQuery } from "@/lib/flash";
import { authUrl, disconnect, fetchStats, getAccount, newState, saveCreds, verifyAccount, applyChannelSettings, applyBanner } from "@/lib/youtube";
import { saveProvider, removeProvider, resolve, setModels, type Kind } from "@/lib/providers/registry";
import { apiUrl } from "@/lib/providers/url";
import { testLLM } from "@/lib/providers/llm";
import { testImage, generateImage } from "@/lib/providers/image";
import { testVoice } from "@/lib/providers/voice";
import { testVideo } from "@/lib/providers/video";
import { startRenderJob, type VideoOptions } from "@/lib/pipeline";
import { startPublish, retryPublish, syncPosts, reschedule } from "@/lib/upload";
import { workDir, registerAsset, assetFile } from "@/lib/storage";
import { ffmpeg } from "@/lib/render";
import { makeThumbnails } from "@/lib/thumbs";

export type FormState = { error?: string; details?: ErrView } | undefined;
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const fail = (e: unknown, what: string, integration: string, userId?: string, channelId?: string): FormState => { const d = toView(e, { what, integration, userId, channelId }); return { error: `${d.what}: ${d.why}`, details: d }; };
const back = (p: string, v?: ErrView, ok?: string): never => redirect(`${p}${p.includes("?") ? "&" : "?"}${v ? errQuery(v) : `ok=${encodeURIComponent(ok ?? "ok")}`}`);

// ---------- conta ----------
export async function register(_: FormState, f: FormData): Promise<FormState> {
  const email = str(f, "email").toLowerCase(), pw = str(f, "password");
  if (!/^\S+@\S+\.\S+$/.test(email)) return { error: "E-mail inválido." };
  if (pw.length < 10) return { error: "Senha precisa ter ao menos 10 caracteres." };
  if (db().prepare("SELECT 1 FROM users WHERE email=?").get(email)) return { error: "E-mail já cadastrado." };
  const id = uid();
  db().prepare("INSERT INTO users(id,email,password_hash,created_at) VALUES(?,?,?,?)").run(id, email, hashPassword(pw), now());
  syncOwner(); // se o e-mail for o OWNER_EMAIL, esta conta vira proprietária
  await createSession(id); audit(id, null, "register");
  redirect("/");
}
export async function login(_: FormState, f: FormData): Promise<FormState> {
  const email = str(f, "email").toLowerCase();
  const u = db().prepare("SELECT id,password_hash,status FROM users WHERE email=?").get(email) as { id: string; password_hash: string; status: string } | undefined;
  if (!u || !verifyPassword(str(f, "password"), u.password_hash)) return { error: "E-mail ou senha incorretos." };
  if (u.status !== "active") { audit(u.id, null, "login.blocked", "conta suspensa"); return { error: "Conta suspensa. Fale com o administrador da plataforma." }; }
  await createSession(u.id); audit(u.id, null, "login");
  redirect("/");
}
export async function logout() { await destroySession(); redirect("/login"); }

// ---------- projetos de canal ----------
export async function createChannel(_: FormState, f: FormData): Promise<FormState> {
  const user = await requireUser();
  const niche = str(f, "niche"), language = str(f, "language") || "pt-BR";
  if (niche.length < 5) return { error: "Descreva o nicho com mais detalhes." };
  const id = uid();
  db().prepare("INSERT INTO channels(id,user_id,niche,language,created_at) VALUES(?,?,?,?,?)").run(id, user.id, niche, language, now());
  audit(user.id, id, "channel.create", niche);
  let ev: ErrView | undefined;
  if (resolve("ai", user.id)) {
    try { await saveIdentity(user.id, id, niche, language); } catch (e) { ev = toView(e, { what: "Gerar identidade do canal", integration: "IA", userId: user.id, channelId: id }); }
  }
  redirect(`/channels/${id}${ev ? `?${errQuery(ev)}` : ""}`);
}
async function saveIdentity(userId: string, id: string, niche: string, language: string) {
  const r = await generateChannelPackage({ userId, channelId: id }, niche, language);
  db().prepare("UPDATE channels SET name=?, identity_json=?, strategy_json=?, ideas_json=? WHERE id=?").run(r.identity.chosenName, JSON.stringify(r.identity), JSON.stringify(r.strategy), JSON.stringify(r.ideas), id);
}
export async function regenerateIdentity(channelId: string) {
  const user = await requireUser(); const ch = ownedChannel(user.id, channelId); if (!ch) redirect("/channels");
  try { await saveIdentity(user.id, ch.id, ch.niche, ch.language); } catch (e) { back(`/channels/${channelId}`, toView(e, { what: "Gerar identidade do canal", integration: "IA", userId: user.id, channelId })); }
  revalidatePath(`/channels/${channelId}`);
}
export async function generateBrandAsset(channelId: string, kind: "logo" | "banner") {
  const user = await requireUser(); const ch = ownedChannel(user.id, channelId); if (!ch) redirect("/channels");
  try {
    const idn: Identity | null = ch.identity_json ? JSON.parse(ch.identity_json) : null;
    if (!idn) throw notConfigured("IA", "Gerar logo/banner", ["identidade do canal"], "Gere a identidade do canal primeiro.");
    const dir = workDir(user.id, `brand-${ch.id}`);
    const raw = path.join(dir, `${kind}_raw_${Date.now()}.png`);
    const brief = kind === "logo" ? idn.visual.logoBrief : idn.visual.bannerBrief;
    const r = await generateImage({ userId: user.id, channelId: ch.id, prompt: `${kind === "logo" ? "Channel logo, centered emblem, simple, high contrast, no text" : "YouTube channel banner artwork, wide, important content in the center safe area, no text"}: ${brief}. Palette: ${idn.visual.palette.join(", ")}. Style: ${idn.visual.style}.`, orientation: kind === "logo" ? "square" : "landscape", out: raw, requireAI: true });
    const out = path.join(dir, `${kind}_${Date.now()}.${kind === "logo" ? "png" : "jpg"}`);
    await ffmpeg(kind === "logo" ? ["-i", raw, "-vf", "scale=800:800:force_original_aspect_ratio=increase,crop=800:800", "-frames:v", "1", out]
      : ["-i", raw, "-vf", "scale=2560:1440:force_original_aspect_ratio=increase,crop=2560:1440", "-q:v", "3", "-frames:v", "1", out]);
    fs.rmSync(raw, { force: true });
    registerAsset({ userId: user.id, channelId: ch.id, kind, file: out, source: `ai:${r.model}`, meta: { brief } });
  } catch (e) { back(`/channels/${channelId}`, toView(e, { what: `Gerar ${kind === "logo" ? "logo" : "banner"}`, integration: "Imagem", userId: user.id, channelId })); }
  back(`/channels/${channelId}`, undefined, `${kind} gerado`);
}
export async function toggleChecklist(channelId: string, item: string) {
  const user = await requireUser(); const ch = ownedChannel(user.id, channelId); if (!ch) return;
  const c = JSON.parse(ch.checklist_json); c[item] = !c[item];
  db().prepare("UPDATE channels SET checklist_json=? WHERE id=?").run(JSON.stringify(c), ch.id);
  revalidatePath(`/channels/${ch.id}`);
}
export async function deleteChannel(channelId: string) {
  const user = await requireUser(); if (!ownedChannel(user.id, channelId)) return;
  db().prepare("DELETE FROM channels WHERE id=?").run(channelId); audit(user.id, channelId, "channel.delete");
  redirect("/channels");
}

// ---------- Google / YouTube ----------
export async function saveGoogleCreds(f: FormData) {
  const user = await requireUser();
  try {
    if (!str(f, "clientId")) throw new AppError({ what: "Salvar credenciais Google", why: "Client ID vazio.", integration: "Google OAuth", fix: "Cole o Client ID do Google Cloud.", retryable: false });
    saveCreds(user.id, str(f, "clientId"), str(f, "clientSecret"), str(f, "redirectUri"));
  } catch (e) { back("/settings/google", toView(e, { what: "Salvar credenciais Google", integration: "Google OAuth", userId: user.id })); }
  back("/settings/google", undefined, "Credenciais salvas (secret criptografado no servidor)");
}
export async function connectYouTube(channelId: string) {
  const user = await requireUser(); if (!ownedChannel(user.id, channelId)) redirect("/channels");
  const state = newState();
  let url: string;
  try { url = authUrl(user.id, state); } catch (e) { return back(`/channels/${channelId}`, toView(e, { what: "Conectar conta Google", integration: "Google OAuth", userId: user.id, channelId })); }
  (await cookies()).set("yt_oauth", `${state}.${channelId}`, { httpOnly: true, sameSite: "lax", maxAge: 600, path: "/", secure: process.env.NODE_ENV === "production" });
  redirect(url);
}
export async function disconnectYouTube(channelId: string) {
  const user = await requireUser(); const ch = ownedChannel(user.id, channelId); if (!ch) redirect("/channels");
  const a = getAccount(ch.youtube_account_id, user.id); if (a) { await disconnect(a); audit(user.id, channelId, "youtube.disconnect"); }
  back(`/channels/${channelId}`, undefined, "Conta desconectada e acesso revogado");
}
export async function verifyYouTube(channelId: string) {
  const user = await requireUser(); const ch = ownedChannel(user.id, channelId); if (!ch) redirect("/channels");
  try { const a = getAccount(ch.youtube_account_id, user.id); if (!a) throw new AppError({ what: "Verificar conexão", why: "Projeto sem conta conectada.", integration: "Google OAuth", fix: "Conecte a conta.", retryable: false }); await verifyAccount(a); }
  catch (e) { back(`/channels/${channelId}`, toView(e, { what: "Verificar conexão com o YouTube", integration: "YouTube API", userId: user.id, channelId })); }
  back(`/channels/${channelId}`, undefined, "Conexão verificada via channels.list");
}
export async function applySettingsAction(channelId: string) {
  const user = await requireUser(); const ch = ownedChannel(user.id, channelId); if (!ch) redirect("/channels");
  try {
    const a = getAccount(ch.youtube_account_id, user.id); if (!a) throw new AppError({ what: "Aplicar configurações", why: "Canal do YouTube não conectado.", integration: "Google OAuth", fix: "Conecte a conta.", retryable: false });
    const idn: Identity | null = ch.identity_json ? JSON.parse(ch.identity_json) : null;
    const fields = await applyChannelSettings(a, { description: idn?.description, keywords: idn?.keywords, language: ch.language });
    const banner = db().prepare("SELECT id FROM media_assets WHERE channel_id=? AND kind='banner' ORDER BY created_at DESC LIMIT 1").get(ch.id) as { id: string } | undefined;
    if (banner) await applyBanner(a, assetFile(banner.id));
    back(`/channels/${channelId}`, undefined, `Aplicado via API: ${fields.join(", ")}${banner ? " + banner" : ""}. Foto de perfil: só no YouTube Studio.`);
  } catch (e) { if (e instanceof Error && e.message === "NEXT_REDIRECT") throw e; back(`/channels/${channelId}`, toView(e, { what: "Aplicar configurações do canal", integration: "YouTube API", userId: user.id, channelId })); }
}
export async function refreshStats(channelId: string) {
  const user = await requireUser(); const ch = ownedChannel(user.id, channelId); if (!ch) return;
  try {
    const a = getAccount(ch.youtube_account_id, user.id); if (!a) throw new AppError({ what: "Atualizar métricas", why: "Canal não conectado.", integration: "Google OAuth", fix: "Conecte a conta.", retryable: false });
    const s = await fetchStats(a);
    db().prepare("UPDATE channels SET yt_stats_json=? WHERE id=?").run(JSON.stringify(s), ch.id);
    db().prepare("INSERT INTO analytics_snapshots(channel_id,taken_at,data_json) VALUES(?,?,?)").run(ch.id, now(), JSON.stringify(s));
  } catch (e) { back(`/channels/${channelId}/monetization`, toView(e, { what: "Atualizar métricas do YouTube", integration: "YouTube API", userId: user.id, channelId })); }
  revalidatePath(`/channels/${channelId}/monetization`);
}
export async function setManual(channelId: string, key: string, value: number) {
  const user = await requireUser(); if (!ownedChannel(user.id, channelId)) return;
  db().prepare("INSERT INTO ypp_manual(channel_id,key,value) VALUES(?,?,?) ON CONFLICT(channel_id,key) DO UPDATE SET value=excluded.value").run(channelId, key, value);
  revalidatePath(`/channels/${channelId}/monetization`);
}
export async function setManualForm(f: FormData) { await setManual(str(f, "channelId"), str(f, "key"), Math.max(0, Number(str(f, "value")) || 0)); }

// ---------- provedores ----------
export async function saveProviderForm(f: FormData) {
  const user = await requireUser(); const kind = str(f, "kind") as Kind;
  try { saveProvider(kind, user.id, { provider: str(f, "provider"), apiKey: str(f, "apiKey"), model: str(f, "model"), baseUrl: str(f, "baseUrl"), name: str(f, "name"), i2vModel: f.has("i2vModel") ? str(f, "i2vModel") : undefined, makeDefault: f.get("makeDefault") === "on" }); }
  catch (e) { back("/settings/providers", toView(e, { what: "Salvar provedor", integration: "Provedores", userId: user.id })); }
  back("/settings/providers", undefined, "Provedor salvo (chave criptografada). Use Testar conexão.");
}
/** Lista os modelos que o gateway oferece (GET {base}/models) e guarda para sugestão. */
export async function syncModelsForm(f: FormData) {
  const user = await requireUser(); const kind = str(f, "kind") as Kind, p = str(f, "provider");
  let n = 0;
  try {
    const r = resolve(kind, user.id, p, true);
    if (!r || r.id !== p || !r.baseUrl || !r.apiKey) throw notConfigured("Gateway", "Listar modelos", ["URL base", "chave de API"], "Salve nome, URL base, modelo e chave primeiro.");
    const j = await httpJson<{ data?: { id: string }[] }>(apiUrl(r.baseUrl, "/models"), { headers: { authorization: `Bearer ${r.apiKey}` }, timeoutMs: 30_000 }, { what: "Listar modelos", integration: `Gateway ${r.label}` });
    const ids = (j.data ?? []).map((m) => m.id).filter(Boolean);
    if (!ids.length) throw new AppError({ what: "Listar modelos", why: "O gateway respondeu, mas sem lista de modelos (/models).", integration: `Gateway ${r.label}`, fix: "Digite o ID do modelo manualmente conforme a documentação do gateway.", retryable: false });
    setModels(kind, user.id, p, ids); n = ids.length;
  } catch (e) { if (e instanceof Error && e.message === "NEXT_REDIRECT") throw e; back("/settings/providers", toView(e, { what: "Listar modelos", integration: `Provedor ${p}`, userId: user.id })); }
  back("/settings/providers", undefined, `${n} modelos encontrados. Escolha na lista do campo Modelo.`);
}
export async function removeProviderForm(f: FormData) {
  const user = await requireUser(); removeProvider(str(f, "kind") as Kind, user.id, str(f, "provider"));
  back("/settings/providers", undefined, "Provedor removido");
}
export async function testProviderForm(f: FormData) {
  const user = await requireUser(); const kind = str(f, "kind") as Kind, p = str(f, "provider");
  try {
    const r = kind === "ai" ? await testLLM(user.id, p) : kind === "image" ? await testImage(user.id, p) : kind === "voice" ? await testVoice(user.id, p) : await testVideo(user.id, p);
    back("/settings/providers", undefined, `Conexão OK (${p}) — ${JSON.stringify(r)}`);
  } catch (e) { if (e instanceof Error && e.message === "NEXT_REDIRECT") throw e; back("/settings/providers", toView(e, { what: `Testar provedor ${p}`, integration: `Provedor ${p}`, userId: user.id })); }
}

// ---------- vídeos ----------
export async function createVideo(_: FormState, f: FormData): Promise<FormState> {
  const user = await requireUser();
  const ch = ownedChannel(user.id, str(f, "channelId")); if (!ch) return { error: "Canal não encontrado." };
  const topic = str(f, "topic"), script = str(f, "script");
  if (topic.length < 3) return { error: "Informe o tema do vídeo." };
  const aspect = (["16:9", "9:16", "1:1"].includes(str(f, "aspect")) ? str(f, "aspect") : "16:9") as VideoOptions["aspect"];
  const dur = Math.max(10, Math.min(3600, Number(str(f, "duration")) || 60));
  const o: VideoOptions = { language: str(f, "language") || ch.language, aspect, fps: ([24, 30, 60].includes(Number(str(f, "fps"))) ? Number(str(f, "fps")) : 30) as 24 | 30 | 60, durationSec: dur,
    visualStyle: str(f, "style") || "Cinematográfico", voiceProvider: str(f, "voiceProvider") || undefined, voice: str(f, "voice") || "m1", speed: Math.min(1.5, Math.max(0.7, Number(str(f, "speed")) || 1)),
    voiceStyle: str(f, "voiceStyle") || "documentário", subtitles: f.get("subtitles") === "on", music: f.get("music") === "on" ? "ambient" : "none", sfx: f.get("sfx") === "on", imageProvider: str(f, "imageProvider") || undefined,
    aiClips: Math.max(0, Math.min(12, Math.floor(Number(str(f, "aiClips")) || 0))), clipResolution: (["480P", "720P", "1080P"].includes(str(f, "clipResolution")) ? str(f, "clipResolution") : "480P") as "480P" | "720P" | "1080P", videoProvider: str(f, "videoProvider") || undefined,
    preset: Object.keys(PRESETS).includes(str(f, "preset")) ? str(f, "preset") : "documentary" };
  const chr = getCharacter(user.id, str(f, "characterId"));
  if (str(f, "characterId") && !chr) return { error: "Personagem não encontrado." };
  if (chr) { o.characterId = chr.id; if (chr.voice) { o.voice = chr.voice; if (chr.voice_provider) o.voiceProvider = chr.voice_provider; if (chr.voice_style) o.voiceStyle = chr.voice_style; if (chr.speed) o.speed = chr.speed; } }
  if ((o.aiClips ?? 0) > 0 && !resolve("video", user.id, o.videoProvider, true)) return fail(notConfigured("Vídeo por IA", "Gerar clipes de vídeo", ["provedor de vídeo"], "Configure em Configurações → Provedores de IA → Vídeo generativo, ou deixe \"Clipes de vídeo por IA\" em 0."), "Gerar vídeo", "Vídeo por IA", user.id, ch.id);
  if (!script && !resolve("ai", user.id)) return fail(notConfigured("IA", "Escrever o roteiro", ["ANTHROPIC_API_KEY ou OPENAI_API_KEY"], "Configure um provedor em Configurações → Provedores de IA, ou cole um roteiro próprio para renderizar sem IA."), "Gerar vídeo por tema", "IA", user.id, ch.id);
  const id = uid();
  db().prepare("INSERT INTO videos(id,channel_id,topic,mode,duration_sec,aspect,script,options_json,status,stage,created_at) VALUES(?,?,?,?,?,?,?,?,'QUEUED','researching',?)")
    .run(id, ch.id, topic, script ? "SCRIPT" : "TOPIC", dur, aspect, script || null, JSON.stringify(o), now());
  startRenderJob(id); audit(user.id, ch.id, "video.create", id);
  redirect(`/channels/${ch.id}/videos/${id}`);
}
function ownedVideo(userId: string, videoId: string) {
  return db().prepare("SELECT v.*, c.user_id FROM videos v JOIN channels c ON c.id=v.channel_id WHERE v.id=? AND c.user_id=?").get(videoId, userId) as (Record<string, string> & { channel_id: string }) | undefined;
}
export async function retryVideo(videoId: string) {
  const user = await requireUser(); const v = ownedVideo(user.id, videoId); if (!v) return;
  startRenderJob(videoId); revalidatePath(`/channels/${v.channel_id}/videos/${videoId}`);
}
export async function updateMetadata(f: FormData) {
  const user = await requireUser(); const v = ownedVideo(user.id, str(f, "videoId")); if (!v) return;
  const m = JSON.parse(v.metadata_json) as Metadata;
  const list = (k: string) => str(f, k).split(/[,\n]/).map((x) => x.trim()).filter(Boolean);
  Object.assign(m, { title: str(f, "title").slice(0, 100), description: str(f, "description"), tags: list("tags"), hashtags: str(f, "hashtags").split(/\s+/).filter(Boolean), category: str(f, "category") || "27", madeForKids: f.get("madeForKids") === "on", thumbnailText: str(f, "thumbnailText") });
  m.chapters = str(f, "chapters").split("\n").map((l) => l.trim().match(/^(\d{1,2}:\d{2}(?::\d{2})?)\s+(.+)$/)).filter(Boolean).map((x) => ({ t: x![1], title: x![2] }));
  db().prepare("UPDATE videos SET metadata_json=? WHERE id=?").run(JSON.stringify(m), v.id);
  audit(user.id, v.channel_id, "metadata.edit", v.id);
  back(`/channels/${v.channel_id}/videos/${v.id}`, undefined, "Metadados salvos");
}
export async function selectThumbnail(videoId: string, thumbId: string) {
  const user = await requireUser(); const v = ownedVideo(user.id, videoId); if (!v) return;
  db().prepare("UPDATE thumbnails SET selected=0 WHERE video_id=?").run(videoId);
  db().prepare("UPDATE thumbnails SET selected=1 WHERE id=? AND video_id=?").run(thumbId, videoId);
  revalidatePath(`/channels/${v.channel_id}/videos/${videoId}`);
}
export async function regenerateThumbs(f: FormData) {
  const user = await requireUser(); const v = ownedVideo(user.id, str(f, "videoId")); if (!v) return;
  const ctxp = `/channels/${v.channel_id}/videos/${v.id}`;
  try {
    const text = str(f, "text") || (JSON.parse(v.metadata_json) as Metadata).thumbnailText;
    const sc = db().prepare("SELECT image_asset_id FROM scenes WHERE video_id=? ORDER BY n LIMIT 1").get(v.id) as { image_asset_id: string };
    const ch = ownedChannel(user.id, v.channel_id)!; const idn: Identity | null = ch.identity_json ? JSON.parse(ch.identity_json) : null;
    const files = await makeThumbnails({ dir: workDir(user.id, v.id), bg: assetFile(sc.image_asset_id), text, accent: idn?.visual.palette?.[2] ?? "#22d3ee" });
    db().prepare("DELETE FROM thumbnails WHERE video_id=?").run(v.id);
    files.forEach((fl, i) => { const aid = registerAsset({ userId: user.id, channelId: v.channel_id, videoId: v.id, kind: "thumbnail", file: fl, source: "ffmpeg", meta: { variant: i + 1 } });
      db().prepare("INSERT INTO thumbnails(id,video_id,asset_id,variant,selected,created_at) VALUES(?,?,?,?,?,?)").run(uid(), v.id, aid, i + 1, i === 0 ? 1 : 0, now()); });
  } catch (e) { back(ctxp, toView(e, { what: "Regenerar miniaturas", integration: "FFmpeg", userId: user.id })); }
  back(ctxp, undefined, "Miniaturas regeneradas");
}
export async function publishVideo(f: FormData) {
  const user = await requireUser(); const v = ownedVideo(user.id, str(f, "videoId")); if (!v) return;
  const p = `/channels/${v.channel_id}/videos/${v.id}`;
  const m = JSON.parse(v.metadata_json) as Metadata;
  const at = str(f, "publishAt");
  try {
    await startPublish(user.id, v.id, { mode: str(f, "mode") as "now", publishAt: at ? new Date(at).toISOString() : undefined, title: m.title, description: m.description + (m.hashtags.length ? `\n\n${m.hashtags.join(" ")}` : ""),
      tags: m.tags, categoryId: m.category || "27", language: (JSON.parse(v.options_json) as VideoOptions).language, madeForKids: m.madeForKids, synthetic: f.get("synthetic") === "on", confirm: f.get("confirm") === "on" });
  } catch (e) { back(p, toView(e, { what: "Publicar no YouTube", integration: "YouTube API", userId: user.id, channelId: v.channel_id })); }
  back(p, undefined, "Upload iniciado: acompanhe o progresso abaixo");
}
export async function retryPublishAction(f: FormData) {
  const user = await requireUser(); const v = ownedVideo(user.id, str(f, "videoId")); if (!v) return;
  retryPublish(user.id, str(f, "jobId")); revalidatePath(`/channels/${v.channel_id}/videos/${v.id}`);
}
export async function syncCalendar() {
  const user = await requireUser();
  const r = await syncPosts(user.id);
  if (r.errors.length) back("/calendar", { what: "Sincronizar com o YouTube", why: r.errors.join(" | "), integration: "YouTube API", fix: "Reconecte a conta ou tente novamente.", retryable: true });
  back("/calendar", undefined, `${r.synced} vídeo(s) sincronizado(s) com o YouTube`);
}
export async function rescheduleAction(f: FormData) {
  const user = await requireUser(); const at = str(f, "publishAt"); const cancel = f.get("cancel") === "1";
  try { await reschedule(user.id, str(f, "videoId"), cancel ? null : new Date(at).toISOString()); }
  catch (e) { back("/calendar", toView(e, { what: cancel ? "Cancelar agendamento" : "Reagendar", integration: "YouTube API", userId: user.id })); }
  back("/calendar", undefined, cancel ? "Agendamento cancelado (vídeo permanece privado no YouTube)" : "Reagendado");
}
export async function verifyPolicy(id: string) {
  const user = await requireUser(); db().prepare("UPDATE policies SET last_verified=? WHERE id=?").run(now(), id);
  audit(user.id, null, "policy.verified", id); revalidatePath("/policies");
}

// ---------- personagens, cenas e cursos ----------
export async function createCharacterAction(_: FormState, f: FormData): Promise<FormState> {
  const user = await requireUser();
  const file = f.get("image");
  try {
    if (!(file instanceof File) || !file.size) return { error: "Envie a imagem de referência." };
    await createCharacter(user.id, { name: str(f, "name"), description: str(f, "description"), wardrobe: str(f, "wardrobe"), image: Buffer.from(await file.arrayBuffer()), consent: f.get("consent") === "on",
      voiceProvider: str(f, "voiceProvider") || undefined, voice: str(f, "voice") || undefined, voiceStyle: str(f, "voiceStyle") || undefined, speed: Number(str(f, "speed")) || undefined });
  } catch (e) { return fail(e, "Salvar personagem", "Personagens", user.id); }
  redirect("/characters?ok=" + encodeURIComponent("Personagem salvo."));
}
export async function deleteCharacterAction(f: FormData) { const user = await requireUser(); deleteCharacter(user.id, str(f, "id")); back("/characters", undefined, "Personagem removido."); }
export async function createSceneAction(_: FormState, f: FormData): Promise<FormState> {
  const user = await requireUser(); let id: string;
  try { id = startSceneClip(user.id, { characterId: str(f, "characterId") || null, prompt: str(f, "prompt"), aspect: str(f, "aspect"), durationSec: Number(str(f, "duration")) || 10, resolution: str(f, "resolution") || "480P", provider: str(f, "videoProvider") || null }); }
  catch (e) { return fail(e, "Gerar cena", "Cena com personagem", user.id); }
  redirect(`/scene/${id}`);
}
export async function retrySceneAction(f: FormData) { const user = await requireUser(); const id = str(f, "id"); retrySceneClip(user.id, id); redirect(`/scene/${id}`); }
export async function createCourseAction(_: FormState, f: FormData): Promise<FormState> {
  const user = await requireUser();
  const ch = ownedChannel(user.id, str(f, "channelId")); if (!ch) return { error: "Escolha um canal (crie um em “Criar novo canal”)." };
  const topic = str(f, "topic"); if (topic.length < 5) return { error: "Descreva o tema do curso." };
  if (!resolve("ai", user.id)) return fail(notConfigured("IA", "Montar a estrutura do curso", ["provedor de IA de texto"], "Configure em Configurações → Provedores de IA."), "Criar curso", "IA", user.id, ch.id);
  const lessons = Math.max(2, Math.min(30, Math.floor(Number(str(f, "lessons")) || 6))), minutes = Math.max(1, Math.min(60, Math.floor(Number(str(f, "minutes")) || 5)));
  let id: string;
  try {
    const sy = await generateSyllabus({ userId: user.id, channelId: ch.id }, { topic, audience: str(f, "audience") || "iniciantes", language: ch.language, lessons, minutesPerLesson: minutes });
    id = uid(); db().prepare("INSERT INTO courses(id,user_id,channel_id,title,json,created_at) VALUES(?,?,?,?,?,?)").run(id, user.id, ch.id, sy.title.slice(0, 150), JSON.stringify({ ...sy, minutes }), now());
  } catch (e) { return fail(e, "Criar estrutura do curso", "IA", user.id, ch.id); }
  redirect(`/courses/${id}`);
}
