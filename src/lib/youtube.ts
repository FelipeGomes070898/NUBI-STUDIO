import crypto from "node:crypto";
import { db, now } from "./db";
import { decrypt, encrypt } from "./crypto";
import type { ChannelRow } from "./auth";

export const ytConfigured = () => !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
const redirectUri = () => `${process.env.APP_URL ?? "http://localhost:3000"}/api/youtube/callback`;
export const SCOPES = [
  "https://www.googleapis.com/auth/youtube.upload",
  "https://www.googleapis.com/auth/youtube",
  "https://www.googleapis.com/auth/youtube.readonly",
  "https://www.googleapis.com/auth/yt-analytics.readonly",
];

export function authUrl(state: string) {
  const p = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID!, redirect_uri: redirectUri(), response_type: "code",
    scope: SCOPES.join(" "), access_type: "offline", prompt: "consent", state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${p}`;
}
export const newState = () => crypto.randomBytes(24).toString("base64url");

async function tokenCall(body: Record<string, string>) {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: process.env.GOOGLE_CLIENT_ID!, client_secret: process.env.GOOGLE_CLIENT_SECRET!, ...body }),
  });
  if (!res.ok) throw new Error(`Google OAuth ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return res.json() as Promise<{ access_token: string; expires_in: number; refresh_token?: string }>;
}
export const exchangeCode = (code: string) => tokenCall({ code, grant_type: "authorization_code", redirect_uri: redirectUri() });

/** Retorna access token válido, renovando com refresh token quando preciso. */
export async function accessToken(ch: ChannelRow): Promise<string> {
  if (!ch.yt_refresh_token_enc) throw new Error("Canal não conectado ao YouTube.");
  if (ch.yt_access_token_enc && ch.yt_access_expires_at && new Date(ch.yt_access_expires_at).getTime() > Date.now() + 60_000)
    return decrypt(ch.yt_access_token_enc);
  const t = await tokenCall({ grant_type: "refresh_token", refresh_token: decrypt(ch.yt_refresh_token_enc) });
  db().prepare("UPDATE channels SET yt_access_token_enc=?, yt_access_expires_at=? WHERE id=?")
    .run(encrypt(t.access_token), new Date(Date.now() + t.expires_in * 1000).toISOString(), ch.id);
  return t.access_token;
}

async function gfetch(token: string, url: string) {
  const res = await fetch(url, { headers: { authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`YouTube API ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return res.json();
}

export type YtStats = {
  subscribers: number | null; views: number; videos: number; hiddenSubs: boolean;
  watchHours12m: number | null; shortsViews90d: number | null; publicUploads90d: number | null; fetchedAt: string;
};

/** Dados reais; campos que a API não entrega ficam null (nunca inventados). */
export async function fetchStats(ch: ChannelRow): Promise<YtStats> {
  const token = await accessToken(ch);
  const c = await gfetch(token, "https://www.googleapis.com/youtube/v3/channels?part=statistics,contentDetails&mine=true");
  const item = c.items?.[0];
  if (!item) throw new Error("Nenhum canal YouTube encontrado nesta conta.");
  const s = item.statistics;
  const day = (d: number) => new Date(Date.now() - d * 864e5).toISOString().slice(0, 10);
  let watchHours: number | null = null;
  try {
    const a = await gfetch(token, `https://youtubeanalytics.googleapis.com/v2/reports?ids=channel==MINE&startDate=${day(365)}&endDate=${day(1)}&metrics=estimatedMinutesWatched`);
    watchHours = a.rows?.[0]?.[0] != null ? Math.round((a.rows[0][0] / 60) * 10) / 10 : null;
  } catch { /* Analytics indisponível: mantém null */ }
  let uploads: number | null = null;
  try {
    const pl = item.contentDetails.relatedPlaylists.uploads;
    const list = await gfetch(token, `https://www.googleapis.com/youtube/v3/playlistItems?part=contentDetails&maxResults=50&playlistId=${pl}`);
    const cutoff = Date.now() - 90 * 864e5;
    uploads = (list.items ?? []).filter((i: { contentDetails: { videoPublishedAt?: string } }) =>
      i.contentDetails.videoPublishedAt && new Date(i.contentDetails.videoPublishedAt).getTime() > cutoff).length;
  } catch { /* mantém null */ }
  return {
    subscribers: s.hiddenSubscriberCount ? null : Number(s.subscriberCount), hiddenSubs: !!s.hiddenSubscriberCount,
    views: Number(s.viewCount), videos: Number(s.videoCount), watchHours12m: watchHours,
    shortsViews90d: null, // a API não separa views qualificadas de Shorts: exige confirmação manual
    publicUploads90d: uploads, fetchedAt: now(),
  };
}
export async function channelIdentity(ch: ChannelRow) {
  const token = await accessToken(ch);
  const c = await gfetch(token, "https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true");
  return { id: c.items?.[0]?.id as string | undefined, title: c.items?.[0]?.snippet?.title as string | undefined };
}
