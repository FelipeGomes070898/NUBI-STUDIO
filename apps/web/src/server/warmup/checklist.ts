/** Checklist de preparação. "auto" = verificado pela API oficial do YouTube; sem "auto" = confirmação do dono. */
export type Snapshot = {
  title: string; description: string; country: string | null; bannerUrl: string | null; keywords: string | null;
  customUrl: string | null; publishedAt: string | null; videoCount: number; subscriberCount: number | null; playlists: number;
};
export type Ctx = { connected: boolean; scopes: string[]; snapshot: Snapshot | null; nicheReportId: string | null; hasPlan: boolean; preparedVideos: number };
export type Def = { key: string; stage: 1 | 2 | 3 | 4 | 5; label: string; help: string; auto?: (c: Ctx) => boolean };

export const STAGES: Record<number, string> = { 1: 'Segurança e verificação', 2: 'Configuração do canal', 3: 'Pesquisa do nicho', 4: 'Preparação editorial', 5: 'Análise de prontidão' };

export const CHECKLIST: Def[] = [
  { key: 'connected', stage: 1, label: 'Conta conectada ao YouTube', help: 'Conecte o canal em Contas sociais (OAuth).', auto: (c) => c.connected },
  { key: 'scopes', stage: 1, label: 'Permissões de publicar e ler o canal', help: 'A integração precisa de upload e leitura. Reconecte se faltar.', auto: (c) => c.scopes.some((s) => s.endsWith('youtube.upload')) && c.scopes.some((s) => s.endsWith('youtube.readonly')) },
  { key: 'twofa', stage: 1, label: 'Verificação em duas etapas ativada na conta Google', help: 'Ative em myaccount.google.com/security. O sistema não consegue ler isso: confirme você mesmo.' },
  { key: 'recovery', stage: 1, label: 'E-mail e telefone de recuperação configurados', help: 'Configure em myaccount.google.com/security e confirme aqui.' },
  { key: 'verified', stage: 1, label: 'Canal verificado por telefone (vídeos longos e miniatura própria)', help: 'Verifique em youtube.com/verify.' },
  { key: 'notices', stage: 1, label: 'Sem avisos ou restrições no YouTube Studio', help: 'Abra o Studio → Configurações → Canal → Status e recursos e confira.' },
  { key: 'name', stage: 2, label: 'Nome do canal definido', help: 'Escolha um nome claro e ligado ao nicho.', auto: (c) => !!c.snapshot?.title },
  { key: 'avatar', stage: 2, label: 'Foto de perfil personalizada', help: 'Envie uma imagem de 800×800 px. A API não informa se é a padrão: confirme.' },
  { key: 'banner', stage: 2, label: 'Banner do canal', help: 'Envie um banner de 2560×1440 px.', auto: (c) => !!c.snapshot?.bannerUrl },
  { key: 'description', stage: 2, label: 'Descrição do canal (50+ caracteres)', help: 'Explique o que o canal entrega e com que frequência posta.', auto: (c) => (c.snapshot?.description.trim().length ?? 0) >= 50 },
  { key: 'country', stage: 2, label: 'País definido', help: 'Studio → Configurações → Canal → Informações básicas.', auto: (c) => !!c.snapshot?.country },
  { key: 'links', stage: 2, label: 'Links externos e contato', help: 'Adicione links e e-mail comercial na aba Sobre.' },
  { key: 'homepage', stage: 2, label: 'Página inicial personalizada', help: 'Studio → Personalização → Layout.' },
  { key: 'playlists', stage: 2, label: 'Ao menos 1 playlist criada', help: 'Organize os temas em playlists.', auto: (c) => (c.snapshot?.playlists ?? 0) >= 1 },
  { key: 'features', stage: 2, label: 'Público e recursos configurados (feito para crianças: não/sim, idioma padrão)', help: 'Studio → Configurações → Canal e Upload de vídeos.' },
  { key: 'research', stage: 3, label: 'Pesquisa de nicho feita', help: 'Rode a pesquisa de nicho abaixo.', auto: (c) => !!c.nicheReportId },
  { key: 'watched', stage: 3, label: 'Assisti, eu mesmo, aos vídeos recomendados e anotei os padrões', help: 'Assista com a sua conta, de forma genuína. O sistema nunca faz isso por você.' },
  { key: 'plan', stage: 4, label: 'Plano editorial dos primeiros 30 dias gerado', help: 'Gere o plano abaixo.', auto: (c) => c.hasPlan },
  { key: 'firstVideos', stage: 4, label: '3 ou mais vídeos preparados para este canal', help: 'Crie vídeos pelo Estúdio escolhendo este canal.', auto: (c) => c.preparedVideos >= 3 },
  { key: 'copyright', stage: 5, label: 'Revisei direitos autorais (mídia, música, imagens)', help: 'Vídeos com mídia de terceiros levam crédito automático; confirme que revisou.' },
  { key: 'publishSettings', stage: 5, label: 'Configurações de publicação conferidas (categoria, visibilidade, idioma)', help: 'Revise os padrões de upload no Studio.' },
];

export const KEYS = CHECKLIST.map((c) => c.key);

export function readiness(items: Array<{ key: string; done: boolean }>) {
  const done = new Set(items.filter((i) => i.done).map((i) => i.key));
  const byStage = [1, 2, 3, 4, 5].map((stage) => {
    const defs = CHECKLIST.filter((c) => c.stage === stage);
    const d = defs.filter((c) => done.has(c.key)).length;
    return { stage, name: STAGES[stage]!, done: d, total: defs.length, complete: d === defs.length };
  });
  const pending = CHECKLIST.filter((c) => !done.has(c.key));
  const total = CHECKLIST.length;
  const percent = Math.round(((total - pending.length) / total) * 100);
  const status: 'NOT_STARTED' | 'IN_PROGRESS' | 'READY' = pending.length === 0 ? 'READY' : pending.length === total ? 'NOT_STARTED' : 'IN_PROGRESS';
  return { percent, status, byStage, pending: pending.map(({ key, stage, label, help }) => ({ key, stage, label, help })) };
}
