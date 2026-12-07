/** Integração (Postgres real + gateway falso): modo plataforma x "minhas chaves", custo e isolamento. Requer TEST_DATABASE_URL. */
import { randomBytes } from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const url = process.env.TEST_DATABASE_URL;
const d = url ? describe : describe.skip;
const PW = 'senha-bem-forte-1';

d('provedores da plataforma x minhas chaves (Postgres real)', () => {
  let server: http.Server;
  let gwUrl = '';
  let calls: Array<{ key: string; model?: string }> = [];
  let rateLimited = new Set<string>();
  let models = ['txt-cheap', 'whisper-large-v3', 'canopylabs/orpheus-v1-english', 'llama-guard-4-12b'];

  let db: typeof import('@social-manager/db');
  let jobs: typeof import('./jobs');
  let prov: typeof import('./providers');
  let mode: typeof import('./apimode');
  let ctxm: typeof import('./context');
  let users: typeof import('../users');
  let plans: typeof import('../billing/plans');
  let wallet: typeof import('../billing/wallet');
  let staff: { id: string; email: string; ws: string };
  let cust: { id: string; email: string; ws: string };

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    process.env.ENCRYPTION_KEY = randomBytes(32).toString('base64');
    process.env.STORAGE_DIR = `/tmp/sm-test-storage-${process.pid}`;
    db = await import('@social-manager/db');
    jobs = await import('./jobs');
    prov = await import('./providers');
    mode = await import('./apimode');
    ctxm = await import('./context');
    users = await import('../users');
    plans = await import('../billing/plans');
    wallet = await import('../billing/wallet');
    server = http.createServer((req, res) => {
      let raw = '';
      req.on('data', (c) => (raw += c));
      req.on('end', () => {
        const body = raw ? JSON.parse(raw) : null;
        const key = String(req.headers.authorization ?? '').replace('Bearer ', '');
        calls.push({ key, model: body?.model });
        const json = (o: unknown) => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(o));
        if (req.url === '/v1/models') return json({ data: models.map((id) => ({ id })) });
        if (req.url === '/v1/chat/completions' && rateLimited.has(body.model)) return void res.writeHead(429, { 'content-type': 'application/json' }).end('{"error":{"message":"Rate limit reached"}}');
        if (req.url === '/v1/chat/completions') return json({ id: 'r', choices: [{ message: { content: `eco:${key}` } }], usage: { prompt_tokens: 100, completion_tokens: 50 } });
        res.writeHead(404).end('{}');
      });
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    gwUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
  });
  afterAll(async () => {
    server?.close();
    await db?.prisma.$disconnect();
  });
  beforeEach(async () => {
    calls = [];
    rateLimited = new Set();
    process.env.AI_RETRY_DELAY_MS = '1';
    models = ['txt-cheap', 'whisper-large-v3', 'canopylabs/orpheus-v1-english', 'llama-guard-4-12b'];
    await db.prisma.$executeRawUnsafe(`TRUNCATE "User", "Workspace", "AuditLog" CASCADE`);
    const s = await users.createFirstUser('equipe@exemplo.com', PW, PW);
    const sw = (await db.prisma.user.findUniqueOrThrow({ where: { id: s.id } })).workspaceId!;
    staff = { id: s.id, email: s.email, ws: sw };
    const c = await users.createUser('cliente@exemplo.com', PW, PW, 'USER', staff);
    cust = { id: c.id, email: c.email, ws: c.workspaceId };
  });

  /** Conecta um provedor com a chave dada, ativa o modelo de texto com preço e devolve o id. */
  async function connect(ws: string, name: string, key: string) {
    const { id } = await prov.createProvider({ workspaceId: ws, name, kind: 'UNIFIED', baseUrl: gwUrl, apiKey: key });
    await prov.syncProviderModels(ws, id);
    const m = await db.prisma.aIModel.findFirstOrThrow({ where: { providerId: id, providerModelId: 'txt-cheap' } });
    await prov.updateModel(ws, m.id, { isActive: true, pricing: { inputPerMTok: 1, outputPerMTok: 2 } });
    return id;
  }
  const gen = (ws: string, extra: Record<string, unknown> = {}) => jobs.runAIJob({ workspaceId: ws, task: 'SCRIPT', prompt: 'Crie um roteiro', params: { maxOutputTokens: 500 }, ...extra });

  it('cliente em modo PLATFORM usa o provedor da plataforma: custo real no job, carteira do cliente intocada', async () => {
    const pid = await connect(staff.ws, 'Plataforma', 'sk-platform-key-1');
    await mode.setProviderPlatform(staff, staff.ws, pid, true);
    const id = await gen(cust.ws);
    const job = await db.prisma.aIJob.findUniqueOrThrow({ where: { id } });
    expect(job).toMatchObject({ status: 'SUCCEEDED', platformPaid: true, providerId: pid, workspaceId: cust.ws, outputText: 'eco:sk-platform-key-1' });
    expect(job.actualCost!.toString()).toBe('0.0002'); // custo real registrado para a equipe
    expect((await db.prisma.wallet.findUniqueOrThrow({ where: { workspaceId: cust.ws } })).balance.toString()).toBe('0');
    expect(await db.prisma.usageLedger.count({ where: { workspaceId: cust.ws } })).toBe(0);
    expect(await db.prisma.usageLedger.count({ where: { workspaceId: staff.ws } })).toBe(0); // a carteira da equipe também não é debitada
  });

  it('sem provedor da plataforma liberado, o cliente recebe um aviso claro', async () => {
    await connect(staff.ws, 'Plataforma', 'sk-platform-key-1'); // existe, mas NÃO foi liberado
    await expect(gen(cust.ws)).rejects.toThrow(/plataforma ainda não tem provedores/i);
    expect(calls.filter((c) => c.model)).toHaveLength(0);
  });

  it('no modo PLATFORM o cliente NÃO usa o provedor dele (e nem escolhe o modelo)', async () => {
    const pid = await connect(staff.ws, 'Plataforma', 'sk-platform-key-1');
    await mode.setProviderPlatform(staff, staff.ws, pid, true);
    await connect(cust.ws, 'Minha', 'sk-cliente-key-2');
    const own = await db.prisma.aIModel.findFirstOrThrow({ where: { provider: { workspaceId: cust.ws }, providerModelId: 'txt-cheap' } });
    const id = await gen(cust.ws, { requestedModelId: own.id });
    const job = await db.prisma.aIJob.findUniqueOrThrow({ where: { id } });
    expect(job.providerId).toBe(pid);
    expect(job.selectionMode).toBe('AUTO');
    expect(calls.filter((c) => c.model).map((c) => c.key).filter((k) => k.startsWith('sk-cliente'))).toEqual([]);
  });

  it('modo BYOK: usa a chave do cliente, debita a carteira dele e não toca na plataforma', async () => {
    const pid = await connect(staff.ws, 'Plataforma', 'sk-platform-key-1');
    await mode.setProviderPlatform(staff, staff.ws, pid, true);
    const own = await connect(cust.ws, 'Minha', 'sk-cliente-key-2');
    await mode.setApiMode(cust, cust.ws, 'BYOK');
    await wallet.creditWallet(cust.ws, 5, 'recarga do cliente');
    const id = await gen(cust.ws);
    const job = await db.prisma.aIJob.findUniqueOrThrow({ where: { id } });
    expect(job).toMatchObject({ platformPaid: false, providerId: own, outputText: 'eco:sk-cliente-key-2' });
    expect((await db.prisma.wallet.findUniqueOrThrow({ where: { workspaceId: cust.ws } })).balance.toString()).toBe('4.9998');
    expect(calls.filter((c) => c.model).map((c) => c.key).filter((k) => k.startsWith('sk-platform'))).toEqual([]);
  });

  it('BYOK exige chave própria ativa; voltar para PLATFORM é livre; tudo é auditado', async () => {
    await expect(mode.setApiMode(cust, cust.ws, 'BYOK')).rejects.toThrow(/Cadastre e ative/);
    await expect(mode.setApiMode(cust, cust.ws, 'XPTO')).rejects.toThrow(/inválido/);
    await connect(cust.ws, 'Minha', 'sk-cliente-key-2');
    await mode.setApiMode(cust, cust.ws, 'BYOK');
    await mode.setApiMode(cust, cust.ws, 'PLATFORM');
    expect((await db.prisma.workspace.findUniqueOrThrow({ where: { id: cust.ws } })).apiMode).toBe('PLATFORM');
    expect(await db.prisma.auditLog.count({ where: { action: 'apimode.set' } })).toBe(2);
  });

  it('só a equipe libera provedor para a plataforma, e só provedor ativo', async () => {
    const own = await connect(cust.ws, 'Minha', 'sk-cliente-key-2');
    await expect(mode.setProviderPlatform(cust, cust.ws, own, true)).rejects.toThrow(/Só a equipe/);
    const pid = await connect(staff.ws, 'Plataforma', 'sk-platform-key-1');
    await prov.setProviderActive(staff.ws, pid, false);
    await expect(mode.setProviderPlatform(staff, staff.ws, pid, true)).rejects.toThrow(/Ative o provedor/);
    await prov.setProviderActive(staff.ws, pid, true);
    await mode.setProviderPlatform(staff, staff.ws, pid, true);
    await mode.setProviderPlatform(staff, staff.ws, pid, false);
    expect((await db.prisma.aIProvider.findUniqueOrThrow({ where: { id: pid } })).isPlatform).toBe(false);
    expect(await db.prisma.auditLog.count({ where: { action: { in: ['provider.platform_on', 'provider.platform_off'] } } })).toBe(2);
  });

  it('a equipe sempre usa os próprios provedores (e debita a própria carteira)', async () => {
    await connect(staff.ws, 'Plataforma', 'sk-platform-key-1');
    await wallet.creditWallet(staff.ws, 5, 'recarga');
    const ctx = await ctxm.aiContext(staff.ws);
    expect(ctx).toMatchObject({ mode: 'OWN', platformPaid: false });
    const id = await gen(staff.ws);
    expect((await db.prisma.aIJob.findUniqueOrThrow({ where: { id } })).platformPaid).toBe(false);
    expect(await db.prisma.usageLedger.count({ where: { workspaceId: staff.ws, type: 'DEBIT' } })).toBe(1);
  });

  it('modelo da plataforma sem preço é bloqueado (custo não controlado)', async () => {
    const { id: pid } = await prov.createProvider({ workspaceId: staff.ws, name: 'Plataforma', kind: 'UNIFIED', baseUrl: gwUrl, apiKey: 'sk-platform-key-1' });
    await prov.syncProviderModels(staff.ws, pid);
    const m = await db.prisma.aIModel.findFirstOrThrow({ where: { providerId: pid, providerModelId: 'txt-cheap' } });
    await prov.updateModel(staff.ws, m.id, { isActive: true }); // ativo, SEM preço
    await mode.setProviderPlatform(staff, staff.ws, pid, true);
    await expect(gen(cust.ws)).rejects.toThrow(/não tem preço/);
  });

  it('BYOK: o vídeo não consome créditos nem entra no limite semanal; PLATFORM consome', async () => {
    await connect(cust.ws, 'Minha', 'sk-cliente-key-2');
    const charge = (id: string) => db.prisma.$transaction((tx) => plans.authorizeVideo(tx, { workspaceId: cust.ws, projectId: id, durationSec: 60 }));
    expect((await charge('v1')).charged).toBe(true);
    await mode.setApiMode(cust, cust.ws, 'BYOK');
    for (let i = 0; i < 12; i++) expect(await charge(`b${i}`)).toEqual({ cost: 0, charged: false });
    expect(await db.prisma.creditLedger.count({ where: { workspaceId: cust.ws, ref: { startsWith: 'video:b' } } })).toBe(0);
  });

  it('sincronizar corrige cadastros antigos errados (Orpheus/Whisper como texto) e desativa o que não gera conteúdo', async () => {
    const { id: pid } = await prov.createProvider({ workspaceId: staff.ws, name: 'GW', kind: 'UNIFIED', baseUrl: gwUrl, apiKey: 'sk-platform-key-1' });
    // simula o estado antigo: tudo cadastrado como texto e ativo
    for (const id of models) await db.prisma.aIModel.create({ data: { providerId: pid, providerModelId: id, displayName: id, modalities: ['TEXT'], isActive: true } });
    await prov.syncProviderModels(staff.ws, pid);
    const by = async (id: string) => db.prisma.aIModel.findFirstOrThrow({ where: { providerId: pid, providerModelId: id } });
    expect((await by('txt-cheap')).modalities).toEqual(['TEXT']);
    expect(await by('canopylabs/orpheus-v1-english')).toMatchObject({ modalities: ['AUDIO'], isActive: true });
    expect(await by('whisper-large-v3')).toMatchObject({ modalities: [], isActive: false });
    expect(await by('llama-guard-4-12b')).toMatchObject({ modalities: [], isActive: false });
  });

  it('modelos novos de Groq entram com a modalidade certa (Whisper/guard sem uso, Orpheus como voz) e Orpheus já vem com preço', async () => {
    const { id: pid } = await prov.createProvider({ workspaceId: staff.ws, name: 'Groq', kind: 'DIRECT', baseUrl: gwUrl, apiKey: 'sk-platform-key-1' });
    models = ['openai/gpt-oss-120b', 'whisper-large-v3-turbo', 'canopylabs/orpheus-v1-english', 'llama-guard-4-12b', 'llama-3.3-70b-versatile'];
    await prov.syncProviderModels(staff.ws, pid);
    const all = new Map((await db.prisma.aIModel.findMany({ where: { providerId: pid } })).map((m) => [m.providerModelId, m]));
    expect(all.get('openai/gpt-oss-120b')).toMatchObject({ modalities: ['TEXT'], isActive: true });
    expect(all.get('llama-3.3-70b-versatile')).toMatchObject({ modalities: ['TEXT'], isActive: true });
    expect(all.get('canopylabs/orpheus-v1-english')).toMatchObject({ modalities: ['AUDIO'], isActive: true });
    expect(all.get('whisper-large-v3-turbo')!.modalities).toEqual([]);
    expect(all.get('whisper-large-v3-turbo')!.isActive).toBe(false);
    expect(all.get('llama-guard-4-12b')!.isActive).toBe(false);
  });

  /** Dois modelos de texto ativos com preço (a é o mais barato). */
  async function twoModels(ws: string) {
    models = ['txt-a', 'txt-b'];
    const { id: pid } = await prov.createProvider({ workspaceId: ws, name: 'GW2', kind: 'UNIFIED', baseUrl: gwUrl, apiKey: 'sk-platform-key-1' });
    await prov.syncProviderModels(ws, pid);
    const a = await db.prisma.aIModel.findFirstOrThrow({ where: { providerId: pid, providerModelId: 'txt-a' } });
    const b = await db.prisma.aIModel.findFirstOrThrow({ where: { providerId: pid, providerModelId: 'txt-b' } });
    await prov.updateModel(ws, a.id, { isActive: true, pricing: { inputPerMTok: 1, outputPerMTok: 1 } });
    await prov.updateModel(ws, b.id, { isActive: true, pricing: { inputPerMTok: 2, outputPerMTok: 2 } });
    return { pid, a, b };
  }

  it('troca automática: o provedor recusa por limite (429) → tenta o próximo modelo; só o que deu certo é cobrado', async () => {
    const { a } = await twoModels(staff.ws);
    await wallet.creditWallet(staff.ws, 5, 'recarga');
    rateLimited.add('txt-a');
    const id = await gen(staff.ws);
    const job = await db.prisma.aIJob.findUniqueOrThrow({ where: { id } });
    expect(job).toMatchObject({ status: 'SUCCEEDED', providerModelId: 'txt-b' });
    const all = await db.prisma.aIJob.findMany({ where: { workspaceId: staff.ws }, orderBy: { createdAt: 'asc' } });
    expect(all.map((j) => [j.providerModelId, j.status])).toEqual([['txt-a', 'FAILED'], ['txt-b', 'SUCCEEDED']]);
    expect(all[0]!.errorMessage).toMatch(/429/);
    expect(all[0]!.modelId).toBe(a.id);
    expect(await db.prisma.usageLedger.count({ where: { workspaceId: staff.ws, type: 'DEBIT' } })).toBe(1); // um débito só
    const open = await db.prisma.aIJob.count({ where: { workspaceId: staff.ws, status: { in: ['QUEUED', 'RUNNING'] } } });
    expect(open).toBe(0);
  });

  it('cliente em modo plataforma também troca de modelo, sem tocar na carteira dele', async () => {
    const { pid } = await twoModels(staff.ws);
    await mode.setProviderPlatform(staff, staff.ws, pid, true);
    rateLimited.add('txt-a');
    const id = await gen(cust.ws);
    const job = await db.prisma.aIJob.findUniqueOrThrow({ where: { id } });
    expect(job).toMatchObject({ status: 'SUCCEEDED', providerModelId: 'txt-b', platformPaid: true, workspaceId: cust.ws });
    expect(await db.prisma.usageLedger.count({ where: { workspaceId: cust.ws } })).toBe(0);
  });

  it('modelo escolhido à mão NÃO troca sozinho (falha com o motivo)', async () => {
    const { a } = await twoModels(staff.ws);
    await wallet.creditWallet(staff.ws, 5, 'recarga');
    rateLimited.add('txt-a');
    const id = await gen(staff.ws, { requestedModelId: a.id });
    const job = await db.prisma.aIJob.findUniqueOrThrow({ where: { id } });
    expect(job.status).toBe('FAILED');
    expect(job.errorMessage).toMatch(/429/);
    expect(await db.prisma.aIJob.count({ where: { workspaceId: staff.ws } })).toBe(1);
  });

  it('todos os modelos no limite: devolve a falha com o motivo e não deixa reserva presa', async () => {
    await twoModels(staff.ws);
    await wallet.creditWallet(staff.ws, 5, 'recarga');
    rateLimited.add('txt-a');
    rateLimited.add('txt-b');
    const id = await gen(staff.ws);
    const job = await db.prisma.aIJob.findUniqueOrThrow({ where: { id } });
    expect(job.status).toBe('FAILED');
    expect(await db.prisma.aIJob.count({ where: { workspaceId: staff.ws } })).toBe(2);
    expect(await db.prisma.usageLedger.count({ where: { workspaceId: staff.ws, type: 'DEBIT' } })).toBe(0);
    expect(await db.prisma.aIJob.count({ where: { workspaceId: staff.ws, reservedAmount: { gt: 0 } } })).toBe(0);
  });
});
