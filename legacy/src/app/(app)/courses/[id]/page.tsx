import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import type { Syllabus } from "@/lib/ai-tasks";

export default async function Course({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireUser();
  const c = db().prepare("SELECT * FROM courses WHERE id=? AND user_id=?").get((await params).id, u.id) as { id: string; channel_id: string; title: string; json: string } | undefined; if (!c) notFound();
  const sy = JSON.parse(c.json) as Syllabus & { minutes: number }; let n = 0;
  return (<div className="max-w-3xl space-y-4"><Link href="/courses" className="text-sm text-muted">← Cursos</Link><h1 className="text-2xl font-semibold">{sy.title}</h1><p className="text-sm text-muted">{sy.promise}</p>
    {sy.modules.map((m, i) => (<div key={i} className="card"><h2 className="mb-2 font-medium">Módulo {i + 1} — {m.title}</h2>
      <ol className="space-y-2 text-sm">{m.lessons.map((l) => { n++; const topic = `${sy.title} — Aula ${n}: ${l.title}. Objetivo: ${l.objective}`;
        return <li key={n}><b>Aula {n}: {l.title}</b><span className="text-muted"> — {l.objective}</span> <Link className="text-accent2" href={`/channels/${c.channel_id}/videos/new?preset=course&duration=${sy.minutes * 60}&topic=${encodeURIComponent(topic)}`}>produzir esta aula</Link></li>; })}</ol></div>))}</div>);
}
