import { assignedSection } from './custom-item-sections';
import { validDragIdentity } from './drag-and-drop';

export const SECTION_ASSIGNMENT_MIME='application/x-tidy5e-section-assignment';
export type SectionAssignmentDomain='inventory'|'attack'|'spell'|'feature'|'member';
export function assignmentDomain(id:string):SectionAssignmentDomain|undefined {
  const prefix=id.split(':',1)[0];
  if(prefix==='item')return 'inventory';
  if(prefix==='attack'||prefix==='spell'||prefix==='feature'||prefix==='member')return prefix;
  return undefined;
}
export interface SectionAssignmentDrag {
  scopeKey:string;
  id:string;
  previous:string|undefined;
  source:HTMLElement;
}
export function sectionAssignmentTarget(id:string,targetKey:string|null):{name:string|null}|undefined {
  if(!validDragIdentity(id)||!assignmentDomain(id)||!id.includes(':')||!id.slice(id.indexOf(':')+1))return undefined;
  if(targetKey===null)return {name:null};
  const prefix='custom:'+assignmentDomain(id)+':';
  if(!targetKey.startsWith(prefix))return undefined;
  const name=targetKey.slice(prefix.length);
  return name&&name===name.trim()&&name.length<=512?{name}:undefined;
}
export function sectionAssignmentChange(assignments:Readonly<Record<string,string>>,id:string,previous:string|undefined,targetKey:string|null):{name:string|null}|undefined {
  const target=sectionAssignmentTarget(id,targetKey);
  if(!target||assignedSection(assignments,id)!==previous||(target.name??undefined)===previous)return undefined;
  return target;
}
export function liveSectionDrag(drag:SectionAssignmentDrag|null,scopeKey:string,assignments:Readonly<Record<string,string>>,targetKey:string|null):drag is SectionAssignmentDrag {
  return !!drag&&drag.scopeKey===scopeKey&&drag.source.isConnected&&!drag.source.closest('[hidden], [inert], [aria-hidden="true"]')&&!!sectionAssignmentChange(assignments,drag.id,drag.previous,targetKey);
}
