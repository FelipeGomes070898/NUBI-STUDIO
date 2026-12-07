import crypto from "node:crypto";
import fs from "node:fs";
import { db, now, logSystem } from "./db";
import { decrypt, encrypt, uid } from "./crypto";
import { AppError, httpError, httpJson, notConfigured } from "./errors";

// Endpoints sobrescrevíveis (usados em testes com servidor local); em produção usam os oficiais do Google.
export const EP = {
  auth: process.env.GOOGLE_AUTH_URL ?? "https://accounts.google.com/o/oauth2/v2/auth",
  token: process.env.GOOGLE_TOKEN_URL ?? "https://oauth2.googleapis.com/token",
  revoke: process.env.GOOGLE_REVOKE_URL ?? "https://oauth2.googleapis.com/revoke",
  api: process.env.YT_API_BASE ?? "https://www.googleapis.com/youtube/v3",
  upload: process.env.YT_UPLOAD_BASE ?? "https://www.googleapis.com/upload/youtube/v3",
  analytics: process.env.YT_ANALYTICS_BASE ?? "https://youtubeanalytics.googleapis.com/v2",
};
/** Escopos mínimos: gerenciar canal/vídeos (inclui leitura e miniaturas), upload e analytics somente leitura. */
export const SCOPES = [
  "https://www.googleapis.com/auth/youtube",
  "https://www.googleapis.com/auth/youtube.upload",
  "https://www.googleapis.com/auth/yt-analytics.readonly",
];

export type Creds = { clientId: string; clientSecret: string; redirectUri: string; source: "db" | "env" };
export const defaultRedirect = () => process.env.GOOGLE_REDIRECT_URI ?? `${process.env.APP_URL ?? "http://localhost:3000"}/api/youtube/callback`;

export function getCreds(userId: string): Creds | null {
  const r = db().prepare("SELECT * FROM oauth_credentials WHERE user_id=?").get(userId) as { client_id: string; client_secret_enc: string; redirect_uri: string | null } | undefined;
  if (r) return { clientId: r.client_id, clientSecret: decrypt(r.client_secret_enc), redirectUri: r.redirect_uri || defaultRedirect(), source: "db" };
  if (process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET)
    return { clientId: process.env.GOOGLE_CLIENT_ID, clientSecret: process.env.GOOGLE_CLIENT_SECRET, redirectUri: defaultRedirect(), source: "env" };
  return null;
}
export function saveCreds(userId: string, clientId: string, clientSecret: string, redirectUri: string) {
  const cur = db().prepare("SELECT client_secret_enc FROM oauth_credentials WHERE user_id=?").get(userId) as { client_secret_enc: string } | undefined;
  const sec = clientSecret ? encrypt(clientSecret) : cur?.client_secret_enc;
  if (!sec) throw new Error("Informe o Client Secret.");
  db().prepare("INSERT INTO oauth_credentials(user_id,client_id,client_secret_enc,redirect_uri,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET client_id=excluded.client_id, client_secret_enc=excluded.client_secret_enc, redirect_uri=excluded.redirect_uri, updated_at=excluded.updated_at")
    .run(userId, clientId, sec, redirectUri || null, now());
}
const needCreds = (userId: string) => getCreds(userId) ?? (() => { throw notConfigured("Google OAuth", "Conectar conta Google", ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "GOOGLE_REDIRECT_URI"], "Salve as credenciais em Configurações → Google/YouTube (ou defina as variáveis no servidor). Veja docs/GOOGLE_SETUP.md."); })();

export function authUrl(userId: string, state: string) {
  const c = needCreds(userId);
  return `${EP.auth}?${new URLSearchParams({ client_id: c.clientId, redirect_uri: c.redirectUri, response_type: "code", scope: SCOPES.join(" "), access_type: "offline", prompt: "consent", include_granted_scopes: "true", state })}`;
}
export const newState = () => crypto.randomBytes(24).toString("base64url");

type Tok = { access_token: string; expires_in: number; refresh_token?: string; scope?: string };
async function tokenCall(userId: string, body: Record<string, string>): Promise<Tok> {
  const c = needCreds(userId);
  const res = await fetch(EP.token, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_id: c.clientId, client_secret: c.clientSecret, ...body }), signal: AbortSignal.timeout(30_000) })
    .catch((e) => { throw new AppError({ what: "Trocar/renovar token Google", why: String(e), integration: "Google OAuth", fix: "Verifique a rede do servidor.", retryable: true }); });
  if (!res.ok) {
    const t = await res.text(); const revoked = /invalid_grant/.test(t);
    throw new AppError({ what: "Trocar/renovar token Google", why: `HTTP ${res.status}: ${t.slice(0, 300)}`, integration: "Google OAuth",
      fix: revoked ? "O acesso foi revogado ou expirou: reconecte a conta. (Apps em modo 'Teste' expiram o refresh token em 7 dias; publique o app no consent screen.)" :
        res.status === 401 || /invalid_client/.test(t) ? "Client ID/Secret incorretos: corrija em Configurações → Google/YouTube." : /redirect_uri/.test(t) ? "O redirect URI não confere com o cadastrado no Google Cloud." : "Revise as credenciais OAuth.", retryable: res.status >= 500 });
  }
  return res.json() as Promise<Tok>;
}
export const exchangeCode = (userId: string, code: string) => tokenCall(userId, { code, grant_type: "authorization_code", redirect_uri: needCreds(userId).redirectUri });

export type Account = { id: string; user_id: string; channel_id: string; channel_title: string | null; thumbnail_url: string | null; subscribers: number | null; hidden_subs: number;
  refresh_token_enc: string | null; access_token_enc: string | null; access_expires_at: string | null; scopes: string | null; status: string; last_error: string | null; public_publish: string;
  connected_at: string; last_verified_at: string | null };
export const getAccount = (id: string | null | undefined, userId: string) => id ? db().prepare("SELECT * FROM youtube_accounts WHERE id=? AND user_id=?").get(id, userId) as Account | undefined : undefined;

function markBad(a: Account, msg: string, status = "error") { db().prepare("UPDATE youtube_accounts SET status=?, last_error=? WHERE id=?").run(status, msg.slice(0, 500), a.id); }

/** Token de acesso válido (renova automaticamente). Revogação marca a conta como 'revoked'. */
export async function accessToken(a: Account, force = false): Promise<string> {
  if (!a.refresh_token_enc) throw new AppError({ what: "Autenticar no YouTube", why: "Conta sem refresh token.", integration: "Google OAuth", fix: "Reconecte a conta.", retryable: false });
  const fresh = db().prepare("SELECT * FROM youtube_accounts WHERE id=?").get(a.id) as Account;
  if (!force && fresh.access_token_enc && fresh.access_expires_at && new Date(fresh.access_expires_at).getTime() > Date.now() + 60_000) return decrypt(fresh.access_token_enc);
  try {
    const t = await tokenCall(a.user_id, { grant_type: "refresh_token", refresh_token: decrypt(a.refresh_token_enc) });
    db().prepare("UPDATE youtube_accounts SET access_token_enc=?, access_expires_at=?, status='connected', last_error=NULL WHERE id=?").run(encrypt(t.access_token), new Date(Date.now() + t.expires_in * 1000).toISOString(), a.id);
    return t.access_token;
  } catch (e) {
    if (e instanceof AppError && /revogado|expirou/.test(e.view.fix)) markBad(a, e.view.why, "revoked"); else if (e instanceof AppError) markBad(a, e.view.why);
    throw e;
  }
}

/** Requisição autenticada à API do YouTube; renova o token 1x em caso de 401. */
export async function ytFetch(a: Account, url: string, init: RequestInit = {}, what = "Chamar API do YouTube"): Promise<Response> {
  const go = async (force: boolean) => fetch(url, { ...init, headers: { ...(init.headers as Record<string, string>), authorization: `Bearer ${await accessToken(a, force)}` }, signal: init.signal ?? AbortSignal.timeout(120_000) });
  let res: Response;
  try { res = await go(false); if (res.status === 401) res = await go(true); }
  catch (e) { if (e instanceof AppError) throw e; throw new AppError({ what, why: String(e), integration: "YouTube API", fix: "Verifique a rede do servidor.", retryable: true }); }
  return res;
}
export async function ytJson<T = Record<string, any>>(a: Account, url: string, init: RequestInit = {}, what = "Chamar API do YouTube"): Promise<T> {
  const res = await ytFetch(a, url, init, what);
  if (res.ok) return (res.status === 204 ? {} : await res.json()) as T;
  const err = await httpError(res, { what, integration: "YouTube API" });
  const body = err.view.why;
  if (/quotaExceeded/i.test(body)) err.view.fix = "Cota diária da API do YouTube esgotada: aguarde o reset (meia-noite Pacífico) ou solicite aumento no Google Cloud.";
  else if (/accessNotConfigured|has not been used|disabled/i.test(body)) err.view.fix = "Habilite a API no Google Cloud (YouTube Data API v3 / YouTube Analytics API).";
  else if (/insufficientPermissions|forbidden/i.test(body)) err.view.fix = "Escopo insuficiente: reconecte a conta aceitando todas as permissões.";
  else if (/youtubeSignupRequired|channelNotFound/i.test(body)) err.view.fix = "Esta conta Google não tem canal. Crie em youtube.com/create_channel e reconecte.";
  if (res.status === 401) markBad(a, body, "revoked");
  throw err;
}

type ChannelResp = { items?: { id: string; snippet: { title: string; thumbnails?: Record<string, { url: string }> }; statistics: { subscriberCount: string; hiddenSubscriberCount: boolean; viewCount: string; videoCount: string }; contentDetails?: { relatedPlaylists: { uploads: string } } }[] };

/** Teste de conexão REAL: channels.list?mine=true. Só retorna sucesso com resposta válida da API. */
export async function verifyAccount(a: Account) {
  const j = await ytJson<ChannelResp>(a, `${EP.api}/channels?part=snippet,statistics,contentDetails&mine=true`, {}, "Verificar canal (channels.list mine=true)");
  const it = j.items?.[0];
  if (!it) throw new AppError({ what: "Verificar canal", why: "A conta Google autorizada não possui canal no YouTube.", integration: "YouTube API", fix: "Crie o canal em youtube.com/create_channel e reconecte.", retryable: false });
  const th = it.snippet.thumbnails?.high?.url ?? it.snippet.thumbnails?.default?.url ?? null;
  db().prepare("UPDATE youtube_accounts SET channel_id=?, channel_title=?, thumbnail_url=?, subscribers=?, hidden_subs=?, status='connected', last_error=NULL, last_verified_at=? WHERE id=?")
    .run(it.id, it.snippet.title, th, it.statistics.hiddenSubscriberCount ? null : Number(it.statistics.subscriberCount), it.statistics.hiddenSubscriberCount ? 1 : 0, now(), a.id);
  return { id: it.id, title: it.snippet.title, thumbnail: th, subscribers: it.statistics.hiddenSubscriberCount ? null : Number(it.statistics.subscriberCount),
    views: Number(it.statistics.viewCount), videos: Number(it.statistics.videoCount), uploadsPlaylist: it.contentDetails?.relatedPlaylists.uploads ?? null };
}

/** Cria/atualiza a conta a partir do callback OAuth, só após channels.list bem-sucedido. */
export async function connectFromCode(userId: string, code: string) {
  const t = await exchangeCode(userId, code);
  if (!t.refresh_token) throw new AppError({ what: "Conectar conta Google", why: "O Google não devolveu refresh token.", integration: "Google OAuth", fix: "Em myaccount.google.com/permissions revogue o acesso deste app e conecte novamente.", retryable: false });
  const tmp: Account = { id: uid(), user_id: userId, channel_id: "pending", channel_title: null, thumbnail_url: null, subscribers: null, hidden_subs: 0, refresh_token_enc: encrypt(t.refresh_token),
    access_token_enc: encrypt(t.access_token), access_expires_at: new Date(Date.now() + t.expires_in * 1000).toISOString(), scopes: t.scope ?? SCOPES.join(" "), status: "connected", last_error: null, public_publish: "unknown", connected_at: now(), last_verified_at: null };
  // consulta ANTES de gravar: sem canal ou sem resposta válida, nada é salvo
  const res = await fetch(`${EP.api}/channels?part=snippet,statistics&mine=true`, { headers: { authorization: `Bearer ${t.access_token}` }, signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw await httpError(res, { what: "Verificar canal (channels.list mine=true)", integration: "YouTube API" });
  const j = (await res.json()) as ChannelResp; const it = j.items?.[0];
  if (!it) throw new AppError({ what: "Verificar canal", why: "Esta conta Google não possui canal no YouTube.", integration: "YouTube API", fix: "Abra youtube.com/create_channel, crie o canal e conecte de novo.", retryable: false });
  const ex = db().prepare("SELECT id FROM youtube_accounts WHERE user_id=? AND channel_id=?").get(userId, it.id) as { id: string } | undefined;
  const id = ex?.id ?? tmp.id;
  if (ex) db().prepare("UPDATE youtube_accounts SET refresh_token_enc=?, access_token_enc=?, access_expires_at=?, scopes=?, status='connected', last_error=? WHERE id=?").run(tmp.refresh_token_enc, tmp.access_token_enc, tmp.access_expires_at, tmp.scopes, null, id);
  else db().prepare("INSERT INTO youtube_accounts(id,user_id,channel_id,refresh_token_enc,access_token_enc,access_expires_at,scopes,status,public_publish,connected_at) VALUES(?,?,?,?,?,?,?,'connected','unknown',?)").run(id, userId, it.id, tmp.refresh_token_enc, tmp.access_token_enc, tmp.access_expires_at, tmp.scopes, now());
  const acc = getAccount(id, userId)!;
  const info = await verifyAccount(acc);
  logSystem("info", "Google OAuth", "connect", `Conta conectada: ${info.title} (${info.id})`, { userId });
  return { account: acc, info };
}

export async function disconnect(a: Account) {
  try { if (a.refresh_token_enc) await fetch(EP.revoke, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ token: decrypt(a.refresh_token_enc) }), signal: AbortSignal.timeout(15_000) }); }
  catch { /* revogação é best-effort; os tokens locais são apagados de qualquer forma */ }
  db().prepare("UPDATE channels SET youtube_account_id=NULL WHERE youtube_account_id=?").run(a.id);
  db().prepare("DELETE FROM youtube_accounts WHERE id=?").run(a.id);
}

export type YtStats = { subscribers: number | null; views: number; videos: number; hiddenSubs: boolean; watchHours12m: number | null; shortsViews90d: number | null; publicUploads90d: number | null; fetchedAt: string };
export async function fetchStats(a: Account): Promise<YtStats> {
  const info = await verifyAccount(a);
  const day = (d: number) => new Date(Date.now() - d * 864e5).toISOString().slice(0, 10);
  let watch: number | null = null, uploads: number | null = null;
  try { const r = await ytJson<{ rows?: number[][] }>(a, `${EP.analytics}/reports?ids=channel==MINE&startDate=${day(365)}&endDate=${day(1)}&metrics=estimatedMinutesWatched`, {}, "Analytics: horas de exibição");
    watch = r.rows?.[0]?.[0] != null ? Math.round((r.rows[0][0] / 60) * 10) / 10 : null; } catch { /* Analytics indisponível: null (nunca inventado) */ }
  try { if (info.uploadsPlaylist) { const l = await ytJson<{ items?: { contentDetails: { videoPublishedAt?: string } }[] }>(a, `${EP.api}/playlistItems?part=contentDetails&maxResults=50&playlistId=${info.uploadsPlaylist}`, {}, "Listar uploads");
    const cut = Date.now() - 90 * 864e5; uploads = (l.items ?? []).filter((i) => i.contentDetails.videoPublishedAt && new Date(i.contentDetails.videoPublishedAt).getTime() > cut).length; } } catch { /* null */ }
  return { subscribers: info.subscribers, hiddenSubs: info.subscribers == null, views: info.views, videos: info.videos, watchHours12m: watch, shortsViews90d: null, publicUploads90d: uploads, fetchedAt: now() };
}

/** Aplica configurações suportadas pela API: descrição, palavras-chave, idioma padrão. (Foto de perfil NÃO tem endpoint oficial.) */
export async function applyChannelSettings(a: Account, s: { description?: string; keywords?: string[]; language?: string; country?: string }) {
  const cur = await ytJson<{ items?: { id: string; brandingSettings?: { channel?: Record<string, unknown>; image?: Record<string, unknown> } }[] }>(a, `${EP.api}/channels?part=brandingSettings&mine=true`, {}, "Ler brandingSettings");
  const it = cur.items?.[0]; if (!it) throw new AppError({ what: "Configurar canal", why: "Canal não encontrado.", integration: "YouTube API", fix: "Reconecte a conta.", retryable: false });
  const channel = { ...(it.brandingSettings?.channel ?? {}) } as Record<string, unknown>;
  if (s.description) channel.description = s.description.slice(0, 1000);
  if (s.keywords?.length) channel.keywords = s.keywords.map((k) => (/\s/.test(k) ? `"${k}"` : k)).join(" ").slice(0, 500);
  if (s.language) channel.defaultLanguage = s.language.split("-")[0];
  if (s.country) channel.country = s.country;
  await ytJson(a, `${EP.api}/channels?part=brandingSettings`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: it.id, brandingSettings: { channel, image: it.brandingSettings?.image } }) }, "Atualizar brandingSettings");
  return Object.keys(channel);
}
/** Banner: channelBanners.insert (upload) + channels.update brandingSettings.image.bannerExternalUrl. */
export async function applyBanner(a: Account, file: string) {
  const data = fs.readFileSync(file);
  if (data.length > 6 * 1024 * 1024) throw new AppError({ what: "Enviar banner", why: "Banner maior que 6 MB.", integration: "YouTube API", fix: "Gere novamente em JPEG/PNG menor.", retryable: false });
  const up = await ytJson<{ url?: string }>(a, `${EP.upload}/channelBanners/insert?uploadType=media`, { method: "POST", headers: { "content-type": file.endsWith(".png") ? "image/png" : "image/jpeg" }, body: new Uint8Array(data) }, "Enviar banner (channelBanners.insert)");
  if (!up.url) throw new AppError({ what: "Enviar banner", why: "A API não devolveu URL do banner.", integration: "YouTube API", fix: "Tente novamente.", retryable: true });
  const cur = await ytJson<{ items?: { id: string; brandingSettings?: { channel?: Record<string, unknown> } }[] }>(a, `${EP.api}/channels?part=brandingSettings&mine=true`, {}, "Ler brandingSettings");
  const it = cur.items![0];
  await ytJson(a, `${EP.api}/channels?part=brandingSettings`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: it.id, brandingSettings: { channel: it.brandingSettings?.channel ?? {}, image: { bannerExternalUrl: up.url } } }) }, "Aplicar banner (channels.update)");
}
export { httpJson };
