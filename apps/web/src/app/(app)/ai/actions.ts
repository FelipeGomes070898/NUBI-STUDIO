'use server';
import type { AIModality, AITask } from '@social-manager/db';
import { run } from '@/lib/action';
import { requirePermission, requireSession } from '@/lib/auth';
import { setApiMode, setProviderPlatform } from '@/server/ai/apimode';
import { bool, oneOf, str } from '@/lib/form';
import {
  applyRecommendedDefaults, createProvider, deleteProvider, rotateProviderKey, saveTaskPreference, setPrimaryProvider, setProviderActive, syncProviderModels, testProvider, updateModel,
} from '@/server/ai/providers';
import { PRESETS } from '@/server/ai/presets';
import { UserError, userMessage } from '@/server/errors';
import type { ModelPricing } from '@/server/ai/types';

const MODALITIES: AIModality[] = ['TEXT', 'IMAGE', 'VIDEO', 'AUDIO'];
const TASKS: AITask[] = ['SCRIPT', 'SCRIPT_REVISION', 'CAPTION', 'IMAGE', 'VIDEO', 'NARRATION'];

export async function createProviderAction(fd: FormData) {
  await run('/ai', async (ws) => {
    await createProvider({ workspaceId: ws, name: str(fd, 'name'), kind: oneOf(fd, 'kind', ['UNIFIED', 'DIRECT'] as const, 'Tipo'), adapter: oneOf(fd, 'adapter', ['OPENAI_COMPATIBLE', 'GOOGLE_GEMINI', 'ANTHROPIC'] as const, 'Protocolo'), baseUrl: str(fd, 'baseUrl'), apiKey: str(fd, 'apiKey') });
    return 'Provedor cadastrado. Teste a conexão e sincronize os modelos.';
  });
}

/** Cadastro rápido (Claude, Veo 3, Grok, ChatGPT): só pede a chave, já testa e importa os modelos. */
export async function createPresetAction(fd: FormData) {
  await run('/ai', async (ws) => {
    const preset = PRESETS.find((p) => p.id === str(fd, 'preset'));
    if (!preset) throw new UserError('Provedor desconhecido.');
    const { id } = await createProvider({ workspaceId: ws, name: preset.name, kind: 'DIRECT', adapter: preset.adapter, baseUrl: preset.baseUrl, apiKey: str(fd, 'apiKey') });
    try {
      const r = await syncProviderModels(ws, id);
      return `${preset.name} conectado: ${r.total} modelos importados e os recomendados já ficaram configurados e ativos, com preço de referência (confira o preço na página do provedor). Ajuste em "3. Modelos ativos" se quiser.`;
    } catch (e) {
      return `${preset.name} cadastrado, mas não consegui importar os modelos agora (${userMessage(e)}). Use "Testar conexão" e "Sincronizar modelos".`;
    }
  });
}

export async function testProviderAction(fd: FormData) {
  await run('/ai', async (ws) => {
    const r = await testProvider(ws, str(fd, 'entityId'));
    if (!r.ok) throw new UserError(`Conexão falhou: ${r.error}`);
    return `Conexão OK (${r.latencyMs} ms).`;
  });
}

export async function syncModelsAction(fd: FormData) {
  await run('/ai', async (ws) => {
    const r = await syncProviderModels(ws, str(fd, 'entityId'));
    return `${r.total} modelos no catálogo: ${r.created} novos (desativados até você habilitar), ${r.updated} já existentes.`;
  });
}

export async function applyDefaultsAction(fd: FormData) {
  await run('/ai', async (ws) => {
    const r = await applyRecommendedDefaults(ws, str(fd, 'entityId'));
    return r.configured ? `Configuração recomendada aplicada: ${r.configured} modelo(s) ajustados, ${r.activated} ativado(s) agora. Preços são de referência: confira na página do provedor.` : 'Nenhum modelo conhecido neste provedor. Use "Sincronizar modelos" primeiro.';
  });
}

export async function toggleProviderAction(fd: FormData) {
  await run('/ai', async (ws) => {
    await setProviderActive(ws, str(fd, 'entityId'), bool(fd, 'active'));
    return 'Provedor atualizado.';
  });
}

export async function primaryProviderAction(fd: FormData) {
  await run('/ai', async (ws) => {
    await setPrimaryProvider(ws, str(fd, 'entityId'));
    return 'Provedor principal definido.';
  });
}

export async function rotateKeyAction(fd: FormData) {
  await run('/ai', async (ws) => {
    await rotateProviderKey(ws, str(fd, 'entityId'), str(fd, 'apiKey'));
    return 'Chave substituída. Teste a conexão.';
  });
}

export async function deleteProviderAction(fd: FormData) {
  await run('/ai', async (ws) => {
    await deleteProvider(ws, str(fd, 'entityId'));
    return 'Provedor excluído.';
  });
}

const num = (fd: FormData, k: string): number | undefined => {
  const raw = str(fd, k).replace(',', '.');
  if (!raw) return undefined;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) throw new UserError('Preços devem ser números maiores ou iguais a zero.');
  return n;
};

export async function saveModelAction(fd: FormData) {
  const back = `/ai${str(fd, 'q') ? `?q=${encodeURIComponent(str(fd, 'q'))}` : ''}`;
  await run(back, async (ws) => {
    const modalities = fd.getAll('modalities').map(String).filter((m): m is AIModality => (MODALITIES as string[]).includes(m));
    const pricing: ModelPricing = {};
    for (const k of ['inputPerMTok', 'outputPerMTok', 'perImage', 'perSecond', 'perMChar', 'perRequest'] as const) {
      const v = num(fd, k);
      if (v !== undefined) pricing[k] = v;
    }
    await updateModel(ws, str(fd, 'entityId'), { isActive: bool(fd, 'isActive'), modalities, pricing: Object.keys(pricing).length ? pricing : null });
    return 'Modelo salvo.';
  });
}

export async function activateModelAction(fd: FormData) {
  const back = `/ai${str(fd, 'q') ? `?q=${encodeURIComponent(str(fd, 'q'))}` : ''}`;
  await run(back, async (ws) => {
    await updateModel(ws, str(fd, 'entityId'), { isActive: true });
    return 'Modelo ativado. Informe o preço dele para o controle de custos.';
  });
}

export async function savePreferenceAction(fd: FormData) {
  await run('/ai', async (ws) => {
    await saveTaskPreference(ws, {
      task: oneOf(fd, 'task', TASKS, 'Tarefa'),
      mode: oneOf(fd, 'mode', ['AUTO', 'MANUAL'] as const, 'Modo'),
      modelId: str(fd, 'modelId') || null,
      fallbackModelIds: fd.getAll('fallbackModelIds').map(String).filter(Boolean),
    });
    return 'Preferência da tarefa salva.';
  });
}

export async function setApiModeAction(fd: FormData) {
  const me = await requireSession();
  await run('/ai', async (ws) => {
    await setApiMode(me, ws, str(fd, 'mode'));
    return str(fd, 'mode') === 'BYOK' ? 'Agora você usa as suas chaves. O custo é cobrado direto pelo provedor.' : 'Agora você usa as APIs da plataforma. O uso consome créditos do seu plano.';
  });
}

export async function setPlatformAction(fd: FormData) {
  const me = await requirePermission('providers.platform');
  await run('/ai', async (ws) => {
    const on = str(fd, 'platform') === 'true';
    await setProviderPlatform(me, ws, str(fd, 'entityId'), on);
    return on ? 'Provedor liberado para os clientes (eles não veem a chave).' : 'Provedor retirado da plataforma.';
  });
}
