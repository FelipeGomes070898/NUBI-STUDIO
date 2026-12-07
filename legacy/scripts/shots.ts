import { spawn } from "node:child_process";
import fs from "node:fs"; import os from "node:os"; import path from "node:path";
import { startStubs } from "../tests/stubs";
const { chromium } = require("playwright");
const PORT = 3233, BASE = `http://127.0.0.1:${PORT}`, OUT = "/tmp/claude-0/shots";
async function main() {
  const S = await startStubs(); const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "shots-"));
  const env = { ...process.env, PORT: String(PORT), APP_SECRET: "s".repeat(40), APP_URL: BASE, DB_FILE: path.join(tmp, "s.db"), MEDIA_DIR: path.join(tmp, "m"), NODE_ENV: "production",
    GOOGLE_TOKEN_URL: `${S.url}/token`, GOOGLE_REVOKE_URL: `${S.url}/revoke`, GOOGLE_AUTH_URL: `${S.url}/auth`, YT_API_BASE: `${S.url}/yt`, YT_UPLOAD_BASE: `${S.url}/upload`, YT_ANALYTICS_BASE: `${S.url}/analytics`, UPLOAD_RETRY_BASE_MS: "5", PROCESS_POLLS: "10" } as NodeJS.ProcessEnv;
  const srv = spawn("node", ["node_modules/next/dist/bin/next", "start", "-p", String(PORT), "-H", "127.0.0.1"], { env, stdio: "ignore", detached: true });
  for (let i = 0; i < 60; i++) { try { await fetch(BASE + "/login"); break; } catch { await new Promise((r) => setTimeout(r, 500)); } }
  const b = await chromium.launch(); const page = await b.newPage({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: 2 });
  const shot = async (n: string, full = false) => { await page.waitForTimeout(400); await page.screenshot({ path: `${OUT}/${n}.png`, fullPage: full }); };
  try {
    await page.goto(BASE + "/register"); await shot("01-login");
    await page.fill("[name=email]", "demo@example.com"); await page.fill("[name=password]", "senhaSegura123"); await page.click("button"); await page.waitForURL(BASE + "/");
    await page.goto(BASE + "/settings/providers");
    const f = page.locator("section:has-text('Provedores de IA (texto)') form").filter({ has: page.locator("[name=provider][value=anthropic]") }).first();
    await f.locator("[name=apiKey]").fill("sk-ant-good"); await f.locator("[name=baseUrl]").fill(S.url); await f.locator("button:has-text('Salvar')").click(); await page.waitForSelector("text=Provedor salvo");
    await page.goto(BASE + "/settings/google"); await page.fill("[name=clientId]", "cid"); await page.fill("[name=clientSecret]", "csecret"); await page.click("button:has-text('Salvar credenciais')"); await page.waitForSelector("text=Credenciais salvas");
    await page.goto(BASE + "/channels/new"); await shot("03-novo-canal");
    await page.fill("[name=niche]", "Espaço, astronomia, buracos negros e mistérios do universo"); await page.click("button:has-text('Criar canal')"); await page.waitForURL(/channels\/[0-9a-f-]{36}/);
    const ch = page.url().split("?")[0]; await page.click("button:has-text('Conectar conta Google')"); await page.waitForSelector("text=Canal Stub");
    await shot("04-canal", true);
    await page.goto(ch + "/videos/new"); await page.fill("[name=topic]", "Buracos negros em 30 segundos");
    await page.fill("[name=script]", "Os buracos negros são regiões do espaço onde a gravidade é tão intensa que nem a luz consegue escapar. Eles se formam quando estrelas muito massivas colapsam no fim da vida. O limite sem retorno é chamado de horizonte de eventos. Estudar esses objetos nos ensina muito sobre o espaço e o tempo.");
    await page.selectOption("[name=duration]", "30"); await page.selectOption("[name=fps]", "24"); await page.check("[name=music]"); await shot("05-gerar-video", true);
    await page.click("button:has-text('Gerar vídeo completo')"); await page.waitForURL(/videos\/[0-9a-f-]{36}/);
    await page.waitForTimeout(6000); await shot("06-progresso");
    for (let i = 0; i < 200; i++) { await page.waitForTimeout(1000); if (await page.locator("video").count()) break; if (i % 3 === 0) await page.reload(); }
    await page.waitForTimeout(1500); await shot("07-video-pronto", true);
    await page.goto(BASE + "/"); await shot("02-visao-geral");
    await page.goto(BASE + "/settings/providers"); await shot("08-provedores", true);
    await page.goto(BASE + "/integrations"); await shot("09-integracoes", true);
    await page.goto(BASE + "/calendar"); await shot("10-calendario");
  } catch (e) { console.log("ERRO", e instanceof Error ? e.message.slice(0, 300) : e); }
  await b.close(); try { process.kill(-srv.pid!); } catch { /* */ } await S.close();
}
main();
