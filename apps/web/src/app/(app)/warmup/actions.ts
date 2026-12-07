'use server';
import { after } from 'next/server';
import { run } from '@/lib/action';
import { requireSession } from '@/lib/auth';
import { str } from '@/lib/form';
import { advanceProject } from '@/server/studio/pipeline';
import { createVideoFromPlan, generatePlan, refreshChannel, runNicheStep, saveProfile, setItem } from '@/server/warmup/prep';

const act = async (id: string, fn: (ws: string, actor: string) => Promise<string>) => {
  const me = await requireSession();
  await run(`/warmup/${id}`, (ws) => fn(ws, me.email));
};

export const refreshAction = async (fd: FormData) => { const id = str(fd, 'id'); await act(id, async (ws, a) => { await refreshChannel(ws, id, a); return 'Dados do canal atualizados.'; }); };
export const toggleItemAction = async (fd: FormData) => { const id = str(fd, 'id'); await act(id, async (ws, a) => { await setItem(ws, id, str(fd, 'key'), str(fd, 'done') === '1', a); return 'Checklist atualizado.'; }); };
export const profileAction = async (fd: FormData) => { const id = str(fd, 'id'); await act(id, async (ws, a) => { await saveProfile(ws, id, { niche: str(fd, 'niche'), language: str(fd, 'language'), audience: str(fd, 'audience'), contentType: str(fd, 'contentType') }, a); return 'Perfil do canal salvo.'; }); };
export const researchAction = async (fd: FormData) => { const id = str(fd, 'id'); await act(id, async (ws, a) => { await runNicheStep(ws, id, a); return 'Pesquisa de nicho concluída.'; }); };
export const planAction = async (fd: FormData) => { const id = str(fd, 'id'); await act(id, async (ws, a) => { await generatePlan(ws, id, a); return 'Plano editorial gerado.'; }); };
export const videoAction = async (fd: FormData) => {
  const id = str(fd, 'id');
  await act(id, async (ws, a) => {
    const pid = await createVideoFromPlan(ws, id, Number(str(fd, 'topic')), a);
    after(() => advanceProject(pid, { deadlineMs: 200_000 }).catch((e) => console.error('[warmup-video]', e)));
    return 'Vídeo criado e em produção. Acompanhe no Estúdio de vídeos.';
  });
};
