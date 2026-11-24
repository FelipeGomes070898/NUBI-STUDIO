import fs from "node:fs";
import { NextRequest, NextResponse } from "next/server";
import { getUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { absPath, type AssetRow } from "@/lib/storage";

/** Serve mídia do usuário dono, com suporte a Range (preview de vídeo/áudio). */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const u = await getUser(); if (!u) return new NextResponse("unauthorized", { status: 401 });
  const a = db().prepare("SELECT * FROM media_assets WHERE id=? AND user_id=?").get((await params).id, u.id) as AssetRow | undefined;
  if (!a) return new NextResponse("not found", { status: 404 });
  const file = absPath(a.path); const size = fs.statSync(file).size;
  const dl: Record<string, string> = req.nextUrl.searchParams.get("download") ? { "content-disposition": `attachment; filename="${a.path.split("/").pop()}"` } : {};
  const range = req.headers.get("range")?.match(/bytes=(\d*)-(\d*)/);
  if (range) {
    const start = range[1] ? Number(range[1]) : 0, end = range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
    if (start > end || start >= size) return new NextResponse("bad range", { status: 416, headers: { "content-range": `bytes */${size}` } });
    const s = fs.createReadStream(file, { start, end });
    return new NextResponse(s as unknown as ReadableStream, { status: 206, headers: { "content-type": a.mime, "content-range": `bytes ${start}-${end}/${size}`, "accept-ranges": "bytes", "content-length": String(end - start + 1), ...dl } });
  }
  return new NextResponse(fs.createReadStream(file) as unknown as ReadableStream, { headers: { "content-type": a.mime, "content-length": String(size), "accept-ranges": "bytes", ...dl } });
}
