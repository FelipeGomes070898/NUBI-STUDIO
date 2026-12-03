import { describe, expect, it } from 'vitest';
import { signPayload, signSession, verifyPayload, verifySession } from './session';

const secret = 'a-very-long-secret-for-tests-1234';

const uid = 'cmusuario1234567890';

describe('session', () => {
  it('aceita token válido (devolvendo o usuário) e rejeita adulterado, expirado ou com outro segredo', async () => {
    const t = await signSession(secret, uid);
    expect(await verifySession(secret, t)).toBe(uid);
    expect(await verifySession(secret, t.replace(/.$/, (c) => (c === '0' ? '1' : '0')))).toBeNull();
    const [u, exp, sig] = t.split('.');
    expect(await verifySession(secret, `${u}.${Number(exp) + 999}.${sig}`)).toBeNull();
    expect(await verifySession(secret, `cmoutrousuario123456.${exp}.${sig}`)).toBeNull(); // trocar o usuário invalida a assinatura
    expect(await verifySession('outro-segredo-bem-longo-9999', t)).toBeNull();
    expect(await verifySession(secret, t, Date.now() + 8 * 24 * 3600 * 1000)).toBeNull();
  });
  it('sem segredo configurado (ou fraco) nunca autentica — falha fechada', async () => {
    const t = await signSession(secret, uid);
    expect(await verifySession(undefined, t)).toBeNull();
    expect(await verifySession('curto', t)).toBeNull();
    expect(await verifySession(secret, undefined)).toBeNull();
    expect(await verifySession(secret, 'lixo')).toBeNull();
    expect(await verifySession(secret, '1999999999.abcdef')).toBeNull(); // formato antigo (sem usuário)
  });
});

describe('payload assinado (estado do OAuth)', () => {
  it('faz round-trip e rejeita adulteração, expiração e segredo errado', async () => {
    const t = await signPayload(secret, { state: 'abc', v: 'xyz' }, 600);
    expect(await verifyPayload(secret, t)).toMatchObject({ state: 'abc', v: 'xyz' });
    const [body, sig] = t.split('.');
    expect(await verifyPayload(secret, `${body}x.${sig}`)).toBeNull();
    expect(await verifyPayload('outro-segredo-bem-longo-9999', t)).toBeNull();
    expect(await verifyPayload(secret, t, Date.now() + 601_000)).toBeNull();
    expect(await verifyPayload(undefined, t)).toBeNull();
    expect(await verifyPayload(secret, 'lixo')).toBeNull();
  });
});
