import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import ActionForm from "@/components/AuthForm";
import { createCourseAction } from "@/app/actions";

export default async function Courses() {
  const u = await requireUser();
  const chs = db().prepare("SELECT id,COALESCE(name,niche) n FROM channels WHERE user_id=? ORDER BY created_at DESC").all(u.id) as { id: string; n: string }[];
  const cs = db().prepare("SELECT id,title,created_at FROM courses WHERE user_id=? ORDER BY created_at DESC").all(u.id) as { id: string; title: string; created_at: string }[];
  return (<div className="max-w-3xl space-y-6"><h1 className="text-2xl font-semibold">Cursos em vídeo</h1>
    <p className="text-sm text-muted">A IA monta a estrutura (módulos e aulas). Cada aula vira um vídeo <b>produzido só quando você clicar</b> — nada é gerado nem cobrado automaticamente. Sem promessas de resultado.</p>
    {!chs.length ? <div className="card text-sm text-muted">Crie um canal primeiro em <Link className="underline" href="/channels/new">Criar novo canal</Link>.</div> :
    <div className="card"><ActionForm action={createCourseAction} submit="Montar estrutura do curso">
      <div className="grid gap-3 md:grid-cols-2"><div><label className="label">Canal/projeto</label><select name="channelId" className="input">{chs.map((c) => <option key={c.id} value={c.id}>{c.n}</option>)}</select></div>
        <div><label className="label">Público</label><input name="audience" className="input" placeholder="Ex.: iniciantes sem experiência" /></div></div>
      <div><label className="label">Tema do curso</label><input name="topic" required className="input" placeholder="Ex.: Introdução à fotografia com celular" /></div>
      <div className="grid grid-cols-2 gap-3"><div><label className="label">Nº de aulas</label><input name="lessons" type="number" min="2" max="30" defaultValue="6" className="input" /></div><div><label className="label">Minutos por aula</label><input name="minutes" type="number" min="1" max="60" defaultValue="5" className="input" /></div></div>
    </ActionForm></div>}
    <section><h2 className="mb-2 font-medium">Seus cursos</h2>{cs.length ? <div className="card space-y-1 text-sm">{cs.map((c) => <div key={c.id}><Link className="text-accent2" href={`/courses/${c.id}`}>{c.title}</Link> <span className="text-muted">· {new Date(c.created_at).toLocaleDateString("pt-BR")}</span></div>)}</div> : <div className="card text-sm text-muted">Nenhum curso ainda.</div>}</section></div>);
}
