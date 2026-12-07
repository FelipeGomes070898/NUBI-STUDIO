import { AppShell } from '@/components/AppShell';
import { NavLink } from '@/components/NavLink';
import { requireSession } from '@/lib/auth';
import { logout } from '../login/actions';

const NAV: Array<[string, string, string]> = [
  ['/', '▦', 'Dashboard'],
  ['/clients', '☰', 'Clientes'],
  ['/groups', '▧', 'Grupos de contas'],
  ['/accounts', '◎', 'Contas sociais'],
  ['/ai', '✧', 'Central de IA'],
  ['/ai/studio', '✎', 'Estúdio de IA'],
  ['/characters', '☺', 'Personagens'],
  ['/studio', '▶', 'Estúdio de vídeos'],
  ['/calendar', '▤', 'Calendário'],
  ['/publications', '➤', 'Publicações'],
  ['/goals', '✓', 'Metas da semana'],
  ['/billing', '$', 'Custos e consumo'],
  ['/users', '☻', 'Usuários'],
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
            {NAV.map(([href, icon, label]) => (
              <NavLink key={href} href={href} icon={icon}>{label}</NavLink>
            ))}
          </nav>
          <p className="muted soonTitle">EM BREVE</p>
          {SOON.map((s) => (
            <div className="nav disabled" key={s}>{s}</div>
          ))}
          <form action={logout} className="profile">
            <div className="dim" style={{ fontSize: 12, padding: '0 10px 4px', wordBreak: 'break-all' }}>{me.email}</div>
            <button className="linkBtn">Sair</button>
          </form>
        </>
      }
    >
      {children}
    </AppShell>
  );
}
