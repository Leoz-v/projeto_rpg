import { describe, expect, it } from 'vitest';
import { describePredicate, effectParameters, effectTargetLabel } from './effect-presentation';
import { projectEffectDescriptions } from './actor-effect-summary';

describe('native effect presentation', () => {
  it('presents every item effect without raw JSON and keeps actual values and predicates', () => {
    const effects = [{ type: 'flat_bonus', target: 'ac', value: 2, when: { all: [{ wearingArmor: false }, { wieldingShield: true }] } }, { type: 'crit_range', min: 19 }] as const;
    const rows = projectEffectDescriptions([{ ...effects[0], when: { all: [{ wearingArmor: false }, { wieldingShield: true }] } }, effects[1]]);
    expect(rows[0]?.name).toBe('+2 em CA');
    expect(rows[0]?.summary).toContain('Quando: (Sem armadura) e (Empunhando escudo)');
    expect(rows[1]).toMatchObject({ name: 'Acerto crítico a partir de 19', summary: 'Mínimo: 19' });
    expect(rows.map(row => row.summary).join('')).not.toMatch(/[{\[]/);
  });

  it('retains the full declared value rather than implying it was evaluated', () => {
    expect(effectParameters({ type: 'flat_bonus', target: 'speed.fly', value: { ability: 'dex', min: 1 } })).toContain('Atributo: Destreza · Mínimo: 1');
    expect(effectTargetLabel('damage.fire')).toBe('Fogo');
    expect(describePredicate({ not: { against: { concentration: true } } })).toBe('Não (Para manter concentração)');
  });
});
