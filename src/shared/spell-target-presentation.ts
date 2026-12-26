import type { Area, SpellPart } from 'rules-engine/schemas';
import type { ResolvedSpellPart } from 'rules-engine/spells';

/** Native counts describe parts of a single cast, not independent target systems. */
export type SpellTargetMode = 'attacks' | 'applications' | 'targets' | 'weapon' | 'self';
export interface SpellTargetPart {
  kind: string;
  label?: string | undefined;
  mode: SpellTargetMode;
  base?: number | undefined;
  perSlot?: number | undefined;
  effective?: number | undefined;
}

export function spellTargetMode(kind: unknown): SpellTargetMode | undefined {
  switch (kind) {
    case 'attack': return 'attacks';
    case 'damage': return 'applications';
    case 'save': case 'heal': case 'condition': case 'buff': case 'cure': case 'revive': return 'targets';
    case 'weapon_attack': return 'weapon';
    case 'teleport': return 'self';
    default: return undefined;
  }
}
export function spellTargetParts(parts: readonly SpellPart[], resolved?: readonly ResolvedSpellPart[]): SpellTargetPart[] {
  return parts.flatMap((part, index) => {
    const mode=spellTargetMode(part.kind);
    if (!mode) return [];
    const count=mode==='weapon'||mode==='self'?undefined:part.count;
    const actual=resolved?.[index];
    return [{kind:part.kind,label:part.label,mode,base:count?.base??(mode==='attacks'||mode==='applications'||mode==='weapon'||mode==='self'?1:undefined),
      perSlot:count?.perSlot,effective:mode==='weapon'||mode==='self'?1:actual?.count}];
  });
}
export function spellTargetText(mode: SpellTargetMode, count?: number): string {
  if(mode==='self')return 'O próprio conjurador';
  if(mode==='weapon')return '1 alvo (ataque com arma)';
  if(count===undefined)return 'Alvos definidos na conjuração';
  if(mode==='attacks')return String(count)+(count===1?' ataque':' ataques');
  if(mode==='applications')return String(count)+(count===1?' aplicação de dano':' aplicações de dano');
  return 'Até '+String(count)+(count===1?' alvo':' alvos');
}

export const SPELL_AREA_LABELS: Record<Area['shape'], string> = {
  sphere:'Esfera', cylinder:'Cilindro', cone:'Cone', line:'Linha', cube:'Cubo', emanation:'Emanação',
};
export function spellAreaDescription(area: Area | undefined): string | undefined {
  if(!area)return undefined;
  const prefix=('count' in area && area.count?String(area.count)+' × ':'')+SPELL_AREA_LABELS[area.shape]+': ';
  switch(area.shape) {
    case 'sphere': case 'emanation':return prefix+String(area.radius)+' ft de raio';
    case 'cylinder':return prefix+String(area.radius)+' ft de raio × '+String(area.height)+' ft de altura';
    case 'cone':return prefix+String(area.length)+' ft de comprimento';
    case 'line':return prefix+String(area.length)+' × '+String(area.width)+' ft (comprimento × largura)';
    case 'cube':return prefix+String(area.size)+' ft de lado · '+(area.origin==='self'?'Conjurador':'Ponto escolhido');
  }
}
