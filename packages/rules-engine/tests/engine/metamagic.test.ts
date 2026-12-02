import { describe, expect, it } from 'vitest';
import { checkMetamagic, durationMinutes, type MetamagicContext, transmuteParts } from '../../src/engine/metamagic';
import { resolveSpellParts } from '../../src/engine/spells';
import { availableSpellSlots, spellSlotsAfterRest } from '../../src/engine/spell-slots';
import type { SheetMetamagic } from '../../src/engine/types';
import { CharacterSchema } from '../../src/schemas/character';
import type { MetamagicOption } from '../../src/schemas/effect';
import type { Spell } from '../../src/schemas/spell';
import { loadSrdCompendium } from '../../src/srd';
import sorcerer from '../fixtures/human-sorcerer-3.json';
import { derive } from './helpers';

/** Metamagic e os Pontos de Feitiçaria (nota 0109). */

const srd = loadSrdCompendium();
const spell = (id: string): Spell => {
  const found = srd.spells.find((s) => s.id === id);
  if (!found) throw new Error(id);
  return found;
};
const source = { kind: 'class' as const, id: 'sorcerer', name: 'Metamagic' };
const COSTS: Record<MetamagicOption, number> = { careful: 1, distant: 1, empowered: 1, extended: 1, heightened: 2, quickened: 2, seeking: 1, subtle: 1, transmuted: 1, twinned: 1 };
const KNOWN: SheetMetamagic = {
  options: (Object.keys(COSTS) as MetamagicOption[]).map((option) => ({ option, name: `${option} spell`, resourceId: 'sorcery_points', cost: COSTS[option], source })),
  boosts: [
    { boost: 'second_option', name: 'Sorcery Incarnate', whileFeature: 'innate_sorcery', source },
    { boost: 'free_once_per_turn', name: 'Arcane Apotheosis', whileFeature: 'innate_sorcery', source },
  ],
};
const ctx = (over: Partial<MetamagicContext> = {}): MetamagicContext => ({ known: KNOWN, activeFeatures: new Set(), freeAvailable: true, castLevel: 1, available: () => 5, ...over });
const errorOf = (id: string, options: MetamagicOption[], over: Partial<MetamagicContext> = {}, damageType?: 'cold' | 'fire') => {
  const result = checkMetamagic(spell(id), { options, damageType }, ctx(over));
  return result.ok ? undefined : result.error;
};

describe('checking the options', () => {
  it('each option asks something of the spell', () => {
    // Careful e Heightened: uma salvaguarda (Burning Hands sim; Magic Missile não).
    expect(errorOf('burning_hands', ['careful'])).toBeUndefined();
    expect(errorOf('magic_missile', ['heightened'])).toBe('heightened spell: Magic Missile não força salvaguarda');
    // Distant: alcance em pés ou Toque; Pessoal, não.
    expect(errorOf('burning_hands', ['distant'])).toBe('distant spell: o alcance de Burning Hands (Self) não dobra');
    // Extended: 1 minuto ou mais.
    expect(errorOf('fireball', ['extended'], { castLevel: 3 })).toBe('extended spell: Fireball dura menos de 1 minuto');
    // Quickened: o tempo de conjuração é uma ação.
    expect(errorOf('shield', ['quickened'])).toBe('quickened spell: o tempo de conjuração de Shield não é uma ação');
    // Transmuted: um tipo trocável, diferente do de agora.
    expect(errorOf('magic_missile', ['transmuted'], {}, 'fire')).toBe('transmuted spell: Magic Missile não causa dano de ácido, frio, fogo, elétrico, veneno ou trovão');
    expect(errorOf('burning_hands', ['transmuted'], {}, 'fire')).toBe('transmuted spell: o dano de Burning Hands já é desse tipo');
    expect(errorOf('burning_hands', ['transmuted'])).toMatch(/^transmuted spell: escolha o tipo novo/);
    // Twinned: um círculo acima com mais alvos (Hold Person sim; Fireball e truques não).
    expect(errorOf('hold_person', ['twinned'], { castLevel: 2 })).toBeUndefined();
    expect(errorOf('fireball', ['twinned'], { castLevel: 3 })).toBe('twinned spell: Fireball não ganha alvos em círculos maiores');
    expect(errorOf('fire_bolt', ['twinned'], { castLevel: 0 })).toBe('twinned spell: um truque não sobe de círculo');
    // Empowered e Seeking: depois da rolagem.
    expect(errorOf('fire_bolt', ['seeking'])).toBe('seeking spell: usa-se depois da rolagem, não ao conjurar');
    // Uma magia só de texto: a mesa aplica.
    const sleep = checkMetamagic(spell('sleep'), { options: ['heightened'] }, ctx());
    expect(sleep.ok && sleep.notes.some((n) => n.includes('a mesa aplica'))).toBe(true);
  });

  it('one option per spell, two with Innate Sorcery and Sorcery Incarnate; the points must be there', () => {
    expect(errorOf('hold_person', ['twinned', 'extended'], { castLevel: 2 })).toBe('Só uma opção de Metamagic por magia');
    const both = checkMetamagic(spell('hold_person'), { options: ['twinned', 'extended'] }, ctx({ castLevel: 2, activeFeatures: new Set(['innate_sorcery']), freeAvailable: false }));
    expect(both).toMatchObject({ ok: true, costs: [{ resourceId: 'sorcery_points', amount: 2 }], levelBonus: 1, extendedConcentration: true, freeUsed: false });
    expect(errorOf('hold_person', ['twinned'], { castLevel: 2, available: () => 0 })).toBe('Metamagic: precisa de 1 ponto(s) e restam 0');
    expect(errorOf('hold_person', ['twinned', 'twinned'], { castLevel: 2 })).toBe('Opção de Metamagic repetida');
    expect(errorOf('fire_bolt', ['careful'], { known: { options: [], boosts: [] } })).toBe('Você não conhece essa opção de Metamagic (careful)');
  });

  it('Arcane Apotheosis: with Innate Sorcery active, the most expensive option is free once per turn', () => {
    const active = { activeFeatures: new Set(['innate_sorcery']), castLevel: 2 };
    const free = checkMetamagic(spell('hold_person'), { options: ['heightened', 'twinned'] }, ctx(active));
    expect(free).toMatchObject({ ok: true, costs: [{ resourceId: 'sorcery_points', amount: 1 }], freeUsed: true });
    expect(free.ok && free.notes).toContain('Arcane Apotheosis: heightened spell sem custo');
    // Já usada no turno, ou sem o estado ativo: paga.
    expect(checkMetamagic(spell('hold_person'), { options: ['heightened'] }, ctx({ ...active, freeAvailable: false }))).toMatchObject({ costs: [{ amount: 2 }], freeUsed: false });
    expect(checkMetamagic(spell('hold_person'), { options: ['heightened'] }, ctx({ castLevel: 2 }))).toMatchObject({ costs: [{ amount: 2 }], freeUsed: false });
  });

  it('Transmuted changes the listed types; Extended reads the duration', () => {
    const parts = resolveSpellParts(spell('ice_storm'), { slotLevel: 4, characterLevel: 7, modifier: 3 });
    const cold = transmuteParts(parts, 'fire');
    expect(cold[0] && 'damage' in cold[0] ? cold[0].damage.map((d) => d.type) : []).toEqual(['bludgeoning', 'fire']);
    expect(durationMinutes('Concentration, up to 10 minutes')).toBe(10);
    expect(durationMinutes('8 hours')).toBe(480);
    expect(durationMinutes('Instantaneous')).toBeUndefined();
    const extended = checkMetamagic(spell('bless'), { options: ['extended'] }, ctx());
    expect(extended.ok && extended.notes).toContain('extended spell: dura 2 minuto(s)');
  });
});

describe('the sheet', () => {
  const steps = CharacterSchema.shape.steps.parse(sorcerer.character.steps);
  const scores = CharacterSchema.shape.baseScores.parse(sorcerer.character.baseScores);
  const sheet = derive({ steps, baseScores: scores });

  it('the known options, the points and the slots Font of Magic can create at level 3', () => {
    expect(sheet.metamagic.options.map((o) => [o.option, o.cost])).toEqual([
      ['quickened', 2],
      ['twinned', 1],
    ]);
    expect(sheet.resources.find((r) => r.id === 'sorcery_points')?.max).toBe(3);
    expect(sheet.slotConversion).toMatchObject({ resourceId: 'sorcery_points', create: [{ slotLevel: 1, cost: 2 }, { slotLevel: 2, cost: 3 }] });
  });

  it('Sorcerous Restoration, Sorcery Incarnate and Arcane Apotheosis', () => {
    const effects = (id: string) => srd.classes.flatMap((c) => c.levels.flatMap((l) => l.grants)).flatMap((g) => (g.kind === 'feature' && g.feature.id === id ? g.feature.effects : []));
    const withMore = derive({ steps, baseScores: scores, adjustments: [{ id: 'a', name: 'Teste', effects: [...effects('sorcerous_restoration'), ...effects('sorcery_incarnate'), ...effects('arcane_apotheosis')] }] });
    // Ajuste sem classe: a escala é o nível do personagem (3), metade = 1.
    expect(withMore.featureUses.find((u) => u.id === 'sorcerous_restoration')).toMatchObject({ during: 'short_rest', parts: [{ kind: 'regain', resource: 'sorcery_points', amount: 1 }] });
    expect(withMore.featureUses.find((u) => u.id === 'innate_sorcery')?.cost).toEqual({ resourceId: 'innate_sorcery', amount: 1, fallback: { resourceId: 'sorcery_points', amount: 2 } });
    expect(withMore.metamagic.boosts.map((b) => b.boost)).toEqual(['second_option', 'free_once_per_turn']);
  });

  it('created slots add to the level and vanish on a Long Rest', () => {
    const spent = { byLevel: { '1': 4 }, pact: 0, created: { '1': 1, '3': 1 } };
    const pools = availableSpellSlots(sheet.spellcasting, spent);
    expect(pools.levels.map((p) => [p.level, p.available, p.total])).toEqual([
      [1, 1, 5],
      [2, 2, 2],
      [3, 1, 1],
    ]);
    expect(spellSlotsAfterRest(spent, 'short').created).toEqual({ '1': 1, '3': 1 });
    expect(spellSlotsAfterRest(spent, 'long').created).toBeUndefined();
  });
});
