import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { audit, db } from "@/lib/db";
import { getUser, ownedChannel } from "@/lib/auth";
import { connectFromCode } from "@/lib/youtube";
import { toView, AppError } from "@/lib/errors";
import { errQuery } from "@/lib/flash";

export async function GET(req: NextRequest) {
  const base = process.env.APP_URL ?? req.nextUrl.origin;
  const user = await getUser();
  if (!user) return NextResponse.redirect(`${base}/login`);
  const q = req.nextUrl.searchParams;
  const [st, channelId] = ((await cookies()).get("yt_oauth")?.value ?? "").split(".");
  const back = (v?: ReturnType<typeof toView>) => NextResponse.redirect(`${base}${channelId ? `/channels/${channelId}` : "/settings/google"}${v ? `?${errQuery(v)}` : "?ok=conectado"}`);
  const bad = (why: string, fix: string) => back(toView(new AppError({ what: "Conectar conta Google", why, integration: "Google OAuth", fix, retryable: true }), { what: "Conectar conta Google", integration: "Google OAuth", userId: user.id }));
  if (q.get("error")) return bad(`Google retornou: ${q.get("error")}`, q.get("error") === "access_denied" ? "Você negou o acesso. Se o app está em modo Teste, adicione seu e-mail como usuário de teste no OAuth consent screen e tente novamente." : "Tente conectar de novo.");
  const code = q.get("code"), state = q.get("state");
  if (!code || !state || state !== st) return bad("Estado OAuth inválido ou expirado (proteção CSRF).", "Clique em Conectar novamente a partir do app.");
  const ch = channelId ? ownedChannel(user.id, channelId) : undefined;
  if (!ch) return NextResponse.redirect(`${base}/channels`);
  try {
    const { account, info } = await connectFromCode(user.id, code);
    db().prepare("UPDATE channels SET youtube_account_id=? WHERE id=?").run(account.id, ch.id);
    audit(user.id, ch.id, "youtube.connect", info.id);
    return back();
  } catch (e) { return back(toView(e, { what: "Conectar conta Google", integration: "Google OAuth", userId: user.id, channelId: ch.id })); }
}
