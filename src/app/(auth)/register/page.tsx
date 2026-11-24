import Link from "next/link";
import ActionForm from "@/components/AuthForm";
import { register } from "@/app/actions";
export default function Page() {
  return (
    <main className="mx-auto mt-24 max-w-sm px-4">
      <h1 className="mb-1 text-2xl font-semibold">AI YouTube Studio</h1>
      <p className="mb-6 text-sm text-muted">Criar conta</p>
      <div className="card"><ActionForm action={register} submit="Criar conta">
        <div><label className="label">E-mail</label><input className="input" name="email" type="email" required autoComplete="email" /></div>
        <div><label className="label">Senha</label><input className="input" name="password" type="password" required minLength={10} autoComplete="new-password" /></div>
      </ActionForm></div>
      <p className="mt-4 text-sm text-muted"><Link className="text-accent2" href="/login">Já tem conta? Entrar</Link></p>
    </main>
  );
}
