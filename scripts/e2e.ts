// E2E via navegador real. Google/OpenAI/Anthropic são STUBS LOCAIS (tests/stubs.ts); FFmpeg, espeak-ng, banco e Next.js são reais.
import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { startStubs } from "../tests/stubs";
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { chromium } = require("playwright");

const PORT = 3222, BASE = `http://127.0.0.1:${PORT}`;
const results: [string, boolean, string][] = [];
const check = (name: string, ok: boolean, detail = "") => { results.push([name, ok, detail]); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`); };

async function main() {
  const S = await startStubs(); const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "e2e-"));
  const env = { ...process.env, VIDEO_POLL_MS: "50", OWNER_EMAIL: "owner@e2e.test", PORT: String(PORT), APP_SECRET: "e".repeat(40), APP_URL: BASE, DB_FILE: path.join(tmp, "e.db"), MEDIA_DIR: path.join(tmp, "media"), NODE_ENV: "production",
    GOOGLE_TOKEN_URL: `${S.url}/token`, GOOGLE_REVOKE_URL: `${S.url}/revoke`, GOOGLE_AUTH_URL: `${S.url}/auth`, YT_API_BASE: `${S.url}/yt`, YT_UPLOAD_BASE: `${S.url}/upload`, YT_ANALYTICS_BASE: `${S.url}/analytics`,
    UPLOAD_CHUNK_BYTES: String(256 * 1024), UPLOAD_RETRY_BASE_MS: "5", PROCESS_POLLS: "10", GOOGLE_CLIENT_ID: "", GOOGLE_CLIENT_SECRET: "", ANTHROPIC_API_KEY: "", OPENAI_API_KEY: "" };
  const srv = spawn("node", ["node_modules/next/dist/bin/next", "start", "-p", String(PORT), "-H", "127.0.0.1"], { env, stdio: "pipe", detached: true });
  let slog = ""; srv.stdout.on("data", (d) => (slog += d)); srv.stderr.on("data", (d) => (slog += d));
  for (let i = 0; i < 60; i++) { try { await fetch(BASE + "/login"); break; } catch { await new Promise((r) => setTimeout(r, 500)); } }
  const b = await chromium.launch(); const page = await b.newPage({ viewport: { width: 1280, height: 900 } });
  const errs: string[] = []; page.on("pageerror", (e: Error) => errs.push(e.message));
  const body = async () => (await page.textContent("body")) ?? "";
  try {
    // 1) auth
    await page.goto(BASE + "/register"); await page.fill("[name=email]", "e2e@example.com"); await page.fill("[name=password]", "senhaSegura123"); await page.click("button");
    await page.waitForURL(BASE + "/"); check("1. cadastro + sessão", (await body()).includes("Visão geral"));
    await page.goto(BASE + "/settings/providers"); const t0 = await body();
    check("2. página Provedores de IA mostra 'Não configurado' sem inventar", /Não configurado/.test(t0) && /Nenhum provedor real configurado/.test(t0));
    // 3) credenciais Google
    await page.goto(BASE + "/settings/google"); await page.fill("[name=clientId]", "cid"); await page.fill("[name=clientSecret]", "csecret"); await page.click("button:has-text('Salvar credenciais')");
    await page.waitForSelector("text=Credenciais salvas"); check("3. credenciais Google salvas", true);
    // 4) projeto de canal sem IA
    await page.goto(BASE + "/channels/new"); await page.fill("[name=niche]", "Espaço, astronomia e buracos negros"); await page.click("button:has-text('Criar canal')");
    await page.waitForURL(/channels\/[0-9a-f-]{36}/); const chUrl = page.url().split("?")[0]; const chId = chUrl.split("/").pop()!;
    check("4. projeto criado; identidade pendente (sem IA, nada simulado)", /Identidade pendente/.test(await body()) && /Configurar provedor de IA/.test(await body()));
    check("4b. fluxo oficial de criação de canal: link create_channel e aviso de que a API não cria", (await page.locator("a[href='https://www.youtube.com/create_channel']").count()) === 1 && /não cria canais/.test(await body()));
    // 5) OAuth
    await page.click("button:has-text('Conectar conta Google')"); await page.waitForURL(new RegExp(chUrl + "(\\?|$)"));
    await page.waitForSelector("text=Canal Stub"); const t5 = await body();
    check("5. OAuth: callback, channels.list, canal exibido (nome, ID, inscritos)", /Canal Stub/.test(t5) && /UC_STUB/.test(t5) && /Inscritos: 123/.test(t5) && /Conectado/.test(t5), "stub do Google");
    await page.click("button:has-text('Testar conexão (channels.list)')"); await page.waitForSelector("text=Conexão verificada via channels.list"); check("5b. botão testar conexão faz chamada real", S.calls.filter((c) => c === "GET /yt/channels").length >= 3);
    // 6) vídeo por roteiro com provedores locais (sem nenhuma IA)
    await page.goto(`${BASE}/channels/${chId}/videos/new`);
    const script = "Os buracos negros são regiões do espaço onde a gravidade é tão intensa que nem a luz consegue escapar. Eles se formam quando estrelas muito massivas colapsam no fim da vida. O limite sem retorno é chamado de horizonte de eventos. Estudar esses objetos nos ensina muito sobre o espaço e o tempo.";
    await page.fill("[name=topic]", "Buracos negros em 30 segundos"); await page.fill("[name=script]", script); await page.selectOption("[name=duration]", "30"); await page.selectOption("[name=fps]", "24");
    await page.check("[name=music]"); await page.click("button:has-text('Gerar vídeo completo')");
    await page.waitForURL(/videos\/[0-9a-f-]{36}/); const vUrl = page.url().split("?")[0];
    let rendered = false; for (let i = 0; i < 240 && !rendered; i++) { await page.waitForTimeout(1000); if (await page.locator("video").count()) rendered = true; else if (/Falhou:/.test(await body())) break; if (i % 3 === 0) await page.reload(); }
    check("6. render MP4 real concluído pela interface", rendered, rendered ? "" : (await body()).slice(0, 400));
    const t6 = await body();
    check("6b. validação do MP4 (H.264/AAC/1920×1080/24fps/decodificação/áudio)", /Validação do MP4 \(aprovado\)/.test(t6) && /1920×1080/.test(t6) && /24 fps/.test(t6));
    check("6c. rotulagem honesta dos visuais locais (não-IA)", /Não são imagens nem vídeo gerados por IA/.test(t6));
    const thumbs = await page.locator("img[alt^='Variação']").count(); check("6d. 3 miniaturas geradas", thumbs === 3, String(thumbs));
    const vid = await page.locator("video").getAttribute("src"); const mr = await page.evaluate(async (u: string) => { const r = await fetch(u, { headers: { range: "bytes=0-99" } }); return { status: r.status, ct: r.headers.get("content-type"), len: (await r.arrayBuffer()).byteLength }; }, vid!);
    check("6e. preview com HTTP Range (206) e content-type video/mp4", mr.status === 206 && mr.ct === "video/mp4" && mr.len === 100, `${mr.status} ${mr.ct} ${mr.len}B`);
    check("6f. relatório de conformidade presente e sem garantia", /Relatório de conformidade/.test(t6) && /Nenhum status garante/.test(t6));
    // 7) metadados editáveis + miniatura selecionada
    await page.fill("[name=title]", "Buracos negros: o limite sem retorno"); await page.fill("[name=tags]", "buraco negro, espaço"); await page.click("button:has-text('Salvar metadados')");
    await page.waitForSelector("text=Metadados salvos"); check("7. edição e persistência de metadados", (await page.inputValue("[name=title]")) === "Buracos negros: o limite sem retorno");
    await page.locator("button:has-text('Usar esta')").first().click(); await page.waitForTimeout(800); check("7b. seleção de miniatura", await page.locator("button:has-text('Selecionada')").count() === 1);
    // 8) publicação sem confirmação → erro; com confirmação → agendada
    await page.selectOption("[name=mode]", "schedule"); const when = new Date(Date.now() + 36 * 3600e3); const loc = new Date(when.getTime() - when.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    await page.fill("[name=publishAt]", loc); await page.click("button:has-text('Enviar ao YouTube')");
    await page.waitForSelector("text=Falhou: Publicar no YouTube"); check("8. sem autorização explícita: bloqueado com erro padronizado", /Marque a confirmação explícita/.test(await body()));
    await page.selectOption("[name=mode]", "schedule"); await page.fill("[name=publishAt]", loc); await page.check("[name=confirm]"); await page.click("button:has-text('Enviar ao YouTube')");
    let sched = false; for (let i = 0; i < 90 && !sched; i++) { await page.waitForTimeout(1000); await page.reload(); sched = /estado confirmado pela API: <?b?>?\s*private/.test(await body()) || /estado confirmado pela API:\s*private/.test(await body()); }
    const t8 = await body(); check("8b. upload resumável concluído e estado confirmado pela API (private + publishAt)", sched && /ID no YouTube: VID1/.test(t8) && /agendado para/.test(t8), "stub do YouTube");
    check("8c. metadados enviados ao YouTube (sintético declarado, título editado)", S.state.uploadMeta?.status?.containsSyntheticMedia === true && S.state.uploadMeta?.snippet?.title === "Buracos negros: o limite sem retorno" && S.state.uploadMeta?.status?.privacyStatus === "private" && !!S.state.uploadMeta?.status?.publishAt);
    check("8d. miniatura enviada via thumbnails.set", S.calls.includes("POST /upload/thumbnails/set"));
    // 9) calendário
    await page.goto(BASE + "/calendar"); const t9 = await body(); check("9. calendário lista a publicação agendada com status SCHEDULED", /SCHEDULED/.test(t9) && /Buracos negros/.test(t9));
    const at2 = new Date(when.getTime() + 24 * 3600e3); const loc2 = new Date(at2.getTime() - at2.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    await page.fill("input[name=publishAt]", loc2); await page.click("button:has-text('Reagendar')"); await page.waitForSelector("text=Reagendado");
    check("9b. reagendamento reflete no YouTube (videos.update)", new Date(S.state.videos.VID1.status.publishAt).getTime() === new Date(loc2).getTime() || Math.abs(new Date(S.state.videos.VID1.status.publishAt).getTime() - at2.getTime()) < 60000);
    S.state.videos.VID1.status.privacyStatus = "public"; await page.click("button:has-text('Sincronizar com o YouTube')"); await page.waitForSelector("text=sincronizado");
    check("9c. sincronização atualiza para PUBLISHED conforme YouTube", /PUBLISHED/.test(await body()));
    // 10) IA via provedores (stubs) — fluxo por tema
    await page.goto(BASE + "/settings/providers");
    const forms = page.locator("section:has-text('Provedores de IA (texto)') form").filter({ has: page.locator("[name=provider][value=anthropic]") });
    await forms.first().locator("[name=apiKey]").fill("sk-ant-good"); await forms.first().locator("[name=baseUrl]").fill(S.url); await forms.first().locator("button:has-text('Salvar')").click(); await page.waitForSelector("text=Provedor salvo");
    await page.locator("section:has-text('Provedores de IA (texto)') form").filter({ has: page.locator("[name=provider][value=anthropic]") }).filter({ has: page.locator("button:has-text('Testar conexão')") }).first().locator("button:has-text('Testar conexão')").click(); await page.waitForSelector("text=Conexão OK (anthropic)");
    check("10. provedor Anthropic: salvar chave, testar conexão (stub), status", true);
    const imgForm = page.locator("section:has-text('Imagens') form").filter({ has: page.locator("[name=provider][value=openai]") }).first();
    await imgForm.locator("[name=apiKey]").fill("sk-good"); await imgForm.locator("[name=baseUrl]").fill(S.url); await imgForm.locator("button:has-text('Salvar')").click(); await page.waitForSelector("text=Provedor salvo");
    await page.goto(BASE + "/channels/new"); await page.fill("[name=niche]", "Astronomia para curiosos"); await page.click("button:has-text('Criar canal')"); await page.waitForURL(/channels\/[0-9a-f-]{36}/);
    check("10b. identidade gerada por IA (nome, estratégia, 20 ideias)", /Cosmos Claro/.test(await body()) && /Ideia 20/.test(await body()));
    const ch2 = page.url().split("?")[0].split("/").pop()!;
    await page.click("button:has-text('Gerar logo')"); await page.waitForSelector("text=logo gerado"); check("10c. logo gerado via provedor de imagem (stub)", (await page.locator("img[alt=Logo]").count()) === 1);
    await page.goto(`${BASE}/channels/${ch2}/videos/new`); await page.fill("[name=topic]", "Como se formam os buracos negros"); await page.selectOption("[name=duration]", "30"); await page.selectOption("[name=fps]", "24"); await page.selectOption("[name=aspect]", "9:16");
    await page.click("button:has-text('Gerar vídeo completo')"); await page.waitForURL(/videos\/[0-9a-f-]{36}/);
    let r2 = false; for (let i = 0; i < 240 && !r2; i++) { await page.waitForTimeout(1000); if (await page.locator("video").count()) r2 = true; else if (/Falhou:/.test(await body())) break; if (i % 3 === 0) await page.reload(); }
    const t10 = await body(); check("10d. vídeo por tema: pesquisa→roteiro→cenas→imagens IA→voz→render 1080×1920", r2 && /1080×1920/.test(t10), r2 ? "" : t10.slice(0, 400));
    check("10e. metadados SEO e conformidade com análise por IA", /Buracos Negros Explicados/.test(await page.inputValue("[name=title]")) && /local \+ IA/.test(t10) && /divulgação de IA/.test(t10));
    check("10f. imagens vieram do provedor de IA (stub), não do fallback", S.state.imgCalls >= 2 && !/fundos procedurais locais/.test(t10), `imgCalls=${S.state.imgCalls}`);
    // 10g) vídeo por IA (stub DashScope): configurar na UI e gerar com 2 clipes
    await page.goto(BASE + "/settings/providers");
    const vf = page.locator("section:has-text('Vídeo generativo') form").filter({ has: page.locator("[name=provider][value=dashscope]") }).first();
    await vf.locator("[name=name]").fill("APIPROMAX"); await vf.locator("[name=baseUrl]").fill(S.url + "/ds"); await vf.locator("[name=apiKey]").fill("sk-ds-good"); await vf.locator("button:has-text('Salvar')").click(); await page.waitForSelector("text=Provedor salvo");
    await page.locator("section:has-text('Vídeo generativo') form").filter({ has: page.locator("button:has-text('Testar conexão')") }).first().locator("button:has-text('Testar conexão')").click(); await page.waitForSelector("text=Conexão OK (dashscope)");
    await page.goto(`${BASE}/channels/${ch2}/videos/new`); await page.fill("[name=topic]", "Vídeo com clipes de IA"); await page.selectOption("[name=duration]", "30"); await page.selectOption("[name=fps]", "24"); await page.fill("[name=aiClips]", "2");
    await page.click("button:has-text('Gerar vídeo completo')"); await page.waitForURL(/videos\/[0-9a-f-]{36}/);
    let r3 = false; for (let i = 0; i < 240 && !r3; i++) { await page.waitForTimeout(1000); if (await page.locator("video").count()) r3 = true; else if (/Falhou:/.test(await body())) break; if (i % 3 === 0) await page.reload(); }
    check("10g. vídeo com 2 clipes de IA (DashScope stub): tarefas criadas, clipes baixados, MP4 final válido", r3 && S.state.ds.created === 2, `created=${S.state.ds?.created} ${r3 ? "" : (await body()).slice(0, 300)}`);
    // 10o) personagens, cena com personagem, curso e vídeo "Você sabia?" com personagem
    const refPng = path.join(tmp, "luciano.png"); execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "gradients=s=640x800:seed=11", "-frames:v", "1", refPng]);
    await page.goto(BASE + "/characters"); await page.fill("[name=name]", "Luciano ZEEN"); await page.setInputFiles("[name=image]", refPng); await page.fill("textarea[name=description]", "senhor idoso, barba branca"); await page.fill("[name=wardrobe]", "terno cinza"); await page.check("[name=consent]");
    await page.click("button:has-text('Salvar personagem')"); await page.waitForSelector("text=Personagem salvo");
    check("10o. personagem criado com upload da imagem de referência e consentimento", /Luciano ZEEN/.test(await body()) && (await page.locator("img[alt='Luciano ZEEN']").count()) === 1);
    await page.goto(BASE + "/scene"); await page.selectOption("[name=characterId]", { label: "Luciano ZEEN" }); await page.click("button:has-text('Gerar cena')"); await page.waitForURL(/scene\/[0-9a-f-]{36}/);
    let r4 = false; for (let i = 0; i < 90 && !r4; i++) { await page.waitForTimeout(1000); if (await page.locator("video").count()) r4 = true; else if (/falhou/.test(await body())) break; if (i % 2 === 0) await page.reload(); }
    check("10p. cena com personagem: gerada via provedor (imagem de referência enviada), vídeo e aviso de conteúdo sintético", r4 && S.state.ds.last.hasImg === true && /Conteúdo sintético/.test(await body()), `hasImg=${S.state.ds.last?.hasImg}`);
    await page.goto(BASE + "/courses"); await page.fill("[name=topic]", "Fotografia com celular para iniciantes"); await page.click("button:has-text('Montar estrutura do curso')"); await page.waitForURL(/courses\/[0-9a-f-]{36}/);
    check("10q. curso: módulos e aulas com link para produzir cada aula (nada gerado automaticamente)", /Módulo 1/.test(await body()) && (await page.locator("a:has-text('produzir esta aula')").count()) === 3);
    await page.click("a:has-text('produzir esta aula') >> nth=0"); await page.waitForURL(/videos\/new/);
    check("10r. aula abre o estúdio já com tipo 'Curso' e tema preenchidos", (await page.inputValue("[name=preset]")) === "course" && /Aula 1/.test(await page.inputValue("[name=topic]")));
    await page.selectOption("[name=preset]", "didyouknow"); await page.selectOption("[name=characterId]", { label: "Luciano ZEEN" }); await page.fill("[name=aiClips]", "1"); const before = S.state.ds.created;
    await page.click("button:has-text('Gerar vídeo completo')"); await page.waitForURL(/videos\/[0-9a-f-]{36}/);
    let r5 = false; for (let i = 0; i < 240 && !r5; i++) { await page.waitForTimeout(1000); if (await page.locator("video").count()) r5 = true; else if (/Falhou:/.test(await body())) break; if (i % 3 === 0) await page.reload(); }
    check("10s. vídeo 'Você sabia?' com personagem: clipe com referência + rótulo de IA no metadado", r5 && S.state.ds.created === before + 1 && S.state.ds.last.hasImg === true && /gerados por inteligência artificial/.test(await page.inputValue("textarea[name=description]")), `clips=${S.state.ds.created - before}`);
    // 10t) descobrir canais → remodelar → confirmar → plano no canal → revisão
    await page.goto(BASE + "/discover"); await page.fill("[name=query]", "curiosidades de espaço"); await page.click("button:has-text('Buscar canais')"); await page.waitForURL(/discover\?d=/); await page.waitForSelector("text=Resultados para");
    const td = await body(); check("10t. busca oficial: canais novos listados, antigo excluído, aviso de que monetização não é verificável", /Cosmos Rapido TV/.test(td) && /Fatos do Espaço/.test(td) && !/Canal Antigo/.test(td) && /não confirma monetização/.test(td) && /não informa/.test(td) && /Provável de já ter atingido os requisitos do YPP/.test(td) && /retenção assumida/.test(td), JSON.stringify([/Cosmos Rapido TV/.test(td), /Fatos do Espaço/.test(td), !/Canal Antigo/.test(td), /não confirma monetização/.test(td), /não informa/.test(td)]));
    await page.click("button:has-text('Analisar e remodelar') >> nth=0"); await page.waitForURL(/discover\/[0-9a-f-]{36}/);
    const tr = await body(); check("10u. remodelagem: rascunho com análise, ideia original, plano de 30 dias e aviso de não-garantia", /Ideia remodelada/.test(tr) && /Plano de 30 dias/.test(tr) && /Nenhuma garantia|não garante/.test(tr) && /Verificação anti-cópia/.test(tr) && !/Você sabia\? Buracos negros engolem luz<\/td>/.test(tr));
    await page.click("button:has-text('Confirmar e criar o canal')").catch(() => undefined); // sem marcar a caixa, o formulário não envia
    check("10v. sem a confirmação explícita o canal NÃO é criado", /discover\/[0-9a-f-]{36}/.test(page.url()) && (await page.locator("text=Canal criado a partir deste plano").count()) === 0);
    await page.check("[name=ack]"); await page.click("button:has-text('Confirmar e criar o canal')"); await page.waitForURL(/channels\/[0-9a-f-]{36}/);
    await page.waitForSelector("text=Plano de 30 dias e monetização"); const tch = await body();
    check("10w. canal criado: nome original, plano e cronograma, logo e capa gerados", /Céu de Casa/.test(tch) && !/Cosmos Rapido TV/.test(tch.split("Plano de 30 dias")[0]) && (await page.locator("img[alt=Logo]").count()) === 1);
    await page.click("button:has-text('Analisar desempenho com IA')"); await page.waitForSelector("text=Dados insuficientes");
    check("10x. revisão sem métricas reais: informa falta de dados em vez de inventar", /Sem métricas reais/.test(await body()));
    // 10h) SOCIAL MANAGER: RBAC, painel ADMIN, suspensão e créditos
    await page.goto(BASE + "/admin"); const tc = await body();
    check("10h. cliente é barrado em /admin (redireciona) e não vê link de admin", !/SOCIAL MANAGER\s*ADMIN/.test(tc) && !page.url().includes("/admin") && (await page.locator("text=Abrir ADMIN").count()) === 0 && /STUDIO/.test(tc));
    const octx = await b.newContext({ viewport: { width: 1280, height: 900 } }); const op = await octx.newPage(); const obody = async () => (await op.textContent("body")) ?? "";
    await op.goto(BASE + "/register"); await op.fill("[name=email]", "owner@e2e.test"); await op.fill("[name=password]", "senhaDono12345"); await op.click("button"); await op.waitForURL(BASE + "/");
    check("10i. proprietário vê 'Abrir ADMIN' e acessa o painel com dados reais", (await op.locator("text=Abrir ADMIN").count()) === 1 && (await op.goto(BASE + "/admin"), /SOCIAL MANAGER\s*ADMIN/.test(await obody()) && /Vídeos gerados/.test(await obody()) && /Receita[\s\S]*sem dado/.test(await obody())));
    await op.goto(BASE + "/admin/users"); await op.click("a:has-text('e2e@example.com')"); await op.waitForURL(/admin\/users\/[0-9a-f-]{36}/);
    await op.fill("[name=delta]", "50"); await op.fill("[name=reason]", "bônus E2E"); await op.click("button:has-text('Registrar ajuste')"); await op.waitForSelector("text=Créditos ajustados");
    check("10j. ajuste de créditos auditado aparece no histórico e no saldo", /\+50/.test(await obody()) && /bônus E2E/.test(await obody()) && /Créditos:\s*19\d/.test(await obody()));
    await page.goto(BASE + "/"); check("10k. cliente vê o próprio saldo de créditos", /Créditos:\s*19\d/.test(await body()));
    await op.click("button:has-text('Suspender conta')"); await op.waitForSelector("text=Conta suspensa");
    await page.goto(BASE + "/channels"); check("10l. suspensão derruba a sessão do cliente imediatamente", page.url().includes("/login"));
    await page.fill("[name=email]", "e2e@example.com"); await page.fill("[name=password]", "senhaSegura123"); await page.click("button"); await page.waitForSelector("text=Conta suspensa");
    check("10m. login de conta suspensa é recusado com mensagem clara", /Conta suspensa\. Fale com o administrador/.test(await body()));
    await op.click("button:has-text('Reativar conta')"); await op.waitForSelector("text=Conta reativada");
    await page.fill("[name=email]", "e2e@example.com"); await page.fill("[name=password]", "senhaSegura123"); await page.click("button"); await page.waitForURL(BASE + "/"); check("10n. reativada, o cliente volta a entrar", true);
    await octx.close();
    // 11) desconectar
    { const c8 = await b.newContext(); const p8 = await c8.newPage(); await p8.goto(BASE + "/register"); await p8.fill("[name=email]", "oito@e2e.test"); await p8.fill("[name=password]", "abcd1234"); await p8.click("button"); await p8.waitForURL(BASE + "/"); check("10q. senha de 8 caracteres é aceita no cadastro (mínimo 8)", true);
      await p8.goto(BASE + "/login"); check("10r. campo de login aceita 8 caracteres (minLength=8)", (await p8.getAttribute("[name=password]", "minlength")) === "8"); await c8.close(); }
    await page.goto(chUrl); await page.click("button:has-text('Desconectar')"); await page.waitForSelector("text=Conta desconectada"); check("11. desconectar: revoga e remove vínculo", S.state.revokeCalled === true && /Conectar conta Google/.test(await body()));
    // 12) erros de JS
    check("12. sem erros de JavaScript na interface", errs.length === 0, errs.join(" | "));
  } catch (e) { check("EXCEÇÃO no E2E", false, (e instanceof Error ? e.message : String(e)).slice(0, 600)); console.log((await body().catch(() => "")).slice(0, 800)); console.log("--- server log tail ---\n" + slog.slice(-1500)); }
  await b.close(); try { process.kill(-srv.pid!); } catch { srv.kill(); } await S.close();
  const failed = results.filter((r) => !r[1]).length; console.log(`\n${results.length - failed}/${results.length} verificações E2E passaram`); process.exit(failed ? 1 : 0);
}
main();
