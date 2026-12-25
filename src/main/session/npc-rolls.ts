import { modifierDiceFields, recordedSheetDiceTerms } from './d20-playback';
import { abilityModifier, creatureD20, d20StepNotes, rollD20, monsterSkillBreakdown, monsterToolBreakdown, ABILITIES, SKILLS, type ConditionRoll } from 'rules-engine';
import type { ChatEntry, IntentData, Role, Token, NpcRollTarget } from '../../shared/protocol';
import type { NpcRollPreview } from '../../shared/ipc';
import { notAllowed, violation, type SessionContext } from './context';
import { transferredAdvantage } from './roll-advantage';
import { saveOf } from './attacks';
import { monsterTraitRoll } from './monster-traits';
import { tokenEquipmentRollEffects } from './token-block';
import { npcTools, npcToolSourceCr } from './npc-tools';

const logList = (entries: readonly string[]): string[] => entries.filter(Boolean).slice(0, 50).map(entry => entry.slice(0, 200));

/** Shared derivation for preview and actual execution. No RNG or mutation. */
export function resolveNpcD20(ctx: SessionContext, token: Token, target: NpcRollTarget,
  declared: { advantage?: boolean | undefined; disadvantage?: boolean | undefined } = {}) {
  if (token.characterId !== null || token.monsterId === null) throw violation('O token não tem bloco de monstro');
  if (token.form && !ctx.deps.creature(token.form.monsterId)) throw violation('Bloco da forma atual indisponível');
  const creature = ctx.blockOf(token);
  if (!creature) throw violation('Bloco de monstro indisponível');
  if (target.kind === 'save') return saveOf(ctx, token, target.ability, undefined, declared);
  if (target.kind === 'tool') {
    const tool = npcTools(creature, id => ctx.deps.item(id), token).find(row => row.tool.id === target.toolId)?.tool;
    if (!tool) throw violation('Ferramenta não disponível para este NPC');
    const check = monsterToolBreakdown(creature, tool, target, npcToolSourceCr(creature, token, id => ctx.deps.creature(id)));
    const roll: ConditionRoll = { kind: 'check', ability: check.ability, ...(target.skill === undefined ? {} : { skill: target.skill }), proficient: check.multiplier > 0 };
    const synergy = check.advantage ? [{ name: 'Proficiência em ferramenta e perícia', effects: [{ type: 'advantage' as const, target: ('check.' + check.ability) as `check.${typeof check.ability}` }] }] : [];
    const parts = [{ label: 'Modificador do atributo', value: check.base },
      ...(check.multiplier ? [{ label: check.multiplier === 2 ? 'Especialização' : 'Proficiência', value: check.proficiency }] : []),
      ...(tool.checkBonus === undefined ? [] : [{ label: 'Bônus da ferramenta', value: check.checkBonus }])];
    return creatureD20({ label: 'Ferramenta', modifier: check.total, parts }, ctx.conditionsOf(token), roll, declared,
      [...token.spellEffects, ...tokenEquipmentRollEffects(creature, token, id => ctx.deps.item(id), 'check'), ...synergy], monsterTraitRoll(ctx, token, roll));
  }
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
  const creature = ctx.blockOf(token);
  const tools = creature ? npcTools(creature, id => ctx.deps.item(id), token) : [];
  const targets: NpcRollTarget[] = [
    ...ABILITIES.map(ability => ({ kind: 'ability' as const, ability })),
    ...ABILITIES.map(ability => ({ kind: 'save' as const, ability })),
    ...SKILLS.map(skill => ({ kind: 'skill' as const, skill })),
    { kind: 'initiative' },
    ...tools.map(({ tool }) => ({ kind: 'tool' as const, toolId: tool.id })),
  ];
  return targets.map(target => {
    const roll = resolveNpcD20(ctx, token, target);
    return {
      target, modifier: roll.input.modifier, mode: roll.input.mode,
      ...(target.kind === 'tool' ? { label: tools.find(row => row.tool.id === target.toolId)?.tool.name ?? target.toolId } : {}),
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
export function rollNpcD20(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'roll.npc_d20'>): Extract<ChatEntry, { kind: 'npc_d20_roll' }> {
  const token = ctx.token(data.tokenId);
  if (role !== 'gm' && !ctx.controls(playerId, token)) throw notAllowed('Você não controla este token');
  const { target } = data;
  const roll = transferredAdvantage(ctx, token.id, resolveNpcD20(ctx, token, target, { advantage: data.advantage, disadvantage: data.disadvantage }));
  const result = rollD20(roll.input, ctx.deps.rng);
  const automatic = automaticNotes(roll);
  return {
    kind: 'npc_d20_roll', ...ctx.entryBase(playerId), tokenId: token.id, actorName: token.name,
    target, ...(target.kind === 'tool' ? { label: (ctx.deps.item(target.toolId)?.name ?? target.toolId).slice(0, 100) } : {}), visibility: data.visibility, mode: roll.input.mode, dice: result.dice, ...modifierDiceFields(result.steps), ...recordedSheetDiceTerms(result, roll.input.mode),
    natural: result.natural, modifier: roll.input.modifier, total: result.total,
    critical: false, fumble: false,
    parts: roll.parts.slice(0, 50).map(part => ({ label: part.label.slice(0, 200), value: part.value })),
    advantage: logList(roll.advantage), disadvantage: logList(roll.disadvantage),
    notes: logList([...d20StepNotes(result.steps), ...automatic]),
    reminders: logList(roll.reminders),
  };
}
