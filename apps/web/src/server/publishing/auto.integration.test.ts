/** Postagem automática dos vídeos do Estúdio + calendário (Postgres real, publicadores simulados). Requer TEST_DATABASE_URL. */
import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Publisher } from './types';

const url = process.env.TEST_DATABASE_URL;
const d = url ? describe : describe.skip;
const BLOB = 'https://abc123.public.blob.vercel-storage.com/studio/v.mp4';
const NOW = new Date('2026-12-03T15:00:00Z'); // 12:00 em Brasília (quinta)
const SP = 'America/Sao_Paulo';

d('postagem automática e calendário', () => {
  let db: typeof import('@social-manager/db');
  let auto: typeof import('./auto');
  let manage: typeof import('./manage');
  const ws = 'ws_default';
  const stub = (platform: 'YOUTUBE' | 'TIKTOK' | 'INSTAGRAM' | 'FACEBOOK'): Publisher => ({ platform, validate: (i) => (i.title.trim() ? [] : ['O título é obrigatório.']), publish: async () => ({ platformPostId: 'x' }) });
  const registry = () => ({ YOUTUBE: stub('YOUTUBE'), TIKTOK: stub('TIKTOK'), INSTAGRAM: stub('INSTAGRAM'), FACEBOOK: stub('FACEBOOK') });
  let yt = '', tt = '', ig = '', groupId = '';

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    process.env.ENCRYPTION_KEY = randomBytes(32).toString('base64');
    db = await import('@social-manager/db');
    auto = await import('./auto');
    manage = await import('./manage');
  });
  afterAll(async () => db?.prisma.$disconnect());
  beforeEach(async () => {
    await db.prisma.$executeRawUnsafe(`TRUNCATE "Workspace" CASCADE`);
    await db.prisma.workspace.create({ data: { id: ws, name: 't', wallet: { create: {} } } });
    const mk = (platform: 'YOUTUBE' | 'TIKTOK' | 'INSTAGRAM', displayName: string, connectionStatus: 'CONNECTED' | 'EXPIRED' = 'CONNECTED') =>
      db.prisma.socialAccount.create({ data: { workspaceId: ws, platform, displayName, platformAccountId: `p-${displayName}`, connectionStatus, tokenCiphertext: 'x', scopes: [] } });
    yt = (await mk('YOUTUBE', 'Canal YT')).id; tt = (await mk('TIKTOK', 'Perfil TT')).id; ig = (await mk('INSTAGRAM', 'Perfil IG', 'EXPIRED')).id;
    groupId = (await db.prisma.accountGroup.create({ data: { workspaceId: ws, name: 'Marca', memberships: { create: [{ socialAccountId: yt }, { socialAccountId: tt }, { socialAccountId: ig }] } } })).id;
  });

  async function readyProject(o: Partial<{ accountId: string | null; groupId: string | null; publishMode: string; publishAt: Date | null; mediaUrl: string | null; publishTime: string }> = {}) {
    const media = await db.prisma.mediaAsset.create({ data: { workspaceId: ws, name: 'v.mp4', storageKey: 'studio/v.mp4', url: o.mediaUrl === undefined ? BLOB : o.mediaUrl, mimeType: 'video/mp4', sizeBytes: BigInt(5_000_000), width: 720, height: 1280, durationSec: 20, format: 'VERTICAL_9_16' } });
    return db.prisma.videoProject.create({
      data: {
        workspaceId: ws, groupId: o.groupId === undefined ? groupId : o.groupId, accountId: o.accountId ?? null, prompt: 'ideia do vídeo', targetSeconds: 20, aspect: '9:16', status: 'READY',
        titles: ['Título A'], selectedTitle: 'Título A', description: 'Descrição pronta', tags: ['a', 'b'], hashtags: ['#a', '#b'], finalMediaId: media.id,
        publishMode: o.publishMode ?? 'NEXT_DAY', publishAt: o.publishAt ?? null, timezone: SP, ...(o.publishTime ? { publishTime: o.publishTime } : {}),
      },
    });
  }
  const schedule = (id: string, extra: Parameters<typeof auto.autoSchedulePublication>[1] = {}) => auto.autoSchedulePublication(id, { now: NOW, registry: registry(), ...extra });

  it('grupo: agenda para amanhã 08:30 (Brasília) nas contas conectadas e avisa quem ficou de fora', async () => {
    const p = await readyProject();
    const r = (await schedule(p.id))!;
    expect(r.scheduledAt!.toISOString()).toBe('2026-12-04T11:30:00.000Z');
    const pub = await db.prisma.publication.findUniqueOrThrow({ where: { id: r.publicationIds[0]! }, include: { targets: true } });
    expect(pub).toMatchObject({ title: 'Título A', status: 'SCHEDULED', autoScheduled: true, videoProjectId: p.id, tags: ['a', 'b'], groupIds: [groupId] });
    expect(pub.body).toBe('Descrição pronta\n\n#a #b');
    expect(pub.targets.map((t) => t.socialAccountId).sort()).toEqual([yt, tt].sort());
    expect(pub.targets.every((t) => t.status === 'SCHEDULED' && t.scheduledAt!.getTime() === pub.scheduledAt!.getTime())).toBe(true);
    const after = await db.prisma.videoProject.findUniqueOrThrow({ where: { id: p.id } });
    expect(after.publicationIds).toEqual([pub.id]);
    expect(after.publishNote).toMatch(/Agendado para 04\/12\/2026.*08:30.*2 conta/);
    expect(after.publishNote).toMatch(/Ficaram de fora.*Perfil IG/);
    expect(after.publishNote).toMatch(/até 60 min/);
    // idempotente: chamar de novo não duplica
    await schedule(p.id);
    expect(await db.prisma.publication.count()).toBe(1);
  });

  it('perfil/canal: só aquela conta; horário padrão personalizado', async () => {
    const p = await readyProject({ accountId: yt, groupId: null, publishTime: '18:45' });
    const r = (await schedule(p.id))!;
    expect(r.scheduledAt!.toISOString()).toBe('2026-12-04T21:45:00.000Z');
    expect((await db.prisma.publicationTarget.findMany({ where: { publicationId: r.publicationIds[0] } })).map((t) => t.socialAccountId)).toEqual([yt]);
  });

  it('uma postagem por dia por conta: o segundo vídeo vai para o próximo dia livre', async () => {
    const a = (await schedule((await readyProject({ accountId: yt, groupId: null })).id))!;
    const b = (await schedule((await readyProject({ accountId: yt, groupId: null })).id))!;
    const c = (await schedule((await readyProject({ accountId: yt, groupId: null })).id))!;
    expect([a, b, c].map((x) => x.scheduledAt!.toISOString())).toEqual(['2026-12-04T11:30:00.000Z', '2026-12-05T11:30:00.000Z', '2026-12-06T11:30:00.000Z']);
    expect(b.note).toMatch(/Empurrado 1 dia/);
    // outra conta não é afetada
    const other = (await schedule((await readyProject({ accountId: tt, groupId: null })).id))!;
    expect(other.scheduledAt!.toISOString()).toBe('2026-12-04T11:30:00.000Z');
  });

  it('horário escolhido (mesmo dia): respeitado e não empurrado; se já passou, vai para o próximo dia', async () => {
    const at = new Date('2026-12-03T22:00:00Z'); // hoje 19:00 em Brasília
    const ok = (await schedule((await readyProject({ accountId: tt, groupId: null, publishMode: 'AT', publishAt: at })).id))!;
    expect(ok.scheduledAt!.toISOString()).toBe(at.toISOString());
    const past = (await schedule((await readyProject({ accountId: yt, groupId: null, publishMode: 'AT', publishAt: new Date('2026-12-03T14:00:00Z') })).id))!;
    expect(past.scheduledAt!.toISOString()).toBe('2026-12-04T14:00:00.000Z');
    expect(past.note).toMatch(/já tinha passado/);
  });

  it('nunca derruba o vídeo: sem conta conectada, sem Blob, modo "não agendar" ou título recusado só deixam uma explicação', async () => {
    await db.prisma.socialAccount.updateMany({ data: { connectionStatus: 'EXPIRED' } });
    const a = await readyProject();
    expect((await schedule(a.id))!.note).toMatch(/nenhuma conta conectada/);
    await db.prisma.socialAccount.updateMany({ where: { id: { in: [yt, tt] } }, data: { connectionStatus: 'CONNECTED' } });
    const b = await readyProject({ mediaUrl: null });
    expect((await schedule(b.id))!.note).toMatch(/só em disco/);
    const c = await readyProject({ publishMode: 'NONE' });
    expect(await schedule(c.id)).toBeNull();
    const e = await readyProject({ groupId: null });
    expect((await schedule(e.id))!.note).toMatch(/perfil, canal ou grupo/);
    const f = await readyProject();
    await db.prisma.videoProject.update({ where: { id: f.id }, data: { selectedTitle: ' ', titles: [] } });
    expect((await schedule(f.id))!.note).toMatch(/Sem agendar: .*título/i);
    expect(await db.prisma.publication.count()).toBe(0);
    for (const x of [a, b, e, f]) expect((await db.prisma.videoProject.findUniqueOrThrow({ where: { id: x.id } })).status).toBe('READY');
  });

  describe('remarcar, editar e cancelar', () => {
    const edit = (id: string, o: Partial<Parameters<typeof manage.updateScheduledPublication>[2]> = {}) =>
      manage.updateScheduledPublication(ws, id, { title: 'Novo título', body: 'Nova descrição', tags: ['x', '#y'], timezone: SP, now: NOW, ...o }, registry());

    it('muda horário e textos (e os destinos acompanham); recusa conflito, passado, vazio e travada na última hora', async () => {
      const r = (await schedule((await readyProject({ accountId: yt, groupId: null })).id))!;
      const id = r.publicationIds[0]!;
      const when = new Date('2026-12-05T20:00:00Z');
      await edit(id, { scheduledAt: when });
      const pub = await db.prisma.publication.findUniqueOrThrow({ where: { id }, include: { targets: true } });
      expect(pub).toMatchObject({ title: 'Novo título', body: 'Nova descrição', tags: ['x', 'y'] });
      expect(pub.scheduledAt!.toISOString()).toBe(when.toISOString());
      expect(pub.targets[0]!.scheduledAt!.toISOString()).toBe(when.toISOString());

      // conflito com outra publicação da mesma conta (30 min depois) — e o próprio item não conta como conflito
      const other = (await schedule((await readyProject({ accountId: yt, groupId: null })).id))!; // vai para 04/12 08:30
      await expect(edit(other.publicationIds[0]!, { scheduledAt: new Date(when.getTime() + 30 * 60_000) })).rejects.toThrow(/muito próximo/);
      await edit(other.publicationIds[0]!, { scheduledAt: new Date(when.getTime() + 30 * 60_000), ignoreGap: true });
      await edit(id, { scheduledAt: when }); // mesmo horário do próprio item: ok

      await expect(edit(id, { scheduledAt: new Date(NOW.getTime() + 10_000) })).rejects.toThrow(/1 minuto no futuro/);
      await expect(edit(id, { title: '  ' })).rejects.toThrow(/título é obrigatório/);
      await expect(manage.updateScheduledPublication('outro', id, { title: 'x', body: '', tags: [] }, registry())).rejects.toThrow(/não encontrada/);

      // travada: falta menos de 60 min para sair
      await expect(edit(id, { now: new Date(when.getTime() - 30 * 60_000) })).rejects.toThrow(/Travada: faltam 30 min/);
      await edit(id, { now: new Date(when.getTime() - 61 * 60_000), title: 'Ainda dá' });
      expect((await manage.getPublication(ws, id))!.title).toBe('Ainda dá');
      expect(manage.editWindow(when, new Date(when.getTime() - 59 * 60_000)).open).toBe(false);
    });

    it('cancelar libera o dia; não edita nem cancela o que já saiu', async () => {
      const r = (await schedule((await readyProject({ accountId: yt, groupId: null })).id))!;
      const id = r.publicationIds[0]!;
      await manage.cancelPublication(ws, id);
      expect((await manage.getPublication(ws, id))!.status).toBe('CANCELLED');
      await expect(manage.cancelPublication(ws, id)).rejects.toThrow(/ainda está agendado/);
      await expect(edit(id)).rejects.toThrow(/ainda está agendada/);
      // o dia 04/12 ficou livre de novo
      const again = (await schedule((await readyProject({ accountId: yt, groupId: null })).id))!;
      expect(again.scheduledAt!.toISOString()).toBe('2026-12-04T11:30:00.000Z');
    });
  });

  it('calendário: itens do mês por dia (fuso do usuário), vídeos em criação que vão entrar e dias sem postagem', async () => {
    const r = (await schedule((await readyProject({ accountId: yt, groupId: null })).id))!;
    await db.prisma.videoProject.create({ data: { workspaceId: ws, accountId: tt, prompt: 'em criação', targetSeconds: 10, aspect: '9:16', status: 'GENERATING', publishMode: 'NEXT_DAY' } });
    const cal = await manage.getCalendar(ws, new Date('2026-12-01T03:00:00Z'), new Date('2027-01-01T03:00:00Z'));
    expect(cal.items).toHaveLength(1);
    expect(cal.items[0]).toMatchObject({ id: r.publicationIds[0], title: 'Título A', auto: true, kind: 'POST' });
    expect(cal.items[0]!.accounts).toEqual([{ name: 'Canal YT', platform: 'YOUTUBE', status: 'SCHEDULED' }]);
    expect(cal.upcoming).toHaveLength(1);
    expect([...manage.groupByDay(cal.items, SP).keys()]).toEqual(['2026-12-04']);
    expect((await manage.getCalendar(ws, new Date('2026-12-01T03:00:00Z'), new Date('2027-01-01T03:00:00Z'), tt)).items).toHaveLength(0);

    const gaps = await manage.emptyDays(ws, 3, SP, NOW); // 04, 05, 06/12
    expect(gaps.find((g) => g.id === yt)!.empty).toEqual(['2026-12-05', '2026-12-06']);
    expect(gaps.find((g) => g.id === tt)!.empty).toEqual(['2026-12-04', '2026-12-05', '2026-12-06']);
    expect(gaps.some((g) => g.id === ig)).toBe(false); // não conectada
  });
});
