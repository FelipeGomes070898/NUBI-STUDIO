import Link from "next/link";
import { requireOwner } from "@/lib/auth";
import { logout } from "../actions";

const NAV: [string, string][] = [["/admin", "Visão geral"], ["/admin/users", "Usuários"], ["/admin/plans", "Planos"], ["/admin/finance", "Financeiro e créditos"]];
export const metadata = { title: "SOCIAL MANAGER ADMIN" };
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await requireOwner(); // 1ª barreira; cada ação/consulta em lib/admin confere de novo no banco
  return (
    <div className="flex min-h-screen">
      <aside className="hidden w-60 shrink-0 border-r border-warn/30 bg-[#17130a] p-4 md:block">
        <div className="text-lg font-semibold tracking-wide text-warn">SOCIAL MANAGER</div>
        <div className="mb-6 text-xs font-semibold tracking-[0.25em] text-warn/70">ADMIN</div>
        <nav className="space-y-1 text-sm">{NAV.map(([h, l]) => <Link key={h} href={h} className="block rounded-lg px-3 py-2 hover:bg-warn/10">{l}</Link>)}</nav>
        <Link href="/" className="mt-6 block rounded-lg border border-line px-3 py-2 text-xs text-muted hover:bg-white/5">← Ir ao STUDIO (cliente)</Link>
        <form action={logout} className="mt-6 text-xs text-muted"><div className="mb-2 truncate">{user.email}</div><button className="btn-ghost">Sair</button></form>
      </aside>
      <div className="min-w-0 flex-1">
        <div className="border-b border-warn/30 bg-warn/10 px-4 py-2 text-xs text-warn md:px-8">Área do proprietário — ações aqui afetam todos os clientes e ficam registradas na auditoria.</div>
        <nav className="flex gap-3 overflow-x-auto px-4 pt-3 text-sm md:hidden">{NAV.map(([h, l]) => <Link key={h} href={h} className="whitespace-nowrap rounded-lg border border-warn/30 px-3 py-1.5">{l}</Link>)}</nav>
        <main className="p-4 md:p-8">{children}</main>
      </div>
    </div>
  );
}
