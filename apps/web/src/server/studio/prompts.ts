import { languageName } from '../ai/language';
import { z } from 'zod';

// ── Duração → cenas ───────────────────────────────────────

/** Durações de clipe aceitas pelo modelo de vídeo (Veo 3.x: 4, 6 ou 8 s; Veo 3: só 8). Configurável: VEO_ALLOWED_SECONDS="8". */
export function allowedClipSeconds(): number[] {
  const parsed = (process.env.VEO_ALLOWED_SECONDS ?? '4,6,8').split(',').map((s) => Number(s.trim())).filter((n) => Number.isInteger(n) && n > 0 && n <= 30);
  return parsed.length ? [...new Set(parsed)].sort((a, b) => a - b) : [4, 6, 8];
}

export const maxStudioSeconds = () => (Number(process.env.STUDIO_MAX_SECONDS) > 0 ? Number(process.env.STUDIO_MAX_SECONDS) : 120);
/** Máximo de clipes (cada clipe é uma chamada ao Veo). Configurável: STUDIO_MAX_SCENES. */
export const maxStudioScenes = () => (Number(process.env.STUDIO_MAX_SCENES) > 0 ? Number(process.env.STUDIO_MAX_SCENES) : 40);
export const MAX_PROMPT_CHARS = 18_000; // cabe no limite de 20 mil caracteres de um pedido de IA, com folga para as instruções

/**
 * Quebra a duração pedida em clipes. Primeiro tenta uma soma EXATA com o menor número de clipes (preferindo os maiores):
 * (4,6,8): 10 → [6,4]; 30 → [8,8,8,6]. Se não houver soma exata (ex.: 3s, 7s, ou modelo que só faz 8s), usa tantos clipes
 * cheios quanto couberem e, no resto, o menor clipe permitido que cubra; aí o vídeo final é cortado no tamanho exato.
 */
export function planDurations(targetSeconds: number, allowed: number[] = allowedClipSeconds()): number[] {
  const opts = [...allowed].sort((a, b) => b - a); // maiores primeiro
  const target = Math.max(1, Math.ceil(targetSeconds));
  // menor número de clipes que soma exatamente `target` (programação dinâmica; target ≤ poucas centenas)
  const best: Array<number[] | null> = Array(target + 1).fill(null);
  best[0] = [];
  for (let t = 1; t <= target; t++) {
    for (const o of opts) {
      const prev = o <= t ? best[t - o] : null;
      if (!prev) continue;
      const cand = [o, ...prev];
      const cur = best[t];
      if (!cur || cand.length < cur.length) best[t] = cand;
    }
  }
  const exact = best[target];
  if (exact && exact.length) return exact.sort((a, b) => b - a);

  const asc = [...allowed].sort((a, b) => a - b);
  const max = asc[asc.length - 1]!;
  const full = Math.floor(target / max);
  const rest = target - full * max;
  const out = Array<number>(full).fill(max);
  if (rest > 0) out.push(asc.find((o) => o >= rest) ?? max);
  return out.length ? out : [asc[0]!];
}

// ── Roteiro pronto (CENA 01 … Duração: 10 segundos) ───────

export interface ScriptScene { number: number; title: string; seconds: number; text: string }
export interface ParsedScript {
  scenes: ScriptScene[];
  /** Texto antes da primeira cena (título do episódio, contexto). */
  preamble: string;
  /** Regras gerais depois das cenas (ex.: "REGRA DE CONTINUIDADE"). */
  notes: string;
  /** true se o texto tinha mais de um vídeo; só o primeiro é usado. */
  extraVideos: boolean;
}

const SCENE_HEADER = /^\s*(?:#+\s*)?(?:\*\*)?CENA\s*0*(\d{1,3})\s*(?:[—–:.-]+\s*(.*?))?(?:\*\*)?\s*$/i;
const NOTES_HEADER = /^\s*(?:#+\s*)?(?:\*\*)?(REGRAS?|OBSERVA[ÇC][ÃAÕO]ES?|NOTAS?)\b/i;
const NEXT_VIDEO = /^\s*(?:#+\s*)?(?:\*\*)?(V[ÍI]DEO|EPIS[ÓO]DIO)\s*0*\d+\b/i;
const DURATION = /Dura[çc][ãa]o\s*:?\s*(\d{1,3})\s*(?:s\b|seg)/i;
export const DEFAULT_SCENE_SECONDS = 8;

/** Reconhece um roteiro já escrito em cenas. Devolve null se o texto for só uma ideia (menos de 2 cenas numeradas). */
export function parseScript(text: string): ParsedScript | null {
  const lines = text.split(/\r?\n/);
  const scenes: Array<{ number: number; title: string; lines: string[] }> = [];
  const preamble: string[] = [];
  const notes: string[] = [];
  let mode: 'pre' | 'scene' | 'notes' = 'pre';
  let extraVideos = false;
  for (const line of lines) {
    const h = SCENE_HEADER.exec(line);
    if (h) {
      const number = Number(h[1]);
      if (mode !== 'pre' && scenes.length && number <= scenes[scenes.length - 1]!.number) { extraVideos = true; break; } // numeração recomeçou: outro vídeo
      if (mode === 'notes') { extraVideos = true; break; }
      scenes.push({ number, title: (h[2] ?? '').replace(/\*+/g, '').trim(), lines: [] });
      mode = 'scene';
      continue;
    }
    if (mode !== 'pre' && NEXT_VIDEO.test(line)) { extraVideos = true; break; }
    if (mode === 'scene' && NOTES_HEADER.test(line)) mode = 'notes';
    if (mode === 'pre') preamble.push(line);
    else if (mode === 'notes') notes.push(line);
    else scenes[scenes.length - 1]!.lines.push(line);
  }
  if (scenes.length < 2) return null;
  return {
    scenes: scenes.map((sc) => {
      const body = sc.lines.join('\n');
      const d = DURATION.exec(body);
      return {
        number: sc.number,
        title: sc.title,
        seconds: d ? Math.max(1, Number(d[1])) : DEFAULT_SCENE_SECONDS,
        text: body.replace(DURATION, '').replace(/^\s*\.?\s*\n/, '').trim(),
      };
    }),
    preamble: preamble.join('\n').trim(),
    notes: notes.join('\n').trim(),
    extraVideos,
  };
}

/** Clipes de cada cena do roteiro: cada cena vira 1 ou mais clipes que somam a duração dela. */
export function planScript(script: ParsedScript, allowed: number[] = allowedClipSeconds()) {
  const perScene = script.scenes.map((sc) => planDurations(sc.seconds, allowed));
  return { perScene, durations: perScene.flat(), totalSeconds: script.scenes.reduce((a, sc) => a + sc.seconds, 0) };
}

// ── Personagem ────────────────────────────────────────────

export interface CharacterInfo {
  name: string;
  description: string;
  referenceUrls: string[];
  age?: string | null;
}

/** Bloco que vai igual em TODAS as cenas e na thumbnail: é o que mantém o personagem fixo. */
export function characterBlock(c: CharacterInfo | null): string {
  if (!c) return '';
  return `FIXED CHARACTER "${c.name}" — must appear in every scene with exactly this look, never changing: ${describeCharacter(c)}`;
}

/** "age 8. <descrição>": idade e aparência numa linha só. */
export function describeCharacter(c: CharacterInfo): string {
  const text = c.description.replace(/\s+/g, ' ').trim();
  const age = c.age?.trim();
  return age && !text.toLowerCase().includes(age.toLowerCase()) ? `age ${age}. ${text}` : text;
}

/** Mais de um personagem na cena: um bloco por personagem, cada um com a própria aparência fixa. */
export function charactersBlock(list: CharacterInfo[]): string {
  if (list.length === 0) return '';
  if (list.length === 1) return characterBlock(list[0]!);
  const lines = list.map((c) => `- "${c.name}": ${describeCharacter(c)}`).join('\n');
  return `CHARACTERS IN THIS SCENE — each one must keep exactly its own look, never changing or swapping:\n${lines}`;
}

// ── Prompts de texto (Claude etc.) ────────────────────────

const JSON_ONLY = 'Responda SOMENTE com JSON válido, sem texto antes ou depois e sem cercas de código.';

/** Linha(s) de elenco do prompt do roteirista: a IA diz o que cada um faz, sem reescrever a aparência. */
function castLines(o: { character: CharacterInfo | null; cast?: CharacterInfo[] }): string {
  if (o.cast?.length) {
    return `ELENCO (NÃO reescreva a aparência deles, só diga o que fazem; use os nomes exatamente assim em "characters"):\n${o.cast.map((c) => `- ${c.name}${c.age ? ` (${c.age})` : ''}`).join('\n')}\n`;
  }
  return o.character ? `Personagem fixo (NÃO reescreva a aparência dele nas cenas, só diga o que ele faz): ${o.character.name}. ${o.character.description}\n` : '';
}

export function planPrompt(o: { language?: string; idea: string; character: CharacterInfo | null; cast?: CharacterInfo[]; durations: number[]; aspect: string; script?: { parsed: ParsedScript; perScene: number[][] } }) {
  if (o.script) return scriptPlanPrompt({ ...o, script: o.script });
  const total = o.durations.reduce((a, b) => a + b, 0);
  const vertical = o.aspect === '9:16';
  return {
    system:
      'Você é roteirista e diretor de vídeos curtos para redes sociais. Você escreve prompts de cena para um modelo de vídeo por IA (Veo). ' +
      'Cada prompt de cena é em INGLÊS, concreto e visual: ambiente, ação, câmera, luz, clima. Sem legendas nem texto na tela. ' +
      `Se houver falas, escreva-as em ${languageName(o.language)}. ` +
      'As cenas são consecutivas e contam uma história contínua. ' + JSON_ONLY,
    prompt:
      `Ideia do vídeo: ${o.idea}\n` +
      `Formato: ${vertical ? 'vertical 9:16' : 'horizontal 16:9'}. Duração total ≈ ${total}s em ${o.durations.length} cena(s) de ${o.durations.join('s, ')}s, nesta ordem.\n` +
      castLines(o) +
      `Devolva: {"scenes":[{"visual":"..."${o.cast?.length ? ',"characters":["nomes de quem aparece na cena"]' : ''}}]} com EXATAMENTE ${o.durations.length} item(ns). Cada "visual" descreve só o que acontece naquela cena (${o.durations[0]}-${Math.max(...o.durations)}s) e continua a anterior.`,
  };
}

function scriptPlanPrompt(o: { language?: string; idea: string; character: CharacterInfo | null; cast?: CharacterInfo[]; durations: number[]; aspect: string; script: { parsed: ParsedScript; perScene: number[][] } }) {
  const vertical = o.aspect === '9:16';
  const sceneList = o.script.parsed.scenes
    .map((sc, i) => `CENA ${String(sc.number).padStart(2, '0')}${sc.title ? ` — ${sc.title}` : ''} (${sc.seconds}s = ${o.script.perScene[i]!.length} clipe(s) de ${o.script.perScene[i]!.join('s + ')}s):\n${sc.text}`)
    .join('\n\n');
  return {
    system:
      'Você é roteirista e diretor. Você transforma um roteiro JÁ ESCRITO (dividido em cenas) em prompts de cena para um modelo de vídeo por IA (Veo). ' +
      'NÃO invente, NÃO remova e NÃO reordene cenas, falas ou acontecimentos. Cada prompt é concreto e visual: ambiente, ação, câmera, luz, emoção. ' +
      `As FALAS dos personagens ficam EXATAMENTE como escritas (idioma do roteiro: ${languageName(o.language)}), entre aspas, com o nome de quem fala (o modelo de vídeo gera a voz); o resto do prompt é em INGLÊS. ` +
      'Sem legendas nem texto na tela. ' + JSON_ONLY,
    prompt:
      (o.script.parsed.preamble ? `Contexto do episódio:\n${o.script.parsed.preamble}\n\n` : '') +
      (o.script.parsed.notes ? `Regras gerais (valem para todas as cenas):\n${o.script.parsed.notes}\n\n` : '') +
      `Formato: ${vertical ? 'vertical 9:16' : 'horizontal 16:9'}.\n` +
      castLines(o) +
      `ROTEIRO (${o.script.parsed.scenes.length} cenas, ${o.durations.length} clipes no total):\n\n${sceneList}\n\n` +
      `Devolva {"scenes":[{"visual":"..."${o.cast?.length ? ',"characters":["nomes de quem aparece no clipe"]' : ''}}]} com EXATAMENTE ${o.durations.length} item(ns), na ordem: primeiro os clipes da CENA ${String(o.script.parsed.scenes[0]!.number).padStart(2, '0')}, depois os da seguinte, e assim por diante. ` +
      'Uma cena com mais de um clipe é dividida em partes consecutivas: a ação e as falas dela distribuídas em ordem, sem repetir nada, e cada parte continua a anterior.',
  };
}

export function copyPrompt(o: { language?: string; idea: string; character: CharacterInfo | null; scenes: string[]; platforms?: string }) {
  return {
    system: `Você é especialista em títulos, descrições e hashtags para vídeos curtos (YouTube, TikTok, Instagram, Facebook). Escreva títulos, descrição, tags e hashtags em ${languageName(o.language)}. ` + JSON_ONLY,
    prompt:
      `Ideia do vídeo: ${o.idea.slice(0, 6000)}\n` +
      (o.character ? `Personagem: ${o.character.name} — ${o.character.description}\n` : '') +
      `Resumo das cenas: ${o.scenes.map((s, i) => `${i + 1}) ${s}`).join(' ')}\n` +
      'Devolva: {"titles":["3 a 5 opções, até 70 caracteres, chamativas e honestas"],"description":"descrição curta de 2 a 4 linhas","tags":["até 15 palavras-chave sem #"],"hashtags":["até 8, começando com #"]}',
  };
}

export function thumbPrompt(o: { title: string; character: CharacterInfo | null; scene: string; aspect: string }): string {
  return [
    `Create an eye-catching video thumbnail, ${o.aspect === '9:16' ? 'vertical 9:16' : 'horizontal 16:9'} composition, high contrast, vivid colors, clear focal point, no watermark.`,
    characterBlock(o.character),
    `Scene inspiration: ${o.scene}`,
    `The thumbnail is for a video titled: "${o.title}". Leave clean space for the title; do not write any other text.`,
  ].filter(Boolean).join('\n');
}

/** Prompt final de cada cena: personagem fixo + estilo contínuo + o que acontece na cena. */
export function sceneVideoPrompt(o: { visual: string; character?: CharacterInfo | null; characters?: CharacterInfo[]; index: number; total: number }): string {
  return [
    o.characters ? charactersBlock(o.characters) : characterBlock(o.character ?? null),
    `Scene ${o.index + 1} of ${o.total}${o.index > 0 ? ' — continues directly from the previous scene, same character, same place and style unless the action says otherwise' : ''}.`,
    o.visual.trim(),
    'No subtitles, no captions, no on-screen text, no watermark.',
  ].filter(Boolean).join('\n');
}

export const NEGATIVE_PROMPT = 'subtitles, captions, on-screen text, watermark, logo, distorted face, extra fingers';

// ── Leitura das respostas ─────────────────────────────────

/** Extrai o primeiro objeto JSON de uma resposta (aceita cerca ```json e texto em volta). */
export function extractJson(text: string): unknown {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text);
  const candidate = (fenced?.[1] ?? text).trim();
  const start = candidate.indexOf('{');
  if (start < 0) throw new Error('sem JSON');
  // procura o fechamento balanceado (respeita strings)
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < candidate.length; i++) {
    const ch = candidate[i]!;
    if (inStr) { if (esc) esc = false; else if (ch === '\\') esc = true; else if (ch === '"') inStr = false; continue; }
    if (ch === '"') inStr = true;
    else if (ch === '{') depth++;
    else if (ch === '}' && --depth === 0) return JSON.parse(candidate.slice(start, i + 1));
  }
  throw new Error('JSON incompleto');
}

const PlanSchema = z.object({ scenes: z.array(z.object({ visual: z.string().min(3), characters: z.array(z.string()).optional() })).min(1) });

/** Garante uma cena por clipe: sobra é descartada; falta é erro (melhor refazer do que inventar cena). */
export function parsePlan(text: string, expected: number): string[] {
  return parsePlanScenes(text, expected).map((s) => s.visual);
}

/** Igual a parsePlan, mas também devolve os nomes dos personagens que a IA marcou em cada cena. */
export function parsePlanScenes(text: string, expected: number): Array<{ visual: string; characters: string[] }> {
  const parsed = PlanSchema.parse(extractJson(text));
  if (parsed.scenes.length < expected) throw new Error(`o roteiro veio com ${parsed.scenes.length} cena(s), esperado ${expected}`);
  return parsed.scenes.slice(0, expected).map((s) => ({ visual: s.visual.trim().slice(0, 1500), characters: (s.characters ?? []).map((n) => n.trim()).filter(Boolean).slice(0, 8) }));
}

const CopySchema = z.object({
  titles: z.array(z.string()).min(1),
  description: z.string().default(''),
  tags: z.array(z.string()).default([]),
  hashtags: z.array(z.string()).default([]),
});

export interface CopyResult { titles: string[]; description: string; tags: string[]; hashtags: string[] }

/** Limpa o texto para as regras das redes: título ≤100 e sem < >; tags sem #, ≤500 caracteres no total; hashtags com # e sem espaço. */
export function parseCopy(text: string): CopyResult {
  const c = CopySchema.parse(extractJson(text));
  const noAngle = (s: string) => s.replace(/[<>]/g, '').replace(/\s+/g, ' ').trim();
  const titles = [...new Set(c.titles.map((t) => noAngle(t).slice(0, 100)).filter(Boolean))].slice(0, 5);
  if (!titles.length) throw new Error('sem títulos');
  const tags: string[] = [];
  let len = 0;
  for (const t of c.tags.map((x) => noAngle(x).replace(/^#+/, '')).filter(Boolean)) {
    if (tags.includes(t) || len + t.length + 1 > 480) continue;
    tags.push(t); len += t.length + 1;
  }
  const hashtags = [...new Set(c.hashtags.map((h) => '#' + noAngle(h).replace(/^#+/, '').replace(/\s+/g, '')).filter((h) => h.length > 1))].slice(0, 8);
  return { titles, description: noAngle(c.description).slice(0, 1500), tags: tags.slice(0, 15), hashtags };
}

/** Legenda pronta para publicar: descrição + hashtags. */
export const captionWithHashtags = (description: string, hashtags: string[]) => [description.trim(), hashtags.join(' ')].filter(Boolean).join('\n\n');

// ── Elenco: a IA lê o roteiro e define os personagens ────

/** Minúsculas, sem acento e sem pontuação: "Júlia!" e "julia" são o mesmo nome. */
export const normName = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();

export interface LibraryCharacter { id: string; name: string; description: string; age?: string | null; inChannelCast?: boolean }
export interface DetectedCharacter { name: string; age: string | null; role: string; description: string; existing: string | null }

export function castPrompt(o: { script: string; library: LibraryCharacter[] }) {
  const lib = o.library.slice(0, 40);
  const libLines = lib.map((c) => `- ${c.inChannelCast ? '★ ' : ''}${c.name}${c.age ? ` (${c.age})` : ''}: ${c.description.replace(/\s+/g, ' ').slice(0, 140)}`).join('\n');
  return {
    system:
      'Você é diretor de elenco de vídeos para redes sociais. Você lê o roteiro/ideia e lista os PERSONAGENS que aparecem em cena (pessoas, bichos ou criaturas com nome ou papel recorrente). ' +
      'Para cada um escreva a descrição VISUAL em INGLÊS para um modelo de imagem/vídeo: rosto, cabelo, pele, corpo, roupa, expressão típica, estilo (ex.: realistic live-action, 3D animation). ' +
      'Seja concreto e consistente; não cite pessoas reais nem marcas. Se o roteiro já diz idade, roupa ou jeito, RESPEITE. Se faltar algo, invente com bom gosto. ' +
      'Se um personagem do roteiro é a MESMA pessoa de um da BIBLIOTECA (mesmo nome, ou claramente o mesmo), devolva o nome exato da biblioteca em "existing" e NÃO reescreva a aparência dele. ' + JSON_ONLY,
    prompt:
      `ROTEIRO / IDEIA:\n${o.script.slice(0, 14_000)}\n\n` +
      (lib.length ? `BIBLIOTECA DE PERSONAGENS (já criados; os marcados com ★ são do elenco deste canal):\n${libLines}\n\n` : 'BIBLIOTECA DE PERSONAGENS: vazia.\n\n') +
      'Devolva: {"characters":[{"name":"nome como aparece no roteiro","age":"idade em texto curto ou null","role":"papel na história em 3 a 6 palavras (português)","description":"visual description in English, 25 to 60 words","existing":"nome exato da biblioteca ou null"}]}. ' +
      'No máximo 6 personagens, só quem aparece em cena. Se o roteiro não tem personagens (só paisagem, objetos ou narração), devolva {"characters":[]}.',
  };
}

const CastSchema = z.object({
  characters: z.array(z.object({
    name: z.string().min(1),
    age: z.union([z.string(), z.number()]).nullish(),
    role: z.string().nullish(),
    description: z.string().nullish(),
    existing: z.string().nullish(),
  })).default([]),
});

export function parseCast(text: string): DetectedCharacter[] {
  const c = CastSchema.parse(extractJson(text));
  const seen = new Set<string>();
  const out: DetectedCharacter[] = [];
  for (const x of c.characters) {
    const name = x.name.replace(/[<>"]/g, '').replace(/\s+/g, ' ').trim().slice(0, 80);
    const key = normName(name);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const existing = x.existing && !/^(null|none|nenhum|n\/a)$/i.test(x.existing.trim()) ? x.existing.trim().slice(0, 80) : null;
    const age = x.age == null || String(x.age).trim().toLowerCase() === 'null' || !String(x.age).trim() ? null : String(x.age).trim().slice(0, 40);
    out.push({ name, age, role: (x.role ?? '').trim().slice(0, 80), description: (x.description ?? '').replace(/\s+/g, ' ').trim().slice(0, 900), existing });
  }
  return out.slice(0, 6);
}

/**
 * Acha na biblioteca o personagem que o roteiro cita: o que a IA apontou em "existing" (se existir de fato),
 * senão o mesmo nome (sem acento/maiúscula), senão um ÚNICO personagem cujo nome contém o nome citado
 * ("Luciano" → "Luciano ZEEN"). Na dúvida (dois candidatos) não junta: cria um novo.
 */
export function matchLibrary(d: { name: string; existing: string | null }, library: Array<{ id: string; name: string }>): { id: string; name: string } | null {
  const byName = (n: string) => library.find((c) => normName(c.name) === normName(n));
  if (d.existing) { const hit = byName(d.existing); if (hit) return hit; }
  const exact = byName(d.name);
  if (exact) return exact;
  const key = normName(d.name);
  const padded = (n: string) => ` ${normName(n)} `;
  const contained = library.filter((c) => padded(c.name).includes(` ${key} `));
  return key && contained.length === 1 ? contained[0]! : null;
}

/** Quais personagens do elenco estão numa cena: os que a IA marcou + os citados pelo nome no texto da cena. */
export function castInScene(o: { visual: string; sceneText?: string; marked?: string[]; cast: Array<{ name: string }> }): string[] {
  const hay = ` ${normName(`${o.visual} ${o.sceneText ?? ''}`)} `;
  const marked = new Set((o.marked ?? []).map(normName));
  const first = (n: string) => normName(n).split(' ')[0] ?? '';
  return o.cast
    .filter((c) => {
      const k = normName(c.name);
      if (!k) return false;
      if (marked.has(k) || hay.includes(` ${k} `)) return true;
      // "Luciano ZEEN" também é citado como "Luciano", se nenhum outro personagem começa igual
      return k.includes(' ') && hay.includes(` ${first(c.name)} `) && o.cast.filter((x) => first(x.name) === first(c.name)).length === 1;
    })
    .map((c) => c.name);
}

/** Retrato de referência de um personagem NOVO (vira a imagem que guia as cenas em que ele aparece sozinho). */
export function portraitPrompt(o: { name: string; description: string; age?: string | null; aspect: string }): string {
  const who = describeCharacter({ name: o.name, description: o.description, referenceUrls: [], age: o.age });
  return [
    `Character reference portrait of "${o.name}" for a video series, ${o.aspect === '9:16' ? 'vertical 9:16' : 'horizontal 16:9'} composition.`,
    who,
    'Upper body, facing the camera, natural expression, neutral soft background, clean even lighting, consistent style. No text, no watermark, no other people.',
  ].join('\n');
}
