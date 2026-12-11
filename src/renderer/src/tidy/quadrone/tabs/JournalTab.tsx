import { useTabPanelAttributes } from '../components/TidyPersistentTab';
import { useCallback, useState } from 'react';
import { SearchActionBar } from '../components/QuadronePrimitives';
import { useTidyContextMenu } from '../context-menu/FloatingContextMenu';
import { buildJournalContextMenu } from '../context-menu/builders';
import type { TidyCharacterContext } from '../types';
import { scopedStorageKey } from '../persistence-scope';
import { SyncedJournalTab } from './SyncedJournalTab';

export interface JournalEntry {
  id: string;
  title: string;
  content: string;
  updatedAt: string;
}

function loadEntries(key: string): JournalEntry[] {
  try {
    const raw = globalThis.localStorage?.getItem(key);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return (parsed as unknown[]).filter((entry): entry is JournalEntry => {
      if (typeof entry !== 'object' || entry === null) return false;
      const value = entry as Record<string, unknown>;
      return typeof value.id === 'string' && typeof value.title === 'string' && typeof value.content === 'string' && typeof value.updatedAt === 'string';
    });
  } catch {
    return [];
  }
}

/**
 * 1-to-1 React port of `ActorJournalTab.svelte` — multi-entry character journal
 * with search, inline reader/editor, and context menu actions.
 */
export function JournalTab({ ctx }: { ctx: TidyCharacterContext }) {
  if (ctx.character.journal !== undefined) return <SyncedJournalTab ctx={ctx} />;
  if (!ctx.canEdit) return <UnavailableJournalTab />;
  return <LegacyJournalTab ctx={ctx} />;
}

function UnavailableJournalTab() {
  const panel = useTabPanelAttributes('journal');
  return <div {...panel}><p className="color-text-lighter">Diário indisponível.</p></div>;
}

function LegacyJournalTab({ ctx }: { ctx: TidyCharacterContext }) {
  const panel = useTabPanelAttributes('journal');
  const { character, canEdit, theme } = ctx;
  const storageKey = scopedStorageKey('vtt:tidy5e:journal', {
    campaignId: ctx.view.state.campaign.id,
    playerId: ctx.view.info.playerId,
  }, character.id);
  const [entries, setEntries] = useState<JournalEntry[]>(() => loadEntries(storageKey));
  const [selectedId, setSelectedId] = useState<string | null>(() => entries[0]?.id ?? null);
  const [search, setSearch] = useState('');
  const { openMenu } = useTidyContextMenu();

  const updateEntries = useCallback(
    (updater: (prev: JournalEntry[]) => JournalEntry[]) => {
      setEntries((prev) => {
        const next = updater(prev);
        try {
          globalThis.localStorage?.setItem(storageKey, JSON.stringify(next));
        } catch {
          // Ignore quota errors
        }
        return next;
      });
    },
    [storageKey],
  );

  const createEntry = (): void => {
    const entry: JournalEntry = {
      id: `jrn-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      title: `Anotação ${entries.length + 1}`,
      content: '',
      updatedAt: new Date().toISOString(),
    };
    updateEntries((prev) => [entry, ...prev]);
    setSelectedId(entry.id);
  };

  const deleteEntry = (id: string): void => {
    updateEntries((prev) => prev.filter((e) => e.id !== id));
    setSelectedId((prev) => (prev === id ? null : prev));
  };

  const query = search.trim().toLowerCase();
  const filtered = entries.filter(
    (e) =>
      query === '' ||
      e.title.toLowerCase().includes(query) ||
      e.content.toLowerCase().includes(query),
  );
  const activeEntry = filtered.find((e) => e.id === selectedId) ?? filtered[0] ?? null;

  return (
    <div {...panel}>
      <p className="tidy5e-stub-banner">Host anterior: as anotações ficam apenas neste navegador.</p>
      <SearchActionBar
        value={search}
        placeholder="Buscar no diário…"
        onChange={setSearch}
        trailing={
          canEdit ? (
            <button
              type="button"
              className="button button-primary button-small"
              onClick={createEntry}
            >
              <i className="fas fa-plus" /> Nova Anotação
            </button>
          ) : null
        }
      />

      <div className="tab-content" style={{ display: 'flex', gap: '0.75rem', minHeight: 0 }}>
        {/* Entries list */}
        <div style={{ width: '14rem', flexShrink: 0, overflowY: 'auto' }}>
          <section className="tidy-table">
            <header className="tidy-table-header-row theme-dark">
              <div className="tidy-table-header-cell header-label-cell primary">
                <h3>Entradas</h3>
                <span className="table-header-count">{filtered.length}</span>
              </div>
            </header>
            <div className="item-table-body">
              {filtered.length === 0 ? (
                <div className="empty-state-container" style={{ padding: '0.75rem' }}>
                  <span className="color-text-lighter font-default-small">
                    Nenhuma anotação ainda.
                  </span>
                </div>
              ) : (
                filtered.map((entry) => {
                  const isActive = activeEntry?.id === entry.id;
                  return (
                    <div
                      key={entry.id}
                      className={`tidy-table-row flexrow${isActive ? ' active' : ''}`}
                      style={{
                        padding: '0.4rem 0.55rem',
                        background: isActive ? 'rgba(159, 146, 117, 0.2)' : undefined,
                      }}
                      onContextMenu={(e) => {
                        openMenu(
                          e,
                          buildJournalContextMenu({
                            canEdit,
                            onOpen: () => {
                              setSelectedId(entry.id);
                            },
                            onDelete: () => {
                              deleteEntry(entry.id);
                            },
                          }),
                          theme,
                        );
                      }}
                    >
                      <button
                        type="button"
                        className="unbutton flex1 truncate font-label-medium"
                        style={{ textAlign: 'left' }}
                        onClick={() => {
                          setSelectedId(entry.id);
                        }}
                      >
                        <i className="fas fa-book-open color-text-gold" style={{ marginRight: '0.35rem' }} />
                        {entry.title}
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </section>
        </div>

        {/* Active entry editor/viewer */}
        <div className="flexcol flex1" style={{ gap: '0.5rem', minWidth: 0 }}>
          {!activeEntry ? (
            <div className="empty-state-container" style={{ padding: '1.5rem' }}>
              <span className="color-text-lighter font-default-medium">
                Selecione ou crie uma anotação no diário.
              </span>
            </div>
          ) : (
            <>
              <div className="flexrow" style={{ gap: '0.5rem' }}>
                <input
                  type="text"
                  className="flex1 font-title-small"
                  disabled={!canEdit}
                  value={activeEntry.title}
                  onChange={(e) => {
                    const nextTitle = e.target.value;
                    updateEntries((prev) =>
                      prev.map((x) =>
                        x.id === activeEntry.id
                          ? { ...x, title: nextTitle, updatedAt: new Date().toISOString() }
                          : x,
                      ),
                    );
                  }}
                  style={{
                    background: 'rgba(0,0,0,0.2)',
                    border: '1px solid rgba(159, 146, 117, 0.35)',
                    borderRadius: '4px',
                    padding: '0.35rem 0.55rem',
                  }}
                />
                {canEdit && (
                  <button
                    type="button"
                    className="button button-secondary button-small"
                    title="Excluir anotação"
                    onClick={() => {
                      deleteEntry(activeEntry.id);
                    }}
                  >
                    <i className="fas fa-trash" />
                  </button>
                )}
              </div>
              <textarea
                rows={14}
                disabled={!canEdit}
                placeholder="Escreva notas da campanha, pistas, aliados…"
                value={activeEntry.content}
                onChange={(e) => {
                  const nextContent = e.target.value;
                  updateEntries((prev) =>
                    prev.map((x) =>
                      x.id === activeEntry.id
                        ? { ...x, content: nextContent, updatedAt: new Date().toISOString() }
                        : x,
                    ),
                  );
                }}
                style={{
                  width: '100%',
                  flex: '1 1 0%',
                  resize: 'vertical',
                  background: 'rgba(0,0,0,0.2)',
                  color: 'var(--t5e-color-text-default)',
                  border: '1px solid rgba(159, 146, 117, 0.35)',
                  borderRadius: '4px',
                  padding: '0.55rem',
                  fontFamily: 'var(--t5e-font-family-longform)',
                }}
              />
            </>
          )}
        </div>
      </div>
    </div>
  );
}
