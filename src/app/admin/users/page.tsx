import Link from "next/link";
import { requireOwner } from "@/lib/auth";
import { listUsers } from "@/lib/admin";

export default async function Users({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q } = await searchParams; const u = await requireOwner(); const rows = listUsers(u.id, q ?? "");
  return (<div className="space-y-4"><h1 className="text-2xl font-semibold">Usuários</h1>
    <form className="flex gap-2"><input name="q" defaultValue={q} className="input max-w-xs" placeholder="Buscar por e-mail" /><button className="btn-ghost">Buscar</button></form>
    <div className="card overflow-x-auto"><table className="w-full text-sm"><thead><tr className="text-left text-xs uppercase text-muted"><th className="pb-2">E-mail</th><th>Papel</th><th>Status</th><th>Plano</th><th className="text-right">Créditos</th><th className="text-right">Canais</th><th className="text-right">Vídeos</th></tr></thead>
      <tbody>{rows.map((r) => <tr key={r.id} className="border-t border-line/50"><td className="py-2"><Link className="text-warn underline" href={`/admin/users/${r.id}`}>{r.email}</Link></td><td>{r.role === "owner" ? "proprietário" : "cliente"}</td>
        <td><span className={`badge ${r.status === "active" ? "bg-ok/20 text-ok" : "bg-bad/20 text-bad"}`}>{r.status === "active" ? "ativo" : "suspenso"}</span></td><td>{r.plan_name ?? "—"}</td><td className="text-right">{r.credits.toLocaleString("pt-BR")}</td><td className="text-right">{r.channels}</td><td className="text-right">{r.videos}</td></tr>)}</tbody></table>
      {!rows.length && <p className="py-4 text-sm text-muted">Nenhum usuário encontrado.</p>}</div></div>);
}
