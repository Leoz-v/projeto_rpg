import { spellEffectRows } from '../../../components/content/spell-effect-rows';
import { spellTargetText } from '../../../../../shared/spell-target-presentation';
import { spellActivityLabel } from '../sheets/item/activity-table-presentation';
import { spellDamageRows } from '../features/spell-damage-presentation';
import { materialSupplyText } from './SpellMaterialSupplies';
import type { MonsterSpellEntry, TidyItemSheetData } from '../host-api';
import { ABILITY_LABEL, humanizeId, signed } from '../labels';
import { matchesTiming, spellChatMessage, type SpellFilterChoices } from '../spellbook';

/** NPCs cast according to their own block, not the character preparation/slot
 * model. A named action can override the catalog casting time. */
export function npcSpellTime(entry: MonsterSpellEntry): string | undefined {
  if (!entry.action) return entry.presentation?.castingTime;
  switch (entry.activation) {
    case 'action': return 'Action';
    case 'bonus_action': return 'Bonus Action';
    case 'reaction': return 'Reaction';
    case 'legendary': return 'Lendária';
    default: return entry.presentation?.castingTime;
  }
}

/** Sharing a spell is a description, never an NPC cast or a private block note. */
export function npcSpellChatMessage(entry: MonsterSpellEntry): string {
  const meta = entry.presentation;
  const castingTime = npcSpellTime(entry);
  return spellChatMessage(entry, { ...meta, ...(castingTime ? {castingTime} : {}) }, meta?.body);
}

export function npcSpellRoll(entry: MonsterSpellEntry): string {
  const casting = entry.casting;
  if (!casting) return '-';
  const resolutions = entry.presentation?.resolutions ?? [];
  const rolls = new Set<string>();
  if (resolutions.some(part => part.kind === 'attack')) rolls.add(signed(casting.attackBonus));
  for (const part of resolutions) {
    if (part.kind !== 'save') continue;
    const ability = part.saveAbility && Object.hasOwn(ABILITY_LABEL, part.saveAbility)
      ? ABILITY_LABEL[part.saveAbility as keyof typeof ABILITY_LABEL].short : part.saveAbility;
    rolls.add('CD ' + String(casting.saveDc) + (ability ? ' ' + ability : ''));
  }
  return [...rolls].join(' / ') || '-';
}

export function npcMatchesSpellFilters(entry: MonsterSpellEntry, filters: SpellFilterChoices): boolean {
  const ritual = entry.presentation?.ritual;
  return (filters.ritual === undefined || ritual === filters.ritual) &&
    (filters.concentration === undefined || entry.concentration === filters.concentration) &&
    matchesTiming(npcSpellTime(entry), filters);
}

export function npcSpellcastingProfiles(spells: readonly MonsterSpellEntry[]) {
  const profiles = new Map<string, NonNullable<MonsterSpellEntry['casting']> & { sources: string[] }>();
  for (const entry of spells) {
    const profile = entry.casting;
    if (!profile) continue;
    const key = JSON.stringify([profile.ability, profile.modifier, profile.attackBonus, profile.saveDc]);
    const sources = [...new Set([...(profiles.get(key)?.sources ?? []), entry.action?.name ?? 'Conjuração do bloco'])];
    profiles.set(key, { ...profile, sources });
  }
  return [...profiles.entries()].map(([id, casting]) => ({ id, ...casting }));
}

/** A read-only native item sheet; its details never grant a casting route. */
export function npcSpellReference(entry: MonsterSpellEntry, sheetId: string): TidyItemSheetData {
  const meta = entry.presentation;
  const level = entry.level === 0 ? 'Truque' : String(entry.level) + 'º círculo';
  const target=meta?.targetParts?.length?meta.targetParts.map(part=>spellTargetText(part.mode,part.effective??part.base)).join(' / '):meta?.areaDescription?undefined:meta?.target;
  const fields: [string, string | undefined][] = [
    ['Tempo de conjuração', npcSpellTime(entry)], ['Alcance', meta?.range], ['Alvo', target], ['Área', meta?.areaDescription],
    ['Componentes', meta?.components], ['Ressalva de componentes', meta?.componentNote], ['Duração', meta?.duration],
    ['Origem', entry.action?.name], ['Observação do bloco', entry.note],
  ];
  const rows = fields.flatMap(([label, value]) => value ? [{ label, value }] : []);
  const roll = npcSpellRoll(entry);
  const offense = [...(roll === '-' ? [] : [{value:roll}]), ...spellDamageRows(meta?.npcDamage ?? [])];
  const materialSupply = meta?.materialSupplies?.map(materialSupplyText).join('; ');
  const activities: readonly {kind:string;label?:string|undefined;saveAbility?:string|undefined;formula?:string|undefined}[] = meta?.resolutions?.length ? meta.resolutions : [{kind:'cast',label:'Conjurar magia'}];
  return {
    id: JSON.stringify(['npc-spell', sheetId, entry.spellId, entry.action?.id, entry.use?.id]),
    name: entry.name, subtype: 'spell', image: meta?.image ?? null,
    spellHeader: {
      publication: meta?.publication,
      method: entry.use || entry.action?.limit || entry.activation === 'legendary' ? 'limited' : 'atwill',
      methodText: entry.activation === 'legendary' ? 'Ação lendária' : entry.action ? 'Conjuração da ação do bloco' : entry.use ? 'Usos limitados' : 'À vontade',
      castingProfiles: entry.casting ? [{ source: entry.action?.name ?? 'Conjuração do bloco', ability: entry.casting.ability, saveDc: entry.casting.saveDc, attackBonus: entry.casting.attackBonus }] : [],
    },
    spellTargetParts:meta?.targetParts,
    effects: spellEffectRows(meta?.effectDeclarations ?? meta?.definition?.resolution, meta?.duration, meta?.concentration),
    description: [meta?.body, entry.note].filter(Boolean).join('\n\n') || 'Descrição não disponibilizada pelo Host.',
    ...(meta?.chatDescription !== undefined ? { chatDescription: meta.chatDescription } : {}),
    details: { level: entry.level, baseLevel: meta?.level, school: meta?.school, classes: meta?.classNames?.join(', '), castingTime: npcSpellTime(entry), range: meta?.range, target, area:meta?.areaDescription,
      components: meta?.components, materials: meta?.materials, materialSupply, duration: meta?.duration, concentration: entry.concentration, ritual: meta?.ritual },
    activities: activities.map((part, index) => ({
      id: entry.spellId + ':' + String(index), name: part.label ?? spellActivityLabel(part.kind), type: part.kind,
      activation: npcSpellTime(entry), damage:part.formula, ...(part.kind === 'save' && entry.casting ? { save: 'CD ' + String(entry.casting.saveDc) + (part.saveAbility ? ' • ' + humanizeId(part.saveAbility) : '') } : {}),
    })),
    reference: { conditionReferences: meta?.conditionReferences, defaultSection: level, source: entry.action?.name ?? 'Conjuração NPC',
      sidebar: [{ title: 'Magia', rows }, ...(materialSupply ? [{ title: 'Suprimentos', rows: [{ value: materialSupply }] }] : []), ...(offense.length ? [{ title: 'Ataque / Dano', rows: offense }] : [])] },
  };
}