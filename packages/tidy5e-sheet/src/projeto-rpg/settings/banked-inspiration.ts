import {validDragIdentity} from '../features/drag-and-drop';
import type { BankedInspiration, SessionCharacter } from '../host-api';

export interface BankedResource {
  id: string;
  name: string;
  max: number;
}

/** Legacy bridges expose resources as unknown. Do not synthesize missing maxima. */
export function bankedResources(resources: readonly unknown[] | undefined): BankedResource[] {
  const found = new Map<string,BankedResource>();
  const ambiguous=new Set<string>();
  for (const resource of resources ?? []) {
    if (typeof resource !== 'object' || resource === null) continue;
    if (!('id' in resource) || !validDragIdentity(resource.id) ||
        !('name' in resource) || typeof resource.name !== 'string' ||
        !('max' in resource) || typeof resource.max !== 'number' ||
        !Number.isSafeInteger(resource.max) || resource.max <= 0) continue;
    if(found.has(resource.id))ambiguous.add(resource.id);
    else found.set(resource.id, { id:resource.id, name:resource.name, max:resource.max });
  }
  return [...found.values()].filter(resource=>!ambiguous.has(resource.id));
}

export function bankedSource(config: BankedInspiration | undefined, character: Pick<SessionCharacter,'id'|'resourcesSpent'>, resources: readonly unknown[] | undefined) {
  if (!config?.enabled) return undefined;
  const resource = bankedResources(resources).find(r=>r.id===config.sources[character.id]);
  if (!resource) return undefined;
  const spent=character.resourcesSpent[resource.id]??0;
  if(!Number.isSafeInteger(spent)||spent<0)return undefined;
  return {...resource, available:Math.max(0,resource.max-spent)};
}

export function canManageBanked(config: BankedInspiration | undefined, canEdit: boolean, isGm: boolean): boolean {
  return config?.enabled === true && canEdit && (!config.gmOnly || isGm);
}

export function validBankedSourceChange(current:string,requested:string,resources:readonly unknown[]|undefined):boolean {
  return current!==requested&&(requested===''||bankedResources(resources).some(resource=>resource.id===requested));
}
