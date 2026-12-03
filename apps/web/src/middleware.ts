import { NextResponse, type NextRequest } from 'next/server';
import { SESSION_COOKIE, verifySession } from '@/lib/session';

/** Toda rota exige sessão válida, exceto /login, /setup (primeiro acesso) e as páginas legais. Falha fechada se AUTH_SECRET não estiver configurado. */
export async function middleware(req: NextRequest) {
  const uid = await verifySession(process.env.AUTH_SECRET, req.cookies.get(SESSION_COOKIE)?.value);
  if (uid) return NextResponse.next(); // o banco confere se o usuário ainda existe em requireSession()
  if (req.nextUrl.pathname.startsWith('/api/')) return NextResponse.json({ error: 'Não autenticado' }, { status: 401 });
  const url = req.nextUrl.clone();
  url.pathname = '/login';
  url.search = '';
  return NextResponse.redirect(url);
}

export const config = { // Públicas: /login, /setup, as páginas legais exigidas pelas telas de consentimento (Google, Meta, TikTok) o
// arquivo tiktok*.txt de verificação de propriedade da URL (o TikTok o baixa sem sessão) e /api/cron (autentica por CRON_SECRET, não por sessão).
matcher: ['/((?!login|setup|privacidade|termos|tiktok[A-Za-z0-9]*\\.txt|api/cron|_next/static|_next/image|favicon.ico).*)'] };
