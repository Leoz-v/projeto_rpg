import { TooltipButton } from '../tooltips/TooltipButton';
import { useEffect, useId, useRef, useState } from 'react';
import type { TidyCharacterContext, TidySkillEntry, TidyAbilityEntry } from '../types';
import { useTabPanelActive } from './TidyPersistentTab';

/** Foundry opens a skill configuration app. This host owns progression and
 * GM adjustments in existing tabs; route there instead of duplicating them
 * (the progression editor can open its own portals). */
export function SkillConfiguration({ ctx, skill, ability, visible = true, toolHeader }: {
  ctx: TidyCharacterContext; skill?: TidySkillEntry; ability?: TidyAbilityEntry; visible?: boolean;
  /** ToolsCard.svelte uses the full header as its configuration trigger. */
  toolHeader?: { showFiligree: boolean };
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const [open, setOpen] = useState(false);
  const panelActive = useTabPanelActive();
  const canBuild = !!ctx.selectTab && !!ctx.slots.buildPanel;
  const canAdjust = (!!skill || !!ability) && !!ctx.selectTab && ctx.isGm && !!ctx.slots.adjustments;
  const enabled = ctx.canEdit && ctx.unlocked && visible && panelActive && (canBuild || canAdjust);
  const close = () => {
    dialog.current?.close();
    setOpen(false);
  };
  // Hidden Activity panels clean up effects. Close the native top-layer
  // dialog too, even when a retained sidebar is collapsed or permissions change.
  useEffect(() => {
    const node = dialog.current;
    if (!enabled) {
      node?.close();
      setOpen(false);
    }
    return () => { node?.close(); setOpen(false); };
  }, [enabled]);
  if (!enabled && !toolHeader) return null;
  const title = ability ? 'Configurar salvaguarda de ' + ability.label : skill ? 'Configurar ' + skill.label : 'Configurar ferramentas';
  const navigate = (tab: 'features' | 'effects') => {
    close();
    ctx.selectTab?.(tab);
  };
  const openConfiguration = () => {
    if (enabled && dialog.current && !dialog.current.open) { dialog.current.showModal(); setOpen(true); }
  };
  return <>
    {toolHeader ? <div className="use-ability-header flexrow">
      <TooltipButton type="button" className={'button button-borderless skill-expand-button' + (enabled ? '' : ' view-only')}
        disabled={!enabled} data-action={enabled ? 'showConfiguration' : undefined} data-trait="tool"
        title={enabled ? title : undefined} aria-label={enabled ? title : 'Ferramentas'}
        aria-haspopup={enabled ? 'dialog' : undefined} aria-expanded={enabled ? open : undefined}
        onClick={openConfiguration}>
        <i className={'fa-solid fa-hammer' + (toolHeader.showFiligree ? '' : ' color-icon-diminished')} aria-hidden="true" />
        <h3 className="font-label-medium"><span>Ferramentas</span>{enabled && <i className="fa-solid fa-cog button-config" aria-hidden="true" />}</h3>
        <span className="modifier-label color-text-lightest font-default-medium">Mod.</span>
      </TooltipButton>
    </div> : <TooltipButton type="button"
      className={skill || ability ? 'button button-borderless button-icon-only aux-config-target' : 'button button-borderless button-icon-only button-config'}
      title={title} aria-label={title} aria-haspopup="dialog" aria-expanded={open}
      data-action="showConfiguration" data-config={ability ? 'ability' : skill ? 'skill' : undefined}
      data-ability={ability?.key}
      data-key={skill?.key} data-trait={skill || ability ? undefined : 'tool'}
      onClick={openConfiguration}>
      <i className="fa-solid fa-cog" aria-hidden="true" />
    </TooltipButton>}
    {enabled && <dialog ref={dialog} className="tidy-skill-config" aria-labelledby={heading}
      onClose={() => setOpen(false)}
      onCancel={e => { e.preventDefault(); e.stopPropagation(); close(); }}
      onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } }}>
      <h2 id={heading}>{title}</h2>
      {skill && <p>Atributo: {skill.abilityAbbr} · Modificador: {skill.modifier.sign}{skill.modifier.value} · Passiva: {skill.passive}</p>}
      {ability && <p>Modificador de salvaguarda: {ability.save.sign}{ability.save.value}</p>}
      <p>As proficiências vêm das escolhas de construção e dos efeitos. Não é possível alterar diretamente o valor derivado ou o atributo associado.</p>
      <div className="flexcol">
        {canBuild && <button type="button" className="button button-primary" onClick={() => navigate('features')}>Abrir construção do personagem</button>}
        {canAdjust && <button type="button" className="button button-secondary" onClick={() => navigate('effects')}>Abrir ajustes do mestre</button>}
        <button type="button" className="button button-secondary" onClick={close}>Fechar</button>
      </div>
    </dialog>}
  </>;
}
