import { abilityModifier, creatureD20, d20StepNotes, rollD20, SKILL_ABILITY, type ConditionRoll } from 'rules-engine';
import type { ChatEntry, IntentData, Role } from '../../shared/protocol';
import { notAllowed, violation, type SessionContext } from './context';
import { saveOf } from './attacks';
import { monsterTraitRoll } from './monster-traits';
import { tokenEquipmentRollEffects } from './token-block';

const logList = (entries: readonly string[]): string[] => entries.filter(Boolean).slice(0, 50).map(entry => entry.slice(0, 200));

/** A manual monster roll is a check against no DC. Derive the current token
 * block and modifiers on the host; do not accept a client-supplied bonus. */
export function rollNpcD20(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'roll.npc_d20'>): ChatEntry {
  const token = ctx.token(data.tokenId);
  if (role !== 'gm' && !ctx.controls(playerId, token)) throw notAllowed('Você não controla este token');
  if (token.characterId !== null || token.monsterId === null) throw violation('O token não tem bloco de monstro');
  if (token.form && !ctx.deps.creature(token.form.monsterId)) throw violation('Bloco da forma atual indisponível');
  const creature = ctx.blockOf(token);
  if (!creature) throw violation('Bloco de monstro indisponível');
  const { target } = data;
  const declared = { advantage: data.advantage, disadvantage: data.disadvantage };
  const resolve = () => {
    // Same path as forced saves: armor, accessories, auras, conditions,
    // trait predicates and spell effects. No fabricated source or DC.
    if (target.kind === 'save') return saveOf(ctx, token, target.ability, undefined, declared);
    const ability = target.kind === 'skill' ? SKILL_ABILITY[target.skill] : target.kind === 'ability' ? target.ability : 'dex';
    const roll: ConditionRoll = target.kind === 'initiative' ? { kind: 'initiative' }
      : target.kind === 'skill' ? { kind: 'check', ability, skill: target.skill } : { kind: 'check', ability };
    const modifier = target.kind === 'initiative' ? creature.initiative
      : target.kind === 'skill' ? creature.skills[target.skill] ?? abilityModifier(creature.abilities[ability])
        : abilityModifier(creature.abilities[ability]);
    return creatureD20({ label: 'Bônus do bloco', modifier }, ctx.conditionsOf(token), roll, declared,
      [...token.spellEffects, ...tokenEquipmentRollEffects(creature, token, id => ctx.deps.item(id),
        target.kind === 'initiative' ? 'initiative' : 'check')], monsterTraitRoll(ctx, token, roll));
  };
  const roll = resolve();
  const result = rollD20(roll.input, ctx.deps.rng);
  const automatic = roll.input.autoFail?.length
    ? ['Falha automática contra CD: ' + roll.input.autoFail.map(source => source.name).join(', ')]
    : roll.input.rules?.some(rule => rule.rule === 'auto_success') ? ['Sucesso automático quando houver CD.'] : [];
  return {
    kind: 'npc_d20_roll', ...ctx.entryBase(playerId), tokenId: token.id, actorName: token.name,
    target, visibility: data.visibility, mode: roll.input.mode, dice: result.dice,
    natural: result.natural, modifier: roll.input.modifier, total: result.total,
    critical: false, fumble: false,
    parts: roll.parts.slice(0, 50).map(part => ({ label: part.label.slice(0, 200), value: part.value })),
    advantage: logList(roll.advantage), disadvantage: logList(roll.disadvantage),
    notes: logList([...d20StepNotes(result.steps), ...automatic]),
    reminders: logList(roll.reminders),
  };
}
