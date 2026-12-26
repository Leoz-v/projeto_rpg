import { isObject, type JsonValue } from './schema-form';

/** Only fields implemented by the native spell resolution engine. The activity
 * still owns the data; this is a second view of the same declaration. */
const FIELDS: Readonly<Record<string, readonly string[]>> = {
  attack: ['onHitConditions', 'conditionsEnd', 'drain'],
  save: ['onFailConditions', 'onFailEffects', 'conditionChoice', 'options', 'conditionsEnd',
    'onSuccessNextAttack', 'repeat', 'autoSuccessIfImmune', 'zone', 'breaksConcentration'],
  heal: ['endConditions'],
  condition: ['conditions', 'conditionsEnd'],
  buff: ['effects', 'upcast', 'options', 'variants', 'weapon', 'effectsEnd', 'endConditions', 'hpMax', 'reaction', 'casterEffects'],
  cure: ['options'],
  revive: ['penalty', 'endConditions', 'endAfflictions'],
};
export function spellEffectFields(part: JsonValue | undefined): readonly string[] {
  return isObject(part) && typeof part.kind === 'string' ? FIELDS[part.kind] ?? [] : [];
}
export function spellActivityWithoutEffects(part: JsonValue): JsonValue {
  if (!isObject(part)) return part;
  const fields = new Set(spellEffectFields(part));
  return Object.fromEntries(Object.entries(part).filter(([key]) => !fields.has(key)));
}
export function configuredSpellEffect(value: unknown): boolean {
  return value !== undefined && value !== null && (Array.isArray(value) ? value.length > 0 : value !== false);
}
