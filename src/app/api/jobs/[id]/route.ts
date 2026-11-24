import { NextRequest, NextResponse } from "next/server";
import { getUser } from "@/lib/auth";
import { db } from "@/lib/db";

/** Status do job de produção (video id) ou de publicação (?kind=publish). */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const u = await getUser(); if (!u) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const id = (await params).id;
  if (req.nextUrl.searchParams.get("kind") === "publish") {
    const j = db().prepare("SELECT status,stage,bytes_sent,total_bytes,yt_video_id,error_json,attempts FROM publishing_jobs WHERE video_id=? AND user_id=? ORDER BY created_at DESC LIMIT 1").get(id, u.id);
    return NextResponse.json(j ?? null);
  }
  const j = db().prepare("SELECT r.status,r.stage,r.progress,r.error_json,r.attempts FROM render_jobs r JOIN videos v ON v.id=r.video_id JOIN channels c ON c.id=v.channel_id WHERE r.video_id=? AND c.user_id=? ORDER BY r.created_at DESC LIMIT 1").get(id, u.id);
  return NextResponse.json(j ?? null);
}
