import { isObject, type JsonObject, type JsonValue } from './schema-form';
import { spellTargetMode } from '../../../../shared/spell-target-presentation';
import type { Area } from 'rules-engine/schemas';

export const AREA_DIMENSIONS: Record<Area['shape'], readonly (readonly [string,string])[]> = {
  sphere:[['radius','Raio']], cylinder:[['radius','Raio'],['height','Altura']], cone:[['length','Comprimento']],
  line:[['length','Comprimento'],['width','Largura']], cube:[['size','Lado']], emanation:[['radius','Raio']],
};
export function supportsAreaCount(shape: Area['shape']): boolean {
  return shape==='sphere'||shape==='cylinder'||shape==='cube';
}
export function changeSpellArea(previous: JsonValue|undefined, shape: Area['shape']): JsonObject {
  const prior=isObject(previous)?previous:{};
  if(prior.shape===shape)return prior;
  const next:JsonObject={shape};
  for(const [field] of AREA_DIMENSIONS[shape])next[field]=typeof prior[field]==='number'?prior[field]:5;
  if(shape==='cube')next.origin=prior.origin==='self'?'self':'point';
  if(supportsAreaCount(shape)&&typeof prior.count==='number')next.count=prior.count;
  return next;
}
export function updateSpellPartCount(resolution: JsonValue[], index:number, count: JsonObject|undefined): JsonValue[] {
  const part=resolution[index];
  if(!isObject(part))return resolution;
  const mode=spellTargetMode(part.kind);
  if(!mode||mode==='self'||mode==='weapon')return resolution;
  const next={...part};
  if(count)next.count=count;else delete next.count;
  return resolution.map((value,i)=>i===index?next:value);
}
