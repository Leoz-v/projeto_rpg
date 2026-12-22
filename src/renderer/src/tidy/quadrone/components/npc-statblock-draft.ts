import type { Creature } from 'rules-engine/schemas';

type Action = Creature['actions'][number];
type Trait = Creature['traits'][number];
export type NpcDraftSection = 'traits' | Action['activation'];
export type NpcDraftFeatureRef = { collection: 'traits' | 'actions'; id: string };
export type NpcDraftFeature = { ref: NpcDraftFeatureRef; feature: Trait | Action };

export function npcDraftFeatures(draft: Creature, section: NpcDraftSection): NpcDraftFeature[] {
  return section === 'traits'
    ? draft.traits.map(feature => ({ ref: { collection: 'traits', id: feature.id }, feature }))
    : draft.actions.filter(feature => (feature.activation ?? 'action') === section)
      .map(feature => ({ ref: { collection: 'actions', id: feature.id }, feature }));
}

export function npcDraftFeature(draft: Creature, ref: NpcDraftFeatureRef) {
  return draft[ref.collection].find(feature => feature.id === ref.id);
}

function hasFeatureId(draft: Creature, id: string): boolean {
  return draft.traits.some(feature => feature.id === id) || draft.actions.some(feature => feature.id === id);
}

export function addNpcDraftFeature(draft: Creature, section: NpcDraftSection, id: string): Creature {
  if (hasFeatureId(draft, id)) return draft;
  return section === 'traits'
    ? { ...draft, traits: [...draft.traits, { id, name: 'Novo traço', description: 'Descrição do traço.', effects: [] }] }
    : { ...draft, actions: [...draft.actions, { id, name: 'Nova ação', kind: 'text', activation: section, description: 'Descrição da ação.' }] };
}

export function duplicateNpcDraftFeature(draft: Creature, ref: NpcDraftFeatureRef, id: string): Creature {
  if (hasFeatureId(draft, id)) return draft;
  if (ref.collection === 'traits') {
    const feature = draft.traits.find(value => value.id === ref.id);
    return feature ? { ...draft, traits: [...draft.traits, { ...structuredClone(feature), id, name: feature.name + ' (cópia)' }] } : draft;
  }
  const feature = draft.actions.find(value => value.id === ref.id);
  // A second generic Spellcasting source would repeat the same spell routes.
  // The dedicated spellbook editor supports explicit named-action copies.
  return feature && feature.kind !== 'spellcasting'
    ? { ...draft, actions: [...draft.actions, { ...structuredClone(feature), id, name: feature.name + ' (cópia)' }] } : draft;
}

export function removeNpcDraftFeature(draft: Creature, ref: NpcDraftFeatureRef): Creature {
  if (!npcDraftFeature(draft, ref)) return draft;
  return ref.collection === 'traits' ? { ...draft, traits: draft.traits.filter(feature => feature.id !== ref.id) }
    : { ...draft, actions: draft.actions.filter(feature => feature.id !== ref.id) };
}
