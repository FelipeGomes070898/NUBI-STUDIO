import { redirect } from 'next/navigation';
import { PasswordInput } from '@/components/PasswordInput';
import { authConfigured, setupCodeConfigured } from '@/lib/auth';
import { userCount } from '@/server/users';
import { setup } from '../login/actions';

export const dynamic = 'force-dynamic';

export default async function SetupPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  if ((await userCount()) > 0) redirect('/login'); // já configurado: esta tela some
  const ready = authConfigured() && setupCodeConfigured();
  const msg: Record<string, string> = {
    code: 'Código de ativação incorreto.',
    rate: 'Muitas tentativas. Aguarde 15 minutos.',
    config: 'Defina AUTH_SECRET e ADMIN_PASSWORD (o código de ativação) nas variáveis de ambiente.',
  };
  return (
    <main className="loginWrap">
      <form action={setup} className="card loginCard">
        <div className="logo">◈ Social Manager <small>2.0</small></div>
        <h1>Primeiro acesso</h1>
        <p>Crie o primeiro usuário. O <strong>código de ativação</strong> é o valor da variável <code>ADMIN_PASSWORD</code> do servidor e só vale para esta etapa.</p>
        {!ready && <div className="flash flashErr">{msg.config}</div>}
        {ready && error && <div className="flash flashErr" role="alert">{msg[error] ?? error}</div>}
        <label>
          Código de ativação
          <PasswordInput name="code" autoComplete="off" required disabled={!ready} />
        </label>
        <label style={{ marginTop: 14 }}>
          Seu e-mail
          <input type="email" name="email" autoComplete="username" required disabled={!ready} />
        </label>
        <label style={{ marginTop: 14 }}>
          Senha (mín. 8 caracteres)
          <PasswordInput name="password" autoComplete="new-password" required minLength={8} disabled={!ready} />
        </label>
        <label style={{ marginTop: 14 }}>
          Repita a senha
          <PasswordInput name="confirm" autoComplete="new-password" required minLength={8} disabled={!ready} />
        </label>
        <button disabled={!ready} style={{ marginTop: 14 }}>Criar usuário e entrar</button>
      </form>
    </main>
  );
}
