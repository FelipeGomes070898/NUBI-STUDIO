/** Pesquisa de fatos para o documentário: Wikipédia (pt e en). Só hosts fixos; devolve trechos com a fonte para citar. */
export interface Source { title: string; url: string; lang: 'pt' | 'en'; extract: string }

export interface ResearchDeps { fetch?: typeof fetch; base?: (lang: 'pt' | 'en') => string }

const defaultBase = (lang: 'pt' | 'en') => `https://${lang}.wikipedia.org`;

async function getJson(f: typeof fetch, url: string): Promise<any> {
  const res = await f(url, { headers: { 'User-Agent': 'SocialManager/2.0 (pesquisa para roteiros)', Accept: 'application/json' }, signal: AbortSignal.timeout(15_000), redirect: 'error' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

/** Busca os melhores artigos sobre o tema e devolve o texto limpo de cada um (até `maxChars`). */
export async function wikiResearch(topic: string, o: { langs?: Array<'pt' | 'en'>; perLang?: number; maxChars?: number } & ResearchDeps = {}): Promise<Source[]> {
  const f = o.fetch ?? fetch;
  const base = o.base ?? defaultBase;
  const out: Source[] = [];
  for (const lang of o.langs ?? ['pt', 'en']) {
    try {
      const s = await getJson(f, `${base(lang)}/w/api.php?action=query&format=json&list=search&srlimit=${o.perLang ?? 2}&srsearch=${encodeURIComponent(topic)}`);
      for (const hit of (s?.query?.search ?? []).slice(0, o.perLang ?? 2)) {
        const title = String(hit.title ?? '');
        if (!title) continue;
        const j = await getJson(f, `${base(lang)}/w/api.php?action=query&format=json&prop=extracts&explaintext=1&exsectionformat=plain&redirects=1&titles=${encodeURIComponent(title)}`);
        const page = Object.values<any>(j?.query?.pages ?? {})[0];
        const text = String(page?.extract ?? '').replace(/\n{3,}/g, '\n\n').trim();
        if (text.length < 200) continue; // desambiguação / esboço
        out.push({ title, lang, url: `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`, extract: text.slice(0, o.maxChars ?? 4500) });
      }
    } catch { /* uma língua fora do ar não derruba a pesquisa */ }
  }
  return out;
}

/** Texto de fatos para o prompt do roteirista, com as fontes numeradas. */
export function factsBlock(sources: Source[]): string {
  if (!sources.length) return '';
  return sources.map((s, i) => `[Fonte ${i + 1}] ${s.title} (${s.lang}.wikipedia.org)\n${s.extract}`).join('\n\n');
}

export const sourceCredits = (sources: Source[]) => sources.map((s) => `Texto: ${s.title}, Wikipédia (${s.url}), CC BY-SA`);
