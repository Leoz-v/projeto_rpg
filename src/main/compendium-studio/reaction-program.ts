import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { IdSchema, InterceptionDieSchema, InterceptionElementsSchema, isReactionCastingTime, exactSpellRangeFeet, SpellPartSchema, type Spell } from 'rules-engine/schemas';

export const ProgramHeader = z.strictObject({
  version: z.literal(1), spellId: z.string().min(1).max(200),
  source: z.strictObject({ name: z.string().min(1).max(500), edition: z.string().min(1).max(100) }),
  baseLevel: z.int().min(0).max(9), compatibility: z.literal('replace_resolution'),
});

const Reaction = ProgramHeader.extend({
  cost: z.strictObject({ reaction: z.literal(1), spellResource: z.literal('normal_cast') }),
  generation: z.strictObject({ kind: z.literal('verified_adapter') }).optional(),
  bindings: z.strictObject({}).optional(),
});

const casting = z.strictObject({
  event: z.literal('spell_cast_started'), stage: z.literal('before_resolution'),
  actor: z.strictObject({ kind: z.literal('creature'), rangeFeet: z.literal(60), requiresSight: z.literal(true) }),
});

// O teste e a interrupção automática mantêm os custos da magia original.
const cancel = z.tuple([z.strictObject({
  op: z.literal('cancel_cast'), target: z.literal('event.cast'), refundSlot: z.literal(false), refundAction: z.literal(false),
})]);
const targetLevel = z.strictObject({ ref: z.literal('event.cast.level') });
const CheckInterrupt = Reaction.extend({
  capabilities: z.array(z.enum(['spell_interrupt', 'conditional_branch', 'spellcasting_ability_check']))
    .length(3).refine(names => new Set(names).size === 3),
  trigger: casting,
  steps: z.tuple([z.strictObject({
    op: z.literal('branch'),
    condition: z.strictObject({ left: targetLevel, operator: z.literal('lte'), right: z.strictObject({ ref: z.literal('cast.slotLevel') }) }),
    then: cancel,
    else: z.tuple([z.strictObject({
      op: z.literal('ability_check'), actor: z.literal('caster'),
      ability: z.strictObject({ ref: z.literal('caster.spellcastingAbility') }),
      dc: z.strictObject({ base: z.literal(10), add: targetLevel }),
      onSuccess: cancel,
    })]),
  })]),
});

const Interrupt = Reaction.extend({
  capabilities: z.tuple([z.literal('spell_interrupt')]),
  trigger: casting.extend({
    componentsAny: z.tuple([z.literal('verbal'), z.literal('somatic'), z.literal('material')]),
  }),
  steps: z.tuple([z.strictObject({
    op: z.literal('saving_throw'), target: z.literal('event.actor'), ability: z.literal('con'), dc: z.literal('caster.spellSaveDc'),
    onFailure: z.tuple([z.strictObject({
      op: z.literal('cancel_cast'), target: z.literal('event.cast'), refundSlot: z.literal(true), refundAction: z.literal(false),
    })]),
  })]),
});

const expires = z.strictObject({ event: z.literal('turn_start'), actor: z.literal('caster'), occurrence: z.literal('next') });
const blockedSpell = z.strictObject({
  name: z.string().min(1).max(500),
  ids: z.array(IdSchema.max(200)).min(1).max(10).refine(ids => new Set(ids).size === ids.length),
});
const self = z.literal('caster');
const beforeDamage = z.literal('before_damage');
const Guard = Reaction.extend({
  capabilities: z.array(z.enum(['attack_interrupt', 'timed_effect', 'spell_damage_immunity']))
    .length(3).refine(names => new Set(names).size === 3),
  trigger: z.strictObject({ any: z.tuple([
    z.strictObject({ event: z.literal('attack_hit'), target: self, stage: beforeDamage }),
    z.strictObject({ event: z.literal('spell_targeted'), target: self, stage: beforeDamage, spell: blockedSpell }),
  ]) }),
  steps: z.tuple([
    z.strictObject({ op: z.literal('grant_ac_bonus'), target: self, value: z.int().min(1).max(10), expires }),
    z.strictObject({ op: z.literal('grant_spell_damage_immunity'), target: self, spell: blockedSpell, expires }),
    z.strictObject({ op: z.literal('recheck_trigger'), target: z.literal('event'), includeTriggeringAttack: z.literal(true) }),
  ]),
}).refine(p => isDeepStrictEqual(p.trigger.any[1].spell, p.steps[1].spell));

const element = z.strictObject({ ref: z.literal('element') });
const next = z.literal('next');
const Intercept = Reaction.extend({
  capabilities: z.array(z.enum(['damage_interception', 'timed_effect', 'attack_rider']))
    .length(3).refine(names => new Set(names).size === 3),
  trigger: z.strictObject({ event: z.literal('damage_pending'), target: self,
    stage: z.literal('before_apply'), damageTypes: InterceptionElementsSchema, positiveDamage: z.literal(true) }),
  bindings: z.strictObject({ element: z.strictObject({
    from: z.literal('event.damageTypes'), choose: z.literal(1), allowed: InterceptionElementsSchema,
  }) }),
  steps: z.tuple([
    z.strictObject({ op: z.literal('grant_resistance'), target: self, damageType: element,
      expires, stacking: z.literal('normal_resistance') }),
    z.strictObject({ op: z.literal('recalculate_damage'), target: z.literal('event.damage'), damageType: element,
      from: z.literal('pre_defense_components'), respectOtherDefenses: z.literal(true) }),
    z.strictObject({ op: z.literal('schedule_rider'), target: self, uses: z.literal(1),
      trigger: z.strictObject({ event: z.literal('attack_hit'), actor: self, attackRange: z.literal('melee'),
        turn: z.strictObject({ actor: self, occurrence: next }) }),
      expires: z.strictObject({ event: z.literal('turn_end'), actor: self, occurrence: next }),
      effect: z.strictObject({ op: z.literal('add_attack_damage'), target: z.literal('event.target'),
        damageType: element, dice: InterceptionDieSchema, perSlot: InterceptionDieSchema,
        critical: z.literal('normal_attack_rules') }),
    }),
  ]),
}).refine(p => isDeepStrictEqual(p.trigger.damageTypes, p.bindings.element.allowed) &&
  p.steps[2].effect.dice === p.steps[2].effect.perSlot)
  .transform(p => ({ ...p, interception: {
    kind: 'damage_interception' as const, damageTypes: p.trigger.damageTypes, die: p.steps[2].effect.dice,
  } }));

const rolls = z.tuple([z.literal('attack'), z.literal('check'), z.literal('save')]);
const visibleCreature = { kind: z.literal('creature'), rangeFeet: z.literal(60), requiresSight: z.literal(true) };
const RollInterrupt = Reaction.extend({
  capabilities: z.array(z.enum(['successful_roll_interrupt', 'lower_d20_reroll', 'one_use_advantage']))
    .length(3).refine(names => new Set(names).size === 3),
  trigger: z.strictObject({ event: z.literal('roll_resolved'), outcome: z.literal('success'), rolls,
    actor: z.strictObject(visibleCreature), stage: z.literal('before_consequences') }),
  steps: z.tuple([
    z.strictObject({ op: z.literal('reroll_d20'), target: z.literal('event.roll'), dice: z.literal('1d20'),
      keep: z.literal('lower'), preserveOtherModifiers: z.literal(true), recheckOutcome: z.literal(true) }),
    z.strictObject({ op: z.literal('grant_roll_advantage'), rolls, uses: z.literal(1),
      target: z.strictObject({ ...visibleCreature, choose: z.literal(1), optional: z.literal(true),
        differentFrom: z.literal('event.actor'), allowCaster: z.literal(true) }),
      expires: z.strictObject({ seconds: z.literal(60) }),
      stacking: z.strictObject({ mode: z.literal('nonstacking'), key: z.literal('silvery_barbs') }) }),
  ]),
});

export const ReactionProgram = z.union([Guard, Interrupt, CheckInterrupt, Intercept, RollInterrupt]);

// A projeção antiga do Studio permite escolher uma resistência à mão.
// Substitua somente essa projeção exata, sem criar um segundo botão de efeito.
function matchesResistanceOptions(spell: Spell, types: string[]): boolean {
  if (!spell.resolution.length) return true;
  const [part] = spell.resolution;
  if (spell.resolution.length !== 1 || part?.kind !== 'buff' || part.options.length !== types.length) return false;
  const expected = SpellPartSchema.safeParse({
    kind: 'buff', ...(part.label ? { label: part.label } : {}), count: { base: 1 }, effectsEnd: 'caster_turn_start',
    options: types.map((damageType, index) => ({ label: part.options[index]?.label, effects: [{ type: 'resistance', damageType }] })),
  });
  return expected.success && isDeepStrictEqual(expected.data, part);
}

export function projectReaction(spell: Spell, program: z.infer<typeof ReactionProgram>): unknown {
  if (!isReactionCastingTime(spell.castingTime) || spell.concentration || spell.ritual || spell.area ||
      spell.cantripUpgrade || spell.summon || spell.shape) return;
  if ('interception' in program) {
    if (!matchesResistanceOptions(spell, program.interception.damageTypes)) return;
    return { ...spell, reaction: program.interception, resolution: [] };
  }
  const [first, immunity] = program.steps;
  if (first.op === 'reroll_d20') {
    if (spell.resolution.length) return;
    return { ...spell, reaction: { kind: 'successful_roll_interrupt' } };
  }
  if (first.op === 'saving_throw' || first.op === 'branch') {
    if (exactSpellRangeFeet(spell.range) !== 60 || spell.resolution.length) return;
    return { ...spell, reaction: { kind: 'counterspell', ...(first.op === 'branch' ? { method: 'ability_check' } : {}) } };
  }
  if (!immunity || immunity.op !== 'grant_spell_damage_immunity' || spell.reaction || spell.duration !== '1 round' || spell.range !== 'Self') return;
  return { ...spell, resolution: [{
    kind: 'buff', count: { base: 1 }, effects: [{ type: 'flat_bonus', target: 'ac', value: first.value }],
    effectsEnd: 'caster_turn_start', reaction: { recheckAttack: true, negates: immunity.spell.ids },
  }] };
}
