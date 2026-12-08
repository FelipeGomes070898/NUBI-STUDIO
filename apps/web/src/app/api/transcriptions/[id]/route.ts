import { NextResponse } from 'next/server';
import { requireSession } from '@/lib/auth';
import { getTranscription, transcriptionSrt } from '@/server/transcribe/service';
import { getWorkspace } from '@/server/workspace';

export const dynamic = 'force-dynamic';

/** Exporta a transcrição do PRÓPRIO workspace: ?format=txt (padrão) ou srt. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  await requireSession();
  const { id } = await params;
  const ws = await getWorkspace();
  const t = await getTranscription(ws.id, id);
  if (!t || t.status !== 'DONE' || !t.text) return NextResponse.json({ error: 'Não encontrado' }, { status: 404 });
  const srt = new URL(req.url).searchParams.get('format') === 'srt';
  const name = t.title.replace(/[^\p{L}\p{N} _-]+/gu, '').trim().slice(0, 80) || 'transcricao';
  return new NextResponse(srt ? transcriptionSrt(t.segments) : t.text, {
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(name)}.${srt ? 'srt' : 'txt'}`, 'X-Content-Type-Options': 'nosniff' },
  });
}
