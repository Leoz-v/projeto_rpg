import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { loadSrdCompendium, type Compendium } from 'rules-engine';
import type { Inventory } from 'rules-engine/schemas';
import { applyPatch, type PatchOp } from '../../shared/protocol';
import { itemEditImpact } from '../session/item-edit';
import { creatureCopies, creatureRevisionImpact } from './creature-revision';
import { characterRevisionImpact } from './character-revision';
import { campaignCompendium } from '../campaign-compendium';
import type { ContentPayload, SessionState } from '../../shared/protocol';
import type { StudioMigrationPreview, StudioRevisionPreview } from '../../shared/compendium-studio';

const identity = (entry: ContentPayload): string => entry.kind + ':' + entry.definition.id;

function compare(before: readonly ContentPayload[], after: readonly ContentPayload[]) {
  const old = new Map(before.map(entry => [identity(entry), entry]));
  const next = new Map(after.map(entry => [identity(entry), entry]));
  const removed = before.filter(entry => !next.has(identity(entry)));
  const changed = before.filter(entry => next.has(identity(entry)) && !isDeepStrictEqual(entry, next.get(identity(entry))));
  return { added: after.filter(entry => !old.has(identity(entry))).length, removed, changed,
    unchanged: before.length - removed.length - changed.length };
}

export function studioRevisionSummary(before: readonly ContentPayload[], after: readonly ContentPayload[]): StudioRevisionPreview {
  const diff = compare(before, after);
  return { added: diff.added, removed: diff.removed.length, changed: diff.changed.length, unchanged: diff.unchanged };
}

/** Identidades exatas, inclusive o ID da magia nos blocos montados. Nunca
 * interpreta texto livre nem procura substrings. */
function visitReferences(root: unknown, visit: (id: string) => void, allowedItems?: ReadonlySet<string>, inventoryRows?: WeakSet<object>,
  allowedCreatures?: ReadonlySet<string>, creatureRows?: WeakSet<object>, allowedCharacterIds?: ReadonlySet<string>, characterTrees?: WeakSet<object>): void {
  const stack: { value: unknown; character: boolean }[] = [{ value: root, character: false }];
  while (stack.length) {
    const node = stack.pop();
    if (!node) break;
    const { value } = node;
    if (typeof value === 'string') {
      if (!node.character || !allowedCharacterIds?.has(value)) visit(value);
      const spell = /^spell_block:([^:]+):/.exec(value)?.[1];
      if (spell) visit(spell);
    } else if (value !== null && typeof value === 'object') {
      const character = node.character || (characterTrees?.has(value) ?? false);
      for (const [key, child] of Object.entries(value)) {
        if (!character || !allowedCharacterIds?.has(key)) visit(key);
        if (typeof child === 'string' && ((key === 'itemId' && allowedItems?.has(child) && inventoryRows?.has(value)) ||
            (key === 'monsterId' && allowedCreatures?.has(child) && creatureRows?.has(value)))) continue;
        stack.push({ value: child, character });
      }
    }
  }
}

type ItemCopy = { itemId: string; spellId?: string | undefined };
interface LocatedCopy { location: string; row: ItemCopy }

/** Só estes locais possuem a mesma reconciliação de itens publicados. A
 * exceção de referência vale exclusivamente para o campo itemId das linhas
 * reconhecidas; baseItemId, magia, escolhas e demais referências continuam
 * protegidas, mesmo no interior de um inventário. */
function itemCopies(state: SessionState, ids: ReadonlySet<string>): { rows: WeakSet<object>; copies: Map<string, LocatedCopy[]> } {
  const rows = new WeakSet<object>();
  const copies = new Map<string, LocatedCopy[]>();
  if (!ids.size) return { rows, copies };
  const add = (location: string, row: ItemCopy) => {
    if (!ids.has(row.itemId)) return;
    rows.add(row);
    const list = copies.get(row.itemId) ?? [];
    list.push({ location, row });
    copies.set(row.itemId, list);
  };
  const inventory = (location: string, value: Inventory) => {
    value.items.forEach((row, index) => { add(location + '/items/' + String(index), row); });
    value.containers?.forEach((container, index) => {
      const path = location + '/containers/' + String(index);
      add(path + '/shell', container.shell);
      container.items.forEach((row, itemIndex) => { add(path + '/items/' + String(itemIndex), row); });
    });
  };
  for (const character of Object.values(state.characters)) inventory('characters/' + character.id + '/inventory', character.inventory);
  for (const token of Object.values(state.tokens)) {
    if (token.npcInventory) inventory('tokens/' + token.id + '/npcInventory', token.npcInventory.inventory);
  }
  for (const group of Object.values(state.groups ?? {})) inventory('groups/' + group.id + '/inventory', group.inventory);
  for (const vehicle of Object.values(state.vehicles ?? {})) inventory('vehicles/' + vehicle.id + '/cargo', vehicle.cargo);
  for (const encounter of Object.values(state.encounters ?? {})) {
    const location = 'encounters/' + encounter.id;
    inventory(location + '/inventory', encounter.inventory);
    encounter.blueprint?.variants.forEach((variant, index) => {
      const path = location + '/variants/' + String(index);
      variant.loot.forEach((row, rowIndex) => { add(path + '/loot/' + String(rowIndex), row); });
      variant.enemies.forEach((enemy, enemyIndex) => {
        enemy.equipment.forEach((row, rowIndex) => { add(path + '/enemies/' + String(enemyIndex) + '/equipment/' + String(rowIndex), row); });
      });
    });
  }
  return { rows, copies };
}

interface StudioMigrationPlan {
  ops: PatchOp[];
  problem?: string;
  migration?: StudioMigrationPreview;
  visionMapIds?: string[];
}

/** Protege referências transitivas e resolve apenas as migrações de itens
 * e criaturas contempladas pelos respectivos planos. Nenhum patch é aplicado aqui. */
export function studioRevisionMigration(state: SessionState, before: readonly ContentPayload[], after: readonly ContentPayload[], prospective?: Compendium, previous?: Compendium): StudioMigrationPlan {
  if (state.combat !== null || Object.keys(state.pendingAttacks).length || Object.keys(state.pendingSaves).length) {
    return { ops: [], problem: 'Encerre o combate e as ações pendentes antes de trocar uma revisão.' };
  }
  const overrides = new Set(Object.values(state.content ?? {}).filter(record => record.status === 'published').map(identity));
  const old = before.filter(entry => !overrides.has(identity(entry)));
  const next = after.filter(entry => !overrides.has(identity(entry)));
  const { removed, changed } = compare(old, next);
  const remaining = new Set(next.map(entry => entry.definition.id));
  const missing = new Set(removed.filter(entry => !remaining.has(entry.definition.id)).map(entry => entry.definition.id));
  const affected = new Set([...removed, ...changed].map(entry => entry.definition.id));
  if (!affected.size) return { ops: [] };

  // Uma regra que permanece no catálogo não pode apontar para uma removida.
  for (const entry of next) {
    let missingId: string | undefined;
    visitReferences(entry.definition, id => { if (missing.has(id)) missingId ??= id; });
    if (missingId) return { ops: [], problem: 'Uma regra do pacote depende de uma entrada removida: ' + missingId };
  }

  // Grafo reverso das regras anteriores: uma criatura usada pode depender
  // de uma magia alterada, mesmo sem o ID da magia no token.
  const ids = new Set(old.map(entry => entry.definition.id));
  const reverse = new Map<string, Set<string>>();
  for (const entry of old) {
    const owner = entry.definition.id;
    visitReferences(entry.definition, id => {
      if (id === owner || !ids.has(id)) return;
      let dependents = reverse.get(id);
      if (!dependents) { dependents = new Set(); reverse.set(id, dependents); }
      dependents.add(owner);
    });
  }
  const queue = [...affected];
  const indirect = new Set<string>();
  for (const id of queue) {
    for (const dependent of reverse.get(id) ?? []) {
      indirect.add(dependent);
      if (!affected.has(dependent)) { affected.add(dependent); queue.push(dependent); }
    }
  }
  const candidateItems = new Set(changed.filter(entry => entry.kind === 'item' && !indirect.has(entry.definition.id)).map(entry => entry.definition.id));
  const { rows, copies } = itemCopies(state, candidateItems);
  const allowed = new Set(prospective ? [...copies.keys()] : []);
  const candidateCreatures = new Set(changed.filter(entry => entry.kind === 'creature' && !indirect.has(entry.definition.id)).map(entry => entry.definition.id));
  const creatures = creatureCopies(state, candidateCreatures);
  const allowedCreatures = new Set(prospective ? [...creatures.copies.keys()] : []);
  const nextKeys = new Set(next.map(identity));
  const progression = new Set(old.filter(entry => affected.has(entry.definition.id) && nextKeys.has(identity(entry)) &&
    (entry.kind === 'class' || entry.kind === 'subclass' || entry.kind === 'species' || entry.kind === 'background' || entry.kind === 'feat' || entry.kind === 'spell'))
    .map(entry => entry.definition.id));
  // O mapa anterior vem do mesmo resolvedor; o fallback é o catálogo
  // nativo com as regras anteriores para os consumidores de teste.
  const characters = prospective && progression.size
    ? characterRevisionImpact(state, previous ?? campaignCompendium(loadSrdCompendium(), state.content, before), prospective, progression)
    : undefined;
  if (characters?.problem) return { ops: [], problem: characters.problem };
  let reference: string | undefined;
  for (const [key, value] of Object.entries(state)) {
    if (key === 'compendiumPackages' || key === 'chat') continue;
    visitReferences(value, id => { if (affected.has(id)) reference ??= id; }, allowed, rows, allowedCreatures, creatures.rows, progression, characters?.trees);
    if (reference) return { ops: [], problem: 'Uma entrada alterada ou removida ainda está em uso: ' + reference };
  }
  if (!prospective || (!allowed.size && !allowedCreatures.size && !characters?.characters.length)) return { ops: [] };

  // Cada operação parte do inventário já ajustado pelo item anterior,
  // para nunca sobrescrever mudanças de outro item no mesmo dono.
  const items: StudioMigrationPreview['items'] = [];
  const migratedCreatures: StudioMigrationPreview['creatures'] = [];
  const visionMapIds = new Set<string>(characters?.mapIds ?? []);
  const ops: PatchOp[] = [];
  const nextItems = new Map(next.filter(entry => entry.kind === 'item').map(entry => [entry.definition.id, entry]));
  let working = state;
  const hash = createHash('sha256').update(state.campaign.id);
  if (characters?.characters.length) hash.update(JSON.stringify(characters.confirmed));
  for (const entry of changed) {
    const id = entry.definition.id;
    if (entry.kind !== 'item' || !allowed.has(id)) continue;
    const replacement = nextItems.get(id);
    const located = copies.get(id);
    if (replacement?.kind !== 'item' || !located) return { ops: [], problem: 'Item não encontrado para migração: ' + id };
    const impact = itemEditImpact(working, prospective, entry.definition, replacement.definition);
    if (impact.problem) return { ops: [], problem: impact.problem };
    const changes = [...new Set(impact.owners.flatMap(owner => owner.changes))];
    items.push({ id, name: replacement.definition.name, copies: located.length, changes });
    hash.update(JSON.stringify([entry, replacement, located, impact.ops]));
    ops.push(...impact.ops);
    working = applyPatch(working, impact.ops);
    if (located.some(copy => copy.row.spellId !== undefined)) {
      const updated = itemCopies(working, new Set([id])).copies.get(id) ?? [];
      const byLocation = new Map(updated.map(copy => [copy.location, copy.row]));
      if (located.some(copy => copy.row.spellId !== undefined && byLocation.get(copy.location)?.spellId !== copy.row.spellId)) {
        return { ops: [], problem: replacement.definition.name + ': a troca apagaria uma magia guardada em uma cópia.' };
      }
    }
  }
  const nextCreatures = new Map(next.filter(entry => entry.kind === 'creature').map(entry => [entry.definition.id, entry]));
  for (const entry of changed) {
    const id = entry.definition.id;
    if (entry.kind !== 'creature' || !allowedCreatures.has(id)) continue;
    const replacement = nextCreatures.get(id);
    const located = creatures.copies.get(id);
    if (replacement?.kind !== 'creature' || !located) return { ops: [], problem: 'Criatura não encontrada para migração: ' + id };
    const impact = creatureRevisionImpact(state, entry.definition, replacement.definition, located);
    if (impact.problem) return { ops: [], problem: impact.problem };
    migratedCreatures.push(impact.preview);
    impact.mapIds.forEach(mapId => { visionMapIds.add(mapId); });
    // Somente dados relevantes à verificação; diários e inventários
    // que não são alterados não precisam entrar no hash da criatura.
    const confirmed = located.map(({ location, row, token }) => ({ location, value: token ? {
      id: token.id, name: token.name, mapId: token.mapId, position: token.position, size: token.size,
      monsterId: token.monsterId, characterId: token.characterId, hp: token.hp, dead: token.dead,
      uses: token.uses, npcHitDiceSpent: token.npcHitDiceSpent, conditions: token.conditions,
      summon: token.summon, form: token.form, shift: token.shift, resized: token.resized, concentration: token.concentration,
    } : row }));
    hash.update(JSON.stringify([entry, replacement, confirmed]));
  }
  return { ops: [...new Map(ops.map(op => [op.path, op])).values()],
    migration: { digest: hash.digest('hex'), items, creatures: migratedCreatures, characters: characters?.characters ?? [] }, visionMapIds: [...visionMapIds] };
}

export function studioRevisionProblem(state: SessionState, before: readonly ContentPayload[], after: readonly ContentPayload[]): string | undefined {
  return studioRevisionMigration(state, before, after).problem;
}
