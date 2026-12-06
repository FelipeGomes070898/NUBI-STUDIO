import { generateJSON } from "./providers/llm";

export type Identity = {
  nameOptions: string[]; chosenName: string; audience: string; competitors: string[]; opportunities: string[];
  description: string; keywords: string[]; visual: { palette: string[]; style: string; logoBrief: string; bannerBrief: string };
  language: string;
};
export type Strategy = { cadence: string; pillars: string[]; days30: { week: number; focus: string; videos: string[] }[]; policyNotes: string[] };
export type Research = { facts: { claim: string; source: string }[]; hypotheses: string[]; unverifiedNote: string; angle?: string };
export type Metadata = {
  title: string; altTitles: string[]; description: string; shortDescription: string; tags: string[]; hashtags: string[];
  chapters: { t: string; title: string }[]; category: string; playlist: string; aiDisclosure: string; madeForKids: boolean;
  thumbnailText: string; thumbnailPrompt: string; source: "ai" | "basic";
};
export type ScenePlan = { visual: string; imagePrompt: string; videoPrompt: string; camera: string; animation: string; overlay: string; sfx: string; transition: string };
type Ctx = { userId: string; channelId: string; provider?: string | null };

const HONEST = "Conteúdo ORIGINAL e honesto; não copie vídeos, roteiros ou textos de terceiros; não prometa monetização; separe fatos verificáveis de hipóteses; cite fontes só se forem reais e conhecidas, senão escreva 'a verificar'.";

export async function generateChannelPackage(c: Ctx, niche: string, language: string) {
  return generateJSON<{ identity: Identity; strategy: Strategy; ideas: { title: string; angle: string }[] }>({
    ...c, maxTokens: 6000,
    system: `Você é estrategista de canais do YouTube. ${HONEST} Em 'competitors' dê apenas TIPOS de canais/formatos (hipóteses), sem inventar nomes ou números. Paleta com 3-4 cores hex.`,
    prompt: `Nicho: ${niche}\nIdioma: ${language}\nRetorne JSON {identity:{nameOptions(10),chosenName,audience,competitors[],opportunities[],description,keywords[],visual:{palette[hex],style,logoBrief,bannerBrief},language}, strategy:{cadence,pillars[],days30:[{week,focus,videos[]}],policyNotes[]}, ideas:[20 x {title,angle}]}`,
  });
}
export async function researchTopic(c: Ctx, a: { niche: string; language: string; topic: string; previousTitles: string[] }) {
  return generateJSON<Research>({ ...c, maxTokens: 4000,
    system: `Você é pesquisador de documentários. ${HONEST}`,
    prompt: `Canal: ${a.niche}\nIdioma: ${a.language}\nTema: ${a.topic}\nVídeos anteriores (evite repetir ângulo): ${a.previousTitles.join(" | ") || "nenhum"}\nRetorne JSON {facts:[{claim,source}] (8-12), hypotheses:[], unverifiedNote, angle (ângulo criativo próprio)}.` });
}
export const PRESETS: Record<string, { label: string; hint: string }> = {
  documentary: { label: "Documentário / história (padrão)", hint: "Narrativa de documentário com arco claro (gancho, contexto, desenvolvimento, clímax, conclusão)." },
  story: { label: "História / crime / mistério (casos reais)", hint: "Narrativa envolvente de caso real. Use APENAS fatos documentados; não acuse pessoas nem apresente suspeita como culpa; respeite a presunção de inocência; sem detalhes gráficos de violência; sem expor vítimas ou menores. Hipóteses devem ser rotuladas como hipóteses." },
  didyouknow: { label: "Você sabia? / Fatos curiosos", hint: "Formato curto de curiosidades: gancho forte nos primeiros 3 segundos, frases curtas e diretas, uma curiosidade verificável por bloco, termine com uma pergunta ao espectador. Sem exageros nem números inventados." },
  course: { label: "Curso / aula didática", hint: "Aula didática: abra com o objetivo da aula, explique passo a passo com exemplos concretos, destaque erros comuns, faça uma recapitulação e proponha um exercício prático no final. Tom claro e acolhedor, sem prometer resultados garantidos." },
};
export async function writeScript(c: Ctx, a: { niche: string; language: string; topic: string; research: Research; words: number; preset?: string }) {
  const r = await generateJSON<{ script: string; chapters: string[] }>({ ...c, maxTokens: Math.min(16000, Math.round(a.words * 3) + 1500),
    system: `Você é roteirista de documentários para narração. ${HONEST} Texto corrido para ser FALADO: sem marcações, sem indicações de cena, sem emojis, sem listas.`,
    prompt: `Idioma: ${a.language}\nCanal: ${a.niche}\nFormato: ${PRESETS[a.preset ?? ""]?.hint ?? PRESETS.documentary.hint}\nTema: ${a.topic}\nÂngulo: ${a.research.angle ?? "livre"}\nFatos: ${JSON.stringify(a.research.facts)}\nHipóteses (apresente como hipóteses): ${JSON.stringify(a.research.hypotheses)}\nExtensão-alvo: ~${a.words} palavras (±10%).\nRetorne JSON {script, chapters[]}.` });
  if (!r.script || r.script.split(/\s+/).length < 20) throw new Error("A IA devolveu um roteiro vazio ou curto demais.");
  return r;
}
export async function planScenes(c: Ctx, a: { niche: string; language: string; style: string; chunks: string[] }) {
  const r = await generateJSON<{ scenes: ScenePlan[] }>({ ...c, maxTokens: Math.min(16000, a.chunks.length * 400 + 800),
    system: `Você é diretor de fotografia/arte de documentários. Escreva prompts de imagem em INGLÊS, detalhados e consistentes entre cenas (mesmo estilo visual: ${a.style}). Sem texto/legendas dentro da imagem, sem marcas, sem pessoas reais identificáveis. 'overlay' = frase curta (<=6 palavras) no idioma do vídeo ou vazio.`,
    prompt: `Canal: ${a.niche}\nEstilo visual: ${a.style}\nPara cada trecho de narração (na ordem) retorne um item. Trechos:\n${a.chunks.map((t, i) => `${i + 1}. ${t}`).join("\n")}\nJSON {scenes:[{visual,imagePrompt,videoPrompt,camera,animation,overlay,sfx,transition}]} com EXATAMENTE ${a.chunks.length} itens.` });
  return r.scenes;
}
export async function generateMetadata(c: Ctx, a: { niche: string; language: string; topic: string; script: string; durationSec: number }) {
  const m = await generateJSON<Omit<Metadata, "source">>({ ...c, maxTokens: 3000,
    system: `Você é especialista em SEO de YouTube. ${HONEST} Título atraente porém preciso (<=70 caracteres), sem clickbait enganoso nem keyword stuffing. thumbnailText: 2-5 palavras de impacto, fiel ao conteúdo. thumbnailPrompt: prompt de imagem (inglês) sem texto.`,
    prompt: `Idioma: ${a.language}\nCanal: ${a.niche}\nTema: ${a.topic}\nDuração: ${a.durationSec}s\nRoteiro:\n${a.script.slice(0, 6000)}\nJSON {title,altTitles[],description,shortDescription,tags[],hashtags[],chapters[{t,title}],category,playlist,aiDisclosure,madeForKids,thumbnailText,thumbnailPrompt}` });
  return { ...m, source: "ai" as const };
}
export async function policyAnalysis(c: Ctx, a: { script: string; metadata: Metadata; policies: string[] }) {
  return generateJSON<{ findings: { level: "block" | "review" | "info"; area: string; text: string }[] }>({ ...c, maxTokens: 2500,
    system: `Você é revisor de conformidade do YouTube. Avalie com cautela e especificidade (não genérica). Áreas: originalidade, conteúdo reutilizado/inautêntico, direitos autorais, adequação a anunciantes, divulgação de conteúdo sintético, metadados enganosos, Diretrizes da Comunidade, desinformação. Se não houver problema numa área, não liste. Você NÃO garante aprovação.`,
    prompt: `Políticas de referência: ${a.policies.join("; ")}\nTítulo: ${a.metadata.title}\nDescrição: ${a.metadata.description.slice(0, 800)}\nTags: ${a.metadata.tags.join(", ")}\nRoteiro:\n${a.script.slice(0, 8000)}\nJSON {findings:[{level,area,text}]}` });
}

/** Divide o roteiro em trechos de narração (cenas) de ~18-45 palavras, sem cortar frases quando possível. */
export function splitScript(script: string): string[] {
  const sentences = script.replace(/\s+/g, " ").trim().split(/(?<=[.!?…])\s+/).filter(Boolean);
  const out: string[] = []; let cur: string[] = [], n = 0;
  const flush = () => { if (cur.length) out.push(cur.join(" ")); cur = []; n = 0; };
  for (const s of sentences) {
    const w = s.split(" ").length;
    if (w > 45) { flush(); const parts = s.split(/(?<=[,;:])\s+/); let buf = ""; for (const p of parts) { if ((buf + " " + p).split(" ").length > 40 && buf) { out.push(buf.trim()); buf = p; } else buf += " " + p; } if (buf.trim()) out.push(buf.trim()); continue; }
    cur.push(s); n += w;
    if (n >= 18) flush();
  }
  flush();
  if (out.length > 1 && out[out.length - 1].split(" ").length < 6) { const l = out.pop()!; out[out.length - 1] += " " + l; }
  return out;
}

export type Syllabus = { title: string; promise: string; modules: { title: string; lessons: { title: string; objective: string }[] }[] };
/** Estrutura de curso (módulos e aulas). Cada aula vira um vídeo produzido sob demanda — nada é gerado nem cobrado automaticamente. */
export async function generateSyllabus(c: Ctx, a: { topic: string; audience: string; language: string; lessons: number; minutesPerLesson: number }) {
  const r = await generateJSON<Syllabus>({ ...c, maxTokens: 4000,
    system: `Você é designer instrucional. ${HONEST} Crie estruturas de curso realistas e progressivas, sem prometer resultados, ganhos ou aprovação garantidos.`,
    prompt: `Idioma: ${a.language}\nTema do curso: ${a.topic}\nPúblico: ${a.audience}\nTotal de aulas: EXATAMENTE ${a.lessons} (~${a.minutesPerLesson} min cada), distribuídas em módulos.\nRetorne JSON {title,promise,modules:[{title,lessons:[{title,objective}]}]}.` });
  const n = r.modules?.reduce((x, m) => x + (m.lessons?.length ?? 0), 0) ?? 0;
  if (!r.title || !n) throw new Error("A IA devolveu um curso vazio.");
  return r;
}
