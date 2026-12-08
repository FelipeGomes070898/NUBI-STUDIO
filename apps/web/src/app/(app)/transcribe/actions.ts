'use server';
import { run } from '@/lib/action';
import { optStr, str } from '@/lib/form';
import { importOwnCaptions, transcribeUpload } from '@/server/transcribe/service';

export async function transcribeAction(fd: FormData) {
  await run('/transcribe', async (ws) => {
    const id = await transcribeUpload(ws, { url: str(fd, 'url'), title: optStr(fd, 'title'), language: optStr(fd, 'language') });
    return { message: 'Transcrição concluída.', to: `/transcribe?t=${id}` };
  });
}

export async function captionsAction(fd: FormData) {
  await run('/transcribe', async (ws) => {
    const id = await importOwnCaptions(ws, { accountId: str(fd, 'accountId'), video: str(fd, 'video'), language: optStr(fd, 'language') });
    return { message: 'Legendas importadas.', to: `/transcribe?t=${id}` };
  });
}
