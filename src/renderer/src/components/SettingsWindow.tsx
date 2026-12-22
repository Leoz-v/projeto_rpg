import { type ComponentProps, type ReactNode, type Ref, useEffect, useRef } from 'react';
import { Icon } from './Icon';
import './settings-window.css';

type IconName = ComponentProps<typeof Icon>['name'];
interface Props<Section extends string> {
  title: string;
  icon: IconName;
  navigationLabel: string;
  open: boolean;
  onClose: () => void;
  section: Section;
  onSection: (section: Section) => void;
  sections: Record<Section, string>;
  icons: Record<Section, IconName>;
  groups: readonly { name: string; items: readonly Section[] }[];
  scope: string;
  headerActions?: ReactNode;
  notice?: ReactNode;
  contentRef?: Ref<HTMLDivElement>;
  contentVersion?: number;
  className?: string;
  children: ReactNode;
}

/** Shared full-size settings window: the native dialog keeps map shortcuts and focus isolated. */
export function SettingsWindow<Section extends string>({
  title, icon, navigationLabel, open, onClose, section, onSection, sections, icons, groups, scope,
  headerActions, notice, contentRef, contentVersion = 0, className, children,
}: Props<Section>) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) element.showModal();
    else if (!open && element.open) element.close();
  }, [open]);

  return <dialog ref={dialog} className={'vtt-settings-dialog' + (className ? ' ' + className : '')} aria-label={title} onCancel={event => { event.preventDefault(); onClose(); }}>
    <header className="vtt-settings-heading">
      <h2><Icon name={icon} />{title}</h2>
      {headerActions}
      <button className="secondary" type="button" onClick={onClose}><Icon name="xmark" /> Fechar</button>
    </header>
    <div className="vtt-settings-layout">
      <nav className="vtt-settings-nav" aria-label={navigationLabel}>
        {groups.map(group => <div key={group.name}>
          <h3>{group.name}</h3>
          {group.items.map(id => <button key={id} type="button" aria-pressed={id === section} onClick={() => { onSection(id); }}>
            <Icon name={icons[id]} />{sections[id]}
          </button>)}
        </div>)}
      </nav>
      <label className="vtt-settings-compact">Seção
        <select value={section} onChange={event => { onSection(event.currentTarget.value as Section); }}>
          {groups.map(group => <optgroup key={group.name} label={group.name}>
            {group.items.map(id => <option key={id} value={id}>{sections[id]}</option>)}
          </optgroup>)}
        </select>
      </label>
      <div ref={contentRef} key={section + String(contentVersion)} className="vtt-settings-content">
        {notice}
        <div className="vtt-settings-title"><h3>{sections[section]}</h3><span>{scope}</span></div>
        {children}
      </div>
    </div>
  </dialog>;
}
