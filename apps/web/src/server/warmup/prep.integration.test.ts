/** Integração (Postgres real): preparação de canais — checklist, API do YouTube simulada, isolamento e prontidão. Requer TEST_DATABASE_URL. */
import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const url = process.env.TEST_DATABASE_URL;
const d = url ? describe : describe.skip;

d('preparação de canais (Postgres real)', () => {
  let db: typeof import('@social-manager/db');
  let prep: typeof import('./prep');
  let crypto: typeof import('../crypto');

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    process.env.ENCRYPTION_KEY = randomBytes(32).toString('base64');
    process.env.GOOGLE_CLIENT_ID = 'test-id';
    process.env.GOOGLE_CLIENT_SECRET = 'test-secret';
    db = await import('@social-manager/db');
    prep = await import('./prep');
    crypto = await import('../crypto');
  });
  afterAll(async () => db?.prisma.$disconnect());
  beforeEach(async () => {
    await db.prisma.$executeRawUnsafe(`TRUNCATE "Workspace" CASCADE`);
    for (const id of ['wsA', 'wsB']) await db.prisma.workspace.create({ data: { id, name: id, wallet: { create: {} } } });
  });

  const account = (workspaceId: string, name: string, connected = true) => db.prisma.socialAccount.create({
    data: {
      workspaceId, platform: 'YOUTUBE', displayName: name, platformAccountId: `UC_${name}`,
      connectionStatus: connected ? 'CONNECTED' : 'PENDING_AUTH',
      ...(connected ? { tokenCiphertext: crypto.encryptSecret('tok'), refreshTokenCiphertext: crypto.encryptSecret('ref'), tokenExpiresAt: new Date(Date.now() + 3600_000), scopes: ['https://www.googleapis.com/auth/youtube.upload', 'https://www.googleapis.com/auth/youtube.readonly'] } : {}),
    },
  });
  const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200 });
  const yt = (over: Record<string, unknown> = {}) => (async (u: string) => {
    if (u.includes('/playlists')) return json({ pageInfo: { totalResults: 2 }, items: [] });
    return json({ items: [{ snippet: { title: 'Canal Novo', description: 'x'.repeat(80), country: 'BR', publishedAt: new Date(Date.now() - 20 * 86400_000).toISOString(), ...over }, statistics: { videoCount: '0', subscriberCount: '12' }, brandingSettings: { image: { bannerExternalUrl: 'https://img/banner' } } }] });
  }) as unknown as typeof fetch;

  it('detecta canais novos, cria o checklist uma única vez e isola por workspace', async () => {
    const a = await account('wsA', 'A');
    await account('wsB', 'B');
    expect(await prep.detectNewChannels('wsA')).toBe(1);
    expect(await prep.detectNewChannels('wsA')).toBe(0);
    expect(await db.prisma.channelPrepItem.count({ where: { prepId: (await db.prisma.channelPrep.findFirstOrThrow({ where: { accountId: a.id } })).id } })).toBeGreaterThan(15);
    expect((await prep.listPreps('wsA')).map((p) => p.account.displayName)).toEqual(['A']);
    await expect(prep.ensurePrep('wsB', a.id)).rejects.toThrow(/não encontrado/);
    await expect(prep.getPrep('wsB', a.id)).rejects.toThrow(/não encontrado/);
  });

  it('lê o canal pela API: itens automáticos, canal novo, data de criação; manuais por confirmação', async () => {
    const a = await account('wsA', 'A');
    await prep.refreshChannel('wsA', a.id, 'eu@x.com', yt());
    const d = await prep.getPrep('wsA', a.id);
    const done = new Set(d.prep.items.filter((i) => i.done).map((i) => i.key));
    expect([...done].sort()).toEqual(['banner', 'connected', 'country', 'description', 'name', 'playlists', 'scopes']);
    expect(d.prep.isNewChannel).toBe(true);
    expect(d.prep.channelCreatedAt).toBeInstanceOf(Date);
    await expect(prep.setItem('wsA', a.id, 'banner', true)).rejects.toThrow(/automaticamente/);
    await expect(prep.setItem('wsA', a.id, 'nada', true)).rejects.toThrow(/inválido/);
    await prep.setItem('wsA', a.id, 'twofa', true, 'eu@x.com');
    const after = await prep.getPrep('wsA', a.id);
    expect(after.percent).toBeGreaterThan(d.percent);
    expect(after.prep.events.some((e) => /duas etapas/.test(e.message))).toBe(true);
    // sem OAuth: não consegue ler e avisa
    const b = await account('wsA', 'B', false);
    await expect(prep.refreshChannel('wsA', b.id, null, yt())).rejects.toThrow(/não está conectada/);
  });

  it('prontidão: só fica pronto com todos os itens; relatório lista pendências; desmarcar volta atrás', async () => {
    const a = await account('wsA', 'A');
    await prep.refreshChannel('wsA', a.id, null, yt());
    let r = await prep.readinessReport('wsA', a.id);
    expect(r.ready).toBe(false);
    expect(r.pending.map((p) => p.key)).toContain('twofa');
    expect(r.pending.map((p) => p.key)).toContain('research');
    const p = await db.prisma.channelPrep.findFirstOrThrow({ where: { accountId: a.id } });
    // simula pesquisa, plano e 3 vídeos
    await db.prisma.channelPrep.update({ where: { id: p.id }, data: { nicheReportId: 'job1', plan: { strategy: 's', topics: [{ title: 'T1', theme: 't', thumbnailIdea: 'i', description: 'd', keywords: ['k'], hashtags: ['#h'] }], calendar: [] } } });
    for (let i = 0; i < 3; i++) await db.prisma.videoProject.create({ data: { workspaceId: 'wsA', accountId: a.id, prompt: `video ${i} exemplo`, targetSeconds: 60, status: 'READY', aspect: '9:16' } });
    for (const k of ['twofa', 'recovery', 'verified', 'notices', 'avatar', 'links', 'homepage', 'features', 'watched', 'copyright', 'publishSettings']) await prep.setItem('wsA', a.id, k, true);
    r = await prep.readinessReport('wsA', a.id);
    expect(r).toMatchObject({ ready: true, percent: 100, status: 'READY' });
    expect((await db.prisma.channelPrep.findUniqueOrThrow({ where: { id: p.id } })).readyAt).not.toBeNull();
    await prep.setItem('wsA', a.id, 'twofa', false);
    r = await prep.readinessReport('wsA', a.id);
    expect(r.ready).toBe(false);
    expect((await db.prisma.channelPrep.findUniqueOrThrow({ where: { id: p.id } })).readyAt).toBeNull();
  });

  it('perfil: valida idioma e limpa texto; criar vídeo exige tema existente', async () => {
    const a = await account('wsA', 'A');
    await expect(prep.saveProfile('wsA', a.id, { niche: 'x', language: 'klingon', audience: '', contentType: '' })).rejects.toThrow(/Idioma/);
    await prep.saveProfile('wsA', a.id, { niche: '  finanças <b> pessoais ', language: 'es', audience: 'jovens', contentType: 'explicativo' });
    expect(await db.prisma.channelPrep.findFirstOrThrow({ where: { accountId: a.id } })).toMatchObject({ niche: 'finanças b pessoais', language: 'es' });
    await expect(prep.createVideoFromPlan('wsA', a.id, 0)).rejects.toThrow(/não encontrado/);
    await expect(prep.generatePlan('wsA', (await account('wsA', 'C')).id)).rejects.toThrow(/nicho/);
  });
});
