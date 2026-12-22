import { isDeepStrictEqual } from 'node:util';
import { availableSpellSlots, currentHitPoints, pruneSelections, validWizardPreparation, type Compendium, type DerivedSheet } from 'rules-engine';
import type { SessionCharacter, SessionState } from '../../shared/protocol';
import type { StudioMigrationPreview } from '../../shared/compendium-studio';
import { spellClassOptions } from '../../shared/spell-class-sources';
import { deriveSessionCharacter } from '../character-sheet';

interface CharacterRevisionPlan {
  trees: WeakSet<object>;
  characters: StudioMigrationPreview['characters'];
  confirmed: unknown[];
  mapIds: string[];
  problem?: string;
}

function buildTrees(character: SessionCharacter): object[] {
  return [character.steps, ...(character.wizardPreparation ? [character.wizardPreparation] : []),
    ...(character.druidPreparation ? [character.druidPreparation] : []),
    ...(character.spellClassSources ? [character.spellClassSources] : [])];
}

function collect(root: unknown, ids: ReadonlySet<string>, out: Set<string>): void {
  const stack: unknown[] = [root];
  while (stack.length) {
    const value = stack.pop();
    if (typeof value === 'string' && ids.has(value)) out.add(value);
    else if (value !== null && typeof value === 'object') {
      for (const [key, child] of Object.entries(value)) {
        if (ids.has(key)) out.add(key);
        stack.push(child);
      }
    }
  }
}

/** Não inclui candidatos de escolhas pendentes nem opções de nível futuro,
 * que não representam regras escolhidas pelo personagem. */
function learnedIds(sheet: DerivedSheet): string[] {
  return [sheet.speciesId, sheet.backgroundId, ...sheet.classes.flatMap(row => [row.classId, row.subclassId]),
    ...sheet.feats.map(row => row.featId), ...sheet.spellcasting.classes.flatMap(row => [...row.cantrips, ...row.spells]),
    ...sheet.spellcasting.granted.map(row => row.spellId), ...sheet.spellcasting.castable.map(row => row.spellId)]
    .filter((id): id is string => id !== undefined);
}
const pendingKey = (choice: DerivedSheet['pending'][number]) =>
  JSON.stringify([choice.stepIndex, choice.source.kind, choice.source.id, choice.choiceId, choice.count, choice.options.pick]);
const sourceKey = (source: { kind: string; id: string }) => source.kind + ':' + source.id;
function hasLoss(before: readonly string[], after: readonly string[]): boolean {
  const remaining = new Set(after);
  return before.some(id => !remaining.has(id));
}

/** Mantém escolhas explícitas e reservas gastas. A ficha pode mudar, mas
 * não se resolve uma escolha no lugar do jogador nem se reseta um recurso. */
function characterProblem(state: SessionState, character: SessionCharacter, old: DerivedSheet, next: DerivedSheet,
  prior: Compendium, prospective: Compendium): string | undefined {
  if (character.form || character.concentration || state.rest?.characterIds.includes(character.id) ||
      character.crafting.length || Object.keys(character.marks).length) {
    return 'encerre forma, Concentração, descanso, fabricação ou marcas antes de trocar as regras.';
  }
  if (!isDeepStrictEqual(pruneSelections(character.steps, prior), pruneSelections(character.steps, prospective))) {
    return 'a revisão invalidaria escolhas existentes.';
  }
  const previousIssues = new Set(old.issues.map(issue => JSON.stringify(issue)));
  if (next.issues.some(issue => !previousIssues.has(JSON.stringify(issue))) || (old.complete && !next.complete)) {
    return 'a ficha ganha erros ou avisos de validação.';
  }
  const previousPending = new Set(old.pending.map(pendingKey));
  if (next.pending.some(choice => !previousPending.has(pendingKey(choice)))) return 'a revisão exige novas escolhas.';
  if (old.level !== next.level || !isDeepStrictEqual(old.classes, next.classes) || old.size !== next.size) {
    return 'nível, classes ou tamanho da ficha mudariam.';
  }
  if ((currentHitPoints(old.hpMax.total, character.hp) === 0) !== (currentHitPoints(next.hpMax.total, character.hp) === 0)) {
    return 'a alteração de PV mudaria o estado de 0 PV.';
  }
  if (hasLoss(old.feats.map(row => row.featId), next.feats.map(row => row.featId)) ||
      hasLoss(old.knownForms.map(row => row.monsterId), next.knownForms.map(row => row.monsterId))) return 'um talento ou forma conhecida seria perdido.';
  for (const cls of old.spellcasting.classes) {
    const current = next.spellcasting.classes.find(row => row.classId === cls.classId);
    if (!current || hasLoss(cls.cantrips, current.cantrips) || hasLoss(cls.spells, current.spells) ||
        hasLoss(cls.preparedSpellIds ?? [], current.preparedSpellIds ?? [])) return 'uma magia conhecida ou preparada seria perdida.';
  }
  if (hasLoss(old.spellcasting.granted.map(row => row.spellId + ':' + sourceKey(row.source)),
      next.spellcasting.granted.map(row => row.spellId + ':' + sourceKey(row.source)))) return 'uma magia concedida seria perdida.';
  for (const spell of old.spellcasting.castable) {
    const current = next.spellcasting.castable.find(row => row.spellId === spell.spellId);
    if (!current || current.level !== spell.level) return 'uma magia conjurável desapareceria ou mudaria de círculo.';
  }

  for (const [classId, preparation] of [['wizard', character.wizardPreparation], ['druid', character.druidPreparation]] as const) {
    if (!preparation) continue;
    const c = next.spellcasting.classes.find(row => row.classId === classId);
    const previous = old.spellcasting.classes.find(row => row.classId === classId);
    if (!c || !previous || (validWizardPreparation(previous.spells, previous.preparedSpells, preparation.spellIds) &&
        !validWizardPreparation(c.spells, c.preparedSpells, preparation.spellIds))) return 'a preparação de magias deixaria de ser válida.';
  }
  for (const [spellId, classId] of Object.entries(character.spellClassSources ?? {})) {
    if (spellClassOptions(old.spellcasting, spellId).some(option => option.classId === classId) &&
      !spellClassOptions(next.spellcasting, spellId).some(option => option.classId === classId)) return 'a associação de classe de uma magia deixaria de ser válida.';
  }

  for (const [die, spent] of Object.entries(character.hitDiceSpent)) {
    if (spent > 0 && old.hitDice.some(row => String(row.die) === die) && !next.hitDice.some(row => String(row.die) === die)) return 'uma reserva de Dados de Vida usada seria removida.';
  }
  const oldSlots = availableSpellSlots(old.spellcasting, character.spellSlotsSpent);
  const newSlots = availableSpellSlots(next.spellcasting, character.spellSlotsSpent);
  for (const [level, spent] of Object.entries(character.spellSlotsSpent.byLevel)) {
    if (spent > 0 && oldSlots.levels.some(pool => String(pool.level) === level) &&
        !newSlots.levels.some(pool => String(pool.level) === level)) return 'uma reserva de espaços de magia usada seria removida.';
  }
  if (character.spellSlotsSpent.pact > 0 && oldSlots.pact && (!newSlots.pact || oldSlots.pact.level !== newSlots.pact.level)) {
    return 'a reserva de pacto usada mudaria de círculo ou seria removida.';
  }
  if (Object.values(character.spellSlotsSpent.created ?? {}).some(count => count > 0) &&
      !isDeepStrictEqual(old.slotConversion, next.slotConversion)) return 'a origem dos espaços de magia criados mudou.';
  for (const id of Object.keys(character.resourcesSpent)) {
    const a = old.resources.find(resource => resource.id === id);
    const b = next.resources.find(resource => resource.id === id);
    if ((a || b) && (!a || !b || a.recharge !== b.recharge || sourceKey(a.source) !== sourceKey(b.source))) return 'um recurso gasto mudou de identidade ou recuperação: ' + id;
  }
  return undefined;
}

export function characterRevisionImpact(state: SessionState, prior: Compendium, prospective: Compendium,
  ids: ReadonlySet<string>): CharacterRevisionPlan {
  const result: CharacterRevisionPlan = { trees: new WeakSet(), characters: [], confirmed: [], mapIds: [] };
  if (!ids.size) return result;
  const affected = new Set<string>();
  for (const character of Object.values(state.characters)) {
    const trees = buildTrees(character);
    const matched = new Set<string>();
    for (const tree of trees) collect(tree, ids, matched);
    const old = deriveSessionCharacter(character, prior);
    const next = deriveSessionCharacter(character, prospective);
    for (const id of [...(old ? learnedIds(old) : []), ...(next ? learnedIds(next) : [])]) if (ids.has(id)) matched.add(id);
    if (!matched.size) continue;
    if (!old || !next) return { ...result, problem: character.name + ': a ficha ainda não pode ser validada.' };
    const problem = characterProblem(state, character, old, next, prior, prospective);
    if (problem) return { ...result, problem: character.name + ': ' + problem };
    for (const tree of trees) result.trees.add(tree);
    affected.add(character.id);
    const changes: string[] = [];
    if (old.hpMax.total !== next.hpMax.total) changes.push('PV máximos ' + String(old.hpMax.total) + ' → ' + String(next.hpMax.total) + '; dano mantido');
    if (old.ac.total !== next.ac.total) changes.push('CA ' + String(old.ac.total) + ' → ' + String(next.ac.total));
    if (!isDeepStrictEqual(old.spellcasting.slots, next.spellcasting.slots) || !isDeepStrictEqual(old.spellcasting.pactSlots, next.spellcasting.pactSlots)) {
      changes.push('espaços de magia atualizados, gastos mantidos');
    }
    if (!isDeepStrictEqual(old.resources, next.resources)) changes.push('recursos derivados atualizados, gastos mantidos');
    changes.push('escolhas e estado preservados');
    result.characters.push({ id: character.id, name: character.name, rules: matched.size, changes });
    result.confirmed.push({ id: character.id, rules: [...matched].sort(), baseScores: character.baseScores, steps: character.steps,
      inventory: character.inventory, conditions: character.conditions, adjustments: character.adjustments, hp: character.hp,
      hitDiceSpent: character.hitDiceSpent, resourcesSpent: character.resourcesSpent, spellSlotsSpent: character.spellSlotsSpent,
      wizardPreparation: character.wizardPreparation, druidPreparation: character.druidPreparation, spellClassSources: character.spellClassSources,
      changes });
  }
  result.mapIds = [...new Set(Object.values(state.tokens).filter(token => token.characterId !== null && affected.has(token.characterId)).map(token => token.mapId))];
  return result;
}
