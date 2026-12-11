import type { Compendium, DerivedSheet, Grant, LevelGrants } from 'rules-engine';
import type { SessionCharacter } from '../shared/protocol';
import type { ProgressionSource } from '../shared/ipc';

type Entry = { id: string; name: string; description?: string | undefined; levels: LevelGrants };
type Row = ProgressionSource['advancements'][number];

function grantRow(grant: Grant, level: number, id: string, names: ReadonlyMap<string, string>): Row {
  switch (grant.kind) {
    case 'feature': return { id, level, title: grant.feature.name, type: 'feature', summary: grant.feature.description };
    case 'feat': return { id, level, title: names.get(grant.featId) ?? grant.featId, type: 'feat' };
    case 'choice': return { id, level, title: grant.id, type: 'choice', choiceId: grant.id, summary: `Escolher ${grant.count} · ${grant.options.pick}` };
    case 'ability_increase': return { id, level, title: `${grant.ability.toUpperCase()} +${grant.amount}`, type: 'ability_increase', summary: `Máximo ${grant.max}` };
    case 'effect': return { id, level, title: grant.effect.type, type: 'effect' };
  }
}

/** Somente fontes adquiridas; concessões futuras são informativas, não efeitos aplicados. */
export function progressionSources(record: SessionCharacter, sheet: DerivedSheet, compendium: Compendium): ProgressionSource[] {
  const result: ProgressionSource[] = [];
  const names = new Map(compendium.feats.map(feat => [feat.id, feat.name]));
  const firstClass = record.steps.find(step => step.kind === 'class_level');
  const add = (kind: ProgressionSource['kind'], entry: Entry | undefined, level: number, initial: readonly Grant[] = [], parentClassId?: string) => {
    if (!entry) return;
    const rows = [
      ...initial.map((grant, i) => grantRow(grant, 1, `initial:${i}`, names)),
      ...entry.levels.flatMap(group => group.grants.map((grant, i) => grantRow(grant, group.level, `level:${group.level}:${i}`, names))),
    ];
    result.push({ kind, id: entry.id, name: entry.name, level,
      ...(entry.description === undefined ? {} : { description: entry.description }),
      ...(parentClassId === undefined ? {} : { parentClassId }),
      advancements: rows });
  };
  for (const owned of sheet.classes) {
    const cls = compendium.classes.find(entry => entry.id === owned.classId);
    const initial = firstClass?.kind === 'class_level' && firstClass.classId === owned.classId ? cls?.startingGrants : cls?.multiclassGrants;
    add('class', cls, owned.level, initial);
    add('subclass', compendium.subclasses.find(entry => entry.id === owned.subclassId && entry.classId === owned.classId), owned.level, [], owned.classId);
  }
  add('species', compendium.species.find(entry => entry.id === sheet.speciesId), sheet.level);
  add('background', compendium.backgrounds.find(entry => entry.id === sheet.backgroundId), sheet.level);
  return result;
}
