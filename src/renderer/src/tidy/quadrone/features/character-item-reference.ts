import { materialSupplyText } from '../components/SpellMaterialSupplies';
import type { Ability, TidyItemSheetData } from '../host-api';
import { ABILITY_LABEL, humanizeId } from '../labels';
import { spellDescription, spellbookSections, spellPreparationPresentation, spellPreparationClass, type SpellbookRow } from '../spellbook';
import type { TidyCharacterContext } from '../types';
import { activitiesForFeature, featureActivityRows, featureColumnCells, isWildShapeFeature } from './feature-presentation';

type Feature = TidyCharacterContext['sheet']['features'][number];
type Row = { label?: string; value: string };
function sectionRows(fields: readonly (readonly [string, string | undefined])[]): Row[] {
  return fields.flatMap(([label, value]) => value ? [{ label, value }] : []);
}
const abilityLabel = (id: string) => Object.hasOwn(ABILITY_LABEL, id) ? ABILITY_LABEL[id as Ability].long : id;

export function spellItemReference(ctx: TidyCharacterContext, row: SpellbookRow, section?: string): TidyItemSheetData {
  const { sheet, sheetView } = ctx;
  const meta = sheetView.spellDetails?.[row.id];
  const level = row.level ?? meta?.level;
  const levelLabel = level === undefined ? undefined : level === 0 ? 'Truque' : level + 'º círculo';
  const school = meta?.school && humanizeId(meta.school);
  const source = row.sourceKey?.split(':');
  const klass = source?.[0] === 'spell' && source[1] === 'class'
    ? sheet.spellcasting.classes.find(entry => entry.classId === source[2]) : undefined;
  const saves = Array.from(new Set(meta?.resolutions?.flatMap(r => r.saveAbility ? [r.saveAbility] : []) ?? []));
  const offense = saves.map(ability => ({ value: (klass ? `CD ${klass.saveDc.total} · ` : '') + abilityLabel(ability) }));
  const preparations = row.level === 0 || row.alwaysPrepared || row.prepared !== undefined ? spellPreparationPresentation(row).label : undefined;
  const fields = sectionRows([['Tempo de conjuração', meta?.castingTime], ['Alcance', meta?.range],
    ['Alvo', meta?.target], ['Componentes', meta?.components], ['Duração', meta?.duration]]);
  const materialSupply = meta?.materialSupplies?.map(materialSupplyText).join('; ');
  return {
    id: JSON.stringify(['spell-reference', ctx.character.id, row.id, row.sourceKey]),
    name: row.name, subtype: 'spell', image: meta?.image ?? null,
    inlineRollSource: { kind: 'spell', spellId: row.id },
    subtitle: [levelLabel, school].filter(Boolean).join(' · '),
    description: meta?.body ?? spellDescription(sheetView.details, row.id),
    details: { level, school: meta?.school, castingTime: meta?.castingTime, range: meta?.range, duration: meta?.duration,
      components: meta?.components, materials: meta?.materials, materialSupply, concentration: row.concentration ?? meta?.concentration, ritual: row.ritual ?? meta?.ritual },
    activities: meta?.resolutions?.map((part, index) => ({
      id: `${row.id}:resolution:${index}`, name: part.label ?? (part.kind === 'save' ? 'Salvaguarda' : humanizeId(part.kind)),
      type: part.kind, activation: meta.castingTime, ...(part.saveAbility ? { save: (klass ? `CD ${klass.saveDc.total} · ` : '') + abilityLabel(part.saveAbility) } : {}),
    })),
    reference: { conditionReferences: meta?.conditionReferences, preparation: preparations, preparationClass: spellPreparationClass(row.sourceKey ?? '', row),
      assignmentId: 'spell:' + row.id, defaultSection: levelLabel, source: row.sourceLabel, sidebar: [
      ...(fields.length ? [{ title: 'Magia', rows: fields }] : []),
      ...(materialSupply ? [{ title: 'Suprimentos', rows: [{ value: materialSupply }] }] : []),
      ...(offense.length ? [{ title: 'Ataque / Dano', rows: offense }] : []),
      ...(section ? [{ title: 'Seções', rows: [{ label: 'Magias', value: section }] }] : []),
    ] },
  };
}

export function pinnedSpellReference(ctx: TidyCharacterContext, id: string, name: string): TidyItemSheetData {
  const rows = spellbookSections(ctx.sheet.spellcasting, ctx.sheetView.names, '', 'all', 'name', ctx.sheetView.spellDetails)
    .flatMap(section => section.rows.filter(row => row.id === id).map(row => ({ ...row, sourceKey: 'spell:' + section.key, sourceLabel: section.title })));
  return spellItemReference(ctx, rows.length === 1 ? rows[0]! : {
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
