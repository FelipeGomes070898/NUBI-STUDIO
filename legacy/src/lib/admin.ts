import { db, now, audit, syncOwner } from "./db";
import { uid } from "./crypto";
import { AppError } from "./errors";

/** Toda função administrativa valida o papel NO BANCO a cada chamada. A interface esconde o menu, mas quem protege é o backend. */
export function assertOwner(actorId: string) {
  const r = db().prepare("SELECT role,status FROM users WHERE id=?").get(actorId) as { role: string; status: string } | undefined;
  if (!r || r.role !== "owner" || r.status !== "active")
    throw new AppError({ what: "Ação administrativa", why: "Apenas o proprietário da plataforma pode executar esta ação.", integration: "Permissões", fix: "Entre com a conta do proprietário (OWNER_EMAIL).", retryable: false });
}
const bad = (what: string, why: string) => new AppError({ what, why, integration: "Administração", fix: "Revise os dados informados.", retryable: false });

export type AdminUser = { id: string; email: string; role: string; status: string; plan_id: string | null; plan_name: string | null; created_at: string; credits: number; channels: number; videos: number };
export const balance = (userId: string) => (db().prepare("SELECT COALESCE(SUM(delta),0) n FROM credit_ledger WHERE user_id=?").get(userId) as { n: number }).n;

export function listUsers(actorId: string, q = ""): AdminUser[] {
  assertOwner(actorId);
  const rows = db().prepare(`SELECT u.id,u.email,u.role,u.status,u.plan_id,u.created_at,(SELECT name FROM plans p WHERE p.id=u.plan_id) plan_name,
    (SELECT COUNT(*) FROM channels c WHERE c.user_id=u.id) channels,
    (SELECT COUNT(*) FROM videos v WHERE v.channel_id IN (SELECT id FROM channels c WHERE c.user_id=u.id)) videos
    FROM users u WHERE u.email LIKE ? ORDER BY u.created_at DESC`).all(`%${q.toLowerCase()}%`) as Omit<AdminUser, "credits">[];
  return rows.map((r) => ({ ...r, credits: balance(r.id) }));
}

export function setUserStatus(actorId: string, userId: string, status: "active" | "suspended") {
  assertOwner(actorId);
  if (!["active", "suspended"].includes(status)) throw bad("Alterar status", "Status inválido.");
  if (actorId === userId) throw bad("Alterar status", "O proprietário não pode suspender a própria conta.");
  const u = db().prepare("SELECT role FROM users WHERE id=?").get(userId) as { role: string } | undefined;
  if (!u) throw bad("Alterar status", "Usuário não encontrado.");
  if (u.role === "owner") throw bad("Alterar status", "A conta do proprietário não pode ser suspensa.");
  db().prepare("UPDATE users SET status=? WHERE id=?").run(status, userId);
  if (status === "suspended") db().prepare("DELETE FROM sessions WHERE user_id=?").run(userId); // derruba sessões abertas na hora
  audit(actorId, null, `admin.user.${status}`, userId);
}

export function setUserPlan(actorId: string, userId: string, planId: string | null) {
  assertOwner(actorId);
  if (planId && !db().prepare("SELECT 1 FROM plans WHERE id=? AND active=1").get(planId)) throw bad("Alterar plano", "Plano inexistente ou inativo.");
  if (!db().prepare("SELECT 1 FROM users WHERE id=?").get(userId)) throw bad("Alterar plano", "Usuário não encontrado.");
  db().prepare("UPDATE users SET plan_id=? WHERE id=?").run(planId, userId);
  audit(actorId, null, "admin.user.plan", `${userId} -> ${planId ?? "sem plano"}`);
}

/** Ajuste auditável de créditos. `idemKey` evita lançamento duplicado (duplo clique/reenvio). Saldo nunca fica negativo. */
export function adjustCredits(actorId: string, userId: string, delta: number, reason: string, idemKey?: string): { balance: number; duplicate: boolean } {
  assertOwner(actorId);
  if (!Number.isInteger(delta) || delta === 0 || Math.abs(delta) > 10_000_000) throw bad("Ajustar créditos", "Informe um número inteiro diferente de zero.");
  if (reason.trim().length < 3) throw bad("Ajustar créditos", "Informe o motivo (fica registrado na auditoria).");
  if (!db().prepare("SELECT 1 FROM users WHERE id=?").get(userId)) throw bad("Ajustar créditos", "Usuário não encontrado.");
  const key = idemKey ?? null;
  if (key && db().prepare("SELECT 1 FROM credit_ledger WHERE idem_key=?").get(key)) return { balance: balance(userId), duplicate: true };
  if (balance(userId) + delta < 0) throw bad("Ajustar créditos", `Saldo insuficiente: o usuário tem ${balance(userId)} créditos.`);
  db().prepare("INSERT INTO credit_ledger(user_id,delta,reason,actor_id,idem_key,at) VALUES(?,?,?,?,?,?)").run(userId, delta, reason.trim().slice(0, 300), actorId, key, now());
  audit(actorId, null, "admin.credits", `${userId} ${delta > 0 ? "+" : ""}${delta}: ${reason.trim().slice(0, 120)}`);
  return { balance: balance(userId), duplicate: false };
}

export type PlanInput = { id?: string; name: string; monthlyCredits: number; maxDurationSec: number; maxAiClips: number; maxResolution: string; priceCents: number | null; active: boolean; maxVideosPerWeek?: number; isDefault?: boolean };
export function savePlan(actorId: string, p: PlanInput) {
  assertOwner(actorId);
  if (p.name.trim().length < 2) throw bad("Salvar plano", "Informe o nome do plano.");
  if (![p.monthlyCredits, p.maxDurationSec, p.maxAiClips].every((n) => Number.isInteger(n) && n >= 0)) throw bad("Salvar plano", "Créditos, duração e clipes devem ser inteiros ≥ 0.");
  if (!["480P", "720P", "1080P"].includes(p.maxResolution)) throw bad("Salvar plano", "Resolução inválida.");
  if (p.priceCents != null && (!Number.isInteger(p.priceCents) || p.priceCents < 0)) throw bad("Salvar plano", "Preço inválido.");
  const mvw = p.maxVideosPerWeek ?? 7; if (!Number.isInteger(mvw) || mvw < 0) throw bad("Salvar plano", "Vídeos por semana deve ser inteiro ≥ 0 (0 = sem limite).");
  const dup = db().prepare("SELECT id FROM plans WHERE name=?").get(p.name.trim()) as { id: string } | undefined;
  if (dup && dup.id !== p.id) throw bad("Salvar plano", "Já existe um plano com esse nome.");
  if (p.id) {
    if (!db().prepare("SELECT 1 FROM plans WHERE id=?").get(p.id)) throw bad("Salvar plano", "Plano não encontrado.");
    db().prepare("UPDATE plans SET name=?,monthly_credits=?,max_duration_sec=?,max_ai_clips=?,max_resolution=?,price_cents=?,active=?,max_videos_per_week=? WHERE id=?")
      .run(p.name.trim(), p.monthlyCredits, p.maxDurationSec, p.maxAiClips, p.maxResolution, p.priceCents, p.active ? 1 : 0, mvw, p.id);
    if (p.isDefault) { db().prepare("UPDATE plans SET is_default=0").run(); db().prepare("UPDATE plans SET is_default=1 WHERE id=?").run(p.id); }
    audit(actorId, null, "admin.plan.update", p.id); return p.id;
  }
  const id = uid();
  db().prepare("INSERT INTO plans(id,name,monthly_credits,max_duration_sec,max_ai_clips,max_resolution,price_cents,active,created_at,max_videos_per_week) VALUES(?,?,?,?,?,?,?,?,?,?)")
    .run(id, p.name.trim(), p.monthlyCredits, p.maxDurationSec, p.maxAiClips, p.maxResolution, p.priceCents, p.active ? 1 : 0, now(), mvw);
  if (p.isDefault) { db().prepare("UPDATE plans SET is_default=0").run(); db().prepare("UPDATE plans SET is_default=1 WHERE id=?").run(id); }
  audit(actorId, null, "admin.plan.create", id); return id;
}
export const listPlans = (actorId: string) => { assertOwner(actorId); return db().prepare("SELECT * FROM plans ORDER BY created_at").all() as { id: string; name: string; monthly_credits: number; max_duration_sec: number; max_ai_clips: number; max_resolution: string; price_cents: number | null; active: number; max_videos_per_week: number; is_default: number }[]; };

/** Todos os números vêm do banco. Onde não há dado real (receita, custo em dinheiro), devolve null — nunca estima. */
export function metrics(actorId: string) {
  assertOwner(actorId);
  const n = (sql: string, ...a: (string | number)[]) => (db().prepare(sql).get(...a) as { n: number }).n;
  const by = (sql: string) => db().prepare(sql).all() as { k: string; n: number }[];
  const gen = db().prepare("SELECT AVG((julianday(finished_at)-julianday(started_at))*86400) s FROM render_jobs WHERE status='done' AND started_at IS NOT NULL AND finished_at IS NOT NULL").get() as { s: number | null };
  return {
    users: { total: n("SELECT COUNT(*) n FROM users"), active: n("SELECT COUNT(*) n FROM users WHERE status='active'"), suspended: n("SELECT COUNT(*) n FROM users WHERE status='suspended'") },
    production: {
      videos: n("SELECT COUNT(*) n FROM generated_videos"), images: n("SELECT COUNT(*) n FROM media_assets WHERE kind IN ('scene_image','logo','banner')"),
      audios: n("SELECT COUNT(*) n FROM media_assets WHERE kind='scene_audio'"), clips: n("SELECT COUNT(*) n FROM media_assets WHERE kind='scene_clip'"),
      running: n("SELECT COUNT(*) n FROM render_jobs WHERE status='running'"), queued: n("SELECT COUNT(*) n FROM render_jobs WHERE status='queued'"),
      failed: n("SELECT COUNT(*) n FROM render_jobs WHERE status='failed'"), avgSeconds: gen.s,
    },
    usage: by("SELECT kind||' · '||COALESCE(provider,'?') k, COUNT(*) n FROM api_usage GROUP BY 1 ORDER BY n DESC LIMIT 20"),
    usageFailed: n("SELECT COUNT(*) n FROM api_usage WHERE ok=0"),
    credits: { granted: n("SELECT COALESCE(SUM(delta),0) n FROM credit_ledger WHERE delta>0"), consumed: -n("SELECT COALESCE(SUM(delta),0) n FROM credit_ledger WHERE delta<0") },
    revenue: null as number | null, apiCostMoney: null as number | null, // sem gateway de pagamento nem tabela de preços por provedor ainda
    recentErrors: db().prepare("SELECT level,integration,operation,message,at FROM system_logs WHERE level IN ('error','warn') ORDER BY id DESC LIMIT 15").all() as { level: string; integration: string; operation: string; message: string; at: string }[],
    recentAudit: db().prepare("SELECT a.action,a.detail,a.at,(SELECT email FROM users u WHERE u.id=a.user_id) email FROM audit_log a WHERE a.action LIKE 'admin.%' ORDER BY a.id DESC LIMIT 15").all() as { action: string; detail: string; at: string; email: string | null }[],
  };
}
export function userDetail(actorId: string, userId: string) {
  assertOwner(actorId);
  const u = db().prepare("SELECT id,email,role,status,plan_id,created_at FROM users WHERE id=?").get(userId) as { id: string; email: string; role: string; status: string; plan_id: string | null; created_at: string } | undefined;
  if (!u) return null;
  return { user: u, credits: balance(userId),
    ledger: db().prepare("SELECT delta,reason,at,(SELECT email FROM users a WHERE a.id=actor_id) actor FROM credit_ledger WHERE user_id=? ORDER BY id DESC LIMIT 30").all(userId) as { delta: number; reason: string; at: string; actor: string | null }[],
    usage: db().prepare("SELECT kind,COALESCE(provider,'?') provider,COUNT(*) n,SUM(ok=0) failed FROM api_usage WHERE user_id=? GROUP BY 1,2 ORDER BY n DESC").all(userId) as { kind: string; provider: string; n: number; failed: number }[],
    projects: db().prepare("SELECT c.id,c.name,c.niche,(SELECT COUNT(*) FROM videos v WHERE v.channel_id=c.id) videos FROM channels c WHERE c.user_id=? ORDER BY c.created_at DESC").all(userId) as { id: string; name: string | null; niche: string; videos: number }[] };
}
export { syncOwner };
