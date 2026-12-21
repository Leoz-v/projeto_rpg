import type { Roller, Skill } from '../host-api';
import { buildSkillRollContextMenu } from './builders';

/** Quadrone skill roll context menu: only the Host may resolve declared roll modes. */
export function characterSkillMenu(params: {
  skill: Skill;
  label: string;
  canRoll: boolean;
  roll: (skill: Skill) => void;
  rollWithMode: Roller['rollWithMode'];
  rollManual?: Roller['rollManual'];
  inspect: () => void;
  isFavorite: boolean;
  toggleFavorite: () => void;
}) {
  const rollMode = params.canRoll ? params.rollWithMode : undefined;
  return buildSkillRollContextMenu({
    label: params.label,
    canRoll: params.canRoll,
    onRollNormal: () => { if (params.canRoll) params.roll(params.skill); },
    onRollAdvantage: rollMode ? () => rollMode({ kind: 'skill', skill: params.skill }, 'advantage') : undefined,
    onRollDisadvantage: rollMode ? () => rollMode({ kind: 'skill', skill: params.skill }, 'disadvantage') : undefined,
    onRollManual: params.canRoll && params.rollManual ? () => params.rollManual?.({ kind: 'skill', skill: params.skill }) : undefined,
    onInspect: params.inspect,
    isFavorite: params.isFavorite,
    onToggleFavorite: params.toggleFavorite,
  });
}
