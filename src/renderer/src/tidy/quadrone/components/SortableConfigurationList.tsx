import { ReorderItem, ReorderList, useListReorder } from '../features/list-reorder';
import { validConfigurationOrder } from '../features/configuration-drag';
import { useRef, useState } from 'react';
import { FieldToggle } from './FieldToggle';
import { moveTabToGap } from '../settings/sheet-configuration';

export interface SortableConfigurationRow { id: string; title: string; iconClass?: string; show?: boolean }

/** Shared Quadrone SortableListbox presentation. Reorder and visibility are caller-owned preferences. */
export function SortableConfigurationList({ rows, label, heading = 'Nome', visibilityHeading = 'Mostrar', onReorder, onToggle }: {
  rows: readonly SortableConfigurationRow[];
  label: string;
  heading?: string;
  visibilityHeading?: string;
  onReorder: (ids: string[]) => void;
  onToggle?: (id: string) => void;
}) {
  const [selected,setSelected] = useState<string | null>(null);
  const rowRefs = useRef(new Map<string, HTMLLIElement>());
  const ids=rows.map(row=>row.id);
  const sortable=validConfigurationOrder(ids)&&ids.length>1;
  const gapAt = (target: string, position: 'before' | 'after') => ids.indexOf(target) + (position === 'after' ? 1 : 0);
  const { list, hover } = useListReorder(JSON.stringify([label, ids]), (id, target, position) => {
    const index = ids.indexOf(id);
    const gap = gapAt(target, position);
    return sortable && index >= 0 && ids.includes(target) && gap !== index && gap !== index + 1;
  }, (id, target, position) => {
    onReorder(moveTabToGap(rows, id, gapAt(target, position)).map(row => row.id));
  }, setSelected);
  const dropGap = hover ? gapAt(hover.id, hover.position) : null;
  const indicatorTop = dropGap === null ? undefined : dropGap < rows.length
    ? (rowRefs.current.get(rows[dropGap]!.id)?.offsetTop ?? 0) - 6
    : (() => { const last = rowRefs.current.get(rows[rows.length - 1]?.id ?? ''); return last ? last.offsetTop + last.offsetHeight + 4 : 0; })();
  const move = (from: string, to: string) => {
    const index = rows.findIndex(row => row.id === from);
    const target = rows.findIndex(row => row.id === to);
    if (!sortable || index < 0 || target < 0 || index === target) return;
    onReorder(moveTabToGap(rows,from,target > index ? target + 1 : target).map(row => row.id));
    setSelected(from);
  };
  const selectedIndex = rows.findIndex(row => row.id === selected);
  const shift = (delta: number) => {
    const from = rows[selectedIndex], to = rows[selectedIndex + delta];
    if (from && to) move(from.id,to.id);
  };

  return <fieldset className="sortable-listbox">
      <div className="sortable-listbox-header"><span className="sortable-listbox-header-label font-label-medium tabs-label">{heading}</span>{onToggle && <span className="sortable-listbox-header-label font-label-medium visibility-label">{visibilityHeading}</span>}</div>
      <div className="sortable-listbox-body">
        <div className="controls">
          <button type="button" className="button button-primary button-icon-only" aria-label="Mover para cima" aria-keyshortcuts="Alt+ArrowUp" disabled={!sortable || selectedIndex <= 0} onClick={() => shift(-1)}><i className="fas fa-arrow-up" aria-hidden="true" /></button>
          <button type="button" className="button button-primary button-icon-only" aria-label="Mover para baixo" aria-keyshortcuts="Alt+ArrowDown" disabled={!sortable || selectedIndex < 0 || selectedIndex >= rows.length-1} onClick={() => shift(1)}><i className="fas fa-arrow-down" aria-hidden="true" /></button>
        </div>
        <ReorderList {...list}>
        <ul className="sortable-listbox-items-list" aria-label={label}>
          {rows.map(row => <ReorderItem key={row.id} id={row.id} enabled={sortable} register={element => { if (element) rowRefs.current.set(row.id,element); else rowRefs.current.delete(row.id); }}
            className={`listbox-item${selected === row.id ? ' focused theme-dark' : ''}${row.show === false && onToggle ? ' marked-as-hidden' : ''}`}>
            <i className="drag-grip fa-solid fa-grip-lines fa-fw" aria-hidden="true" />
            {row.iconClass && <i className={row.iconClass + ' fa-fw tab-row-icon'} aria-hidden="true" />}
            <button type="button" className="button button-borderless sortable-listbox-item-label font-label-medium" data-section-key={row.id} aria-pressed={selected === row.id} onFocus={()=>setSelected(row.id)} onClick={() => setSelected(row.id)}
              onKeyDown={event => {
                if (!['ArrowUp','ArrowDown','Home','End'].includes(event.key)) return;
                event.preventDefault(); event.stopPropagation();
                const i=rows.findIndex(x=>x.id===row.id);
                const next=event.key==='Home'?0:event.key==='End'?rows.length-1:i+(event.key==='ArrowUp'?-1:1);
                const other=rows[next];
                if (!other) return;
                if (event.altKey && (event.key==='ArrowUp'||event.key==='ArrowDown')) move(row.id,other.id);
                else if (!event.altKey) { setSelected(other.id); rowRefs.current.get(other.id)?.querySelector<HTMLButtonElement>('button.sortable-listbox-item-label')?.focus(); }
              }}>{row.title}</button>
            {onToggle && <div className="tab-visibility-switch"><FieldToggle label={`Mostrar ${row.title}`} checked={row.show !== false} disabled={false} onChange={() => onToggle(row.id)} /></div>}
          </ReorderItem>)}
          {indicatorTop !== undefined && <li className="drop-line" style={{top:indicatorTop}} role="presentation" aria-hidden="true" />}
        </ul>
        </ReorderList>
      </div>
    </fieldset>;
}
