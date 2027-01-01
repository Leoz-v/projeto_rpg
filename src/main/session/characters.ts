import { isDeepStrictEqual } from 'node:util';
import { adjustmentEnabled, isToggleableAdjustment } from '../../shared/adjustment-state';
import { validWizardPreparation, hasActivityUses, chargedItem, NO_DEATH_SAVES, NO_SPELL_SLOTS_SPENT, rollAbilityScores, usesRolledValues } from 'rules-engine';
import { applyPatch, NO_CONDITIONS, type IntentData, type PatchOp, type Role, type SessionCharacter, MAX_ADJUSTMENTS, MAX_INVENTORY_ITEMS, MAX_ITEM_QUANTITY, toPointer } from '../../shared/protocol';
import { type SessionContext, violation, notAllowed, EMPTY_INVENTORY, type InventoryEntry } from './context';
import { cancelCharacterRoll } from './roll-requests';
import { leaveTravel } from './travel';
import { dropInspirationWaits } from './inspiration';
import { recordExploredOps } from './fog';

/** Personagens, inventário e ajustes do mestre (Fase 3). Funções do executor da sessão (`HostSession`), sobre o `SessionContext`. */

function withCharacterExploredOps(ctx: SessionContext, characterId: string, baseOps: PatchOp[]): PatchOp[] {
  if (baseOps.length === 0) return baseOps;
  const mapIds = new Set<string>();
  for (const token of Object.values(ctx.current.tokens)) {
    if (token.characterId !== characterId) continue;
    const map = ctx.current.maps[token.mapId];
    if (map?.fog.autoEnabled && map.fog.rememberExplored) mapIds.add(map.id);
  }
  if (mapIds.size === 0) return baseOps;

  const nextState = applyPatch(ctx.current, baseOps);
  const updatedChar = nextState.characters[characterId];
  const nextTokens = Object.values(nextState.tokens);
  const ops = [...baseOps];
  for (const mapId of mapIds) {
    const map = nextState.maps[mapId];
    if (map) {
      ops.push(...recordExploredOps(ctx, map, nextTokens, updatedChar ? [updatedChar.ownerId, ...(updatedChar.editorIds ?? [])] : undefined, nextState));
    }
  }
  return ops;
}

export function createCharacter(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'character.create'>): PatchOp[] {
  const ownerId = data.ownerId ?? playerId;
  if (ownerId !== playerId) {
    ctx.requireGm(role);
    if (ctx.current.players[ownerId] === undefined) throw violation('Dono do personagem não está na mesa');
  }
  const character: SessionCharacter = { id: ctx.deps.newId(), ownerId, name: data.name, baseScores: null, rolledScores: null, steps: [], inventory: EMPTY_INVENTORY, hp: { damage: 0, temp: 0 }, adjustments: [], conditions: NO_CONDITIONS, deathSaves: NO_DEATH_SAVES, concentration: null, hitDiceSpent: {}, spellSlotsSpent: NO_SPELL_SLOTS_SPENT, resourcesSpent: {}, inspiration: null, marks: {}, heroicInspiration: false, form: null, portrait: null, crafting: [], biography: {}, journal: [] };
  return [{ op: 'add', path: toPointer('characters', character.id), value: character }];
}

/**
 * Troca nome, atributos, passos de construção ou retrato. O Host confere só a
 * estrutura e a origem dos atributos: a construção pode estar incompleta
 * (rascunho), e o motor aponta o que falta na ficha.
 */
export function updateCharacter(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'character.update'>): PatchOp[] {
  const character = ctx.ownCharacter(playerId, role, data.characterId);
  const ops: PatchOp[] = [];
  const set = (field: 'name' | 'baseScores' | 'steps' | 'portrait', value: unknown): void => {
    ops.push({ op: 'replace', path: toPointer('characters', character.id, field), value });
  };
  if (data.name !== undefined) set('name', data.name);
  if (data.baseScores !== undefined) {
    const { method, scores } = data.baseScores;
    if (method === 'manual' && role !== 'gm') throw notAllowed('Só o mestre pode definir atributos à mão');
    if (method === 'rolled' && (character.rolledScores === null || !usesRolledValues(scores, character.rolledScores))) {
      throw violation('Os atributos precisam usar os valores rolados pelo Host');
    }
    set('baseScores', data.baseScores);
  }
  // Desfazer uma escolha deixa soltas as seleções de dentro dela: o Host as descarta.
  if (data.steps !== undefined) set('steps', ctx.deps.pruneSteps(data.steps));
  if (data.portrait !== undefined) {
    if (data.portrait !== null) ctx.requireAsset(data.portrait);
    set('portrait', data.portrait);
    // Sincroniza a imagem de todos os tokens já colocados para este personagem.
    for (const token of Object.values(ctx.current.tokens)) {
      if (token.characterId === character.id && token.image !== data.portrait) {
        ops.push({ op: 'replace', path: toPointer('tokens', token.id, 'image'), value: data.portrait });
      }
    }
  }
  return withCharacterExploredOps(ctx, character.id, ops);
}

/** Seleção explícita do grimório; o Host valida identidade, limite e janela de preparação. */
export function prepareWizardSpells(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'spell.prepare_wizard'>): PatchOp[] {
  const { character, sheet } = ctx.sheetOf(playerId, role, data.characterId);
  const previous = character.wizardPreparation;
  const wizard = sheet.spellcasting.classes.find(c => c.classId === 'wizard');
  if (!wizard) throw violation('O personagem não tem grimório de Mago');
  if ((previous?.revision ?? 0) !== data.expectedRevision) throw violation('A preparação mudou; atualize a ficha');
  if (ctx.current.combat !== null) throw violation('Não é possível preparar magias em combate');
  if (previous && !previous.canChange && role !== 'gm') throw violation('Aguarde o próximo descanso longo para preparar magias');
  if (!validWizardPreparation(wizard.spells, wizard.preparedSpells, data.spellIds)) throw violation('Escolha magias distintas do grimório até o limite de preparação');
  return [{ op: 'add', path: toPointer('characters', character.id, 'wizardPreparation'), value: { spellIds: data.spellIds, revision: (previous?.revision ?? 0) + 1, canChange: false } }];
}

export function prepareDruidSpells(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'spell.prepare_druid'>): PatchOp[] {
  const { character, sheet } = ctx.sheetOf(playerId, role, data.characterId);
  const previous = character.druidPreparation;
  const druid = sheet.spellcasting.classes.find(c => c.classId === 'druid');
  if (!druid) throw violation('O personagem não é Druida');
  if ((previous?.revision ?? 0) !== data.expectedRevision) throw violation('A preparação mudou; atualize a ficha');
  if (ctx.current.combat !== null) throw violation('Não é possível preparar magias em combate');
  if (previous && !previous.canChange && role !== 'gm') throw violation('Aguarde o próximo descanso longo para preparar magias');
  if (!validWizardPreparation(druid.spells, druid.preparedSpells, data.spellIds)) throw violation('Escolha magias distintas da lista de Druida até o limite de preparação');
  return [{ op: 'add', path: toPointer('characters', character.id, 'druidPreparation'), value: { spellIds: data.spellIds, revision: (previous?.revision ?? 0) + 1, canChange: false } }];
}

/** Atualização atômica por campo: compara o texto visto pelo editor antes de gravar. */
export function applyBiographyEdits(previous: SessionCharacter['biography'], edits: IntentData<'character.biography'>['edits']) {
  let biography = { ...previous };
  for (const { field, expected } of edits) {
    if ((biography[field] ?? '') !== expected) throw violation('Biografia alterada por outro editor; revise os campos antes de salvar.');
  }
  for (const { field, value } of edits) {
    if (value === '') biography = Object.fromEntries(Object.entries(biography).filter(([key]) => key !== field));
    else biography[field] = value;
  }
  return biography;
}

export function updateBiography(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'character.biography'>): PatchOp[] {
  const character = ctx.ownCharacter(playerId, role, data.characterId);
  return [{ op: 'add', path: toPointer('characters', character.id, 'biography'), value: applyBiographyEdits(character.biography, data.edits) }];
}

export function updateNpcPublicBiography(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'npc.public_biography'>): PatchOp[] {
  const { root, token } = ctx.npcSheet(data.tokenId);
  if (role !== 'gm' && !ctx.controls(playerId, token)) throw notAllowed('Você não controla este token');
  if (token.characterId !== null || token.monsterId === null) throw violation('Biografia disponível apenas para criaturas independentes');
  if ((token.npcPublicBiography ?? '') !== data.expected) throw violation('Biografia pública alterada por outro editor; revise o texto atual.');
  return [{ op: 'add', path: toPointer(root, token.id, 'npcPublicBiography'), value: data.value }];
}

export function updateNpcBiography(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'npc.biography'>): PatchOp[] {
  const { root, token } = ctx.npcSheet(data.tokenId);
  if (role !== 'gm' && !ctx.controls(playerId, token)) throw notAllowed('Você não controla este token');
  if (token.characterId !== null || token.monsterId === null) throw violation('Biografia disponível apenas para criaturas independentes');
  return [{ op: 'add', path: toPointer(root, token.id, 'npcBiography'), value: applyBiographyEdits(token.npcBiography, data.edits) }];
}

/**
 * O Host rola os atributos (4d6, descarta o menor, seis vezes) e publica no
 * chat. O dono rola uma vez; o mestre pode mandar rolar de novo, o que
 * desfaz uma distribuição feita com os valores antigos.
 */
export function rollScores(ctx: SessionContext, playerId: string, role: Role, characterId: string): PatchOp[] {
  const character = ctx.ownCharacter(playerId, role, characterId);
  if (character.rolledScores !== null && role !== 'gm') throw notAllowed('Os atributos já foram rolados; peça ao mestre para rolar de novo');
  const sets = rollAbilityScores(ctx.deps.rng);
  const ops: PatchOp[] = [
    { op: 'replace', path: toPointer('characters', character.id, 'rolledScores'), value: sets.map((s) => s.total) },
    ctx.appendChat({ kind: 'ability_roll', ...ctx.entryBase(playerId), characterId: character.id, characterName: character.name, sets }),
  ];
  if (character.baseScores?.method === 'rolled') ops.push({ op: 'replace', path: toPointer('characters', character.id, 'baseScores'), value: null });
  return ops;
}

/** Remove o personagem; os tokens dele continuam no mapa, sem a ligação. */
export function removeCharacter(ctx: SessionContext, playerId: string, role: Role, characterId: string): PatchOp[] {
  const character = ctx.ownCharacter(playerId, role, characterId);
  if (role !== 'gm' && character.ownerId !== playerId) throw notAllowed('Só o dono ou o mestre pode excluir esta ficha.');
  if (Object.values(ctx.current.bastions ?? {}).some((b) => b.characterId === characterId)) throw violation('Remova o bastião do personagem antes de excluí-lo');
  const unlink = Object.values(ctx.current.tokens)
    .filter((t) => t.characterId === characterId)
    .map((t): PatchOp => ({ op: 'replace', path: toPointer('tokens', t.id, 'characterId'), value: null }));
  const groups: PatchOp[] = Object.values(ctx.current.groups ?? {}).filter((g) => g.memberIds.includes(characterId)).map((g) => ({
    op: 'replace', path: toPointer('groups', g.id),
    value: { ...g, revision: g.revision + 1, memberIds: g.memberIds.filter((id) => id !== characterId) },
  }));
  const vehicles: PatchOp[] = Object.values(ctx.current.vehicles ?? {}).filter((v) => v.occupants.some((o) => o.characterId === characterId)).map((v) => ({
    op: 'replace', path: toPointer('vehicles', v.id),
    value: { ...v, revision: v.revision + 1, occupants: v.occupants.filter((o) => o.characterId !== characterId) },
  }));
  const factions: PatchOp[] = Object.values(ctx.current.factions ?? {}).filter((f) => f.members.some((m) => m.characterId === characterId)).map((f) => ({
    op: 'replace', path: toPointer('factions', f.id),
    value: { ...f, revision: f.revision + 1, members: f.members.filter((m) => m.characterId !== characterId) },
  }));
  const banked: PatchOp[] = ctx.current.bankedInspiration && Object.hasOwn(ctx.current.bankedInspiration.sources, characterId)
    ? [{op:'remove',path:toPointer('bankedInspiration','sources',characterId)}] : [];
  return [...unlink, ...groups, ...vehicles, ...factions, ...dropInspirationWaits(ctx, { characterId }), ...cancelCharacterRoll(ctx, characterId), ...leaveTravel(ctx, characterId), ...banked, { op: 'remove', path: toPointer('characters', characterId) }];
}

export function inventoryEntry(ctx: SessionContext, character: SessionCharacter, instanceId: string): { entry: InventoryEntry; index: number } {
  const index = character.inventory.items.findIndex((e) => e.instanceId === instanceId);
  const entry = character.inventory.items[index];
  if (!entry) throw violation('Item não encontrado no inventário');
  return { entry, index };
}

/**
 * Item do compêndio para o inventário. O motor confere o item, a variante e
 * o item base. Uma entrada igual que não está vestida nem sintonizada só
 * ganha quantidade (20 flechas + 20 flechas = 40 flechas).
 */
export function addItem(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'inventory.add'>): PatchOp[] {
  const character = ctx.ownCharacter(playerId, role, data.characterId);
  if (data.identification !== undefined) ctx.requireGm(role);
  const problems = ctx.deps.itemProblems(data);
  if (problems.length > 0) throw violation(problems[0] ?? 'Item inválido');
  const quantity = data.quantity ?? 1;
  const items = character.inventory.items;
  const separate = hasActivityUses(ctx.deps.item(data.itemId), data.variantId);
  // Cada item com cargas é uma entrada: duas varinhas não dividem as cargas.
  const same = separate || data.identification !== undefined || chargedItem(ctx.deps.item(data.itemId)) ? -1 : items.findIndex(
    (e) => e.identification === undefined && e.appearance === undefined && e.trainingOverride === undefined && e.toolProficiencyOverride === undefined && e.itemId === data.itemId && e.baseItemId === data.baseItemId && e.variantId === data.variantId && e.spellId === data.spellId && !e.equipped && !e.attuned,
  );
  const existing = items[same];
  if (existing) {
    const total = existing.quantity + quantity;
    if (total > MAX_ITEM_QUANTITY) throw violation(`No máximo ${MAX_ITEM_QUANTITY} unidades por item`);
    return [{ op: 'replace', path: toPointer('characters', character.id, 'inventory', 'items', String(same), 'quantity'), value: total }];
  }
  if (items.length + (character.inventory.containers ?? []).reduce((sum, c) => sum + 1 + c.items.length, 0) + (separate ? quantity : 1) > MAX_INVENTORY_ITEMS) throw violation(`No máximo ${MAX_INVENTORY_ITEMS} itens no inventário`);
  const entry: InventoryEntry = {
    instanceId: ctx.deps.newId(),
    itemId: data.itemId,
    ...(data.identification === undefined ? {} : { identification: data.identification }),
    ...(data.baseItemId !== undefined ? { baseItemId: data.baseItemId } : {}),
    ...(data.variantId !== undefined ? { variantId: data.variantId } : {}),
    ...(data.spellId !== undefined ? { spellId: data.spellId } : {}),
    quantity,
    equipped: false,
    attuned: false,
  };
  return Array.from({ length: separate ? quantity : 1 }, (_, index): PatchOp => ({ op: 'add', path: toPointer('characters', character.id, 'inventory', 'items', '-'), value: separate ? { ...entry, quantity: 1, instanceId: index === 0 ? entry.instanceId : ctx.deps.newId() } : entry }));
}

/** Tira `quantity` unidades (padrão: a entrada inteira). */
export function removeItem(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'inventory.remove'>): PatchOp[] {
  const character = ctx.ownCharacter(playerId, role, data.characterId);
  const { entry, index } = inventoryEntry(ctx, character, data.instanceId);
  const path = toPointer('characters', character.id, 'inventory', 'items', String(index));
  if (data.quantity !== undefined && data.quantity < entry.quantity) return [{ op: 'replace', path: `${path}/quantity`, value: entry.quantity - data.quantity }];
  return [{ op: 'remove', path }];
}

/**
 * Vestir, sintonizar ou mudar a quantidade. Regras que dependem da ficha
 * (uma armadura por vez, limite de sintonização, quem pode sintonizar) o
 * motor aponta na ficha, sem bloquear: o mestre decide.
 */
export function updateItem(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'inventory.update'>): PatchOp[] {
  const character = ctx.ownCharacter(playerId, role, data.characterId);
  const { entry, index } = inventoryEntry(ctx, character, data.instanceId);
  const path = toPointer('characters', character.id, 'inventory', 'items', String(index));
  const ops: PatchOp[] = [];
  if (data.identification !== undefined) {
    ctx.requireGm(role);
    if (!isDeepStrictEqual(entry.identification ?? null, data.expectedIdentification)) throw violation('A identificação mudou. Revise antes de salvar.');
    ops.push({ op: entry.identification ? 'replace' : 'add', path: path + '/identification', value: data.identification });
  }
  if (data.trainingOverride !== undefined) {
    ctx.requireGm(role);
    if ((entry.trainingOverride ?? null) !== data.expectedTrainingOverride) throw violation('O treinamento mudou; revise antes de salvar.');
    if (data.trainingOverride === null) {
      if (entry.trainingOverride !== undefined) ops.push({ op: 'remove', path: path + '/trainingOverride' });
    } else {
      const item = ctx.deps.item(entry.itemId);
      const physicalKind = item?.kind === 'magic_item' ? item.base?.kind : item?.kind;
      if ((physicalKind !== 'weapon' && physicalKind !== 'armor') || ctx.deps.itemProblems(entry).length) throw violation('Apenas uma arma, armadura ou escudo válido possui treinamento próprio.');
      ops.push({ op: entry.trainingOverride === undefined ? 'add' : 'replace', path: path + '/trainingOverride', value: data.trainingOverride });
    }
  }
  if (data.toolProficiencyOverride !== undefined) {
    ctx.requireGm(role);
    if ((entry.toolProficiencyOverride ?? null) !== data.expectedToolProficiencyOverride) throw violation('A proficiência mudou; revise antes de salvar.');
    if (data.toolProficiencyOverride === null) {
      if (entry.toolProficiencyOverride !== undefined) ops.push({ op: 'remove', path: path + '/toolProficiencyOverride' });
    } else {
      if (ctx.deps.item(entry.itemId)?.kind !== 'tool' || ctx.deps.itemProblems(entry).length) throw violation('Apenas uma ferramenta válida possui proficiência de ferramenta.');
      ops.push({ op: entry.toolProficiencyOverride === undefined ? 'add' : 'replace', path: path + '/toolProficiencyOverride', value: data.toolProficiencyOverride });
    }
  }
  if (data.equipped !== undefined) ops.push({ op: 'replace', path: `${path}/equipped`, value: data.equipped });
  if (data.attuned !== undefined) ops.push({ op: 'replace', path: `${path}/attuned`, value: data.attuned });
  if (data.quantity !== undefined && data.quantity !== 1 && hasActivityUses(ctx.deps.item(entry.itemId), entry.variantId)) throw violation('Cada cópia tem seus próprios usos');
  if (data.quantity !== undefined) ops.push({ op: 'replace', path: `${path}/quantity`, value: data.quantity });
  if (data.pact !== undefined) ops.push(...pactOps(ctx, character, data.instanceId, data.pact));
  return withCharacterExploredOps(ctx, character.id, ops);
}

/**
 * Vincula a arma ao pacto, ou desfaz (Pact of the Blade; nota 0104): uma arma
 * corpo a corpo, simples ou marcial, de quem tem a característica. Vincular
 * outra desfaz a anterior.
 */
function pactOps(ctx: SessionContext, character: SessionCharacter, instanceId: string, pact: boolean): PatchOp[] {
  const items = character.inventory.items;
  const ops: PatchOp[] = [];
  const pathOf = (i: number): string => toPointer('characters', character.id, 'inventory', 'items', String(i), 'pact');
  if (pact) {
    const sheet = ctx.deps.characterSheet(character);
    if (!sheet?.pactWeapon) throw violation(`${character.name} não tem o Pacto da Lâmina`);
    const entry = items.find((i) => i.instanceId === instanceId);
    const item = entry ? ctx.deps.item(entry.baseItemId ?? entry.itemId) : undefined;
    if (item?.kind !== 'weapon' || item.attackKind !== 'melee') throw violation('A arma do pacto é uma arma corpo a corpo');
  }
  items.forEach((entry, i) => {
    if (entry.instanceId === instanceId) {
      if (pact && entry.pact !== true) ops.push({ op: 'add', path: pathOf(i), value: true });
      if (!pact && entry.pact === true) ops.push({ op: 'remove', path: pathOf(i) });
    } else if (pact && entry.pact === true) {
      ops.push({ op: 'remove', path: pathOf(i) });
    }
  });
  return ops;
}

/** Ajuste do mestre: os efeitos já vêm validados pelo catálogo (schema do motor). */
export function addAdjustment(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'adjustment.add'>): PatchOp[] {
  const character = ctx.ownCharacter(playerId, role, data.characterId);
  if (character.adjustments.length >= MAX_ADJUSTMENTS) throw violation(`No máximo ${MAX_ADJUSTMENTS} ajustes por personagem`);
  const adjustment = { id: ctx.deps.newId(), name: data.name, effects: data.effects, gmManual: true as const };
  return withCharacterExploredOps(ctx, character.id, [{ op: 'add', path: toPointer('characters', character.id, 'adjustments', '-'), value: adjustment }]);
}

/** Keep the original UUID and position so disabling does not reorder stacked overrides. */
export function setAdjustmentEnabled(ctx: SessionContext, playerId: string, role: Role,
  data: IntentData<'adjustment.set_enabled'>): PatchOp[] {
  ctx.requireGm(role);
  const character = ctx.ownCharacter(playerId, role, data.characterId);
  const matches = character.adjustments.filter(record => record.id === data.adjustmentId);
  const adjustment = matches[0];
  if (matches.length !== 1 || !adjustment || !isToggleableAdjustment(adjustment)) {
    throw violation('Apenas ajustes manuais do mestre podem ser ativados ou desativados.');
  }
  if (adjustmentEnabled(adjustment) !== data.expectedEnabled) throw violation('O estado do ajuste mudou. Revise antes de tentar novamente.');
  if (data.enabled === data.expectedEnabled) return [];
  const { suspendedEffects, ...original } = adjustment;
  const replacement = suspendedEffects ? { ...original, effects: suspendedEffects } : { ...original, effects: [], suspendedEffects: original.effects };
  const index = character.adjustments.indexOf(adjustment);
  return withCharacterExploredOps(ctx, character.id, [{ op: 'replace', path: toPointer('characters', character.id, 'adjustments', String(index)), value: replacement }]);
}

/** Updates the original standalone GM record; inactive edits never enter the live rules. */
export function updateAdjustment(ctx: SessionContext, playerId: string, role: Role,
  data: IntentData<'adjustment.update'>): PatchOp[] {
  ctx.requireGm(role);
  const character = ctx.ownCharacter(playerId, role, data.characterId);
  const matches = character.adjustments.filter(record => record.id === data.adjustmentId);
  const adjustment = matches[0];
  if (matches.length !== 1 || !adjustment || !isToggleableAdjustment(adjustment)) {
    throw violation('Apenas ajustes manuais do mestre podem ser editados.');
  }
  const enabled = adjustmentEnabled(adjustment);
  const effects = adjustment.suspendedEffects ?? adjustment.effects;
  if (enabled !== data.expected.enabled || adjustment.name !== data.expected.name || !isDeepStrictEqual(effects, data.expected.effects)) {
    throw violation('O ajuste mudou. Feche o editor e abra novamente para revisar o estado atual.');
  }
  if (adjustment.name === data.name && isDeepStrictEqual(effects, data.effects)) return [];
  const replacement = enabled
    ? { ...adjustment, name: data.name, effects: data.effects }
    : { ...adjustment, name: data.name, suspendedEffects: data.effects };
  const ops: PatchOp[] = [{ op: 'replace', path: toPointer('characters', character.id, 'adjustments', String(character.adjustments.indexOf(adjustment))), value: replacement }];
  return enabled ? withCharacterExploredOps(ctx, character.id, ops) : ops;
}
