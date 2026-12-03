/** Provedor novo já vem configurado (modalidade, preço de referência, ativos); botão "aplicar recomendada" não pisa no que você mudou. */
import { randomBytes } from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const url = process.env.TEST_DATABASE_URL;
const d = url ? describe : describe.skip;

d('configuração recomendada dos modelos (Postgres real)', () => {
  let server: http.Server;
  let base = '';
  let db: typeof import('@social-manager/db');
  let prov: typeof import('./providers');
  const ws = 'ws_default';

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    process.env.ENCRYPTION_KEY = randomBytes(32).toString('base64');
    db = await import('@social-manager/db');
    prov = await import('./providers');
    server = http.createServer((req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ models: [
        { name: 'models/veo-3.0-generate-001', displayName: 'Veo 3', supportedGenerationMethods: ['predictLongRunning'] },
        { name: 'models/gemini-2.5-flash-image', displayName: 'Gemini Image', supportedGenerationMethods: ['generateContent'] },
        { name: 'models/gemini-3.1-flash-lite-preview', displayName: 'Flash Lite', supportedGenerationMethods: ['generateContent'] },
        { name: 'models/gemini-2.5-pro', displayName: 'Gemini Pro', supportedGenerationMethods: ['generateContent'] },
        { name: 'models/gemma-3', displayName: 'Gemma', supportedGenerationMethods: ['generateContent'] },
      ] }));
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(async () => { server?.close(); await db?.prisma.$disconnect(); });
  beforeEach(async () => {
    await db.prisma.$executeRawUnsafe(`TRUNCATE "Workspace" CASCADE`);
    await db.prisma.workspace.create({ data: { id: ws, name: 't', wallet: { create: {} } } });
  });

  const model = (providerId: string, id: string) => db.prisma.aIModel.findFirstOrThrow({ where: { providerId, providerModelId: id } });

  it('ao importar: modelos conhecidos vêm com modalidade, preço de referência e ativos; os caros e os desconhecidos ficam desativados', async () => {
    const { id } = await prov.createProvider({ workspaceId: ws, name: 'Google', kind: 'DIRECT', adapter: 'GOOGLE_GEMINI', baseUrl: base, apiKey: 'AIza-defaults-1' });
    await prov.syncProviderModels(ws, id);
    expect(await model(id, 'veo-3.0-generate-001')).toMatchObject({ isActive: true, modalities: ['VIDEO'], pricing: { perSecond: 0.75 }, pricingSource: 'PRESET' });
    expect(await model(id, 'gemini-2.5-flash-image')).toMatchObject({ isActive: true, modalities: ['IMAGE'], pricing: { perImage: 0.039 } });
    expect(await model(id, 'gemini-3.1-flash-lite-preview')).toMatchObject({ isActive: true, modalities: ['TEXT'] });
    expect(await model(id, 'gemini-2.5-pro')).toMatchObject({ isActive: false, pricingSource: 'PRESET' });
    expect(await model(id, 'gemma-3')).toMatchObject({ isActive: false, pricing: null, pricingSource: null });
  });

  it('aplicar a recomendada nos modelos antigos: corrige modalidade, ativa e põe preço só onde faltava; preço manual e escolhas do usuário ficam', async () => {
    const { id } = await prov.createProvider({ workspaceId: ws, name: 'Google', kind: 'DIRECT', adapter: 'GOOGLE_GEMINI', baseUrl: base, apiKey: 'AIza-defaults-1' });
    await prov.syncProviderModels(ws, id);
    const lite = await model(id, 'gemini-3.1-flash-lite-preview');
    const veo = await model(id, 'veo-3.0-generate-001');
    await prov.updateModel(ws, lite.id, { isActive: false, modalities: ['TEXT', 'IMAGE', 'VIDEO'], pricing: null }); // como estava antes: marcado errado e sem preço
    await db.prisma.aIModel.update({ where: { id: lite.id }, data: { pricing: db.Prisma.DbNull, pricingSource: null } });
    await prov.updateModel(ws, veo.id, { pricing: { perSecond: 0.9 } }); // preço manual
    const r = await prov.applyRecommendedDefaults(ws, id);
    expect(r.configured).toBe(4);
    expect(await model(id, 'gemini-3.1-flash-lite-preview')).toMatchObject({ isActive: true, modalities: ['TEXT'], pricing: { inputPerMTok: 0.1 }, pricingSource: 'PRESET' });
    expect(await model(id, 'veo-3.0-generate-001')).toMatchObject({ pricing: { perSecond: 0.9 }, pricingSource: 'MANUAL' });
    await expect(prov.applyRecommendedDefaults(ws, 'nao-existe')).rejects.toThrow(/não encontrado/);
  });

  it('custo pré-configurado: modelo conhecido sem preço ganha o de referência sozinho; preço apagado de propósito e modelo desconhecido ficam sem', async () => {
    const { id } = await prov.createProvider({ workspaceId: ws, name: 'Google', kind: 'DIRECT', adapter: 'GOOGLE_GEMINI', baseUrl: base, apiKey: 'AIza-defaults-1' });
    await prov.syncProviderModels(ws, id);
    const lite = await model(id, 'gemini-3.1-flash-lite-preview');
    const veo = await model(id, 'veo-3.0-generate-001');
    await db.prisma.aIModel.update({ where: { id: lite.id }, data: { pricing: db.Prisma.DbNull, pricingSource: null } }); // importado antes, sem preço
    await prov.updateModel(ws, veo.id, { pricing: null }); // o usuário apagou de propósito
    expect(await prov.ensureReferencePrices(ws)).toBe(1);
    expect(await model(id, 'gemini-3.1-flash-lite-preview')).toMatchObject({ pricing: { inputPerMTok: 0.1 }, pricingSource: 'PRESET' });
    expect(await model(id, 'veo-3.0-generate-001')).toMatchObject({ pricing: null, pricingSource: 'CLEARED' });
    expect(await model(id, 'gemma-3')).toMatchObject({ pricing: null });
    expect(await prov.ensureReferencePrices(ws)).toBe(0); // idempotente
  });
});
