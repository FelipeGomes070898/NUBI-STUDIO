/**
 * Busca de vídeos e imagens REAIS na internet, só em bancos com licença clara e API oficial:
 *  - NASA Image and Video Library (sem chave; domínio público)
 *  - Wikimedia Commons (sem chave; CC0 / domínio público / CC BY / CC BY-SA, com crédito)
 *  - Pexels e Pixabay (chave grátis: PEXELS_API_KEY / PIXABAY_API_KEY; licença própria, uso comercial permitido)
 * Cada resultado traz o crédito/licença; o download só aceita hosts dessas fontes (nada de URL arbitrária).
 */
export type MediaKind = 'video' | 'image';

export interface StockCandidate {
  provider: 'nasa' | 'commons' | 'pexels' | 'pixabay';
  kind: MediaKind;
  title: string;
  /** Endereço do arquivo (null = precisa de `collectionUrl`, só a NASA). */
  fileUrl: string | null;
  collectionUrl?: string;
  pageUrl: string;
  width?: number;
  height?: number;
  durationSec?: number;
  credit: string;
}

export interface StockDeps {
  fetch?: typeof fetch;
  /** Troca os endereços base (testes). */
  bases?: Partial<Record<'nasa' | 'commons' | 'pexels' | 'pixabay', string>>;
  keys?: { pexels?: string; pixabay?: string };
  /** Hosts extras aceitos no download (testes). */
  extraHosts?: string[];
}

const BASES = { nasa: 'https://images-api.nasa.gov', commons: 'https://commons.wikimedia.org', pexels: 'https://api.pexels.com', pixabay: 'https://pixabay.com' };
const DOWNLOAD_HOSTS = [/(^|\.)nasa\.gov$/, /^upload\.wikimedia\.org$/, /(^|\.)pexels\.com$/, /(^|\.)pixabay\.com$/];

const b = (d: StockDeps, k: keyof typeof BASES) => (d.bases?.[k] ?? BASES[k]).replace(/\/+$/, '');

async function getJson(d: StockDeps, url: string, headers: Record<string, string> = {}): Promise<any> {
  const res = await (d.fetch ?? fetch)(url, { headers: { 'User-Agent': 'SocialManager/2.0 (busca de midia)', Accept: 'application/json', ...headers }, signal: AbortSignal.timeout(15_000), redirect: 'error' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

// ── NASA ──────────────────────────────────────────────────

async function searchNasa(q: string, kind: MediaKind, d: StockDeps): Promise<StockCandidate[]> {
  const j = await getJson(d, `${b(d, 'nasa')}/search?q=${encodeURIComponent(q)}&media_type=${kind}&page_size=10`);
  return (j?.collection?.items ?? []).flatMap((it: any): StockCandidate[] => {
    const meta = it?.data?.[0];
    if (!meta?.nasa_id || !it.href) return [];
    return [{
      provider: 'nasa', kind, title: String(meta.title ?? meta.nasa_id), fileUrl: null, collectionUrl: String(it.href),
      pageUrl: `https://images.nasa.gov/details/${encodeURIComponent(meta.nasa_id)}`, credit: `Imagem/vídeo: NASA (${meta.nasa_id}), domínio público`,
    }];
  });
}

/** A NASA lista os arquivos de cada item numa coleção; escolhe uma versão média (leve) do vídeo ou a grande da imagem. */
async function resolveNasa(c: StockCandidate, d: StockDeps): Promise<string | null> {
  const files: string[] = (await getJson(d, c.collectionUrl!)).filter((u: unknown): u is string => typeof u === 'string');
  const pick = (re: RegExp) => files.find((u) => re.test(u));
  const url = c.kind === 'video'
    ? pick(/~medium\.mp4$/i) ?? pick(/~mobile\.mp4$/i) ?? pick(/~orig\.mp4$/i) ?? pick(/\.mp4$/i)
    : pick(/~large\.jpg$/i) ?? pick(/~medium\.jpg$/i) ?? pick(/~orig\.jpg$/i) ?? pick(/\.jpe?g$/i);
  if (!url) return null;
  // A NASA lista http://; em produção sobe para https. Hosts de teste (extraHosts) ficam como estão.
  return d.extraHosts?.includes(new URL(url).host) ? url : url.replace(/^http:\/\//i, 'https://');
}

// ── Wikimedia Commons ─────────────────────────────────────

const OK_LICENSE = /^(cc0|public domain|pd\b|cc[ -]by(?!-?nc)(?!-?nd)|attribution)/i;

async function searchCommons(q: string, kind: MediaKind, d: StockDeps): Promise<StockCandidate[]> {
  const type = kind === 'video' ? 'video' : 'bitmap';
  const url = `${b(d, 'commons')}/w/api.php?action=query&format=json&generator=search&gsrnamespace=6&gsrlimit=15&gsrsearch=${encodeURIComponent(`${q} filetype:${type}`)}` +
    '&prop=imageinfo&iiprop=url|mime|size|extmetadata&iiextmetadatafilter=LicenseShortName|Artist|AttributionRequired';
  const j = await getJson(d, url);
  return Object.values<any>(j?.query?.pages ?? {}).flatMap((pg): StockCandidate[] => {
    const ii = pg?.imageinfo?.[0];
    if (!ii?.url) return [];
    const license = String(ii.extmetadata?.LicenseShortName?.value ?? '');
    if (!OK_LICENSE.test(license)) return [];
    const artist = String(ii.extmetadata?.Artist?.value ?? '').replace(/<[^>]*>/g, '').trim() || 'autor desconhecido';
    return [{
      provider: 'commons', kind, title: String(pg.title ?? '').replace(/^File:/, ''), fileUrl: String(ii.url), width: ii.width, height: ii.height,
      pageUrl: `https://commons.wikimedia.org/wiki/${encodeURIComponent(String(pg.title ?? '').replace(/ /g, '_'))}`,
      credit: `${kind === 'video' ? 'Vídeo' : 'Imagem'}: ${artist}, Wikimedia Commons, ${license}`,
    }];
  });
}

// ── Pexels ────────────────────────────────────────────────

async function searchPexels(q: string, kind: MediaKind, aspect: string, d: StockDeps): Promise<StockCandidate[]> {
  const key = d.keys?.pexels ?? process.env.PEXELS_API_KEY;
  if (!key) return [];
  const orient = aspect === '9:16' ? 'portrait' : 'landscape';
  const j = await getJson(d, `${b(d, 'pexels')}/${kind === 'video' ? 'videos/search' : 'v1/search'}?query=${encodeURIComponent(q)}&orientation=${orient}&per_page=10`, { Authorization: key });
  if (kind === 'video') {
    return (j?.videos ?? []).flatMap((v: any): StockCandidate[] => {
      const files = (v.video_files ?? []).filter((f: any) => f.file_type === 'video/mp4' && f.link).sort((a: any, z: any) => Math.abs((a.height ?? 0) - 1080) - Math.abs((z.height ?? 0) - 1080));
      const f = files[0];
      return f ? [{ provider: 'pexels', kind, title: `Pexels ${v.id}`, fileUrl: String(f.link), width: f.width, height: f.height, durationSec: v.duration, pageUrl: String(v.url), credit: `Vídeo: ${v.user?.name ?? 'autor'} / Pexels` }] : [];
    });
  }
  return (j?.photos ?? []).flatMap((p: any): StockCandidate[] => {
    const url = p.src?.large2x ?? p.src?.large;
    return url ? [{ provider: 'pexels', kind, title: String(p.alt || `Pexels ${p.id}`), fileUrl: String(url), width: p.width, height: p.height, pageUrl: String(p.url), credit: `Foto: ${p.photographer ?? 'autor'} / Pexels` }] : [];
  });
}

// ── Pixabay ───────────────────────────────────────────────

async function searchPixabay(q: string, kind: MediaKind, aspect: string, d: StockDeps): Promise<StockCandidate[]> {
  const key = d.keys?.pixabay ?? process.env.PIXABAY_API_KEY;
  if (!key) return [];
  const path = kind === 'video' ? 'api/videos/' : 'api/';
  const j = await getJson(d, `${b(d, 'pixabay')}/${path}?key=${encodeURIComponent(key)}&q=${encodeURIComponent(q)}&per_page=10&safesearch=true${kind === 'image' ? `&image_type=photo&orientation=${aspect === '9:16' ? 'vertical' : 'horizontal'}` : ''}`);
  return (j?.hits ?? []).flatMap((h: any): StockCandidate[] => {
    if (kind === 'video') {
      const v = h.videos?.large?.url ? h.videos.large : h.videos?.medium;
      return v?.url ? [{ provider: 'pixabay', kind, title: `Pixabay ${h.id}`, fileUrl: String(v.url), width: v.width, height: v.height, durationSec: h.duration, pageUrl: String(h.pageURL), credit: `Vídeo: ${h.user ?? 'autor'} / Pixabay` }] : [];
    }
    return h.largeImageURL ? [{ provider: 'pixabay', kind, title: String(h.tags ?? `Pixabay ${h.id}`), fileUrl: String(h.largeImageURL), width: h.imageWidth, height: h.imageHeight, pageUrl: String(h.pageURL), credit: `Foto: ${h.user ?? 'autor'} / Pixabay` }] : [];
  });
}

// ── Busca unificada ───────────────────────────────────────

/** Nota de adequação: orientação certa, resolução decente e (vídeo) duração suficiente. Maior = melhor. */
function score(c: StockCandidate, aspect: string, needSec: number): number {
  let s = 0;
  if (c.width && c.height) {
    const portrait = c.height > c.width;
    s += portrait === (aspect === '9:16') ? 30 : 0;
    s += Math.min(20, Math.round((Math.max(c.width, c.height) / 1920) * 20));
  }
  if (c.kind === 'video' && c.durationSec) s += c.durationSec >= needSec ? 15 : 0;
  s += { pexels: 6, pixabay: 5, nasa: 4, commons: 3 }[c.provider];
  return s;
}

/** Procura o termo em todas as fontes disponíveis ao mesmo tempo; a falha de uma fonte não derruba as outras. */
export async function searchStock(query: string, o: { kind: MediaKind; aspect: string; needSec?: number } & StockDeps): Promise<StockCandidate[]> {
  const q = query.trim().slice(0, 120);
  if (!q) return [];
  const results = await Promise.allSettled([searchNasa(q, o.kind, o), searchCommons(q, o.kind, o), searchPexels(q, o.kind, o.aspect, o), searchPixabay(q, o.kind, o.aspect, o)]);
  const all = results.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));
  return all.sort((a, z) => score(z, o.aspect, o.needSec ?? 5) - score(a, o.aspect, o.needSec ?? 5));
}

export function assertStockHost(url: string, extra: string[] = []): URL {
  const u = new URL(url);
  const local = extra.includes(u.host);
  if (u.protocol !== 'https:' && !local) throw new Error('A mídia precisa vir por https.');
  if (!local && !DOWNLOAD_HOSTS.some((re) => re.test(u.hostname))) throw new Error(`Endereço de mídia fora das fontes permitidas (${u.hostname}).`);
  return u;
}

const MAX_BYTES = { video: 120 * 1024 * 1024, image: 25 * 1024 * 1024 };

/** Baixa o arquivo do candidato (resolvendo a coleção da NASA), só de hosts permitidos e com limite de tamanho. */
export async function downloadStock(c: StockCandidate, d: StockDeps = {}): Promise<{ bytes: Uint8Array; mime: string }> {
  const f = d.fetch ?? fetch;
  const fileUrl = c.fileUrl ?? (c.provider === 'nasa' ? await resolveNasa(c, d) : null);
  if (!fileUrl) throw new Error('Não achei o arquivo desta mídia.');
  let url = assertStockHost(fileUrl, d.extraHosts);
  for (let hop = 0; hop < 4; hop++) {
    const res = await f(url, { headers: { 'User-Agent': 'SocialManager/2.0 (busca de midia)' }, redirect: 'manual', signal: AbortSignal.timeout(90_000) });
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location');
      if (!loc) throw new Error('Redirecionamento sem destino.');
      url = assertStockHost(new URL(loc, url).toString(), d.extraHosts); // o destino também precisa ser de uma fonte permitida
      continue;
    }
    if (!res.ok) throw new Error(`HTTP ${res.status} ao baixar a mídia.`);
    const declared = Number(res.headers.get('content-length') ?? 0);
    if (declared > MAX_BYTES[c.kind]) throw new Error('Arquivo grande demais.');
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.length > MAX_BYTES[c.kind]) throw new Error('Arquivo grande demais.');
    return { bytes, mime: res.headers.get('content-type')?.split(';')[0] ?? (c.kind === 'video' ? 'video/mp4' : 'image/jpeg') };
  }
  throw new Error('Redirecionamentos demais.');
}
