import { describe, expect, it, vi } from 'vitest';
import { ProviderError } from '../types';
import { OpenAICompatibleAdapter } from './openai-compatible';

const json = (body: unknown, init: ResponseInit = {}) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' }, ...init });
const make = (f: typeof fetch, o: Partial<ConstructorParameters<typeof OpenAICompatibleAdapter>[0]> = {}) =>
  new OpenAICompatibleAdapter({ baseUrl: 'https://gw.test/v1/', apiKey: 'sk-test-1234', fetch: f, retryDelayMs: 1, ...o });

describe('OpenAICompatibleAdapter', () => {
  it('envia a chave só no header e normaliza a URL base', async () => {
    const f = vi.fn(async () => json({ data: [{ id: 'gpt-x' }] }));
    await make(f as unknown as typeof fetch).listModels();
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://gw.test/v1/models');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer sk-test-1234');
    expect(init.redirect).toBe('error');
  });

  it('lista modelos inferindo modalidade e lendo preço do catálogo', async () => {
    const f = async () =>
      json({
        data: [
          { id: 'openai/gpt-5', name: 'GPT 5', pricing: { prompt: '0.000003', completion: '0.000015' } },
          { id: 'google/veo-3' },
          { id: 'openai/gpt-image-1' },
          { id: 'x/tts-1' },
          { id: 'a/b', architecture: { output_modalities: ['text', 'image'] } },
          { id: 'openai/gpt-5' },
        ],
      });
    const m = await make(f as unknown as typeof fetch).listModels();
    expect(m).toHaveLength(5); // duplicata removida
    expect(m[0]).toMatchObject({ providerModelId: 'openai/gpt-5', displayName: 'GPT 5', modalities: ['TEXT'] });
    expect(m[0]!.pricing).toEqual({ inputPerMTok: 3, outputPerMTok: 15 });
    // vídeo NUNCA só pelo nome: gateway compatível com a OpenAI não tem adapter de vídeo (google/veo-3 fica sem modalidade)
    expect(m.map((x) => x.modalities[0])).toEqual(['TEXT', undefined, 'IMAGE', 'AUDIO', 'TEXT']);
    expect(m[1]!.modalities).toEqual([]);
    expect(m[4]!.modalities).toEqual(['TEXT', 'IMAGE']);
  });

  it('gera texto lendo uso e custo informado', async () => {
    const f = vi.fn(async () => json({ id: 'req1', choices: [{ message: { content: 'Olá!' } }], usage: { prompt_tokens: 10, completion_tokens: 5, cost: 0.0004 } }));
    const r = await make(f as unknown as typeof fetch).generateText({ model: 'm', prompt: 'oi', system: 'sys', maxOutputTokens: 50 });
    expect(r).toEqual({ text: 'Olá!', inputTokens: 10, outputTokens: 5, reportedCost: 0.0004, requestId: 'req1' });
    const body = JSON.parse((f.mock.calls[0] as unknown as [string, RequestInit])[1].body as string);
    expect(body).toMatchObject({ model: 'm', max_tokens: 50, messages: [{ role: 'system', content: 'sys' }, { role: 'user', content: 'oi' }] });
  });

  it('gera imagem (b64 ou url) e áudio', async () => {
    const img = await make((async () => json({ data: [{ b64_json: 'QUJD' }] })) as unknown as typeof fetch).generateImage({ model: 'm', prompt: 'p' });
    expect(img.images[0]).toEqual({ b64: 'QUJD', url: undefined });
    const au = await make((async () => new Response(new Uint8Array([1, 2, 3]))) as unknown as typeof fetch).generateSpeech({ model: 'm', input: 'x' });
    expect(Array.from(au.audio)).toEqual([1, 2, 3]);
  });

  it('401 não repete e a mensagem não vaza a chave', async () => {
    const f = vi.fn(async () => json({ error: { message: 'bad key sk-test-1234' } }, { status: 401 }));
    const err = await make(f as unknown as typeof fetch).generateText({ model: 'm', prompt: 'p' }).catch((e) => e);
    expect(err).toBeInstanceOf(ProviderError);
    expect(f).toHaveBeenCalledTimes(1);
    expect(err.message).toMatch(/chave inválida/);
  });

  it('repete 429 com backoff e depois funciona', async () => {
    let n = 0;
    const f = vi.fn(async () => (++n < 3 ? json({ error: { message: 'slow down' } }, { status: 429 }) : json({ choices: [{ message: { content: 'ok' } }] })));
    const r = await make(f as unknown as typeof fetch).generateText({ model: 'm', prompt: 'p' });
    expect(r.text).toBe('ok');
    expect(f).toHaveBeenCalledTimes(3);
  });

  it('429 do Groq (limite de tokens/min): espera o tempo informado e tenta de novo', async () => {
    vi.useFakeTimers();
    try {
      let n = 0;
      const msg = 'Rate limit reached ... Please try again in 12.719999999s. Need more tokens?';
      const f = vi.fn(async () => (++n < 2 ? json({ error: { message: msg } }, { status: 429 }) : json({ choices: [{ message: { content: 'ok' } }] })));
      const p = make(f as unknown as typeof fetch).generateText({ model: 'm', prompt: 'p' });
      await vi.advanceTimersByTimeAsync(500);
      expect(f).toHaveBeenCalledTimes(1); // ainda esperando os ~13 s
      await vi.advanceTimersByTimeAsync(13_000);
      expect((await p).text).toBe('ok');
      expect(f).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('429 pedindo espera acima do teto (ex.: 5 min): não insiste', async () => {
    const f = vi.fn(async () => json({}, { status: 429, headers: { 'retry-after': '300' } }));
    await expect(make(f as unknown as typeof fetch).generateText({ model: 'm', prompt: 'p' })).rejects.toThrow(/429/);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('desiste do 429 após as tentativas e NÃO repete falha de rede (evita cobrança dupla)', async () => {
    const f429 = vi.fn(async () => json({}, { status: 429 }));
    await expect(make(f429 as unknown as typeof fetch, { retries: 1 }).generateText({ model: 'm', prompt: 'p' })).rejects.toThrow(/429/);
    expect(f429).toHaveBeenCalledTimes(2);
    const fNet = vi.fn(async () => { throw new TypeError('socket hang up'); });
    await expect(make(fNet as unknown as typeof fetch).generateImage({ model: 'm', prompt: 'p' })).rejects.toThrow(/rede/);
    expect(fNet).toHaveBeenCalledTimes(1);
  });

  it('healthCheck devolve ok/erro sem lançar', async () => {
    expect((await make((async () => json({ data: [] })) as unknown as typeof fetch).healthCheck()).ok).toBe(true);
    const bad = await make((async () => json({}, { status: 404 })) as unknown as typeof fetch).healthCheck();
    expect(bad.ok).toBe(false);
    expect(bad.error).toMatch(/URL base/);
  });

  describe('imagem com personagem de referência', () => {
    const PNG = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));
    const router = (calls: string[], edits: () => Response) => (async (url: string | URL | Request) => {
      const u = String(url);
      calls.push(u);
      if (u.endsWith('/ref.png')) return new Response(PNG, { headers: { 'content-type': 'image/png' } });
      if (u.endsWith('/ref.txt')) return new Response('x', { headers: { 'content-type': 'text/plain' } });
      if (u.endsWith('/images/edits')) return edits();
      if (u.endsWith('/images/generations')) return json({ data: [{ b64_json: 'R0VO' }] });
      return new Response('{}', { status: 404 });
    }) as unknown as typeof fetch;

    it('usa /images/edits com as imagens do personagem (multipart)', async () => {
      const calls: string[] = [];
      const f = vi.fn(router(calls, () => json({ data: [{ b64_json: 'RURJVA==' }] })));
      const r = await make(f as unknown as typeof fetch).generateImage({ model: 'gpt-image-1', prompt: 'thumb', imageSize: '1024x1536', referenceImageUrls: ['https://cdn.test/ref.png'] });
      expect(r.referenceUsed).toBe(true);
      expect(r.images[0]!.b64).toBe('RURJVA==');
      expect(calls.some((c) => c.endsWith('/images/generations'))).toBe(false);
      const editCall = f.mock.calls.find((c) => String(c[0]).endsWith('/images/edits')) as unknown as [string, RequestInit];
      const form = editCall[1].body as FormData;
      expect(form.get('model')).toBe('gpt-image-1');
      expect(form.get('prompt')).toBe('thumb');
      expect(form.get('size')).toBe('1024x1536');
      expect((form.getAll('image[]')[0] as File).type).toBe('image/png');
      expect((editCall[1].headers as Record<string, string>)['Content-Type']).toBeUndefined(); // o fetch define o boundary
    });

    it('se o gateway não suporta /edits, cai na geração por texto sem falhar', async () => {
      const calls: string[] = [];
      const r = await make(router(calls, () => json({ error: { message: 'no' } }, { status: 404 }))).generateImage({ model: 'm', prompt: 'p', referenceImageUrls: ['https://cdn.test/ref.png'] });
      expect(r.referenceUsed).toBeUndefined();
      expect(r.images[0]!.b64).toBe('R0VO');
      expect(calls.filter((c) => c.endsWith('/images/edits'))).toHaveLength(1); // tentou uma vez só (não duplica cobrança)
    });

    it('referência ilegível ou de tipo errado é ignorada: vai direto para o texto', async () => {
      const calls: string[] = [];
      const r = await make(router(calls, () => json({}))).generateImage({ model: 'm', prompt: 'p', referenceImageUrls: ['https://cdn.test/ref.txt', 'https://cdn.test/nao-existe.png'] });
      expect(r.images[0]!.b64).toBe('R0VO');
      expect(calls.some((c) => c.endsWith('/images/edits'))).toBe(false);
    });
  });
});
