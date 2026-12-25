import type { DamageType } from 'rules-engine/schemas';
import { damageLabel } from '../labels';

/** Display a declared/resolved damage component, not a new damage calculation. */
export function spellDamageRows(damage: readonly { dice: string; type: DamageType | DamageType[]; addModifier?: true | undefined }[]): { value: string }[] {
  return damage.map(part => ({
    value: part.dice + (part.addModifier ? ' + mod.' : '') + ' ' + (Array.isArray(part.type) ? part.type.map(damageLabel).join(' ou ') : damageLabel(part.type)),
  }));
}
