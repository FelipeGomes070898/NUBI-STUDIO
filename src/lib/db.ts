import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";

// MVP: SQLite embutido (node:sqlite). O esquema é SQL padrão e portável para PostgreSQL/Supabase.
const g = globalThis as unknown as { __db?: DatabaseSync };

function open(): DatabaseSync {
  const dir = path.join(process.cwd(), "data");
  fs.mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(path.join(dir, process.env.DB_FILE ?? "studio.db"));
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
  return db;
}

export function db(): DatabaseSync {
  return (g.__db ??= open());
}
export const now = () => new Date().toISOString();
export function audit(userId: string | null, channelId: string | null, action: string, detail = "") {
  db().prepare("INSERT INTO audit_log(user_id,channel_id,action,detail,at) VALUES(?,?,?,?,?)")
    .run(userId, channelId, action, detail, now());
}
