import { TooltipButton } from '../tooltips/TooltipButton';
import type { TidyCharacterContext } from '../types';

type ClassEntry = TidyCharacterContext['sheet']['classes'][number];
type LevelDelta = -1 | 1;

type LevelContext = {
  sheet: Pick<TidyCharacterContext['sheet'], 'level' | 'complete' | 'levelUp'>;
  character: Pick<TidyCharacterContext['character'], 'steps'>;
};

export function classLevelOptions(ctx: LevelContext, entry: ClassEntry) {
  const { sheet, character } = ctx;
  const next = sheet.levelUp?.find(option => option.classId === entry.classId && !option.multiclass);
  const last = character.steps?.at(-1);
  const canUndo = sheet.level > 1 && last?.kind === 'class_level' && last.classId === entry.classId;
  const increaseProblem = sheet.level >= 20 ? 'Nível máximo.'
    : sheet.complete !== true ? 'Resolva as escolhas pendentes ou confira a elegibilidade no Host.'
    : !next ? 'Elegibilidade não disponibilizada pelo Host.'
    : next.problems.join(' ');
  return [
    { delta: -1 as const, level: entry.level - 1, disabled: !canUndo, reason: canUndo ? '' : 'Somente o último nível do personagem pode ser desfeito.' },
    { delta: 0 as const, level: entry.level, disabled: false, reason: '' },
    { delta: 1 as const, level: entry.level + 1, disabled: !!increaseProblem, reason: increaseProblem },
  ];
}

/** Native LevelUpDropdown.svelte delta selector. The host progression sheet
 * confirms and validates each adjacent level change; no derived value is edited. */
export function LevelUpDropdown({ ctx, entry, className = 'level-selector flex0' }: {
  ctx: TidyCharacterContext; entry: ClassEntry; className?: string;
}) {
  const options = classLevelOptions(ctx, entry);
  const source = ctx.sheetView.progressionSources?.some(item => item.kind === 'class' && item.id === entry.classId);
  const enabled = ctx.canEdit && ctx.unlocked && !!ctx.slots.buildPanel && !!ctx.openProgression && !!source;
  const name = ctx.sheetView.names[entry.classId] ?? entry.classId;
  const request = (delta: LevelDelta) => {
    if (!enabled || options.find(option => option.delta === delta)?.disabled !== false) return;
    ctx.openProgression?.({ kind: 'class', id: entry.classId, levelDelta: delta });
  };
  const increase = options.find(option => option.delta === 1);
  if (!ctx.canEdit || !ctx.unlocked || !ctx.slots.buildPanel) return null;
  if (!ctx.unlocked) return ctx.sheet.level < 20 ? <div className="list-controls flexshrink">
    <TooltipButton type="button" className="button button-borderless button-icon-only"
      aria-label={`Subir nível de ${name}`} title={increase?.reason || 'Abrir confirmação de nível'}
      disabled={!enabled || increase?.disabled !== false} onClick={() => request(1)}>
      <i className="fa-solid fa-square-up" aria-hidden="true" />
    </TooltipButton>
  </div> : null;
  return <div className="list-controls flexrow">
    <select className={className} aria-label={`Nível de ${name}`} value="0"
      disabled={!enabled || options.every(option => option.delta === 0 || option.disabled)}
      onChange={event => {
        const delta = event.currentTarget.value;
        if (delta === '-1' || delta === '1') request(delta === '-1' ? -1 : 1);
      }}>
      {options.filter(option => option.level >= 0).map(option => <option key={option.delta}
        value={option.delta} disabled={option.disabled} title={option.reason || undefined}>
        Nível {option.level}{option.delta === 0 ? '' : option.delta > 0 ? ' (+1)' : ' (-1)'}
      </option>)}
    </select>
    <TooltipButton type="button" className="button button-primary button-level-up flexshrink"
      aria-label={`Subir nível de ${name}`} title={increase?.reason || 'Abrir confirmação de nível'}
      disabled={!enabled || increase?.disabled !== false} onClick={() => request(1)}>
      <i className="fa-solid fa-square-up" aria-hidden="true" /> Subir de nível
    </TooltipButton>
  </div>;
}
