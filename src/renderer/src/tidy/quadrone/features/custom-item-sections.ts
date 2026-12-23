import type {GlobalCustomSectionSetting} from '../settings/types';
import type { TableDomain } from './table-layout';

export interface ItemSection<T> { key: string; title: string; rows: T[] }
export function assignedSection(assignments: Readonly<Record<string,string>>, id: string): string | undefined {
  return Object.hasOwn(assignments,id) ? assignments[id]?.trim() || undefined : undefined;
}
/** Upstream custom section flags redirect presentation, never the source document.
 * Keep domains separate because their column and action registries differ. */
export function applyCustomSections<T>(sections: readonly ItemSection<T>[], domain: TableDomain, assignments: Readonly<Record<string,string>>, id: (row:T)=>string): ItemSection<T>[] {
  const defaults: ItemSection<T>[] = [];
  const custom = new Map<string, ItemSection<T>>();
  for (const section of sections) {
    const remaining: T[] = [];
    for (const row of section.rows) {
      const title = assignedSection(assignments,id(row));
      if (!title) { remaining.push(row); continue; }
      const key = 'custom:' + domain + ':' + title;
      const target = custom.get(key) ?? {key,title,rows:[]};
      target.rows.push(row);
      custom.set(key,target);
    }
    if (remaining.length) defaults.push({...section, rows:remaining});
  }
  return [...defaults,...custom.values()];
}

/** Rename all local assignments in the custom section's domain, including filtered-out rows. */
export function renameCustomSection(assignments: Readonly<Record<string,string>>, sectionKey: string, name: string | null): Record<string,string> {
  const match=/^custom:(inventory|spell|feature|attack|member):(.+)$/.exec(sectionKey);
  if(!match)return {...assignments};
  const prefix=match[1]==='inventory'?'item:':match[1]+':';
  const current=match[2];
  const next=name?.trim();
  return Object.fromEntries(Object.entries(assignments).flatMap(([id,value]) =>
    id.startsWith(prefix)&&value.trim()===current ? (next?[[id,next]]:[]) : [[id,value]]));
}

export function knownGlobalSectionNames(settings:readonly GlobalCustomSectionSetting[]):string[]{
  return [...new Set(settings.map(entry=>entry.section.trim()).filter(name=>name.length>0&&name.length<=512))];
}
export function globalEmptySectionNames(settings:readonly GlobalCustomSectionSetting[],sheetType:string,tab:string):string[]{
  return knownGlobalSectionNames(settings.filter(entry=>{
    if(!entry.showWhenEmpty)return false;
    const filters=entry.showWhenEmptyFilters;
    if(!Object.keys(filters).length)return true;
    const tabs=Object.hasOwn(filters,sheetType)?filters[sheetType]:undefined;
    return !!tabs&&(tabs.length===0||tabs.includes(tab));
  }));
}
/** Seed empty presentation sections only after normal row filtering. Never invent items. */
export function appendGlobalSections<T>(sections:readonly ItemSection<T>[],domain:TableDomain,names:readonly string[],enabled:boolean):ItemSection<T>[]{
  if(!enabled)return [...sections];
  const seen=new Set(sections.map(section=>section.key));
  const result=[...sections];
  for(const title of names){
    const key='custom:'+domain+':'+title;
    if(seen.has(key))continue;
    seen.add(key);result.push({key,title,rows:[]});
  }
  return result;
}
