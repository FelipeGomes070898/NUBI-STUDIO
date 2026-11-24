import { generateJSON } from "./providers/llm";

export type Identity = {
  nameOptions: string[]; chosenName: string; audience: string; competitors: string[]; opportunities: string[];
  description: string; keywords: string[]; visual: { palette: string[]; style: string; logoBrief: string; bannerBrief: string };
  language: string;
};
export type Strategy = { cadence: string; pillars: string[]; days30: { week: number; focus: string; videos: string[] }[]; policyNotes: string[] };

export async function generateChannelPackage(userId: string, channelId: string, niche: string, language: string) {
  const r = await generateJSON<{ identity: Identity; strategy: Strategy; ideas: { title: string; angle: string }[] }>({
    userId, channelId, maxTokens: 6000,
    system: "Você é estrategista de canais do YouTube. Gere conteúdo ORIGINAL e honesto. Não afirme dados de concorrentes que não possa saber: em 'competitors' dê apenas TIPOS de canais/formatos, marcados como hipóteses, sem inventar nomes ou números. Não prometa monetização.",
    prompt: `Nicho: ${niche}\nIdioma: ${language}\nRetorne JSON {identity:{nameOptions(10),chosenName,audience,competitors[],opportunities[],description,keywords[],visual:{palette[hex],style,logoBrief,bannerBrief},language}, strategy:{cadence,pillars[],days30:[{week,focus,videos[]}],policyNotes[]}, ideas:[20 x {title,angle}]}`,
  });
  return r;
}

export type VideoPlan = {
  research: { facts: { claim: string; source: string }[]; hypotheses: string[]; unverifiedNote: string };
  chapters: string[]; script: string;
  scenes: { n: number; seconds: number; narration: string; visual: string; imagePrompt: string; videoPrompt: string;
    camera: string; animation: string; overlays: string; sfx: string; transition: string }[];
  metadata: { title: string; altTitles: string[]; description: string; shortDescription: string; tags: string[]; hashtags: string[];
    chapters: { t: string; title: string }[]; category: string; playlist: string; aiDisclosure: string; madeForKids: boolean };
};

export async function generateVideoPlan(userId: string, channelId: string, a: {
  niche: string; language: string; topic: string; userScript?: string; durationSec: number; aspect: string; previousTitles: string[];
}) {
  return generateJSON<VideoPlan>({
    userId, channelId, maxTokens: 12000,
    system: "Você é roteirista/diretor de documentários para YouTube. Roteiro ORIGINAL, narrativa própria, sem copiar vídeos ou textos de terceiros. Separe fatos verificáveis de hipóteses. Em 'source' cite apenas fontes reais e conhecidas (NASA, ESA, periódicos) ou escreva 'a verificar'. Título preciso, sem clickbait enganoso.",
    prompt: `Canal (nicho): ${a.niche}\nIdioma: ${a.language}\nTema: ${a.topic}\nDuração alvo: ${a.durationSec}s (~${Math.round(a.durationSec * 2.4)} palavras de narração)\nProporção: ${a.aspect}\nVídeos anteriores (evite repetir ângulo): ${a.previousTitles.join(" | ") || "nenhum"}\n${a.userScript ? "Roteiro do usuário a transformar em plano:\n" + a.userScript : ""}\nRetorne JSON {research:{facts[{claim,source}],hypotheses[],unverifiedNote},chapters[],script,scenes[{n,seconds,narration,visual,imagePrompt,videoPrompt,camera,animation,overlays,sfx,transition}],metadata:{title,altTitles[],description,shortDescription,tags[],hashtags[],chapters[{t,title}],category,playlist,aiDisclosure,madeForKids}}. A soma de seconds das cenas deve ≈ ${a.durationSec}.`,
  });
}
