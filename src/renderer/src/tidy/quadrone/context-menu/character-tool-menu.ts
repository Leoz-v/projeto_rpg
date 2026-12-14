import type { Roller } from '../host-api';
import { buildSkillRollContextMenu } from './builders';

export function characterToolMenu(params: {
  toolId: string;
  label: string;
  canRoll: boolean;
  roller?: Roller | undefined;
  inspect?: (() => void) | undefined;
  configure?: (() => void) | undefined;
  isFavorite: boolean;
  toggleFavorite: () => void;
}) {
  const target = { kind: 'tool' as const, toolId: params.toolId };
  const rollMode = params.canRoll ? params.roller?.rollWithMode : undefined;
  const items = buildSkillRollContextMenu({
    label: params.label,
    canRoll: params.canRoll,
    onRollNormal: () => { if (params.canRoll) params.roller?.roll(target); },
    onRollAdvantage: rollMode ? () => rollMode(target, 'advantage') : undefined,
    onRollDisadvantage: rollMode ? () => rollMode(target, 'disadvantage') : undefined,
    onInspect: params.inspect,
    isFavorite: params.isFavorite,
    onToggleFavorite: params.toggleFavorite,
  });
  if (params.canRoll && params.configure) items.push({
    id: 'tool-configure-roll', label: 'Configurar teste de ferramenta', icon: 'fas fa-cog', group: 'roll', onSelect: params.configure,
  });
  return items;
}
