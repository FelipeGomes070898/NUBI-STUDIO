import { redirect } from 'next/navigation';
import { PasswordInput } from '@/components/PasswordInput';
import { authConfigured } from '@/lib/auth';
import { userCount } from '@/server/users';
import { login } from './actions';

export const dynamic = 'force-dynamic';

const MSG: Record<string, string> = {
  invalid: 'E-mail ou senha incorretos.',
  rate: 'Muitas tentativas. Aguarde 15 minutos.',
  config: 'Defina AUTH_SECRET (mín. 16 caracteres) nas variáveis de ambiente e reinicie o servidor.',
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  const configured = authConfigured();
  if (configured && (await userCount()) === 0) redirect('/setup'); // ninguém cadastrado ainda: primeiro acesso
  return (
    <main className="loginWrap">
      <form action={login} className="card loginCard">
        <div className="logo">◈ Social Manager <small>2.0</small></div>
        <h1>Entrar</h1>
        {!configured && <div className="flash flashErr">{MSG.config}</div>}
        {configured && error && MSG[error] && <div className="flash flashErr" role="alert">{MSG[error]}</div>}
        <label>
          E-mail
          <input type="email" name="email" autoComplete="username" required autoFocus disabled={!configured} />
        </label>
        <label>
          Senha
          <PasswordInput name="password" autoComplete="current-password" required disabled={!configured} />
        </label>
        <button disabled={!configured} style={{ marginTop: 14 }}>Entrar</button>
      </form>
    </main>
  );
}
