import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { logout } from "../actions";
import { seedPolicies } from "@/lib/policies";

const NAV: [string, string][] = [
  ["/", "Visão geral"], ["/channels", "Meus canais"], ["/channels/new", "Criar novo canal"],
  ["/stages/video-generator", "Gerador de vídeo"], ["/stages/thumbnails", "Miniaturas"], ["/stages/scripts", "Roteiros"],
  ["/stages/research", "Pesquisa de conteúdo"], ["/calendar", "Calendário"], ["/stages/analytics", "Analytics"],
  ["/policies", "Central de conformidade"], ["/stages/media", "Biblioteca de mídia"], ["/integrations", "Integrações"],
  ["/settings/providers", "Provedores de IA"], ["/settings/google", "Google / YouTube"],
];
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  seedPolicies();
  return (
    <div className="flex min-h-screen">
      <aside className="hidden w-60 shrink-0 border-r border-line bg-panel p-4 md:block">
        <div className="mb-6 text-lg font-semibold">▶ AI YouTube Studio</div>
        <nav className="space-y-1 text-sm">
          {NAV.map(([h, l]) => <Link key={h} href={h} className="block rounded-lg px-3 py-2 hover:bg-white/5">{l}</Link>)}
        </nav>
        <form action={logout} className="mt-8 text-xs text-muted"><div className="mb-2 truncate">{user.email}</div><button className="btn-ghost">Sair</button></form>
      </aside>
      <main className="min-w-0 flex-1 p-4 md:p-8">{children}</main>
    </div>
  );
}
