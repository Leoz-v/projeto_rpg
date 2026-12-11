import { TidyTooltip } from '../tooltips/TooltipPortal';
import { TooltipButton } from '../tooltips/TooltipButton';
import type { ProjetoRpgHeaderControl } from '../ProjetoRpgTidyApi';
import { invokeExtension } from './ExtensionBoundary';
import { effectiveHeaderConfiguration, partitionHeaderControls, type SheetConfigurationTarget } from '../settings/sheet-configuration';
import { useTidySettings } from '../settings/store';
import { useRef } from 'react';

export function ConfiguredHeaderControls({ controls, target, context, onError }: {
  controls: readonly ProjetoRpgHeaderControl[];
  target?: SheetConfigurationTarget;
  context: unknown;
  onError?: (message: string) => void;
}) {
  const settings = useTidySettings();
  const menuRef = useRef<HTMLDetailsElement>(null);
  const { header, menu } = partitionHeaderControls(controls, target ? effectiveHeaderConfiguration(settings, target) : undefined);
  const activate = (control: ProjetoRpgHeaderControl) => {
    if (menuRef.current) menuRef.current.open = false;
    invokeExtension(control.id, control.onClick, context, onError);
  };
  return <>
    {header.map(control => <TooltipButton key={control.id} type="button" className="header-control" title={control.label} aria-label={control.label} onClick={() => activate(control)}>
      <i className={control.icon} aria-hidden="true" /><span>{control.label}</span>
    </TooltipButton>)}
    {menu.length > 0 && <details ref={menuRef} className="tidy-header-control-menu" style={{ position: 'relative' }}>
      <TidyTooltip content="Mais controles da ficha" renderTrigger={trigger => <summary {...trigger} className="header-control" aria-label="Mais controles da ficha"><i className="fas fa-ellipsis-vertical" aria-hidden="true" /></summary>} />
      <div className="flexcol theme-dark" style={{ position: 'absolute', right: 0, zIndex: 20, minWidth: '10rem', background: 'var(--t5e-component-field-background)', border: '1px solid var(--t5e-component-field-border)' }}>
        {menu.map(control => <button key={control.id} type="button" className="button button-borderless" onClick={() => activate(control)}><i className={control.icon} aria-hidden="true" /> {control.label}</button>)}
      </div>
    </details>}
  </>;
}
