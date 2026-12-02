import { useState } from 'react';
import { BuildPanel } from '../../BuildPanel';
import { humanizeId } from '../../sheet-labels';
import type { TidyCharacterContext } from '../types';

export function FeaturesTab({ ctx }: { ctx: TidyCharacterContext }) {
  const { character, sheet, sheetView, canEdit, setDetail } = ctx;
  const [search, setSearch] = useState('');
  const [expandedKeys, setExpandedKeys] = useState<ReadonlySet<string>>(new Set());

  const query = search.trim().toLowerCase();

  // Group features by source name
  const grouped = new Map<string, typeof sheet.features>();
  for (const entry of sheet.features) {
    if (
      query !== '' &&
      !entry.feature.name.toLowerCase().includes(query) &&
      !entry.source.name.toLowerCase().includes(query)
    ) {
      continue;
    }
    const list = grouped.get(entry.source.name) ?? [];
    list.push(entry);
    grouped.set(entry.source.name, list);
  }

  const toggleExpand = (key: string): void => {
    setExpandedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  return (
    <div className="tidy-tab active" data-tab="features">
      <div className="action-bar">
        <div className="search-container flex1">
          <i className="fas fa-search" />
          <input
            type="search"
            className="search uninput"
            placeholder="Filtrar características e talentos…"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
            }}
          />
        </div>
      </div>

      <div className="tab-content">
        {/* Pending Choices & Issues */}
        {!canEdit && (sheet.pending.length > 0 || sheet.issues.length > 0) && (
          <div className="tidy5e-embedded-panel">
            {sheet.pending.length > 0 && (
              <>
                <h4 className="font-title-small color-text-gold">Escolhas pendentes</h4>
                <ul className="unlist">
                  {sheet.pending.map((p, i) => (
                    <li key={i} className="font-default-small">
                      {p.source.name}: {humanizeId(p.choiceId)} ({p.count})
                    </li>
                  ))}
                </ul>
              </>
            )}
            {sheet.issues.map((issue, i) => (
              <p key={i} className={issue.severity === 'error' ? 'error' : 'color-text-lighter font-default-small'}>
                {issue.message}
              </p>
            ))}
          </div>
        )}

        {/* Build / Level-up Panel (projeto_rpg derived choices) */}
        {canEdit && (
          <div className="tidy5e-embedded-panel">
            <BuildPanel
              record={character}
              view={sheetView}
              sheet={sheet}
              onDetail={(title, text) => {
                setDetail({ title, text });
              }}
            />
          </div>
        )}

        {/* Features grouped by Source */}
        <div className="tidy-table-container">
          {grouped.size === 0 ? (
            <div className="empty-state-container" style={{ padding: '1rem' }}>
              <span className="color-text-lighter font-default-medium">
                Nenhuma característica encontrada.
              </span>
            </div>
          ) : (
            [...grouped.entries()].map(([sourceName, items]) => (
              <section key={sourceName} className="tidy-table">
                <header className="tidy-table-header-row theme-dark">
                  <div className="tidy-table-header-cell header-label-cell primary">
                    <h3>{sourceName}</h3>
                    <span className="table-header-count">{items.length}</span>
                  </div>
                </header>
                <div className="item-table-body">
                  {items.map((entry, idx) => {
                    const key = `${entry.source.id}:${entry.feature.id}:${idx}`;
                    const favKey = `feature:${entry.source.id}:${entry.feature.id}`;
                    const isFav = ctx.favorites.has(favKey);
                    const isOpen = expandedKeys.has(key);

                    return (
                      <div key={key} className="tidy-table-row flexcol" style={{ padding: '0.35rem 0.6rem', gap: '0.35rem' }}>
                        <div className="flexrow" style={{ gap: '0.4rem', width: '100%' }}>
                          <button
                            type="button"
                            className="button button-borderless button-icon-only"
                            title={isFav ? 'Remover dos favoritos' : 'Fixar nos favoritos'}
                            onClick={() => {
                              ctx.toggleFavorite(favKey);
                            }}
                          >
                            <i className={`${isFav ? 'fas color-text-gold' : 'far color-text-lightest'} fa-star`} />
                          </button>
                          <button
                            type="button"
                            className="unbutton flexrow flex1"
                            style={{ gap: '0.4rem', textAlign: 'left', alignItems: 'center' }}
                            onClick={() => {
                              toggleExpand(key);
                            }}
                          >
                            <i className={`fas fa-chevron-${isOpen ? 'down' : 'right'} font-default-small color-text-lighter`} />
                            <span className="font-label-medium color-text-default">{entry.feature.name}</span>
                          </button>
                          <button
                            type="button"
                            className="button button-borderless button-icon-only"
                            title="Abrir descrição no painel de detalhes"
                            onClick={() => {
                              setDetail({ title: entry.feature.name, text: entry.feature.description });
                            }}
                          >
                            <i className="fas fa-circle-info color-text-lighter" />
                          </button>
                        </div>
                        {isOpen && (
                          <p
                            className="font-default-longform color-text-lighter"
                            style={{ margin: 0, paddingLeft: '1.75rem', whiteSpace: 'pre-wrap' }}
                          >
                            {entry.feature.description}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
