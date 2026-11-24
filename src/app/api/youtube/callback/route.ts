import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { audit, db } from "@/lib/db";
import { encrypt } from "@/lib/crypto";
import { getUser, ownedChannel } from "@/lib/auth";
import { channelIdentity, exchangeCode } from "@/lib/youtube";

export async function GET(req: NextRequest) {
  const base = process.env.APP_URL ?? req.nextUrl.origin;
  const user = await getUser();
  if (!user) return NextResponse.redirect(`${base}/login`);
  const code = req.nextUrl.searchParams.get("code"), state = req.nextUrl.searchParams.get("state");
  const cookie = (await cookies()).get("yt_oauth")?.value ?? "";
  const [st, channelId] = cookie.split(".");
  const fail = (m: string) => NextResponse.redirect(`${base}/channels/${channelId ?? ""}?err=${encodeURIComponent(m)}`);
  if (!code || !state || state !== st) return fail("Falha de validação do estado OAuth (CSRF).");
  const ch = ownedChannel(user.id, channelId);
  if (!ch) return NextResponse.redirect(`${base}/channels`);
  try {
    const t = await exchangeCode(code);
    if (!t.refresh_token) return fail("Google não devolveu refresh token. Revogue o acesso e tente de novo.");
    db().prepare("UPDATE channels SET yt_refresh_token_enc=?, yt_access_token_enc=?, yt_access_expires_at=? WHERE id=?")
      .run(encrypt(t.refresh_token), encrypt(t.access_token), new Date(Date.now() + t.expires_in * 1000).toISOString(), ch.id);
    const fresh = ownedChannel(user.id, ch.id)!;
    const id = await channelIdentity(fresh);
    if (!id.id) return fail("Esta conta Google não possui canal no YouTube. Crie um em youtube.com/create_channel e conecte de novo.");
    const dup = db().prepare("SELECT id FROM channels WHERE yt_channel_id=? AND id<>?").get(id.id, ch.id);
    if (dup) return fail("Este canal do YouTube já está conectado a outro projeto.");
    db().prepare("UPDATE channels SET yt_channel_id=?, yt_title=? WHERE id=?").run(id.id, id.title ?? null, ch.id);
    audit(user.id, ch.id, "youtube.connect", id.id);
  } catch (e) { return fail(e instanceof Error ? e.message : "Erro OAuth"); }
  return NextResponse.redirect(`${base}/channels/${ch.id}`);
}
