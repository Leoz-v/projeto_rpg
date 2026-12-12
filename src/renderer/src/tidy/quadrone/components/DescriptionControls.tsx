import { useRef } from 'react';
import type { TidyTheme } from '../types';
import { useTidyContextMenu } from '../context-menu/FloatingContextMenu';
import { TidyMenuButton } from '../context-menu/TidyMenuButton';
import { buildDescriptionContextMenu } from '../context-menu/builders';
import { useTidySetting } from '../settings/store';

interface DescriptionControlsProps {
  label: string;
  value: string;
  plainText?: string | undefined;
  theme: TidyTheme;
  active: boolean;
  onError: (error: string | null) => void;
  onEdit?: (() => void) | undefined;
}

/** DescriptionControls.svelte: no Foundry enrichment or implicit chat publication. */
export function DescriptionControls(props: DescriptionControlsProps) {
  const { label, value, theme, active, onEdit } = props;
  const latest = useRef(props);
  latest.current = props;
  const { openMenu } = useTidyContextMenu();
  const [menusEnabled] = useTidySetting('useContextMenu');
  const current = () => {
    const next = latest.current;
    return next.active && next.value === value && next.label === label ? next : undefined;
  };
  const copy = (plain = false) => {
    const next = current();
    if (!next || !next.value) return;
    const report = () => { if (current()) latest.current.onError('Não foi possível copiar o texto.'); };
    next.onError(null);
    try {
      void navigator.clipboard.writeText(plain ? next.plainText ?? next.value : next.value).catch(report);
    } catch { report(); }
  };
  const edit = () => { current()?.onEdit?.(); };
  const buttonClass = 'button button-borderless button-icon-only flexshrink';
  return <>
    {menusEnabled && <TidyMenuButton className={buttonClass + ' menu'} aria-label={'Opções: ' + label} disabled={!active || (!value && !onEdit)}
      onClick={event => { if (current()) openMenu(event, buildDescriptionContextMenu({
        onEdit: onEdit ? edit : undefined, onCopy: value ? () => copy() : undefined,
        onCopyPlain: value ? () => copy(true) : undefined,
      }), theme); }}><i className="fa-solid fa-ellipsis-vertical fa-fw" aria-hidden="true" /></TidyMenuButton>}
    <button type="button" className={buttonClass + ' copy'} aria-label={'Copiar: ' + label} disabled={!active || !value} onClick={()=>copy()}><i className="fa-solid fa-copy fa-fw" aria-hidden="true" /></button>
    {onEdit && <button type="button" className={buttonClass + ' edit'} aria-label={'Editar: ' + label} disabled={!active} onClick={edit}><i className="fa-solid fa-feather fa-fw" aria-hidden="true" /></button>}
  </>;
}
