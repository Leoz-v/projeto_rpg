import { describe, expect, it } from 'vitest';
import { summarizeEffectChanges, adjustmentSummaryPills } from './actor-effect-summary';

describe('effect summary presentation', () => {
  it('retains every declared parameter and signed values', () => {
    const changes = summarizeEffectChanges([{ type: 'flat_bonus', target: 'ac', value: -2, note: 'Only when applicable' }, { type: 'condition', condition: 'exhaustion', level: 2 }]);
    expect(changes[0]).toMatchObject({ key: 'flat_bonus', mode: 'Bônus' });
    expect(changes[0]?.value.split('\n')).toEqual(expect.arrayContaining(['Alvo: CA', 'Valor: −2', 'Observação: Only when applicable']));
    expect(changes[1]?.value).toContain('Nível: 2');
    expect(summarizeEffectChanges([])).toEqual([]);
  });
  it('does not infer concentration, suppression or disabled state from spell provenance', () => {
    expect(adjustmentSummaryPills({ id: 'a', name: 'Spell', effects: [{ type: 'resistance', damageType: 'fire' }], spell: { characterId: 'caster', spellId: 'spell' } })).toEqual([{ label: 'Efeito de magia' }]);
  });
});
