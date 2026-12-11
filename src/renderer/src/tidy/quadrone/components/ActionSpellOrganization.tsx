import type { ActionSpellGrouping } from '../features/action-list';
import { useDocumentState } from '../features/sections-and-columns';
import { scopedStorageKey } from '../persistence-scope';
import { useTidySettingsStore } from '../settings/store';

function readGrouping(key: string): ActionSpellGrouping {
  try {
    return JSON.parse(globalThis.localStorage?.getItem(key) ?? 'null') === 'origin' ? 'origin' : 'timing';
  } catch {
    return 'timing';
  }
}

export function useActionSpellGrouping(documentId: string) {
  const { scope } = useTidySettingsStore();
  const namespace = 'tidy5e:projeto-rpg:action-spell-grouping';
  return useDocumentState(scope ? scopedStorageKey(namespace, scope, documentId) : namespace + ':' + documentId, readGrouping);
}

/** This is a viewer preference, not an actor edit. Keep it available on a read-only sheet. */
export function ActionSpellOrganization({ grouping, onChange }: {
  grouping: ActionSpellGrouping;
  onChange: (grouping: ActionSpellGrouping) => void;
}) {
  return <div className="sheet-footer sheet-tab-footer flexrow">
    <div className="sheet-footer-left flexrow">
      <div className="button-group" role="group" aria-label="Agrupar magias nas Ações">
        {([['timing', 'Por tempo de conjuração'], ['origin', 'Por origem']] as const).map(([value, label]) => (
          <button key={value} type="button" className={`button button-secondary button-small button-toggle${grouping === value ? ' active' : ''}`}
            aria-pressed={grouping === value} onClick={() => { if (grouping !== value) onChange(value); }}>{label}</button>
        ))}
      </div>
    </div>
  </div>;
}
