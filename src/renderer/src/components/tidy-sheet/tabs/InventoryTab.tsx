import { useState } from 'react';
import type { InventoryLine } from 'rules-engine';
import { Inventory } from '../../Inventory';
import { ItemChargesControl } from '../../ItemCharges';
import { ItemUseForm } from '../../ItemUse';
import type { TidyCharacterContext } from '../types';

const KIND_GROUPS: readonly { kind: NonNullable<InventoryLine['kind']>; label: string; icon: string }[] = [
  { kind: 'weapon', label: 'Armas', icon: 'fas fa-gavel' },
  { kind: 'armor', label: 'Armaduras & Escudos', icon: 'fas fa-shield-halved' },
  { kind: 'magic_item', label: 'Itens Mágicos', icon: 'fas fa-wand-sparkles' },
  { kind: 'tool', label: 'Ferramentas', icon: 'fas fa-hammer' },
  { kind: 'gear', label: 'Equipamentos', icon: 'fas fa-backpack' },
];

const CURRENCIES = [
  { key: 'pp', abbr: 'PL', label: 'Platina' },
  { key: 'gp', abbr: 'PO', label: 'Ouro' },
  { key: 'ep', abbr: 'PE', label: 'Electro' },
  { key: 'sp', abbr: 'PP', label: 'Prata' },
  { key: 'cp', abbr: 'PC', label: 'Cobre' },
] as const;

const canEquip = (line: InventoryLine): boolean =>
  line.kind === 'weapon' || line.kind === 'armor' || line.kind === 'magic_item';

export function InventoryTab({ ctx }: { ctx: TidyCharacterContext }) {
  const { character, sheet, view, canEdit, actions } = ctx;
  const [search, setSearch] = useState('');
  const [showAddDrawer, setShowAddDrawer] = useState(false);
  const [usingId, setUsingId] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());

  const savedCurrency = character.inventory.currency;
  const [currencyDraft, setCurrencyDraft] = useState(savedCurrency);
  const [seenCurrency, setSeenCurrency] = useState(savedCurrency);
  if (seenCurrency !== savedCurrency) {
    setSeenCurrency(savedCurrency);
    setCurrencyDraft(savedCurrency);
  }

  const query = search.trim().toLowerCase();
  const filtered = sheet.inventory.filter(
    (line) => query === '' || line.name.toLowerCase().includes(query),
  );

  const attunedCount = sheet.attunement.used;
  const attunementMax = sheet.attunement.limit;

  const toggleGroup = (kind: string): void => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(kind)) next.delete(kind);
      else next.add(kind);
      return next;
    });
  };

  return (
    <div className="tidy-tab active" data-tab="inventory">
      {/* Inventory Action Bar */}
      <div className="action-bar flexrow" style={{ gap: '0.5rem' }}>
        <div className="search-container flex1">
          <i className="fas fa-search" />
          <input
            type="search"
            className="search uninput"
            placeholder="Filtrar inventário…"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
            }}
          />
        </div>
        {canEdit && (
          <button
            type="button"
            className={`button button-small ${showAddDrawer ? 'button-primary' : 'button-secondary'}`}
            onClick={() => {
              setShowAddDrawer((v) => !v);
            }}
          >
            <i className={`fas fa-${showAddDrawer ? 'times' : 'plus'}`} />{' '}
            {showAddDrawer ? 'Fechar compêndio' : 'Adicionar item'}
          </button>
        )}
      </div>

      <div className="tab-content">
        {/* Full projeto_rpg Compendium Add-Item Drawer */}
        {showAddDrawer && canEdit && (
          <div className="tidy5e-embedded-panel">
            <Inventory character={character} sheet={sheet} state={view.state} canEdit={canEdit} />
          </div>
        )}

        {/* TODO(projeto_rpg): Encumbrance weight bar will reflect carried weight once DerivedSheet exposes item weights. */}

        <div className="tidy-table-container">
          {filtered.length === 0 ? (
            <div className="empty-state-container" style={{ padding: '1rem' }}>
              <span className="color-text-lighter font-default-medium">
                {sheet.inventory.length === 0
                  ? 'O inventário está vazio. Use "Adicionar item" para buscar no compêndio.'
                  : 'Nenhum item corresponde à busca.'}
              </span>
            </div>
          ) : (
            KIND_GROUPS.map(({ kind, label, icon }) => {
              const items = filtered.filter((i) => i.kind === kind);
              if (items.length === 0) return null;
              const isOpen = !collapsed.has(kind);

              return (
                <section key={kind} className="tidy-table" data-tidy-section-key={kind}>
                  <header className="tidy-table-header-row theme-dark">
                    <button
                      type="button"
                      className="tidy-table-header-cell header-label-cell primary unbutton flexrow"
                      style={{ gap: '0.4rem', flex: '1 1 0%' }}
                      onClick={() => {
                        toggleGroup(kind);
                      }}
                    >
                      <i className={`fas fa-chevron-${isOpen ? 'down' : 'right'} font-default-small`} />
                      <i className={icon} />
                      <h3>{label}</h3>
                      <span className="table-header-count">{items.length}</span>
                    </button>
                    <div className="tidy-table-header-cell" style={{ width: '5rem', justifyContent: 'center' }}>
                      Qtd
                    </div>
                    <div className="tidy-table-header-cell" style={{ width: '7rem', justifyContent: 'flex-end' }}>
                      Controles
                    </div>
                  </header>

                  {isOpen && (
                    <div className="item-table-body">
                      {items.map((line) => {
                        const favKey = `item:${line.instanceId}`;
                        const isFav = ctx.favorites.has(favKey);

                        return (
                          <div key={line.instanceId} className="tidy-table-row flexcol" style={{ padding: '0.35rem 0.5rem', gap: '0.25rem' }}>
                            <div className="flexrow" style={{ gap: '0.4rem', width: '100%' }}>
                              <div className="tidy-table-cell primary flex1 flexrow" style={{ gap: '0.4rem', minWidth: 0 }}>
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
                                <span className="font-label-medium color-text-default" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                  {line.name}
                                </span>
                                {line.equipped && (
                                  <span className="pill pill-small color-text-gold">Equipado</span>
                                )}
                                {line.attuned && (
                                  <span className="pill pill-small color-text-gold">Sintonizado</span>
                                )}
                              </div>

                              <div className="tidy-table-cell flexrow" style={{ width: '5rem', justifyContent: 'center', gap: '0.25rem' }}>
                                {canEdit && (
                                  <button
                                    type="button"
                                    className="button button-borderless button-icon-only"
                                    aria-label="Diminuir quantidade"
                                    disabled={line.quantity <= 1}
                                    onClick={() => {
                                      void actions.setQuantity(line.instanceId, line.quantity - 1);
                                    }}
                                  >
                                    <i className="fas fa-minus" />
                                  </button>
                                )}
                                <span className="font-data-medium">{line.quantity}</span>
                                {canEdit && (
                                  <button
                                    type="button"
                                    className="button button-borderless button-icon-only"
                                    aria-label="Aumentar quantidade"
                                    onClick={() => {
                                      void actions.setQuantity(line.instanceId, line.quantity + 1);
                                    }}
                                  >
                                    <i className="fas fa-plus" />
                                  </button>
                                )}
                              </div>

                              <div className="tidy-table-cell flexrow" style={{ width: '7rem', justifyContent: 'flex-end', gap: '0.2rem' }}>
                                {canEdit && line.use && (
                                  <button
                                    type="button"
                                    className="button button-borderless button-icon-only"
                                    title="Usar item"
                                    aria-label="Usar item"
                                    onClick={() => {
                                      setUsingId(usingId === line.instanceId ? null : line.instanceId);
                                    }}
                                  >
                                    <i className={`fas fa-bolt ${usingId === line.instanceId ? 'color-text-gold' : 'color-text-lightest'}`} />
                                  </button>
                                )}
                                {canEdit && canEquip(line) && (
                                  <button
                                    type="button"
                                    className="button button-borderless button-icon-only"
                                    title={line.equipped ? 'Desequipar' : 'Equipar'}
                                    aria-label={line.equipped ? 'Desequipar' : 'Equipar'}
                                    onClick={() => {
                                      void actions.toggleEquip(line.instanceId, !line.equipped);
                                    }}
                                  >
                                    <i className={`fas fa-shield-alt ${line.equipped ? 'color-text-gold' : 'color-text-lightest'}`} />
                                  </button>
                                )}
                                {canEdit && line.requiresAttunement && (
                                  <button
                                    type="button"
                                    className="button button-borderless button-icon-only"
                                    title={line.attuned ? 'Encerrar sintonia' : 'Sintonizar'}
                                    aria-label={line.attuned ? 'Encerrar sintonia' : 'Sintonizar'}
                                    onClick={() => {
                                      void actions.toggleAttune(line.instanceId, !line.attuned);
                                    }}
                                  >
                                    <i className={`fas fa-sun ${line.attuned ? 'color-text-gold' : 'color-text-lightest'}`} />
                                  </button>
                                )}
                                {canEdit && (
                                  <button
                                    type="button"
                                    className="button button-borderless button-icon-only"
                                    title="Remover item"
                                    aria-label="Remover item"
                                    onClick={() => {
                                      void actions.removeItem(line.instanceId);
                                    }}
                                  >
                                    <i className="fas fa-trash color-text-lighter" />
                                  </button>
                                )}
                              </div>
                            </div>

                            {/* Charges & Item Use controls when applicable */}
                            {canEdit && (line.charges || (line.use && usingId === line.instanceId)) && (
                              <div className="flexrow" style={{ gap: '0.5rem', paddingLeft: '1.75rem', flexWrap: 'wrap' }}>
                                {line.charges && (
                                  <ItemChargesControl
                                    character={character}
                                    line={line}
                                    charges={line.charges}
                                  />
                                )}
                                {line.use && usingId === line.instanceId && (
                                  <ItemUseForm
                                    character={character}
                                    line={line}
                                    use={line.use}
                                    state={view.state}
                                    onDone={() => {
                                      setUsingId(null);
                                    }}
                                  />
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              );
            })
          )}
        </div>
      </div>

      {/* Pinned Inventory Footer: Attunement Tracker + Currency Bar */}
      <div className="sheet-footer flexrow inventory-footer footer-pinned">
        <div className="footer-content-left flexrow flexshrink">
          <div
            className={`attunement-tracker flexshrink pill pill-medium${attunedCount > 0 ? ' attuned' : ''}${attunedCount > attunementMax ? ' overattuned' : ''}`}
            title="Itens sintonizados"
          >
            <i className={`fa-sun ${attunedCount > 0 ? 'fas highlighted color-icon-theme-highlight' : 'far color-text-lighter'}`} />
            <span className="value font-data-medium">{attunedCount}</span>
            <span className="separator">/</span>
            <span className="max font-label-medium">{attunementMax}</span>
            <span className="font-label-medium color-text-lighter">Sinton.</span>
          </div>
        </div>

        <div className="currency-container flexrow flex1">
          {CURRENCIES.map(({ key, abbr, label }) => (
            <label key={key} className="input-group" title={label}>
              <i className={`currency ${key}`} aria-label={label} />
              <input
                type="text"
                inputMode="numeric"
                className={`currency-item uninput currency-${key}`}
                value={currencyDraft[key]}
                disabled={!canEdit}
                onChange={(e) => {
                  const val = Math.max(0, Math.floor(Number(e.target.value) || 0));
                  setCurrencyDraft((prev) => ({ ...prev, [key]: val }));
                }}
                onBlur={() => {
                  if (currencyDraft[key] !== savedCurrency[key]) {
                    void actions.updateCurrency(currencyDraft);
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.currentTarget.blur();
                  }
                }}
              />
              <span className={`denomination ${key}`} data-denom={key}>
                {abbr}
              </span>
            </label>
          ))}
        </div>

        {canEdit && (
          <div className="footer-content-right flexrow flexshrink">
            <button
              type="button"
              aria-label="Adicionar item"
              title="Adicionar item do compêndio"
              className="button button-icon-only button-primary item-create flexshrink"
              onClick={() => {
                setShowAddDrawer((v) => !v);
              }}
            >
              <i className="fas fa-plus" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
