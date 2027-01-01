import { CampaignSheetSchema, toPointer, type Intent, type IntentData, type PatchOp, type Role, type Token } from '../../shared/protocol';
import { canUseSheet } from '../../shared/sheet-access';
import { notAllowed, violation, type SessionContext } from './context';
import { buildToken, placeTokenOps } from './map-tokens';
import { cancelCharacterRoll } from './roll-requests';

type SheetIntent = Extract<Intent, { kind: `sheet.${string}` }>;

function put(ctx: SessionContext, root: 'campaignSheets' | 'storedNpcs', id: string, value: unknown): PatchOp {
  return ctx.current[root] === undefined
    ? { op: 'add', path: toPointer(root), value: { [id]: value } }
    : { op: 'add', path: toPointer(root, id), value };
}

export function storeNpc(ctx: SessionContext, token: Token): PatchOp[] {
  if (!token.monsterId || token.characterId || token.summon) return [];
  // Vínculos com a cena terminam quando a criatura deixa o mapa.
  return [put(ctx, 'storedNpcs', token.id, {
    ...token, mounted: null, concentration: null, spellEffects: [], resized: null, form: null, underwater: false,
  })];
}

function setAccess(ctx: SessionContext, gm: string, data: IntentData<'sheet.access'>): PatchOp[] {
  const { type, id, ownerId, editorIds, readerIds, folder } = data;
  const participants = [ownerId, ...editorIds, ...readerIds];
  if (new Set(participants).size !== participants.length || participants.some(p => !ctx.current.players[p])) {
    throw violation('Escolha participantes distintos da campanha.');
  }
  const controls = [ownerId, ...editorIds];
  if (type === 'npc') {
    const active = ctx.current.tokens[id];
    const npc = active ?? ctx.current.storedNpcs?.[id];
    if (!npc?.monsterId || npc.characterId || npc.summon) throw violation('NPC não encontrado.');
    const ownerIds = ownerId === gm && editorIds.length === 0 ? [] : controls;
    const value = { ...npc, ownerIds, readerIds, name: data.npcName ?? npc.name };
    if (folder) value.folder = folder; else delete value.folder;
    return [{ op: 'replace', path: toPointer(active ? 'tokens' : 'storedNpcs', id), value }];
  }
  const character = type === 'character' ? ctx.current.characters[id] : undefined;
  const sheet = type === 'document' ? ctx.current.campaignSheets?.[id] : character;
  if (!sheet) throw violation('Ficha não encontrada.');
  const value = { ...sheet, ownerId, editorIds, readerIds };
  if (folder) value.folder = folder; else delete value.folder;
  const ops: PatchOp[] = [{ op: 'replace', path: toPointer(character ? 'characters' : 'campaignSheets', id), value }];
  if (character) {
    if (character.ownerId !== ownerId) ops.push(...cancelCharacterRoll(ctx, id));
    for (const token of Object.values(ctx.current.tokens)) {
      if (token.characterId === id) ops.push({ op: 'replace', path: toPointer('tokens', token.id, 'ownerIds'), value: controls });
    }
  }
  return ops;
}

export function campaignSheetOps(ctx: SessionContext, playerId: string, role: Role, intent: SheetIntent): PatchOp[] {
  if (intent.kind === 'sheet.update') {
    const { id, revision, name, notes } = intent.data;
    const sheet = ctx.current.campaignSheets?.[id];
    if (!sheet || (role !== 'gm' && !canUseSheet(sheet, playerId))) throw notAllowed('Sem permissão para editar esta ficha.');
    if (revision !== sheet.revision) throw violation('A ficha mudou. Reabra a edição.');
    return [put(ctx, 'campaignSheets', id, { ...sheet, name, notes, revision: revision + 1 })];
  }
  ctx.requireGm(role);
  switch (intent.kind) {
    case 'sheet.access':
      return setAccess(ctx, playerId, intent.data);
    case 'sheet.copy': {
      const { kind, sourceId } = intent.data;
      if (kind === 'creature') {
        const creature = ctx.deps.creature(sourceId);
        if (!creature) throw violation('Criatura não encontrada.');
        return storeNpc(ctx, buildToken(ctx, {
          mapId: ctx.current.activeMapId ?? ctx.current.campaign.id, position: { x: 0, y: 0 },
          name: creature.name.slice(0, 100), size: creature.size[0] ?? 'medium', monsterId: sourceId,
        }, [], false, null));
      }
      const definition = kind === 'item' ? ctx.deps.item(sourceId) : ctx.deps.spell(sourceId);
      if (!definition) throw violation('Definição não encontrada.');
      const id = ctx.deps.newId();
      const image = Object.values(ctx.current.content ?? {}).find(c => c.kind === kind && c.status === 'published' && c.definition.id === sourceId)?.artwork
        ?? ctx.deps.packageArtwork?.(ctx.current, kind, sourceId)?.image;
      const sheet = CampaignSheetSchema.parse({
        id, ownerId: playerId, source: { kind, definition }, name: definition.name.slice(0, 100), notes: '', revision: 1,
        ...(image ? { image } : {}),
      });
      return [put(ctx, 'campaignSheets', id, sheet)];
    }
    case 'sheet.place': {
      const { id, mapId, position } = intent.data;
      const npc = ctx.current.storedNpcs?.[id];
      if (!npc?.monsterId || ctx.current.tokens[id] || !ctx.deps.monsterExists(npc.monsterId)) throw violation('NPC indisponível.');
      return [...placeTokenOps(ctx, { ...npc, mapId, position }), { op: 'remove', path: toPointer('storedNpcs', id) }];
    }
    case 'sheet.remove': {
      const { id } = intent.data;
      if (ctx.current.campaignSheets?.[id]) return [{ op: 'remove', path: toPointer('campaignSheets', id) }];
      if (ctx.current.storedNpcs?.[id]) {
        const ops: PatchOp[] = [{ op: 'remove', path: toPointer('storedNpcs', id) }];
        for (const record of Object.values(ctx.current.content ?? {})) {
          if (record.npcId === id) ops.push({ op: 'remove', path: toPointer('content', record.id) });
        }
        return ops;
      }
      throw violation('Ficha não encontrada.');
    }
  }
}
