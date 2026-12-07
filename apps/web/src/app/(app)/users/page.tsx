import { Flash, type Search } from '@/components/Flash';
import { PasswordInput } from '@/components/PasswordInput';
import { can, ROLES, ROLE_LABEL } from '@/server/rbac';
import { requirePermission } from '@/lib/auth';
import { fmtDate } from '@/lib/labels';
import { listUsers } from '@/server/users';
import { listPlans, creditBalance, effectivePlan } from '@/server/billing/plans';
import { prisma } from '@social-manager/db';
import { adjustCreditsAction, setPlanAction, createUserAction, deleteUserAction, setPasswordAction, setRoleAction, setStatusAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function UsersPage({ searchParams }: { searchParams: Search }) {
  const q = await searchParams;
  const me = await requirePermission('users.view');
  const users = await listUsers();
  const plans = await listPlans();
  // plano e saldo de cada usuário (workspace próprio)
  const info = new Map<string, { plan: string; code: string; balance: number }>();
  for (const u of users) {
    if (!u.workspaceId) continue;
    const p = await effectivePlan(prisma, u.workspaceId);
    info.set(u.id, { plan: p?.name ?? '—', code: p?.code ?? '', balance: await creditBalance(prisma, u.workspaceId) });
  }
  const manage = can(me.role, 'users.manage');
  return (
    <>
      <div className="pageHead">
        <div>
          <h1>Usuários</h1>
          <p>Quem pode entrar no sistema. Cada usuário tem o próprio workspace (dados, carteira e chaves isolados dos demais) e um perfil que define o que ele acessa. Suspender ou remover derruba a sessão na hora. As senhas são guardadas só como hash, ninguém consegue vê-las.</p>
        </div>
      </div>
      <Flash ok={q.ok} error={q.error} />

      <div className="card" style={{ padding: 0 }}>
        <table>
          <thead><tr><th>E-mail</th><th>Perfil</th><th>Situação</th><th>Plano / créditos</th><th>Criado em</th><th>Último acesso</th><th></th></tr></thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id}>
                <td><strong>{u.email}</strong> {u.id === me.id && <span className="badge ok">você</span>}</td>
                <td>{ROLE_LABEL[u.role]}</td>
                <td>{u.status === 'ACTIVE' ? <span className="badge ok">ativo</span> : <span className="badge">suspenso</span>}</td>
                <td>{info.get(u.id) ? `${info.get(u.id)!.plan} · ${info.get(u.id)!.balance} créd.` : <span className="dim">—</span>}</td>
                <td>{fmtDate(u.createdAt)}</td>
                <td>{u.lastLoginAt ? fmtDate(u.lastLoginAt) : <span className="dim">nunca</span>}</td>
                <td>
                  {manage && (
                  <details>
                    <summary>Gerenciar</summary>
                    <form action={setRoleAction} className="stack">
                      <input type="hidden" name="entityId" value={u.id} />
                      <label>Perfil
                        <select name="role" defaultValue={u.role}>{ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</select>
                      </label>
                      <button className="secondary small">Salvar perfil</button>
                    </form>
                    {u.workspaceId && (
                      <>
                        <form action={setPlanAction} className="stack" style={{ marginTop: 10 }}>
                          <input type="hidden" name="workspaceId" value={u.workspaceId} />
                          <label>Plano
                            <select name="plan" defaultValue={info.get(u.id)?.code}>{plans.filter((p) => p.isActive).map((p) => <option key={p.code} value={p.code}>{p.name}</option>)}</select>
                          </label>
                          <button className="secondary small">Salvar plano</button>
                        </form>
                        <form action={adjustCreditsAction} className="stack" style={{ marginTop: 10 }}>
                          <input type="hidden" name="workspaceId" value={u.workspaceId} />
                          <label>Ajustar créditos (use negativo para tirar)<input type="number" name="delta" step="1" required /></label>
                          <label>Motivo<input name="reason" required minLength={3} maxLength={200} /></label>
                          <button className="secondary small">Aplicar ajuste</button>
                        </form>
                      </>
                    )}
                    {u.id !== me.id && (
                      <form action={setStatusAction} style={{ marginTop: 10 }}>
                        <input type="hidden" name="entityId" value={u.id} />
                        <input type="hidden" name="status" value={u.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE'} />
                        <button className="secondary small">{u.status === 'ACTIVE' ? 'Suspender' : 'Reativar'}</button>
                      </form>
                    )}
                    <form action={setPasswordAction} className="stack" style={{ marginTop: 10 }}>
                      <input type="hidden" name="entityId" value={u.id} />
                      <label>Nova senha<PasswordInput name="password" autoComplete="new-password" required minLength={8} /></label>
                      <label>Repita a nova senha<PasswordInput name="confirm" autoComplete="new-password" required minLength={8} /></label>
                      <button className="secondary small">Salvar nova senha</button>
                    </form>
                    {u.id !== me.id && (
                      <form action={deleteUserAction} style={{ marginTop: 10 }}>
                        <input type="hidden" name="entityId" value={u.id} />
                        <button className="danger small">Remover usuário</button>
                      </form>
                    )}
                  </details>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {manage && (
      <form action={createUserAction} className="card" style={{ marginTop: 14 }}>
        <h3>Cadastrar usuário</h3>
        <div className="row" style={{ marginTop: 12 }}>
          <label>E-mail<input type="email" name="email" autoComplete="off" required /></label>
          <label>Perfil<select name="role" defaultValue="USER">{ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</select></label>
          <label>Senha (mín. 8 caracteres)<PasswordInput name="password" autoComplete="new-password" required minLength={8} /></label>
          <label>Repita a senha<PasswordInput name="confirm" autoComplete="new-password" required minLength={8} /></label>
          <button>Cadastrar</button>
        </div>
      </form>
      )}
    </>
  );
}
