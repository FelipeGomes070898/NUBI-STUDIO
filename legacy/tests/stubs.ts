import http from "node:http";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/** Stubs LOCAIS que imitam os protocolos de Google OAuth/YouTube e OpenAI/Anthropic. NÃO são os serviços reais. */
export type Ctl = { port: number; url: string; close: () => Promise<void>; state: Record<string, any>; calls: string[] };

export async function startStubs(): Promise<Ctl> {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "stub-"));
  const png = path.join(tmp, "i.png"), mp3 = path.join(tmp, "a.mp3"), clipMp4 = path.join(tmp, "clip.mp4");
  execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "gradients=s=1536x1024:c0=0x203060:c1=0x802060:seed=3", "-frames:v", "1", png]);
  execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "sine=f=220:d=2", "-c:a", "libmp3lame", mp3]);
  execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "testsrc=s=640x360:r=24:d=3", "-pix_fmt", "yuv420p", "-c:v", "libx264", clipMp4]); // clipe real de 3 s (conteúdo de teste)
  const S_URL = () => `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const calls: string[] = [];
  const state: Record<string, any> = { tokens: new Set(["AT1"]), refreshCount: 0, revoked: false, sessions: {} as Record<string, { received: number; total: number; meta: any }>, failOnce: false, failed: false,
    forcePrivate: false, noChannel: false, thumbForbidden: false, processedAfter: 2, polls: 0, videos: {} as Record<string, any>, channelPut: null, bannerUrl: null, expireFirstToken: false, llmCalls: 0, uploadMeta: null, rejectToken: false };
  let nid = 0;
  const server = http.createServer(async (req, res) => {
    const u = new URL(req.url ?? "/", "http://x"); const p = u.pathname; calls.push(`${req.method} ${p}`);
    const chunks: Buffer[] = []; for await (const c of req) chunks.push(c as Buffer); const raw = Buffer.concat(chunks);
    const json = (code: number, body: unknown, h: Record<string, string> = {}) => { res.writeHead(code, { "content-type": "application/json", ...h }); res.end(JSON.stringify(body)); };
    const bearer = (req.headers.authorization ?? "").replace("Bearer ", "");
    const authed = () => { if (state.rejectToken || !state.tokens.has(bearer)) { json(401, { error: { code: 401, message: "Invalid Credentials" } }); return false; } return true; };
    // ---- OAuth
    if (p === "/auth") { const r = u.searchParams.get("redirect_uri")!; res.writeHead(302, { location: `${r}?code=GOODCODE&state=${u.searchParams.get("state")}` }); return res.end(); }
    if (p === "/token") {
      const f = new URLSearchParams(raw.toString());
      if (f.get("client_id") !== "cid" || f.get("client_secret") !== "csecret") return json(401, { error: "invalid_client" });
      if (f.get("grant_type") === "authorization_code") return f.get("code") === "GOODCODE" ? (state.tokens.add("AT1"), json(200, { access_token: "AT1", refresh_token: state.noRefresh ? undefined : "RT1", expires_in: 3600, scope: "youtube youtube.upload" })) : json(400, { error: "invalid_grant" });
      if (f.get("grant_type") === "refresh_token") { if (state.revoked || f.get("refresh_token") !== "RT1") return json(400, { error: "invalid_grant", error_description: "Token has been expired or revoked." }); const t = `AT-r${++state.refreshCount}`; state.tokens.add(t); return json(200, { access_token: t, expires_in: 3600 }); }
    }
    if (p === "/revoke") { state.revokeCalled = true; return json(200, {}); }
    // ---- Descoberta de canais (search/channels por id/playlistItems/videos de teste)
    if (p === "/yt/search" && req.method === "GET") {
      if (!authed()) return; state.searchCalls = (state.searchCalls ?? 0) + 1; state.lastSearch = Object.fromEntries(u.searchParams);
      return json(200, { items: ["C_NEW1", "C_NEW2", "C_OLD", "C_SIM"].map((id) => ({ id: { channelId: id } })) });
    }
    if (p === "/yt/channels" && req.method === "GET" && u.searchParams.get("id")) {
      if (!authed()) return; const day = 864e5; state.channelsById = (state.channelsById ?? 0) + 1;
      const mk = (id: string, title: string, ageDays: number, subs: string | null, views: string, vids: string) => ({ id, snippet: { title, description: "descrição pública", publishedAt: new Date(Date.now() - ageDays * day).toISOString(), country: "BR" },
        statistics: { subscriberCount: subs ?? "0", hiddenSubscriberCount: subs == null, viewCount: views, videoCount: vids }, contentDetails: { relatedPlaylists: { uploads: "UP_" + id } } });
      const all: Record<string, any> = { C_NEW1: mk("C_NEW1", "Cosmos Rapido TV", 10, "1500", "250000", "12"), C_NEW2: mk("C_NEW2", "Fatos do Espaço", 5, null, "9000", "4"), C_OLD: mk("C_OLD", "Canal Antigo", 200, "90000", "9000000", "300"), C_SIM: mk("C_SIM", "Universo Curioso", 400, "30000", "2000000", "150") };
      return json(200, { items: u.searchParams.get("id")!.split(",").filter((i) => all[i]).map((i) => all[i]) });
    }
    if (p === "/yt/playlistItems" && req.method === "GET" && (u.searchParams.get("playlistId") ?? "").startsWith("UP_")) { if (!authed()) return; const c = (u.searchParams.get("playlistId") ?? "").replace("UP_", ""); return json(200, { items: [1, 2, 3].map((n) => ({ contentDetails: { videoId: `V_${c}_${n}` } })) }); }
    if (p === "/yt/videos" && req.method === "GET" && (u.searchParams.get("id") ?? "").startsWith("V_")) {
      if (!authed()) return; const titles: Record<number, [string, string, number]> = { 1: ["Você sabia? Buracos negros engolem luz", "PT0M45S", 90000], 2: ["Planetas que chovem diamantes", "PT8M10S", 40000], 3: ["O que existe fora do universo?", "PT0M30S", 15000] };
      return json(200, { items: u.searchParams.get("id")!.split(",").map((id) => { const n = Number(id.split("_").pop()); const t = titles[n]; return { id, snippet: { title: t[0] }, statistics: { viewCount: String(t[2]) }, contentDetails: { duration: t[1] } }; }) });
    }
    // ---- YouTube
    if (p === "/yt/channels" && req.method === "GET") {
      if (state.expireFirstToken && bearer === "AT1") { state.expireFirstToken = false; state.tokens.delete("AT1"); }
      if (!authed()) return;
      if (state.noChannel) return json(200, { items: [] });
      return json(200, { items: [{ id: "UC_STUB", snippet: { title: "Canal Stub", thumbnails: { high: { url: "https://example.invalid/t.jpg" } } }, statistics: { subscriberCount: "123", hiddenSubscriberCount: false, viewCount: "4567", videoCount: "3" },
        contentDetails: { relatedPlaylists: { uploads: "UU_STUB" } }, brandingSettings: { channel: { title: "Canal Stub" }, image: {} } }] });
    }
    if (p === "/yt/channels" && req.method === "PUT") { if (!authed()) return; state.channelPut = JSON.parse(raw.toString()); return json(200, {}); }
    if (p === "/yt/playlistItems") { if (!authed()) return; return json(200, { items: [{ contentDetails: { videoPublishedAt: new Date().toISOString() } }] }); }
    if (p === "/analytics/reports") { if (!authed()) return; return json(200, { rows: [[120000]] }); }
    if (p === "/upload/channelBanners/insert") { if (!authed()) return; state.bannerUrl = "https://example.invalid/banner"; return json(200, { url: state.bannerUrl }); }
    if (p === "/upload/videos" && req.method === "POST") {
      if (!authed()) return; const id = `S${++nid}`; const meta = JSON.parse(raw.toString()); state.uploadMeta = meta;
      state.sessions[id] = { received: 0, total: Number(req.headers["x-upload-content-length"]), meta };
      return json(200, {}, { location: `http://${req.headers.host}/session/${id}` });
    }
    if (p.startsWith("/session/")) {
      if (!authed()) return; const s = state.sessions[p.split("/")[2]]; if (!s) return json(404, {});
      const cr = String(req.headers["content-range"] ?? ""); const star = cr.match(/^bytes \*\/(\d+)$/);
      if (star) return s.received >= s.total ? (state.videos.VID1 = state.videos.VID1 ?? mkVideo(s), json(200, { id: "VID1" })) : json(308, {}, s.received ? { range: `bytes=0-${s.received - 1}` } : {});
      const m = cr.match(/^bytes (\d+)-(\d+)\/(\d+)$/); if (!m) return json(400, {});
      const start = Number(m[1]), end = Number(m[2]);
      if (state.failOnce && !state.failed && s.received >= 2 * (Number(process.env.UPLOAD_CHUNK_BYTES) || 1)) { state.failed = true; state.failedAt = s.received; req.socket.destroy(); return; }
      if (start !== s.received) return json(308, {}, s.received ? { range: `bytes=0-${s.received - 1}` } : {});
      s.received = end + 1;
      if (s.received >= s.total) { state.videos.VID1 = mkVideo(s); return json(200, { id: "VID1" }); }
      return json(308, {}, { range: `bytes=0-${end}` });
    }
    if (p === "/upload/thumbnails/set") { if (!authed()) return; if (state.thumbForbidden) return json(403, { error: { code: 403, message: "forbidden: custom thumbnails need verification" } }); state.thumbBytes = raw.length; return json(200, {}); }
    if (p === "/yt/videos" && req.method === "GET") {
      if (!authed()) return; const ids = (u.searchParams.get("id") ?? "").split(",");
      const items = ids.filter((i) => state.videos[i]).map((i) => { const v = state.videos[i]; state.polls++;
        return { id: i, status: { ...v.status, uploadStatus: state.polls > state.processedAfter ? "processed" : "uploaded" }, processingDetails: { processingStatus: state.polls > state.processedAfter ? "succeeded" : "processing" } }; });
      return json(200, { items });
    }
    if (p === "/yt/videos" && req.method === "PUT") { if (!authed()) return; const b = JSON.parse(raw.toString()); if (!state.videos[b.id]) return json(404, {}); state.videos[b.id].status = { ...state.videos[b.id].status, ...b.status }; if (!("publishAt" in b.status)) delete state.videos[b.id].status.publishAt; state.lastUpdate = b; return json(200, {}); }
    // ---- Vídeo por IA (protocolo DashScope assíncrono, como gateways que o repassam)
    if (p.startsWith("/ds/")) {
      state.ds = state.ds ?? { created: 0, polls: 0, ratios: [] as string[], tasks: {} as Record<string, any> };
      if (p === "/ds/files/clip.mp4") { res.writeHead(200, { "content-type": "video/mp4" }); return res.end(fs.readFileSync(clipMp4)); }
      if (bearer !== "sk-ds-good") return json(401, { code: "InvalidApiKey", message: "Invalid API-key provided." });
      if (p === "/ds/api/v1/services/aigc/video-generation/video-synthesis" && req.method === "POST") {
        if (req.headers["x-dashscope-async"] !== "enable") return json(403, { code: "AccessDenied", message: "current user api does not support synchronous calls" });
        const b = JSON.parse(raw.toString()); state.ds.ratios.push(b.parameters.ratio); state.ds.last = { model: b.model, hasImg: /^data:image\/(png|jpeg);base64,/.test(b.input.img_url ?? ""), prompt: b.input.prompt };
        if (b.parameters.ratio === "9:16") return json(400, { code: "InvalidParameter", message: "ratio must be adaptive" });
        if (state.ds.failPrompt && b.input.prompt.includes(state.ds.failPrompt)) { const id = "TF" + ++state.ds.created; state.ds.tasks[id] = { fail: true }; return json(200, { output: { task_id: id, task_status: "PENDING" } }); }
        const id = "T" + ++state.ds.created; state.ds.tasks[id] = { polls: 0, model: b.model, dur: b.parameters.duration, res: b.parameters.resolution }; return json(200, { output: { task_id: id, task_status: "PENDING" }, request_id: "r" });
      }
      if (p.startsWith("/ds/api/v1/tasks/")) {
        const id = p.split("/").pop()!; const t = state.ds.tasks[id]; if (!t) return json(404, { code: "InvalidParameter", message: "task not found" });
        state.ds.polls++; t.polls++;
        if (t.fail) return json(200, { output: { task_id: id, task_status: "FAILED", code: "DataInspectionFailed", message: "content blocked by moderation" } });
        if (t.polls < 2) return json(200, { output: { task_id: id, task_status: "RUNNING" } });
        return json(200, { output: { task_id: id, task_status: "SUCCEEDED", video_url: `${S_URL()}/ds/files/clip.mp4` }, usage: { video_duration: t.dur } });
      }
    }
    // ---- Gateway de terceiros (imita quirks: sem response_format/size, exige max_tokens)
    if (p.startsWith("/gw/v1/")) {
      const g = p.slice(6); if (bearer !== "sk-gw-good") return json(401, { error: { message: "gateway: invalid token" } });
      state.gw = state.gw ?? { chat: 0, img: 0, tts: 0, rejected: 0 };
      if (g === "/models") return json(200, { data: [{ id: "gemini-2.5-pro" }, { id: "gemini-2.5-flash-image" }, { id: "gemini-tts" }] });
      const b = raw.length ? JSON.parse(raw.toString()) : {};
      if (g === "/chat/completions") { if (b.response_format) { state.gw.rejected++; return json(400, { error: { message: "response_format json_object is unsupported for this model" } }); }
        if (b.max_completion_tokens) return json(400, { error: { message: "unknown parameter max_completion_tokens" } });
        state.gw.chat++; state.gw.model = b.model; return json(200, { choices: [{ message: { content: JSON.stringify(llm(b.messages[1].content, state)) } }], usage: { prompt_tokens: 5, completion_tokens: 7 } }); }
      if (g === "/images/generations") { if (b.size) { state.gw.rejected++; return json(400, { error: { message: "size not supported" } }); } state.gw.img++; return json(200, { data: [{ b64_json: fs.readFileSync(png).toString("base64") }] }); }
      if (g === "/audio/speech") { state.gw.tts++; res.writeHead(200, { "content-type": "audio/mpeg" }); return res.end(fs.readFileSync(mp3)); }
    }
    // ---- IA (OpenAI/Anthropic compatíveis)
    if (p === "/v1/models/gpt-image-1" || p === "/v1/models/tts-1") return bearer === "sk-good" ? json(200, { id: p.split("/").pop() }) : json(401, { error: { message: "Incorrect API key provided" } });
    if (p === "/v1/images/generations") { if (bearer !== "sk-good") return json(401, { error: { message: "bad key" } }); state.imgCalls = (state.imgCalls ?? 0) + 1; return json(200, { data: [{ b64_json: fs.readFileSync(png).toString("base64") }] }); }
    if (p === "/v1/audio/speech") { if (bearer !== "sk-good") return json(401, { error: { message: "bad key" } }); state.ttsCalls = (state.ttsCalls ?? 0) + 1; res.writeHead(200, { "content-type": "audio/mpeg" }); return res.end(fs.readFileSync(mp3)); }
    if (p === "/v1/messages" || p === "/v1/chat/completions") {
      const key = req.headers["x-api-key"] ?? bearer; if (key !== "sk-good" && key !== "sk-ant-good") return json(401, { error: { message: "invalid api key" } });
      state.llmCalls++; const b = JSON.parse(raw.toString()); const prompt: string = p === "/v1/messages" ? b.messages[0].content : b.messages[1].content; const out = llm(prompt, state);
      return p === "/v1/messages" ? json(200, { content: [{ type: "text", text: JSON.stringify(out) }], usage: { input_tokens: 10, output_tokens: 20 } }) : json(200, { choices: [{ message: { content: JSON.stringify(out) } }], usage: { prompt_tokens: 10, completion_tokens: 20 } });
    }
    json(404, { error: `stub: ${req.method} ${p}` });
  });
  function mkVideo(s: { meta: any }) {
    const st = { ...s.meta.status }; if (state.forcePrivate) { st.privacyStatus = "private"; delete st.publishAt; }
    return { status: st };
  }
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as { port: number }).port;
  return { port, url: `http://127.0.0.1:${port}`, state, calls, close: () => new Promise((r) => { server.closeAllConnections(); server.close(() => r()); }) };
}

function llm(prompt: string, state: Record<string, any>): unknown {
  if (prompt.includes("Responda") || prompt === "ping") return { ok: true };
  if (prompt.startsWith("Nicho:")) return { identity: { nameOptions: Array.from({ length: 10 }, (_, i) => `Nome ${i + 1}`), chosenName: "Cosmos Claro", audience: "Curiosos de astronomia", competitors: ["canais de divulgação (hipótese)"], opportunities: ["explicações visuais"],
    description: "Canal sobre o universo.", keywords: ["astronomia", "buraco negro"], visual: { palette: ["#0b1030", "#5b21b6", "#0e7490"], style: "cinematográfico", logoBrief: "emblema", bannerBrief: "galáxia" }, language: "pt-BR" },
    strategy: { cadence: "2 por semana", pillars: ["ciência"], days30: [{ week: 1, focus: "base", videos: ["a"] }], policyNotes: [] }, ideas: Array.from({ length: 20 }, (_, i) => ({ title: `Ideia ${i + 1}`, angle: "ângulo" })) };
  if (prompt.includes("Retorne JSON {facts")) return { facts: [{ claim: "Buracos negros têm horizonte de eventos", source: "NASA" }], hypotheses: ["Informação pode ser preservada"], unverifiedNote: "Fontes sugeridas por IA", angle: "visual" };
  if (prompt.includes("Retorne JSON {whatWorks")) return { whatWorks: ["Ganchos curtos", "Curiosidades de espaço em Shorts"], format: "Shorts de curiosidades", audienceHypothesis: "Curiosos de 16–34", hookPatterns: ["pergunta nos 3 primeiros segundos"], cadenceObserved: "~1 vídeo/dia (hipótese)", risks: ["conteúdo reutilizado"],
    remodel: { concept: "Canal de ciência cotidiana: explica o espaço usando analogias do dia a dia, com narrador original e vinhetas próprias.", niche: "Astronomia explicada com analogias do cotidiano", differentiator: "Analogias domésticas em vez de listas de fatos", nameIdeas: ["Cosmos Rapido", "Céu de Casa", "Espaço na Cozinha"], pillars: ["analogias", "mitos", "missões"], formatRules: ["60–90 s", "sempre uma analogia"], doNotCopy: ["nome", "títulos", "bordões"] } };
  if (prompt.includes("Retorne JSON {positioning")) { state.lastPlanPrompt = prompt; return { positioning: "Astronomia explicada com analogias de casa.", nameOptions: ["Cosmos Rapido TV", "Céu de Casa", "Espaço na Cozinha"], chosenName: "Cosmos Rapido TV", description: "Canal de astronomia do dia a dia.", keywords: ["astronomia", "analogias"],
    brand: { palette: ["#0b1030", "#f59e0b", "#0e7490"], style: "ilustração calorosa", logoBrief: "estrela em xícara", bannerBrief: "cozinha com galáxia" }, cadence: "5 Shorts + 1 longo por semana", themes: ["analogias", "mitos"],
    schedule: [{ day: 1, format: "short", title: "Você sabia? Buracos negros engolem luz", angle: "copiado" }, ...Array.from({ length: 14 }, (_, i) => ({ day: i * 2 + 2, format: (i % 4 === 3 ? "long" : "short") as "long" | "short", title: `Analogia ${i + 1} da cozinha sobre o cosmos ${["alfa", "beta", "gama", "delta", "épsilon", "zeta", "eta", "teta", "iota", "capa", "lambda", "mi", "ni", "csi"][i]}`, angle: "analogia doméstica" }))],
    scriptTemplate: { hook: "pergunta cotidiana", structure: ["gancho", "analogia", "fato", "pergunta final"], cta: "convite a comentar" },
    monetization: { primary: "YPP quando cumprir 1.000 inscritos + 4.000 h (ou 10 mi de views de Shorts em 90 dias)", weeklyGoals: [{ week: 1, goal: "publicar 7 vídeos" }, { week: 2, goal: "testar 2 formatos" }, { week: 3, goal: "dobrar o que retém" }, { week: 4, goal: "avaliar elegibilidade" }], additional: ["afiliados (com divulgação)"], honestNote: "Nenhuma garantia." },
    kpis: [{ metric: "inscritos", target30d: "meta própria", why: "requisito YPP" }], risks: ["conteúdo repetitivo pode ser considerado inautêntico"], checklist: ["2FA", "AdSense"] }; }
  if (prompt.includes("Retorne JSON {verdict")) { state.lastReviewPrompt = prompt; return { verdict: "behind", summary: "Poucos vídeos publicados frente ao cronograma.", wins: ["identidade pronta"], problems: ["cronograma atrasado"], adjustments: ["priorizar Shorts"], nextActions: ["publicar 3 esta semana"] }; }
  if (prompt.includes("Total de aulas")) return { title: "Fotografia com celular", promise: "Aprenda o básico", modules: [{ title: "Fundamentos", lessons: [{ title: "Luz", objective: "Entender a luz" }, { title: "Enquadramento", objective: "Compor a cena" }] }, { title: "Prática", lessons: [{ title: "Retratos", objective: "Fotografar pessoas" }] }] };
  if (prompt.includes("Extensão-alvo")) { state.lastScriptPrompt = prompt; return { script: "O universo é vasto e cheio de mistérios que desafiam a imaginação humana. Cada estrela que vemos no céu é um sol distante, com seus próprios planetas. Os buracos negros são regiões onde a gravidade impede até a luz de escapar. Eles se formam quando estrelas massivas colapsam no fim da vida. O limite sem retorno é chamado de horizonte de eventos. Estudar esses objetos nos ensina sobre o espaço e o tempo.", chapters: ["Intro"] }; }
  if (prompt.includes("Trechos:")) { const n = (prompt.match(/EXATAMENTE (\d+)/) ?? [])[1]; return { scenes: Array.from({ length: Number(n) }, (_, i) => ({ visual: `visual ${i}`, imagePrompt: `cinematic nebula ${i}`, videoPrompt: "slow push", camera: "dolly", animation: "parallax", overlay: i === 1 ? "Horizonte" : "", sfx: "whoosh", transition: "dissolve" })) }; }
  if (prompt.includes("Retorne JSON {title") || prompt.includes("JSON {title,altTitles")) return { title: "Buracos Negros Explicados", altTitles: ["Alt 1"], description: "Descrição do vídeo.", shortDescription: "curta", tags: ["buraco negro", "espaço"], hashtags: ["#espaço"], chapters: [{ t: "0:00", title: "Intro" }], category: "27", playlist: "Espaço", aiDisclosure: "Narração sintética", madeForKids: false, thumbnailText: "BURACOS NEGROS", thumbnailPrompt: "black hole" };
  if (prompt.includes("Políticas de referência")) return { findings: [{ level: "review", area: "divulgação de IA", text: "Divulgar conteúdo sintético." }] };
  return { ok: true };
}
