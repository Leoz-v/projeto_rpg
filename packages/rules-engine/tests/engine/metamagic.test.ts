import { describe, expect, it } from 'vitest';
import { MAX_RNG, rollDice, seededRng } from '../../src/engine/dice';
import { checkAfterRoll, checkMetamagic, checkOverchannel, durationMinutes, empoweredDice, type MetamagicContext, overchannelBacklash, rerollDamageDice, transmuteParts } from '../../src/engine/metamagic';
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
  it.each(['60 feet','60 ft'])('accepts the native numeric range spelling %s', range => {
    expect(checkMetamagic({...spell('fireball'),range},{options:['distant']},ctx({castLevel:3})))
      .toMatchObject({ok:true,notes:['Metamagic: distant spell (1)','distant spell: alcance de 120 ft']});
  });
  it('recognizes both SRD and imported one-action cast strings without altering them', () => {
    expect(checkMetamagic({...spell('fireball'),castingTime:'1 action'},{options:['quickened']},ctx({castLevel:3}))).toMatchObject({ok:true});
    expect(checkMetamagic({...spell('fireball'),castingTime:'1 bonus action'},{options:['quickened']},ctx({castLevel:3}))).toMatchObject({ok:false});
  });
  it.each(['1 mi','5 m','2 km','1.5 miles'])('recognizes imported distance units %s', range => {
    expect(checkMetamagic({...spell('fireball'),range},{options:['distant']},ctx({castLevel:3})))
      .toMatchObject({ok:true,notes:['Metamagic: distant spell (1)','distant spell: alcance dobrado ('+range+')']});
  });
  it('supports a singular foot without translating the native range', () => {
    expect(checkMetamagic({...spell('fireball'),range:'1 foot'},{options:['distant']},ctx({castLevel:3})))
      .toMatchObject({ok:true,notes:['Metamagic: distant spell (1)','distant spell: alcance de 2 ft']});
  });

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
    const wall = checkMetamagic(spell('prismatic_wall'), { options: ['heightened'] }, ctx());
    expect(wall.ok && wall.notes.some((n) => n.includes('a mesa aplica'))).toBe(true);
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

  it('uses the same exact duration as area expiration, leaving ambiguous formulae manual', () => {
    const base=spell('bless');
    expect(durationMinutes('1.5 hours')).toBe(90);
    expect(durationMinutes('120 seconds')).toBe(2);
    expect(durationMinutes('Concentration, up to 0.07 hours')).toBe(4.2);
    for(const duration of ['1 + (@item.level - 8) * 7 hour','10 minutes or 1 hour','1 hour (only at night)','0.5 seconds']) {
      expect(durationMinutes(duration)).toBeUndefined();
      expect(checkMetamagic({...base,duration},{options:['extended']},ctx())).toMatchObject({ok:false});
    }
    expect(checkMetamagic({...base,duration:'120 seconds'},{options:['extended']},ctx())).toMatchObject({ok:true,notes:['Metamagic: extended spell (1)','extended spell: dura 4 minuto(s)','extended spell: Vantagem nas salvaguardas para manter a Concentração']});
    const fraction=checkMetamagic({...base,duration:'70 seconds'},{options:['extended']},ctx());
    expect(fraction.ok&&fraction.notes).toContain('extended spell: dura 2 minuto(s) e 20 segundo(s)');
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

describe('after the roll: Empowered and Seeking Spell (note 0110)', () => {
  const after = { known: KNOWN, activeFeatures: new Set<string>(), freeAvailable: true, available: () => 5 };

  it('costs the option points, even with another option used at casting; free with Arcane Apotheosis', () => {
    expect(checkAfterRoll('empowered', after)).toEqual({ ok: true, name: 'empowered spell', cost: { resourceId: 'sorcery_points', amount: 1 }, freeUsed: false, notes: [] });
    expect(checkAfterRoll('seeking', { ...after, available: () => 0 })).toEqual({ ok: false, error: 'seeking spell: precisa de 1 ponto(s) e restam 0' });
    expect(checkAfterRoll('seeking', { ...after, known: { options: [], boosts: [] } })).toEqual({ ok: false, error: 'Você não conhece essa opção de Metamagic (seeking)' });
    const free = checkAfterRoll('seeking', { ...after, activeFeatures: new Set(['innate_sorcery']), available: () => 0 });
    expect(free).toEqual({ ok: true, name: 'seeking spell', freeUsed: true, notes: ['Arcane Apotheosis: seeking spell sem custo'] });
    expect(checkAfterRoll('seeking', { ...after, activeFeatures: new Set(['innate_sorcery']), freeAvailable: false })).toMatchObject({ freeUsed: false, cost: { amount: 1 } });
  });

  it('Empowered rerolls the chosen dice, up to the Charisma modifier (minimum 1)', () => {
    expect(empoweredDice(-1)).toBe(1);
    expect(empoweredDice(4)).toBe(4);
    const groups = [
      { dice: '8d6', type: 'fire' as const, rolls: [1, 2, 6, 6, 6, 6, 6, 6].map((value) => ({ sides: 6, value })), total: 39 },
      { dice: '1d4+1', type: 'force' as const, rolls: [{ sides: 4, value: 1 }], total: 2 },
    ];
    const rng = { roll: (sides: number) => sides };
    const result = rerollDamageDice(groups, [{ group: 0, die: 0 }, { group: 0, die: 1 }, { group: 1, die: 0 }], rng);
    expect(result.ok && result.groups.map((g) => g.total)).toEqual([48, 5]);
    expect(result.ok && result.rerolled).toEqual([
      { group: 0, die: 0, sides: 6, before: 1, after: 6 },
      { group: 0, die: 1, sides: 6, before: 2, after: 6 },
      { group: 1, die: 0, sides: 4, before: 1, after: 4 },
    ]);
    // A rolagem original não muda.
    expect(groups[0]?.total).toBe(39);
    expect(rerollDamageDice(groups, [{ group: 0, die: 8 }], rng)).toEqual({ ok: false, error: 'Esse dado não está na rolagem' });
    expect(rerollDamageDice(groups, [{ group: 0, die: 0 }, { group: 0, die: 0 }], rng)).toEqual({ ok: false, error: 'Dado repetido' });
  });
});

describe('Overchannel (note 0110)', () => {
  const overchannel = { name: 'Overchannel', spell: { classId: 'wizard' }, maxSlotLevel: 5, backlash: { die: 12, damageType: 'necrotic' as const }, source };
  const wizard = { classIds: ['wizard'] };

  it('a Wizard spell that deals damage, with a slot of levels 1 to 5', () => {
    expect(checkOverchannel(spell('fireball'), overchannel, { ...wizard, slotLevel: 3 })).toEqual({ ok: true, notes: ['Overchannel: dano máximo no turno em que conjura'] });
    expect(checkOverchannel(spell('fireball'), undefined, { ...wizard, slotLevel: 3 })).toEqual({ ok: false, error: 'Você não tem o Overchannel' });
    expect(checkOverchannel(spell('fireball'), overchannel, { ...wizard, slotLevel: 6 })).toEqual({ ok: false, error: 'Overchannel: só com espaço de 1º a 5º círculo' });
    expect(checkOverchannel(spell('fire_bolt'), overchannel, wizard)).toEqual({ ok: false, error: 'Overchannel: só conjurando com um espaço de magia' });
    expect(checkOverchannel(spell('fireball'), overchannel, { classIds: ['sorcerer'], slotLevel: 3 })).toEqual({ ok: false, error: 'Overchannel não vale em Fireball' });
    expect(checkOverchannel(spell('mage_armor'), overchannel, { ...wizard, slotLevel: 1 })).toEqual({ ok: false, error: 'Overchannel: Mage Armor não causa dano' });
  });

  it('no backlash the first time; then the use number in d12 per slot level', () => {
    expect(overchannelBacklash(overchannel, 1, 3)).toBeUndefined();
    expect(overchannelBacklash(overchannel, 2, 3)).toBe('6d12');
    expect(overchannelBacklash(overchannel, 3, 5)).toBe('15d12');
  });

  it('the maximum rolls every die at its highest', () => {
    expect(rollDice('8d6+2', MAX_RNG)).toMatchObject({ total: 50 });
    expect(rollDice('8d6', seededRng(1)).total).toBeLessThan(48);
  });

  it('the Evoker gets it at level 14', () => {
    const grant = srd.subclasses.find((s) => s.id === 'evoker')?.levels.find((l) => l.level === 14)?.grants[0];
    const effects = grant?.kind === 'feature' ? grant.feature.effects : [];
    const sheet = derive({ steps: CharacterSchema.shape.steps.parse(sorcerer.character.steps), baseScores: CharacterSchema.shape.baseScores.parse(sorcerer.character.baseScores), adjustments: [{ id: 'a', name: 'Teste', effects }] });
    expect(sheet.overchannel).toMatchObject({ spell: { classId: 'wizard' }, maxSlotLevel: 5, backlash: { die: 12, damageType: 'necrotic' } });
  });
});
