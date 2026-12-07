import Link from 'next/link';
import { Flash, type Search } from '@/components/Flash';
import { listPreps } from '@/server/warmup/prep';
import { getWorkspace } from '@/server/workspace';

export const dynamic = 'force-dynamic';
const STATUS = { NOT_STARTED: ['não iniciado', 'off'], IN_PROGRESS: ['em preparação', 'warn'], READY: ['pronto para publicar', 'ok'] } as const;

export default async function WarmupPage({ searchParams }: { searchParams: Search }) {
  const q = await searchParams;
  const ws = await getWorkspace();
  const preps = await listPreps(ws.id);
  const ready = preps.filter((p) => p.status === 'READY').length;
  return (
    <>
      <div className="pageHead"><div><h1>Preparação de canais</h1>
        <p>Organiza tudo o que um canal novo precisa antes da 1ª publicação: segurança, configuração, pesquisa de nicho, plano editorial e relatório de prontidão. O sistema <b>não</b> assiste, curte, comenta nem se inscreve por você: isso é tráfego artificial e o YouTube pune. As interações são suas, de verdade.</p></div></div>
      <Flash ok={q.ok} error={q.error} />
      <div className="grid g4">
        <div className="stat"><small>Canais</small><strong>{preps.length}</strong></div>
        <div className="stat"><small>Prontos</small><strong>{ready}</strong></div>
        <div className="stat"><small>Em preparação</small><strong>{preps.filter((p) => p.status === 'IN_PROGRESS').length}</strong></div>
        <div className="stat"><small>Não iniciados</small><strong>{preps.filter((p) => p.status === 'NOT_STARTED').length}</strong></div>
      </div>
      <div className="card" style={{ marginTop: 14, padding: 0 }}>
        {preps.length === 0 ? <div className="empty">Nenhum canal do YouTube. Conecte um em <Link href="/accounts">Contas sociais</Link>: a preparação começa sozinha.</div> : (
          <table><thead><tr><th>Canal</th><th>Progresso</th><th>Status</th><th>Próxima pendência</th><th /></tr></thead><tbody>
            {preps.map((p) => {
              const [l, t] = STATUS[p.status];
              return <tr key={p.id}>
                <td><Link href={`/warmup/${p.accountId}`}><strong>{p.account.displayName}</strong></Link><div className="dim" style={{ fontSize: 11 }}>{p.niche || 'nicho não definido'}</div></td>
                <td style={{ minWidth: 140 }}><div style={{ background: 'var(--line, #2a2f3a)', borderRadius: 6, height: 8 }}><div style={{ width: `${p.percent}%`, height: 8, borderRadius: 6, background: 'var(--ok, #4ade80)' }} /></div><small>{p.percent}%</small></td>
                <td><span className={`badge ${t}`}>{l}</span></td>
                <td style={{ fontSize: 12 }}>{p.pending[0]?.label ?? '—'}</td>
                <td><Link className="btn secondary small" href={`/warmup/${p.accountId}`}>Abrir</Link></td>
              </tr>;
            })}
          </tbody></table>
        )}
      </div>
    </>
  );
}
