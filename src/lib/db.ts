import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";

// MVP: SQLite embutido (node:sqlite). O esquema é SQL padrão e portável para PostgreSQL/Supabase.
const g = globalThis as unknown as { __db?: DatabaseSync };

/** Pasta de dados. Na Vercel o disco do projeto é somente leitura (só /tmp é gravável e é EFÊMERO: dados somem). Para uso real, rode em servidor com disco persistente. */
export const dataDir = () => (process.env.VERCEL ? "/tmp/social-manager" : path.join(process.cwd(), "data"));
export const isEphemeralHost = () => !!process.env.VERCEL;
/** Em host efêmero (Vercel) o login não se mantém (cada instância tem um /tmp próprio). Bloqueia com aviso claro em vez de erro 500. ALLOW_EPHEMERAL=1 libera só para demonstração. */
export const authBlocked = () => isEphemeralHost() && process.env.ALLOW_EPHEMERAL !== "1";
export const EPHEMERAL_MSG = "Ambiente efêmero (Vercel): contas e dados não são mantidos aqui. Use a versão publicada no Railway/servidor com volume persistente (veja docs/DEPLOY.md).";
function open(): DatabaseSync {
  const file = process.env.DB_FILE
    ? (path.isAbsolute(process.env.DB_FILE) ? process.env.DB_FILE : path.join(dataDir(), process.env.DB_FILE))
    : path.join(dataDir(), "studio.db");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec("PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;");
  db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL, created_at TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS channels (
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    niche TEXT NOT NULL, name TEXT, language TEXT NOT NULL DEFAULT 'pt-BR',
    identity_json TEXT, strategy_json TEXT, ideas_json TEXT, checklist_json TEXT NOT NULL DEFAULT '{}',
    yt_channel_id TEXT, yt_title TEXT, yt_refresh_token_enc TEXT, yt_access_token_enc TEXT, yt_access_expires_at TEXT,
    yt_stats_json TEXT, created_at TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS videos (
    id TEXT PRIMARY KEY, channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
    topic TEXT NOT NULL, mode TEXT NOT NULL, duration_sec INTEGER NOT NULL, aspect TEXT NOT NULL DEFAULT '16:9',
    script TEXT, plan_json TEXT, research_json TEXT, metadata_json TEXT, compliance_json TEXT,
    status TEXT NOT NULL DEFAULT 'DRAFT', publish_at TEXT, yt_video_id TEXT, created_at TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS policies (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, source_url TEXT NOT NULL, summary TEXT NOT NULL,
    affects TEXT NOT NULL, requirements TEXT NOT NULL, last_verified TEXT, last_updated_by_source TEXT);
  CREATE TABLE IF NOT EXISTS ypp_manual (
    channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE, key TEXT NOT NULL, value INTEGER NOT NULL,
    PRIMARY KEY(channel_id, key));
  CREATE TABLE IF NOT EXISTS audit_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT, channel_id TEXT, action TEXT NOT NULL, detail TEXT, at TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS ai_costs (
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT, channel_id TEXT, provider TEXT, model TEXT,
    input_tokens INTEGER, output_tokens INTEGER, at TEXT NOT NULL);
  `);
  migrate(db);
  return db;
}

function addCol(db: DatabaseSync, table: string, col: string, ddl: string) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  if (!cols.some((c) => c.name === col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${ddl}`);
}

/** Esquema v2: entidades de produção, publicação e provedores. Idempotente. */
function migrate(db: DatabaseSync) {
  db.exec(`
  CREATE TABLE IF NOT EXISTS oauth_credentials (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, client_id TEXT NOT NULL,
    client_secret_enc TEXT NOT NULL, redirect_uri TEXT, updated_at TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS youtube_accounts (
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    channel_id TEXT NOT NULL, channel_title TEXT, thumbnail_url TEXT, subscribers INTEGER, hidden_subs INTEGER DEFAULT 0,
    refresh_token_enc TEXT, access_token_enc TEXT, access_expires_at TEXT, scopes TEXT,
    status TEXT NOT NULL DEFAULT 'connected', last_error TEXT, public_publish TEXT NOT NULL DEFAULT 'unknown',
    connected_at TEXT NOT NULL, last_verified_at TEXT, UNIQUE(user_id, channel_id));
  CREATE TABLE IF NOT EXISTS scripts (
    id TEXT PRIMARY KEY, video_id TEXT NOT NULL REFERENCES videos(id) ON DELETE CASCADE, version INTEGER NOT NULL,
    source TEXT NOT NULL, body TEXT NOT NULL, created_at TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS scenes (
    id TEXT PRIMARY KEY, video_id TEXT NOT NULL REFERENCES videos(id) ON DELETE CASCADE, n INTEGER NOT NULL,
    narration TEXT NOT NULL, visual TEXT, image_prompt TEXT, video_prompt TEXT, camera TEXT, animation TEXT,
    overlays TEXT, sfx TEXT, transition TEXT, duration_sec REAL, start_sec REAL,
    image_asset_id TEXT, audio_asset_id TEXT, UNIQUE(video_id, n));
  CREATE TABLE IF NOT EXISTS media_assets (
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, channel_id TEXT REFERENCES channels(id) ON DELETE CASCADE,
    video_id TEXT REFERENCES videos(id) ON DELETE CASCADE, kind TEXT NOT NULL, path TEXT NOT NULL, mime TEXT NOT NULL,
    bytes INTEGER NOT NULL, duration REAL, width INTEGER, height INTEGER, source TEXT, meta_json TEXT, created_at TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS generated_videos (
    id TEXT PRIMARY KEY, video_id TEXT NOT NULL REFERENCES videos(id) ON DELETE CASCADE, asset_id TEXT NOT NULL REFERENCES media_assets(id) ON DELETE CASCADE,
    width INTEGER, height INTEGER, fps REAL, duration REAL, bytes INTEGER, validation_json TEXT, created_at TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS thumbnails (
    id TEXT PRIMARY KEY, video_id TEXT NOT NULL REFERENCES videos(id) ON DELETE CASCADE, asset_id TEXT NOT NULL REFERENCES media_assets(id) ON DELETE CASCADE,
    variant INTEGER NOT NULL, selected INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS render_jobs (
    id TEXT PRIMARY KEY, video_id TEXT NOT NULL REFERENCES videos(id) ON DELETE CASCADE, status TEXT NOT NULL,
    stage TEXT, progress INTEGER NOT NULL DEFAULT 0, attempts INTEGER NOT NULL DEFAULT 0, error_json TEXT,
    started_at TEXT, finished_at TEXT, created_at TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS publishing_jobs (
    id TEXT PRIMARY KEY, video_id TEXT NOT NULL REFERENCES videos(id) ON DELETE CASCADE, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    account_id TEXT NOT NULL REFERENCES youtube_accounts(id) ON DELETE CASCADE, status TEXT NOT NULL, stage TEXT,
    privacy TEXT NOT NULL, publish_at TEXT, bytes_sent INTEGER NOT NULL DEFAULT 0, total_bytes INTEGER, upload_url TEXT,
    yt_video_id TEXT, attempts INTEGER NOT NULL DEFAULT 0, error_json TEXT, options_json TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS scheduled_posts (
    id TEXT PRIMARY KEY, video_id TEXT NOT NULL UNIQUE REFERENCES videos(id) ON DELETE CASCADE, channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
    publish_at TEXT, status TEXT NOT NULL, yt_video_id TEXT, privacy_actual TEXT, upload_status TEXT, last_synced_at TEXT, last_error TEXT);
  CREATE TABLE IF NOT EXISTS analytics_snapshots (
    id INTEGER PRIMARY KEY AUTOINCREMENT, channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE, taken_at TEXT NOT NULL, data_json TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS compliance_reports (
    id TEXT PRIMARY KEY, video_id TEXT NOT NULL REFERENCES videos(id) ON DELETE CASCADE, status TEXT NOT NULL, report_json TEXT NOT NULL, created_at TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS api_usage (
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT, channel_id TEXT, kind TEXT NOT NULL, provider TEXT, model TEXT,
    units_in INTEGER DEFAULT 0, units_out INTEGER DEFAULT 0, ok INTEGER NOT NULL DEFAULT 1, at TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS system_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT, level TEXT NOT NULL, integration TEXT, operation TEXT, message TEXT NOT NULL,
    detail TEXT, user_id TEXT, channel_id TEXT, at TEXT NOT NULL);
  `);
  for (const t of ["ai_providers", "image_providers", "video_providers", "voice_providers"]) {
    db.exec(`CREATE TABLE IF NOT EXISTS ${t} (
      id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, provider TEXT NOT NULL,
      api_key_enc TEXT, model TEXT, base_url TEXT, options_json TEXT, is_default INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'untested', last_ok_at TEXT, last_error TEXT, updated_at TEXT NOT NULL, UNIQUE(user_id, provider));`);
  }
  // ---- Social Manager: papéis, status, planos e livro-razão de créditos
  addCol(db, "users", "role", "TEXT NOT NULL DEFAULT 'client'");
  addCol(db, "users", "status", "TEXT NOT NULL DEFAULT 'active'");
  addCol(db, "users", "plan_id", "TEXT");
  db.exec(`
  CREATE TABLE IF NOT EXISTS plans (
    id TEXT PRIMARY KEY, name TEXT UNIQUE NOT NULL, monthly_credits INTEGER NOT NULL DEFAULT 0, max_duration_sec INTEGER NOT NULL DEFAULT 600,
    max_ai_clips INTEGER NOT NULL DEFAULT 0, max_resolution TEXT NOT NULL DEFAULT '720P', price_cents INTEGER, active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS credit_ledger (
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, delta INTEGER NOT NULL, reason TEXT NOT NULL,
    actor_id TEXT, idem_key TEXT UNIQUE, ref TEXT, at TEXT NOT NULL);
  CREATE INDEX IF NOT EXISTS idx_ledger_user ON credit_ledger(user_id);`);
  db.exec(`
  CREATE TABLE IF NOT EXISTS characters (
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', wardrobe TEXT NOT NULL DEFAULT '',
    voice_provider TEXT, voice TEXT, voice_style TEXT, speed REAL, ref_asset_id TEXT, consent_at TEXT NOT NULL, created_at TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS scene_clips (
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, character_id TEXT, prompt TEXT NOT NULL, aspect TEXT NOT NULL, duration_sec INTEGER NOT NULL,
    resolution TEXT NOT NULL, provider TEXT, status TEXT NOT NULL, task_id TEXT, asset_id TEXT, error_json TEXT, created_at TEXT NOT NULL, finished_at TEXT);
  CREATE TABLE IF NOT EXISTS courses (
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, channel_id TEXT, title TEXT NOT NULL, json TEXT NOT NULL, created_at TEXT NOT NULL);`);
  db.prepare("UPDATE scene_clips SET status='failed', error_json=? WHERE status IN ('running','queued')")
    .run(JSON.stringify({ what: "Geração de cena interrompida", why: "O servidor reiniciou durante a geração.", integration: "worker", fix: "Use Tentar novamente: a tarefa no provedor é retomada sem nova cobrança.", retryable: true }));
  db.exec(`
  CREATE TABLE IF NOT EXISTS discoveries (
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, query TEXT NOT NULL, params_json TEXT NOT NULL, results_json TEXT NOT NULL, quota_units INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS remodels (
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, source_json TEXT NOT NULL, similar_json TEXT, analysis_json TEXT NOT NULL, plan_json TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'draft', channel_id TEXT, start_date TEXT, created_at TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS channel_reports (
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE, json TEXT NOT NULL, created_at TEXT NOT NULL);`);
  addCol(db, "plans", "max_videos_per_week", "INTEGER NOT NULL DEFAULT 7");
  addCol(db, "plans", "is_default", "INTEGER NOT NULL DEFAULT 0");
  db.exec("CREATE TABLE IF NOT EXISTS pricing_settings (key TEXT PRIMARY KEY, value REAL NOT NULL)");
  // 3 planos escalonados (7 → 21 → 63 vídeos/semana, créditos ×3 a cada degrau). Preços (USD, em centavos) saem do modelo de custo em /admin/plans.
  const mk = db.prepare("INSERT OR IGNORE INTO plans(id,name,monthly_credits,max_duration_sec,max_ai_clips,max_resolution,price_cents,active,created_at,max_videos_per_week,is_default) VALUES(?,?,?,1800,12,'1080P',NULL,1,?,?,?)");
  const t0 = new Date().toISOString(); const had = !!db.prepare("SELECT 1 FROM plans WHERE id='plan_start'").get();
  mk.run("plan_start", "Iniciante", 150, t0, 7, 1); mk.run("plan_growth", "Crescimento", 450, t0, 21, 0); mk.run("plan_pro", "Profissional", 1350, t0, 63, 0);
  for (const [id, o, n] of [["plan_start", 300, 150], ["plan_growth", 900, 450], ["plan_pro", 2700, 1350]] as const) db.prepare("UPDATE plans SET monthly_credits=? WHERE id=? AND monthly_credits=?").run(n, id, o); // ajuste de 05/12: Iniciante 150 min/mês
  if (!had) { db.prepare("UPDATE plans SET active=0, is_default=0 WHERE id='plan_generoso'").run(); db.prepare("UPDATE plans SET is_default=1 WHERE id='plan_start'").run(); }
  // Proprietário = e-mail definido em OWNER_EMAIL (nunca "o primeiro a se cadastrar")
  syncOwner(db);
  addCol(db, "channels", "youtube_account_id", "TEXT REFERENCES youtube_accounts(id) ON DELETE SET NULL");
  addCol(db, "scenes", "video_asset_id", "TEXT");
  addCol(db, "scenes", "video_task_id", "TEXT");
  addCol(db, "videos", "options_json", "TEXT");
  addCol(db, "videos", "stage", "TEXT");
  addCol(db, "videos", "final_asset_id", "TEXT");
  addCol(db, "videos", "yt_privacy", "TEXT");
  // Nome do domínio pedido: channel_projects == channels (mesma tabela, sem duplicar dados)
  db.exec("CREATE VIEW IF NOT EXISTS channel_projects AS SELECT * FROM channels;");
  // Jobs interrompidos por reinício do servidor viram falhas recuperáveis (retry)
  db.prepare("UPDATE render_jobs SET status='failed', error_json=? WHERE status='running'")
    .run(JSON.stringify({ what: "Renderização interrompida", why: "O servidor reiniciou durante o job.", integration: "worker", fix: "Use Tentar novamente.", retryable: true }));
  db.prepare("UPDATE publishing_jobs SET status='failed', error_json=? WHERE status='running'")
    .run(JSON.stringify({ what: "Upload interrompido", why: "O servidor reiniciou durante o upload.", integration: "worker", fix: "Use Retomar upload: o envio continua de onde parou.", retryable: true }));
}

export function db(): DatabaseSync {
  return (g.__db ??= open());
}
export const now = () => new Date().toISOString();
export function logSystem(level: "info" | "warn" | "error", integration: string, operation: string, message: string, ctx: { userId?: string | null; channelId?: string | null; detail?: unknown } = {}) {
  try {
    db().prepare("INSERT INTO system_logs(level,integration,operation,message,detail,user_id,channel_id,at) VALUES(?,?,?,?,?,?,?,?)")
      .run(level, integration, operation, message.slice(0, 2000), ctx.detail ? JSON.stringify(ctx.detail).slice(0, 4000) : null, ctx.userId ?? null, ctx.channelId ?? null, now());
  } catch { /* log nunca derruba a operação */ }
}
export function usage(userId: string | null, channelId: string | null, kind: string, provider: string, model: string | null, uin: number, uout: number, ok = true) {
  db().prepare("INSERT INTO api_usage(user_id,channel_id,kind,provider,model,units_in,units_out,ok,at) VALUES(?,?,?,?,?,?,?,?,?)")
    .run(userId, channelId, kind, provider, model, uin, uout, ok ? 1 : 0, now());
}
export function audit(userId: string | null, channelId: string | null, action: string, detail = "") {
  db().prepare("INSERT INTO audit_log(user_id,channel_id,action,detail,at) VALUES(?,?,?,?,?)")
    .run(userId, channelId, action, detail, now());
}

/** Promove a conta cujo e-mail é OWNER_EMAIL e garante que nenhuma outra tenha o papel owner. */
export function syncOwner(d?: DatabaseSync) {
  const x = d ?? db();
  const email = (process.env.OWNER_EMAIL ?? "").trim().toLowerCase();
  if (!email) return;
  x.prepare("UPDATE users SET role='client' WHERE role='owner' AND email<>?").run(email);
  x.prepare("UPDATE users SET role='owner' WHERE email=?").run(email);
}
