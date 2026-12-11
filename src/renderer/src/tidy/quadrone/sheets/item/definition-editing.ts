import type { TidyItemActivity, TidyItemAdvancement, TidyItemSubtype } from '../../host-api';

export type ActivityDraft = { name: string; type: string; activation: string; damage: string; save: string; description: string };
export type AdvancementDraft = { title: string; type: string; level: string; summary: string };

/** Configurable types from DND5E.activityTypes (dnd5e@1e7d2d8).
 * Foundry's facility order is explicitly non-configurable; the standalone
 * host has no general executable activity-document creation API. */
export const ACTIVITY_TYPE_CHOICES = [
  { value: 'attack', label: 'Ataque' },
  { value: 'cast', label: 'Conjurar magia' },
  { value: 'check', label: 'Teste de atributo' },
  { value: 'damage', label: 'Dano' },
  { value: 'enchant', label: 'Encantar' },
  { value: 'forward', label: 'Encaminhar atividade' },
  { value: 'heal', label: 'Cura' },
  { value: 'save', label: 'Salvaguarda' },
  { value: 'summon', label: 'Invocar' },
  { value: 'teleport', label: 'Teletransportar' },
  { value: 'transform', label: 'Transformar' },
  { value: 'utility', label: 'Utilidade' },
] as const;

export function activityTypeLabel(type: string): string {
  return ACTIVITY_TYPE_CHOICES.find(choice => choice.value === type)?.label ?? type;
}

export function activityFieldVisibility(draft: ActivityDraft): { damage: boolean; save: boolean; damageLabel: string } {
  const known = ACTIVITY_TYPE_CHOICES.some(choice => choice.value === draft.type);
  return {
    // Keep imported free-form data visible even if not typical of the type.
    damage: !known || ['attack', 'damage', 'save', 'heal'].includes(draft.type) || !!draft.damage.trim(),
    save: !known || draft.type === 'save' || !!draft.save.trim(),
    damageLabel: draft.type === 'heal' ? 'Fórmula de cura' : 'Fórmula de dano',
  };
}

export function activityDraft(entry?: TidyItemActivity): ActivityDraft {
  return { name: entry?.name ?? '', type: entry?.type ?? '', activation: entry?.activation ?? '', damage: entry?.damage ?? '', save: entry?.save ?? '', description: entry?.description ?? '' };
}
// DND5E.advancementTypes at dnd5e@1e7d2d8; race is species in this port.
// Definition categories only, not executable grants or effect schemas.
const GENERAL_ADVANCEMENT_SUBTYPES: readonly TidyItemSubtype[] = ['background', 'class', 'feat', 'species', 'subclass'];
interface AdvancementTypeChoice {
  value: string;
  label: string;
  subtypes: readonly TidyItemSubtype[];
  summaryLabel: string;
}
export const ADVANCEMENT_TYPE_CHOICES: readonly AdvancementTypeChoice[] = [
  { value: 'AbilityScoreImprovement', label: 'Aumento de atributos', subtypes: ['background', 'class', 'species', 'feat'], summaryLabel: 'Atributos e aumentos (descrição)' },
  { value: 'HitPoints', label: 'Pontos de vida', subtypes: ['class'], summaryLabel: 'Progressão de PV (descrição)' },
  { value: 'ItemChoice', label: 'Escolha de itens', subtypes: GENERAL_ADVANCEMENT_SUBTYPES, summaryLabel: 'Opções e quantidade (descrição)' },
  { value: 'ItemGrant', label: 'Concessão de itens', subtypes: GENERAL_ADVANCEMENT_SUBTYPES, summaryLabel: 'Itens concedidos (descrição)' },
  { value: 'ModifyItem', label: 'Modificar item', subtypes: GENERAL_ADVANCEMENT_SUBTYPES, summaryLabel: 'Modificações (descrição)' },
  { value: 'ScaleValue', label: 'Valor escalonado', subtypes: GENERAL_ADVANCEMENT_SUBTYPES, summaryLabel: 'Valores por nível (descrição)' },
  { value: 'Size', label: 'Tamanho', subtypes: ['species'], summaryLabel: 'Tamanhos disponíveis (descrição)' },
  { value: 'Subclass', label: 'Subclasse', subtypes: ['class'], summaryLabel: 'Opções de subclasse (descrição)' },
  { value: 'Trait', label: 'Traço', subtypes: GENERAL_ADVANCEMENT_SUBTYPES, summaryLabel: 'Traços e escolhas (descrição)' },
];
const HOST_ADVANCEMENT_LABELS: Readonly<Record<string, string>> = {
  feature: 'Característica', feat: 'Talento', choice: 'Escolha', ability_increase: 'Aumento de atributo', effect: 'Efeito',
};
export function advancementTypeChoices(subtype: TidyItemSubtype): readonly AdvancementTypeChoice[] {
  return ADVANCEMENT_TYPE_CHOICES.filter(choice => choice.subtypes.includes(subtype));
}
export function advancementTypeLabel(type: string): string {
  return ADVANCEMENT_TYPE_CHOICES.find(choice => choice.value === type)?.label ??
    (Object.hasOwn(HOST_ADVANCEMENT_LABELS, type) ? HOST_ADVANCEMENT_LABELS[type] ?? type : type);
}
export function advancementSummaryLabel(type: string): string {
  return ADVANCEMENT_TYPE_CHOICES.find(choice => choice.value === type)?.summaryLabel ?? 'Resumo';
}

export function advancementDraft(entry?: TidyItemAdvancement): AdvancementDraft {
  return { title: entry?.title ?? '', type: entry?.type ?? '', level: String(entry?.level ?? 1), summary: entry?.summary ?? '' };
}

export function parseActivity(id: string, draft: ActivityDraft, before?: TidyItemActivity): TidyItemActivity | undefined {
  const name = draft.name.trim(), type = before?.type ?? draft.type.trim();
  if (!id || !name || !type.trim() || type === 'order') return undefined;
  if (before && (before.id !== id || draft.type !== before.type)) return undefined;
  if (!before && !ACTIVITY_TYPE_CHOICES.some(choice => choice.value === type)) return undefined;
  // Preserve opaque host/extension properties on existing definitions while
  // allowing the explicitly editable optional strings to be cleared.
  const next: TidyItemActivity = { ...before, id, name, type };
  for (const key of ['activation', 'damage', 'save', 'description'] as const) {
    const value = draft[key].trim();
    if (value) next[key] = value; else delete next[key];
  }
  return next;
}

export function parseAdvancement(id: string, draft: AdvancementDraft, before: TidyItemAdvancement | undefined, subtype: TidyItemSubtype): TidyItemAdvancement | undefined {
  const title = draft.title.trim(), type = before?.type ?? draft.type.trim(), level = Number(draft.level);
  if (!id || !title || !type || !/^\d+$/.test(draft.level.trim()) || !Number.isInteger(level) || level < 0 || level > 20 || (before && (before.id !== id || draft.type !== before.type))) return undefined;
  if (!before && !advancementTypeChoices(subtype).some(choice => choice.value === type)) return undefined;
  const next: TidyItemAdvancement = { ...before, id, title, type, level };
  if (draft.summary.trim()) next.summary = draft.summary.trim(); else delete next.summary;
  return next;
}

