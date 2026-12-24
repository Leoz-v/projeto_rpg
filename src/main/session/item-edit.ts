import { type Compendium, type InventoryEntry, publishedItemChangeProblem, reconcileInventoryEntry, spellMaterialDefinitionProblem } from 'rules-engine';
import type { Inventory, Item } from 'rules-engine/schemas';
import { type PatchOp, type SessionState, toPointer } from '../../shared/protocol';

/**
 * A mecânica de um item publicado muda (nota 0248): todas as cópias da mesa se
 * ajustam à definição nova, nos inventários de personagens e de NPCs, nos
 * estoques dos grupos, nas cargas dos veículos e nos encontros salvos.
 */

export interface ItemOwnerImpact {
  /** Quem guarda as cópias: o personagem, o NPC, o grupo, o veículo ou o encontro. */
  owner: string;
  changes: string[];
}

export interface ItemEditImpact {
  ops: PatchOp[];
  owners: ItemOwnerImpact[];
  problem?: string | undefined;
}

interface Reconciler {
  entry: (entry: InventoryEntry) => InventoryEntry;
  changes: string[];
  problem?: string | undefined;
}

function reconciler(before: Item, after: Item, compendium: Compendium): Reconciler {
  const state: Reconciler = {
    changes: [],
    entry: (entry) => {
      if (entry.itemId !== after.id) return entry;
      const result = reconcileInventoryEntry(entry, before, after, compendium);
      state.problem ??= result.problem;
      for (const change of result.changes) if (!state.changes.includes(change)) state.changes.push(change);
      return result.entry;
    },
  };
  return state;
}

/** O inventário com as cópias ajustadas, ou o mesmo objeto se nada mudou. */
function reconcileInventory(inventory: Inventory, fix: (entry: InventoryEntry) => InventoryEntry): Inventory {
  const items = inventory.items.map(fix);
  const containers = inventory.containers?.map((c) => ({ ...c, shell: fix(c.shell), items: c.items.map(fix) }));
  const same = items.every((entry, i) => entry === inventory.items[i])
    && (containers ?? []).every((c, i) => c.shell === inventory.containers?.[i]?.shell && c.items.every((entry, j) => entry === inventory.containers?.[i]?.items[j]));
  if (same) return inventory;
  return { ...inventory, items, ...(containers ? { containers } : {}) };
}

/** As operações que ajustam a mesa à definição nova, o que muda para cada dono e o que impede a mudança. */
export function itemEditImpact(state: SessionState, compendium: Compendium, before: Item, after: Item): ItemEditImpact {
  const ops: PatchOp[] = [];
  const owners: ItemOwnerImpact[] = [];
  const blocked = publishedItemChangeProblem(before, after);
  if (blocked) return { ops, owners, problem: blocked };
  for (const spell of compendium.spells) for (const requirement of spell.materialRequirements ?? []) {
    if (requirement.itemId !== after.id) continue;
    const problem = spellMaterialDefinitionProblem(requirement, after);
    if (problem) return { ops, owners, problem: spell.name + ': ' + problem };
  }
  let problem: string | undefined;

  /** Confere um dono: se as cópias mudaram, grava e anota o que mudou. */
  const visit = (owner: string, inventory: Inventory, write: (next: Inventory) => PatchOp[]) => {
    const fix = reconciler(before, after, compendium);
    const next = reconcileInventory(inventory, fix.entry);
    problem ??= fix.problem === undefined ? undefined : `${owner}: ${fix.problem}`;
    if (next === inventory) return;
    ops.push(...write(next));
    owners.push({ owner, changes: fix.changes });
  };

  for (const character of Object.values(state.characters)) {
    visit(character.name, character.inventory, (inventory) => [{ op: 'replace', path: toPointer('characters', character.id, 'inventory'), value: inventory }]);
  }
  for (const token of Object.values(state.tokens)) {
    const npc = token.npcInventory;
    if (!npc) continue;
    visit(token.name, npc.inventory, (inventory) => [{ op: 'replace', path: toPointer('tokens', token.id, 'npcInventory'), value: { ...npc, inventory, revision: npc.revision + 1 } }]);
  }
  for (const group of Object.values(state.groups ?? {})) {
    visit(`Grupo ${group.name}`, group.inventory, (inventory) => [{ op: 'replace', path: toPointer('groups', group.id), value: { ...group, inventory, revision: group.revision + 1 } }]);
  }
  for (const vehicle of Object.values(state.vehicles ?? {})) {
    visit(`Veículo ${vehicle.name}`, vehicle.cargo, (cargo) => [{ op: 'replace', path: toPointer('vehicles', vehicle.id), value: { ...vehicle, cargo, revision: vehicle.revision + 1 } }]);
  }
  for (const encounter of Object.values(state.encounters ?? {})) {
    const owner = `Encontro ${encounter.name}`;
    const fix = reconciler(before, after, compendium);
    // O equipamento e o saque do modelo do encontro guardam só a variante, o item base e a magia.
    const row = <T extends { itemId: string; variantId?: string | undefined; baseItemId?: string | undefined; spellId?: string | undefined; quantity: number }>(source: T): T => {
      if (source.itemId !== after.id) return source;
      const input: InventoryEntry = { instanceId: 'blueprint', itemId: source.itemId, quantity: source.quantity, equipped: false, attuned: false,
        ...(source.variantId !== undefined ? { variantId: source.variantId } : {}),
        ...(source.baseItemId !== undefined ? { baseItemId: source.baseItemId } : {}),
        ...(source.spellId !== undefined ? { spellId: source.spellId } : {}) };
      const entry = fix.entry(input);
      if (entry === input) return source;
      const next = { ...source };
      delete next.variantId; delete next.baseItemId; delete next.spellId;
      return { ...next, ...(entry.variantId !== undefined ? { variantId: entry.variantId } : {}), ...(entry.baseItemId !== undefined ? { baseItemId: entry.baseItemId } : {}), ...(entry.spellId !== undefined ? { spellId: entry.spellId } : {}) };
    };
    const inventory = reconcileInventory(encounter.inventory, fix.entry);
    const blueprint = encounter.blueprint && {
      variants: encounter.blueprint.variants.map((variant) => ({ ...variant, enemies: variant.enemies.map((enemy) => ({ ...enemy, equipment: enemy.equipment.map(row) })), loot: variant.loot.map(row) })),
    };
    problem ??= fix.problem === undefined ? undefined : `${owner}: ${fix.problem}`;
    const blueprintChanged = blueprint !== undefined && fix.changes.length > 0 && JSON.stringify(blueprint) !== JSON.stringify(encounter.blueprint);
    if (inventory === encounter.inventory && !blueprintChanged) continue;
    ops.push({ op: 'replace', path: toPointer('encounters', encounter.id), value: { ...encounter, inventory, ...(blueprint ? { blueprint } : {}), revision: encounter.revision + 1 } });
    owners.push({ owner, changes: fix.changes });
  }
  return problem ? { ops: [], owners, problem } : { ops, owners };
}
