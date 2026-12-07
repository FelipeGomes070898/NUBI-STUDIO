/** Perfis e permissões. Função pura (sem banco): é a única fonte de verdade de "quem pode o quê". */
export const ROLES = ['SUPER_ADMIN', 'OPERATIONS', 'SUPPORT', 'USER', 'PREMIUM'] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABEL: Record<Role, string> = {
  SUPER_ADMIN: 'Super Admin',
  OPERATIONS: 'Operacional',
  SUPPORT: 'Suporte',
  USER: 'Usuário',
  PREMIUM: 'Premium',
};

export type Permission =
  | 'users.view' // ver a lista de usuários
  | 'users.manage' // criar, trocar perfil, suspender, trocar senha, remover
  | 'audit.view' // ver a trilha de auditoria
  | 'providers.platform'; // marcar provedores como da plataforma (liberados aos clientes)

const GRANTS: Record<Permission, readonly Role[]> = {
  'users.view': ['SUPER_ADMIN', 'OPERATIONS', 'SUPPORT'],
  'users.manage': ['SUPER_ADMIN'],
  'audit.view': ['SUPER_ADMIN', 'OPERATIONS'],
  'providers.platform': ['SUPER_ADMIN', 'OPERATIONS'],
};

export const isRole = (v: unknown): v is Role => typeof v === 'string' && (ROLES as readonly string[]).includes(v);
export const can = (role: Role, p: Permission): boolean => GRANTS[p].includes(role);
