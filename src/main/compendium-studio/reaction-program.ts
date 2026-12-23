import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { IdSchema, isReactionCastingTime, type Spell } from 'rules-engine/schemas';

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

// Uma interrupção por salvaguarda. A variante por teste de atributo tem
// outra regra de reembolso e não cabe no perfil nativo.
const Interrupt = Reaction.extend({
  capabilities: z.tuple([z.literal('spell_interrupt')]),
  trigger: z.strictObject({
    event: z.literal('spell_cast_started'), stage: z.literal('before_resolution'),
    actor: z.strictObject({ kind: z.literal('creature'), rangeFeet: z.literal(60), requiresSight: z.literal(true) }),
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

export const ReactionProgram = z.union([Guard, Interrupt]);

export function projectReaction(spell: Spell, program: z.infer<typeof ReactionProgram>): unknown {
  if (!isReactionCastingTime(spell.castingTime) || spell.concentration || spell.ritual || spell.area ||
      spell.cantripUpgrade || spell.summon || spell.shape) return;
  const [first, immunity] = program.steps;
  if (first.op === 'saving_throw') {
    if (spell.range !== '60 ft' || spell.resolution.length) return;
    return { ...spell, reaction: { kind: 'counterspell' } };
  }
  if (!immunity || spell.reaction || spell.duration !== '1 round' || spell.range !== 'Self') return;
  return { ...spell, resolution: [{
    kind: 'buff', count: { base: 1 }, effects: [{ type: 'flat_bonus', target: 'ac', value: first.value }],
    effectsEnd: 'caster_turn_start', reaction: { recheckAttack: true, negates: immunity.spell.ids },
  }] };
}
