import { requirePermission } from '@/lib/auth';
import { fmtDate } from '@/lib/labels';
import { listAudit } from '@/server/audit';

export const dynamic = 'force-dynamic';

export default async function AuditPage() {
  await requirePermission('audit.view');
  const rows = await listAudit(200);
  return (
    <>
      <div className="pageHead">
        <div>
          <h1>Auditoria</h1>
          <p>Quem fez o quê e quando: entradas, mudanças de usuário e de perfil. Os últimos 200 registros. Senhas, chaves e tokens nunca são gravados aqui.</p>
        </div>
      </div>
      <div className="card" style={{ padding: 0 }}>
        <table>
          <thead><tr><th>Quando</th><th>Quem</th><th>Ação</th><th>Alvo</th><th>Detalhes</th></tr></thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={5} className="dim">Nenhum registro ainda.</td></tr>}
            {rows.map((r) => (
              <tr key={r.id}>
                <td>{fmtDate(r.createdAt)}</td>
                <td>{r.actorEmail ?? <span className="dim">{r.actorId ? 'usuário removido' : '—'}</span>}</td>
                <td><code>{r.action}</code></td>
                <td>{r.targetType ? `${r.targetType} ${r.targetId ?? ''}` : ''}</td>
                <td className="dim">{r.meta ? JSON.stringify(r.meta) : ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
