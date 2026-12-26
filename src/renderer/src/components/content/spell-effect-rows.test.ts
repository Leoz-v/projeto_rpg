import { describe, expect, it } from 'vitest';
import { spellEffectRows } from './spell-effect-rows';
import { spellActivityWithoutEffects, spellEffectFields } from './spell-effect-fields';

describe('native spell effect rows', () => {
  it('projects the target, caster, upcast, option, and replacement variant without inventing documents', () => {
    const bonus = { type: 'flat_bonus', target: 'ac', value: 2 };
    const part = { kind: 'buff', label: 'Proteção', effects: [bonus], upcast: [bonus], casterEffects: [bonus],
      options: [{ label: 'Proteção A', effects: [bonus], upcast: [bonus] }],
      variants: [{ slot: 3, effects: [bonus] }], effectsEnd: 'caster_turn_end', count: { base: 2 } };
    const effects = spellEffectRows([part], '1 minute', true);
    expect(effects).toHaveLength(6);
    expect(new Set(effects.map(row => row.id)).size).toBe(6);
    expect(effects.filter(row => !row.id.includes('casterEffects')).every(row => row.durationText === 'Fim do próximo turno do conjurador')).toBe(true);
    expect(effects.find(row => row.id.includes('casterEffects'))?.durationText).toBe('1 minute · Concentração');
    expect(effects.map(row => row.sourceText)).toEqual(expect.arrayContaining([
      'Proteção · Efeitos no alvo', 'Proteção · Efeitos no conjurador', 'Proteção · Efeitos por círculo adicional',
      'Proteção · Opção: Proteção A', 'Proteção · Variante · círculo 3',
    ]));
    expect(effects[0]?.summary).toContain('CA');
    expect(effects.every(row => row.configuration === undefined && row.disabled === undefined)).toBe(true);
    expect(spellActivityWithoutEffects(part)).toEqual({ kind: 'buff', label: 'Proteção', count: { base: 2 } });
    expect(part.effects).toEqual([bonus]);
  });

  it('renders native conditions, choices, removal and automation timing; damage alone is not an effect document', () => {
    const rows = spellEffectRows([
      { kind: 'save', onFailConditions: ['blinded', 'deafened'], conditionChoice: true, conditionsEnd: 'target_turn_end', repeat: { at: 'turn_end' }, zone: { enter: true } },
      { kind: 'heal', endConditions: ['poisoned'] },
      { kind: 'cure', options: [{ label: 'Remoção de maldição', curses: 'one' }] },
      { kind: 'damage', damage: [{ dice: '1d6', type: 'fire' }] },
    ], '1 minute');
    expect(rows).toHaveLength(6);
    expect(rows[0]).toMatchObject({ name: 'Cego', declarationCategory: 'condition', durationText: 'Fim do turno do alvo' });
    expect(rows[0]?.summary).toContain('à escolha');
    expect(rows.find(row => row.name === 'Envenenado')?.durationText).toBe('Remoção imediata');
    expect(rows.find(row => row.name === 'Salvaguarda na área')?.summary).toContain('ao entrar nela');
    expect(rows.find(row => row.name === 'Remoção de maldição')?.durationText).toBe('Aplicação imediata');
    expect(spellEffectFields({ kind: 'teleport' })).toEqual([]);
  });

  it('leaves incomplete definitions editable without claiming unconfigured effects', () => {
    expect(spellEffectRows(undefined)).toEqual([]);
    expect(spellEffectRows([{ kind: 'buff', effects: [], upcast: [], options: [] }])).toEqual([]);
    expect(spellEffectRows([{ kind: 'save', zone: {} }])[0]?.summary).toContain('Ao iniciar o turno');
    expect(spellEffectRows([{ kind: 'condition', conditions: ['prone'] }], 'Instantaneous')[0]?.durationText).toBe('Até remoção manual');
    expect(spellEffectRows([{ kind: 'condition', conditions: ['invisible'], conditionsEnd: 'spell' }], '1 minute')[0]?.durationText).toBe('1 minute');
  });
});
