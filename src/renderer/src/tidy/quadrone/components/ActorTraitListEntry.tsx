import { TidyTooltip } from '../tooltips/TooltipPortal';
import { TooltipButton } from '../tooltips/TooltipButton';
import type { TidyCharacterContext, TidyTabId } from '../types';

export interface TraitPill {
  label: string;
  key?: string;
  value?: number | string;
  sign?: string;
  units?: string;
  title?: string;
  onClick?: () => void;
}

type EditorTab = Extract<TidyTabId, 'features' | 'effects'>;

export function traitEditor(ctx: TidyCharacterContext, preferAdjustments: boolean): EditorTab | undefined {
  if (!ctx.canEdit || !ctx.unlocked || !ctx.selectTab) return undefined;
  if (preferAdjustments && ctx.isGm && ctx.slots.adjustments) return 'effects';
  if (ctx.slots.buildPanel) return 'features';
  return undefined;
}

/** Native ActorTraitPills hierarchy; source titles and attribution actions are
 * optional host data. No Foundry document reference or aggregate warnings
 * are synthesized from a source name alone. */
export function ActorTraitPills({ entries, pillClass = '' }: { entries: readonly TraitPill[]; pillClass?: string }) {
  return <ul className="pills">
    {entries.map((entry, index) => {
      const contents = <>
        <span className="label font-label-medium">{entry.label}</span>
        {(entry.sign !== undefined || entry.value !== undefined || entry.units !== undefined) && <span>
          {entry.sign !== undefined && <span className="sign font-label-medium">{entry.sign}</span>}
          {entry.value !== undefined && <span className="value font-data-medium">{entry.value}</span>}
          {entry.units !== undefined && <span className="units font-default-medium color-text-lighter">{entry.units}</span>}
        </span>}
      </>;
      return <TidyTooltip key={entry.key ?? entry.label + ':' + index} disabled={!!entry.onClick || !entry.title} content={entry.title} renderTrigger={trigger => <li {...trigger}
        className={`pill pill-medium trait-pill${pillClass ? ' ' + pillClass : ''}`}
        data-tooltip-direction="UP" tabIndex={!entry.onClick && entry.title ? 0 : undefined}>
        {entry.onClick ? <TooltipButton type="button" className="button button-borderless" aria-label={entry.label} title={entry.title}
          onClick={entry.onClick}>{contents}</TooltipButton> : contents}
      </li>} />;
    })}
  </ul>;
}

/** ActorTraitConfigurableListEntry.svelte: label-side configuration in the
 * sidebar and end-side configuration on Attributes. A supported host editor
 * is required before empty editable groups or configuration buttons appear. */
export function ActorTraitListEntry({ ctx, label, icon, entries, pillClass, traitClass, configButtonLocation,
  config, trait, preferAdjustments = false, visible = true, onConfigure, draftConfiguration }: {
  /** Omit for read-only NPC and other statblock rows. */
  ctx?: TidyCharacterContext;
  label: string;
  icon: string;
  entries: readonly TraitPill[];
  pillClass?: string;
  traitClass?: string;
  configButtonLocation: 'label' | 'end';
  config?: string;
  trait?: string;
  preferAdjustments?: boolean;
  visible?: boolean;
  onConfigure?: () => void;
  /** Native NPC draft editor, independent of character progression. */
  draftConfiguration?: { open: () => void; disabled: boolean; expanded: boolean };
}) {
  const target = ctx && (config || trait) ? traitEditor(ctx, preferAdjustments) : undefined;
  const custom = !!onConfigure && !!ctx?.canEdit && ctx.unlocked;
  if (!entries.length && !target && !custom && !draftConfiguration) return null;
  const destination = custom ? 'traços especiais' : target === 'effects' ? 'ajustes do mestre' : 'construção do personagem';
  const button = draftConfiguration && visible ? <TooltipButton type="button"
    className="button button-borderless button-icon-only button-config flexshrink aux-config-target"
    aria-label={'Configurar ' + label} title={'Configurar ' + label} aria-haspopup="dialog"
    aria-expanded={draftConfiguration.expanded} disabled={draftConfiguration.disabled}
    data-action="showConfiguration" data-config={config} data-trait={trait} onClick={draftConfiguration.open}>
    <i className="fa-solid fa-cog" aria-hidden="true" />
  </TooltipButton> : (target || custom) && visible ? <TooltipButton type="button"
    className="button button-borderless button-icon-only button-config flexshrink aux-config-target"
    aria-label={`Configurar ${label} — abrir ${destination}`}
    title={`Configurar ${label} — abrir ${destination}`}
    data-action={custom ? "configureTab" : "showConfiguration"} data-tab-id={custom ? "attributes" : undefined} data-config={config} data-trait={trait}
    onClick={() => { if (!ctx?.canEdit || !ctx.unlocked || !visible) return; if (custom) onConfigure?.(); else if (target) ctx.selectTab?.(target); }}>
    <i className="fa-solid fa-cog" aria-hidden="true" />
  </TooltipButton> : null;
  return <div className={`list-entry aux-config${entries.length ? '' : ' empty'}${traitClass ? ' ' + traitClass : ''}`}>
    <div className="list-label flexrow">
      <h4 className="font-weight-label"><i className={icon} aria-hidden="true" /> {label}</h4>
      {configButtonLocation === 'label' && button}
    </div>
    <div className="list-content">
      <div className="list-values">{entries.length > 0 && <ActorTraitPills entries={entries} pillClass={pillClass} />}</div>
      {configButtonLocation === 'end' && button}
    </div>
  </div>;
}
