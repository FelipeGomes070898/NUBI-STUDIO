import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import crypto from "node:crypto";
import { db, now } from "./db";
import { sha256 } from "./crypto";

const COOKIE = "ays_session";
export type User = { id: string; email: string; role: "owner" | "client"; status: "active" | "suspended" };

export async function createSession(userId: string) {
  const token = crypto.randomBytes(32).toString("base64url");
  const expires = new Date(Date.now() + 14 * 864e5).toISOString();
  db().prepare("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)").run(sha256(token), userId, expires);
  (await cookies()).set(COOKIE, token, {
    httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", expires: new Date(expires),
  });
}
export async function destroySession() {
  const c = await cookies();
  const t = c.get(COOKIE)?.value;
  if (t) db().prepare("DELETE FROM sessions WHERE token_hash=?").run(sha256(t));
  c.delete(COOKIE);
}
export async function getUser(): Promise<User | null> {
  const t = (await cookies()).get(COOKIE)?.value;
  if (!t) return null;
  const row = db().prepare(
    "SELECT u.id,u.email,u.role,u.status FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>? AND u.status='active'"
  ).get(sha256(t), now()) as User | undefined;
  return row ?? null;
}
export async function requireUser(): Promise<User> {
  const u = await getUser();
  if (!u) redirect("/login");
  return u;
}
/** Só o proprietário. A checagem é feita no backend, a cada chamada, lendo o papel no banco (não confia na interface). */
export async function requireOwner(): Promise<User> {
  const u = await requireUser();
  if (u.role !== "owner") redirect("/");
  return u;
}
/** Isolamento de dados: só retorna o canal se pertencer ao usuário. */
export function ownedChannel(userId: string, channelId: string) {
  return db().prepare("SELECT * FROM channels WHERE id=? AND user_id=?").get(channelId, userId) as ChannelRow | undefined;
}
export type ChannelRow = {
  id: string; user_id: string; niche: string; name: string | null; language: string;
  identity_json: string | null; strategy_json: string | null; ideas_json: string | null; checklist_json: string;
  yt_channel_id: string | null; yt_title: string | null; yt_refresh_token_enc: string | null;
  yt_access_token_enc: string | null; yt_access_expires_at: string | null; yt_stats_json: string | null; youtube_account_id: string | null; created_at: string;
};
