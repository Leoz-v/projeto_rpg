import { Fragment, type ReactNode } from 'react';

/** RowActionsColumn.svelte at upstream f4e01c7. The shared TidyItemRow
 * owns the cell; this component renders the resolved ordered partition. */
export function RowActionsColumn({ keys, renderers }: { keys: readonly string[]; renderers: Readonly<Record<string, () => ReactNode>> }) {
  return <>{keys.map(key => {
    const render = Object.hasOwn(renderers, key) ? renderers[key] : undefined;
    return render ? <Fragment key={key}>{render()}</Fragment> : null;
  })}</>;
}
