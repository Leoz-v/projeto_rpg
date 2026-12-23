import { chargedItem, rollDice, spaceSquares, type InventoryEntry } from 'rules-engine';
import { COINS, splitEncounterCoins } from '../../shared/encounter-coins';
import { EncounterRecipientsSchema, FormulaSchema, MAX_HIT_POINTS, MAX_COMBATANTS, MAX_SAVED_ENCOUNTERS, WORLD_UNITS_PER_CELL, toPointer, type EncounterBlueprint, type EncounterCombatPlan, type Intent, type PatchOp, type Role, type SavedEncounter } from '../../shared/protocol';
import { nextTokenName } from '../../shared/token-name';
import { EMPTY_INVENTORY, type SessionContext, violation } from './context';
import { startCombat, triggers, turnStart } from './combat';
import { beginCombat, prepareSavedCombat } from './combat-dock';
import { clearPlanRolls, preserveVariantPlan, saveEncounterCombatPlan } from './encounter-combat-plan';
import { linkedMemberPlaceholders, slotKey } from '../../shared/encounter-placeholders';
import { reserveEncounterMembers } from './encounter-placeholders';
import { createToken, roll } from './map-tokens';
import { transferItem, transferCoins, validateTransferredInventory } from './inventory-transfer';

type EncounterIntent = Extract<Intent, { kind: 'encounter.create' | 'encounter.update' | 'encounter.description' | 'encounter.remove' | 'encounter.start' | 'encounter.portrait' | 'encounter.blueprint.roll_hp' | 'encounter.blueprint.roll_quantities' | 'encounter.plan.save' | 'encounter.plan.prepare' | 'encounter.plan.placeholders' | 'encounter.blueprint.save' | 'encounter.reveal' | 'encounter.deploy' | 'encounter.instantiate' | 'encounter.loot.add' | 'encounter.loot.update' | 'encounter.loot.remove' | 'encounter.loot.currency' | 'encounter.transfer' | 'encounter.coins' | 'encounter.coins.split' }>;
export function mutateEncounter(ctx: SessionContext, playerId: string, role: Role, intent: EncounterIntent): PatchOp[] {
  ctx.requireGm(role);
  const encounters = ctx.current.encounters ?? {};
  const checkRoster = (mapId: string, ids: readonly string[]) => {
    ctx.map(mapId);
    if (ids.some((id) => ctx.current.tokens[id]?.mapId !== mapId)) throw violation('Selecione tokens existentes do mapa do encontro');
  };
  if (intent.kind === 'encounter.create') {
    if (Object.keys(encounters).length >= MAX_SAVED_ENCOUNTERS) throw violation('Limite de encontros atingido');
    checkRoster(intent.data.mapId, intent.data.tokenIds);
    const encounter: SavedEncounter = { ...intent.data, id: ctx.deps.newId(), revision: 1, inventory: { items: [], currency: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 } } };
    return [{ op: 'add', path: '/encounters', value: { ...encounters, [encounter.id]: encounter } }];
  }
  if (intent.kind === 'encounter.deploy') return deployEncounter(ctx, intent.data);
  const current = encounters[intent.data.encounterId];
  if (!current || current.revision !== intent.data.expectedRevision) throw violation('Encontro alterado ou removido');
  const activeLinks=linkedMemberPlaceholders(ctx.current.combat,current.id);
  if(intent.kind==='encounter.plan.placeholders')return reserveEncounterMembers(ctx,current,intent.data);
  if(activeLinks.length&&(intent.kind==='encounter.remove'||intent.kind==='encounter.blueprint.save'||(intent.kind==='encounter.update'&&intent.data.mapId!==current.mapId)||
    ((intent.kind==='encounter.blueprint.roll_quantities'||intent.kind==='encounter.plan.save')&&activeLinks.some(({link})=>link.variant===intent.data.variant))))throw violation('Coloque ou retire os marcadores de criatura antes de alterar a composição');
  const path = toPointer('encounters', current.id);
  const replace = (changes: Partial<SavedEncounter>): PatchOp => ({ op: 'replace', path, value: { ...current, ...changes, revision: current.revision + 1 } });
  if (intent.kind === 'encounter.description') return [replace({ summary: intent.data.summary, description: intent.data.description })];
  if (intent.kind === 'encounter.portrait') {
    if (intent.data.image !== null) ctx.requireAsset(intent.data.image);
    return [replace({ image: intent.data.image })];
  }
  if (intent.kind === 'encounter.plan.save') return [replace(saveEncounterCombatPlan(ctx, current, intent.data, row => rollQuantity(ctx, row)))];
  if (intent.kind === 'encounter.plan.prepare') {
    if (ctx.current.activeMapId !== current.mapId) throw violation('Ative o mapa do encontro');
    checkRoster(current.mapId, current.tokenIds);
    const tokenIds = current.tokenIds.filter(id => !ctx.current.tokens[id]?.dead);
    return prepareSavedCombat(ctx, playerId, tokenIds, current.combatPlan ?? { members: [], events: [] }, intent.data.preRoll ?? false);
  }
  if (intent.kind === 'encounter.blueprint.roll_hp') {
    const { variant: name, row, mode } = intent.data;
    const blueprint = current.blueprint;
    const variant = blueprint?.variants.find(v => v.name === name);
    const group = variant?.enemies[row];
    const creature = group && ctx.deps.creature(group.monsterId);
    if (!blueprint || !variant || !group || !creature) throw violation('Criatura planejada indisponível');
    const next = { ...variant };
    const prepared = (variant.preparedHp ?? []).filter(h => h.row !== row);
    const chat: PatchOp[] = [];
    if (mode === 'roll') {
      const formula = FormulaSchema.safeParse(creature.hp.formula);
      if (!formula.success) throw violation('Fórmula de PV inválida ou muito longa');
      const counts = variant.rolledQuantities ?? variant.enemies.map(enemy => rollQuantity(ctx, enemy));
      next.rolledQuantities = counts;
      const count = counts[row] ?? 0;
      if (!count) throw violation('Nenhuma criatura sorteada neste grupo');
      for (let slot = 0; slot < count; slot++) {
        const entry = roll(ctx, playerId, { formula: formula.data, label: ('PV planejados: ' + creature.name + ' ' + String(slot + 1)).slice(0,100), visibility: 'gm' });
        const max = Math.max(1, entry.total);
        if (!Number.isSafeInteger(max) || max > MAX_HIT_POINTS) throw violation('PV máximos fora do limite');
        prepared.push({ row, slot, max });
        chat.push(ctx.appendChat(entry));
      }
    }
    if (prepared.length) next.preparedHp = prepared; else delete next.preparedHp;
    return [replace({ blueprint: { variants: blueprint.variants.map(v => v.name === name ? next : v) } }), ...chat];
  }
  if (intent.kind === 'encounter.blueprint.roll_quantities') {
    const blueprint = current.blueprint;
    if (!blueprint || !blueprint.variants.some(v => v.name === intent.data.variant)) throw violation('Variante não encontrada');
    const name = intent.data.variant;
    return [replace({ blueprint: { variants: blueprint.variants.map(v => {
      if (v.name !== name) return v;
      const next = { ...v, rolledQuantities: v.enemies.map(row => rollQuantity(ctx, row)), ...(v.combatPlan ? { combatPlan: clearPlanRolls(v.combatPlan) } : {}) };
      delete next.preparedHp;
      return next;
    }) } })];
  }
  if (intent.kind === 'encounter.blueprint.save') {
    for (const variant of intent.data.blueprint.variants) {
      for (const row of variant.enemies) {
        if (!ctx.deps.creature(row.monsterId) || !ctx.deps.monsterExists(row.monsterId)) throw violation('Monstro não encontrado no compêndio');
        for (const item of row.equipment) validateBlueprintItem(ctx, item);
      }
      for (const item of variant.loot) validateBlueprintItem(ctx, item);
    }
    return [replace({ blueprint: { variants: intent.data.blueprint.variants.map(v => preserveVariantPlan(current.blueprint?.variants.find(old => old.name === v.name), v)) } })];
  }
  if (intent.kind === 'encounter.instantiate') return instantiateEncounter(ctx, playerId, current, intent.data);
  if (intent.kind === 'encounter.update') {
    const { name, description, mapId, tokenIds } = intent.data;
    checkRoster(mapId, tokenIds);
    return [replace({ name, description, mapId, tokenIds, ...(current.combatPlan ? { combatPlan: { ...current.combatPlan, members: current.combatPlan.members.filter(m => tokenIds.includes(m.key)) } } : {}) })];
  }
  if (intent.kind === 'encounter.remove') {
    if (current.inventory.items.length || Object.values(current.inventory.currency).some((n) => n > 0)) throw violation('Distribua ou remova o saque antes de excluir o encontro');
    return [{ op: 'remove', path }];
  }
  if (intent.kind === 'encounter.reveal') {
    checkRoster(current.mapId, current.tokenIds);
    return current.tokenIds.filter(id => ctx.current.tokens[id]?.hidden)
      .map(id => ({ op: 'replace', path: toPointer('tokens', id, 'hidden'), value: false }));
  }
  if (intent.kind === 'encounter.start') {
    if (ctx.current.activeMapId !== current.mapId) throw violation('Ative o mapa do encontro');
    checkRoster(current.mapId, current.tokenIds);
    const tokenIds = current.tokenIds.filter((id) => !ctx.current.tokens[id]?.dead);
    if (!tokenIds.length) throw violation('Encontro sem combatentes vivos');
    if (current.combatPlan) return ctx.inSequence(prepareSavedCombat(ctx, playerId, tokenIds, current.combatPlan, true), [() => beginCombat(ctx, playerId)]);
    return startCombat(ctx, playerId, { tokenIds });
  }
  const inventory = structuredClone(current.inventory);
  if (intent.kind === 'encounter.coins.split') {
    const { characterIds } = intent.data;
    if (!EncounterRecipientsSchema.safeParse(characterIds).success) throw violation('Destinatários inválidos');
    const split = splitEncounterCoins(inventory.currency, characterIds.length);
    if (!split?.hasShare) throw violation('Não há moedas suficientes para dividir');
    const credits = characterIds.map((id): PatchOp => {
      const character = transferCharacter(ctx, id);
      const personal = { ...character.inventory, currency: { ...character.inventory.currency } };
      for (const coin of COINS) {
        const quantity = split.share[coin];
        if (quantity > 0) transferCoins(inventory, personal, { coin, quantity, expectedQuantity: inventory.currency[coin] });
      }
      return { op: 'replace', path: toPointer('characters', id, 'inventory', 'currency'), value: validateTransferredInventory(personal).currency };
    });
    return [replace({ inventory: validateTransferredInventory(inventory) }), ...credits];
  }
  if (intent.kind === 'encounter.loot.add') {
    const { itemId, baseItemId, variantId, spellId, quantity } = intent.data;
    const problems = ctx.deps.itemProblems(intent.data);
    if (problems.length) throw violation(problems[0] ?? 'Item inválido');
    const definition = ctx.deps.item(itemId);
    if (!definition || (definition.kind === 'gear' && (definition.service || definition.vehicle))) throw violation('Item de saque inválido');
    if (quantity > 1 && chargedItem(definition)) throw violation('Cadastre itens com cargas individualmente');
    const entry: InventoryEntry = { instanceId: ctx.deps.newId(), itemId, quantity, equipped: false, attuned: false,
      ...(baseItemId === undefined ? {} : { baseItemId }), ...(variantId === undefined ? {} : { variantId }), ...(spellId === undefined ? {} : { spellId }) };
    inventory.items.push(entry);
  } else if (intent.kind === 'encounter.loot.update') {
    const { instanceId, expectedQuantity, quantity } = intent.data;
    const entry = inventory.items.find(item => item.instanceId === instanceId);
    if (!entry || entry.quantity !== expectedQuantity) throw violation('Quantidade do saque alterada');
    const definition = ctx.deps.item(entry.itemId);
    if (!definition || ctx.deps.itemProblems(entry).length) throw violation('Item do saque inválido');
    if (quantity > 1 && chargedItem(definition)) throw violation('Cadastre itens com cargas individualmente');
    entry.quantity = quantity;
  } else if (intent.kind === 'encounter.loot.remove') {
    const index = inventory.items.findIndex((entry) => entry.instanceId === intent.data.instanceId);
    if (index < 0) throw violation('Item não encontrado');
    inventory.items.splice(index, 1);
  } else if (intent.kind === 'encounter.loot.currency') {
    inventory.currency = { ...intent.data.currency };
  } else {
    const character = transferCharacter(ctx, intent.data.characterId);
    const personal = structuredClone(character.inventory);
    const source = intent.data.direction === 'deposit' ? personal : inventory;
    const target = intent.data.direction === 'deposit' ? inventory : personal;
    if (intent.kind === 'encounter.transfer') transferItem(ctx, source, target, intent.data);
    else transferCoins(source, target, intent.data);
    return [replace({ inventory: validateTransferredInventory(inventory) }), { op: 'replace', path: toPointer('characters', character.id, 'inventory'), value: validateTransferredInventory(personal) }];
  }
  return [replace({ inventory: validateTransferredInventory(inventory) })];
}

export function transferCharacter(ctx: SessionContext, id: string) {
  const character = ctx.current.characters[id];
  if (!character) throw violation('Personagem não encontrado');
  if (ctx.current.combat || character.form) throw violation('Distribua o saque fora de combate e transformação');
  return character;
}

type BlueprintItem = EncounterBlueprint['variants'][number]['loot'][number] | EncounterBlueprint['variants'][number]['enemies'][number]['equipment'][number];

function validateBlueprintItem(ctx: SessionContext, item: Parameters<typeof freshItem>[1]): void {
  const problems = ctx.deps.itemProblems(item);
  if (problems.length) throw violation(problems[0] ?? 'Item inválido');
  const definition = ctx.deps.item(item.itemId);
  if (!definition || (definition.kind === 'gear' && (definition.service || definition.vehicle))) throw violation('Item inválido');
  if (item.quantity > 1 && chargedItem(definition)) throw violation('Cadastre itens com cargas individualmente');
  if ('equipped' in item && item.equipped && !['weapon', 'armor', 'magic_item'].includes(definition.kind)) throw violation('Este item não pode ser equipado');
}

export function freshItem(ctx: SessionContext, item: Omit<BlueprintItem, 'chance' | 'equipped'>): InventoryEntry {
  validateBlueprintItem(ctx, item);
  const { itemId, quantity, baseItemId, variantId, spellId } = item;
  return { instanceId: ctx.deps.newId(), itemId, quantity, equipped: 'equipped' in item && item.equipped === true, attuned: false,
    ...(baseItemId === undefined ? {} : { baseItemId }), ...(variantId === undefined ? {} : { variantId }), ...(spellId === undefined ? {} : { spellId }) };
}

interface Square { x: number; y: number; side: number }
const overlaps = (a: Square, b: Square): boolean => a.x < b.x + b.side && b.x < a.x + a.side && a.y < b.y + b.side && b.y < a.y + a.side;
const squaresOnMap = (ctx: SessionContext, mapId: string): Square[] =>
  Object.values(ctx.current.tokens).filter((t) => t.mapId === mapId).map((t) => ({ ...t.position, side: spaceSquares(t.size) * WORLD_UNITS_PER_CELL }));

/** Até onde procurar lugar, em células: cabem 50 criaturas Imensas mesmo num canto do mapa. */
const DEPLOY_REACH = 40;

/** Os lugares livres mais perto da origem, de célula em célula. As paredes não contam: quem afina a posição é o mestre. */
function freeSquares(map: { width: number; height: number }, occupied: Square[], origin: { x: number; y: number }, cells: readonly number[]): Square[] {
  const [cx, cy] = [Math.floor(origin.x / WORLD_UNITS_PER_CELL), Math.floor(origin.y / WORLD_UNITS_PER_CELL)];
  const spots: { x: number; y: number; far: number }[] = [];
  for (let y = Math.max(0, cy - DEPLOY_REACH); y < Math.min(map.height, cy + DEPLOY_REACH); y += 1)
    for (let x = Math.max(0, cx - DEPLOY_REACH); x < Math.min(map.width, cx + DEPLOY_REACH); x += 1) spots.push({ x, y, far: (x - cx) ** 2 + (y - cy) ** 2 });
  spots.sort((a, b) => a.far - b.far);
  const taken = [...occupied];
  return cells.map((size) => {
    const side = size * WORLD_UNITS_PER_CELL;
    for (const { x, y } of spots) {
      if (x + size > map.width || y + size > map.height) continue;
      const square = { x: x * WORLD_UNITS_PER_CELL, y: y * WORLD_UNITS_PER_CELL, side };
      if (taken.some((other) => overlaps(square, other))) continue;
      taken.push(square);
      return square;
    }
    throw violation('Não há espaço livre por perto para todas as criaturas');
  });
}

/** O grupo de uma tabela aleatória (nota 0326): tokens novos em lugares livres e o encontro salvo, tudo ou nada. */
function deployEncounter(ctx: SessionContext, data: Extract<EncounterIntent, { kind: 'encounter.deploy' }>['data']): PatchOp[] {
  if (ctx.current.combat) throw violation('Coloque o encontro no mapa fora de combate');
  if (Object.keys(ctx.current.encounters ?? {}).length >= MAX_SAVED_ENCOUNTERS) throw violation('Limite de encontros atingido');
  const map = ctx.map(data.mapId);
  const names = Object.values(ctx.current.tokens).filter((t) => t.mapId === map.id).map((t) => t.name);
  const members = data.creatures.flatMap(({ monsterId, count }) => {
    const creature = ctx.deps.creature(monsterId);
    const size = creature?.size[0];
    if (!creature || !size || !ctx.deps.monsterExists(monsterId)) throw violation('Monstro não encontrado no compêndio');
    return Array.from({ length: count }, () => {
      const name = nextTokenName(creature.name.slice(0, 90), names);
      names.push(name);
      return { monsterId, size, name };
    });
  }).sort((a, b) => spaceSquares(b.size) - spaceSquares(a.size)); // Os grandes primeiro: os pequenos cabem no que sobra.
  const squares = freeSquares(map, squaresOnMap(ctx, map.id), data.origin, members.map((member) => spaceSquares(member.size)));
  const tokenIds: string[] = [];
  return ctx.inSequence([], [...members.map((member, i) => () => {
    const { x = 0, y = 0 } = squares[i] ?? {};
    const { token, ops } = createToken(ctx, { mapId: map.id, ...member, position: { x, y } }, null, data.hidden);
    tokenIds.push(token.id);
    return ops;
  }), () => {
    const encounter: SavedEncounter = { id: ctx.deps.newId(), revision: 1, name: data.name, description: data.description, mapId: map.id, tokenIds, inventory: structuredClone(EMPTY_INVENTORY) };
    return [{ op: 'add', path: '/encounters', value: { ...ctx.current.encounters, [encounter.id]: encounter } }];
  }]);
}

function rollQuantity(ctx: SessionContext, row: EncounterBlueprint['variants'][number]['enemies'][number]): number {
  if (row.quantityFormula !== undefined) return rollDice(row.quantityFormula, ctx.deps.rng).total;
  const range = row.positions.length - row.min + 1;
  return row.min + (range === 1 ? 0 : ctx.deps.rng.roll(range) - 1);
}

/** Deployment creates an independent encounter without modifying the template. */
function instantiateEncounter(ctx: SessionContext, playerId:string, source: SavedEncounter, data: Extract<EncounterIntent, { kind: 'encounter.instantiate' }>['data']): PatchOp[] {
  const combat=ctx.current.combat;
  const links=linkedMemberPlaceholders(combat,source.id,data.variant);
  if(combat&&(!links.length||data.mapId!==source.mapId||ctx.current.activeMapId!==source.mapId))throw violation('Instancie o encontro fora de combate ou coloque seus marcadores no mapa ativo');
  if (Object.keys(ctx.current.encounters ?? {}).length >= MAX_SAVED_ENCOUNTERS) throw violation('Limite de encontros atingido');
  const variant = source.blueprint?.variants.find(v => v.name === data.variant);
  if (!variant) throw violation('Variante não encontrada');
  const map = ctx.map(data.mapId);
  const tokenIds: string[] = [];
  const occupied = squaresOnMap(ctx, map.id);
  const steps: (() => PatchOp[])[] = [];
  const placedMembers: EncounterCombatPlan['members'] = [];
  let includedCount = 0;
  const materialized=new Map<string,string>();
  const matchedLinks=new Set<string>();
  for (const [index, row] of variant.enemies.entries()) {
    const creature = ctx.deps.creature(row.monsterId);
    const size = creature?.size[0];
    if (!creature || !size || !ctx.deps.monsterExists(row.monsterId)) throw violation('Monstro não encontrado no compêndio');
    const count = variant.rolledQuantities?.[index] ?? rollQuantity(ctx, row);
    for (const [slot, offset] of row.positions.slice(0, count).entries()) {
      const position = { x: data.origin.x + offset.x, y: data.origin.y + offset.y };
      ctx.requireInside(map, position, size);
      const side = spaceSquares(size) * WORLD_UNITS_PER_CELL;
      if (occupied.some(other => overlaps({ ...position, side }, other))) throw violation('Posição inicial ocupada');
      occupied.push({ ...position, side });
      const planned = variant.combatPlan?.members.find(m => m.key === slotKey(index,slot));
      const marker=links.find(({link})=>link.row===index&&link.slot===slot);
      if(marker){if(marker.link.monsterId!==row.monsterId)throw violation('Marcador incompatível com a composição');matchedLinks.add(marker.entry.tokenId);}
      if (planned?.include !== false) includedCount++;
      steps.push(() => {
        const hp = variant.preparedHp?.find(h => h.row === index && h.slot === slot)?.max;
        const { token, ops } = createToken(ctx, { mapId: map.id, name: creature.name.slice(0, 100), monsterId: row.monsterId, size, position, ...(hp === undefined ? {} : { hpMax: hp }) }, null, data.hidden);
        tokenIds.push(token.id);
        if(marker)materialized.set(marker.entry.tokenId,token.id);
        if(marker){
          const total=marker.entry.initiative, modifier=marker.entry.modifier;
          if(total===null||modifier===null)throw violation('Iniciativa de marcador indisponível');
          placedMembers.push({key:token.id,include:true,surprised:!!marker.entry.surprised,hidden:!!marker.entry.hidden,
            initiative:{total,modifier,source:planned?.initiative?.total===total&&planned.initiative.modifier===modifier?planned.initiative.source:'manual'}});
        }else if (planned) placedMembers.push({ ...planned, key: token.id });
        if (row.equipment.length) {
          const inventory = validateTransferredInventory({ ...structuredClone(EMPTY_INVENTORY), items: row.equipment.map(item => freshItem(ctx, item)) });
          ops.push({ op: 'add', path: toPointer('tokens', token.id, 'npcInventory'), value: { revision: 1, inventory } });
        }
        return ops;
      });
    }
  }
  if(matchedLinks.size!==links.length)throw violation('Marcador não pertence à quantidade atual');
  if (variant.combatPlan && includedCount + variant.combatPlan.events.length > MAX_COMBATANTS) throw violation('Limite de combatentes atingido');
  const inventory = validateTransferredInventory({ ...structuredClone(EMPTY_INVENTORY), items: variant.loot.filter(item => item.chance === 100 || (item.chance > 0 && ctx.deps.rng.roll(100) <= item.chance)).map(item => freshItem(ctx, item)) });
  return ctx.inSequence([], [...steps, () => {
    const encounter: SavedEncounter = { id: ctx.deps.newId(), revision: 1, name: (source.name + ' — ' + variant.name).slice(0, 100), description: source.description, ...(source.summary === undefined ? {} : { summary: source.summary }), mapId: map.id, tokenIds, inventory, ...(source.image === undefined ? {} : { image: source.image }), ...(variant.combatPlan||links.length ? { combatPlan: { members: placedMembers, events: variant.combatPlan?.events??[] } } : {}) };
    const ops:PatchOp[]=[{ op: 'add', path: toPointer('encounters', encounter.id), value: encounter }];
    const ongoing=ctx.current.combat;
    if(ongoing&&materialized.size){
      const combatants=ongoing.combatants.map(entry=>{
        const tokenId=materialized.get(entry.tokenId);
        if(!tokenId)return entry;
        // Substitute in place: exact initiative, modifier, visibility, turn and round.
        const next={...entry,tokenId};
        delete next.event;delete next.placeholder;
        return next;
      });
      ops.push(ctx.replaceCombat({...ongoing,combatants}));
    }
    return ops;
  },()=>{
    if(!combat||combat.preparing)return [];
    return [...materialized.values()].flatMap(tokenId=>triggers(ctx,playerId,ctx.current,'initiative',tokenId));
  },()=>{
    if(!combat||combat.preparing)return [];
    const tokenId=materialized.get(combat.combatants[combat.turn]?.tokenId??'');
    return tokenId?turnStart(ctx,playerId,ctx.current,tokenId):[];
  }]);
}
