import type { TidyItemSheetData } from 'tidy5e-sheet';
import { z } from 'zod';
import { HomebrewEquipmentPredicateSchema, HomebrewPassiveEffectsSchema, type HomebrewPassiveEffect } from '../../../shared/protocol';

type Effect = NonNullable<TidyItemSheetData['effects']>[number];

/** A lista de modificações corresponde ao conjunto ordenado de efeitos nativos. */
export function projectPassiveEffects(effects: readonly HomebrewPassiveEffect[]): Effect[] {
  return [{ id: 'passive', name: 'Efeitos passivos', configuration: { kind: 'base', magical: true,
    changes: effects.map((effect, index) => ({
      id: `passive:${index}`, type: effect.type,
      key: effect.type === 'flat_bonus' ? effect.target
        : 'condition' in effect ? 'condition.' + effect.condition : 'damage.' + effect.damageType,
      value: effect.type === 'flat_bonus' ? String(effect.value) : 'true',
      ...('when' in effect && effect.when !== undefined ? { conditions: JSON.stringify(effect.when) } : {}),
    })),
  } }];
}

const Change = z.strictObject({
  id: z.string().min(1).max(100), key: z.string().min(1).max(100),
  type: z.enum(['flat_bonus', 'resistance', 'immunity']), value: z.string().max(10),
  conditions: z.string().max(100).optional(),
});
const Group = z.strictObject({
  id: z.enum(['passive', 'ac']), name: z.string(),
  configuration: z.strictObject({ kind: z.literal('base'), magical: z.literal(true), changes: z.array(Change).min(1).max(6) }),
});

export function parsePassiveEffects(effects: unknown, legacy: boolean): HomebrewPassiveEffect[] | undefined {
  const parsed = z.tuple([Group]).safeParse(effects);
  if (!parsed.success) return undefined;
  const group = parsed.data[0];
  if (group.id !== (legacy ? 'ac' : 'passive') || group.name !== (legacy ? 'Bônus de CA' : 'Efeitos passivos')) return undefined;
  const rows = group.configuration.changes;
  if (new Set(rows.map(row => row.id)).size !== rows.length) return undefined;
  const native: unknown[] = [];
  for (const row of rows) {
    if (row.type === 'flat_bonus') {
      if (!/^[1-3]$/.test(row.value)) return undefined;
      let when: z.infer<typeof HomebrewEquipmentPredicateSchema> | undefined;
      if (row.conditions !== undefined) {
        if (row.key !== 'ac') return undefined;
        try {
          const predicate = HomebrewEquipmentPredicateSchema.safeParse(JSON.parse(row.conditions));
          if (!predicate.success) return undefined;
          when = predicate.data;
        } catch { return undefined; }
      }
      native.push({ type: row.type, target: row.key, value: Number(row.value), ...(when === undefined ? {} : { when }) });
    } else {
      if (row.value !== 'true' || row.conditions !== undefined) return undefined;
      if (row.key.startsWith('damage.')) native.push({ type: row.type, damageType: row.key.slice(7) });
      else if (row.type === 'immunity' && row.key.startsWith('condition.')) native.push({ type: row.type, condition: row.key.slice(10) });
      else return undefined;
    }
  }
  const result = HomebrewPassiveEffectsSchema.safeParse(native);
  return result.success ? result.data : undefined;
}
