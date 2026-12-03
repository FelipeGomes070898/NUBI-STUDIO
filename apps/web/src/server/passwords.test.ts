import { describe, expect, it } from 'vitest';
import { hashPassword, verifyPassword } from './passwords';

describe('senhas (scrypt)', () => {
  it('confere a senha certa, recusa a errada e nunca guarda o texto da senha', async () => {
    const h = await hashPassword('minha senha secreta 123');
    expect(h.startsWith('scrypt$')).toBe(true);
    expect(h).not.toContain('secreta');
    expect(await verifyPassword('minha senha secreta 123', h)).toBe(true);
    expect(await verifyPassword('minha senha secreta 124', h)).toBe(false);
    expect(await verifyPassword('', h)).toBe(false);
  });
  it('o mesmo texto gera hashes diferentes (sal) e hash malformado nunca confere', async () => {
    expect(await hashPassword('abc12345')).not.toBe(await hashPassword('abc12345'));
    expect(await verifyPassword('x', 'lixo')).toBe(false);
    expect(await verifyPassword('x', 'scrypt$16384$@@@$@@@')).toBe(false);
  });
});
