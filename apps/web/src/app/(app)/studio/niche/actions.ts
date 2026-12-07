'use server';
import { run } from '@/lib/action';
import { optStr, str } from '@/lib/form';
import { isLanguage } from '@/server/ai/language';
import { UserError } from '@/server/errors';
import { researchNiche } from '@/server/studio/niche';

export async function researchAction(fd: FormData) {
  await run('/studio/niche', async (ws) => {
    const language = str(fd, 'language') || 'pt-BR';
    if (!isLanguage(language)) throw new UserError('Idioma inválido.');
    const id = await researchNiche(ws, { niche: str(fd, 'niche'), language, goal: optStr(fd, 'goal') });
    return { message: 'Pesquisa concluída.', to: `/studio/niche?report=${id}` };
  });
}
