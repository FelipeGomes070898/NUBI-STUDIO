import { describe, expect, it } from 'vitest';
import { competitionOf, measurePhrase } from './niche';

const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200 });

describe('pesquisa de nicho: medição', () => {
  it('competitionOf: muitos canais grandes = alta; poucos ou vencedores pequenos = baixa', () => {
    expect(competitionOf(10, 15, 0)).toBe('alta');
    expect(competitionOf(2, 15, 0)).toBe('baixa');
    expect(competitionOf(10, 15, 4)).toBe('baixa');
    expect(competitionOf(6, 15, 1)).toBe('média');
    expect(competitionOf(0, 0, 0)).toBe('média');
  });

  it('mede uma busca: canais grandes, vencedores pequenos e views', async () => {
    const calls: string[] = [];
    const fetcher = (async (url: string) => {
      calls.push(url);
      if (url.includes('/search?')) return json({ items: [{ id: { videoId: 'a' } }, { id: { videoId: 'b' } }, { id: { videoId: 'c' } }] });
      if (url.includes('/videos?')) return json({ items: [
        { id: 'a', snippet: { channelId: 'big', channelTitle: 'Big', title: 'A', publishedAt: '2026-01-02T00:00:00Z' }, statistics: { viewCount: '900000' } },
        { id: 'b', snippet: { channelId: 'small', channelTitle: 'Small', title: 'B', publishedAt: '2026-02-02T00:00:00Z' }, statistics: { viewCount: '250000' } },
        { id: 'c', snippet: { channelId: 'hid', channelTitle: 'Hid', title: 'C', publishedAt: '2026-03-02T00:00:00Z' }, statistics: { viewCount: '1000' } },
      ] });
      return json({ items: [
        { id: 'big', statistics: { subscriberCount: '700000' } },
        { id: 'small', statistics: { subscriberCount: '10000' } },
        { id: 'hid', statistics: { hiddenSubscriberCount: true } },
      ] });
    }) as unknown as typeof fetch;
    const m = await measurePhrase('pay off debt', { key: 'k', lang: 'en', region: 'US', fetcher });
    expect(m).toMatchObject({ sample: 3, maxViews: 900000, medianViews: 250000, bigChannels: 1, smallWinners: 1 });
    expect(m.top[0]).toMatchObject({ channel: 'Big', subs: 700000 });
    expect(m.top.find((t) => t.channel === 'Small')!.ratio).toBe(25);
    expect(m.top.find((t) => t.channel === 'Hid')!.subs).toBeNull();
    expect(calls[0]).toContain('regionCode=US');
  });

  it('chave inválida vira erro claro; busca sem resultados não quebra', async () => {
    await expect(measurePhrase('x', { key: 'bad', fetcher: (async () => new Response('{}', { status: 403 })) as unknown as typeof fetch })).rejects.toThrow(/403/);
    const empty = await measurePhrase('x', { key: 'k', fetcher: (async () => json({ items: [] })) as unknown as typeof fetch });
    expect(empty).toMatchObject({ sample: 0, competition: 'média' });
  });
});
