import Link from "next/link";
import ActionForm from "@/components/AuthForm";
import { register } from "@/app/actions";
import { authBlocked, EPHEMERAL_MSG } from "@/lib/db";
export const dynamic = "force-dynamic";
export default function Page() {
  const blocked = authBlocked();
  return (
    <main className="mx-auto mt-24 max-w-sm px-4">
      <h1 className="mb-1 text-2xl font-semibold">SOCIAL MANAGER</h1>
      <p className="mb-6 text-sm text-muted">Criar conta</p>
      {blocked && <div role="alert" className="mb-4 rounded-lg border border-warn/50 bg-warn/10 p-3 text-sm text-warn"><b>Ambiente efêmero — não use para cadastro/login.</b><br />{EPHEMERAL_MSG}</div>}
      <div className="card"><fieldset disabled={blocked} className={blocked ? "opacity-50" : ""}><ActionForm action={register} submit="Criar conta">
        <div><label className="label">E-mail</label><input className="input" name="email" type="email" required autoComplete="email" /></div>
        <div><label className="label">Senha</label><input className="input" name="password" type="password" required minLength={8} autoComplete="new-password" /></div>
      </ActionForm></fieldset></div>
      <p className="mt-4 text-sm text-muted"><Link className="text-accent2" href="/login">Já tem conta? Entrar</Link></p>
    </main>
  );
}
