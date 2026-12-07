"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ErrorBox } from "./ErrorBox";
import type { ErrView } from "@/lib/errors";

type Job = { status: string; stage: string | null; progress?: number; error_json: string | null; attempts?: number; bytes_sent?: number; total_bytes?: number } | null;
/** Faz polling do job e atualiza a página ao terminar. */
export default function JobProgress({ id, kind, stages, label }: { id: string; kind: "render" | "publish"; stages?: [string, string][]; label: string }) {
  const [job, setJob] = useState<Job>(null); const router = useRouter();
  useEffect(() => {
    let alive = true, last = "";
    const tick = async () => {
      try { const r = await fetch(`/api/jobs/${id}${kind === "publish" ? "?kind=publish" : ""}`); const j: Job = await r.json(); if (!alive) return; setJob(j);
        const sig = `${j?.status}`; if (last && sig !== last && (j?.status === "done" || j?.status === "failed")) router.refresh(); last = sig; } catch { /* tenta de novo */ }
    };
    tick(); const t = setInterval(tick, 1500); return () => { alive = false; clearInterval(t); };
  }, [id, kind, router]);
  if (!job) return null;
  const err: ErrView | null = job.error_json ? JSON.parse(job.error_json) : null;
  const pct = kind === "render" ? job.progress ?? 0 : job.total_bytes ? Math.round(((job.bytes_sent ?? 0) / job.total_bytes) * 100) : 0;
  const stageLabel = stages?.find((s) => s[0] === job.stage)?.[1] ?? job.stage;
  return (
    <div className="card">
      <div className="mb-2 flex justify-between text-sm"><b>{label}</b><span className="text-muted">{job.status === "done" ? "Concluído" : job.status === "failed" ? "Falhou" : stageLabel}</span></div>
      <div className="h-2 rounded bg-white/10"><div className={`h-2 rounded transition-all ${job.status === "failed" ? "bg-bad" : "bg-accent"}`} style={{ width: `${job.status === "done" ? 100 : pct}%` }} /></div>
      {stages && <ol className="mt-3 flex flex-wrap gap-2 text-xs">{stages.map(([k, l]) => { const idx = stages.findIndex((s) => s[0] === job.stage), mine = stages.findIndex((s) => s[0] === k);
        return <li key={k} className={`badge ${job.status === "done" || mine < idx ? "bg-ok/20 text-ok" : mine === idx ? (job.status === "failed" ? "bg-bad/20 text-bad" : "bg-accent/30 text-white") : "bg-white/5 text-muted"}`}>{l}</li>; })}</ol>}
      {kind === "publish" && <p className="mt-2 text-xs text-muted">{(job.bytes_sent ?? 0).toLocaleString("pt-BR")} / {(job.total_bytes ?? 0).toLocaleString("pt-BR")} bytes · tentativas: {job.attempts}</p>}
      {err && <div className="mt-3"><ErrorBox e={err} /></div>}
    </div>
  );
}
