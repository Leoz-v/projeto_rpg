import { homebrewTool, homebrewArmor, homebrewAdvancement, homebrewTimedBuff, homebrewPassiveEffects, homebrewCombat, homebrewChargedCasting, homebrewHealing, homebrewArmorBonus, DraftItemDefinitionSchema, MAX_ITEM_DEFINITION_DRAFTS, MAX_PUBLISHED_ITEM_DEFINITIONS, PublishedItemDefinitionSchema, PublishedItemMetadataPatchSchema, type Intent, type ItemDefinitionPatch, type PatchOp, type Role } from '../../shared/protocol';
import type { Item } from 'rules-engine/schemas';
import { type SessionContext, violation } from './context';

type DraftIntent = Extract<Intent, { kind: 'item_definition.create' | 'item_definition.patch' | 'item_definition.replace' | 'item_definition.remove' | 'item_definition.publish' | 'item_definition.revise' | 'item_definition.fork' }>;

/** Traduz apenas campos com correspondência inequívoca no schema do motor. */
export function patchItemDefinition(item: Item, patch: ItemDefinitionPatch): Item {
  const metadata = {
    ...(patch.name === undefined ? {} : { name: patch.name }),
    ...(patch.description === undefined ? {} : { description: patch.description }),
  };
  let candidate: unknown = { ...item, ...metadata };
  if (patch.details !== undefined) {
    if (item.kind !== 'weapon') throw violation('Detalhes de arma exigem uma arma');
    const d = patch.details;
    const weaponType = d.weaponType;
    if (d.ammunition !== undefined && d.ammunition !== item.ammunition) throw violation('A munição base é imutável');
    if (item.ammunition !== undefined && weaponType?.endsWith('M')) throw violation('Arma de munição deve ser à distância');
    const range = d.rangeNormal !== undefined || d.rangeLong !== undefined
      ? { normal: d.rangeNormal ?? item.range?.normal, long: d.rangeLong ?? item.range?.long }
      : item.range;
    candidate = {
      ...item, ...metadata,
      ...(weaponType === undefined ? {} : {
        category: weaponType.startsWith('simple') ? 'simple' : 'martial',
        attackKind: weaponType.endsWith('M') ? 'melee' : 'ranged',
      }),
      damage: { dice: d.damage ?? item.damage.dice, type: d.damageType ?? item.damage.type },
      versatileDice: d.versatile ?? item.versatileDice,
      range,
      mastery: d.mastery ?? item.mastery,
    };
  }
  if (patch.healing !== undefined || patch.armorClassBonus !== undefined || patch.chargedCasting !== undefined || patch.combat !== undefined || patch.passiveEffects !== undefined || patch.timedBuff !== undefined || patch.advancement !== undefined || patch.armor !== undefined || patch.tool !== undefined) {
    const automationCount = [patch.healing, patch.armorClassBonus, patch.chargedCasting, patch.combat, patch.passiveEffects, patch.timedBuff, patch.advancement, patch.armor, patch.tool].filter(value => value !== undefined).length;
    if (patch.details !== undefined || automationCount !== 1) {
      throw violation('Combinação de automações não suportada');
    }
    if (patch.tool !== undefined) {
      if (homebrewTool(item) === undefined) throw violation('A definição não possui uma ferramenta editável');
      candidate = { ...item, ...metadata, category: patch.tool.category, ability: patch.tool.ability };
    } else if (patch.armor !== undefined) {
      const previous = homebrewArmor(item);
      const armor = patch.armor;
      if (!previous || previous.category !== armor.category) throw violation('A categoria da armadura é imutável');
      const effects = armor.category === 'shield' ? [{ type: 'flat_bonus', target: 'ac', value: armor.baseAc }]
        : [{ type: 'set_base_ac', base: armor.baseAc, abilities: armor.category === 'heavy' ? [] : ['dex'],
          ...(armor.category === 'medium' ? { dexCap: armor.maxDex } : {}) },
          ...(armor.stealthDisadvantage ? [{ type: 'disadvantage', target: 'skill.stealth' }] : [])];
      candidate = { ...item, ...metadata, effects, ...(armor.category === 'heavy' ? { strength: armor.strengthReq } : {}) };
    } else if (patch.healing !== undefined) {
      if (homebrewHealing(item) === undefined) throw violation('A definição não possui uma cura simples editável');
      candidate = { ...item, ...metadata, use: { targets: 'one', parts: [{
        kind: 'heal', dice: patch.healing.dice, ...(patch.healing.temporary ? { temporary: true } : {}),
      }] } };
    } else if (patch.armorClassBonus !== undefined) {
      if (homebrewArmorBonus(item) === undefined) throw violation('A definição não possui um bônus simples de CA editável');
      candidate = { ...item, ...metadata, effects: [{ type: 'flat_bonus', target: 'ac', value: patch.armorClassBonus }] };
    } else if (patch.chargedCasting !== undefined) {
      if (homebrewChargedCasting(item) === undefined) throw violation('A definição não possui uma conjuração com cargas editável');
      const { spellId, cost, max, regainDice } = patch.chargedCasting;
      candidate = { ...item, ...metadata, charges: { max, regainDice }, casting: { spells: [{ spellId, charges: cost }] } };
    } else if (patch.combat !== undefined) {
      const previous = homebrewCombat(item);
      if (!previous || previous.kind !== patch.combat.kind) throw violation('O tipo de uso ofensivo é imutável');
      candidate = { ...item, ...metadata, use: { targets: 'one', parts: [patch.combat] } };
    } else if (patch.passiveEffects !== undefined) {
      if (homebrewPassiveEffects(item) === undefined) throw violation('A definição não possui efeitos passivos editáveis');
      candidate = { ...item, ...metadata, effects: patch.passiveEffects };
    } else if (patch.timedBuff !== undefined) {
      const previous = homebrewTimedBuff(item);
      if (!previous || (previous.healing !== undefined) !== (patch.timedBuff.healing !== undefined)) throw violation('O perfil de cura e efeito temporário é imutável');
      const healing = patch.timedBuff.healing;
      candidate = { ...item, ...metadata, use: { targets: 'one', duration: patch.timedBuff.duration,
        parts: [...(healing ? [{ kind: 'heal', dice: healing.dice, ...(healing.temporary ? { temporary: true } : {}) }] : []),
          { kind: 'buff', effects: patch.timedBuff.effects }] } };
    } else if (patch.advancement !== undefined) {
      if (homebrewAdvancement(item) === undefined) throw violation('A definição não possui avanços fixos editáveis');
      candidate = { ...item, ...metadata, use: { targets: 'one', parts: [{ kind: 'permanent', effects: patch.advancement }] } };
    }
    const executable = PublishedItemDefinitionSchema.safeParse(candidate);
    if (!executable.success) throw violation(executable.error.issues[0]?.message ?? 'Automação inválida');
    return executable.data;
  }
  const parsed = DraftItemDefinitionSchema.safeParse(candidate);
  if (!parsed.success) throw violation('Definição de item inválida: ' + (parsed.error.issues[0]?.message ?? 'revise os campos'));
  return parsed.data;
}

export function mutateItemDefinition(ctx: SessionContext, role: Role, intent: DraftIntent): PatchOp[] {
  ctx.requireGm(role);
  const drafts = ctx.current.itemDefinitionDrafts ?? {};
  if (intent.kind === 'item_definition.revise' || intent.kind === 'item_definition.fork') {
    const published = ctx.current.publishedItemDefinitions ?? {};
    const { publishedId, expectedRevision } = intent.data;
    const current = published[publishedId];
    if (!current || current.revision !== expectedRevision) throw violation('Definição publicada alterada ou indisponível');
    if (intent.kind === 'item_definition.revise') {
      if (current.revision >= 1000000) throw violation('Limite de revisões atingido');
      const metadata = PublishedItemMetadataPatchSchema.safeParse(intent.data.patch);
      if (!metadata.success) throw violation('Somente nome e descrição podem mudar em uma definição publicada');
      const validated = PublishedItemDefinitionSchema.safeParse(patchItemDefinition(current.definition, metadata.data));
      if (!validated.success) throw violation(validated.error.issues[0]?.message ?? 'Definição publicada inválida');
      return [{ op: 'add', path: '/publishedItemDefinitions', value: {
        ...published, [publishedId]: { ...current, revision: current.revision + 1, definition: validated.data },
      } }];
    }
    if (Object.keys(drafts).length >= MAX_ITEM_DEFINITION_DRAFTS) throw violation('Limite de rascunhos atingido');
    const id = ctx.deps.newId();
    const itemId = 'homebrew_' + id.replaceAll('-', '');
    if (drafts[id] || published[id] || ctx.deps.item(itemId) ||
        Object.values(drafts).some(d => d.definition.id === itemId) ||
        Object.values(published).some(d => d.definition.id === itemId)) throw violation('Identificador de item já existe');
    const definition = DraftItemDefinitionSchema.parse({ ...current.definition, id: itemId });
    return [{ op: 'add', path: '/itemDefinitionDrafts', value: { ...drafts, [id]: { id, revision: 1, definition } } }];
  }
  if (intent.kind === 'item_definition.create') {
    if (Object.keys(drafts).length >= MAX_ITEM_DEFINITION_DRAFTS) throw violation('Limite de rascunhos atingido');
    const definition = intent.data.definition;
    if (ctx.deps.item(definition.id) || Object.values(ctx.current.publishedItemDefinitions ?? {}).some(d => d.definition.id === definition.id) || Object.values(drafts).some(d => d.definition.id === definition.id)) {
      throw violation('Identificador de item já existe');
    }
    const id = ctx.deps.newId();
    return [{ op: 'add', path: '/itemDefinitionDrafts', value: { ...drafts, [id]: { id, revision: 1, definition } } }];
  }
  const { draftId, expectedRevision } = intent.data;
  const current = drafts[draftId];
  if (!current || current.revision !== expectedRevision) throw violation('Rascunho alterado ou removido');
  const next = Object.fromEntries(Object.entries(drafts).filter(([id]) => id !== draftId));
  if (intent.kind === 'item_definition.publish') {
    const published = ctx.current.publishedItemDefinitions ?? {};
    if (Object.keys(published).length >= MAX_PUBLISHED_ITEM_DEFINITIONS) throw violation('Limite de itens publicados atingido');
    if (ctx.deps.item(current.definition.id) || Object.values(published).some(d => d.definition.id === current.definition.id)) {
      throw violation('Identificador de item já existe');
    }
    const validated = PublishedItemDefinitionSchema.safeParse(current.definition);
    if (!validated.success) throw violation(validated.error.issues[0]?.message ?? 'Definição indisponível para publicação');
    const casting = homebrewChargedCasting(validated.data);
    if (casting && !ctx.deps.spell(casting.spellId)) throw violation('Magia do SRD indisponível');
    return [
      { op: 'add', path: '/itemDefinitionDrafts', value: next },
      { op: 'add', path: '/publishedItemDefinitions', value: { ...published, [draftId]: { ...current, definition: validated.data } } },
    ];
  }
  if (intent.kind !== 'item_definition.remove') {
    if (current.revision >= 1000000) throw violation('Limite de revisões atingido');
    const definition = intent.kind === 'item_definition.patch'
      ? patchItemDefinition(current.definition, intent.data.patch)
      : intent.data.definition;
    const casting = homebrewChargedCasting(definition);
    if (casting && !ctx.deps.spell(casting.spellId)) throw violation('Magia do SRD indisponível');
    if (definition.id !== current.definition.id || definition.kind !== current.definition.kind) {
      throw violation('Identificador e tipo da definição são imutáveis');
    }
    next[draftId] = { ...current, definition, revision: current.revision + 1 };
  }
  return [{ op: 'add', path: '/itemDefinitionDrafts', value: next }];
}
