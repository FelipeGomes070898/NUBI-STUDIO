import { Flash, type Search } from '@/components/Flash';
import { PasswordInput } from '@/components/PasswordInput';
import { requireSession } from '@/lib/auth';
import { fmtDate } from '@/lib/labels';
import { listUsers } from '@/server/users';
import { createUserAction, deleteUserAction, setPasswordAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function UsersPage({ searchParams }: { searchParams: Search }) {
  const q = await searchParams;
  const [me, users] = await Promise.all([requireSession(), listUsers()]);
  return (
    <>
      <div className="pageHead">
        <div>
          <h1>Usuários</h1>
          <p>Quem pode entrar no painel. Cada pessoa entra com o próprio e-mail e senha. Todos os usuários têm acesso total; remova quem não deve mais entrar (a sessão cai na hora). As senhas são guardadas só como hash, ninguém consegue vê-las, nem você.</p>
        </div>
      </div>
      <Flash ok={q.ok} error={q.error} />

      <div className="card" style={{ padding: 0 }}>
        <table>
          <thead><tr><th>E-mail</th><th>Criado em</th><th>Último acesso</th><th></th></tr></thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id}>
                <td><strong>{u.email}</strong> {u.id === me.id && <span className="badge ok">você</span>}</td>
                <td>{fmtDate(u.createdAt)}</td>
                <td>{u.lastLoginAt ? fmtDate(u.lastLoginAt) : <span className="dim">nunca</span>}</td>
                <td>
                  <details>
                    <summary>Trocar senha / remover</summary>
                    <form action={setPasswordAction} className="stack">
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
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <form action={createUserAction} className="card" style={{ marginTop: 14 }}>
        <h3>Cadastrar usuário</h3>
        <div className="row" style={{ marginTop: 12 }}>
          <label>E-mail<input type="email" name="email" autoComplete="off" required /></label>
          <label>Senha (mín. 8 caracteres)<PasswordInput name="password" autoComplete="new-password" required minLength={8} /></label>
          <label>Repita a senha<PasswordInput name="confirm" autoComplete="new-password" required minLength={8} /></label>
          <button>Cadastrar</button>
        </div>
      </form>
    </>
  );
}
