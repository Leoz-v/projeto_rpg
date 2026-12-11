import { cloneElement, useId, type ReactElement, type ReactNode } from 'react';

/** Standalone equivalent of Quadrone FormGroup for one native control. */
export function ActivityFormField({ label, children, top = false }: { label: string; children: ReactElement<{ id?: string }>; top?: boolean }) {
  const id = useId();
  return <div className={'form-group' + (top ? ' label-top' : '')}>
    <label htmlFor={id}>{label}</label>
    <div className="form-fields">{cloneElement(children, { id })}</div>
  </div>;
}

export function ActivitySplitGroup({ label, children }: { label: string; children: ReactNode }) {
  return <div className="form-group split-group" role="group" aria-label={label}>
    <div className="font-label-medium" style={{ flex: 1 }}>{label}</div>
    <div className="form-fields">{children}</div>
  </div>;
}
