import { useState } from 'react';
import { CastSpellForm } from '../../Casting';
import { ConcentrationControl } from '../../Concentration';
import { SpellSlotsControl } from '../../SpellSlots';
import { ABILITY_LABEL, nameOf, signed } from '../../sheet-labels';
import type { TidyCharacterContext } from '../types';

export function SpellbookTab({ ctx }: { ctx: TidyCharacterContext }) {
  const { character, sheet, sheetView, canEdit, setDetail } = ctx;
  const { names } = sheetView;
  const [search, setSearch] = useState('');
  const query = search.trim().toLowerCase();

  const { classes, granted } = sheet.spellcasting;
  const hasAnyMagic = classes.length > 0 || granted.length > 0;

  return (
    <div className="tidy-tab active" data-tab="spellbook">
      {/* Spellbook Action Bar */}
      <div className="action-bar">
        <div className="search-container flex1">
          <i className="fas fa-search" />
          <input
            type="search"
            className="search uninput"
            placeholder="Filtrar magias…"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
            }}
          />
        </div>
      </div>

      <div className="tab-content">
        {!hasAnyMagic ? (
          <div className="empty-state-container" style={{ padding: '1.5rem' }}>
            <span className="color-text-lighter font-default-medium">
              Este personagem ainda não possui conjuração ou magias concedidas.
            </span>
          </div>
        ) : (
          <div className="tidy-table-container">
            {/* Concentration & Spell Slots */}
            <div className="tidy5e-embedded-panel">
              <ConcentrationControl
                characterId={character.id}
                current={character.concentration}
                spells={sheet.spellcasting.concentration.map((id) => ({
                  id,
                  name: names[id] ?? id,
                }))}
                canEdit={canEdit}
              />
              <SpellSlotsControl
                character={character}
                spellcasting={sheet.spellcasting}
                canEdit={canEdit}
                conversion={sheet.slotConversion}
                resources={sheet.resources}
              />
            </div>

            {/* Cast Spell / Metamagic / Upcasting Form */}
            {canEdit && (
              <div className="tidy5e-embedded-panel">
                <CastSpellForm character={character} sheet={sheet} names={names} />
              </div>
            )}

            {/* Spell Tables per Class */}
            {classes.map((sc) => {
              const cantrips = sc.cantrips
                .map((id) => ({ id, name: nameOf(id, names) }))
                .filter((s) => query === '' || s.name.toLowerCase().includes(query));
              const spells = sc.spells
                .map((id) => ({ id, name: nameOf(id, names) }))
                .filter((s) => query === '' || s.name.toLowerCase().includes(query));

              return (
                <div key={sc.classId} style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                  {cantrips.length > 0 && (
                    <section className="tidy-table">
                      <header className="tidy-table-header-row theme-dark">
                        <div className="tidy-table-header-cell header-label-cell primary">
                          <h3>Truques — {nameOf(sc.classId, names)}</h3>
                          <span className="table-header-count">{cantrips.length}</span>
                        </div>
                      </header>
                      <div className="item-table-body">
                        {cantrips.map((spell) => (
                          <div key={spell.id} className="tidy-table-row flexrow" style={{ padding: '0.35rem 0.65rem' }}>
                            <span className="font-label-medium color-text-default flex1">
                              <i className="fas fa-sparkles color-text-gold" style={{ marginRight: '0.4rem' }} />
                              {spell.name}
                            </span>
                            <span className="font-default-small color-text-lighter">Truque</span>
                          </div>
                        ))}
                      </div>
                    </section>
                  )}

                  {spells.length > 0 && (
                    <section className="tidy-table">
                      <header className="tidy-table-header-row theme-dark">
                        <div className="tidy-table-header-cell header-label-cell primary">
                          <h3>Magias — {nameOf(sc.classId, names)}</h3>
                          <span className="table-header-count">{spells.length}</span>
                        </div>
                      </header>
                      <div className="item-table-body">
                        {spells.map((spell) => (
                          <div key={spell.id} className="tidy-table-row flexrow" style={{ padding: '0.35rem 0.65rem' }}>
                            <span className="font-label-medium color-text-default flex1">
                              <i className="fas fa-hat-wizard color-text-gold" style={{ marginRight: '0.4rem' }} />
                              {spell.name}
                            </span>
                            {sheet.spellcasting.concentration.includes(spell.id) && (
                              <span className="pill pill-small color-text-gold">Concentração</span>
                            )}
                          </div>
                        ))}
                      </div>
                    </section>
                  )}
                </div>
              );
            })}

            {/* Granted Spells */}
            {granted.length > 0 && (
              <section className="tidy-table">
                <header className="tidy-table-header-row theme-dark">
                  <div className="tidy-table-header-cell header-label-cell primary">
                    <h3>Magias Concedidas</h3>
                    <span className="table-header-count">{granted.length}</span>
                  </div>
                </header>
                <div className="item-table-body">
                  {granted
                    .filter((g) => query === '' || nameOf(g.spellId, names).toLowerCase().includes(query))
                    .map((g, i) => (
                      <div key={`${g.spellId}-${i}`} className="tidy-table-row flexrow" style={{ padding: '0.35rem 0.65rem' }}>
                        <span className="font-label-medium color-text-default flex1">
                          {nameOf(g.spellId, names)}
                        </span>
                        <span className="font-default-small color-text-lighter">{g.source.name}</span>
                      </div>
                    ))}
                </div>
              </section>
            )}
          </div>
        )}
      </div>

      {/* Spellbook Footer: Spellcasting Class Summary Cards */}
      {classes.length > 0 && (
        <div className={`sheet-footer spellbook-footer flexrow${classes.length > 1 ? ' multiclass' : ''}`}>
          <div className="sheet-footer-left spellcasting-cards flexrow" style={{ gap: '0.5rem', flexWrap: 'wrap' }}>
            {classes.map((sc) => (
              <div key={sc.classId} className="spellcasting-class-card flexrow" style={{ gap: '0.75rem', padding: '0.35rem 0.65rem' }}>
                <span className="font-title-small color-text-gold">{nameOf(sc.classId, names)}</span>
                <span className="font-label-medium color-text-lighter">
                  {ABILITY_LABEL[sc.ability].short.toUpperCase()}
                </span>
                <button
                  type="button"
                  className="unbutton font-data-medium color-text-default"
                  title="Ver conta do ataque mágico"
                  onClick={() => {
                    setDetail({
                      title: `Ataque mágico (${nameOf(sc.classId, names)})`,
                      stat: sc.attack,
                      signedTotal: true,
                    });
                  }}
                >
                  Atq {signed(sc.attack.total)}
                </button>
                <button
                  type="button"
                  className="unbutton font-data-medium color-text-default"
                  title="Ver conta da CD de magia"
                  onClick={() => {
                    setDetail({
                      title: `CD de magia (${nameOf(sc.classId, names)})`,
                      stat: sc.saveDc,
                      signedTotal: false,
                    });
                  }}
                >
                  CD {sc.saveDc.total}
                </button>
                <span className="font-default-small color-text-lighter">
                  {sc.preparedSpells} prep.
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
