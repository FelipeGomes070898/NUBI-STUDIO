import { languageName } from '../ai/language';
/** Prompts e leitura das respostas do Modo Documentário (vídeos longos montados com imagens e vídeos reais + IA). */
import { z } from 'zod';
import { extractJson } from './prompts';
import type { EditStyle } from './styles';

const JSON_ONLY = 'Responda SOMENTE com JSON válido, sem texto antes ou depois e sem cercas de código.';

export const maxDocSeconds = () => (Number(process.env.STUDIO_DOC_MAX_SECONDS) > 0 ? Number(process.env.STUDIO_DOC_MAX_SECONDS) : 1200);
export const maxDocScenes = () => (Number(process.env.STUDIO_DOC_MAX_SCENES) > 0 ? Number(process.env.STUDIO_DOC_MAX_SCENES) : 220);
const CHAPTER_SCENES = 14;

/** Duração média de cada cena do estilo (estilos rápidos = cenas curtas). */
export const avgSceneSeconds = (s: EditStyle) => Math.min(10, Math.max(4, Math.round(s.maxScene * 0.5)));
/** Quantas cenas um vídeo de `seconds` precisa. */
export const docSceneCount = (seconds: number, s: EditStyle) => Math.min(maxDocScenes(), Math.max(1, Math.round(seconds / avgSceneSeconds(s))));
/** Quantas chamadas de roteiro (1 de estrutura + 1 por capítulo). */
export const docChapterCount = (scenes: number) => Math.max(1, Math.ceil(scenes / CHAPTER_SCENES));

const role = (language?: string) => `Você é documentarista e roteirista de vídeos longos para YouTube e redes sociais. Escreva todo o texto voltado ao público (títulos de capítulo, narração, texto na tela) em ${languageName(language)}: claro, envolvente e fiel aos fatos. `;
const FACTS_RULE = 'Use APENAS os fatos dos TRECHOS DE PESQUISA e do texto do usuário; não invente números, datas nem citações. Se faltar fato, fale de forma geral. ';

export function outlinePrompt(o: { language?: string; idea: string; facts: string; scenes: number; seconds: number }) {
  const chapters = docChapterCount(o.scenes);
  return {
    system: role(o.language) + 'Você estrutura o vídeo em capítulos com começo (gancho), meio e fim. ' + FACTS_RULE + JSON_ONLY,
    prompt:
      `TEMA / ROTEIRO DO USUÁRIO:\n${o.idea.slice(0, 12_000)}\n\n` + (o.facts ? `TRECHOS DE PESQUISA:\n${o.facts}\n\n` : '') +
      `O vídeo terá ${o.scenes} cenas (cerca de ${Math.round(o.seconds / 60 * 10) / 10} minutos). Divida em ${chapters} capítulo(s) cujas cenas somam EXATAMENTE ${o.scenes}. ` +
      'Devolva: {"chapters":[{"title":"título do capítulo","focus":"o que este capítulo conta, em 1 frase","scenes":número}]}',
  };
}

const OutlineSchema = z.object({ chapters: z.array(z.object({ title: z.string().min(1), focus: z.string().default(''), scenes: z.coerce.number().int().min(1) })).min(1) });
export interface Chapter { title: string; focus: string; scenes: number }

/** Lê a estrutura e ajusta a soma de cenas para o total pedido (a IA erra a conta com frequência). */
export function parseOutline(text: string, total: number): Chapter[] {
  const raw = OutlineSchema.parse(extractJson(text)).chapters.slice(0, Math.max(1, Math.ceil(total / 3)));
  const chapters = raw.map((c) => ({ title: c.title.trim().slice(0, 120), focus: c.focus.trim().slice(0, 300), scenes: Math.min(CHAPTER_SCENES * 2, c.scenes) }));
  let sum = chapters.reduce((a, c) => a + c.scenes, 0);
  for (let i = 0; sum !== total && i < 1000; i++) {
    const c = chapters[i % chapters.length]!;
    if (sum < total) { c.scenes++; sum++; } else if (c.scenes > 1) { c.scenes--; sum--; }
  }
  if (sum !== total) throw new Error('a estrutura não fecha com o total de cenas');
  return chapters;
}

export interface DocScene { narration: string; overlay: string; query: string; visual: string; kind: 'video' | 'image'; seconds: number }

export function chapterPrompt(o: { language?: string; idea: string; facts: string; chapter: Chapter; index: number; total: number; count: number; prev: string[]; style: EditStyle; sourceMode: string }) {
  const avg = avgSceneSeconds(o.style);
  return {
    system: role(o.language) + 'Você escreve as cenas de UM capítulo: cada cena tem um trecho de narração e a mídia que a ilustra. ' + FACTS_RULE + JSON_ONLY,
    prompt:
      `TEMA / ROTEIRO DO USUÁRIO:\n${o.idea.slice(0, 8_000)}\n\n` + (o.facts ? `TRECHOS DE PESQUISA:\n${o.facts}\n\n` : '') +
      `CAPÍTULO ${o.index + 1} de ${o.total}: "${o.chapter.title}" — ${o.chapter.focus}\n` +
      (o.prev.length ? `Últimas falas do capítulo anterior (continue sem repetir): ${o.prev.join(' | ')}\n` : '') +
      `Escreva EXATAMENTE ${o.count} cena(s). Cada cena dura cerca de ${avg} segundos (entre 3 e ${o.style.maxScene}). ` +
      `Para cada cena: "narration" = a fala em ${languageName(o.language)} (1 a 2 frases, ~2,5 palavras por segundo); "overlay" = texto curto na tela em ${languageName(o.language)} (até 60 caracteres, um dado, nome ou data; pode ser ""); ` +
      '"query" = 2 a 5 palavras em INGLÊS para buscar foto/vídeo real em bancos como Pexels, NASA e Wikimedia (concreto e fotografável, ex.: "andromeda galaxy telescope"); ' +
      '"visual" = descrição em inglês de UMA imagem para um gerador de imagens (sem texto escrito na imagem); ' +
      `"kind" = "video" se o movimento ajuda, senão "image"${o.sourceMode === 'AI' ? ' (as imagens serão geradas por IA)' : ''}; "seconds" = duração em inteiro. ` +
      'Devolva: {"scenes":[{"narration":"","overlay":"","query":"","visual":"","kind":"video","seconds":6}]}',
  };
}

const ScenesSchema = z.object({
  scenes: z.array(z.object({
    narration: z.string().default(''), overlay: z.string().nullish(), query: z.string().default(''), visual: z.string().default(''),
    kind: z.string().nullish(), seconds: z.coerce.number().nullish(),
  })).min(1),
});

export function parseDocScenes(text: string, expected: number, style: EditStyle): DocScene[] {
  const parsed = ScenesSchema.parse(extractJson(text)).scenes;
  if (parsed.length < expected) throw new Error(`vieram ${parsed.length} cena(s), esperado ${expected}`);
  return parsed.slice(0, expected).map((s) => {
    const narration = s.narration.replace(/\s+/g, ' ').trim().slice(0, 600);
    if (!narration) throw new Error('uma cena veio sem narração');
    const visual = s.visual.replace(/\s+/g, ' ').trim().slice(0, 400);
    const query = s.query.replace(/[^\p{L}\p{N} '-]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 100) || visual.slice(0, 60);
    const seconds = Math.round(Math.min(style.maxScene, Math.max(3, Number.isFinite(Number(s.seconds)) && Number(s.seconds) > 0 ? Number(s.seconds) : avgSceneSeconds(style))));
    return { narration, overlay: (s.overlay ?? '').replace(/\s+/g, ' ').trim().slice(0, 80), query, visual: visual || query, kind: s.kind === 'video' ? 'video' : 'image', seconds };
  });
}

/** Tema para a pesquisa na Wikipédia: a primeira linha do texto, sem o "documentário sobre". */
export function researchTopic(idea: string): string {
  const first = idea.split('\n').map((l) => l.trim()).find(Boolean) ?? idea;
  return first.replace(/^(fa[çc]a|crie|criar|fazer|quero|gere)\b[^:]*?\b(sobre|de|do|da)\s+/i, '').replace(/^(document[aá]rio|v[ií]deo)\s+(sobre|de|do|da)\s+/i, '').slice(0, 100);
}
