import { useId, useState, type ReactNode } from 'react';
import { GoldHeaderUnderline } from './GoldHeaderUnderline';

/** Native Quadrone description section; disclosure and independent actions never
 * grant permissions or lose unsaved text. Active editing remains visible. */
export function CollapsibleSheetDescription({ label, children, controls, defaultOpen = true, editing = false }: {
  label: string;
  children: ReactNode;
  controls?: ReactNode;
  defaultOpen?: boolean;
  editing?: boolean;
}) {
  const [expanded, setExpanded] = useState(defaultOpen);
  const id = useId();
  const open = expanded || editing;
  return <section className="tidy-description-section" aria-label={'Seção: ' + label}>
    <header className="title-underlined">
      <div className="flexrow tidy-description-heading">
        <h4 className="font-title-small color-text-gold flex1">
          <button type="button" className="unbutton tidy-description-toggle flexrow" aria-controls={id} aria-expanded={open}
            disabled={editing} onClick={() => setExpanded(value => !value)}>
            <i className={'fas fa-chevron-' + (open ? 'down' : 'right')} aria-hidden="true"/> {label}
          </button>
        </h4>
        {controls}
      </div>
      <GoldHeaderUnderline/>
    </header>
    {open && <div id={id} className="tidy-description-content">{children}</div>}
  </section>;
}
