/** Idiomas de geração. Uma única lista: telas, prompts e pesquisa usam as mesmas definições. */
export interface Language {
  code: string;
  /** Nome em inglês, usado nas instruções para a IA (modelos seguem melhor assim). */
  name: string;
  /** Nome para o usuário. */
  label: string;
  /** Código da Wikipédia (subdomínio). */
  wiki: string;
}

export const LANGUAGES: readonly Language[] = [
  { code: 'pt-BR', name: 'Brazilian Portuguese', label: 'Português (Brasil)', wiki: 'pt' },
  { code: 'en', name: 'English', label: 'Inglês', wiki: 'en' },
  { code: 'es', name: 'Spanish', label: 'Espanhol', wiki: 'es' },
  { code: 'fr', name: 'French', label: 'Francês', wiki: 'fr' },
  { code: 'de', name: 'German', label: 'Alemão', wiki: 'de' },
  { code: 'it', name: 'Italian', label: 'Italiano', wiki: 'it' },
  { code: 'ja', name: 'Japanese', label: 'Japonês', wiki: 'ja' },
  { code: 'ko', name: 'Korean', label: 'Coreano', wiki: 'ko' },
  { code: 'ru', name: 'Russian', label: 'Russo', wiki: 'ru' },
  { code: 'tr', name: 'Turkish', label: 'Turco', wiki: 'tr' },
] as const;

export const DEFAULT_LANGUAGE = 'pt-BR';

export const findLanguage = (code: string | null | undefined): Language | undefined => LANGUAGES.find((l) => l.code === code);
export const isLanguage = (code: unknown): code is string => typeof code === 'string' && !!findLanguage(code);
/** Código válido ou o padrão (nunca lança: dado antigo ou inválido cai no padrão). */
export const normalizeLanguage = (code: string | null | undefined): string => (findLanguage(code) ? code! : DEFAULT_LANGUAGE);
export const languageName = (code: string | null | undefined): string => (findLanguage(code) ?? findLanguage(DEFAULT_LANGUAGE)!).name;
export const wikiLang = (code: string | null | undefined): string => (findLanguage(code) ?? findLanguage(DEFAULT_LANGUAGE)!).wiki;

/** Instrução de idioma para texto livre (Estúdio de IA). Vazio = automático (o idioma do pedido). */
export const textDirective = (code: string | null | undefined): string =>
  findLanguage(code) ? `Write the entire response in ${languageName(code)}, regardless of the language of the request.` : '';
/** Para imagens: qualquer texto dentro da imagem no idioma escolhido. */
export const imageDirective = (code: string | null | undefined): string =>
  findLanguage(code) ? ` Any text that appears inside the image must be in ${languageName(code)}.` : '';
/** Para vídeo: falas e textos no idioma escolhido. */
export const videoDirective = (code: string | null | undefined): string =>
  findLanguage(code) ? ` Any spoken dialogue and any text must be in ${languageName(code)}.` : '';
