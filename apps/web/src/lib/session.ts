/**
 * Sessão por cookie assinado (HMAC-SHA256, Web Crypto → funciona no middleware/Edge e no Node).
 * Formato: "<id do usuário>.<expira em s>.<assinatura hex>". Sem estado no servidor; troque AUTH_SECRET para invalidar tudo.
 * Quem usa o token ainda confere no banco se o usuário continua existindo (ver lib/auth.ts).
 */
export const SESSION_COOKIE = 'sm_session';
export const SESSION_TTL_S = 60 * 60 * 24 * 7;

const enc = new TextEncoder();

async function hmac(secret: string, data: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(data));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

export async function signSession(secret: string, userId: string, now = Date.now()): Promise<string> {
  const exp = Math.floor(now / 1000) + SESSION_TTL_S;
  const body = `${userId}.${exp}`;
  return `${body}.${await hmac(secret, body)}`;
}

/** Devolve o id do usuário da sessão, ou null se o token for inválido, adulterado ou expirado. */
export async function verifySession(secret: string | undefined, token: string | undefined, now = Date.now()): Promise<string | null> {
  if (!secret || secret.length < 16 || !token) return null;
  const [uid, exp, sig] = token.split('.');
  if (!uid || !/^[A-Za-z0-9_-]{8,40}$/.test(uid) || !exp || !sig || !/^\d+$/.test(exp)) return null;
  if (Number(exp) < Math.floor(now / 1000)) return null;
  return safeEqual(sig, await hmac(secret, `${uid}.${exp}`)) ? uid : null;
}

/**
 * Valor curto assinado (ex.: estado do OAuth em cookie). Formato: "<payload b64url>.<assinatura hex>".
 * O payload é JSON público (assinado, não cifrado): não colocar segredos nele.
 */
const b64u = (str: string) => btoa(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (str: string) => atob(str.replace(/-/g, '+').replace(/_/g, '/'));

export async function signPayload(secret: string, payload: Record<string, string>, ttlSeconds: number, now = Date.now()): Promise<string> {
  const body = b64u(JSON.stringify({ ...payload, exp: String(Math.floor(now / 1000) + ttlSeconds) }));
  return `${body}.${await hmac(secret, body)}`;
}

export async function verifyPayload(secret: string | undefined, token: string | undefined, now = Date.now()): Promise<Record<string, string> | null> {
  if (!secret || secret.length < 16 || !token) return null;
  const [body, sig] = token.split('.');
  if (!body || !sig || !safeEqual(sig, await hmac(secret, body))) return null;
  try {
    const data = JSON.parse(unb64u(body)) as Record<string, string>;
    return Number(data.exp) >= Math.floor(now / 1000) ? data : null;
  } catch {
    return null;
  }
}
