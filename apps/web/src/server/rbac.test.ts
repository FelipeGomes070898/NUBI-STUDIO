import { describe, expect, it } from 'vitest';
import { can, ROLES } from './rbac';

describe('permissões por perfil', () => {
  it('só o Super Admin gerencia usuários; operacional e suporte só veem', () => {
    expect(ROLES.filter((r) => can(r, 'users.manage'))).toEqual(['SUPER_ADMIN']);
    expect(ROLES.filter((r) => can(r, 'users.view'))).toEqual(['SUPER_ADMIN', 'OPERATIONS', 'SUPPORT']);
  });
  it('cliente (Usuário/Premium) não acessa administração nem auditoria', () => {
    for (const r of ['USER', 'PREMIUM'] as const) {
      expect(can(r, 'users.view')).toBe(false);
      expect(can(r, 'users.manage')).toBe(false);
      expect(can(r, 'audit.view')).toBe(false);
    }
  });
  it('auditoria: Super Admin e Operacional', () => {
    expect(ROLES.filter((r) => can(r, 'audit.view'))).toEqual(['SUPER_ADMIN', 'OPERATIONS']);
  });
});
