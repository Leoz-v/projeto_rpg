import { describe, expect, it } from 'vitest';
import { applyOwnUse, inspirationUseless, selfUseLabel } from '../../src/engine/inspiration';
import { resourcesAfterRest, resourcesAtTurnStart } from '../../src/engine/resources';
import { seededRng } from '../../src/engine/dice';
import { applySpellBoosts, resolveSpellParts } from '../../src/engine/spells';
import { resolveAttack } from '../../src/engine/attack';
import { EffectSchema } from '../../src/schemas/effect';
import { loadSrdCompendium } from '../../src/srd';
import { derive } from './helpers';

/** O que muda um ataque (nota 0105): Vantagem, maestria trocada, tipo de dano, Brutal Strike, Peerless Aim, Foe Slayer. */

const adjustment = (effects: unknown[]) => ({ id: 'a', name: 'Teste', effects });
const srd = loadSrdCompendium();

/** Os efeitos de uma característica do compêndio, por id, onde quer que esteja. */
function featureEffects(id: string): unknown[] {
  const found: unknown[] = [];
  const walk = (o: unknown): void => {
    if (Array.isArray(o)) o.forEach(walk);
    else if (o !== null && typeof o === 'object') {
      const record = o as Record<string, unknown>;
      if (record.id === id && typeof record.description === 'string' && Array.isArray(record.effects)) found.push(...(record.effects as unknown[]));
      Object.values(record).forEach(walk);
    }
  };
  walk([srd.classes, srd.subclasses, srd.feats, srd.species]);
  return found;
}

describe('schemas', () => {
  it('validates attack_advantage, mastery_swap, unarmed_damage_type and the combat_effect part', () => {
    const base = { type: 'attack_advantage', id: 'x', name: 'X' };
    expect(EffectSchema.safeParse({ ...base, against: { markedBy: 'hunters_mark' } }).success).toBe(true);
    expect(EffectSchema.safeParse({ ...base, against: { grappledByYou: true } }).success).toBe(true);
    expect(EffectSchema.safeParse({ ...base, against: { missed: true } }).success).toBe(true);
    expect(EffectSchema.safeParse({ ...base, against: {} }).success).toBe(false);
    expect(EffectSchema.safeParse({ type: 'mastery_swap', masteries: ['push', 'sap', 'slow'] }).success).toBe(true);
    expect(EffectSchema.safeParse({ type: 'mastery_swap', masteries: [] }).success).toBe(false);
    expect(EffectSchema.safeParse({ type: 'unarmed_damage_type', damageTypes: ['force'] }).success).toBe(true);
    const use = { type: 'feature_use', id: 'steady_aim', name: 'Steady Aim', parts: [{ kind: 'combat_effect', effect: 'steady' }] };
    expect(EffectSchema.safeParse(use).success).toBe(true);
    expect(EffectSchema.safeParse({ ...use, parts: [{ kind: 'combat_effect', effect: 'vex' }] }).success).toBe(false);
  });

  it('the hit use is only for attack rolls, and turn_start is a recharge', () => {
    const hit = { type: 'self_inspiration', id: 'peerless_aim', name: 'Peerless Aim', resource: 'peerless_aim', use: 'hit', rolls: ['attack'] };
    expect(EffectSchema.safeParse(hit).success).toBe(true);
    expect(EffectSchema.safeParse({ ...hit, rolls: ['attack', 'save'] }).success).toBe(false);
    expect(EffectSchema.safeParse({ type: 'resource', id: 'peerless_aim', name: 'Peerless Aim', max: 1, recharge: 'turn_start' }).success).toBe(true);
    expect(EffectSchema.safeParse({ type: 'advantage', target: 'attack.all', when: { attackAbility: 'str' } }).success).toBe(true);
  });
});

describe('the sheet', () => {
  it('Advantage with the attack ability predicate only on Strength attacks (Reckless Attack)', () => {
    const sheet = derive({
      adjustments: [adjustment([{ type: 'advantage', target: 'attack.all', when: { attackAbility: 'str' } }])],
      inventory: { items: [{ instanceId: 's', itemId: 'longsword', equipped: true }, { instanceId: 'b', itemId: 'shortbow', equipped: true }] },
    });
    expect(sheet.attacks.find((a) => a.instanceId === 's')?.attack.roll.mode).toBe('advantage');
    expect(sheet.attacks.find((a) => a.instanceId === 'b')?.attack.roll.mode).toBe('normal');
  });

  it('lists the attack advantages, the mastery swap and the unarmed damage types', () => {
    const sheet = derive({
      adjustments: [
        adjustment([
          { type: 'attack_advantage', id: 'precise_hunter', name: 'Precise Hunter', against: { markedBy: 'hunters_mark' } },
          { type: 'attack_advantage', id: 'studied_attacks', name: 'Studied Attacks', against: { missed: true } },
          { type: 'mastery_swap', masteries: ['push', 'sap', 'slow'] },
          { type: 'unarmed_damage_type', damageTypes: ['force', 'bludgeoning'] },
        ]),
      ],
    });
    expect(sheet.attackAdvantages.map((a) => a.id)).toEqual(['precise_hunter', 'studied_attacks']);
    expect(sheet.masterySwap).toEqual(['push', 'sap', 'slow']);
    // O tipo normal (Contundente) não é uma troca.
    expect(sheet.attacks.find((a) => a.instanceId === 'unarmed')?.damageTypes).toEqual(['force']);
    expect(derive({}).attacks.find((a) => a.instanceId === 'unarmed')?.damageTypes).toBeUndefined();
  });

  it('a feature use with a combat effect keeps the part (Steady Aim)', () => {
    const sheet = derive({ adjustments: [adjustment(featureEffects('steady_aim'))] });
    expect(sheet.featureUses.find((u) => u.id === 'steady_aim')?.parts).toEqual([{ kind: 'combat_effect', effect: 'steady' }, { kind: 'note', text: 'Deslocamento 0 até o fim do turno' }]);
  });
});

describe('Brutal Strike in the compendium', () => {
  it('forgoes Advantage, needs Reckless Attack and has free effect options; level 17 has 2d10 and two effects', () => {
    const [rider, ...options] = featureEffects('brutal_strike');
    expect(rider).toMatchObject({ type: 'attack_rider', dice: '1d10', forgoAdvantage: true, requiresUse: 'reckless_attack' });
    expect(options.map((o) => (o as { id: string; dice: number }).dice)).toEqual([0, 0]);
    expect(featureEffects('improved_brutal_strike').map((o) => (o as { id: string }).id)).toEqual(['staggering_blow', 'sundering_blow']);
    expect(featureEffects('improved_brutal_strike_17')).toMatchObject([{ type: 'attack_rider', id: 'brutal_strike', dice: '2d10' }, { type: 'rider_option_limit', max: 2 }]);
  });

  it('the options with no dice are valid on the sheet, with the effect part', () => {
    const sheet = derive({
      adjustments: [adjustment(featureEffects('brutal_strike'))],
      inventory: { items: [{ instanceId: 's', itemId: 'longsword', equipped: true }] },
    });
    const rider = sheet.attacks.find((a) => a.instanceId === 's')?.riders.find((r) => r.id === 'brutal_strike');
    expect(rider).toMatchObject({ forgoAdvantage: true, requiresUse: 'reckless_attack', options: { max: 1 } });
    expect(rider?.options?.list.find((o) => o.id === 'hamstring_blow')?.parts).toEqual([{ kind: 'combat_effect', effect: 'hamstring' }]);
  });
});

describe('Peerless Aim', () => {
  it('hits without changing the d20, only in attack rolls; turn_start uses come back at the turn start and on any rest', () => {
    const use = { name: 'Peerless Aim', use: 'hit' as const, bonus: 0 };
    expect(applyOwnUse({ mode: 'normal', natural: 3, total: 8 }, use, seededRng(1))).toMatchObject({ total: 8, natural: 3 });
    expect(selfUseLabel(use)).toBe('Peerless Aim (acerta)');
    expect(inspirationUseless({ steps: [], critical: false, fumble: true }, 'attack', 'hit')).toBeUndefined();
    expect(inspirationUseless({ steps: [], critical: false, fumble: false }, 'save', 'hit')).toBe('Só numa jogada de ataque contra um alvo');
    const resources = [{ id: 'peerless_aim', recharge: 'turn_start' as const }, { id: 'rage', recharge: 'long_rest' as const }];
    expect(resourcesAtTurnStart(resources, { peerless_aim: 1, rage: 1 })).toEqual({ rage: 1 });
    expect(resourcesAfterRest(resources, { peerless_aim: 1, rage: 1 }, 'short')).toEqual({ rage: 1 });
  });

  it('a forced hit is a hit, not a critical', () => {
    const result = resolveAttack(
      {
        d20: { mode: 'normal', modifier: 0 },
        targetAc: 30,
        rollDamage: () => ({ groups: [{ dice: '1d8', type: 'slashing', rolls: [{ sides: 8, value: 5 }], total: 5 }], bonus: 0 }),
        defenses: { damageReductions: [], resistances: [], vulnerabilities: [], damageImmunities: [], conditionImmunities: [] },
        autoHit: true,
      },
      seededRng(3),
    );
    expect(result).toMatchObject({ hit: true, critical: false });
  });
});

describe('Foe Slayer', () => {
  it('the Hunter’s Mark die becomes a d10', () => {
    const spell = srd.spells.find((s) => s.id === 'hunters_mark');
    if (!spell) throw new Error('hunters_mark');
    const boost = { spell: { spellId: 'hunters_mark' }, bonus: { kind: 'die' as const, sides: 10 }, source: { kind: 'class' as const, id: 'ranger', name: 'Ranger' } };
    const out = applySpellBoosts(spell, resolveSpellParts(spell, { characterLevel: 20, modifier: 3 }), [boost], { classIds: ['ranger'] });
    expect(out.parts[0]).toMatchObject({ kind: 'buff', effects: [{ type: 'target_damage', dice: '1d10' }] });
    expect(out.notes).toEqual(['Ranger: o dano extra usa d10']);
  });

  it('the ranger features carry the effects', () => {
    expect(featureEffects('foe_slayer')).toEqual([{ type: 'spell_boost', spell: { spellId: 'hunters_mark' }, bonus: { kind: 'die', sides: 10 } }]);
    expect(featureEffects('precise_hunter')).toMatchObject([{ type: 'attack_advantage', against: { markedBy: 'hunters_mark' } }]);
  });
});
