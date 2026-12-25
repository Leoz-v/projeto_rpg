import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { loadSrdCompendium } from 'rules-engine';
import { resolveSpellParts } from 'rules-engine/spells';
import { CharacterSchema, SpellSchema } from 'rules-engine/schemas';
import wizard from '../../../packages/rules-engine/tests/fixtures/elf-wizard-7.json';
import type { SessionCharacter } from '../../shared/protocol';
import { characterSheet } from '../character-sheet';
import { campaignCompendium } from '../campaign-compendium';
import { StudioLibrary } from '../db/studio-library';
import { HostSession } from '../session/executor';
import { compileStudioSpell } from './automation';
import { checkProgram } from '../../shared/fixtures/studio-counter';
import { rerollProgram } from '../../shared/fixtures/studio-reroll';
import { elementalProgram } from '../../shared/fixtures/studio-elements';
import { guardProgram, interruptProgram } from './fixtures/reactions';
import { readStudioPackage } from './reader';

const combat = fileURLToPath(new URL('./fixtures/v2-combat/manifest.json', import.meta.url));
const bare = SpellSchema.parse({
  id: 'homebrew_cst_abc', name: 'Signal', level: 1, school: 'evocation', range: '60 ft',
  duration: 'Instantaneous', castingTime: '1 action', components: { verbal: true, somatic: false }, description: 'Signal.',
});
const step = { op: 'spell_attack', target: 'cast.targets', attackRange: 'ranged', damage: [{ dice: '2d6', type: 'fire' }] };
const program = {
  version: 1, spellId: 'signal', source: { name: bare.name, edition: 'HB' }, baseLevel: 1, compatibility: 'replace_resolution',
  cost: { action: 1, spellResource: 'normal_cast' }, capabilities: ['spell_attack'], trigger: { event: 'spell_cast', actor: 'caster' },
  bindings: {}, steps: [step],
};

describe('Studio spell compilation', () => {
  it('requires a complete lower-d20 program and an optional, nonstacking one-minute benefit', () => {
    const spell = { ...bare, castingTime: '1 reaction' };
    const p = rerollProgram('signal', spell.name);
    const [die, grant] = p.steps;
    const compile = (raw: unknown) => compileStudioSpell(spell, 'signal', raw, {});
    expect(compile(p).spell.reaction).toEqual({ kind: 'successful_roll_interrupt' });
    expect(compileStudioSpell({...spell,range:'60 feet'}, 'signal', p, {}).spell.reaction).toEqual({kind:'successful_roll_interrupt'});
    expect(compileStudioSpell({...spell,range:'60 feet (special)'}, 'signal', p, {}).review.mode).toBe('manual');
    for (const change of [
      { trigger: { ...p.trigger, outcome: 'failure' } }, { steps: [die] },
      { steps: [{ ...die, keep: 'higher' }, grant] }, { steps: [{ ...die, preserveOtherModifiers: false }, grant] },
      { steps: [die, { ...grant, target: { ...grant.target, differentFrom: 'caster' } }] },
      { steps: [die, { ...grant, expires: { seconds: 120 } }] }, { steps: [die, { ...grant, uses: 2 }] },
      { steps: [die, { ...grant, stacking: { ...grant.stacking, mode: 'stacking' } }] },
    ]) expect(compile({ ...p, ...change }).review.mode).toBe('manual');
  });

  it('only replaces a matching manual resistance with the complete interception program', () => {
    const spell = { ...bare, castingTime: '1 reaction', range: 'Self', duration: '1 round' };
    const p = elementalProgram('signal', spell.name);
    const types = p.trigger.damageTypes;
    const buff = { kind: 'buff', count: { base: 1 }, label: 'Choose', effectsEnd: 'caster_turn_start',
      options: types.map(damageType => ({ label: damageType, effects: [{ type: 'resistance', damageType }] })) };
    const legacy = SpellSchema.parse({ ...spell, resolution: [buff] });
    const compiled = compileStudioSpell(legacy, 'signal', p, {});
    expect(compiled.review.mode).toBe('compiled');
    expect(compiled.spell.resolution).toEqual([]);
    expect(compiled.spell.reaction).toEqual({ kind: 'damage_interception', damageTypes: types, die: '1d6' });
    expect(compileStudioSpell(spell, 'signal', p, {}).spell).toEqual(compiled.spell);
    const [grant, recalculate, rider] = p.steps;
    for (const change of [
      { steps: [grant, rider] }, { steps: [grant, { ...recalculate, respectOtherDefenses: false }, rider] },
      { steps: [grant, recalculate, { ...rider, uses: 2 }] },
      { steps: [grant, recalculate, { ...rider, effect: { ...rider.effect, perSlot: '1d8' } }] },
      { trigger: { ...p.trigger, damageTypes: ['fire'] } }, { cost: { ...p.cost, reaction: 0 } },
    ]) expect(compileStudioSpell(legacy, 'signal', { ...p, ...change }, {}).spell).toEqual(legacy);
    const different = SpellSchema.parse({ ...spell, resolution: [{ ...buff, options: buff.options.slice(1) }] });
    expect(compileStudioSpell(different, 'signal', p, {}).spell).toEqual(different);
  });

  it('requires the complete defensive program, matching targets, duration and payment', () => {
    const spell = { ...bare, castingTime: '1 reaction', range: 'Self', duration: '1 round' };
    const guard = guardProgram('guard', spell.name, ['bolt', 'world_bolt']);
    const compiled = compileStudioSpell(spell, 'guard', guard, {});
    expect(compiled.review.mode).toBe('compiled');
    expect(compiled.spell.resolution).toMatchObject([{ kind: 'buff', effectsEnd: 'caster_turn_start',
      effects: [{ target: 'ac', value: 3 }], reaction: { recheckAttack: true, negates: ['bolt', 'world_bolt'] } }]);
    expect(compileStudioSpell(compiled.spell, 'guard', guard, {}).review.mode).toBe('compiled');
    const [ac, immunity, recheck] = guard.steps;
    for (const variant of [
      { steps: [ac, immunity] }, { steps: [ac, immunity, recheck, recheck] },
      { steps: [ac, { ...immunity, spell: { name: 'Signal', ids: ['other'] } }, recheck] },
      { steps: [{ ...ac, expires: { seconds: 60 } }, immunity, recheck] },
      { steps: [{ ...ac, value: 500 }, immunity, recheck] },
      { cost: { reaction: 0, spellResource: 'normal_cast' } },
      { capabilities: ['attack_interrupt', 'timed_effect', 'timed_effect'] },
    ]) {
      expect(compileStudioSpell(spell, 'guard', { ...guard, ...variant }, {}).review.mode).toBe('manual');
    }
    expect(compileStudioSpell(compiled.spell, 'guard', guardProgram('guard', spell.name, ['other']), {}).review.mode).toBe('native');
  });

  it('only compiles the exact level comparison, casting ability, DC and both no-refund branches', () => {
    const spell = { ...bare, castingTime: '1 reaction', level: 3 };
    const program = checkProgram('silence', spell.name);
    const compile = (raw: unknown) => compileStudioSpell(spell, 'silence', raw, {});
    expect(compile(program).spell.reaction).toEqual({ kind: 'counterspell', method: 'ability_check' });
    const [branch] = program.steps;
    const [check] = branch.else;
    for (const patch of [
      { condition: { ...branch.condition, operator: 'lt' } },
      { then: [{ ...branch.then[0], refundSlot: true }] },
      { else: [{ ...check, actor: 'event.actor' }] },
      { else: [{ ...check, ability: { ref: 'caster.spellSaveDc' } }] },
      { else: [{ ...check, dc: { ...check.dc, base: 8 } }] },
      { else: [{ ...check, onSuccess: [{ ...check.onSuccess[0], refundAction: true }] }] },
    ]) expect(compile({ ...program, steps: [{ ...branch, ...patch }] }).review.mode).toBe('manual');
    const existing = compile(interruptProgram('silence', spell.name)).spell;
    expect(compileStudioSpell(existing, 'silence', program, {}).spell).toEqual(existing);
  });

  it('keeps the ability-check and non-refunding interruption variants separate', () => {
    const spell = { ...bare, castingTime: '1 reaction', level: 3 };
    const interrupt = interruptProgram('silence', spell.name);
    const result = compileStudioSpell(spell, 'silence', interrupt, {});
    expect(result.spell.reaction?.kind).toBe('counterspell');
    expect(result.review.mode).toBe('compiled');
    const [step] = interrupt.steps;
    for (const variant of [
      { steps: [{ ...step, onFailure: [{ ...step?.onFailure[0], refundSlot: false }] }] },
      { trigger: { ...interrupt.trigger, actor: { ...interrupt.trigger.actor, requiresSight: false } } },
      { steps: [{ op: 'branch', then: [], else: [] }], capabilities: ['spell_interrupt', 'conditional_branch', 'spellcasting_ability_check'] },
    ]) expect(compileStudioSpell(spell, 'silence', { ...interrupt, ...variant }, {}).review.mode).toBe('manual');
  });

  it('compiles a sidecar-only attack and leaves the original spell untouched', () => {
    const { spell, review } = compileStudioSpell(bare, 'signal', program, {});
    expect(review.mode).toBe('compiled');
    expect(bare.resolution).toEqual([]);
    expect(spell.resolution).toMatchObject([{ kind: 'attack', attackKind: 'ranged', damage: step.damage }]);
    const scaled = compileStudioSpell({ ...bare, level: 0 }, 'signal', {
      ...program, baseLevel: 0, bindings: { cantripUpgrade: 'damage' }, capabilities: ['cantrip_scaling', 'spell_attack'],
    }, {});
    expect(resolveSpellParts(scaled.spell, { characterLevel: 11, modifier: 3 })).toMatchObject([{ damage: [{ dice: '6d6' }] }]);
  });

  it('uses the native scaling rules at the limits for cantrips and slot damage', () => {
    const scaling = { ...program, baseLevel: 0, bindings: { cantripUpgrade: 'damage' },
      capabilities: ['cantrip_scaling', 'spell_attack'] };
    const cantrip = (dice: string) => compileStudioSpell({ ...bare, level: 0 }, 'signal', {
      ...scaling, steps: [{ ...step, damage: [{ dice, type: 'fire' }] }],
    }, {});
    const accepted = cantrip('25d6+300');
    expect(accepted.review.mode).toBe('compiled');
    expect(resolveSpellParts(accepted.spell, { characterLevel: 17, modifier: 0 }))
      .toMatchObject([{ damage: [{ dice: '100d6+300' }] }]);
    expect(cantrip('26d6').review.mode).toBe('manual');
    const over = compileStudioSpell(bare, 'signal', { ...program, capabilities: ['slot_scaling', 'spell_attack'],
      steps: [{ ...step, damage: [{ dice: '1d6+1', type: 'fire', perSlot: '1d6+125' }] }],
    }, {});
    expect(over.review.mode).toBe('manual');
  });

  it('refuses the entire replacement on invalid targets, steps, costs, metadata or dice', () => {
    const variants = [
      { spellId: 'another' }, { baseLevel: 2 }, { compatibility: 'also' }, { capabilities: ['deal_damage'] },
      { capabilities: ['spell_attack', 'spell_attack'] }, { cost: { ...program.cost, reaction: 1 } },
      { trigger: { event: 'attack_hit', actor: 'caster' } }, { steps: [step, { op: 'emit_sound' }] },
      { steps: [{ ...step, target: 'event.source' }] }, { steps: [{ ...step, onHit: [] }] },
      { steps: [{ ...step, damage: [{ type: 'fire', dice: '99d6', perSlot: '1d6' }] }], capabilities: ['spell_attack', 'slot_scaling'] },
      ...['0d6','1000d6','2d7','3d6+99999','1d6+@level'].map(dice => ({ steps: [{ ...step, damage: [{ type: 'fire', dice }] }] })),
    ];
    for (const variant of variants) {
      const result = compileStudioSpell(bare, 'signal', { ...program, ...variant }, {});
      expect(result.spell).toBe(bare);
      expect(result.review.mode).toBe('manual');
      expect(result.review.reason).toBeTruthy();
    }
    const supplement = { flags: { compendiumStudio: { automation: { ...program, steps: [] } } } };
    expect(compileStudioSpell(bare, 'signal', program, supplement).review.reason).toContain('suplemento');
    expect(compileStudioSpell(bare, 'signal', undefined, supplement).review.mode).toBe('manual');
    const native = SpellSchema.parse({ ...bare, resolution: [{ kind: 'damage', damage: step.damage }] });
    const conflict = compileStudioSpell(native, 'signal', program, {});
    expect(conflict.review.mode).toBe('native');
    expect(conflict.spell).toBe(native);
  });

  it('maps an existing damage-applied reaction to the Host retaliation window', () => {
    const reaction = { ...program, cost: { reaction: 1, spellResource: 'normal_cast' }, capabilities: ['damage_retaliation'],
      trigger: { event: 'damage_applied', target: 'caster', positiveDamage: true,
        source: { ref: 'event.source', kind: 'creature', rangeFeet: 60, requiresSight: true } },
      steps: [{ op: 'saving_throw', target: 'event.source', dc: 'caster.spellSaveDc', ability: 'dex', onSuccess: 'half', damage: step.damage }],
    };
    const result = compileStudioSpell({ ...bare, castingTime: '1 reaction' }, 'signal', reaction, {});
    expect(result.spell.reaction).toEqual({ kind: 'damage_retaliation', rangeFeet: 60 });
    const native = SpellSchema.parse({ ...result.spell, resolution: [{ ...result.spell.resolution[0],
      label: 'Rebote', count: { base: 1 } }] });
    expect(compileStudioSpell(native, 'signal', reaction, {}).review.mode).toBe('compiled');
    expect(compileStudioSpell({ ...native, range: '30 ft' }, 'signal', reaction, {}).review.mode).toBe('native');
    expect(result.review.mode).toBe('compiled');
    expect(compileStudioSpell(bare, 'signal', reaction, {}).review.mode).toBe('manual');
  });

  it('installs one native rule per spell and presents the actual area, save and scaling', async () => {
    const pkg = await readStudioPackage(combat);
    expect(pkg.preview.spellRules).toEqual({ compiled: 3, manual: 0, native: 0, unsupported: 0 });
    const library = StudioLibrary.open(':memory:');
    try {
      const { revision } = library.install(pkg.library, 0);
      const row = library.browse({ revision, query: 'Tidal', page: 0 }).entries[0];
      if (!row) throw new Error('Missing spell');
      expect(library.detail({ revision, id: row.id })).toMatchObject({
        spellRules: { mode: 'compiled' }, mechanics: [expect.stringContaining('10 ft'), expect.stringContaining('DEX'), expect.stringContaining('1d8')],
      });
      const entries = library.resolveSelection({ revision, ids: [row.id] });
      expect(entries[0]?.definition.id).toMatch(/^homebrew_cst_/);
      expect(entries).toMatchObject([{ kind: 'spell', definition: {
        area: { shape: 'sphere', radius: 10 }, resolution: [{ kind: 'save' }] } }]);
      expect(JSON.stringify(entries)).not.toContain('replace_resolution');
    } finally { library.close(); }
  });
});

async function sessionFor(name: string, d20: number) {
  const { entries } = await readStudioPackage(combat);
  const content = campaignCompendium(loadSrdCompendium(), undefined, entries);
  const spell = content.spells.find(s => s.name === name);
  if (!spell) throw new Error('Missing imported spell');
  const gm = { playerId: randomUUID(), displayName: 'GM' };
  const id = gm.playerId;
  const session = new HostSession({ id: randomUUID(), name: 'Studio' }, gm, {
    rng: { roll: sides => sides === 20 ? d20 : 2 }, now: () => 1763769600000, newId: randomUUID,
    monsterExists: key => content.creatures.some(c => c.id === key), assetExists: () => false,
    pruneSteps: steps => steps, itemProblems: () => [], characterSheet: c => characterSheet(c, content).sheet ?? undefined,
    monsterHpMax: key => content.creatures.find(c => c.id === key)?.hp.average,
    creature: key => content.creatures.find(c => c.id === key), item: key => content.items.find(item => item.id === key),
    spell: key => content.spells.find(s => s.id === key),
  });
  session.handle(id, { kind: 'map.create', data: { name: 'Test', width: 20, height: 20 } });
  const mapId = Object.keys(session.state.maps)[0] ?? '';
  session.handle(id, { kind: 'character.create', data: { name: 'Caster' } });
  const characterId = Object.keys(session.state.characters)[0] ?? '';
  const { character } = wizard as unknown as { character: Pick<SessionCharacter, 'baseScores'> & { steps: unknown } };
  session.handle(id, { kind: 'character.update', data: { characterId, baseScores: character.baseScores ?? undefined,
    steps: CharacterSchema.shape.steps.parse(character.steps) } });
  session.handle(id, { kind: 'adjustment.add', data: { characterId, name, effects: [
    { type: 'grant_spell', spellId: spell.id, ability: 'int', uses: 'slot' },
  ] } });
  session.handle(id, { kind: 'token.create', data: { mapId, name: 'Caster', characterId, position: { x: 200, y: 200 }, size: 'medium' } });
  session.handle(id, { kind: 'token.create', data: { mapId, name: 'Target', monsterId: 'ogre', position: { x: 600, y: 200 }, size: 'large' } });
  const target = Object.values(session.state.tokens).find(t => t.name === 'Target')?.id;
  if (!target) throw new Error('Missing target');
  const cast = (targets?: string[]) => session.handle(id, { kind: 'spell.cast', data: { characterId, spellId: spell.id,
    using: { slot: { level: 3 } }, ...(targets ? { effects: [{ part: 0, targetTokenIds: targets }] } : {}) } }).result;
  const slots = () => session.state.characters[characterId]?.spellSlotsSpent.byLevel['3'] ?? 0;
  return { session, id, mapId, target, cast, slots };
}

describe('Host resolution of Studio exports', () => {
  it('refunds an interrupted cast once and blocks later attempts to apply the damage', async () => {
    const { session, id, mapId, target, cast, slots } = await sessionFor('Tidal Ring', 1);
    session.handle(id, { kind: 'token.create', data: { mapId, monsterId: 'mage', name: 'Mage',
      position: { x: 200, y: 700 }, size: 'medium' } });
    const tokenId = Object.values(session.state.tokens).find(t => t.name === 'Mage')?.id ?? '';
    expect(cast().status).toBe('applied');
    const entryId = session.state.chat.findLast(e => e.kind === 'spell_cast')?.id ?? '';
    const interrupt = () => session.handle(id, { kind: 'monster.react', data: { tokenId, actionId: 'protective_magic', entryId } }).result;
    expect(slots()).toBe(1);
    expect(interrupt().status).toBe('applied');
    expect(slots()).toBe(0);
    expect(interrupt().status).toBe('rejected');
    expect(session.handle(id, { kind: 'spell.effect', data: { entryId, part: 0, targetTokenIds: [target] } }).result.status).toBe('rejected');
    expect(session.state.tokens[tokenId]?.uses.spent.protective_magic).toBe(1);
    expect(session.state.chat.filter(e => e.kind === 'spell_countered')).toHaveLength(1);
    expect(slots()).toBe(0);
  });

  it.each([[1, false, 8], [20, true, 4]] as const)('resolves a sphere once at slot 3, d20 = %i', async (roll, success, total) => {
    const { session, id, target, cast, slots } = await sessionFor('Tidal Ring', roll);
    expect(cast([target, target]).status).toBe('rejected');
    expect(slots()).toBe(0);
    expect(cast([target])).toMatchObject({ status: 'applied' });
    expect(slots()).toBe(1);
    const entry = session.state.chat.findLast(e => e.kind === 'spell_cast');
    expect(entry?.effect?.area).toEqual({ shape: 'sphere', radius: 10 });
    expect(session.state.chat.findLast(e => e.kind === 'save_roll')).toMatchObject({ ability: 'dex', results: [{ success, damage: { total } }] });
    expect(session.handle(id, { kind: 'spell.effect', data: { entryId: entry?.id ?? '', part: 0, targetTokenIds: [target] } }).result.status).toBe('rejected');
    expect(session.state.chat.filter(e => e.kind === 'save_roll')).toHaveLength(1);
    expect(slots()).toBe(1);
  });

  it('rolls attacks against AC and direct damage without a second cast', async () => {
    const attack = await sessionFor('Signal Bolt', 16);
    expect(attack.cast([attack.target])).toMatchObject({ status: 'applied' });
    expect(attack.session.state.chat.findLast(e => e.kind === 'attack_roll')).toMatchObject({ hit: true, damage: { total: 4 } });
    const direct = await sessionFor('Measured Spark', 1);
    expect(direct.cast([direct.target])).toMatchObject({ status: 'applied' });
    expect(direct.session.state.chat.findLast(e => e.kind === 'spell_damage')).toMatchObject({ results: [{ total: 2 }] });
    expect(direct.slots()).toBe(1);
  });
});
