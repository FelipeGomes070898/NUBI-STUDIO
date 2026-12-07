import { describe, expect, it, vi } from 'vitest';
import { ProviderError } from '../types';
import { AnthropicAdapter } from './anthropic';

const json = (body: unknown, init: ResponseInit = {}) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' }, ...init });
const make = (f: typeof fetch) => new AnthropicAdapter({ baseUrl: 'https://api.anthropic.test/', apiKey: 'sk-ant-test-1234', fetch: f });

describe('AnthropicAdapter (Claude)', () => {
  it('manda a chave em x-api-key (nunca na URL) e a versão da API; lista modelos com paginação', async () => {
    const f = vi.fn(async (url: string) =>
      url.includes('after_id')
        ? json({ data: [{ id: 'claude-b', display_name: 'Claude B' }], has_more: false })
        : json({ data: [{ id: 'claude-a', display_name: 'Claude A' }], has_more: true, last_id: 'claude-a' }),
    );
    const models = await make(f as unknown as typeof fetch).listModels();
    expect(models).toEqual([
      { providerModelId: 'claude-a', displayName: 'Claude A', modalities: ['TEXT'] },
      { providerModelId: 'claude-b', displayName: 'Claude B', modalities: ['TEXT'] },
    ]);
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.anthropic.test/v1/models?limit=100');
    expect(url).not.toContain('sk-ant');
    expect(init.headers).toMatchObject({ 'x-api-key': 'sk-ant-test-1234', 'anthropic-version': '2023-06-01' });
    expect(init.redirect).toBe('error');
  });

  it('gera texto: system no campo próprio, junta os blocos de texto e lê o uso', async () => {
    const f = vi.fn(async () => json({ id: 'msg_1', content: [{ type: 'text', text: 'Olá ' }, { type: 'text', text: 'mundo' }], usage: { input_tokens: 12, output_tokens: 7 } }));
    const r = await make(f as unknown as typeof fetch).generateText({ model: 'claude-a', prompt: 'oi', system: 'seja breve', maxOutputTokens: 300, temperature: 2 });
    expect(r).toMatchObject({ text: 'Olá mundo', inputTokens: 12, outputTokens: 7, requestId: 'msg_1' });
    const body = JSON.parse((f.mock.calls[0] as unknown as [string, RequestInit])[1].body as string);
    expect(body).toEqual({ model: 'claude-a', max_tokens: 300, system: 'seja breve', temperature: 1, messages: [{ role: 'user', content: 'oi' }] });
  });

  it('erros viram mensagens claras sem vazar a chave; imagem e áudio são recusados', async () => {
    const bad = make((async () => json({ error: { message: 'invalid x-api-key' } }, { status: 401 })) as unknown as typeof fetch);
    await expect(bad.generateText({ model: 'm', prompt: 'p' })).rejects.toThrow(/HTTP 401 \(chave de API inválida\)/);
    const h = await bad.healthCheck();
    expect(h.ok).toBe(false);
    expect(h.error).not.toContain('sk-ant-test');
    await expect(bad.generateImage({ model: 'm', prompt: 'p' })).rejects.toBeInstanceOf(ProviderError);
    const empty = make((async () => json({ content: [], stop_reason: 'refusal' })) as unknown as typeof fetch);
    await expect(empty.generateText({ model: 'm', prompt: 'p' })).rejects.toThrow(/não devolveu texto/);
  });
});
