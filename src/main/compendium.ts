import { SUGGESTED_ENVIRONMENTS } from 'rules-engine';
import type { MonsterEnvironmentRow } from '../shared/roll-tables';
import { filterSpellMaterials, planSpellMaterials, materialDefinitionAllowed, itemActivities, SKILLS, monsterSkillBreakdown, chargedItem, npcItemCastingSupported, npcItemSpellChoices, npcArmorDefinition, npcWeaponDefinition, CONDITION_NAME, DAMAGE_NAME, effectiveConditions, withoutRevealed, npcHealingUse, npcAccessoryDefenses, npcAccessorySaveEffects, npcAccessoryPassiveEffects, abilityModifier, monsterProficiencyBonus, baseItemOptions, type Compendium, type Creature, creatureSaveBonus, creatureDefenses, creatureVisionProfile, monsterSpells, resolveCreature, scrollSpells, shapeShiftOf, summonView } from 'rules-engine';
import { type HomebrewRules, resolveHomebrewRules } from 'rules-engine/schemas';
import { consumableTypeOf, lootTypeOf, weaponReach } from 'rules-engine/schemas';
import { initialSpellPartIndices, resolveSpellParts } from 'rules-engine/spells';
import { presentSpell, npcComponentExemption } from './spell-presentation';
import { type EffectTargets, npcBlockKey, type ItemSummary, type MonsterAction, type MonsterBlockView, type MonsterSummary, type NpcDefenseView, type SpellCatalogEntry } from '../shared/ipc';
import { homebrewRestoration, type Token } from '../shared/protocol';
import { tokenBlock, tokenCombatDefenses, tokenNpcMovementSpeeds } from './session/token-block';
import { resolveNpcVisionProfile } from './session/vision';
import { npcToolEntries, npcToolSourceCr } from './session/npc-tools';

/**
 * Consultas ao compêndio para a tela. O compêndio fica no processo main (o
 * pacote da tela não o carrega, nota 0022): a tela pede por IPC só o que exibe.
 */

/** Sem acento e em minúsculas, para "dragao" achar "Dragão" e "goblin" achar "Goblin". */
const normalize = (text: string): string => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

/** Monstros cujo nome contém `query`; os que começam com ela vêm primeiro, depois por nome. */
export function searchMonsters(creatures: readonly Creature[], query: string, limit = 20): MonsterSummary[] {
  const q = normalize(query.trim());
  if (q === '') return [];
  return creatures
    .map((c) => ({ c, name: normalize(c.name) }))
    .filter(({ name }) => name.includes(q))
    .sort((a, b) => Number(b.name.startsWith(q)) - Number(a.name.startsWith(q)) || a.c.name.localeCompare(b.c.name, 'en'))
    .slice(0, limit)
    .map(({ c }) => ({ id: c.id, name: c.name, size: c.size[0] ?? 'medium', cr: c.cr, xp: c.xp, ...(c.lairXp !== undefined ? { lairXp: c.lairXp } : {}) }));
}

/** Todas as criaturas, em ordem alfabética, com o ambiente que o app sugere (nota 0327). */
export function monsterEnvironments(creatures: readonly Creature[]): MonsterEnvironmentRow[] {
  return creatures.map(({ id, name, cr }) => ({ id, name, cr, suggested: SUGGESTED_ENVIRONMENTS.get(id) ?? [] })).sort((a, b) => a.name.localeCompare(b.name, 'en'));
}

const RARITY_ORDER = ['common', 'uncommon', 'rare', 'very_rare', 'legendary', 'artifact'];

/** Itens cujo nome contém `query`, com as variantes e os itens base que a tela precisa para escolher. */
/** As magias e armas que podem ter um efeito próprio no mapa (nota 0290). */
export function effectTargets({ spells, items }: Compendium): EffectTargets {
  const named = (list: readonly { id: string; name: string }[]) => list.map(({ id, name }) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, 'en'));
  return { spells: named(spells), weapons: named(items.filter((item) => item.kind === 'weapon' || (item.kind === 'magic_item' && item.category === 'weapon'))) };
}

export function searchItems(compendium: Compendium, query: string, limit = 30): ItemSummary[] {
  const q = normalize(query.trim());
  if (q === '') return [];
  const toolsOnly = q.startsWith('tool:');
  const term = toolsOnly ? q.slice(5).trim() : q;
  return compendium.items
    .map((item) => ({ item, name: normalize(item.name) }))
    .filter(({ item, name }) => toolsOnly ? item.kind === 'tool' && name.includes(term) : q.startsWith('id:') ? item.id === query.trim().slice(3) : name.includes(q))
    .sort((a, b) => Number(b.name.startsWith(term)) - Number(a.name.startsWith(term)) || a.item.name.localeCompare(b.item.name, 'en'))
    .slice(0, limit)
    .map(({ item }): ItemSummary => {
      const variants = item.kind === 'magic_item' && item.variants.length > 0 ? item.variants.map(v => v.id) : [undefined];
      const npcCapabilities = variants.flatMap(variantId => {
        const healing = npcHealingUse(item, variantId) !== undefined;
        const restoration = item.id.startsWith('homebrew_') ? homebrewRestoration(item) : undefined;
        const defense = npcAccessoryDefenses(item, variantId).length > 0;
        const variantRef = variantId === undefined ? {} : { variantId };
        const capabilities: NonNullable<ItemSummary['npcCapabilities']> = [];
        const saveBonus = npcAccessorySaveEffects(item, variantId).length > 0;
        const passive = npcAccessoryPassiveEffects(item, variantId).length > 0;
        const charged = chargedItem(item);
        const casting = npcItemCastingSupported(item) ? { requiresAttunement: item.attunement !== undefined, requiresEquipped: item.casting.carried !== true, ...(item.attunement?.spellcaster ? { requiresSpellcaster: true } : {}), spells: item.casting.spells.flatMap(known => {
          const spell = compendium.spells.find(s => s.id === known.spellId);
          if (!spell) return [];
          const choices = npcItemSpellChoices(item, spell.id, spell.level);
          return choices.length ? [{ spellId: spell.id, name: spell.name, choices }] : [];
        }) } : undefined;
        const activities = [...itemActivities(item, variantId)];
        const basic = { ...variantRef, healing, defense, ...(activities.length ? { activities, ...(item.activation === 'attuned' ? { requiresAttunement: true } : {}) } : {}), ...(restoration ? { restoration: true } : {}), ...(saveBonus ? { saveBonus } : {}), ...(passive ? { passive: true } : {}), ...(charged ? { charges: { max: charged.max, ...(charged.regain ? { regain: charged.regain } : {}) } } : {}), ...(casting?.spells.length ? { casting } : {}) };
        if (activities.length || healing || restoration || defense || saveBonus || passive || charged || casting?.spells.length) capabilities.push(basic);
        const bases = item.kind === 'magic_item' && (item.base?.kind === 'weapon' || item.base?.kind === 'armor') ? baseItemOptions(item, compendium).map(base => base.id) : [undefined];
        for (const baseItemId of bases) {
          const baseRef = baseItemId === undefined ? {} : { baseItemId };
          const ref = { itemId: item.id, ...variantRef, ...baseRef };
          const lookup = (id: string) => compendium.items.find(candidate => candidate.id === id);
          const armor = npcArmorDefinition(ref, item, lookup);
          if (armor) capabilities.push({ ...variantRef, ...baseRef, armor: {
            category: armor.category, base: armor.base, dexterity: armor.dexterity, bonus: armor.bonus, stealth: armor.stealth, requiresAttunement: armor.attunement,
            ...(armor.dexCap !== undefined ? { dexCap: armor.dexCap } : {}),
            ...(armor.strength !== undefined ? { strength: armor.strength } : {}),
          } });
          const definition = npcWeaponDefinition(ref, item, lookup);
          if (!definition) continue;
          const weapon = definition.weapon;
          capabilities.push({ ...variantRef, ...baseRef, healing: false, defense: false, weapon: {
            versatile: !!weapon.versatileDice,
            ...(weapon.attackKind === 'melee' ? { reach: weaponReach(weapon) } : {}),
            ...(weapon.range ? { range: weapon.range } : {}),
            ...(weapon.ammunition ? { ammunition: weapon.ammunition } : {}),
            ...(weapon.properties.includes('thrown') ? { thrown: true } : {}),
            ...(definition.attunement ? { requiresAttunement: true } : {}),
            ...(definition.manual ? { manual: true } : {}),
            ...(definition.attackBonus ? { attackBonus: definition.attackBonus } : {}),
            ...(definition.damageBonus ? { damageBonus: definition.damageBonus } : {}),
            ...(definition.extraDamage.length ? { extraDamage: definition.extraDamage.map(d => d.dice + ' ' + DAMAGE_NAME[d.type]) } : {}),
          } });
        }
        return capabilities;
      });
      const lootType = lootTypeOf(item);
      const loot = lootType && (item.kind === 'gear' || item.kind === 'magic_item')
        ? { lootType, ...(item.lootSubtype ? { lootSubtype: item.lootSubtype } : {}) } : {};
      const consumableType = consumableTypeOf(item);
      const consumable = consumableType && (item.kind === 'gear' || item.kind === 'magic_item')
        ? { consumableType, ...(item.consumableSubtype ? { consumableSubtype: item.consumableSubtype } : {}) } : {};
      const npc = { ...(npcCapabilities.length ? { npcCapabilities } : {}), ...(!materialDefinitionAllowed(item) ? { activityMaterialIneligible: true as const } : {}) };
      if (item.kind !== 'magic_item') {
        const gear = item.kind === 'gear' ? item : undefined;
        const mount = gear?.mount;
        return {
          ...npc, ...loot, ...consumable,
          ...(gear?.rarity ? { rarity: [gear.rarity] } : {}),
          id: item.id,
          name: item.name,
          kind: item.kind,
          ...(item.kind === 'tool' ? { tool: { id: item.id, name: item.name, ability: item.ability, utilize: item.utilize, ...(item.checkBonus === undefined ? {} : { checkBonus: item.checkBonus }) } } : {}),
          attunement: item.activation === 'attuned',
          variants: [],
          bases: [],
          ...(item.cost ? { cost: item.cost } : {}),
          ...(gear?.service ? { service: gear.service.per !== undefined ? { per: gear.service.per } : {} } : {}),
          ...(mount ? { mount: { ...mount, monsterName: compendium.creatures.find((c) => c.id === mount.monsterId)?.name ?? mount.monsterId } } : {}),
        };
      }
      const rarities = item.rarity ? [item.rarity] : item.variants.map((v) => v.rarity);
      const rarity = [...new Set(rarities)].sort((a, b) => RARITY_ORDER.indexOf(a) - RARITY_ORDER.indexOf(b));
      return {
        ...npc, ...loot, ...consumable,
        id: item.id,
        name: item.name,
        kind: item.kind,
        rarity,
        attunement: item.attunement !== undefined,
        ...(item.attunement?.by !== undefined ? { attunementBy: item.attunement.by } : {}),
        variants: item.variants.map((v) => ({ id: v.id, name: v.name, ...(v.scroll ? { spells: scrollSpells(v.scroll, compendium.spells).map((s) => ({ id: s.id, name: s.name })) } : {}) })),
        bases: baseItemOptions(item, compendium).map((b) => ({ id: b.id, name: b.name })),
      };
    });
}

/** Shared presentation of engine-derived defenses, not a second rule implementation. */
function defensePresentation(defenses: ReturnType<typeof creatureDefenses>['defenses']) {
  return {
    resistances: defenses.resistances.map(r => DAMAGE_NAME[r.damageType]),
    vulnerabilities: defenses.vulnerabilities.map(r => DAMAGE_NAME[r.damageType]),
    immunities: defenses.damageImmunities.map(r => DAMAGE_NAME[r.damageType]),
    conditionImmunities: defenses.conditionImmunities.map(c => CONDITION_NAME[c.condition]),
    damageReductions: defenses.damageReductions.map(r => ({ damageType: DAMAGE_NAME[r.damageType], amount: r.amount, source: r.source.name })),
  };
}

/** Bloco inteiro de um monstro; `null` se não existe. */
export function monsterBlock({ creatures, spells, items, classes }: Pick<Compendium, 'creatures' | 'spells'> & Partial<Pick<Compendium, 'items' | 'classes'>>, monsterId: string): MonsterBlockView | null {
  // O bloco dentro de uma magia (nota 0126) também: montado pelo id.
  const creature = resolveCreature(creatures, spells, monsterId);
  return creature ? presentMonsterBlock(creature, spells, items, undefined, creature.cr, classes) : null;
}

/** O bloco de uma criatura qualquer, inclusive o rascunho do editor de criaturas (nota 0240). */
export function presentMonsterBlock(creature: Creature, spells: Compendium['spells'], items: Compendium['items'] = [], token?: Token, sourceCr = creature.cr, classes: Compendium['classes'] = [], homebrewRules?: HomebrewRules): MonsterBlockView {
  const spellMaterialsRule = resolveHomebrewRules(homebrewRules).spellMaterials;
  const stat = (a: keyof Creature['abilities']) => ({ modifier: abilityModifier(creature.abilities[a]), save: creatureSaveBonus(creature, a) });
  const spellList = monsterSpells(creature).flatMap((s) => {
    const spell = spells.find((x) => x.id === s.spellId);
    if (!spell) return [];
    const exemption = npcComponentExemption(creature.actions.find(action => action.id === s.sourceActionId)?.description, s.note);
    const materialPlan = planSpellMaterials(exemption ? [] : filterSpellMaterials(spell.materialRequirements ?? [], spellMaterialsRule), token?.form || token?.shift ? undefined : token?.npcInventory?.inventory, id => items.find(item => item.id === id));
    return [
      {
        spellId: s.spellId,
        name: spell.name,
        level: s.level ?? spell.level,
        concentration: spell.concentration && !s.noConcentration,
        structured: spell.resolution.length > 0,
        presentation: { ...presentSpell(spell, false, { level: s.level ?? spell.level, modifier: s.modifier, exemption }, classes),
          ...(token && materialPlan.statuses.length ? { materialSupplies: materialPlan.statuses, ...(materialPlan.problem ? { materialProblem: materialPlan.problem } : {}) } : {}) },
        effectPreview: {
          parts: resolveSpellParts(spell, { slotLevel: s.level ?? spell.level, characterLevel: 1, modifier: s.modifier }),
          initialParts: initialSpellPartIndices(spell),
          ...(spell.area ? { area: spell.area } : {}),
        },
        casting: { ability: s.ability, modifier: s.modifier, attackBonus: s.attackBonus, saveDc: s.saveDc },
        ...(s.action ? { activation: creature.actions.find(action => action.id === s.action?.id)?.activation } : {}),
        ...(s.note !== undefined ? { note: s.note } : {}),
        ...(s.use ? { use: s.use } : {}),
        ...(s.action ? { action: { id: s.action.id, name: s.action.name, ...(s.action.limit ? { limit: s.action.limit } : {}), ...(s.action.count !== undefined ? { count: s.action.count } : {}) } } : {}),
        ...(s.replaces ? { replaces: s.replaces } : {}),
      },
    ];
  });
  const skillEntries = SKILLS.map(key => {
    const skill = monsterSkillBreakdown(creature, key);
    return {
      key, ability: skill.ability,
      bonus: skill.total,
      listed: skill.listed,
      ...(skill.declared === undefined ? {} : { proficiency: skill.declared }),
      ...(key === 'perception' ? { passive: creature.passivePerception } : {}),
    };
  });
  const base = creatureDefenses(creature);
  const vision = creatureVisionProfile(creature);
  const senseEntries = [
    { sense: 'darkvision', feet: vision.darkvisionFeet },
    { sense: 'blindsight', feet: vision.blindsightFeet },
    { sense: 'tremorsense', feet: vision.tremorsenseFeet },
    { sense: 'truesight', feet: vision.truesightFeet },
  ].filter(entry => entry.feet > 0);
  return { creature, proficiencyBonus: monsterProficiencyBonus(creature.cr), spells: spellList, skillEntries, toolEntries: npcToolEntries(creature, id => items.find(item => item.id === id), token, sourceCr), defenses: { ...defensePresentation(base.defenses), reminders: base.reminders, senseEntries }, abilities: { str: stat('str'), dex: stat('dex'), con: stat('con'), int: stat('int'), wis: stat('wis'), cha: stat('cha') } };
}

/** Ações de ataque e de salvaguarda de um monstro (as de texto e Spellcasting ficam no bloco, para o mestre). */
export function monsterActions({ creatures, spells }: Pick<Compendium, 'creatures' | 'spells'>, monsterId: string): MonsterAction[] {
  const creature = resolveCreature(creatures, spells, monsterId);
  return creature ? presentMonsterActions(creatures, creature) : [];
}

function presentMonsterActions(creatures: Compendium['creatures'], creature: Creature): MonsterAction[] {
  return creature.actions.flatMap((a): MonsterAction[] => {
    const damage = a.kind === 'attack' || a.kind === 'save' ? a.damage.map((d) => ({ dice: d.dice, type: d.type })) : [];
    if (a.kind === 'attack') {
      return [
        {
          kind: 'attack',
          id: a.id,
          name: a.name,
          toHit: a.toHit,
          damage,
          ...(a.reach !== undefined ? { reach: a.reach } : {}),
          ...(a.range !== undefined ? { range: a.range } : {}),
          ...(a.limit ? { limit: a.limit } : {}),
        },
      ];
    }
    if (a.kind === 'save') {
      return [{ kind: 'save', id: a.id, name: a.name, ability: a.ability, dc: a.dc, damage, onSuccess: a.onSuccess, conditions: a.onFailConditions, ...(a.limit ? { limit: a.limit } : {}), ...(a.area ? { area: a.area } : {}) }];
    }
    // Efeitos diretos e o Swallow sem salvaguarda (nota 0097).
    if (a.kind === 'text' && (a.boost || a.swallow)) {
      const summary = a.swallow
        ? `engole quem agarra (${a.swallow.digest.damage.map((d) => d.dice).join(' + ')} por turno)`
        : [a.boost?.tempHp !== undefined ? `${a.boost.tempHp} PV temporários` : '', a.boost?.selfHeal !== undefined ? `cura ${a.boost.selfHeal}` : '', a.boost?.then ? 'e ataca' : '']
            .filter((x) => x !== '')
            .join(', ');
      return [{ kind: 'act', id: a.id, name: a.name, target: a.swallow ? 'other' : (a.boost?.target ?? 'self'), summary, ...(a.limit ? { limit: a.limit } : {}) }];
    }
    // As que criam criaturas (nota 0120).
    if (a.kind === 'text' && a.summon) {
      return [{ kind: 'summon', id: a.id, name: a.name, offer: summonView(a.summon, (id) => creatures.find((c) => c.id === id)), ...(a.limit ? { limit: a.limit } : {}) }];
    }
    return [];
  });
}

/** Calculado somente sobre o token já visível no snapshot local; não revela o inventário de terceiros. */
export function npcDefenseView(compendium: Compendium, token: Token, homebrewRules?: HomebrewRules): NpcDefenseView | null {
  if (token.characterId !== null) return null;
  const creature = tokenBlock(id => resolveCreature(compendium.creatures, compendium.spells, id), token);
  if (!creature) return null;
  const conditions = withoutRevealed(effectiveConditions(token.conditions.active.map(c => c.condition)), token.spellEffects.flatMap(a => a.effects));
  const result = tokenCombatDefenses(creature, token, conditions, id => compendium.items.find(item => item.id === id));
  const { defenses } = result;
  const speedTotals = tokenNpcMovementSpeeds(creature, token, conditions, token.conditions.exhaustion);
  const speed: Creature['speed'] = { ...creature.speed, walk: speedTotals.walk };
  for (const mode of ['fly', 'climb', 'swim', 'burrow'] as const) {
    if (creature.speed[mode] !== undefined || speedTotals[mode] > 0) speed[mode] = speedTotals[mode];
  }
  const vision = resolveNpcVisionProfile(creature, token);
  const senseEntries = [
    { sense: 'normal', feet: vision.blinded ? 0 : vision.normalRangeFeet ?? 0 },
    { sense: 'darkvision', feet: vision.darkvisionFeet },
    { sense: 'magical_darkness', feet: vision.magicalDarknessVisionFeet },
    { sense: 'blindsight', feet: vision.blindsightFeet },
    { sense: 'tremorsense', feet: vision.tremorsenseFeet },
    { sense: 'truesight', feet: vision.truesightFeet },
  ].filter(entry => entry.feet > 0);
  // Do not present a fallback catalog block as a known active form.
  const shape = token.form ? resolveCreature(compendium.creatures, compendium.spells, token.form.monsterId) : undefined;
  const variantBase = token.form ? (token.form.swap ? shape : undefined)
    : token.monsterId !== null ? resolveCreature(compendium.creatures, compendium.spells, token.monsterId) : undefined;
  const shiftDefinition = variantBase ? shapeShiftOf(variantBase)?.shift : undefined;
  const shift = token.shift && shiftDefinition
    ? [shiftDefinition.trueForm, ...shiftDefinition.forms].find(form => form.id === token.shift?.formId) : undefined;
  const formLabel = [token.form?.name, shift?.name].filter(Boolean).join(' · ');
  const missingForm = !!token.form && !shape;
  const missingShift = !!token.shift && !!variantBase && !shift;
  const resolved = missingForm || missingShift ? undefined : {
    key: npcBlockKey(token),
    block: presentMonsterBlock({ ...creature, size: [token.size] }, compendium.spells, compendium.items, token, npcToolSourceCr(creature, token, id => resolveCreature(compendium.creatures, compendium.spells, id)), compendium.classes, homebrewRules),
    actions: presentMonsterActions(compendium.creatures, creature),
    ...(formLabel ? { formLabel } : {}),
  };
  return {
    ...(resolved ? { resolved } : {}),
    baseAc: creature.ac, ac: result.ac, acBreakdown: result.acBreakdown, speed, senseEntries,
    armorCastBlocked: result.armorCastBlocked,
    ...defensePresentation(defenses),
    reminders: result.reminders,
  };
}


/** Apenas entradas do círculo solicitado, sem alterar o catálogo ou a ficha. */
export function spellCatalog(compendium: Compendium, level: number): SpellCatalogEntry[] {
  return compendium.spells.filter(spell => spell.level === level)
    .map(spell => ({ id: spell.id, name: spell.name, level: spell.level, castingTime: spell.castingTime, range: spell.range, description: spell.description, presentation: presentSpell(spell, false, undefined, compendium.classes) }))
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR') || a.id.localeCompare(b.id));
}
