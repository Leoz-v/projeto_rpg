import { modifierDiceFields, recordedSheetDiceTerms } from './d20-playback';
import { abilityModifier, creatureD20, d20StepNotes, rollD20, monsterSkillBreakdown, ABILITIES, SKILLS, type ConditionRoll } from 'rules-engine';
import type { ChatEntry, IntentData, Role, Token, NpcRollTarget } from '../../shared/protocol';
import type { NpcRollPreview } from '../../shared/ipc';
import { notAllowed, violation, type SessionContext } from './context';
import { saveOf } from './attacks';
import { monsterTraitRoll } from './monster-traits';
import { tokenEquipmentRollEffects } from './token-block';

const logList = (entries: readonly string[]): string[] => entries.filter(Boolean).slice(0, 50).map(entry => entry.slice(0, 200));

/** Shared derivation for preview and actual execution. No RNG or mutation. */
export function resolveNpcD20(ctx: SessionContext, token: Token, target: NpcRollTarget,
  declared: { advantage?: boolean | undefined; disadvantage?: boolean | undefined } = {}) {
  if (token.characterId !== null || token.monsterId === null) throw violation('O token não tem bloco de monstro');
  if (token.form && !ctx.deps.creature(token.form.monsterId)) throw violation('Bloco da forma atual indisponível');
  const creature = ctx.blockOf(token);
  if (!creature) throw violation('Bloco de monstro indisponível');
  if (target.kind === 'save') return saveOf(ctx, token, target.ability, undefined, declared);
  const skill = target.kind === 'skill' ? monsterSkillBreakdown(creature, target.skill) : undefined;
  const ability = skill?.ability ?? (target.kind === 'ability' ? target.ability : 'dex');
  const roll: ConditionRoll = target.kind === 'initiative' ? { kind: 'initiative' }
    : target.kind === 'skill' ? { kind: 'check', ability, skill: target.skill, proficient: (skill?.declared ?? 0) > 0 } : { kind: 'check', ability };
  const modifier = target.kind === 'initiative' ? creature.initiative
    : skill ? skill.total
      : abilityModifier(creature.abilities[ability]);
  const parts = skill && skill.published === undefined && skill.declared !== undefined
    ? [{ label: 'Modificador do atributo', value: skill.base }, { label: 'Proficiência', value: skill.proficiency }]
    : undefined;
  return creatureD20({ label: 'Bônus do bloco', modifier, ...(parts ? { parts } : {}) }, ctx.conditionsOf(token), roll, declared,
    [...token.spellEffects, ...tokenEquipmentRollEffects(creature, token, id => ctx.deps.item(id),
      target.kind === 'initiative' ? 'initiative' : 'check')], monsterTraitRoll(ctx, token, roll));
}

function automaticNotes(roll: ReturnType<typeof resolveNpcD20>): string[] {
  return roll.input.autoFail?.length
    ? ['Falha automática contra CD: ' + roll.input.autoFail.map(source => source.name).join(', ')]
    : roll.input.rules?.some(rule => rule.rule === 'auto_success') ? ['Sucesso automático quando houver CD.'] : [];
}

/** Preview only from the caller's authorized visible snapshot. */
export function npcRollPreviews(ctx: SessionContext, token: Token): NpcRollPreview[] {
  const targets: NpcRollTarget[] = [
    ...ABILITIES.map(ability => ({ kind: 'ability' as const, ability })),
    ...ABILITIES.map(ability => ({ kind: 'save' as const, ability })),
    ...SKILLS.map(skill => ({ kind: 'skill' as const, skill })),
    { kind: 'initiative' },
  ];
  return targets.map(target => {
    const roll = resolveNpcD20(ctx, token, target);
    return {
      target, modifier: roll.input.modifier, mode: roll.input.mode,
      parts: roll.parts.map(part => ({ label: part.label, value: part.value })),
      advantage: roll.advantage, disadvantage: roll.disadvantage,
      bonusDice: (roll.input.bonusDice ?? []).map(die => ({
        dice: die.dice, subtract: die.subtract, source: die.source?.name ?? 'Dado adicional',
      })),
      reminders: [...automaticNotes(roll), ...roll.reminders],
      rules: (roll.input.rules ?? []).map(rule => ({
        rule: rule.rule, source: rule.source?.name ?? 'Regra do d20',
      })),
    };
  });
}

/** Actual execution remains host-authoritative and uses the host RNG. */
export function rollNpcD20(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'roll.npc_d20'>): ChatEntry {
  const token = ctx.token(data.tokenId);
  if (role !== 'gm' && !ctx.controls(playerId, token)) throw notAllowed('Você não controla este token');
  const { target } = data;
  const roll = resolveNpcD20(ctx, token, target, { advantage: data.advantage, disadvantage: data.disadvantage });
  const result = rollD20(roll.input, ctx.deps.rng);
  const automatic = automaticNotes(roll);
  return {
    kind: 'npc_d20_roll', ...ctx.entryBase(playerId), tokenId: token.id, actorName: token.name,
    target, visibility: data.visibility, mode: roll.input.mode, dice: result.dice, ...modifierDiceFields(result.steps), ...recordedSheetDiceTerms(result, roll.input.mode),
    natural: result.natural, modifier: roll.input.modifier, total: result.total,
    critical: false, fumble: false,
    parts: roll.parts.slice(0, 50).map(part => ({ label: part.label.slice(0, 200), value: part.value })),
    advantage: logList(roll.advantage), disadvantage: logList(roll.disadvantage),
    notes: logList([...d20StepNotes(result.steps), ...automatic]),
    reminders: logList(roll.reminders),
  };
}
