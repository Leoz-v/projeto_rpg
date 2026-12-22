import { isDeepStrictEqual } from 'node:util';
import { LEGENDARY_ACTIONS_ID, monsterSpells, npcHitDice, spaceSquares, type Creature } from 'rules-engine';
import type { SessionState, Token } from '../../shared/protocol';
import type { StudioMigrationPreview } from '../../shared/compendium-studio';

interface LocatedCreature {
  location: string;
  row: { monsterId: string | null };
  token?: Token;
}

export function creatureCopies(state: SessionState, ids: ReadonlySet<string>): { rows: WeakSet<object>; copies: Map<string, LocatedCreature[]> } {
  const rows = new WeakSet<object>();
  const copies = new Map<string, LocatedCreature[]>();
  if (!ids.size) return { rows, copies };
  const add = (copy: LocatedCreature) => {
    const id = copy.row.monsterId;
    if (id === null || !ids.has(id)) return;
    rows.add(copy.row);
    const list = copies.get(id) ?? [];
    list.push(copy);
    copies.set(id, list);
  };
  for (const token of Object.values(state.tokens)) add({ location: 'tokens/' + token.id, row: token, token });
  for (const encounter of Object.values(state.encounters ?? {})) {
    encounter.blueprint?.variants.forEach((variant, index) => {
      variant.enemies.forEach((row, enemyIndex) => {
        add({ location: 'encounters/' + encounter.id + '/variants/' + String(index) + '/enemies/' + String(enemyIndex), row });
      });
    });
  }
  return { rows, copies };
}

/** Os contadores são guardados por identidade e não são resetados. Uma
 * alteração do máximo é permitida (disponíveis nunca menores que zero),
 * mas trocar o tipo de recurso ou reaproveitar o id de outra ação não é. */
function resourceKinds(creature: Creature): Map<string, string[]> {
  const result = new Map<string, string[]>();
  const add = (id: string, kind: string, limit: { recharge: number } | { per: string } | undefined) => {
    if (!limit) return;
    const list = result.get(id) ?? [];
    list.push(kind + ':' + ('recharge' in limit ? 'recharge' : limit.per));
    result.set(id, list);
  };
  for (const action of creature.actions) add(action.id, 'action:' + action.kind, action.limit);
  for (const trait of creature.traits) add(trait.id, 'trait', trait.limit);
  if (creature.legendaryActionUses) add(LEGENDARY_ACTIONS_ID, 'legendary', { per: 'round' });
  for (const spell of monsterSpells(creature)) {
    if (spell.use) add(spell.use.id, 'spell:' + spell.spellId, { per: 'day' });
  }
  return result;
}

function tokenProblem(token: Token, before: Creature, after: Creature, oldResources: Map<string, string[]>, nextResources: Map<string, string[]>, state: SessionState): string | undefined {
  if (token.characterId !== null || token.summon !== null || token.form || token.shift || token.resized || token.concentration) {
    return token.name + ': encerre a invocação, transformação, alteração de tamanho ou Concentração antes de trocar o bloco.';
  }
  if (before.size.includes(token.size) && !after.size.includes(token.size)) {
    return token.name + ': o tamanho em uso não existe no novo bloco.';
  }
  for (const id of Object.keys(token.uses.spent)) {
    const old = oldResources.get(id);
    const next = nextResources.get(id);
    if (!old || !next || old.length !== 1 || next.length !== 1 || old[0] !== next[0]) {
      return token.name + ': a identidade ou recuperação de um recurso gasto mudou (' + id + ').';
    }
  }
  if ((token.npcHitDiceSpent ?? 0) > 0) {
    const old = npcHitDice(before.hp.formula);
    const next = npcHitDice(after.hp.formula);
    if (!old || !next || old.die !== next.die) return token.name + ': o dado de vida já usado tem outro tamanho na revisão.';
  }
  for (const template of Object.values(state.templates)) {
    const source = template.source;
    if (!source || !('tokenId' in source) || source.tokenId !== token.id) continue;
    const old = before.actions.find(action => action.id === source.actionId);
    const next = after.actions.find(action => action.id === source.actionId);
    if (!old || !next || !isDeepStrictEqual(old, next)) return token.name + ': uma área ativa depende de uma ação alterada.';
  }
  return undefined;
}

export function creatureRevisionImpact(state: SessionState, before: Creature, after: Creature, located: readonly LocatedCreature[]):
  { preview: StudioMigrationPreview['creatures'][number]; mapIds: string[]; problem?: string } {
  const preview: StudioMigrationPreview['creatures'][number] = {
    id: after.id, name: after.name, tokens: located.filter(copy => copy.token).length,
    encounters: located.filter(copy => !copy.token).length, changes: [],
  };
  if (before.hp.average !== after.hp.average || before.hp.formula !== after.hp.formula) preview.changes.push('PV das instâncias preservados; novos tokens usam a fórmula nova');
  if (!isDeepStrictEqual(before.size, after.size)) preview.changes.push('tamanho atual preservado');
  if (!isDeepStrictEqual(before.gear, after.gear)) preview.changes.push('equipamento existente preservado');
  if (!isDeepStrictEqual(before.actions, after.actions) || !isDeepStrictEqual(before.traits, after.traits) ||
      !isDeepStrictEqual(before.legendaryActionUses, after.legendaryActionUses)) preview.changes.push('ações e limites atualizados; gastos preservados');
  if (!preview.changes.length) preview.changes.push('estatísticas derivadas atualizadas; instâncias preservadas');
  const oldResources = resourceKinds(before), nextResources = resourceKinds(after);
  const mapIds = new Set<string>();
  for (const copy of located) {
    if (copy.token) {
      const problem = tokenProblem(copy.token, before, after, oldResources, nextResources, state);
      if (problem) return { preview, mapIds: [], problem };
      mapIds.add(copy.token.mapId);
    } else if (spaceSquares(before.size[0] ?? 'medium') !== spaceSquares(after.size[0] ?? 'medium')) {
      return { preview, mapIds: [], problem: after.name + ': a pegada padrão mudou em um modelo de encontro.' };
    }
  }
  return { preview, mapIds: [...mapIds] };
}
