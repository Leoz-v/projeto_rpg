import {validDragIdentity} from '../features/drag-and-drop';
import type { ProjetoRpgDerivedSheet } from '../host-api';
import { nameOf } from '../labels';

export interface SpellSourceRow {
  id: string;
  name: string;
  classes: readonly { id: string; name: string }[];
  grants: readonly string[];
}
type Casting = ProjetoRpgDerivedSheet['spellcasting'];

/** A spell can belong to several classes and be granted separately. A missing
 * class is not permission to assign it; only the host can change progression. */
export function spellSourceRows(casting: Casting, names: Record<string,string>): SpellSourceRow[] {
  const rows = new Map<string,{id:string;name:string;classes:Map<string,string>;grants:Set<string>}>();
  const row = (id:string) => {
    const existing=rows.get(id);
    if(existing)return existing;
    const entry={id,name:nameOf(id,names),classes:new Map<string,string>(),grants:new Set<string>()};
    rows.set(id,entry);return entry;
  };
  for(const source of casting.classes) {
    for(const id of [...source.cantrips,...source.spells]) row(id).classes.set(source.classId,nameOf(source.classId,names));
  }
  for(const grant of casting.granted) row(grant.spellId).grants.add(grant.source.name);
  for(const spell of casting.castable??[]) row(spell.spellId);
  return [...rows.values()].map(entry=>({id:entry.id,name:entry.name,classes:[...entry.classes].map(([id,name])=>({id,name})),grants:[...entry.grants]}))
    .sort((a,b)=>a.name.localeCompare(b.name,'pt-BR')||a.id.localeCompare(b.id));
}
export function filterSpellSourceRows(rows: readonly SpellSourceRow[], search: string, withoutClass: boolean): SpellSourceRow[] {
  const query=search.trim().toLocaleLowerCase('pt-BR');
  return rows.filter(row=>(!withoutClass||!row.classes.length)&&(!query||[row.name,row.id,...row.classes.map(c=>c.name),...row.grants].some(value=>value.toLocaleLowerCase('pt-BR').includes(query))));
}

/** An older bridge has no choices capability; never guess from the spell list. */
export function editableSpellSourceChoices(
  row: SpellSourceRow, choices: import('../host-api').CharacterSheetView['spellClassChoices'],
  current: string | undefined,
): { id:string; name:string; stale?:boolean }[] {
  if (choices === undefined) return [];
  const allowed = choices[row.id] ?? [];
  const options = row.classes.filter(c=>allowed.some(option=>option.classId===c.id));
  return current && !options.some(c=>c.id===current) ? [...options,{id:current,name:current,stale:true}] : [...options];
}

export interface SpellSourceDraft {spellId:string;expectedClassId:string|null;classId:string|null}
/** A staged choice can only update a currently exposed row and explicit allowed source. */
export function spellSourceDraftIntent(characterId:string,draft:SpellSourceDraft,rows:readonly SpellSourceRow[],choices:import('../host-api').CharacterSheetView['spellClassChoices'],current:Readonly<Record<string,string>>|undefined,canEdit:boolean):Extract<import('../host-api').ProjetoRpgIntent,{kind:'spell.class_source'}>|undefined {
  if(!canEdit||choices===undefined||!validDragIdentity(characterId)||!validDragIdentity(draft.spellId))return undefined;
  const matches=rows.filter(row=>row.id===draft.spellId);
  if(matches.length!==1)return undefined;
  const previous=current&&Object.hasOwn(current,draft.spellId)?current[draft.spellId]??null:null;
  if(previous!==draft.expectedClassId||draft.classId===previous)return undefined;
  if(draft.classId!==null&&(!validDragIdentity(draft.classId)||!editableSpellSourceChoices(matches[0]!,choices,previous??undefined).some(option=>option.id===draft.classId&&!option.stale)))return undefined;
  return {kind:'spell.class_source',data:{characterId,...draft}};
}
