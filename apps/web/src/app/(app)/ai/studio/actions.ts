'use server';
import type { AITask } from '@social-manager/db';
import { run } from '@/lib/action';
import { int, oneOf, optStr, str } from '@/lib/form';
import { runAIJob } from '@/server/ai/jobs';
import { imageDirective, isLanguage, textDirective, videoDirective } from '@/server/ai/language';
import { UserError } from '@/server/errors';

const TASKS: AITask[] = ['SCRIPT', 'SCRIPT_REVISION', 'CAPTION', 'IMAGE', 'NARRATION', 'VIDEO'];

export async function generateAction(fd: FormData) {
  await run('/ai/studio', async (ws) => {
    const task = oneOf(fd, 'task', TASKS, 'Tarefa');
    const lang = optStr(fd, 'language') ?? '';
    if (lang && !isLanguage(lang)) throw new UserError('Idioma inválido.');
    const modality = task === 'IMAGE' ? 'IMAGE' : task === 'VIDEO' ? 'VIDEO' : task === 'NARRATION' ? 'AUDIO' : 'TEXT';
    // O idioma escolhido vira instrução para a IA (texto), ou parte do pedido (imagem e vídeo). Narração: a voz lê o texto como está.
    const prompt = str(fd, 'prompt') + (modality === 'IMAGE' ? imageDirective(lang) : modality === 'VIDEO' ? videoDirective(lang) : '');
    const system = modality === 'TEXT' ? [optStr(fd, 'system'), textDirective(lang)].filter(Boolean).join('\n\n') || undefined : optStr(fd, 'system');
    const id = await runAIJob({
      workspaceId: ws,
      task,
      prompt,
      clientId: optStr(fd, 'clientId'),
      requestedModelId: optStr(fd, 'modelId'),
      requestedBy: 'admin',
      params: {
        system,
        maxOutputTokens: int(fd, 'maxOutputTokens', 'Máx. de tokens de saída', 1, 32000),
        voice: optStr(fd, 'voice'),
        imageSize: optStr(fd, 'imageSize'),
      },
    });
    return { message: 'Geração concluída — veja o resultado abaixo.', to: `/ai/studio?job=${id}` };
  });
}
