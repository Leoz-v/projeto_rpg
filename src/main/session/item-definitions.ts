import { DraftItemDefinitionSchema, MAX_ITEM_DEFINITION_DRAFTS, MAX_PUBLISHED_ITEM_DEFINITIONS, PublishedItemDefinitionSchema, type Intent, type ItemDefinitionPatch, type PatchOp, type Role } from '../../shared/protocol';
import type { Item } from 'rules-engine/schemas';
import { type SessionContext, violation } from './context';

type DraftIntent = Extract<Intent, { kind: 'item_definition.create' | 'item_definition.patch' | 'item_definition.replace' | 'item_definition.remove' | 'item_definition.publish' }>;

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
  const parsed = DraftItemDefinitionSchema.safeParse(candidate);
  if (!parsed.success) throw violation('Definição de item inválida: ' + (parsed.error.issues[0]?.message ?? 'revise os campos'));
  return parsed.data;
}

export function mutateItemDefinition(ctx: SessionContext, role: Role, intent: DraftIntent): PatchOp[] {
  ctx.requireGm(role);
  const drafts = ctx.current.itemDefinitionDrafts ?? {};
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
  const next = { ...drafts };
  if (intent.kind === 'item_definition.publish') {
    const published = ctx.current.publishedItemDefinitions ?? {};
    if (Object.keys(published).length >= MAX_PUBLISHED_ITEM_DEFINITIONS) throw violation('Limite de itens publicados atingido');
    if (ctx.deps.item(current.definition.id) || Object.values(published).some(d => d.definition.id === current.definition.id)) {
      throw violation('Identificador de item já existe');
    }
    const validated = PublishedItemDefinitionSchema.safeParse(current.definition);
    if (!validated.success) throw violation(validated.error.issues[0]?.message ?? 'Definição indisponível para publicação');
    delete next[draftId];
    return [
      { op: 'add', path: '/itemDefinitionDrafts', value: next },
      { op: 'add', path: '/publishedItemDefinitions', value: { ...published, [draftId]: { ...current, definition: validated.data } } },
    ];
  }
  if (intent.kind === 'item_definition.remove') {
    delete next[draftId];
  } else {
    if (current.revision >= 1000000) throw violation('Limite de revisões atingido');
    const definition = intent.kind === 'item_definition.patch'
      ? patchItemDefinition(current.definition, intent.data.patch)
      : intent.data.definition;
    if (definition.id !== current.definition.id || definition.kind !== current.definition.kind) {
      throw violation('Identificador e tipo da definição são imutáveis');
    }
    next[draftId] = { ...current, definition, revision: current.revision + 1 };
  }
  return [{ op: 'add', path: '/itemDefinitionDrafts', value: next }];
}
