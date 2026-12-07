import fs from "node:fs";
import { db, now, logSystem, audit } from "./db";
import { uid } from "./crypto";
import { AppError, toView, httpError } from "./errors";
import { EP, ytFetch, ytJson, verifyAccount, getAccount, type Account } from "./youtube";
import { assetFile } from "./storage";

export const CHUNK = Number(process.env.UPLOAD_CHUNK_BYTES ?? 8 * 1024 * 1024); // múltiplo de 256 KiB, exigido pela API de upload resumável
export type PublishOpts = {
  mode: "now" | "private" | "unlisted" | "schedule"; publishAt?: string; title: string; description: string; tags: string[]; categoryId: string; language: string;
  madeForKids: boolean; synthetic: boolean; confirm: boolean;
};
type VideoRow = { id: string; channel_id: string; final_asset_id: string | null; metadata_json: string | null; compliance_json: string | null; status: string };
type G = { __pubq?: Promise<void> };
const g = globalThis as unknown as G;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const sleepMs = (n: number) => (process.env.UPLOAD_RETRY_BASE_MS ? Number(process.env.UPLOAD_RETRY_BASE_MS) : 1000) * n;

export function upsertPost(videoId: string, channelId: string, patch: Partial<{ publish_at: string | null; status: string; yt_video_id: string | null; privacy_actual: string | null; upload_status: string | null; last_error: string | null; last_synced_at: string | null }>) {
  const ex = db().prepare("SELECT id FROM scheduled_posts WHERE video_id=?").get(videoId);
  if (!ex) db().prepare("INSERT INTO scheduled_posts(id,video_id,channel_id,status) VALUES(?,?,?, 'DRAFT')").run(uid(), videoId, channelId);
  for (const [k, v] of Object.entries(patch)) db().prepare(`UPDATE scheduled_posts SET ${k}=? WHERE video_id=?`).run(v as string | null, videoId);
  if (patch.status) db().prepare("UPDATE videos SET status=? WHERE id=?").run(patch.status === "PUBLISHED" ? "PUBLISHED" : patch.status === "SCHEDULED" ? "SCHEDULED" : patch.status === "FAILED" ? "UPLOAD_FAILED" : patch.status, videoId);
}

/** Valida tudo e enfileira o upload. Só roda por ação explícita do usuário (confirm=true). */
export async function startPublish(userId: string, videoId: string, o: PublishOpts): Promise<string> {
  const v = db().prepare("SELECT v.*, c.user_id FROM videos v JOIN channels c ON c.id=v.channel_id WHERE v.id=? AND c.user_id=?").get(videoId, userId) as (VideoRow & { user_id: string }) | undefined;
  if (!v) throw new AppError({ what: "Publicar", why: "Vídeo não encontrado.", integration: "app", fix: "Atualize a página.", retryable: false });
  const fail = (why: string, fix: string, integration = "Publicação") => { throw new AppError({ what: "Publicar no YouTube", why, integration, fix, retryable: false }); };
  if (!o.confirm) fail("Publicação não autorizada.", "Marque a confirmação explícita para enviar ao YouTube.");
  if (!v.final_asset_id) fail("O vídeo ainda não foi renderizado.", "Conclua a produção do MP4 antes de publicar.");
  const gv = db().prepare("SELECT validation_json FROM generated_videos WHERE video_id=?").get(videoId) as { validation_json: string } | undefined;
  if (!gv || !JSON.parse(gv.validation_json).ok) fail("O MP4 não passou na validação.", "Renderize novamente.");
  const rep = v.compliance_json ? JSON.parse(v.compliance_json) : null;
  if (rep?.status === "BLOCKED") fail("O relatório de conformidade está BLOQUEADO.", "Resolva os itens bloqueantes (veja o relatório) e gere o vídeo de novo.", "Conformidade");
  const ch = db().prepare("SELECT youtube_account_id FROM channels WHERE id=?").get(v.channel_id) as { youtube_account_id: string | null };
  const acc = getAccount(ch.youtube_account_id, userId);
  if (!acc) fail("Este projeto não está conectado a um canal do YouTube.", "Conecte o canal na página do projeto.", "Google OAuth");
  if (acc!.status === "revoked") fail("O acesso do Google foi revogado/expirou.", "Reconecte a conta na página do projeto.", "Google OAuth");
  if (!o.title.trim() || o.title.length > 100) fail("Título vazio ou acima de 100 caracteres.", "Edite o título.");
  if (o.description.length > 5000) fail("Descrição acima de 5000 caracteres.", "Reduza a descrição.");
  let publishAt: string | null = null;
  if (o.mode === "schedule") {
    const t = new Date(o.publishAt ?? "").getTime();
    if (!Number.isFinite(t) || t < Date.now() + 5 * 60_000) fail("Data de agendamento inválida: precisa ser futura (≥ 5 minutos).", "Escolha uma data/hora futura.");
    publishAt = new Date(t).toISOString();
  }
  await verifyAccount(acc!); // chamada real: confirma credenciais e canal antes de gastar banda
  const privacy = o.mode === "now" ? "public" : o.mode === "unlisted" ? "unlisted" : "private";
  const jobId = uid(); const size = fs.statSync(assetFile(v.final_asset_id!)).size;
  db().prepare("INSERT INTO publishing_jobs(id,video_id,user_id,account_id,status,stage,privacy,publish_at,total_bytes,options_json,created_at,updated_at) VALUES(?,?,?,?,'queued','queued',?,?,?,?,?,?)")
    .run(jobId, videoId, userId, acc!.id, privacy, publishAt, size, JSON.stringify(o), now(), now());
  upsertPost(videoId, v.channel_id, { publish_at: publishAt, status: "UPLOADING", last_error: null });
  db().prepare("UPDATE videos SET yt_privacy=? WHERE id=?").run(privacy, videoId);
  audit(userId, v.channel_id, "publish.start", `${videoId} ${o.mode}`);
  enqueue(jobId);
  return jobId;
}
export function enqueue(jobId: string) { g.__pubq = (g.__pubq ?? Promise.resolve()).then(() => runPublish(jobId)).catch(() => undefined); }

/** Retoma um job falho: continua o upload resumável de onde parou (consulta o offset ao Google). */
export function retryPublish(userId: string, jobId: string) {
  const j = db().prepare("SELECT * FROM publishing_jobs WHERE id=? AND user_id=?").get(jobId, userId) as { status: string } | undefined;
  if (!j || j.status === "running" || j.status === "done") return false;
  db().prepare("UPDATE publishing_jobs SET status='queued', error_json=NULL, updated_at=? WHERE id=?").run(now(), jobId);
  enqueue(jobId); return true;
}

type Job = { id: string; video_id: string; user_id: string; account_id: string; privacy: string; publish_at: string | null; total_bytes: number; upload_url: string | null; bytes_sent: number; yt_video_id: string | null; options_json: string; attempts: number };
const upd = (id: string, patch: Record<string, unknown>) => { for (const [k, v] of Object.entries({ ...patch, updated_at: now() })) db().prepare(`UPDATE publishing_jobs SET ${k}=? WHERE id=?`).run(v as string | number | null, id); };

async function initSession(a: Account, j: Job, o: PublishOpts): Promise<string> {
  const body = {
    snippet: { title: o.title, description: o.description, tags: o.tags, categoryId: o.categoryId || "27", defaultLanguage: o.language.split("-")[0], defaultAudioLanguage: o.language.split("-")[0] },
    status: { privacyStatus: j.privacy, ...(j.publish_at ? { publishAt: j.publish_at } : {}), selfDeclaredMadeForKids: o.madeForKids, containsSyntheticMedia: o.synthetic, embeddable: true, license: "youtube" },
  };
  const res = await ytFetch(a, `${EP.upload}/videos?uploadType=resumable&part=snippet,status`, { method: "POST",
    headers: { "content-type": "application/json; charset=UTF-8", "x-upload-content-length": String(j.total_bytes), "x-upload-content-type": "video/mp4" }, body: JSON.stringify(body) }, "Iniciar upload resumável");
  if (!res.ok) throw await httpError(res, { what: "Iniciar upload resumável (videos.insert)", integration: "YouTube API" });
  const loc = res.headers.get("location");
  if (!loc) throw new AppError({ what: "Iniciar upload", why: "A API não devolveu a URL de sessão.", integration: "YouTube API", fix: "Tente novamente.", retryable: true });
  return loc;
}
/** Pergunta ao servidor quantos bytes ele já recebeu (retomada). */
async function queryOffset(a: Account, url: string, total: number): Promise<{ offset: number; done?: { id: string } }> {
  const res = await ytFetch(a, url, { method: "PUT", headers: { "content-range": `bytes */${total}`, "content-length": "0" } }, "Consultar progresso do upload");
  if (res.status === 308) { const r = res.headers.get("range"); return { offset: r ? Number(r.split("-")[1]) + 1 : 0 }; }
  if (res.ok) { const j = (await res.json()) as { id?: string }; if (j.id) return { offset: total, done: { id: j.id } }; }
  if (res.status === 404 || res.status === 410) return { offset: -1 };
  throw await httpError(res, { what: "Consultar progresso do upload", integration: "YouTube API" });
}

export async function uploadResumable(a: Account, j: Job, o: PublishOpts, file: string): Promise<string> {
  const total = j.total_bytes; let url = j.upload_url; let offset = j.bytes_sent;
  const fd = fs.openSync(file, "r");
  try {
    if (!url) { url = await initSession(a, j, o); offset = 0; upd(j.id, { upload_url: url, bytes_sent: 0 }); }
    else { const q = await queryOffset(a, url, total); if (q.done) return q.done.id; if (q.offset < 0) { url = await initSession(a, j, o); offset = 0; upd(j.id, { upload_url: url, bytes_sent: 0 }); } else offset = q.offset; }
    let failures = 0;
    while (offset < total) {
      const end = Math.min(offset + CHUNK, total), len = end - offset, buf = Buffer.alloc(len);
      fs.readSync(fd, buf, 0, len, offset);
      try {
        const res = await ytFetch(a, url, { method: "PUT", headers: { "content-length": String(len), "content-range": `bytes ${offset}-${end - 1}/${total}`, "content-type": "video/mp4" }, body: buf }, "Enviar parte do vídeo");
        if (res.status === 308) { const r = res.headers.get("range"); offset = r ? Number(r.split("-")[1]) + 1 : offset; failures = 0; upd(j.id, { bytes_sent: offset, stage: "uploading" }); continue; }
        if (res.ok) { const jj = (await res.json()) as { id?: string }; upd(j.id, { bytes_sent: total }); if (!jj.id) throw new AppError({ what: "Upload", why: "Resposta final sem ID de vídeo.", integration: "YouTube API", fix: "Tente novamente.", retryable: true }); return jj.id; }
        if (res.status >= 500 || res.status === 429) throw new Error(`HTTP ${res.status}`);
        throw await httpError(res, { what: "Enviar parte do vídeo", integration: "YouTube API" });
      } catch (e) {
        if (e instanceof AppError && !e.view.retryable) throw e;
        if (++failures > 8) throw new AppError({ what: "Upload interrompido", why: `Falhas de rede/servidor repetidas (${e instanceof Error ? e.message : e}).`, integration: "YouTube API", fix: "Use Retomar upload: continua de onde parou.", retryable: true });
        logSystem("warn", "YouTube API", "upload", `falha no chunk @${offset}, retomando (${failures}/8)`, { userId: j.user_id });
        await sleep(sleepMs(2 ** Math.min(failures, 5)));
        const q = await queryOffset(a, url, total).catch(() => ({ offset } as { offset: number; done?: { id: string } }));
        if (q.done) return q.done.id;
        if (q.offset >= 0) offset = q.offset;
      }
    }
    const q = await queryOffset(a, url, total);
    if (q.done) return q.done.id;
    throw new AppError({ what: "Upload", why: "Todos os bytes enviados, mas o YouTube não confirmou o vídeo.", integration: "YouTube API", fix: "Use Retomar upload.", retryable: true });
  } finally { fs.closeSync(fd); }
}

type YtStatusItem = { id: string; status?: { privacyStatus?: string; uploadStatus?: string; publishAt?: string; failureReason?: string; rejectionReason?: string; selfDeclaredMadeForKids?: boolean; embeddable?: boolean; license?: string; publicStatsViewable?: boolean; containsSyntheticMedia?: boolean };
  processingDetails?: { processingStatus?: string; processingFailureReason?: string } };

async function runPublish(jobId: string) {
  const j = db().prepare("SELECT * FROM publishing_jobs WHERE id=?").get(jobId) as Job | undefined; if (!j) return;
  const v = db().prepare("SELECT channel_id, final_asset_id FROM videos WHERE id=?").get(j.video_id) as { channel_id: string; final_asset_id: string };
  const o = JSON.parse(j.options_json) as PublishOpts;
  upd(jobId, { status: "running", stage: "validating", attempts: j.attempts + 1 });
  try {
    const a = getAccount(j.account_id, j.user_id); if (!a) throw new AppError({ what: "Publicar", why: "Conta do YouTube desconectada.", integration: "Google OAuth", fix: "Reconecte a conta e tente novamente.", retryable: false });
    await verifyAccount(a);
    upd(jobId, { stage: "uploading" });
    const ytId = j.yt_video_id ?? await uploadResumable(a, j, o, assetFile(v.final_asset_id));
    upd(jobId, { yt_video_id: ytId, stage: "thumbnail" });
    let warn: string | null = null;
    const th = db().prepare("SELECT asset_id FROM thumbnails WHERE video_id=? AND selected=1").get(j.video_id) as { asset_id: string } | undefined;
    if (th) {
      try {
        const res = await ytFetch(a, `${EP.upload}/thumbnails/set?videoId=${ytId}&uploadType=media`, { method: "POST", headers: { "content-type": "image/jpeg" }, body: fs.readFileSync(assetFile(th.asset_id)) }, "Enviar miniatura");
        if (!res.ok) { const e = await httpError(res, { what: "Enviar miniatura (thumbnails.set)", integration: "YouTube API" }); warn = `Miniatura não enviada: ${e.view.why}${/forbidden|403/.test(e.view.why) ? " (miniaturas personalizadas exigem canal verificado por telefone)" : ""}`; }
      } catch (e) { warn = `Miniatura não enviada: ${e instanceof Error ? e.message : e}`; }
    }
    upsertPost(j.video_id, v.channel_id, { yt_video_id: ytId, status: "PROCESSING" });
    upd(jobId, { stage: "processing" });
    // monitora processamento (até ~10 min) e só então confirma o estado real
    let item: YtStatusItem | undefined;
    const maxPolls = Number(process.env.PROCESS_POLLS ?? 60);
    for (let i = 0; i < maxPolls; i++) {
      const r = await ytJson<{ items?: YtStatusItem[] }>(a, `${EP.api}/videos?part=status,processingDetails&id=${ytId}`, {}, "Consultar processamento");
      item = r.items?.[0];
      if (!item) throw new AppError({ what: "Confirmar vídeo", why: "A API não encontra o vídeo enviado.", integration: "YouTube API", fix: "Verifique no YouTube Studio e tente retomar.", retryable: true });
      const us = item.status?.uploadStatus;
      if (us === "failed" || us === "rejected") throw new AppError({ what: "Processamento no YouTube", why: `uploadStatus=${us}: ${item.status?.failureReason ?? item.status?.rejectionReason ?? "sem motivo informado"}`, integration: "YouTube API", fix: "Corrija o motivo (ex.: duplicado, direitos) e envie novamente.", retryable: false });
      if (us === "processed" || item.processingDetails?.processingStatus === "succeeded") break;
      await sleep(sleepMs(10));
    }
    const actual = item?.status?.privacyStatus ?? "unknown";
    const restricted = j.privacy === "public" && actual !== "public";
    if (j.privacy === "public") db().prepare("UPDATE youtube_accounts SET public_publish=? WHERE id=?").run(restricted ? "restricted" : "allowed", a.id);
    const st = actual === "public" ? "PUBLISHED" : j.publish_at && item?.status?.publishAt ? "SCHEDULED" : actual === "unlisted" ? "UNLISTED" : "PRIVATE";
    const note = restricted ? "O YouTube manteve o vídeo PRIVADO: projetos de API não verificados têm uploads restritos a privado. Solicite a auditoria de API do YouTube; não há como contornar." : warn;
    upsertPost(j.video_id, v.channel_id, { status: st, privacy_actual: actual, upload_status: item?.status?.uploadStatus ?? null, last_synced_at: now(), last_error: note });
    db().prepare("UPDATE videos SET yt_video_id=?, yt_privacy=? WHERE id=?").run(ytId, actual, j.video_id);
    upd(jobId, { status: "done", stage: "done" });
    audit(j.user_id, v.channel_id, "publish.done", `${ytId} ${actual}`);
  } catch (e) {
    const view = toView(e, { what: "Publicar no YouTube", integration: "YouTube API", userId: j.user_id, channelId: v.channel_id });
    upd(jobId, { status: "failed", error_json: JSON.stringify(view) });
    upsertPost(j.video_id, v.channel_id, { status: "FAILED", last_error: `${view.what}: ${view.why}` });
  }
}

/** Sincroniza o banco com o estado real no YouTube (videos.list). */
export async function syncPosts(userId: string, channelId?: string) {
  const rows = db().prepare(`SELECT p.*, c.youtube_account_id FROM scheduled_posts p JOIN channels c ON c.id=p.channel_id WHERE c.user_id=? AND p.yt_video_id IS NOT NULL ${channelId ? "AND p.channel_id=?" : ""}`)
    .all(...(channelId ? [userId, channelId] : [userId])) as { video_id: string; channel_id: string; yt_video_id: string; youtube_account_id: string | null }[];
  const out = { synced: 0, errors: [] as string[] };
  const byAcc = new Map<string, typeof rows>();
  for (const r of rows) if (r.youtube_account_id) byAcc.set(r.youtube_account_id, [...(byAcc.get(r.youtube_account_id) ?? []), r]);
  for (const [accId, list] of byAcc) {
    const a = getAccount(accId, userId); if (!a) continue;
    try {
      for (let i = 0; i < list.length; i += 50) {
        const part = list.slice(i, i + 50);
        const r = await ytJson<{ items?: YtStatusItem[] }>(a, `${EP.api}/videos?part=status&id=${part.map((x) => x.yt_video_id).join(",")}`, {}, "Sincronizar status dos vídeos");
        for (const p of part) {
          const it = r.items?.find((x) => x.id === p.yt_video_id);
          if (!it) { upsertPost(p.video_id, p.channel_id, { status: "DELETED_ON_YOUTUBE", last_synced_at: now(), last_error: "Vídeo não existe mais no YouTube." }); out.synced++; continue; }
          const s = it.status ?? {}; const priv = s.privacyStatus ?? "unknown";
          const future = s.publishAt && new Date(s.publishAt).getTime() > Date.now();
          const st = s.uploadStatus === "failed" || s.uploadStatus === "rejected" ? "FAILED" : priv === "public" ? "PUBLISHED" : priv === "private" && future ? "SCHEDULED" : priv === "unlisted" ? "UNLISTED" : "PRIVATE";
          upsertPost(p.video_id, p.channel_id, { status: st, privacy_actual: priv, upload_status: s.uploadStatus ?? null, publish_at: s.publishAt ?? null, last_synced_at: now() });
          out.synced++;
        }
      }
    } catch (e) { out.errors.push(toView(e, { what: "Sincronizar com o YouTube", integration: "YouTube API", userId }).why); }
  }
  return out;
}

async function currentStatus(a: Account, ytId: string) {
  const r = await ytJson<{ items?: YtStatusItem[] }>(a, `${EP.api}/videos?part=status&id=${ytId}`, {}, "Ler status atual");
  const it = r.items?.[0]; if (!it) throw new AppError({ what: "Atualizar vídeo", why: "Vídeo não encontrado no YouTube.", integration: "YouTube API", fix: "Sincronize o calendário.", retryable: false });
  return it.status ?? {};
}
/** Reagenda (novo publishAt) ou cancela (volta para privado, sem data) um vídeo já enviado. */
export async function reschedule(userId: string, videoId: string, publishAtIso: string | null) {
  const p = db().prepare("SELECT p.*, c.youtube_account_id FROM scheduled_posts p JOIN channels c ON c.id=p.channel_id WHERE p.video_id=? AND c.user_id=?").get(videoId, userId) as { channel_id: string; yt_video_id: string | null; youtube_account_id: string | null } | undefined;
  if (!p) throw new AppError({ what: "Reagendar", why: "Publicação não encontrada.", integration: "app", fix: "Atualize a página.", retryable: false });
  if (!p.yt_video_id) throw new AppError({ what: "Reagendar", why: "O vídeo ainda não foi enviado ao YouTube.", integration: "app", fix: "Conclua ou retome o upload primeiro.", retryable: false });
  const a = getAccount(p.youtube_account_id, userId); if (!a) throw new AppError({ what: "Reagendar", why: "Conta desconectada.", integration: "Google OAuth", fix: "Reconecte a conta.", retryable: false });
  if (publishAtIso && new Date(publishAtIso).getTime() < Date.now() + 5 * 60_000) throw new AppError({ what: "Reagendar", why: "A data precisa ser futura (≥ 5 minutos).", integration: "app", fix: "Escolha outra data.", retryable: false });
  const cur = await currentStatus(a, p.yt_video_id);
  const status = { ...cur, privacyStatus: "private", publishAt: publishAtIso ?? undefined } as Record<string, unknown>;
  if (!publishAtIso) delete status.publishAt;
  delete status.uploadStatus; delete status.failureReason; delete status.rejectionReason;
  await ytJson(a, `${EP.api}/videos?part=status`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: p.yt_video_id, status }) }, "Atualizar agendamento (videos.update)");
  upsertPost(videoId, p.channel_id, { publish_at: publishAtIso, status: publishAtIso ? "SCHEDULED" : "PRIVATE", privacy_actual: "private", last_synced_at: now(), last_error: null });
  audit(userId, p.channel_id, publishAtIso ? "publish.reschedule" : "publish.cancel", videoId);
}
