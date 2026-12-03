import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

/** Hash de senha com scrypt (nativo do Node, sem dependências). Formato: "scrypt$N$salt(b64)$hash(b64)". */
const N = 16384;
const KEYLEN = 64;
export const MIN_PASSWORD = 8;

const derive = (password: string, salt: Buffer, n: number) =>
  new Promise<Buffer>((resolve, reject) =>
    scrypt(password.normalize('NFKC'), salt, KEYLEN, { N: n, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, (e, k) => (e ? reject(e) : resolve(k))),
  );

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await derive(password, salt, N);
  return `scrypt$${N}$${salt.toString('base64')}$${key.toString('base64')}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [alg, n, salt, hash] = stored.split('$');
  if (alg !== 'scrypt' || !n || !salt || !hash) return false;
  const expected = Buffer.from(hash, 'base64');
  const got = await derive(password, Buffer.from(salt, 'base64'), Number(n)).catch(() => null);
  return !!got && got.length === expected.length && timingSafeEqual(got, expected);
}

/** Hash de mentira usado quando o e-mail não existe, para o tempo de resposta não revelar quais e-mails estão cadastrados. */
let dummy: Promise<string> | null = null;
export const dummyHash = () => (dummy ??= hashPassword(randomBytes(12).toString('hex')));
