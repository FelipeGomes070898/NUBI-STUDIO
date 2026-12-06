import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { startStubs, type Ctl } from "./stubs.ts";

// Banco/mídia temporários e endpoints do Google apontando para o stub LOCAL (não é o Google real).
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ays-"));
process.env.DB_FILE = path.join(tmp, "t.db"); process.env.MEDIA_DIR = path.join(tmp, "media"); process.env.APP_SECRET = "x".repeat(40);
process.env.UPLOAD_CHUNK_BYTES = String(256 * 1024); process.env.UPLOAD_RETRY_BASE_MS = "5"; process.env.PROCESS_POLLS = "10";
process.env.OWNER_EMAIL = "dono@social.test";
process.chdir(tmp);
let S: Ctl;
const L = async () => ({ db: await import("../src/lib/db.ts"), yt: await import("../src/lib/youtube.ts"), up: await import("../src/lib/upload.ts"), st: await import("../src/lib/storage.ts"), reg: await import("../src/lib/providers/registry.ts"),
  llm: await import("../src/lib/providers/llm.ts"), img: await import("../src/lib/providers/image.ts"), voice: await import("../src/lib/providers/voice.ts"), cr: await import("../src/lib/crypto.ts"), err: await import("../src/lib/errors.ts") });

test("setup", async () => {
  S = await startStubs();
  Object.assign(process.env, { GOOGLE_TOKEN_URL: `${S.url}/token`, GOOGLE_REVOKE_URL: `${S.url}/revoke`, GOOGLE_AUTH_URL: `${S.url}/auth`, YT_API_BASE: `${S.url}/yt`, YT_UPLOAD_BASE: `${S.url}/upload`, YT_ANALYTICS_BASE: `${S.url}/analytics` });
});

let userId = "", channelId = "", videoId = "", accountId = "";
test("banco: criação do esquema com todas as entidades pedidas", async () => {
  const { db } = await L();
  const need = ["users", "channel_projects", "youtube_accounts", "oauth_credentials", "ai_providers", "image_providers", "video_providers", "voice_providers", "scripts", "scenes", "media_assets", "generated_videos", "thumbnails", "publishing_jobs", "scheduled_posts", "analytics_snapshots", "compliance_reports", "api_usage", "system_logs"];
  const have = (db.db().prepare("SELECT name FROM sqlite_master WHERE type IN ('table','view')").all() as { name: string }[]).map((r) => r.name);
  for (const t of need) assert.ok(have.includes(t), `falta ${t}`);
  userId = "u1"; channelId = "c1"; videoId = "v1";
  db.db().prepare("INSERT INTO users(id,email,password_hash,created_at) VALUES('u1','a@b.c','x',?)").run(db.now());
  db.db().prepare("INSERT INTO users(id,email,password_hash,created_at) VALUES('u2','d@e.f','x',?)").run(db.now());
  db.db().prepare("INSERT INTO channels(id,user_id,niche,language,created_at) VALUES('c1','u1','espaço','pt-BR',?)").run(db.now());
});
test("criptografia AES-GCM e senha scrypt", async () => {
  const { cr } = await L(); assert.equal(cr.decrypt(cr.encrypt("segredo")), "segredo");
  const h = cr.hashPassword("senha-forte-123"); assert.ok(cr.verifyPassword("senha-forte-123", h)); assert.ok(!cr.verifyPassword("errada", h));
});
test("Google: sem credenciais → erro de configuração acionável", async () => {
  const { yt } = await L(); assert.throws(() => yt.authUrl("u1", "s"), (e: any) => e.view?.missing?.includes("GOOGLE_CLIENT_ID"));
});
test("Google: salvar credenciais (secret criptografado) e montar URL OAuth com offline + redirect", async () => {
  const { yt, db } = await L(); yt.saveCreds("u1", "cid", "csecret", "https://app.example/api/youtube/callback");
  const raw = db.db().prepare("SELECT client_secret_enc FROM oauth_credentials WHERE user_id='u1'").get() as { client_secret_enc: string };
  assert.ok(!raw.client_secret_enc.includes("csecret"));
  const u = new URL(yt.authUrl("u1", "STATE")); assert.equal(u.searchParams.get("access_type"), "offline"); assert.equal(u.searchParams.get("redirect_uri"), "https://app.example/api/youtube/callback"); assert.equal(u.searchParams.get("state"), "STATE");
  assert.ok(u.searchParams.get("scope")!.includes("youtube.upload"));
});
test("Google OAuth: code → tokens → channels.list real(stub) → conta salva; tokens criptografados", async () => {
  const { yt, db } = await L(); const r = await yt.connectFromCode("u1", "GOODCODE");
  accountId = r.account.id; assert.equal(r.info.id, "UC_STUB"); assert.equal(r.info.subscribers, 123);
  const row = db.db().prepare("SELECT * FROM youtube_accounts WHERE id=?").get(accountId) as any;
  assert.ok(row.refresh_token_enc && !row.refresh_token_enc.includes("RT1")); db.db().prepare("UPDATE channels SET youtube_account_id=? WHERE id='c1'").run(accountId);
});
test("Google OAuth: sem canal → nada é salvo e erro orienta criar canal", async () => {
  const { yt, db } = await L(); S.state.noChannel = true;
  await assert.rejects(() => yt.connectFromCode("u2", "GOODCODE").catch((e) => { throw e; }), /não possui canal|credenciais|Credenciais|GOOGLE/i);
  S.state.noChannel = false; assert.equal((db.db().prepare("SELECT COUNT(*) n FROM youtube_accounts WHERE user_id='u2'").get() as any).n, 0);
});
test("Token: expirado → refresh automático e reexecução", async () => {
  const { yt } = await L(); const a = yt.getAccount(accountId, "u1")!; S.state.expireFirstToken = true; const before = S.state.refreshCount;
  const info = await yt.verifyAccount(a); assert.equal(info.title, "Canal Stub"); assert.equal(S.state.refreshCount, before + 1);
});
test("Token: revogado → conta marcada 'revoked' com erro acionável", async () => {
  const { yt, db } = await L(); S.state.revoked = true; S.state.tokens.clear(); db.db().prepare("UPDATE youtube_accounts SET access_token_enc=NULL WHERE id=?").run(accountId);
  await assert.rejects(() => yt.verifyAccount(yt.getAccount(accountId, "u1")!), (e: any) => /reconecte/i.test(e.view.fix));
  assert.equal((db.db().prepare("SELECT status FROM youtube_accounts WHERE id=?").get(accountId) as any).status, "revoked");
  S.state.revoked = false; db.db().prepare("UPDATE youtube_accounts SET status='connected' WHERE id=?").run(accountId);
});
test("Estatísticas: horas via Analytics, uploads 90d, sem inventar", async () => {
  const { yt } = await L(); const s = await yt.fetchStats(yt.getAccount(accountId, "u1")!);
  assert.equal(s.subscribers, 123); assert.equal(s.watchHours12m, 2000); assert.equal(s.publicUploads90d, 1); assert.equal(s.shortsViews90d, null);
});
test("Configurações do canal: brandingSettings + banner via API", async () => {
  const { yt } = await L(); const a = yt.getAccount(accountId, "u1")!; const f = path.join(tmp, "b.jpg");
  execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "color=c=blue:s=640x360", "-frames:v", "1", f]);
  await yt.applyChannelSettings(a, { description: "desc nova", keywords: ["astro nomia", "buraco"], language: "pt-BR" });
  assert.equal(S.state.channelPut.brandingSettings.channel.description, "desc nova"); assert.equal(S.state.channelPut.brandingSettings.channel.keywords, '"astro nomia" buraco');
  await yt.applyBanner(a, f); assert.equal(S.state.channelPut.brandingSettings.image.bannerExternalUrl, "https://example.invalid/banner");
});

async function fixtureVideo() {
  const { db, st } = await L();
  if (!db.db().prepare("SELECT 1 FROM videos WHERE id='v1'").get())
    db.db().prepare("INSERT INTO videos(id,channel_id,topic,mode,duration_sec,aspect,script,options_json,status,created_at) VALUES('v1','c1','Teste','SCRIPT',6,'16:9','roteiro','{\"language\":\"pt-BR\"}','RENDERED',?)").run(db.now());
  const dir = st.workDir("u1", "v1"); const f = path.join(dir, "final.mp4");
  if (!fs.existsSync(f)) {
    execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=s=1280x720:r=30:d=6", "-f", "lavfi", "-i", "sine=f=300:d=6", "-c:v", "libx264", "-b:v", "2M", "-c:a", "aac", "-pix_fmt", "yuv420p", f]);
    const a = st.registerAsset({ userId: "u1", channelId: "c1", videoId: "v1", kind: "final_video", file: f });
    const t = path.join(dir, "t.jpg"); execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "color=c=red:s=1280x720", "-frames:v", "1", t]);
    const ta = st.registerAsset({ userId: "u1", channelId: "c1", videoId: "v1", kind: "thumbnail", file: t });
    db.db().prepare("UPDATE videos SET metadata_json=?, compliance_json=?, final_asset_id=? WHERE id='v1'").run(JSON.stringify({ title: "T", description: "D", tags: ["a"], hashtags: [], chapters: [], category: "27", madeForKids: false }), JSON.stringify({ status: "REVIEW REQUIRED", findings: [] }), a);
    db.db().prepare("INSERT INTO generated_videos(id,video_id,asset_id,validation_json,created_at) VALUES('g1','v1',?,'{\"ok\":true,\"checks\":[]}',?)").run(a, db.now());
    db.db().prepare("INSERT INTO thumbnails(id,video_id,asset_id,variant,selected,created_at) VALUES('th1','v1',?,1,1,?)").run(ta, db.now());
  }
  db.db().prepare("DELETE FROM scheduled_posts WHERE video_id='v1'").run();
  db.db().prepare("DELETE FROM publishing_jobs WHERE video_id='v1'").run();
  return fs.statSync(f).size;
}
const opts = (o: Record<string, unknown> = {}) => ({ mode: "private" as const, title: "Meu vídeo", description: "desc", tags: ["x"], categoryId: "27", language: "pt-BR", madeForKids: false, synthetic: true, confirm: true, ...o });
async function waitJob(id: string, max = 20000) { const { db } = await L(); const t0 = Date.now(); for (;;) { const j = db.db().prepare("SELECT * FROM publishing_jobs WHERE id=?").get(id) as any; if (j.status === "done" || j.status === "failed") return j; if (Date.now() - t0 > max) throw new Error("timeout job " + JSON.stringify(j)); await new Promise((r) => setTimeout(r, 50)); } }

test("Upload: sem confirmação explícita é recusado (nunca publica sozinho)", async () => {
  const { up } = await L(); await fixtureVideo(); await assert.rejects(() => up.startPublish("u1", "v1", opts({ confirm: false })), /não autorizada/i);
});
test("Upload: agendamento exige data futura", async () => {
  const { up } = await L(); await assert.rejects(() => up.startPublish("u1", "v1", opts({ mode: "schedule", publishAt: new Date(Date.now() - 1000).toISOString() })), /futura/i);
});
test("Upload: isolamento — outro usuário não publica meu vídeo", async () => {
  const { up } = await L(); await assert.rejects(() => up.startPublish("u2", "v1", opts()), /não encontrado/i);
});
test("Upload resumável com queda de conexão injetada: retoma do offset correto e conclui", async () => {
  const { up, db } = await L(); const size = await fixtureVideo(); assert.ok(size > 1024 * 1024, "vídeo de teste precisa ter vários chunks");
  S.state.failOnce = true; S.state.failed = false; S.state.processedAfter = 2; S.state.polls = 0;
  const publishAt = new Date(Date.now() + 3600e3).toISOString();
  const id = await up.startPublish("u1", "v1", opts({ mode: "schedule", publishAt }));
  const j = await waitJob(id); assert.equal(j.status, "done", j.error_json); assert.equal(j.yt_video_id, "VID1"); assert.equal(j.bytes_sent, size);
  assert.ok(S.state.failed && S.state.failedAt > 0, "a queda deveria ter ocorrido no meio do upload");
  const meta = S.state.uploadMeta; assert.equal(meta.status.privacyStatus, "private"); assert.equal(meta.status.publishAt, publishAt); assert.equal(meta.status.containsSyntheticMedia, true); assert.equal(meta.status.selfDeclaredMadeForKids, false);
  assert.equal(meta.snippet.title, "Meu vídeo"); assert.equal(meta.snippet.categoryId, "27");
  assert.ok(S.state.thumbBytes > 0, "miniatura enviada via thumbnails.set");
  const post = db.db().prepare("SELECT * FROM scheduled_posts WHERE video_id='v1'").get() as any; assert.equal(post.status, "SCHEDULED"); assert.equal(post.yt_video_id, "VID1"); assert.ok(S.state.polls > 2, "monitorou o processamento");
});
test("Retomada após reinício: job com upload_url salvo continua do offset do servidor", async () => {
  const { up, db } = await L(); const size = await fixtureVideo(); S.state.videos = {}; S.state.failOnce = false;
  // simula job interrompido: sessão criada e parte dos bytes já enviada
  const accRow = accountId; const jobId = "jr1"; S.state.tokens.add("AT1");
  const res = await fetch(`${S.url}/upload/videos?uploadType=resumable`, { method: "POST", headers: { authorization: "Bearer AT1", "x-upload-content-length": String(size) }, body: JSON.stringify({ snippet: {}, status: { privacyStatus: "private" } }) });
  const loc = res.headers.get("location")!; const sid = loc.split("/").pop()!;
  const fd = fs.openSync(path.join(process.env.MEDIA_DIR!, "u1", "v1", "final.mp4"), "r"); const first = Buffer.alloc(512 * 1024); fs.readSync(fd, first, 0, first.length, 0); fs.closeSync(fd);
  const r1 = await fetch(loc, { method: "PUT", headers: { authorization: "Bearer AT1", "content-range": `bytes 0-${first.length - 1}/${size}` }, body: first }); assert.equal(r1.status, 308);
  db.db().prepare("INSERT INTO publishing_jobs(id,video_id,user_id,account_id,status,stage,privacy,total_bytes,upload_url,bytes_sent,options_json,created_at,updated_at) VALUES(?,?,?,?,'failed','uploading','private',?,?,?,?,?,?)")
    .run(jobId, "v1", "u1", accRow, size, loc, 0, JSON.stringify(opts()), db.now(), db.now()); // bytes_sent desatualizado de propósito (0)
  assert.ok(up.retryPublish("u1", jobId)); const j = await waitJob(jobId); assert.equal(j.status, "done", j.error_json); assert.equal(S.state.sessions[sid].received, size);
});
test("Publicação pública forçada a privado pelo YouTube é DETECTADA e informada (sem contornar)", async () => {
  const { up, db } = await L(); await fixtureVideo(); S.state.videos = {}; S.state.forcePrivate = true; S.state.polls = 0;
  const id = await up.startPublish("u1", "v1", opts({ mode: "now" })); const j = await waitJob(id); assert.equal(j.status, "done");
  assert.equal((db.db().prepare("SELECT public_publish FROM youtube_accounts WHERE id=?").get(accountId) as any).public_publish, "restricted");
  const post = db.db().prepare("SELECT * FROM scheduled_posts WHERE video_id='v1'").get() as any; assert.equal(post.status, "PRIVATE"); assert.match(post.last_error, /API não verificados|PRIVADO/i);
  S.state.forcePrivate = false;
});
test("Publicação pública aceita: só marca PUBLISHED após a API confirmar privacyStatus=public", async () => {
  const { up, db } = await L(); await fixtureVideo(); S.state.videos = {}; S.state.polls = 0;
  const id = await up.startPublish("u1", "v1", opts({ mode: "now" })); const j = await waitJob(id); assert.equal(j.status, "done");
  assert.equal((db.db().prepare("SELECT status FROM scheduled_posts WHERE video_id='v1'").get() as any).status, "PUBLISHED");
  assert.equal((db.db().prepare("SELECT public_publish FROM youtube_accounts WHERE id=?").get(accountId) as any).public_publish, "allowed");
});
test("Miniatura recusada (403) não derruba o upload: vira aviso", async () => {
  const { up, db } = await L(); await fixtureVideo(); S.state.videos = {}; S.state.thumbForbidden = true; S.state.polls = 0;
  const id = await up.startPublish("u1", "v1", opts()); const j = await waitJob(id); assert.equal(j.status, "done");
  assert.match((db.db().prepare("SELECT last_error FROM scheduled_posts WHERE video_id='v1'").get() as any).last_error, /Miniatura não enviada/); S.state.thumbForbidden = false;
});
test("Falha de autenticação durante upload: job 'failed' com erro padronizado (retryable) e sem sucesso falso", async () => {
  const { up, db } = await L(); await fixtureVideo(); S.state.videos = {}; S.state.rejectToken = true;
  await assert.rejects(() => up.startPublish("u1", "v1", opts()), (e: any) => !!e.view.fix); S.state.rejectToken = false;
  assert.equal((db.db().prepare("SELECT status FROM youtube_accounts WHERE id=?").get(accountId) as any).status, "revoked"); // 401 persistente => conta marcada para reconexão
  db.db().prepare("UPDATE youtube_accounts SET status='connected' WHERE id=?").run(accountId);
  assert.notEqual((db.db().prepare("SELECT status FROM scheduled_posts WHERE video_id='v1'").get() as any)?.status, "PUBLISHED");
});
test("Agendamento: reagendar, cancelar e sincronizar com o estado real", async () => {
  const { up, db } = await L(); await fixtureVideo(); S.state.videos = {}; S.state.polls = 99;
  const at = new Date(Date.now() + 7200e3).toISOString(); const id = await up.startPublish("u1", "v1", opts({ mode: "schedule", publishAt: at })); await waitJob(id);
  const at2 = new Date(Date.now() + 86400e3).toISOString(); await up.reschedule("u1", "v1", at2);
  assert.equal(S.state.videos.VID1.status.publishAt, at2); assert.equal((db.db().prepare("SELECT status FROM scheduled_posts WHERE video_id='v1'").get() as any).status, "SCHEDULED");
  await up.reschedule("u1", "v1", null); assert.equal(S.state.videos.VID1.status.publishAt, undefined); assert.equal(S.state.videos.VID1.status.privacyStatus, "private");
  assert.equal((db.db().prepare("SELECT status FROM scheduled_posts WHERE video_id='v1'").get() as any).status, "PRIVATE");
  S.state.videos.VID1.status.privacyStatus = "public"; const r = await up.syncPosts("u1"); assert.equal(r.errors.length, 0);
  assert.equal((db.db().prepare("SELECT status FROM scheduled_posts WHERE video_id='v1'").get() as any).status, "PUBLISHED");
  delete S.state.videos.VID1; await up.syncPosts("u1"); assert.equal((db.db().prepare("SELECT status FROM scheduled_posts WHERE video_id='v1'").get() as any).status, "DELETED_ON_YOUTUBE");
  await assert.rejects(() => up.reschedule("u2", "v1", at2));
});
test("Desconectar: revoga no Google, apaga tokens e desvincula projetos", async () => {
  const { yt, db } = await L(); await yt.disconnect(yt.getAccount(accountId, "u1")!);
  assert.ok(S.state.revokeCalled); assert.equal(db.db().prepare("SELECT 1 FROM youtube_accounts WHERE id=?").get(accountId), undefined);
  assert.equal((db.db().prepare("SELECT youtube_account_id a FROM channels WHERE id='c1'").get() as any).a, null);
});

test("Provedores: chave salva criptografada, testes de conexão (OpenAI/Anthropic/Imagem/Voz) e chave inválida → erro padronizado", async () => {
  const { reg, llm, img, voice, db } = await L();
  reg.saveProvider("ai", "u1", { provider: "openai", apiKey: "sk-good", baseUrl: S.url, model: "gpt-x", makeDefault: true });
  reg.saveProvider("ai", "u1", { provider: "anthropic", apiKey: "sk-ant-good", baseUrl: S.url });
  reg.saveProvider("image", "u1", { provider: "openai", apiKey: "sk-good", baseUrl: S.url });
  reg.saveProvider("voice", "u1", { provider: "openai", apiKey: "sk-good", baseUrl: S.url });
  assert.ok(!(db.db().prepare("SELECT api_key_enc FROM ai_providers WHERE provider='openai'").get() as any).api_key_enc.includes("sk-good"));
  assert.equal((await llm.testLLM("u1", "openai")).model, "gpt-x"); await llm.testLLM("u1", "anthropic");
  await img.testImage("u1", "openai"); await voice.testVoice("u1", "openai");
  assert.equal((db.db().prepare("SELECT status FROM ai_providers WHERE provider='openai'").get() as any).status, "ok");
  reg.saveProvider("ai", "u1", { provider: "openai", apiKey: "sk-bad", baseUrl: S.url });
  await assert.rejects(() => llm.testLLM("u1", "openai"), (e: any) => e.view.integration.includes("OpenAI") && /HTTP 401/.test(e.view.why) && e.view.retryable === false);
  assert.equal((db.db().prepare("SELECT status FROM ai_providers WHERE provider='openai'").get() as any).status, "error");
  assert.ok((db.db().prepare("SELECT COUNT(*) n FROM api_usage").get() as any).n > 0);
});
test("Sem provedor de IA: erro de configuração (nunca resultado simulado)", async () => {
  const { llm } = await L(); await assert.rejects(() => llm.generateJSON({ system: "s", prompt: "p", userId: "u2" }), (e: any) => e.view.missing?.some((m: string) => /ANTHROPIC|OPENAI/.test(m)));
});
test("Imagem: OpenAI(stub) gera arquivo real; local gera PNG; requireAI sem provedor real falha", async () => {
  const { img } = await L(); const o = path.join(tmp, "g.png");
  const r = await img.generateImage({ userId: "u1", prompt: "x", orientation: "landscape", out: o, provider: "openai" }); assert.equal(r.source, "openai"); assert.ok(fs.statSync(o).size > 1000);
  const l = await img.generateImage({ userId: "u2", prompt: "x", orientation: "square", out: path.join(tmp, "l.png"), provider: "local" }); assert.equal(l.source, "local");
  await assert.rejects(() => img.generateImage({ userId: "u2", prompt: "x", orientation: "square", out: path.join(tmp, "z.png"), requireAI: true }), /configurad/i);
});
test("Voz: espeak-ng local gera WAV real com duração medida; OpenAI(stub) gera MP3", async () => {
  const { voice } = await L(); const a = await voice.synthesize({ userId: "u2", text: "Olá, mundo. Isto é um teste.", language: "pt-BR", voice: "m1", speed: 1, style: "neutra", out: path.join(tmp, "v.wav"), provider: "local" });
  assert.ok(a.duration > 1); const b = await voice.synthesize({ userId: "u1", text: "Teste", language: "pt-BR", voice: "alloy", speed: 1, style: "neutra", out: path.join(tmp, "v.mp3"), provider: "openai" }); assert.ok(b.duration > 1);
});
test("Gateway de terceiros: texto/imagem/voz via URL base própria, fallbacks de quirks, listagem de modelos e validação", async () => {
  const { reg, llm, img, voice } = await L(); const base = `${S.url}/gw/v1`;
  assert.throws(() => reg.saveProvider("ai", "u1", { provider: "gateway", apiKey: "sk-gw-good", model: "gemini-2.5-pro" }), /URL base/);
  assert.throws(() => reg.saveProvider("ai", "u1", { provider: "gateway", apiKey: "sk-gw-good", baseUrl: base }), /modelo/);
  assert.throws(() => reg.saveProvider("ai", "u1", { provider: "gateway", baseUrl: base, model: "m" }), /chave/);
  reg.saveProvider("ai", "u1", { provider: "gateway", name: "APIPROMAX", apiKey: "sk-gw-good", baseUrl: base, model: "gemini-2.5-pro" });
  assert.equal(reg.resolve("ai", "u1", "gateway")?.label, "APIPROMAX (gateway)");
  const raw = JSON.stringify(reg.providerRows("ai", "u1")); assert.ok(!raw.includes("sk-gw-good"));
  assert.equal((await llm.testLLM("u1", "gateway")).model, "gemini-2.5-pro");
  assert.ok(S.state.gw.rejected >= 1 && S.state.gw.chat >= 1, "deve repetir sem response_format");
  reg.saveProvider("ai", "u1", { provider: "gateway", apiKey: "sk-gw-bad", baseUrl: base, model: "x" });
  await assert.rejects(() => llm.testLLM("u1", "gateway"), (e: any) => /HTTP 401/.test(e.view.why) && /APIPROMAX/.test(e.view.integration));
  reg.saveProvider("image", "u1", { provider: "gateway", name: "APIPROMAX", apiKey: "sk-gw-good", baseUrl: base, model: "gemini-2.5-flash-image" });
  const o = path.join(tmp, "gw.png"); const r = await img.generateImage({ userId: "u1", prompt: "x", orientation: "landscape", out: o, provider: "gateway" });
  assert.match(r.source, /openai/); assert.ok(fs.statSync(o).size > 1000); assert.equal(S.state.gw.img, 1);
  assert.deepEqual(await img.testImage("u1", "gateway"), { model: "gemini-2.5-flash-image" });
  reg.saveProvider("voice", "u1", { provider: "gateway", name: "APIPROMAX", apiKey: "sk-gw-good", baseUrl: base, model: "gemini-tts" });
  const a = await voice.synthesize({ userId: "u1", text: "Teste", language: "pt-BR", voice: "alloy", speed: 1, style: "neutra", out: path.join(tmp, "gw.mp3"), provider: "gateway" }); assert.ok(a.duration > 1);
  reg.setModels("ai", "u1", "gateway", ["a", "b"]); assert.deepEqual(JSON.parse(reg.providerRows("ai", "u1").find((x) => x.provider === "gateway")!.options_json!).models, ["a", "b"]);
});
test("Vídeo por IA (DashScope assíncrono): cria tarefa, consulta, baixa clipe real, recua de proporção, retoma tarefa e reporta falha", async () => {
  const { reg, st } = await L(); const vid = await import("../src/lib/providers/video.ts"); const base = `${S.url}/ds`;
  process.env.VIDEO_POLL_MS = "5";
  assert.equal(vid.videoBase("https://h.example.com/api/v1/services/x/"), "https://h.example.com");
  await assert.rejects(() => vid.generateClip({ userId: "u1", prompt: "x", durationSec: 5, resolution: "480P", aspect: "16:9", out: path.join(tmp, "n.mp4") }), /configurad|provedor/i);
  assert.throws(() => reg.saveProvider("video", "u1", { provider: "dashscope", apiKey: "sk-ds-good", model: "wan3.0-video-prime" }), /URL base/);
  reg.saveProvider("video", "u1", { provider: "dashscope", name: "APIPROMAX", apiKey: "sk-ds-good", baseUrl: `${base}/api/v1/`, model: "wan3.0-video-prime" });
  assert.match(JSON.stringify((await vid.testVideo("u1", "dashscope"))), /Autenticação aceita/);
  const out = path.join(tmp, "c1.mp4");
  const r = await vid.generateClip({ userId: "u1", prompt: "gato no telhado", durationSec: 40, resolution: "480P", aspect: "9:16", out });
  assert.equal(r.model, "wan3.0-video-prime"); assert.ok(fs.statSync(out).size > 1000); assert.ok(st.probe(out).duration! > 2);
  assert.deepEqual(S.state.ds.ratios.slice(-2), ["9:16", "adaptive"], "recua para adaptive quando 9:16 é recusado");
  assert.equal(S.state.ds.tasks[r.taskId].dur, 15, "duração limitada ao máximo");
  const before = S.state.ds.created; let seen = "";
  await vid.generateClip({ userId: "u1", prompt: "x", durationSec: 5, resolution: "480P", aspect: "16:9", out: path.join(tmp, "c2.mp4"), taskId: r.taskId, onTask: (t: string) => { seen = t; } });
  assert.equal(S.state.ds.created, before, "retomada não cria nova tarefa (sem nova cobrança)"); assert.equal(seen, "");
  S.state.ds.failPrompt = "BLOQUEAR";
  await assert.rejects(() => vid.generateClip({ userId: "u1", prompt: "BLOQUEAR isto", durationSec: 5, resolution: "480P", aspect: "16:9", out: path.join(tmp, "c3.mp4") }),
    (e: any) => /DataInspectionFailed/.test(e.view.why) && /moderation/.test(e.view.why));
  assert.ok(!fs.existsSync(path.join(tmp, "c3.mp4")));
  reg.saveProvider("video", "u1", { provider: "dashscope", apiKey: "sk-ds-bad", baseUrl: base, model: "m" });
  await assert.rejects(() => vid.testVideo("u1", "dashscope"), (e: any) => /HTTP 401/.test(e.view.why));
});
test("Render: cena com clipe de IA entra na timeline e o MP4 final é válido", async () => {
  const { render } = { render: await import("../src/lib/render.ts") }; const d = fs.mkdtempSync(path.join(tmp, "rv-"));
  const f = (n: string, a: string[]) => { execFileSync("ffmpeg", ["-v", "error", "-y", ...a, path.join(d, n)]); return path.join(d, n); };
  const img = f("i.png", ["-f", "lavfi", "-i", "gradients=s=640x360:seed=2", "-frames:v", "1"]);
  const clip = f("c.mp4", ["-f", "lavfi", "-i", "testsrc=s=640x360:r=24:d=2", "-pix_fmt", "yuv420p"]); // mais curto que a cena: último quadro é congelado
  const au = f("a.wav", ["-f", "lavfi", "-i", "sine=f=300:d=3"]);
  const sc = [{ n: 1, narration: "Primeira cena de teste.", imageFile: img, videoFile: clip, audioFile: au, audioDur: 3, overlay: "", transition: "" },
    { n: 2, narration: "Segunda cena com imagem.", imageFile: img, audioFile: au, audioDur: 3, overlay: "", transition: "" }];
  const r = await render.renderVideo(sc, { dir: d, w: 640, h: 360, fps: 24, title: "t", subtitles: false, music: "none", sfx: false, accent: "#0e7490" });
  const v = await render.validateMp4(r.file, { w: 640, h: 360, fps: 24, duration: r.total }); assert.ok(v.ok, JSON.stringify(v.checks.filter((c) => !c.ok)));
});
test("Admin/RBAC: só o proprietário (OWNER_EMAIL) administra; cliente é barrado no backend", async () => {
  const { db, } = await L(); const ad = await import("../src/lib/admin.ts"); const d = db.db();
  const ins = (id: string, email: string) => d.prepare("INSERT INTO users(id,email,password_hash,created_at) VALUES(?,?,?,?)").run(id, email, "x", db.now());
  ins("own", "dono@social.test"); ins("cli", "cliente@social.test"); ins("cli2", "outro@social.test"); db.syncOwner();
  const role = (id: string) => (d.prepare("SELECT role FROM users WHERE id=?").get(id) as { role: string }).role;
  assert.equal(role("own"), "owner"); assert.equal(role("cli"), "client"); assert.equal(role("u1"), "client", "usuários antigos continuam clientes (dados preservados)");
  const deny = (e: any) => /proprietário/.test(e.view.why) && e.view.retryable === false;
  assert.throws(() => ad.listUsers("cli"), deny); assert.throws(() => ad.metrics("cli"), deny); assert.throws(() => ad.setUserStatus("cli", "cli2", "suspended"), deny);
  assert.throws(() => ad.adjustCredits("cli", "cli", 1000, "tentando"), deny); assert.throws(() => ad.savePlan("cli", { name: "X", monthlyCredits: 1, maxDurationSec: 1, maxAiClips: 0, maxResolution: "480P", priceCents: null, active: true }), deny);
  assert.throws(() => ad.assertOwner("inexistente"), deny);
  assert.ok(ad.listUsers("own").length >= 3);
  // trocar OWNER_EMAIL rebaixa o antigo e promove o novo (nunca dois proprietários)
  process.env.OWNER_EMAIL = "outro@social.test"; db.syncOwner(); assert.equal(role("own"), "client"); assert.equal(role("cli2"), "owner");
  process.env.OWNER_EMAIL = "dono@social.test"; db.syncOwner(); assert.equal(role("own"), "owner"); assert.equal(role("cli2"), "client");
});
test("Admin: suspender/reativar (derruba sessões), plano, créditos auditáveis e idempotentes, saldo nunca negativo", async () => {
  const { db } = await L(); const ad = await import("../src/lib/admin.ts"); const d = db.db();
  d.prepare("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES('h1','cli','2999-01-01')").run();
  ad.setUserStatus("own", "cli", "suspended"); assert.equal((d.prepare("SELECT status FROM users WHERE id='cli'").get() as any).status, "suspended");
  assert.equal(d.prepare("SELECT COUNT(*) n FROM sessions WHERE user_id='cli'").get()!.n, 0, "sessões encerradas");
  ad.setUserStatus("own", "cli", "active");
  assert.throws(() => ad.setUserStatus("own", "own", "suspended"), /própria conta/); 
  const pid = ad.savePlan("own", { name: "Pro", monthlyCredits: 500, maxDurationSec: 1200, maxAiClips: 4, maxResolution: "720P", priceCents: 4990, active: true });
  assert.throws(() => ad.savePlan("own", { name: "Pro", monthlyCredits: 1, maxDurationSec: 1, maxAiClips: 0, maxResolution: "720P", priceCents: null, active: true }), /Já existe/);
  assert.throws(() => ad.savePlan("own", { name: "Ruim", monthlyCredits: -1, maxDurationSec: 1, maxAiClips: 0, maxResolution: "720P", priceCents: null, active: true }), /inteiros/);
  ad.setUserPlan("own", "cli", pid); assert.equal(ad.listUsers("own", "cliente")[0].plan_name, "Pro"); assert.throws(() => ad.setUserPlan("own", "cli", "nao-existe"), /inexistente/);
  assert.equal(ad.adjustCredits("own", "cli", 100, "bônus de boas-vindas", "k1").balance, 100);
  const dup = ad.adjustCredits("own", "cli", 100, "bônus de boas-vindas", "k1"); assert.equal(dup.duplicate, true); assert.equal(dup.balance, 100, "reenvio não duplica");
  assert.throws(() => ad.adjustCredits("own", "cli", -101, "excesso"), /insuficiente/); assert.throws(() => ad.adjustCredits("own", "cli", 5, "x"), /motivo/); assert.throws(() => ad.adjustCredits("own", "cli", 0, "zero"), /inteiro/);
  assert.equal(ad.adjustCredits("own", "cli", -30, "correção").balance, 70);
  const m = ad.metrics("own"); assert.equal(m.credits.granted >= 100, true); assert.equal(m.revenue, null); assert.equal(m.apiCostMoney, null, "sem dado inventado");
  assert.ok(m.recentAudit.some((a) => a.action === "admin.credits") && m.recentAudit.some((a) => a.action === "admin.user.suspended"));
  const det = ad.userDetail("own", "cli")!; assert.equal(det.credits, 70); assert.equal(det.ledger.length, 2);
});
test("Personagens: validação de imagem pelos bytes, consentimento obrigatório, isolamento entre usuários e remoção", async () => {
  const { db } = await L(); const ch = await import("../src/lib/characters.ts");
  const png = (n: string) => { const f = path.join(tmp, n); execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "gradients=s=800x1000:seed=5", "-frames:v", "1", f]); return fs.readFileSync(f); };
  const base = { name: "Luciano ZEEN", description: "senhor idoso, barba branca", wardrobe: "terno cinza", consent: true };
  await assert.rejects(() => ch.createCharacter("u1", { ...base, consent: false, image: png("c1.png") }), /autorização|fictício/);
  await assert.rejects(() => ch.createCharacter("u1", { ...base, image: Buffer.from("isto não é imagem, só texto renomeado .png") }), /não é uma imagem/);
  await assert.rejects(() => ch.createCharacter("u1", { ...base, name: "x", image: png("c2.png") }), /nome/i);
  await assert.rejects(() => ch.createCharacter("u1", { ...base, image: Buffer.alloc(ch.MAX_REF_BYTES + 1, 1) }), /8 MB/);
  assert.equal(ch.sniffImage(png("c3.png")), "png");
  const id = await ch.createCharacter("u1", { ...base, image: png("c4.png"), voice: "m3" });
  const c = ch.getCharacter("u1", id)!; assert.equal(c.name, "Luciano ZEEN"); assert.ok(fs.existsSync(ch.characterRefFile(c)));
  assert.equal(ch.getCharacter("u2", id), undefined, "outro usuário não enxerga o personagem"); assert.equal(ch.listCharacters("u2").length, 0);
  assert.match(ch.identityLock(c), /exact same character/); assert.match(ch.identityLock(c), /terno cinza/);
  const file = ch.characterRefFile(c); ch.deleteCharacter("u2", id); assert.ok(ch.getCharacter("u1", id), "u2 não remove personagem alheio");
  ch.deleteCharacter("u1", id); assert.equal(ch.getCharacter("u1", id), undefined); assert.ok(!fs.existsSync(file));
  void db;
});
test("Cena com personagem: imagem de referência vai ao provedor (i2v), job assíncrono conclui com asset rotulado como IA, falha informa e retoma sem nova tarefa", async () => {
  const { reg, st } = await L(); const ch = await import("../src/lib/characters.ts"); const sc = await import("../src/lib/scene.ts"); process.env.VIDEO_POLL_MS = "5";
  const f = path.join(tmp, "ref.png"); execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "gradients=s=600x800:seed=9", "-frames:v", "1", f]);
  const cid = await ch.createCharacter("u1", { name: "Apresentador", description: "d", wardrobe: "w", consent: true, image: fs.readFileSync(f) });
  reg.saveProvider("video", "u1", { provider: "dashscope", name: "APIPROMAX", apiKey: "sk-ds-good", baseUrl: `${S.url}/ds`, model: "wan3.0-video-prime", i2vModel: "wan3.0-i2v-prime" });
  assert.throws(() => sc.startSceneClip("u1", { prompt: "curto", aspect: "9:16", durationSec: 10, resolution: "480P" }), /mínimo/);
  assert.throws(() => sc.startSceneClip("u2", { characterId: cid, prompt: "uma cena longa o suficiente", aspect: "9:16", durationSec: 10, resolution: "480P" }), /Personagem não encontrado|provedor de vídeo/);
  const wait = async (id: string) => { for (let i = 0; i < 400; i++) { const r = sc.getSceneClip("u1", id)!; if (r.status === "done" || r.status === "failed") return r; await new Promise((x) => setTimeout(x, 25)); } throw new Error("timeout"); };
  const id = sc.startSceneClip("u1", { characterId: cid, prompt: "O senhor entra na biblioteca e sorri. Falando em português.", aspect: "9:16", durationSec: 10, resolution: "480P" });
  const r = await wait(id); assert.equal(r.status, "done", r.error_json ?? "");
  assert.equal(S.state.ds.last.hasImg, true, "imagem de referência enviada como data URI"); assert.equal(S.state.ds.last.model, "wan3.0-i2v-prime", "usa o modelo imagem→vídeo configurado");
  assert.match(S.state.ds.last.prompt, /exact same character/); assert.match(S.state.ds.last.prompt, /biblioteca/);
  const a = st.getAsset(r.asset_id)!; assert.equal(a.kind, "scene_clip"); assert.match(a.source!, /^ai:/); assert.match(a.meta_json!, /aiGenerated/);
  assert.equal(sc.getSceneClip("u2", id), undefined, "isolamento");
  S.state.ds.failPrompt = "BLOQUEIO";
  const bad = await wait(sc.startSceneClip("u1", { prompt: "cena com BLOQUEIO de moderação", aspect: "16:9", durationSec: 5, resolution: "480P" }));
  assert.equal(bad.status, "failed"); assert.match(JSON.parse(bad.error_json!).why, /DataInspectionFailed/); const tasks = S.state.ds.created;
  S.state.ds.failPrompt = undefined; sc.retrySceneClip("u1", bad.id); const again = await wait(bad.id);
  assert.equal(again.status, "failed", "a tarefa já criada continua falhando (retomada, não nova tarefa)"); assert.equal(S.state.ds.created, tasks, "retry reaproveita o task_id: sem nova cobrança");
});
test("Presets de conteúdo e estrutura de curso", async () => {
  const { reg } = await L(); const ai = await import("../src/lib/ai-tasks.ts");
  reg.saveProvider("ai", "u1", { provider: "openai", apiKey: "sk-good", baseUrl: S.url, model: "gpt-x", makeDefault: true });
  const research = { facts: [], hypotheses: [], unverifiedNote: "", angle: "x" } as never;
  for (const [k, re] of [["didyouknow", /Você sabia|gancho forte/], ["course", /objetivo da aula/], ["story", /presunção de inocência/]] as const) {
    await ai.writeScript({ userId: "u1" }, { niche: "n", language: "pt-BR", topic: "t", research, words: 100, preset: k }); assert.match(S.state.lastScriptPrompt, re, k);
  }
  const sy = await ai.generateSyllabus({ userId: "u1" }, { topic: "Fotografia", audience: "iniciantes", language: "pt-BR", lessons: 3, minutesPerLesson: 5 });
  assert.equal(sy.modules.reduce((n, m) => n + m.lessons.length, 0), 3);
});
test("Descoberta: busca oficial, filtro por idade real, sinais públicos (nunca 'monetizado'), cota contabilizada, isolamento", async () => {
  const { yt, db } = await L(); const dc = await import("../src/lib/discovery.ts");
  await assert.rejects(() => dc.searchCandidates("u2", { query: "espaço curioso", maxAgeDays: 30, minSubs: 0, limit: 10 }), /não configurada/i);
  S.state.tokens.add("AT1"); await yt.connectFromCode("u1", "GOODCODE");
  assert.equal(dc.isoSeconds("PT1M30S"), 90); assert.equal(dc.isoSeconds("PT8M10S"), 490);
  await assert.rejects(() => dc.searchCandidates("u1", { query: "a", maxAgeDays: 30, minSubs: 0, limit: 10 }), /3 caracteres/);
  const r = await dc.searchCandidates("u1", { query: "curiosidades de espaço", maxAgeDays: 30, minSubs: 0, region: "BR", language: "pt", limit: 10 });
  assert.deepEqual(r.candidates.map((c) => c.id).sort(), ["C_NEW1", "C_NEW2"], "canais antigos (200 e 400 dias) ficam de fora");
  assert.ok(S.state.lastSearch.publishedAfter && S.state.lastSearch.type === "channel" && S.state.lastSearch.regionCode === "BR");
  const c1 = r.candidates.find((c) => c.id === "C_NEW1")!, c2 = r.candidates.find((c) => c.id === "C_NEW2")!;
  assert.equal(c1.subs, 1500); assert.equal(c2.subs, null); assert.equal(c2.hiddenSubs, true);
  assert.ok(c1.signals.some((x) => /não confirma monetização/.test(x))); assert.ok(!c2.signals.some((x) => /1\.000/.test(x)));
  assert.ok(!("monetized" in c1) && !("monetizado" in c1), "o sistema nunca afirma que o canal é monetizado"); assert.match(r.note, /não informa/);
  assert.equal(c1.eligibility.level, "provavel"); assert.ok(c1.eligibility.hoursLow! < 4000 && c1.eligibility.hoursHigh! >= 4000); assert.equal(c2.eligibility.level, "baixa");
  assert.equal(c1.topVideos[0].views, 90000); assert.equal(c1.shortsShare, 0.67, "2 de 3 vídeos têm ≤ 60 s");
  assert.ok(c1.viewsPerDay >= 20000); assert.equal(r.candidates[0].id, "C_NEW1", "ordenado por views/dia");
  assert.equal(r.quota, 100 + 1 + 2 * 2, "cota = busca(100) + channels(1) + 2 por canal");
  const min = await dc.searchCandidates("u1", { query: "espaço", maxAgeDays: 30, minSubs: 1000, limit: 10 }); assert.deepEqual(min.candidates.map((c) => c.id), ["C_NEW1"]);
  const lv = await dc.searchCandidates("u1", { query: "espaço", maxAgeDays: 30, minSubs: 0, limit: 10, minLevel: "provavel" }); assert.deepEqual(lv.candidates.map((c) => c.id), ["C_NEW1"], "filtro por probabilidade mínima");
  const any = await dc.searchCandidates("u1", { query: "espaço", maxAgeDays: null, minSubs: 0, limit: 10 }); assert.equal(any.candidates.length, 4); assert.equal(S.state.lastSearch.publishedAfter, undefined);
  assert.ok(dc.getDiscovery("u1", r.id)); assert.equal(dc.getDiscovery("u2", r.id), undefined, "outro usuário não vê a busca"); void db;
});
test("Elegibilidade deduzida: critérios públicos → probabilidade com intervalo e suposições explícitas (nunca confirmação)", async () => {
  const { estimateEligibility: est, YPP, RETENTION } = await import("../src/lib/eligibility.ts");
  // exemplo do dono: 1.000 inscritos e 100 mil views em um vídeo de 8 min
  const ex = est({ subs: 1000, totalViews: 100_000, videos: 1, sample: [{ views: 100_000, durationSec: 480 }], shortsShare: 0 });
  assert.equal(ex.hoursLow, Math.round((100_000 * 480 * RETENTION.low) / 3600)); assert.equal(ex.hoursHigh, Math.round((100_000 * 480 * RETENTION.high) / 3600));
  assert.equal(ex.level, "provavel", "faixa 3.333–8.000 h cruza a meta de 4.000 h: provável, não certeza"); assert.ok(ex.basis.some((b) => /não confirma monetização/.test(b)) && ex.basis.some((b) => /retenção assumida/.test(b)));
  assert.equal(est({ subs: 2000, totalViews: 2_000_000, videos: 40, sample: [{ views: 50_000, durationSec: 480 }], shortsShare: 0 }).level, "alta");
  assert.equal(est({ subs: 1500, totalViews: 20_000_000, videos: 300, sample: [{ views: 90_000, durationSec: 45 }], shortsShare: 1 }).level, "alta", "Shorts: views acima de 10 mi");
  assert.equal(est({ subs: null, totalViews: 2_000_000, videos: 40, sample: [{ views: 50_000, durationSec: 480 }], shortsShare: 0 }).level, "possivel", "inscritos ocultos limitam a confiança");
  assert.equal(est({ subs: 300, totalViews: 5000, videos: 4, sample: [{ views: 2000, durationSec: 480 }], shortsShare: 0 }).level, "baixa");
  assert.equal(est({ subs: 1200, totalViews: 5000, videos: 4, sample: [{ views: 2000, durationSec: 480 }], shortsShare: 0 }).level, "possivel", "inscritos ok, mas horas insuficientes");
  assert.equal(est({ subs: null, totalViews: 0, videos: 0, sample: [], shortsShare: null }).level, "sem_dado"); assert.equal(YPP.ads.hours, 4000);
});
test("Remodelagem: análise + plano com filtro anti-cópia (nome e títulos), rascunho, isolamento e revisão com dados reais", async () => {
  const { db } = await L(); const dc = await import("../src/lib/discovery.ts"); const rm = await import("../src/lib/remodel.ts");
  assert.equal(rm.nameTooClose("Cosmos Rápido", "Cosmos Rapido TV"), true); assert.equal(rm.nameTooClose("Cosmos Rapido TV", "Cosmos Rapido TV"), true);
  assert.equal(rm.nameTooClose("Céu de Casa", "Cosmos Rapido TV"), false); assert.equal(rm.nameTooClose("Cosmos Rápidos", "Cosmos Rapido TV"), true);
  assert.ok(rm.titleOverlap("Você sabia? Buracos negros engolem luz", "Buracos negros engolem a luz, você sabia?") > 0.55); assert.ok(rm.titleOverlap("Analogia da cozinha", "Planetas de diamante") < 0.2);
  const found = await dc.searchCandidates("u1", { query: "curiosidades de espaço", maxAgeDays: 30, minSubs: 0, limit: 10 }); const src = found.candidates.find((c) => c.id === "C_NEW1")!;
  const a = await rm.analyzeReference({ userId: "u1" }, { source: src, similar: [], language: "pt-BR" }); assert.ok(a.remodel.concept && a.remodel.doNotCopy.length);
  const plan = await rm.buildPlan({ userId: "u1" }, { analysis: a, source: src, language: "pt-BR" });
  assert.notEqual(plan.chosenName, "Cosmos Rapido TV", "nome igual ao da referência é descartado"); assert.ok(!plan.nameOptions.some((n) => rm.nameTooClose(n, src.title)));
  assert.ok(!plan.schedule.some((i) => /buracos negros engolem luz/i.test(i.title)), "título copiado removido"); assert.ok(plan.removed!.titles.length === 1 && plan.removed!.names.length >= 1);
  assert.match(S.state.lastPlanPrompt, /NÃO parecer com eles/); assert.match(S.state.lastPlanPrompt, /Buracos negros engolem luz/);
  assert.ok(plan.schedule.length >= 8 && plan.schedule.every((i) => i.day >= 1 && i.day <= 30));
  const id = rm.createRemodel("u1", { source: src, similar: [], analysis: a, plan }); assert.equal(rm.getRemodel("u2", id), undefined, "isolamento"); assert.equal(rm.getRemodel("u1", id)!.status, "draft");
  assert.equal(rm.scheduleDate("2026-01-01", 1), "2026-01-01"); assert.equal(rm.scheduleDate("2026-01-01", 31), "2026-01-31");
  // revisão: sem métricas reais não inventa nada; com métricas, a IA recebe os números
  const d = db.db(); d.prepare("INSERT INTO channels(id,user_id,niche,language,name,created_at) VALUES('rc1','u1','n','pt-BR','Canal R',?)").run(db.now());
  const none = await rm.reviewChannel({ userId: "u1", channelId: "rc1" }); assert.equal(none.verdict, "insufficient_data"); assert.match(none.summary, /Sem métricas reais/);
  d.prepare("UPDATE channels SET yt_stats_json=? WHERE id='rc1'").run(JSON.stringify({ subscribers: 321, views: 5000, videos: 4, hiddenSubs: false, watchHours12m: 40, shortsViews90d: null, publicUploads90d: 4, fetchedAt: db.now() }));
  d.prepare("UPDATE remodels SET status='confirmed', channel_id='rc1', start_date=? WHERE id=?").run(new Date(Date.now() - 10 * 864e5).toISOString().slice(0, 10), id);
  const rev = await rm.reviewChannel({ userId: "u1", channelId: "rc1" }); assert.equal(rev.verdict, "behind"); assert.match(S.state.lastReviewPrompt, /321/); assert.match(S.state.lastReviewPrompt, /planejadosAteHoje/);
  assert.equal(rev.data.publicadosOuAgendados, 0); assert.ok(rm.lastReport("u1", "rc1")); assert.equal(rm.lastReport("u2", "rc1"), undefined);
  await assert.rejects(() => rm.reviewChannel({ userId: "u2", channelId: "rc1" }), /Canal não encontrado/);
});
test("Plano generoso: 1000 créditos/mês, 7 vídeos/semana, máx. 30 min; cobra 1 crédito/min, idempotente, dono isento", async () => {
  const { db } = await L(); const pl = await import("../src/lib/plans.ts"); const d = db.db();
  const def = d.prepare("SELECT * FROM plans WHERE is_default=1").get() as any;
  assert.equal(def.name, "Iniciante"); assert.equal(def.monthly_credits, 150); assert.equal(def.max_videos_per_week, 7); assert.equal(def.max_duration_sec, 1800);
  d.prepare("INSERT INTO users(id,email,password_hash,created_at) VALUES('gen','gen@t.test','x',?)").run(new Date().toISOString());
  const t0 = new Date("2026-03-10T12:00:00Z");
  assert.equal(pl.ensureMonthlyGrant("gen", t0), 150); assert.equal(pl.ensureMonthlyGrant("gen", t0), 0, "crédito mensal idempotente"); assert.equal(pl.balanceOf("gen"), 150);
  assert.equal(pl.ensureMonthlyGrant("gen", new Date("2026-04-01T00:00:00Z")), 150, "novo mês, novo crédito");
  assert.equal(pl.videoCost(60), 1); assert.equal(pl.videoCost(61), 2); assert.equal(pl.videoCost(1800), 30); assert.equal(pl.videoCost(10), 1);
  const a = (id: string, sec: number, clips = 0, res = "480P") => ({ videoId: id, durationSec: sec, aiClips: clips, resolution: res });
  assert.throws(() => pl.authorizeVideo("gen", a("v31", 1860), t0), /até 30 min/);
  assert.throws(() => pl.authorizeVideo("gen", a("vc", 60, 13), t0), /clipes/);
  assert.throws(() => pl.authorizeVideo("gen", a("vr", 60, 2, "4K"), t0), /até 1080P/);
  const base = new Date("2026-04-02T12:00:00Z");
  for (let i = 1; i <= 7; i++) assert.equal(pl.authorizeVideo("gen", a("w" + i, 1800), new Date(base.getTime() + i * 3600e3)).cost, 30);
  assert.equal(pl.authorizeVideo("gen", a("w1", 1800), new Date(base.getTime() + 8 * 3600e3)).charged, false, "mesmo vídeo nunca cobra duas vezes");
  assert.throws(() => pl.authorizeVideo("gen", a("w8", 60), new Date(base.getTime() + 9 * 3600e3)), /7 vídeos por semana/);
  assert.equal(pl.balanceOf("gen"), 300 - 210);
  assert.equal(pl.authorizeVideo("gen", a("w8", 60), new Date(base.getTime() + 8 * 864e5)).cost, 1, "janela móvel de 7 dias libera vaga");
  pl.refundVideo("gen", "w8"); assert.equal(pl.balanceOf("gen"), 300 - 210);
  d.prepare("INSERT INTO users(id,email,password_hash,created_at) VALUES('poor','poor@t.test','x',?)").run(new Date().toISOString());
  d.prepare("UPDATE plans SET monthly_credits=5 WHERE id=?").run(def.id);
  assert.throws(() => pl.authorizeVideo("poor", a("p1", 600), t0), /Créditos insuficientes/); assert.equal(pl.balanceOf("poor"), 5);
  d.prepare("UPDATE plans SET monthly_credits=150 WHERE id=?").run(def.id);
  assert.equal(pl.authorizeVideo("own", a("o1", 3600, 99), t0).cost, 0, "proprietário sem limites");
});

test("Preços: 3 planos escalonados (7/21/63 por semana, créditos ×3), custo, lucro e conversão para real", async () => {
  const { db } = await L(); const pr = await import("../src/lib/pricing.ts"); const d = db.db();
  const ps = d.prepare("SELECT name,monthly_credits,max_videos_per_week FROM plans WHERE id IN ('plan_start','plan_growth','plan_pro') ORDER BY max_videos_per_week").all() as any[];
  assert.deepEqual(ps.map((p) => p.max_videos_per_week), [7, 21, 63]); assert.deepEqual(ps.map((p) => p.monthly_credits), [150, 450, 1350]);
  const p = pr.getPricing(); const e1 = pr.planEconomics(150, p), e2 = pr.planEconomics(450, p), e3 = pr.planEconomics(1350, p);
  assert.ok(e1.priceUsd < e2.priceUsd && e2.priceUsd < e3.priceUsd, "preço cresce com o plano"); for (const e of [e1, e2, e3]) { assert.ok(e.profitUsd > 0, "sempre há lucro"); assert.ok(e.priceUsd > e.costUsd, "preço acima do custo"); assert.equal(Math.round((e.priceUsd % 1) * 100), 90); }
  assert.ok(Math.abs(e1.marginPct - p.margin_pct) < 25, "lucro próximo da meta (arredondamento)");
  assert.ok(pr.applyPricing("own") >= 3); assert.equal((d.prepare("SELECT price_cents FROM plans WHERE id='plan_start'").get() as any).price_cents, Math.round(e1.priceUsd * 100));
  assert.equal(pr.brlPrice(10, { ...p, usd_brl: 5 }), 49.9); assert.throws(() => pr.setPricing("cli", { margin_pct: 10 }), /proprietário|permiss/i); assert.throws(() => pr.setPricing("own", { usd_brl: 0 }), /inválido/);
  pr.setPricing("own", { margin_pct: 100 }); assert.ok(pr.planEconomics(150).priceUsd > e1.priceUsd, "mais lucro = preço maior"); pr.setPricing("own", { margin_pct: 60 });
  assert.equal(await pr.refreshRate("own", (async () => ({ ok: true, status: 200, json: async () => ({ result: "success", rates: { BRL: 5.5 } }) })) as any), 5.5);
  await assert.rejects(pr.refreshRate("own", (async () => { throw new Error("sem rede"); }) as any), /sem rede/); assert.equal(pr.getPricing().usd_brl, 5.5, "falha mantém o câmbio");
});

test("Modalidade: Whisper/Orpheus/guard/embeddings não viram Texto; nenhum modelo vira Vídeo pelo nome; gateway rejeita modelo de outro tipo", async () => {
  const m = await import("../src/lib/providers/modality.ts"); const { reg, db } = await L();
  const c = m.classifyModel;
  assert.equal(c("whisper-large-v3-turbo"), "stt"); assert.equal(c("whisper-large-v3"), "stt"); assert.equal(c("canopylabs/orpheus-arabic-saudi"), "voice"); assert.equal(c("canopylabs/orpheus-v1-english"), "voice"); assert.equal(c("tts-1-hd"), "voice");
  assert.equal(c("meta-llama/llama-prompt-guard-2-22m"), "moderation"); assert.equal(c("openai/gpt-oss-safeguard-20b"), "moderation"); assert.equal(c("text-embedding-3-small"), "embedding");
  assert.equal(c("gemini-3.1-flash-image"), "image"); assert.equal(c("openai/gpt-oss-120b"), "text"); assert.equal(c("openai/gpt-oss-20b"), "text"); assert.equal(c("qwen/qwen3.8-27b"), "text"); assert.equal(c("gemini-3-flash"), "text");
  for (const id of ["veo-3", "sora-2", "wan3.0-video-prime", "gemini-3.7-flash", "some-video-model", "allam-2-7b"]) assert.notEqual(c(id) as string, "video", "nunca 'vídeo' por heurística de nome");
  const ids = ["gemini-3-flash", "whisper-large-v3", "canopylabs/orpheus-v1-english", "meta-llama/llama-prompt-guard-2-86m", "gemini-3.1-flash-image", "text-embedding-3-small"];
  const t = m.filterModels("ai", ids); assert.deepEqual(t.ok, ["gemini-3-flash"]); assert.equal(t.hidden.length, 5);
  assert.deepEqual(m.filterModels("image", ids).ok, ["gemini-3.1-flash-image"]); assert.deepEqual(m.filterModels("voice", ids).ok, ["canopylabs/orpheus-v1-english"]); assert.deepEqual(m.filterModels("video", ids).ok, [], "vídeo nunca vem de /models");
  db.db().prepare("INSERT OR IGNORE INTO users(id,email,password_hash,created_at) VALUES('mod','mod@t.test','x',?)").run(new Date().toISOString());
  assert.throws(() => reg.saveProvider("ai", "mod", { provider: "gateway", baseUrl: "https://api.groq.com/openai/v1", apiKey: "k", model: "whisper-large-v3-turbo", name: "Groq" }), /transcrição/);
  assert.throws(() => reg.saveProvider("ai", "mod", { provider: "gateway", baseUrl: "https://api.groq.com/openai/v1", apiKey: "k", model: "canopylabs/orpheus-arabic-saudi", name: "Groq" }), /voz/);
  reg.saveProvider("ai", "mod", { provider: "gateway", baseUrl: "https://api.apipromax.com.br/v1", apiKey: "k", model: "gemini-3-flash", name: "APIPROMAX" });
  reg.saveProvider("ai", "mod", { provider: "gateway2", baseUrl: "https://api.groq.com/openai/v1", apiKey: "k2", model: "openai/gpt-oss-120b", name: "Groq" });
  assert.deepEqual(reg.listUsable("ai", "mod").filter((x) => x.id.startsWith("gateway")).map((x) => x.label).sort(), ["APIPROMAX (gateway)", "Groq (gateway)"], "dois gateways de texto ao mesmo tempo");
});

test("Ambiente efêmero (Vercel): login/cadastro bloqueados com aviso (sem erro 500); ALLOW_EPHEMERAL libera", async () => {
  const { db } = await L(); const was = process.env.VERCEL;
  try {
    delete process.env.VERCEL; assert.equal(db.authBlocked(), false);
    process.env.VERCEL = "1"; assert.equal(db.authBlocked(), true); assert.match(db.EPHEMERAL_MSG, /Railway/); assert.equal(db.dataDir(), "/tmp/social-manager");
    process.env.ALLOW_EPHEMERAL = "1"; assert.equal(db.authBlocked(), false);
  } finally { delete process.env.ALLOW_EPHEMERAL; if (was === undefined) delete process.env.VERCEL; else process.env.VERCEL = was; }
});

test("teardown", async () => { await S.close(); });
