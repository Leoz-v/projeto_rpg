import { spellEffectRows } from '../../../components/content/spell-effect-rows';
import { spellAreaDescription, spellTargetParts, spellTargetText } from '../../../../../shared/spell-target-presentation';
import { spellActivityFormula } from '../../../../../shared/spell-activity-formula';
import { canCastSpellRow } from '../spell-casting-row';
import { spellActivityLabel } from '../sheets/item/activity-table-presentation';
import { resolveSpellParts } from 'rules-engine/spells';
import { spellDamageRows } from './spell-damage-presentation';
import { materialSupplyText } from '../components/SpellMaterialSupplies';
import type { Ability, TidyItemSheetData } from '../host-api';
import { ABILITY_LABEL } from '../labels';
import { spellDescription, spellbookSections, spellPreparationPresentation, spellPreparationClass, type SpellbookRow } from '../spellbook';
import type { TidyCharacterContext } from '../types';
import { activitiesForFeature, featureActivityRows, featureColumnCells, isWildShapeFeature } from './feature-presentation';

type Feature = TidyCharacterContext['sheet']['features'][number];
type Row = { label?: string; value: string };
function sectionRows(fields: readonly (readonly [string, string | undefined])[]): Row[] {
  return fields.flatMap(([label, value]) => value ? [{ label, value }] : []);
}
const abilityLabel = (id: string) => Object.hasOwn(ABILITY_LABEL, id) ? ABILITY_LABEL[id as Ability].long : id;

/** A class section can have a circle suffix; a grant's name may contain colons. */
export function canonicalSpellSource(key: string | undefined): string | undefined {
  if (!key?.startsWith('spell:class:')) return key;
  return key.split(':').slice(0,3).join(':');
}
function ownedSpellRows(ctx: TidyCharacterContext, id: string): SpellbookRow[] {
  return spellbookSections(ctx.sheet.spellcasting, ctx.sheetView.names, '', 'all', 'name', ctx.sheetView.spellDetails)
    .flatMap(section => section.rows.filter(row => row.id === id).map(row => ({ ...row, sourceKey: 'spell:' + section.key, sourceLabel: section.title })));
}
export function canCastSpellReference(ctx: TidyCharacterContext, item:TidyItemSheetData): boolean {
  const identity=item.reference?.spellIdentity;
  if (!identity || !ctx.canEdit || !ctx.slots.castSpellForm || ctx.sheet.spellcasting.canCast === false || !refreshSpellReference(ctx,item)) return false;
  return ownedSpellRows(ctx,identity.id).some(row => (!identity.sourceKey || canonicalSpellSource(row.sourceKey)===identity.sourceKey)
    && canCastSpellRow(row,ctx.canEdit,true,ctx.sheet.spellcasting.canCast));
}
/** Do not silently replace an expired source with another copy of the same spell. */
export function refreshSpellReference(ctx: TidyCharacterContext, item: TidyItemSheetData): TidyItemSheetData | null {
  const identity = item.reference?.spellIdentity;
  if (!identity) return item;
  const rows = ownedSpellRows(ctx, identity.id);
  const matches = identity.sourceKey ? rows.filter(row => canonicalSpellSource(row.sourceKey) === identity.sourceKey) : rows;
  if (!matches.length) return null;
  if (matches.length === 1 && identity.sourceKey) {
    const updated=spellItemReference(ctx,matches[0]!);
    if(identity.grantSources && JSON.stringify(updated.reference?.spellIdentity?.grantSources)!==JSON.stringify(identity.grantSources))return null;
    return updated;
  }
  // A pinned reference without a unique source must stay source-neutral.
  if (!identity.sourceKey) return pinnedSpellReference(ctx, identity.id, rows[0]?.name ?? item.name, true);
  return null;
}
const recoveryLabel = (period: string): string => ({ short_rest: 'Descanso curto ou longo', long_rest: 'Descanso longo', short_rest_one: '1 por descanso curto', turn_start: 'Início do turno' } as Record<string,string>)[period] ?? period;
function spellResource(ctx: TidyCharacterContext, id: string): { available: number; max: number; recovery: string } | undefined {
  for (const raw of ctx.sheet.resources ?? []) {
    if (typeof raw !== 'object' || raw === null || !('id' in raw) || raw.id !== 'spell_' + id || !('max' in raw) || typeof raw.max !== 'number' || !('recharge' in raw) || typeof raw.recharge !== 'string') continue;
    return { available: Math.max(0, raw.max - (ctx.character.resourcesSpent['spell_' + id] ?? 0)), max: raw.max, recovery: recoveryLabel(raw.recharge) };
  }
  return undefined;
}

export function spellItemReference(ctx: TidyCharacterContext, row: SpellbookRow, section?: string): TidyItemSheetData {
  const { sheet, sheetView } = ctx;
  const meta = sheetView.spellDetails?.[row.id];
  const level = row.level ?? meta?.level;
  const levelLabel = level === undefined ? undefined : level === 0 ? 'Truque' : level + 'º círculo';
  const sourceKey = canonicalSpellSource(row.sourceKey);
  const source = sourceKey?.split(':');
  const klass = source?.[0] === 'spell' && source[1] === 'class'
    ? sheet.spellcasting.classes.find(entry => entry.classId === source[2]) : undefined;
  const grantSource = sourceKey?.startsWith('spell:grant:') ? sourceKey.slice('spell:grant:'.length) : undefined;
  const grants = grantSource ? sheet.spellcasting.granted?.filter(g => g.spellId === row.id && g.source.name === grantSource) ?? [] : [];
  const pact = klass && level !== undefined && level > 0 && ctx.sheetView.pactClassIds?.includes(klass.classId) ? sheet.spellcasting.pactSlots : undefined;
  const grantSources=grantSource ? [...new Set(grants.map(grant=>JSON.stringify([grant.source.kind??'',grant.source.id??grant.source.name])))].sort() : undefined;
  const sourceItem = grants.length===1 && grants[0]?.source.kind==='item' ? grants[0].source.name : undefined;
  const grantMethod = grants.length && grants.every(g=>g.uses==='at_will') ? 'atwill' : grants.length && grants.every(g=>typeof g.uses==='object' && g.uses!==null) ? 'limited' : undefined;
  const method = pact ? 'pact' : grantMethod ?? (klass ? 'spell' : undefined);
  const uses = pact ? { available: Math.max(0, pact.count - (ctx.character.spellSlotsSpent?.pact ?? 0)), max:pact.count, recovery:'Descanso curto ou longo' }
    : grantMethod === 'limited' ? spellResource(ctx,row.id) : undefined;
  const saves = Array.from(new Set(meta?.resolutions?.flatMap(r => r.saveAbility ? [r.saveAbility] : []) ?? []));
  const modifier = klass ? sheet.abilities?.[klass.ability]?.modifier : undefined;
  const parts = meta?.definition && modifier !== undefined
    ? resolveSpellParts(meta.definition, { slotLevel: pact?.level ?? meta.definition.level, characterLevel: sheet.level, modifier }) : undefined;
  const damage = parts?.flatMap(part => 'damage' in part ? spellDamageRows(part.damage) : []) ?? [];
  const offense = [
    ...(klass?.attack && meta?.resolutions?.some(part=>part.kind==='attack') ? [{ value: `Ataque ${klass.attack.total >= 0 ? '+' : ''}${klass.attack.total}` }] : []),
    ...saves.map(ability => ({ value: (klass ? `CD ${klass.saveDc.total} · ` : '') + abilityLabel(ability) })),
    ...damage,
  ];
  const preparations = row.level === 0 || row.alwaysPrepared || row.prepared !== undefined ? spellPreparationPresentation(row).label : undefined;
  const targetParts=meta?.definition?spellTargetParts(meta.definition.resolution,parts??resolveSpellParts(meta.definition,{slotLevel:pact?.level??meta.definition.level,characterLevel:sheet.level,modifier:0})):meta?.targetParts;
  const area=meta?.areaDescription??(meta?.definition?spellAreaDescription(meta.definition.area):undefined);
  const target=targetParts?.length?targetParts.map(part=>spellTargetText(part.mode,part.effective??part.base)).join(' / '):area?undefined:meta?.target;
  const fields = sectionRows([['Tempo de conjuração', meta?.castingTime], ['Alcance', meta?.range],
    ['Alvo', target], ['Área',area], ['Componentes', meta?.components], ['Duração', meta?.duration]]);
  const materialSupply = meta?.materialSupplies?.map(materialSupplyText).join('; ');
  const usage=uses ? String(uses.available)+'/'+String(uses.max) : grantMethod==='limited'?'Usos limitados':grantMethod==='atwill'||level===0?'À vontade':klass?'Espaços':undefined;
  const activities: readonly {kind:string;label?:string|undefined;saveAbility?:string|undefined;formula?:string|undefined}[] = meta?.resolutions?.length ? meta.resolutions : [{kind:'cast',label:'Conjurar magia'}];
  return {
    id: JSON.stringify(['spell-reference', ctx.character.id, row.id, sourceKey]),
    name: row.name, subtype: 'spell', image: meta?.image ?? null,
    inlineRollSource: { kind: 'spell', spellId: row.id },
    spellHeader: { publication: meta?.publication, method, pactCircle: pact?.level, sourceItem, preparation: row.alwaysPrepared ? undefined : row.prepared, uses },
    description: meta?.body ?? spellDescription(sheetView.details, row.id),
    spellTargetParts:targetParts,
    effects: spellEffectRows(meta?.definition?.resolution ?? meta?.effectDeclarations, meta?.duration, meta?.concentration),
    details: { level, baseLevel: meta?.level, school: meta?.school, classes: meta?.classNames?.join(', '), castingTime: meta?.castingTime, range: meta?.range, duration: meta?.duration, target, area,
      components: meta?.components, materials: meta?.materials, materialSupply, concentration: row.concentration ?? meta?.concentration, ritual: row.ritual ?? meta?.ritual },
    activities: activities.map((part, index) => ({
      id: `${row.id}:resolution:${index}`, name: part.label ?? spellActivityLabel(part.kind),
      type: part.kind, activation: meta?.castingTime, damage: parts?.[index] ? spellActivityFormula(parts[index]) : part.formula, spellUsesText:usage, ...(part.saveAbility ? { save: (klass ? `CD ${klass.saveDc.total} · ` : '') + abilityLabel(part.saveAbility) } : {}),
    })),
    reference: { spellIdentity: { id: row.id, sourceKey, grantSources }, conditionReferences: meta?.conditionReferences, preparation: preparations, preparationClass: spellPreparationClass(row.sourceKey ?? '', row),
      assignmentId: 'spell:' + row.id, defaultSection: levelLabel, source: klass ? ctx.sheetView.names?.[klass.classId] ?? row.sourceLabel : row.sourceLabel, sidebar: [
      ...(fields.length ? [{ title: 'Magia', rows: fields }] : []),
      ...(materialSupply ? [{ title: 'Suprimentos', rows: [{ value: materialSupply }] }] : []),
      ...(offense.length ? [{ title: 'Ataque / Dano', rows: offense }] : []),
      ...(section ? [{ title: 'Seções', rows: [{ label: 'Magias', value: section }] }] : []),
    ] },
  };
}

export function pinnedSpellReference(ctx: TidyCharacterContext, id: string, name: string, neutral = false): TidyItemSheetData {
  const rows = ownedSpellRows(ctx,id);
  return spellItemReference(ctx, !neutral && rows.length === 1 ? rows[0]! : {
    id, name, castable: false, prepared: undefined, level: ctx.sheetView.spellDetails?.[id]?.level, ritual: undefined, concentration: undefined,
  });
}

export function featureItemReference(ctx: TidyCharacterContext, entry: Feature, section?: string): TidyItemSheetData {
  const { feature, source } = entry;
  const activities = activitiesForFeature(featureActivityRows(ctx.sheet.featureUses, ctx.sheet.resources, ctx.character.resourcesSpent), source, feature.id);
  const wildShape = isWildShapeFeature(source, feature.id);
  const values = (['uses', 'time', 'recovery'] as const).map(column => featureColumnCells(column, activities, wildShape, ctx.sheet.resources, ctx.character.resourcesSpent)
    .map(cell => cell.label).join(' / '));
  const fields = sectionRows([['Origem', source.name], ['Usos', values[0]], ['Tempo', values[1]], ['Recuperação', values[2]]]);
  return {
    id: JSON.stringify(['feature-reference', ctx.character.id, source.kind, source.id, feature.id]),
    name: feature.name, subtype: 'feat', subtitle: source.name, description: feature.description,
    ...(source.kind === undefined ? {} : { inlineRollSource: { kind: 'feature', featureId: feature.id, sourceId: source.id, sourceKind: source.kind } }),
    activities: activities.map(activity => ({ id: activity.id, name: activity.name, type: 'utility',
      activation: activity.activation, description: activity.costLabel ? `Custo: ${activity.costLabel}` : undefined })),
    reference: { conditionReferences: ctx.sheetView.featureConditionReferences?.[JSON.stringify([source.kind, source.id, feature.id])],
      assignmentId: 'feature:' + source.id + ':' + feature.id, defaultSection: source.name, sidebar: [{ title: 'Característica', rows: fields },
      ...(section ? [{ title: 'Seções', rows: [{ label: 'Características', value: section }] }] : [])] },
  };
}

/** Only provide Edit when the character still owns this reference. */
export function canConfigureItemReference(ctx: TidyCharacterContext, item: TidyItemSheetData): boolean {
  if (!ctx.canEdit || !item.reference?.assignmentId) return false;
  const id = item.reference.assignmentId;
  if (item.subtype === 'feat') return ctx.sheet.features.filter(entry => id === 'feature:' + entry.source.id + ':' + entry.feature.id).length === 1;
  if (item.subtype !== 'spell' || !id.startsWith('spell:')) return false;
  const spell = id.slice('spell:'.length);
  const casting = ctx.sheet.spellcasting;
  return casting.classes.some(entry => entry.spells.includes(spell) || entry.cantrips.includes(spell)) ||
    casting.granted.some(entry => entry.spellId === spell) || (casting.castable?.some(entry => entry.spellId === spell) ?? false);
}
