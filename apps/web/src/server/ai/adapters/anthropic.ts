import type { AIModality } from '@social-manager/db';
import {
  ProviderError,
  type AIProviderAdapter,
  type AudioResult,
  type DiscoveredModel,
  type GenerationParams,
  type ImageResult,
  type TextResult,
} from '../types';

export const ANTHROPIC_DEFAULT_BASE = 'https://api.anthropic.com';
const VERSION = '2023-06-01';

export interface AnthropicOptions {
  baseUrl: string;
  apiKey: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

/** API da Anthropic (Claude), Messages API nativa: só texto (roteiro, títulos, descrição, tags, hashtags). */
export class AnthropicAdapter implements AIProviderAdapter {
  readonly supports: Record<AIModality, boolean> = { TEXT: true, IMAGE: false, AUDIO: false, VIDEO: false };

  private readonly base: string;
  private readonly key: string;
  private readonly f: typeof fetch;
  private readonly timeoutMs: number;

  constructor(o: AnthropicOptions) {
    this.base = o.baseUrl.replace(/\/+$/, '');
    this.key = o.apiKey;
    this.f = o.fetch ?? fetch;
    this.timeoutMs = o.timeoutMs ?? 120_000;
  }

  async healthCheck() {
    const t0 = Date.now();
    try {
      await this.call('GET', '/v1/models?limit=1', undefined, 15_000);
      return { ok: true, latencyMs: Date.now() - t0 };
    } catch (e) {
      return { ok: false, latencyMs: Date.now() - t0, error: (e as Error).message };
    }
  }

  async listModels(): Promise<DiscoveredModel[]> {
    const out: DiscoveredModel[] = [];
    let after = '';
    for (let page = 0; page < 10; page++) {
      const j = await this.call('GET', `/v1/models?limit=100${after ? `&after_id=${encodeURIComponent(after)}` : ''}`);
      for (const m of Array.isArray(j.data) ? j.data : []) {
        if (typeof m.id !== 'string') continue;
        out.push({ providerModelId: m.id, displayName: typeof m.display_name === 'string' && m.display_name ? m.display_name : m.id, modalities: ['TEXT'] });
      }
      after = j.has_more && typeof j.last_id === 'string' ? j.last_id : '';
      if (!after) break;
    }
    return out;
  }

  async generateText(req: { model: string; prompt: string } & GenerationParams): Promise<TextResult> {
    const j = await this.call('POST', '/v1/messages', {
      model: req.model,
      max_tokens: req.maxOutputTokens ?? 4096,
      ...(req.system ? { system: req.system } : {}),
      ...(req.temperature !== undefined ? { temperature: Math.min(1, Math.max(0, req.temperature)) } : {}),
      messages: [{ role: 'user', content: req.prompt }],
    });
    const blocks = Array.isArray(j.content) ? j.content : [];
    const text = blocks.map((b: any) => (b?.type === 'text' && typeof b.text === 'string' ? b.text : '')).join('');
    if (!text) throw new ProviderError(`O Claude não devolveu texto${j.stop_reason ? ` (motivo: ${String(j.stop_reason).slice(0, 40)})` : ''}.`);
    const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
    return { text, inputTokens: n(j.usage?.input_tokens), outputTokens: n(j.usage?.output_tokens), requestId: typeof j.id === 'string' ? j.id : undefined };
  }

  async generateImage(_req: { model: string; prompt: string } & GenerationParams): Promise<ImageResult> {
    throw new ProviderError('O Claude não gera imagens. Use um provedor de imagem (ex.: OpenAI/ChatGPT ou Grok).');
  }

  async generateSpeech(): Promise<AudioResult> {
    throw new ProviderError('O Claude não gera narração.');
  }

  private async call(method: 'GET' | 'POST', path: string, body?: unknown, timeout = this.timeoutMs): Promise<Record<string, any>> {
    for (let attempt = 0; attempt < 2; attempt++) {
      const res = await this.f(`${this.base}${path}`, {
        method,
        headers: { 'x-api-key': this.key, 'anthropic-version': VERSION, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(timeout),
        redirect: 'error',
      }).catch((e: Error) => {
        const timedOut = e.name === 'TimeoutError' || e.name === 'AbortError';
        throw new ProviderError(timedOut ? `Tempo esgotado após ${Math.round(timeout / 1000)}s.` : `Falha de rede ao chamar a Anthropic: ${e.message}`);
      });
      const j = (await res.json().catch(() => null)) as Record<string, any> | null;
      if (res.ok) return j ?? {};
      if (res.status === 429 && attempt === 0) { await new Promise((r) => setTimeout(r, 2000)); continue; }
      const detail = String(j?.error?.message ?? '').replace(/\s+/g, ' ').slice(0, 300);
      const hint = res.status === 401 ? ' (chave de API inválida)' : res.status === 403 ? ' (chave sem permissão)' : res.status === 404 ? ' (modelo ou endpoint não encontrado)' : res.status === 429 ? ' (limite de requisições/cota)' : res.status === 529 ? ' (serviço sobrecarregado, tente de novo)' : '';
      throw new ProviderError(`A Anthropic respondeu HTTP ${res.status}${hint}${detail ? `: ${detail}` : ''}`, res.status, res.status === 429 || res.status === 529);
    }
    throw new ProviderError('A Anthropic limitou as requisições (HTTP 429).', 429, true);
  }
}
