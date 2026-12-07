'use server';
import { redirect } from 'next/navigation';
import { after } from 'next/server';
import { run } from '@/lib/action';
import { requireSession } from '@/lib/auth';
import { optStr, str } from '@/lib/form';
import { UserError, userMessage } from '@/server/errors';
import { advanceProject, cancelProject, createVideoProject, regenerateScene, regenerateThumbnail, resumeProject, updateProjectCopy } from '@/server/studio/pipeline';
import { DEFAULT_POST_TIME } from '@/server/publishing/auto';
import { DEFAULT_TIMEZONE, isValidClock, isValidTimeZone, zonedToUtc } from '@/server/publishing/time';
import { getWorkspace } from '@/server/workspace';

export type StudioState = { error?: string };

export async function createProjectAction(_prev: StudioState, fd: FormData): Promise<StudioState> {
  await requireSession();
  let id: string;
  try {
    const ws = await getWorkspace();
    const sel = str(fd, 'characterId'); // '' = personagem do grupo; 'none' = sem personagem; id = este
    const aspect = str(fd, 'aspect');
    const target = str(fd, 'target');
    // quando postar: dia seguinte no horário padrão (o normal), data e hora escolhidas, ou não agendar
    const tz = isValidTimeZone(str(fd, 'timezone')) ? str(fd, 'timezone') : DEFAULT_TIMEZONE;
    const wantMode = str(fd, 'publishMode');
    const publishMode = wantMode === 'AT' ? 'AT' : wantMode === 'NEXT_DAY' ? 'NEXT_DAY' : 'NONE';
    let publishAt: Date | null = null;
    if (publishMode === 'AT') {
      try { publishAt = zonedToUtc(str(fd, 'publishAt'), tz); } catch { throw new UserError('Escolha a data e a hora da postagem.'); }
    }
    const publishTime = isValidClock(str(fd, 'publishTime')) ? str(fd, 'publishTime') : DEFAULT_POST_TIME;
    const r = await createVideoProject({
      publishMode, publishAt, publishTime, timezone: tz,
      workspaceId: ws.id,
      prompt: str(fd, 'prompt'),
      targetSeconds: Number(str(fd, 'seconds')),
      // "Para quem é": g:<id> = grupo, a:<id> = perfil/canal
      groupId: target.startsWith('g:') ? target.slice(2) : null,
      accountId: target.startsWith('a:') ? target.slice(2) : null,
      characterId: sel === '' ? undefined : sel === 'none' ? null : sel,
      autoCast: fd.get('autoCast') === 'on',
      mode: str(fd, 'mode') === 'DOC' ? 'DOC' : 'AI',
      sourceMode: ['STOCK', 'AI', 'MIXED'].includes(str(fd, 'sourceMode')) ? (str(fd, 'sourceMode') as 'STOCK' | 'AI' | 'MIXED') : 'MIXED',
      style: str(fd, 'style') || undefined,
      voice: str(fd, 'voice') || 'none',
      language: str(fd, 'language') || undefined,
      aspect: aspect === '9:16' || aspect === '16:9' ? aspect : undefined,
    });
    id = r.id;
  } catch (e) {
    return { error: userMessage(e) };
  }
  // começa já (roteiro e envio das cenas), depois da resposta; o resto é conduzido pela tela e pelo agendador
  after(() => advanceProject(id, { deadlineMs: 200_000 }).catch((e) => console.error('[studio-start]', e)));
  redirect(`/studio/${id}`);
}

/** Liga "permitir modelos sem preço" (Custos): o vídeo passa a ser gerado mesmo se o modelo não tiver preço (o gasto desse modelo não é controlado). */
export async function allowUnpricedModelsAction(): Promise<{ ok: boolean }> {
  await requireSession();
  const ws = await getWorkspace();
  const { prisma } = await import('@social-manager/db');
  await prisma.wallet.update({ where: { workspaceId: ws.id }, data: { allowUnpricedModels: true } });
  return { ok: true };
}

/** Chamado pela tela enquanto o vídeo está em andamento: avança um pouco e devolve. */
export async function advanceAction(projectId: string): Promise<string> {
  await requireSession();
  const ws = await getWorkspace();
  const { prisma } = await import('@social-manager/db');
  if (!(await prisma.videoProject.count({ where: { id: projectId, workspaceId: ws.id } }))) return 'NOT_FOUND';
  return (await advanceProject(projectId, { deadlineMs: 20_000 })).status;
}

export async function resumeAction(fd: FormData) {
  const id = str(fd, 'entityId');
  await run(`/studio/${id}`, async (ws) => {
    await resumeProject(ws, id);
    after(() => advanceProject(id, { deadlineMs: 200_000 }).catch((e) => console.error('[studio-resume]', e)));
    return 'Retomando o que falhou.';
  });
}

export async function cancelAction(fd: FormData) {
  const id = str(fd, 'entityId');
  await run(`/studio/${id}`, async (ws) => {
    await cancelProject(ws, id);
    return 'Projeto cancelado. Cenas já enviadas ao Google continuam e são cobradas por ele.';
  });
}

export async function updateCopyAction(fd: FormData) {
  const id = str(fd, 'entityId');
  await run(`/studio/${id}`, async (ws) => {
    await updateProjectCopy(ws, id, { selectedTitle: str(fd, 'selectedTitle'), description: str(fd, 'description'), tags: str(fd, 'tags'), hashtags: str(fd, 'hashtags') });
    return 'Textos salvos.';
  });
}

export async function regenerateThumbAction(fd: FormData) {
  const id = str(fd, 'entityId');
  await run(`/studio/${id}`, async (ws) => {
    await regenerateThumbnail(ws, id);
    return 'Nova thumbnail gerada.';
  });
}

export async function regenerateSceneAction(fd: FormData) {
  const id = str(fd, 'entityId');
  await run(`/studio/${id}`, async (ws) => {
    await regenerateScene(ws, id, str(fd, 'sceneId'), { narration: str(fd, 'narration'), query: str(fd, 'query'), visual: str(fd, 'visual') });
    after(() => advanceProject(id, { deadlineMs: 200_000 }).catch((e) => console.error('[studio-scene]', e)));
    return 'Refazendo a cena. O vídeo final será montado de novo.';
  });
}
