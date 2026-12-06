import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { balanceOf, ensureMonthlyGrant } from "@/lib/plans";
import { isEphemeralHost } from "@/lib/db";
import { logout } from "../actions";
import { seedPolicies } from "@/lib/policies";

const NAV: [string, string][] = [
  ["/", "Visão geral"], ["/channels", "Meus canais"], ["/channels/new", "Criar novo canal"], ["/discover", "Descobrir e remodelar canais"],
  ["/stages/video-generator", "Gerador de vídeo"], ["/scene", "Cena com personagem"], ["/characters", "Personagens"], ["/courses", "Cursos em vídeo"], ["/pricing", "Planos e preços"], ["/stages/thumbnails", "Miniaturas"], ["/stages/scripts", "Roteiros"],
  ["/stages/research", "Pesquisa de conteúdo"], ["/calendar", "Calendário"], ["/stages/analytics", "Analytics"],
  ["/policies", "Central de conformidade"], ["/stages/media", "Biblioteca de mídia"], ["/integrations", "Integrações"],
  ["/settings/providers", "Provedores de IA"], ["/settings/google", "Google / YouTube"],
];
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  seedPolicies(); ensureMonthlyGrant(user.id);
  return (
    <div className="flex min-h-screen">
      <aside className="hidden w-60 shrink-0 border-r border-line bg-panel p-4 md:block">
        <div className="text-lg font-semibold tracking-wide">SOCIAL MANAGER</div>
        <div className="mb-6 text-xs font-semibold tracking-[0.25em] text-accent2">STUDIO</div>
        <nav className="space-y-1 text-sm">
          {NAV.map(([h, l]) => <Link key={h} href={h} className="block rounded-lg px-3 py-2 hover:bg-white/5">{l}</Link>)}
        </nav>
        {user.role === "owner" && <Link href="/admin" className="mt-6 block rounded-lg border border-warn/40 px-3 py-2 text-xs text-warn hover:bg-warn/10">Abrir ADMIN →</Link>}
        {isEphemeralHost() && <p className="mt-6 rounded-lg bg-warn/10 p-2 text-xs text-warn">Ambiente de demonstração: os dados ficam em disco temporário e podem ser apagados a qualquer momento; vídeos não são renderizados aqui.</p>}
        <form action={logout} className="mt-8 text-xs text-muted"><div className="mb-2 truncate">{user.email}</div><div className="mb-2">Créditos: {balanceOf(user.id).toLocaleString("pt-BR")}</div><button className="btn-ghost">Sair</button></form>
      </aside>
      <main className="min-w-0 flex-1 p-4 md:p-8">{children}</main>
    </div>
  );
}
