/** Estilos de edição do Modo Documentário: ritmo, transição, zoom nas imagens e aparência do texto na tela. */
export interface EditStyle {
  key: string;
  label: string;
  description: string;
  /** Duração (s) do fade de entrada/saída de cada cena (a transição entre cenas). */
  fade: number;
  /** Intensidade do zoom lento (Ken Burns) nas imagens: 0.1 = 10% de aproximação. */
  zoom: number;
  /** Tamanho do texto na tela, como fração da altura do vídeo. */
  textSize: number;
  /** Tarja escura atrás do texto. */
  textBox: boolean;
  /** Barras pretas de cinema em cima e embaixo. */
  bars: boolean;
  /** Duração máxima (s) de cada cena: cenas mais curtas = cortes mais rápidos. */
  maxScene: number;
}

export const STYLES: Record<string, EditStyle> = {
  documentary: { key: 'documentary', label: 'Documentário', description: 'Ritmo calmo, fade suave, zoom lento e texto em tarja na parte de baixo.', fade: 0.5, zoom: 0.12, textSize: 0.045, textBox: true, bars: false, maxScene: 16 },
  dynamic: { key: 'dynamic', label: 'Curiosidades (dinâmico)', description: 'Cortes rápidos, zoom forte e texto grande: bom para Reels, Shorts e TikTok.', fade: 0.12, zoom: 0.22, textSize: 0.06, textBox: true, bars: false, maxScene: 8 },
  cinematic: { key: 'cinematic', label: 'Cinematográfico', description: 'Barras de cinema, fades longos e texto discreto.', fade: 0.8, zoom: 0.08, textSize: 0.038, textBox: false, bars: true, maxScene: 20 },
};

export const styleOf = (key: string | null | undefined): EditStyle => STYLES[key ?? ''] ?? STYLES.documentary!;
