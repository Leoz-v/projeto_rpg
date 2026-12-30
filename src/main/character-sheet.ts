import { type Character, type Compendium, crLabel, deriveSheet, filterSpellMaterials, itemActivities, planActivityCosts, planSpellMaterials, type DerivedSheet, type Grant, type LevelGrants, type ToolCheckTarget } from 'rules-engine';
import { type HomebrewRules, resolveHomebrewRules } from 'rules-engine/schemas';
import type { CharacterSheetView, CreationOptions, InventoryItemDetail, SpellPresentation } from '../shared/ipc';
import type { SessionCharacter } from '../shared/protocol';
import { progressionSources } from './progression-sources';
import { featureConditionReferences } from './sheet-condition-reference';
import { presentSpell } from './spell-presentation';
import { inventoryBaseDefinitionId } from '../shared/inventory-definition-prose';
import { spellClassChoices } from '../shared/spell-class-sources';

/**
 * Ficha de um personagem da mesa para a tela. O processo main só orquestra:
 * monta a entrada do motor a partir das escolhas que estão no estado da
 * sessão e devolve a ficha calculada, com os nomes e descrições do compêndio
 * que a tela precisa exibir (o pacote da tela não carrega o compêndio, nota 0022).
 * Como o cálculo é determinístico, Host e jogadores chegam à mesma ficha.
 */

/** Id usado na entrada do motor: os ids da sessão são UUID e o motor usa snake_case. */
const ENGINE_CHARACTER_ID = 'character';

interface Index {
  names: Map<string, string>;
  /** Texto para ajudar a escolher (talentos, magias, subclasses). */
  details: Map<string, string>;
}

const features = (grants: readonly Grant[]): string[] =>
  grants.flatMap((g) => (g.kind === 'feature' ? [`${g.feature.name}: ${g.feature.description}`] : []));
const featureNames = (levels: LevelGrants): string[] =>
  levels.flatMap((l) => l.grants.flatMap((g) => (g.kind === 'feature' ? [`${g.feature.name} (nível ${l.level})`] : [])));

const SPELL_LEVEL = (level: number): string => (level === 0 ? 'Truque' : `Nível ${level}`);

function buildIndex(compendium: Compendium): Index {
  const names = new Map<string, string>();
  const groups = [compendium.items, compendium.species, compendium.backgrounds, compendium.feats, compendium.classes, compendium.subclasses, compendium.spells, compendium.creatures];
  for (const group of groups) for (const entry of group) if (!names.has(entry.id)) names.set(entry.id, entry.name);

  // Opções nomeadas de escolhas (linhagens, invocações, estilos), em qualquer profundidade.
  const visit = (grants: readonly Grant[]): void => {
    for (const g of grants) {
      if (g.kind !== 'choice' || g.options.pick !== 'option') continue;
      for (const o of g.options.options) {
        if (!names.has(o.id)) names.set(o.id, o.name);
        visit(o.grants);
        for (const l of o.levels) visit(l.grants);
      }
    }
  };
  const levelled = [...compendium.species, ...compendium.backgrounds, ...compendium.classes, ...compendium.subclasses];
  for (const source of levelled) for (const l of source.levels) visit(l.grants);
  for (const c of compendium.classes) visit([...c.startingGrants, ...c.multiclassGrants]);
  for (const f of compendium.feats) visit(f.grants);
  visit(compendium.creation.grants);

  const details = new Map<string, string>();
  for (const feat of compendium.feats) details.set(`feat:${feat.id}`, [feat.description, ...features(feat.grants)].filter(Boolean).join('\n\n'));
  for (const spell of compendium.spells) {
    const tags = [spell.concentration ? 'concentração' : '', spell.ritual ? 'ritual' : ''].filter(Boolean).join(', ');
    details.set(`spell:${spell.id}`, `${SPELL_LEVEL(spell.level)} · ${spell.school}${tags ? ` (${tags})` : ''}\n${spell.castingTime} · ${spell.range} · ${spell.duration}\n\n${spell.description}`);
  }
  // As Feras do Wild Shape (nota 0121): o Nível de Desafio, a CA, os PV e os deslocamentos.
  for (const c of compendium.creatures) {
    const speeds = Object.entries(c.speed).flatMap(([kind, feet]) => (typeof feet === 'number' ? [`${kind === 'walk' ? '' : `${kind} `}${feet} ft`] : []));
    details.set(`creature:${c.id}`, `ND ${crLabel(c.cr)} · CA ${c.ac} · ${c.hp.average} PV · ${speeds.join(', ')}`);
  }
  for (const sub of compendium.subclasses) details.set(`subclass:${sub.id}`, [sub.description, featureNames(sub.levels).join('\n')].filter(Boolean).join('\n\n'));
  return { names, details };
}

const indexes = new WeakMap<Compendium, Index>();

function indexOf(compendium: Compendium): Index {
  let index = indexes.get(compendium);
  if (!index) {
    index = buildIndex(compendium);
    indexes.set(compendium, index);
  }
  return index;
}

/** Ids do compêndio que a ficha cita sem nome. */
function referencedIds(sheet: DerivedSheet): string[] {
  const ids: (string | undefined)[] = [sheet.speciesId, sheet.backgroundId];
  for (const c of sheet.classes) ids.push(c.classId, c.subclassId);
  for (const t of sheet.proficiencies.tools) ids.push(t.id);
  for (const c of sheet.spellcasting.classes) ids.push(c.classId, ...c.cantrips, ...c.spells);
  for (const g of sheet.spellcasting.granted) ids.push(g.spellId);
  ids.push(...sheet.spellcasting.castable.map((spell) => spell.spellId));
  ids.push(...sheet.weaponMasteries, ...sheet.knownForms.map((f) => f.monsterId), sheet.form?.monsterId);
  for (const offer of sheet.equipmentGrants ?? []) for (const item of offer.grant.items) ids.push(item.itemId, item.baseItemId, item.spellId);
  const grantRefs = (grants: readonly Grant[]): void => {
    for (const grant of grants) {
      if (grant.kind === 'equipment') for (const item of grant.items) ids.push(item.itemId, item.baseItemId, item.spellId);
      if (grant.kind === 'choice' && grant.options.pick === 'option') for (const option of grant.options.options) {
        grantRefs(option.grants); for (const level of option.levels) grantRefs(level.grants);
      }
    }
  };
  for (const p of sheet.pending) {
    if (p.options.pick !== 'option') ids.push(...p.candidates);
    else for (const option of p.options.options) grantRefs(option.grants);
  }
  return ids.filter((id): id is string => id !== undefined);
}

/** Chave de `details` para os candidatos de uma escolha: talentos, magias e subclasses. */
const DETAIL_KIND = { feat: 'feat', spell: 'spell', subclass: 'subclass', beast_form: 'creature' } as const;

const sheetViews = new WeakMap<Compendium, WeakMap<SessionCharacter, CharacterSheetView>>();

/**
 * A ficha de um registro. O registro é imutável (cada patch gera outro), então
 * o resultado é guardado por compêndio e registro (nota 0265): quem recebe a
 * ficha não pode alterá-la. O teste de ferramenta pedido na hora não é guardado.
 */
export function characterSheet(record: SessionCharacter, compendium: Compendium, requestedToolCheck?: ToolCheckTarget, homebrewRules?: HomebrewRules): CharacterSheetView {
  const spellMaterialsRule = resolveHomebrewRules(homebrewRules).spellMaterials;
  if (requestedToolCheck !== undefined || spellMaterialsRule !== 'srd') {
    return computeSheet(record, compendium, requestedToolCheck, spellMaterialsRule);
  }
  let views = sheetViews.get(compendium);
  if (!views) {
    views = new WeakMap();
    sheetViews.set(compendium, views);
  }
  let view = views.get(record);
  if (!view) {
    view = computeSheet(record, compendium, undefined, 'srd');
    views.set(record, view);
  }
  return view;
}

/** Cálculo nativo compartilhado com a validação de uma revisão de compêndio. */
export function deriveSessionCharacter(record: SessionCharacter, compendium: Compendium, requestedToolCheck?: ToolCheckTarget): DerivedSheet | null {
  if (record.baseScores === null) return null;
  const character: Character = { id: ENGINE_CHARACTER_ID, name: record.name, baseScores: record.baseScores, steps: record.steps };
  // O motor usa ids snake_case; a ordem dos ajustes é estável no estado.
  const adjustments = record.adjustments.flatMap((a, i) => a.suspendedEffects ? [] : [{ id: `adjustment_${i + 1}`, name: a.name, effects: a.effects, ...(a.weapon !== undefined ? { weapon: a.weapon } : {}) }]);
  // A forma ativa (Wild Shape, Shapechange; nota 0121): o bloco da criatura por cima da ficha.
  const creature = record.form ? compendium.creatures.find((c) => c.id === record.form?.monsterId) : undefined;
  const form = record.form && creature ? { creature, keepMental: record.form.keepMental, keepItems: record.form.keepItems } : undefined;
  return deriveSheet({ character, inventory: record.inventory, adjustments, compendium, conditions: record.conditions, movementEncumbrance: record.movementEncumbrance, wizardPreparedSpells: record.wizardPreparation?.spellIds, druidPreparedSpells: record.druidPreparation?.spellIds, ...(form ? { form } : {}) }, requestedToolCheck);
}

function computeSheet(record: SessionCharacter, compendium: Compendium, requestedToolCheck?: ToolCheckTarget, spellMaterialsRule: HomebrewRules['spellMaterials'] = 'srd'): CharacterSheetView {
  const sheet = deriveSessionCharacter(record, compendium, requestedToolCheck);
  if (!sheet) return { sheet: null, names: {}, details: {} };
  const index = indexOf(compendium);
  const names: Record<string, string> = {};
  // As seleções já feitas, para a lista de escolhas (com a opção de desfazer).
  const chosen = record.steps.flatMap((step) => step.selections.flatMap((sel) => [sel.source.id, ...sel.picks]));
  const claimedItemIds = (record.equipmentClaims ?? []).flatMap(claim => claim.grant.items.flatMap(item => [item.itemId, item.baseItemId, item.spellId].filter((id): id is string => id !== undefined)));
  for (const id of [...referencedIds(sheet), ...chosen, ...claimedItemIds]) {
    const name = index.names.get(id);
    if (name !== undefined) names[id] = name;
  }
  const details: Record<string, string> = {};
  for (const p of sheet.pending) {
    const kind = p.options.pick === 'feat' || p.options.pick === 'spell' || p.options.pick === 'subclass' || p.options.pick === 'beast_form' ? DETAIL_KIND[p.options.pick] : undefined;
    if (!kind) continue;
    for (const id of p.candidates) {
      const text = index.details.get(`${kind}:${id}`);
      if (text) details[id] = text;
    }
  }
  // Inclui as magias já conhecidas, concedidas e conjuráveis, não só as escolhas pendentes.
  const spellIds = new Set([
    ...sheet.spellcasting.classes.flatMap((c) => [...c.cantrips, ...c.spells]),
    ...sheet.spellcasting.granted.map((g) => g.spellId),
    ...sheet.spellcasting.castable.map((s) => s.spellId),
  ]);
  const spellDetails: Record<string, SpellPresentation> = {};
  for (const spell of compendium.spells) {
    if (spellIds.has(spell.id)) {
      const plan = planSpellMaterials(filterSpellMaterials(spell.materialRequirements ?? [], spellMaterialsRule), record.form && !record.form.keepItems ? undefined : record.inventory, id => compendium.items.find(item => item.id === id));
      spellDetails[spell.id] = { ...presentSpell(spell, true, undefined, compendium.classes),
        ...(plan.statuses.length ? { materialSupplies: plan.statuses, ...(plan.problem ? { materialProblem: plan.problem } : {}) } : {}) };
    }
  }
  for (const id of spellIds) {
    const description = index.details.get(`spell:${id}`);
    if (description !== undefined) details[id] ??= description;
  }
  // A ficha já validou/resolveu as entradas; só publica metadados das cópias presentes nela.
  const inventoryDetails = new Map<string, InventoryItemDetail>();
  const definitions = new Map(compendium.items.map((item) => [item.id, item]));
  const entries = new Map(record.inventory.items.map((entry) => [entry.instanceId, entry]));
  for (const line of sheet.inventory) {
    const entry = entries.get(line.instanceId);
    const definition = entry && definitions.get(entry.itemId);
    if (!entry || !definition || line.kind === undefined) continue;
    const baseId = inventoryBaseDefinitionId(definition, entry.baseItemId);
    const base = baseId === undefined ? undefined : definitions.get(baseId);
    inventoryDetails.set(line.instanceId, {
      definition,
      ...(entry.appearance?.artwork ? { image: `vtt-asset://${entry.appearance.artwork}` } : {}),
      ...(entry.appearance?.description === undefined ? {} : { copyDescription: entry.appearance.description }),
      ...(base === undefined ? {} : { base }),
      ...(entry.variantId === undefined ? {} : { variantId: entry.variantId }),
    });
  }
  const inventory = sheet.inventory.map(line => {
    const definition = definitions.get(line.itemId);
    const entry = entries.get(line.instanceId);
    if (!line.activities || !entry || !definition) return line;
    const declared = itemActivities(definition, entry.variantId);
    return { ...line, activities: line.activities.map(activity => {
      const costs = declared.find(row => row.id === activity.id)?.costs;
      if (!costs?.length) return activity;
      const plan = planActivityCosts(costs, entry.instanceId, record.inventory, sheet, record.spellSlotsSpent, record.resourcesSpent, id => definitions.get(id));
      return { ...activity, costs: plan.statuses, problem: activity.problem ?? plan.problem };
    }) };
  });
  const progression = progressionSources(record, sheet, compendium);
  const featureReferences = featureConditionReferences(sheet);
  return { sheet: { ...sheet, inventory }, names, details, pactClassIds: compendium.classes.filter(c => c.spellcasting?.progression === 'pact' && sheet.spellcasting.classes.some(entry => entry.classId === c.id)).map(c => c.id), ...(Object.keys(featureReferences).length ? { featureConditionReferences: featureReferences } : {}), spellClassChoices: spellClassChoices(sheet.spellcasting), ...(progression.length ? { progressionSources: progression } : {}), ...(spellIds.size ? { spellDetails } : {}), ...(inventoryDetails.size ? { inventoryDetails: Object.fromEntries(inventoryDetails) } : {}) };
}

/** Espécies, antecedentes e classes para os primeiros passos da criação. */
export function creationOptions(compendium: Compendium): CreationOptions {
  const byName = <T extends { name: string }>(list: readonly T[]): T[] => [...list].sort((a, b) => a.name.localeCompare(b.name, 'en'));
  const { names } = indexOf(compendium);
  return {
    species: byName(compendium.species).map((s) => ({ id: s.id, name: s.name, sizes: s.sizes, speed: s.speed, traits: featureNames(s.levels) })),
    backgrounds: byName(compendium.backgrounds).map((b) => ({
      id: b.id,
      name: b.name,
      abilityOptions: b.abilityOptions,
      traits: b.levels.flatMap((l) => l.grants.flatMap((g) => (g.kind === 'feat' ? [`Talento: ${names.get(g.featId) ?? g.featId}`] : []))),
    })),
    classes: byName(compendium.classes).map((c) => ({
      id: c.id,
      name: c.name,
      hitDie: c.hitDie,
      primaryAbilities: c.primaryAbilities,
      traits: featureNames(c.levels.filter((l) => l.level === 1)),
    })),
    originFeats: byName(compendium.feats.filter((f) => f.category === 'origin')).map((f) => ({ id: f.id, name: f.name })),
    tools: byName(compendium.items.filter((i) => i.kind === 'tool')).map((t) => ({ id: t.id, name: t.name })),
  };
}


/** Apresentação Tidy de itens não identificados. Não altera cálculos, ações
 * autoritativas ou a definição compartilhada pelo catálogo. Não é uma barreira
 * de privacidade de rede: o cliente ainda deriva regras a partir do inventário. */
export function presentItemIdentification(view: CharacterSheetView, record: SessionCharacter): CharacterSheetView {
  const concealed = new Map([...record.inventory.items, ...(record.inventory.containers ?? []).flatMap(container => [container.shell, ...container.items])].flatMap(entry =>
    entry.identification?.identified === false ? [[entry.instanceId, entry.identification] as const] : []));
  if (!view.sheet || !concealed.size) return view;
  const inventory = view.sheet.inventory.map(line => {
    const appearance = concealed.get(line.instanceId);
    if (!appearance) return line;
    return {
      instanceId: line.instanceId, itemId: line.itemId, name: appearance.name,
      unidentifiedDescription: appearance.description, quantity: line.quantity, kind: line.kind,
      equipped: line.equipped, attuned: line.attuned, requiresAttunement: false, active: line.active,
      unitWeight: line.unitWeight, totalWeight: line.totalWeight,
    };
  });
  const inventoryDetails = view.inventoryDetails && Object.fromEntries(Object.entries(view.inventoryDetails).filter(([id]) => !concealed.has(id)));
  const attacks = view.sheet.attacks.map(attack => {
    const appearance = concealed.get(attack.instanceId);
    return appearance ? { ...attack, name: appearance.name } : attack;
  });
  const containers = view.sheet.containers?.map(container => {
    const appearance = concealed.get(container.id);
    return { ...container, ...(appearance ? { name: appearance.name, description: appearance.description } : {}),
      items: container.items.map(item => {
        const presentation = concealed.get(item.id);
        return presentation ? { ...item, name: presentation.name } : item;
      }),
    };
  });
  return { ...view, sheet: { ...view.sheet, inventory, attacks, ...(containers ? { containers } : {}) }, ...(inventoryDetails ? { inventoryDetails } : {}) };
}
