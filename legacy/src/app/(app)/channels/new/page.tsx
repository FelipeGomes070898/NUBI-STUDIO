import ActionForm from "@/components/AuthForm";
import { createChannel } from "@/app/actions";
import { llmConfigured } from "@/lib/providers/llm";
import { requireUser } from "@/lib/auth";
import Link from "next/link";
export default async function NewChannel() {
  const u = await requireUser();
  return (<div className="max-w-2xl"><h1 className="mb-2 text-2xl font-semibold">Criar novo canal</h1>
    <p className="mb-4 text-sm text-muted">Informe só o nicho. A IA propõe nomes, público, identidade visual (briefs), descrição, estratégia de 30 dias e 20 ideias de vídeo.</p>
    {!llmConfigured(u.id) && <p className="mb-4 rounded-lg bg-warn/10 p-3 text-sm text-warn">Nenhum provedor de IA configurado: o projeto será criado, mas a identidade ficará pendente (nada é simulado). <Link className="underline" href="/settings/providers">Configurar agora</Link>.</p>}
    <div className="card"><ActionForm action={createChannel} submit="Criar canal">
      <div><label className="label">Nicho / tema</label><textarea name="niche" required rows={4} className="input" placeholder="Espaço, astronomia, buracos negros, planetas, galáxias e mistérios do universo" /></div>
      <div><label className="label">Idioma</label><select name="language" className="input"><option>pt-BR</option><option>en-US</option><option>es-ES</option></select></div>
    </ActionForm></div></div>);
}
