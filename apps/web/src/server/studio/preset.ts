import { z } from 'zod';
import { STYLES } from './styles';

/** Perfil de vídeo salvo por perfil/canal ou grupo: pré-preenche o Estúdio. Tudo opcional. */
export const PresetSchema = z.object({
  aspect: z.enum(['9:16', '16:9']).optional(),
  seconds: z.number().int().min(3).max(7200).optional(),
  mode: z.enum(['AI', 'DOC']).optional(),
  sourceMode: z.enum(['AI', 'STOCK', 'MIXED']).optional(),
  style: z.string().refine((k) => k in STYLES).optional(),
  voice: z.string().max(40).optional(),
});
export type VideoPreset = z.infer<typeof PresetSchema>;

/** Lê o JSON do banco; qualquer coisa inválida vira "sem perfil" (nunca quebra a tela). */
export function readPreset(raw: unknown): VideoPreset | null {
  const r = PresetSchema.safeParse(raw);
  return r.success && Object.keys(r.data).length ? r.data : null;
}

export const ASPECT_LABEL = { '9:16': 'vertical 9:16', '16:9': 'horizontal 16:9' } as const;

/** Resumo curto para mostrar nas telas: "vertical 9:16 · 60s · documentário". */
export function describePreset(p: VideoPreset | null): string {
  if (!p) return 'sem perfil salvo';
  return [p.aspect && ASPECT_LABEL[p.aspect], p.seconds && `${p.seconds}s`, p.mode === 'DOC' ? 'documentário' : p.mode === 'AI' ? 'só IA' : null, p.style && STYLES[p.style]?.label].filter(Boolean).join(' · ') || 'sem perfil salvo';
}
