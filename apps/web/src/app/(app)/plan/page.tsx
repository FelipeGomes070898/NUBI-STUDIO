import { Flash, type Search } from '@/components/Flash';
import { requireSession } from '@/lib/auth';
import { fmtDate } from '@/lib/labels';
import { getQuota, listPlans } from '@/server/billing/plans';
import { getWorkspace } from '@/server/workspace';

export const dynamic = 'force-dynamic';

const brl = (cents: number) => (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const usd = (cents: number) => (cents / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' });

export default async function PlanPage({ searchParams }: { searchParams: Search }) {
  const q = await searchParams;
  const me = await requireSession();
  const ws = await getWorkspace();
  const [quota, plans] = await Promise.all([getQuota(ws.id), listPlans()]);
  const owner = me.role === 'SUPER_ADMIN'; // dono vê em dólar; cliente vê em reais
  const price = (p: { priceUsdCents: number; priceBrlCents: number }) => (owner ? usd(p.priceUsdCents) : brl(p.priceBrlCents));
  return (
    <>
      <div className="pageHead">
        <div>
          <h1>Meu plano</h1>
          <p>Cada vídeo consome créditos: 1 crédito por minuto de vídeo final. Os créditos do plano entram uma vez por mês, e há um limite de vídeos por semana (janela de 7 dias).</p>
        </div>
      </div>
      <Flash ok={q.ok} error={q.error} />

      {quota.exempt ? (
        <div className="card"><h3>Equipe do sistema</h3><p className="dim">Seu perfil produz sem plano, sem limite semanal e sem cobrança de créditos.</p></div>
      ) : (
        <div className="grid">
          <div className="card"><p className="dim">Plano atual</p><h2>{quota.plan?.name ?? 'Sem plano'}</h2></div>
          <div className="card"><p className="dim">Créditos disponíveis</p><h2>{quota.balance}</h2></div>
          <div className="card">
            <p className="dim">Vídeos nesta semana</p>
            <h2>{quota.weeklyUsed}{quota.weeklyMax ? ` / ${quota.weeklyMax}` : ''}</h2>
            {quota.nextSlotAt && quota.weeklyMax && quota.weeklyUsed >= quota.weeklyMax && <p className="dim">Próxima vaga: {fmtDate(quota.nextSlotAt)}</p>}
          </div>
          <div className="card"><p className="dim">Duração máxima</p><h2>{quota.maxDurationSec ? `${Math.floor(quota.maxDurationSec / 60)} min` : '—'}</h2></div>
        </div>
      )}

      <h3 style={{ marginTop: 18 }}>Planos disponíveis</h3>
      <div className="grid">
        {plans.filter((p) => p.isActive).map((p) => (
          <div className="card" key={p.id}>
            <h3>{p.name} {quota.plan?.id === p.id && <span className="badge ok">atual</span>}</h3>
            <h2>{price(p)}<small className="dim"> / mês</small></h2>
            <ul>
              <li>{p.monthlyCredits} créditos por mês (≈ {p.monthlyCredits} min de vídeo)</li>
              <li>até {p.maxVideosPerWeek} vídeos por semana</li>
              <li>vídeos de até {Math.floor(p.maxDurationSec / 60)} minutos</li>
            </ul>
          </div>
        ))}
      </div>
      <p className="dim" style={{ marginTop: 12 }}>Para mudar de plano ou pedir créditos extras, fale com o administrador. O pagamento automático ainda não está ligado.</p>
    </>
  );
}
