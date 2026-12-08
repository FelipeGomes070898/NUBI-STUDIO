import { AppShell } from '@/components/AppShell';
import { NavLink } from '@/components/NavLink';
import { requireSession } from '@/lib/auth';
import { can, ROLE_LABEL, type Permission } from '@/server/rbac';
import { logout } from '../login/actions';

const NAV: Array<[string, string, string, Permission?]> = [
  ['/', '▦', 'Dashboard'],
  ['/clients', '☰', 'Clientes'],
  ['/groups', '▧', 'Grupos de contas'],
  ['/accounts', '◎', 'Contas sociais'],
  ['/ai', '✧', 'Central de IA'],
  ['/ai/studio', '✎', 'Estúdio de IA'],
  ['/characters', '☺', 'Personagens'],
  ['/studio', '▶', 'Estúdio de vídeos'],
  ['/studio/niche', '⌕', 'Pesquisa de nicho'],
  ['/warmup', '◔', 'Preparação de canais'],
  ['/transcribe', '☷', 'Transcrição'],
  ['/calendar', '▤', 'Calendário'],
  ['/publications', '➤', 'Publicações'],
  ['/goals', '✓', 'Metas da semana'],
  ['/plan', '★', 'Meu plano'],
  ['/billing', '$', 'Custos e consumo'],
  ['/users', '☻', 'Usuários', 'users.view'],
  ['/audit', '⌕', 'Auditoria', 'audit.view'],
];
const SOON = ['Biblioteca de mídia', 'Analytics'];

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const me = await requireSession();
  return (
    <AppShell
      menu={
        <>
          <div className="logo">◈ Social Manager <small>2.0</small></div>
          <p className="muted">MENU PRINCIPAL</p>
          <nav>
            {NAV.map(([href, icon, label, perm]) => [href, icon, href === '/ai' && !can(me.role, 'providers.platform') ? 'Minhas APIs' : label, perm] as (typeof NAV)[number]).filter(([, , , perm]) => !perm || can(me.role, perm)).map(([href, icon, label]) => (
              <NavLink key={href} href={href} icon={icon}>{label}</NavLink>
            ))}
          </nav>
          <p className="muted soonTitle">EM BREVE</p>
          {SOON.map((s) => (
            <div className="nav disabled" key={s}>{s}</div>
          ))}
          <form action={logout} className="profile">
            <div className="dim" style={{ fontSize: 12, padding: '0 10px 4px', wordBreak: 'break-all' }}>{me.email} · {ROLE_LABEL[me.role]}</div>
            <button className="linkBtn">Sair</button>
          </form>
        </>
      }
    >
      {children}
    </AppShell>
  );
}
