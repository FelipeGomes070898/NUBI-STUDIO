import { prisma, Prisma } from '@social-manager/db';
import { assertOwnBlobUrl } from '../blobUrl';
import { UserError } from '../errors';

export const MAX_REFERENCES = 3;

type CharInput = { name: string; description: string; referenceUrls: string[]; age?: string | null };

function clean(input: CharInput) {
  const name = input.name.trim();
  const description = input.description.trim();
  if (!name) throw new UserError('Informe o nome do personagem.');
  if (name.length > 80) throw new UserError('Nome do personagem muito longo (máx. 80).');
  if (description.length < 10) throw new UserError('Descreva o personagem (aparência, roupa, estilo): pelo menos 10 caracteres. É isso que mantém ele igual em todos os vídeos.');
  if (description.length > 2000) throw new UserError('A descrição passa de 2000 caracteres.');
  const urls = [...new Set(input.referenceUrls.map((u) => u.trim()).filter(Boolean))];
  if (urls.length > MAX_REFERENCES) throw new UserError(`No máximo ${MAX_REFERENCES} imagens de referência.`);
  urls.forEach((u) => assertOwnBlobUrl(u, 'imagem do personagem'));
  const age = input.age?.trim().slice(0, 40) || null;
  return { name, description, referenceUrls: urls, age };
}

async function dup<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new UserError('Já existe um personagem com esse nome.');
    throw e;
  }
}

export const createCharacter = (workspaceId: string, input: CharInput) =>
  dup(() => prisma.character.create({ data: { workspaceId, ...clean(input) }, select: { id: true } }));

export async function updateCharacter(workspaceId: string, id: string, input: CharInput) {
  const r = await dup(() => prisma.character.updateMany({ where: { id, workspaceId }, data: clean(input) }));
  if (r.count === 0) throw new UserError('Personagem não encontrado.');
}

/** Os grupos e projetos que usavam o personagem ficam sem personagem (nada é apagado). */
export async function deleteCharacter(workspaceId: string, id: string) {
  const r = await prisma.character.deleteMany({ where: { id, workspaceId } });
  if (r.count === 0) throw new UserError('Personagem não encontrado.');
}

/** Personagem FIXO do grupo: vale para todos os vídeos criados para ele (pode ser trocado na hora). null remove. */
export async function setGroupCharacter(workspaceId: string, groupId: string, characterId: string | null) {
  if (characterId && !(await prisma.character.count({ where: { id: characterId, workspaceId } }))) throw new UserError('Personagem não encontrado.');
  const r = await prisma.accountGroup.updateMany({ where: { id: groupId, workspaceId }, data: { characterId } });
  if (r.count === 0) throw new UserError('Grupo não encontrado.');
}

/** Personagem fixo de UM perfil/canal (tem prioridade sobre o do grupo). null remove. */
export async function setAccountCharacter(workspaceId: string, accountId: string, characterId: string | null) {
  if (characterId && !(await prisma.character.count({ where: { id: characterId, workspaceId } }))) throw new UserError('Personagem não encontrado.');
  const r = await prisma.socialAccount.updateMany({ where: { id: accountId, workspaceId }, data: { characterId } });
  if (r.count === 0) throw new UserError('Perfil/canal não encontrado.');
}

/**
 * Define ONDE o personagem é o fixo: os grupos e os perfis/canais marcados passam a usá-lo; os que o usavam e
 * não foram marcados ficam sem personagem fixo. Nunca mexe em grupo/conta que usa outro personagem sem estar marcado.
 */
export async function setCharacterTargets(workspaceId: string, characterId: string, t: { groupIds: string[]; accountIds: string[] }) {
  if (!(await prisma.character.count({ where: { id: characterId, workspaceId } }))) throw new UserError('Personagem não encontrado.');
  const groupIds = [...new Set(t.groupIds)];
  const accountIds = [...new Set(t.accountIds)];
  const [g, a] = await Promise.all([
    prisma.accountGroup.count({ where: { id: { in: groupIds }, workspaceId } }),
    prisma.socialAccount.count({ where: { id: { in: accountIds }, workspaceId } }),
  ]);
  if (g !== groupIds.length || a !== accountIds.length) throw new UserError('Algum grupo ou perfil escolhido não existe mais. Atualize a página.');
  await prisma.$transaction([
    prisma.accountGroup.updateMany({ where: { workspaceId, characterId, id: { notIn: groupIds } }, data: { characterId: null } }),
    prisma.accountGroup.updateMany({ where: { workspaceId, id: { in: groupIds } }, data: { characterId } }),
    prisma.socialAccount.updateMany({ where: { workspaceId, characterId, id: { notIn: accountIds } }, data: { characterId: null } }),
    prisma.socialAccount.updateMany({ where: { workspaceId, id: { in: accountIds } }, data: { characterId } }),
  ]);
}

/**
 * Qual personagem vale para um vídeo: o escolhido na hora > o do perfil/canal > o do grupo escolhido >
 * o do primeiro grupo do perfil que tenha personagem. Devolve também de onde veio (para a tela explicar).
 */
export async function resolveCharacter(workspaceId: string, o: { accountId?: string | null; groupId?: string | null }): Promise<{ characterId: string | null; from: 'account' | 'group' | 'account-group' | null }> {
  if (o.accountId) {
    const a = await prisma.socialAccount.findFirst({ where: { id: o.accountId, workspaceId }, select: { characterId: true, memberships: { select: { group: { select: { characterId: true } } }, orderBy: { addedAt: 'asc' } } } });
    if (a?.characterId) return { characterId: a.characterId, from: 'account' };
    if (!o.groupId) {
      const viaGroup = a?.memberships.find((m) => m.group.characterId)?.group.characterId;
      if (viaGroup) return { characterId: viaGroup, from: 'account-group' };
    }
  }
  if (o.groupId) {
    const g = await prisma.accountGroup.findFirst({ where: { id: o.groupId, workspaceId }, select: { characterId: true } });
    if (g?.characterId) return { characterId: g.characterId, from: 'group' };
  }
  return { characterId: null, from: null };
}

export const listCharacters = (workspaceId: string) =>
  prisma.character.findMany({ where: { workspaceId }, orderBy: { name: 'asc' }, include: { groups: { select: { id: true, name: true } }, accounts: { select: { id: true, displayName: true, platform: true } }, _count: { select: { projects: true } } } });
