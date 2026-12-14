import { describe, expect, it } from 'vitest';
import { addDice, addFlat, cantripTier, multiplyDice, initialSpellPartIndices, resolveSpellParts, spellDamageWith } from '../../src/engine/spells';
import { loadSrdCompendium } from '../../src/srd';
import { SpellCureOptionSchema, SpellRevivePartSchema, SpellSchema, SpellTeleportPartSchema } from '../../src/schemas';
import type { ResolvedSpellPart } from '../../src/engine/spells';

const damageOf = (part: ResolvedSpellPart | undefined) => (part && 'damage' in part ? part.damage : []);

/** Resolução das magias de dano (nota 0054). */
const srd = loadSrdCompendium();
const spell = (id: string) => {
  const found = srd.spells.find((s) => s.id === id);
  if (!found) throw new Error(`magia ${id} não está no compêndio`);
  return found;
};

describe('dice expressions', () => {
  it('adds dice of the same size together and keeps the flat part', () => {
    expect(addDice('8d6', '1d6', 2)).toBe('10d6');
    expect(addDice('10d6+40', '3d6', 1)).toBe('13d6+40');
    expect(addDice('1d4+1', '1d6', 1)).toBe('1d4+1d6+1');
    expect(addDice('8d6', '1d6', 0)).toBe('8d6');
  });

  it('multiplies only the dice', () => {
    expect(multiplyDice('1d10', 3)).toBe('3d10');
    expect(multiplyDice('1d4+1', 2)).toBe('2d4+1');
  });

  it('adds a positive or negative modifier', () => {
    expect(addFlat('1d8', 3)).toBe('1d8+3');
    expect(addFlat('1d8', -1)).toBe('1d8-1');
    expect(addFlat('1d8', 0)).toBe('1d8');
    expect(addFlat('2d6+1', -1)).toBe('2d6');
  });
});

describe('cantrip tiers (SRD: levels 5, 11 and 17)', () => {
  it.each([
    [1, 1],
    [4, 1],
    [5, 2],
    [10, 2],
    [11, 3],
    [16, 3],
    [17, 4],
    [20, 4],
  ])('character level %i is tier %i', (level, tier) => {
    expect(cantripTier(level)).toBe(tier);
  });
});

describe('resolveSpellParts', () => {
  it('Misty Step: self range is separate from teleport distance, with no upcast scaling', () => {
    const misty = spell('misty_step');
    expect(misty.range).toBe('Self');
    expect(initialSpellPartIndices(misty)).toEqual([0]);
    expect(resolveSpellParts(misty, { slotLevel: 5, characterLevel: 9, modifier: 4 })).toEqual([
      { kind: 'teleport', subject: 'self', distanceFeet: 30, requiresSight: true, requiresUnoccupiedSpace: true },
    ]);
  });

  it('resolves arbitrary spell IDs, explicit initial timing, range scaling and declarative animation',()=>{
    const source=spell('misty_step');
    const teleport=SpellTeleportPartSchema.parse({kind:'teleport',subject:'self',distanceFeet:20,distancePerSlotFeet:10,requiresSight:false,requiresUnoccupiedSpace:true,timing:'cast',label:'Shift',animation:{departure:'flash',arrival:'rings',color:0x33aaee,durationMs:900}});
    const custom=SpellSchema.parse({...source,id:'world_arcane_shift',name:'Arcane Shift',resolution:[teleport]});
    expect(initialSpellPartIndices(custom)).toEqual([0]);
    expect(resolveSpellParts(custom,{slotLevel:4,characterLevel:7,modifier:3})[0]).toEqual({...teleport,distancePerSlotFeet:undefined,distanceFeet:40});
    const manual={...custom,resolution:[{...teleport,timing:'manual' as const}]};
    expect(initialSpellPartIndices(manual)).toEqual([]);
    const compound=SpellSchema.parse({...custom,resolution:[teleport,{kind:'heal',label:'Heal',healing:{dice:'1d4'}}]});
    expect(initialSpellPartIndices(compound)).toEqual([0]);
    expect(SpellTeleportPartSchema.safeParse({...teleport,animation:{departure:'flash',arrival:'rings',durationMs:99999}}).success).toBe(false);
    expect(SpellTeleportPartSchema.safeParse({...teleport,animation:{departure:'custom_script',arrival:'rings'}}).success).toBe(false);
  });

  it('Fireball: 8d6 Fire, Dexterity save for half, +1d6 per slot above 3', () => {
    const at3 = resolveSpellParts(spell('fireball'), { characterLevel: 5, modifier: 4 });
    // Salvaguarda sem `count`: quantos alvos a mesa marcar.
    expect(at3).toEqual([{ kind: 'save', ability: 'dex', onSuccess: 'half', onFailConditions: [], onFailEffects: [], options: [], damage: [{ dice: '8d6', type: 'fire' }] }]);
    expect(damageOf(resolveSpellParts(spell('fireball'), { slotLevel: 5, characterLevel: 9, modifier: 4 })[0])).toEqual([{ dice: '10d6', type: 'fire' }]);
  });

  it('a slot below the spell level does not shrink the damage', () => {
    expect(damageOf(resolveSpellParts(spell('fireball'), { slotLevel: 1, characterLevel: 5, modifier: 4 })[0])[0]?.dice).toBe('8d6');
  });

  it('Fire Bolt grows with the character level, not the slot', () => {
    const at = (characterLevel: number) => resolveSpellParts(spell('fire_bolt'), { slotLevel: 9, characterLevel, modifier: 5 })[0];
    expect(at(1)).toMatchObject({ kind: 'attack', attackKind: 'ranged', count: 1, damage: [{ dice: '1d10', type: 'fire' }] });
    expect(damageOf(at(5))[0]?.dice).toBe('2d10');
    expect(damageOf(at(11))[0]?.dice).toBe('3d10');
    expect(damageOf(at(17))[0]?.dice).toBe('4d10');
  });

  it('Eldritch Blast creates more beams instead of more dice', () => {
    const at = (characterLevel: number) => resolveSpellParts(spell('eldritch_blast'), { characterLevel, modifier: 3 })[0];
    expect(at(4)).toMatchObject({ count: 1, damage: [{ dice: '1d10', type: 'force' }] });
    expect(at(5)).toMatchObject({ count: 2, damage: [{ dice: '1d10' }] });
    expect(at(17)?.count).toBe(4);
  });

  it('Scorching Ray and Magic Missile add projectiles per slot level', () => {
    expect(resolveSpellParts(spell('scorching_ray'), { slotLevel: 4, characterLevel: 7, modifier: 4 })[0]).toMatchObject({
      count: 5,
      damage: [{ dice: '2d6', type: 'fire' }],
    });
    expect(resolveSpellParts(spell('magic_missile'), { slotLevel: 3, characterLevel: 5, modifier: 4 })[0]).toMatchObject({
      kind: 'damage',
      count: 5,
      damage: [{ dice: '1d4+1', type: 'force' }],
    });
  });

  it('Spiritual Weapon adds the spellcasting modifier and scales per slot', () => {
    expect(damageOf(resolveSpellParts(spell('spiritual_weapon'), { slotLevel: 4, characterLevel: 7, modifier: 4 })[0])).toEqual([
      { dice: '3d8+4', type: 'force' },
    ]);
  });

  it('Ice Storm scales only the Bludgeoning part', () => {
    expect(damageOf(resolveSpellParts(spell('ice_storm'), { slotLevel: 6, characterLevel: 11, modifier: 4 })[0])).toEqual([
      { dice: '4d10', type: 'bludgeoning' },
      { dice: '4d6', type: 'cold' },
    ]);
  });

  it('Ice Knife has two named parts: the shard attack and the save against the burst', () => {
    const parts = resolveSpellParts(spell('ice_knife'), { slotLevel: 2, characterLevel: 3, modifier: 3 });
    expect(parts.map((p) => [p.label, p.kind])).toEqual([
      ['Fragmento', 'attack'],
      ['Explosão', 'save'],
    ]);
    expect(parts[1]).toMatchObject({ ability: 'dex', onSuccess: 'none', damage: [{ dice: '3d6', type: 'cold' }] });
  });

  it('Chromatic Orb leaves the damage type for the caster to choose', () => {
    expect(damageOf(resolveSpellParts(spell('chromatic_orb'), { characterLevel: 1, modifier: 3 })[0])[0]?.type).toEqual([
      'acid',
      'cold',
      'fire',
      'lightning',
      'poison',
      'thunder',
    ]);
  });

  it('Acid Arrow deals half damage on a miss and has the delayed damage as a separate part', () => {
    const parts = resolveSpellParts(spell('acid_arrow'), { slotLevel: 3, characterLevel: 5, modifier: 4 });
    expect(parts[0]).toMatchObject({ kind: 'attack', onMiss: 'half', damage: [{ dice: '5d4', type: 'acid' }] });
    expect(parts[1]).toMatchObject({ kind: 'damage', label: 'Fim do próximo turno do alvo', damage: [{ dice: '3d4', type: 'acid' }] });
  });

  it('keeps the conditions of a failed save or a hit', () => {
    expect(resolveSpellParts(spell('sunburst'), { characterLevel: 15, modifier: 5 })[0]).toMatchObject({ onFailConditions: ['blinded'] });
    expect(resolveSpellParts(spell('ray_of_sickness'), { characterLevel: 1, modifier: 3 })[0]).toMatchObject({ onHitConditions: ['poisoned'] });
  });

  it('healing scales per slot and adds the modifier; Heal scales a flat amount', () => {
    expect(resolveSpellParts(spell('cure_wounds'), { slotLevel: 3, characterLevel: 5, modifier: 3 })).toEqual([{ kind: 'heal', healing: '6d8+3', endConditions: [] }]);
    expect(resolveSpellParts(spell('heal'), { slotLevel: 8, characterLevel: 15, modifier: 5 })[0]).toMatchObject({
      healing: '90',
      endConditions: ['blinded', 'deafened', 'poisoned'],
    });
    expect(resolveSpellParts(spell('false_life'), { slotLevel: 2, characterLevel: 3, modifier: 3 })[0]).toMatchObject({ healing: '2d4+9', temporary: true });
    expect(resolveSpellParts(spell('power_word_heal'), { characterLevel: 17, modifier: 5 })[0]).toMatchObject({ healing: 'full' });
    expect(resolveSpellParts(spell('mass_cure_wounds'), { characterLevel: 9, modifier: 4 })[0]).toMatchObject({ healing: '5d8+4', count: 6 });
  });

  it('condition saves: no damage, the targets per slot and how long the condition lasts', () => {
    expect(resolveSpellParts(spell('hold_person'), { slotLevel: 4, characterLevel: 7, modifier: 4 })).toEqual([
      { kind: 'save', ability: 'wis', onSuccess: 'none', onFailConditions: ['paralyzed'], onFailEffects: [], options: [], conditionsEnd: 'spell', damage: [], count: 3, repeat: { at: 'turn_end' } },
    ]);
    expect(resolveSpellParts(spell('blindness_deafness'), { characterLevel: 3, modifier: 3 })[0]).toMatchObject({ conditionChoice: true, onFailConditions: ['blinded', 'deafened'] });
    expect(resolveSpellParts(spell('color_spray'), { characterLevel: 1, modifier: 3 })[0]).toMatchObject({ conditionsEnd: 'caster_turn_end' });
    expect(resolveSpellParts(spell('grease'), { characterLevel: 1, modifier: 3 })[0]).not.toHaveProperty('conditionsEnd');
    expect(resolveSpellParts(spell('invisibility'), { slotLevel: 3, characterLevel: 5, modifier: 3 })).toEqual([
      { kind: 'condition', conditions: ['invisible'], conditionsEnd: 'spell', count: 2 },
    ]);
  });

  it('Magic Weapon and Shillelagh use the strongest variant; Conjure Minor Elementals grows in each option', () => {
    const effectsAt = (id: string, options: { slotLevel?: number; characterLevel: number }) => {
      const [part] = resolveSpellParts(spell(id), { modifier: 3, ...options });
      return part?.kind === 'buff' ? part : undefined;
    };
    expect(effectsAt('magic_weapon', { slotLevel: 2, characterLevel: 5 })?.effects).toMatchObject([{ value: 1 }, { value: 1 }]);
    expect(effectsAt('magic_weapon', { slotLevel: 5, characterLevel: 9 })?.effects).toMatchObject([{ value: 2 }, { value: 2 }]);
    expect(effectsAt('magic_weapon', { slotLevel: 6, characterLevel: 11 })?.effects).toMatchObject([{ value: 3 }, { value: 3 }]);
    expect(effectsAt('shillelagh', { characterLevel: 4 })?.effects).toEqual([{ type: 'base_override', damageDice: '1d8' }]);
    expect(effectsAt('shillelagh', { characterLevel: 17 })?.effects).toEqual([{ type: 'base_override', damageDice: '2d6' }]);
    expect(effectsAt('conjure_minor_elementals', { slotLevel: 6, characterLevel: 11 })?.options[0]?.effects.map((e) => (e.type === 'target_damage' ? e.dice : ''))).toEqual(['2d8', '1d8', '1d8']);
  });

  it('buffs: Aid adds its effect once per slot above, Bless targets per slot, Guidance leaves the skill to choose', () => {
    expect(resolveSpellParts(spell('aid'), { slotLevel: 4, characterLevel: 7, modifier: 3 })[0]).toMatchObject({
      kind: 'buff',
      count: 3,
      effects: [
        { type: 'flat_bonus', target: 'hp_max', value: 5 },
        { type: 'flat_bonus', target: 'hp_max', value: 5 },
        { type: 'flat_bonus', target: 'hp_max', value: 5 },
      ],
    });
    expect(resolveSpellParts(spell('bless'), { slotLevel: 2, characterLevel: 3, modifier: 3 })[0]).toMatchObject({
      count: 4,
      effects: [
        { type: 'd20_bonus', dice: '1d4', target: 'attack.all' },
        { type: 'd20_bonus', dice: '1d4', target: 'save.all' },
      ],
    });
    const guidance = resolveSpellParts(spell('guidance'), { characterLevel: 1, modifier: 3 })[0];
    if (guidance?.kind !== 'buff') throw new Error('Guidance sem parte buff');
    expect(guidance.options).toHaveLength(18);
    expect(guidance.options.find((o) => o.label === 'Furtividade')?.effects).toEqual([{ type: 'd20_bonus', dice: '1d4', target: 'skill.stealth' }]);
  });

  it('a text-only spell has no parts', () => {
    expect(resolveSpellParts(spell('light'), { characterLevel: 1, modifier: 3 })).toEqual([]);
  });
});

describe('repeated saves (note 0144)', () => {
  it('Phantasmal Killer deals the same damage again; Weird its own; Hideous Laughter also on damage, with Advantage', () => {
    const killer = resolveSpellParts(spell('phantasmal_killer'), { slotLevel: 5, characterLevel: 9, modifier: 4 });
    expect(killer).toHaveLength(1);
    expect(killer[0]).toMatchObject({ repeat: { at: 'turn_end', damage: [{ dice: '5d10', type: 'psychic' }] } });
    expect(resolveSpellParts(spell('weird'), { characterLevel: 17, modifier: 5 })[0]).toMatchObject({ repeat: { damage: [{ dice: '5d10', type: 'psychic' }], whileCondition: 'frightened' } });
    expect(resolveSpellParts(spell('hideous_laughter'), { characterLevel: 1, modifier: 3 })[0]).toMatchObject({ repeat: { at: 'turn_end', onDamage: 'advantage' } });
    expect(resolveSpellParts(spell('dominate_person'), { characterLevel: 9, modifier: 3 })[0]).toMatchObject({ repeat: { onDamage: 'normal' } });
  });
});

describe('True Strike (note 0143)', () => {
  it('attacks with the weapon, Radiant as the other type and the extra Radiant by character level', () => {
    const at = (characterLevel: number) => resolveSpellParts(spell('true_strike'), { characterLevel, modifier: 3 });
    expect(at(1)).toEqual([{ kind: 'weapon_attack', damageType: 'radiant' }]);
    expect(at(5)).toEqual([{ kind: 'weapon_attack', damageType: 'radiant', extra: '1d6' }]);
    expect(at(11)[0]).toMatchObject({ extra: '2d6' });
    expect(at(17)[0]).toMatchObject({ extra: '3d6' });
  });
});

describe('Enlarge/Reduce (note 0143)', () => {
  it('changes the size and the weapon damage', () => {
    const [willing] = resolveSpellParts(spell('enlarge_reduce'), { characterLevel: 3, modifier: 3 });
    if (willing?.kind !== 'buff') throw new Error('buff');
    expect(willing.options[0]?.effects).toEqual(expect.arrayContaining([{ type: 'size_change', steps: 1 }, { type: 'extra_damage', dice: '1d4' }]));
    expect(willing.options[1]?.effects).toEqual(
      expect.arrayContaining([
        { type: 'size_change', steps: -1 },
        { type: 'damage_penalty', dice: '1d4', weapon: true, minimum: 1 },
      ]),
    );
  });
});

describe('spellDamageWith', () => {
  it('keeps fixed types and requires a choice from the list', () => {
    const orb = damageOf(resolveSpellParts(spell('chromatic_orb'), { characterLevel: 1, modifier: 3 })[0]);
    expect(spellDamageWith(orb, 'fire')).toEqual([{ dice: '3d8', type: 'fire' }]);
    expect(spellDamageWith(orb, undefined)).toBeUndefined();
    expect(spellDamageWith(orb, 'radiant')).toBeUndefined();
    expect(spellDamageWith([{ dice: '8d6', type: 'fire' }], 'cold')).toEqual([{ dice: '8d6', type: 'fire' }]);
  });
});

describe('spells with structured resolution in the SRD compendium', () => {
  const structured = srd.spells.filter((s) => s.resolution.length > 0);

  it('covers the damage, healing, condition, buff, revive, cure and weapon attack and teleport spells (181 of 339)', () => {
    expect(structured).toHaveLength(181);
  });

  it('grants movement speeds with concentration and an extra target per upcast slot', () => {
    const fly = srd.spells.find((s) => s.id === 'fly');
    const climb = srd.spells.find((s) => s.id === 'spider_climb');
    expect(fly).toMatchObject({
      concentration: true,
      resolution: [{ kind: 'buff', count: { base: 1, perSlot: 1 }, effects: [{ type: 'grant_speed', speed: 'fly', value: 60 }] }],
    });
    expect(climb).toMatchObject({
      concentration: true,
      resolution: [{ kind: 'buff', count: { base: 1, perSlot: 1 }, effects: [{ type: 'grant_speed', speed: 'climb', value: 'walk' }] }],
    });
  });

  it('reacts and defends (note 0141)', () => {
    const part = (id: string) => srd.spells.find((s) => s.id === id)?.resolution[0];
    expect(part('shield')).toMatchObject({ kind: 'buff', effectsEnd: 'caster_turn_start', reaction: { recheckAttack: true, negates: ['magic_missile'] } });
    expect(part('mirror_image')).toMatchObject({ kind: 'buff', effects: [{ type: 'mirror_image', images: 3, hitOn: 3 }] });
    expect(part('sanctuary')).toMatchObject({ kind: 'buff', effects: [{ type: 'sanctuary' }] });
  });

  it('heals and restores (note 0140)', () => {
    const part = (id: string) => srd.spells.find((s) => s.id === id)?.resolution[0];
    expect(part('beacon_of_hope')).toMatchObject({ kind: 'buff', effects: [{ type: 'advantage' }, { type: 'advantage' }, { type: 'max_healing' }] });
    expect(part('vampiric_touch')).toMatchObject({ kind: 'attack', drain: 'half' });
    expect(part('heroes_feast')).toMatchObject({ kind: 'buff', hpMax: '2d10' });
    expect(part('mass_heal')).toMatchObject({ kind: 'heal', healing: { dice: '700' }, split: true, endConditions: ['blinded', 'deafened', 'poisoned'] });
    expect(part('lesser_restoration')).toMatchObject({ kind: 'cure', options: [{ conditions: ['blinded'] }, { conditions: ['deafened'] }, { conditions: ['paralyzed'] }, { conditions: ['poisoned'] }] });
    expect(part('greater_restoration')).toMatchObject({ kind: 'cure', options: [{ exhaustion: 1 }, { conditions: ['charmed'] }, { conditions: ['petrified'] }, { curses: 'one' }, { hpMax: true }] });
    expect(part('remove_curse')).toMatchObject({ kind: 'cure', options: [{ curses: 'all' }] });
    expect(SpellCureOptionSchema.safeParse({ label: 'Duas', exhaustion: 1, hpMax: true }).success).toBe(false);
  });

  it('brings creatures back from death (note 0139)', () => {
    const part = (id: string) => srd.spells.find((s) => s.id === id)?.resolution[0];
    expect(part('spare_the_dying')).toMatchObject({ kind: 'revive', mode: 'stabilize' });
    expect(part('revivify')).toMatchObject({ kind: 'revive', mode: 'revive', hp: 1, diedWithin: '1 minuto' });
    expect(part('raise_dead')).toMatchObject({ hp: 1, penalty: 4, endConditions: ['poisoned'] });
    expect(part('resurrection')).toMatchObject({ hp: 'full', penalty: 4 });
    expect(part('true_resurrection')).toMatchObject({ hp: 'full', endAfflictions: true });
    expect(part('death_ward')).toMatchObject({ kind: 'buff', effects: [{ type: 'death_ward', hp: 1 }] });
    expect(part('aura_of_life')).toMatchObject({ kind: 'buff', effects: [{ type: 'resistance' }, { type: 'turn_start_heal', value: 1, atZero: true }] });
    expect(SpellRevivePartSchema.safeParse({ kind: 'revive', mode: 'stabilize', hp: 1 }).success).toBe(false);
    expect(SpellRevivePartSchema.safeParse({ kind: 'revive', mode: 'revive' }).success).toBe(false);
  });

  it('every damaging cantrip upgrades with the character level', () => {
    const cantrips = structured.filter((s) => s.level === 0 && s.resolution.some((p) => 'damage' in p && p.damage.length > 0));
    expect(cantrips.length).toBeGreaterThan(10);
    expect(cantrips.filter((s) => !s.cantripUpgrade).map((s) => s.id)).toEqual([]);
  });
});

describe('initial spell resolution', () => {
  it.each([
    ['fire_bolt', [0]], ['fireball', [0]], ['magic_missile', [0]],
    ['hold_person', [0]], ['bless', [0]], ['guiding_bolt', [0]],
    ['ice_knife', [0, 1]], ['acid_arrow', [0]], ['vitriolic_sphere', [0]],
    ['storm_of_vengeance', [0]], ['searing_smite', [0]], ['geas', [0]],
    ['fire_shield', []], ['delayed_blast_fireball', []], ['shield', []],
    ['web', []], ['stinking_cloud', []], ['sleet_storm', []],
    ['flame_blade', []], ['produce_flame', []], ['spirit_guardians', []],
    ['enlarge_reduce', []], ['arcane_hand', []], ['prismatic_spray', []],
    ['conjure_celestial', []], ['symbol', []],
  ] as const)('only resolves the initial parts of %s', (id, expected) => {
    expect(initialSpellPartIndices(spell(id))).toEqual(expected);
  });

  it('does not infer a lasting damage effect is immediate for a new spell', () => {
    expect(initialSpellPartIndices({ ...spell('fire_shield'), id: 'custom_retaliation' })).toEqual([]);
  });
});
