import { TooltipButton } from '../tooltips/TooltipButton';
import { useEffect, useId, useRef, useState, type MouseEvent } from 'react';
import { useTabPanelActive } from './TidyPersistentTab';
import { SafeExtension } from './ExtensionBoundary';
import type { TidyAbilityEntry, TidyCharacterContext } from '../types';
import { FiligreeCard } from './FiligreeCard';
import { ProficiencyIndicator } from './ProficiencyIndicator';
import { SkillConfiguration } from './SkillConfiguration';
import { useTidyContextMenu } from '../context-menu/FloatingContextMenu';
import { buildSkillRollContextMenu } from '../context-menu/builders';
import { useTidySetting } from '../settings/store';

function SavingThrowRow({ ctx, ability }: { ctx: TidyCharacterContext; ability: TidyAbilityEntry }) {
  const { openMenu } = useTidyContextMenu();
  const [menusEnabled] = useTidySetting('useContextMenu');
  const label = 'Salvaguarda de ' + ability.label;
  const inspect = () => ctx.setDetail({ title: label, stat: ability.saveStat, signedTotal: true });
  const roll = () => { if (ctx.canEdit) ctx.actions.rollSave(ability.key); };
  const rollMode = ctx.canEdit ? ctx.roller?.rollWithMode : undefined;
  const menu = (event: MouseEvent) => {
    if (!menusEnabled || !ctx.canEdit) { event.preventDefault(); inspect(); return; }
    openMenu(event, buildSkillRollContextMenu({
      label, canRoll: ctx.canEdit, onRollNormal: roll, onInspect: inspect,
      onRollManual: ctx.roller?.rollManual ? () => ctx.roller?.rollManual?.({ kind: 'save', ability: ability.key }) : undefined,
      onRollAdvantage: rollMode ? () => rollMode({ kind: 'save', ability: ability.key }, 'advantage') : undefined,
      onRollDisadvantage: rollMode ? () => rollMode({ kind: 'save', ability: ability.key }, 'disadvantage') : undefined,
    }), ctx.theme);
  };
  return <li className="aux-config">
    <ProficiencyIndicator value={ability.saveProficient ? 1 : 0} name={ability.label} />
    <TooltipButton type="button" className="button button-borderless use-ability-roll-button"
      data-tidy-sheet-part="ability-save-roller" data-has-roll-modes=""
      data-action="roll" data-type="save" data-ability={ability.key} disabled={!ctx.canEdit}
      onClick={roll} onContextMenu={menu} aria-label={label} title={`Rolar ${label.toLowerCase()} (clique direito para ver a conta)`}>{ability.label}</TooltipButton>
    <TooltipButton type="button" className="modifier button button-borderless" title="Ver a conta" aria-label={'Ver modificadores de ' + label}
      onClick={inspect} onContextMenu={menu}>
      <span className="font-label-medium color-text-lightest">{ability.save.sign}</span>
      <span className="font-data-medium">{ability.save.value}</span>
    </TooltipButton>
    <SkillConfiguration ctx={ctx} ability={ability} />
  </li>;
}

/** Reuse the host's concentration controls only while this dialog is open. */
function ConcentrationConfiguration({ ctx }: { ctx: TidyCharacterContext }) {
  const panelActive = useTabPanelActive();
  const slot = ctx.slots.concentrationControl;
  const enabled = ctx.canEdit && ctx.unlocked && panelActive && !!slot;
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const [open, setOpen] = useState(false);
  const close = () => {
    dialog.current?.close();
    setOpen(false);
  };
  useEffect(() => {
    const node = dialog.current;
    if (!enabled) { node?.close(); setOpen(false); }
    return () => { node?.close(); setOpen(false); };
  }, [enabled]);
  if (!enabled || !slot) return null;
  return <>
    <TooltipButton type="button" className="button button-borderless button-icon-only aux-config-target"
      data-action="showConfiguration" data-config="ability" data-ability="concentration"
      aria-label="Configurar concentração" title="Configurar concentração"
      aria-haspopup="dialog" aria-expanded={open}
      onClick={() => { if (dialog.current && !dialog.current.open) { dialog.current.showModal(); setOpen(true); } }}>
      <i className="fa-solid fa-cog" aria-hidden="true" />
    </TooltipButton>
    <dialog ref={dialog} className="tidy-skill-config" aria-labelledby={heading}
      onClose={() => setOpen(false)}
      onCancel={event => { event.preventDefault(); event.stopPropagation(); close(); }}
      onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); } }}>
      <h2 id={heading}>Concentração</h2>
      <p>O Host resolve as salvaguardas de concentração ao sofrer dano. A rolagem manual é apenas uma salvaguarda de Constituição.</p>
      {open && <SafeExtension id="concentration-configuration" context={ctx} render={() => slot({ ctx })} />}
      <button type="button" className="button button-secondary" onClick={close}>Fechar</button>
    </dialog>
  </>;
}

function ConcentrationRow({ ctx }: { ctx: TidyCharacterContext }) {
  const con = ctx.abilities.find(ability => ability.key === 'con');
  const { openMenu } = useTidyContextMenu();
  const [menusEnabled] = useTidySetting('useContextMenu');
  const explanation = 'Rolagem manual de Constituição; o Host resolve testes de concentração ao sofrer dano.';
  const inspect = () => { if (con) ctx.setDetail({ title: 'Salvaguarda de Constituição (base)', stat: con.saveStat, signedTotal: true }); };
  const roll = () => { if (ctx.canEdit) ctx.actions.rollConcentration(); };
  const rollMode = ctx.canEdit ? ctx.roller?.rollWithMode : undefined;
  const menu = (event: MouseEvent) => {
    if (!menusEnabled || !ctx.canEdit) { event.preventDefault(); inspect(); return; }
    openMenu(event, buildSkillRollContextMenu({
      label: 'Constituição (manual)', canRoll: ctx.canEdit, onRollNormal: roll, onInspect: inspect,
      onRollAdvantage: rollMode ? () => rollMode({ kind: 'save', ability: 'con' }, 'advantage') : undefined,
      onRollDisadvantage: rollMode ? () => rollMode({ kind: 'save', ability: 'con' }, 'disadvantage') : undefined,
    }), ctx.theme);
  };
  return <li className="aux-config">
    {ctx.isConcentrating
      ? <i className="active-concentration-icon fas fa-arrow-rotate-left fa-spin fa-spin-reverse"
          aria-label="Concentração ativa" title={ctx.character.concentration?.name} style={{ fontSize: 'var(--icon-size)' }} />
      : <i className="fas fa-head-side-brain color-text-gold" aria-hidden="true" />}
    <TooltipButton type="button" className="button button-borderless use-ability-roll-button"
      data-tidy-sheet-part="ability-save-roller" data-has-roll-modes="" disabled={!ctx.canEdit}
      title={explanation} aria-label={'Concentração. ' + explanation} onClick={roll} onContextMenu={menu}>
      Concentração{ctx.isConcentrating ? ' (Ativa)' : ''}
    </TooltipButton>
    <TooltipButton type="button" className="modifier button button-borderless" disabled={!con}
      title="Modificador base de Constituição" onClick={inspect} onContextMenu={menu}>
      <span className="font-label-medium color-text-lightest">{ctx.concentrationSave.sign}</span>
      <span className="font-data-medium">{ctx.concentrationSave.value}</span>
    </TooltipButton>
    <ConcentrationConfiguration ctx={ctx} />
  </li>;
}

/** Same two-column reading order as Quadrone, in the DOM rather than CSS,
 * so tabbing through the one-column list does not jump over visible rows. */
export function savingThrowReadingOrder<T>(abilities: readonly T[]): T[] {
  const middle = Math.floor(abilities.length / 2);
  const left = abilities.slice(0, middle);
  return abilities.slice(middle).flatMap((right, index) => index < left.length ? [left[index]!, right] : [right]);
}

/** Direct adaptation of upstream character-parts/SavingThrowsCard.svelte. */
export function SavingThrowsCard({ ctx }: { ctx: TidyCharacterContext }) {
  const { spellcasting } = ctx.sheet;
  const showConcentration = ctx.isConcentrating || spellcasting.classes.length > 0 ||
    spellcasting.granted.length > 0 || spellcasting.concentration.length > 0 || !!spellcasting.castable?.length;
  return <FiligreeCard className="saving-throws card">
    <div className="card-header use-ability-header flexrow">
      <i className="fa-solid fa-shield-heart color-icon-diminished" aria-hidden="true" />
      <h3 className="font-label-medium">Salvaguardas</h3>
      <span className="modifier-label color-text-lightest font-default-medium flexshrink">Mod.</span>
    </div>
    <ul className="saving-throws-ability-column unlist use-ability-list">
      {savingThrowReadingOrder(ctx.abilities).map(ability => <SavingThrowRow key={ability.key} ctx={ctx} ability={ability} />)}
      {showConcentration && <ConcentrationRow ctx={ctx} />}
    </ul>
  </FiligreeCard>;
}
