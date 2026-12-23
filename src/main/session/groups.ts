import { MAX_PARTY_GROUPS, toPointer, type Intent, type PatchOp, type PartyGroup, type Role } from '../../shared/protocol';
import { transferItem, transferCoins, validateTransferredInventory } from './inventory-transfer';
import { type SessionContext, violation, notAllowed } from './context';
import { startRest } from './rest';
import { postChecks } from './roll-advantage';
import { rollFromSheet } from './attacks';

type GroupIntent = Extract<Intent, { kind: 'group.create' | 'group.update' | 'group.remove' | 'group.transfer' | 'group.coins' | 'group.rest' | 'group.roll' }>;

export function mutateGroup(ctx: SessionContext, playerId: string, role: Role, intent: GroupIntent): PatchOp[] {
  if (role !== 'gm') throw notAllowed('Somente o mestre organiza grupos e estoque coletivo');
  const groups = ctx.current.groups ?? {};
  const membersExist = (ids: readonly string[]) => {
    if (ids.some((id) => !ctx.current.characters[id])) throw violation('Personagem não encontrado');
  };
  if (intent.kind === 'group.create') {
    if (Object.keys(groups).length >= MAX_PARTY_GROUPS) throw violation('Limite de grupos atingido');
    membersExist(intent.data.memberIds);
    const group: PartyGroup = { ...intent.data, id: ctx.deps.newId(), revision: 1,
      inventory: { items: [], currency: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 } } };
    return [{ op: 'add', path: '/groups', value: { ...groups, [group.id]: group } }];
  }
  const group = groups[intent.data.groupId];
  if (!group) throw violation('Grupo não encontrado');
  if (group.revision !== intent.data.expectedRevision) throw violation('Grupo alterado; revise a versão atual');
  const path = toPointer('groups', group.id);
  if (intent.kind === 'group.update') {
    const { name, description, memberIds } = intent.data;
    membersExist(memberIds);
    return [{ op: 'replace', path, value: { ...group, name, description, memberIds, revision: group.revision + 1 } }];
  }
  if (intent.kind === 'group.remove') {
    if (group.inventory.items.length || Object.values(group.inventory.currency).some((n) => n > 0)) throw violation('Distribua o estoque e o tesouro antes de excluir o grupo');
    return [{ op: 'remove', path }];
  }
  if (intent.kind === 'group.rest') {
    if (!group.memberIds.length) throw violation('Grupo sem membros');
    return startRest(ctx, playerId, { kind: intent.data.kind, characterIds: group.memberIds });
  }
  if (intent.kind === 'group.roll') {
    const { memberIds, target, mode, visibility } = intent.data;
    if (!memberIds.length || new Set(memberIds).size !== memberIds.length ||
        memberIds.some(id => !group.memberIds.includes(id))) throw violation('Seleção de membros inválida');
    // Validate every participant before consuming any dice or creating chat entries.
    for (const id of memberIds) ctx.sheetOf(playerId, role, id);
    return postChecks(ctx, memberIds.map(characterId => rollFromSheet(ctx, playerId, role, {
      characterId, target, visibility,
      ...(mode === 'advantage' ? { advantage: true } : mode === 'disadvantage' ? { disadvantage: true } : {}),
    })));
  }
  const data = intent.data;
  const character = ctx.current.characters[data.characterId];
  if (!character || !group.memberIds.includes(character.id)) throw violation('Personagem não pertence ao grupo');
  if (ctx.current.combat || character.form) throw violation('Organize o estoque fora do combate e da transformação');
  const groupInventory = structuredClone(group.inventory);
  const characterInventory = structuredClone(character.inventory);
  const source = data.direction === 'deposit' ? characterInventory : groupInventory;
  const target = data.direction === 'deposit' ? groupInventory : characterInventory;
  if (intent.kind === 'group.transfer') transferItem(ctx, source, target, intent.data);
  else transferCoins(source, target, intent.data);
  validateTransferredInventory(groupInventory);
  validateTransferredInventory(characterInventory);
  return [
    { op: 'replace', path, value: { ...group, inventory: groupInventory, revision: group.revision + 1 } },
    { op: 'replace', path: toPointer('characters', character.id, 'inventory'), value: characterInventory },
  ];
}
