import { prisma } from '@social-manager/db';
import { NextResponse } from 'next/server';
import { requireSession } from '@/lib/auth';
import { assertOwnBlobUrl } from '@/server/blobUrl';
import { mediaStore } from '@/server/storage';
import { getWorkspace } from '@/server/workspace';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

/** Baixar o vídeo final ou a thumbnail de um projeto do PRÓPRIO workspace (?file=video|thumb). */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  await requireSession();
  const { id } = await params;
  const ws = await getWorkspace();
  const which = new URL(req.url).searchParams.get('file') === 'thumb' ? 'thumb' : 'video';
  const p = await prisma.videoProject.findFirst({ where: { id, workspaceId: ws.id }, select: { selectedTitle: true, finalMediaId: true, thumbUrl: true } });
  if (!p) return NextResponse.json({ error: 'Não encontrado' }, { status: 404 });
  const name = (p.selectedTitle ?? 'video').replace(/[^\p{L}\p{N} _-]+/gu, '').trim().slice(0, 80) || 'video';
  const send = (bytes: ArrayBuffer | Uint8Array, mime: string, ext: string) =>
    new NextResponse(Buffer.from(bytes as ArrayBuffer), { headers: { 'Content-Type': mime, 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(name)}.${ext}`, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store' } });

  if (which === 'thumb') {
    if (!p.thumbUrl) return NextResponse.json({ error: 'Sem thumbnail' }, { status: 404 });
    try { assertOwnBlobUrl(p.thumbUrl); } catch { return NextResponse.json({ error: 'Não encontrado' }, { status: 404 }); }
    const r = await fetch(p.thumbUrl, { redirect: 'error' });
    return r.ok ? send(await r.arrayBuffer(), r.headers.get('content-type') ?? 'image/png', (r.headers.get('content-type') ?? '').includes('jpeg') ? 'jpg' : 'png') : NextResponse.json({ error: 'Arquivo ausente' }, { status: 404 });
  }
  const media = p.finalMediaId ? await prisma.mediaAsset.findUnique({ where: { id: p.finalMediaId }, select: { storageKey: true, url: true } }) : null;
  if (!media) return NextResponse.json({ error: 'Vídeo ainda não está pronto' }, { status: 404 });
  if (media.url) {
    try { assertOwnBlobUrl(media.url); } catch { return NextResponse.json({ error: 'Não encontrado' }, { status: 404 }); }
    const r = await fetch(media.url, { redirect: 'error' });
    return r.ok ? send(await r.arrayBuffer(), 'video/mp4', 'mp4') : NextResponse.json({ error: 'Arquivo ausente' }, { status: 404 });
  }
  const data = await mediaStore.get(media.storageKey);
  return data ? send(data, 'video/mp4', 'mp4') : NextResponse.json({ error: 'Arquivo ausente' }, { status: 404 });
}
