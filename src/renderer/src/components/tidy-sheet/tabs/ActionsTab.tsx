import { useState } from 'react';
import { currentHitPoints } from 'rules-engine/hit-points';
import { DeathSavesPanel } from '../../DeathSaves';
import { FeatureUses } from '../../FeatureUses';
import { HeldInspiration } from '../../Inspiration';
import { ResourcesControl } from '../../Resources';
import { HitDiceControl } from '../../Rest';
import { SaveEffectForm } from '../../SaveEffect';
import { choiceRiders, RollToolbar } from '../../SheetRolls';
import { DAMAGE_LABEL, humanizeId, signed } from '../../sheet-labels';
import type { TidyCharacterContext } from '../types';

export function ActionsTab({ ctx }: { ctx: TidyCharacterContext }) {
  const { character, sheet, view, canEdit, isGm, rolls, roller, setDetail } = ctx;
  const [search, setSearch] = useState('');
  const [attacksOpen, setAttacksOpen] = useState(true);

  const query = search.trim().toLowerCase();
  const filteredAttacks = sheet.attacks.filter(
    (a) => query === '' || a.name.toLowerCase().includes(query),
  );

  const inCombat =
    view.state.combat?.combatants.some(
      (c) => view.state.tokens[c.tokenId]?.characterId === character.id,
    ) ?? false;

  const targets = Object.values(view.state.tokens)
    .filter((t) => t.mapId === view.state.activeMapId && t.characterId !== character.id)
    .map((t) => ({ id: t.id, name: t.name }));

  const currentHp = currentHitPoints(sheet.hpMax.total, character.hp);

  return (
    <div className="tidy-tab active" data-tab="actions">
      {/* Action Bar */}
      <div className="action-bar">
        <div className="search-container flex1">
          <i className="fas fa-search" />
          <input
            type="search"
            className="search uninput"
            placeholder="Filtrar ataques e ações…"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
            }}
          />
          {search !== '' && (
            <button
              type="button"
              className="button button-borderless button-icon-only"
              aria-label="Limpar busca"
              onClick={() => {
                setSearch('');
              }}
            >
              <i className="fas fa-times" />
            </button>
          )}
        </div>
      </div>

      {/* Roll Modifiers Toolbar (Advantage / Disadvantage / Target / Riders / Mastery) */}
      {canEdit && (
        <div className="tidy5e-roll-toolbar-bar">
          <RollToolbar
            state={rolls}
            hasVersatile={sheet.attacks.some((a) => a.versatileDice !== undefined)}
            targets={targets}
            riders={choiceRiders(sheet)}
            damageTypes={[...new Set(sheet.attacks.flatMap((a) => a.damageTypes ?? []))]}
            masterySwap={sheet.masterySwap}
          />
        </div>
      )}

      <div className="tab-content">
        <div className="tidy-table-container">
          {/* Attacks Table */}
          <section className="tidy-table" data-tidy-section-key="attacks">
            <header className="tidy-table-header-row theme-dark">
              <button
                type="button"
                className="tidy-table-header-cell header-label-cell primary unbutton flexrow"
                style={{ gap: '0.4rem', flex: '1 1 0%' }}
                onClick={() => {
                  setAttacksOpen((o) => !o);
                }}
              >
                <i className={`fas fa-chevron-${attacksOpen ? 'down' : 'right'} font-default-small`} />
                <h3>Ataques</h3>
                <span className="table-header-count">{filteredAttacks.length}</span>
                {(sheet.attackAction.attacks > 1 || sheet.attackAction.pactAttacks > 1) && (
                  <span className="font-default-small color-text-lighter" style={{ marginLeft: '0.5rem' }}>
                    ({sheet.attackAction.attacks} ataque{sheet.attackAction.attacks > 1 ? 's' : ''} por ação Attack)
                  </span>
                )}
              </button>
              <div className="tidy-table-header-cell" style={{ width: '4rem', flexShrink: 0, justifyContent: 'center' }}>
                Acerto
              </div>
              <div className="tidy-table-header-cell" style={{ width: '8.5rem', flexShrink: 0, justifyContent: 'center' }}>
                Dano
              </div>
              <div className="tidy-table-header-cell" style={{ width: '4.5rem', flexShrink: 0, justifyContent: 'center' }}>
                Alcance
              </div>
              <div className="tidy-table-header-cell" style={{ width: '9.5rem', flexShrink: 0, justifyContent: 'flex-end' }}>
                Ações
              </div>
            </header>

            {attacksOpen && (
              <div className="item-table-body">
                {filteredAttacks.length === 0 ? (
                  <div className="empty-state-container" style={{ padding: '0.75rem' }}>
                    <span className="color-text-lighter font-default-medium">
                      Nenhum ataque disponível. Equipe uma arma no Inventário.
                    </span>
                  </div>
                ) : (
                  filteredAttacks.map((a) => {
                    const bonus = a.damage.bonus.total;
                    const damageText = `${a.damage.dice}${bonus !== 0 ? signed(bonus) : ''} ${DAMAGE_LABEL[a.damage.type].toLowerCase()}`;
                    const reach = a.range ? `${a.range.normal}/${a.range.long} ft` : `${a.reach} ft`;
                    const favKey = `attack:${a.instanceId}`;
                    const isFav = ctx.favorites.has(favKey);

                    return (
                      <div key={a.instanceId} className="tidy-table-row flexrow" style={{ padding: '0.35rem 0.5rem', gap: '0.4rem' }}>
                        <div className="tidy-table-cell primary flex1 flexrow" style={{ gap: '0.45rem', minWidth: 0 }}>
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
                          <div className="flexcol" style={{ minWidth: 0 }}>
                            <span className="font-label-medium color-text-default" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {a.name}
                            </span>
                            <span className="font-default-small color-text-lighter">
                              {!a.proficient && 'Sem proficiência · '}
                              {a.pact && 'Arma do pacto · '}
                              {a.mastery?.available ? `Maestria: ${humanizeId(a.mastery.property)}` : ''}
                              {a.versatileDice ? ` · Versátil (${a.versatileDice})` : ''}
                            </span>
                          </div>
                        </div>

                        <div className="tidy-table-cell" style={{ width: '4rem', flexShrink: 0, justifyContent: 'center' }}>
                          <button
                            type="button"
                            className="button button-secondary button-small"
                            title="Ver conta do ataque"
                            onClick={() => {
                              setDetail({ title: `Ataque: ${a.name}`, stat: a.attack, signedTotal: true });
                            }}
                          >
                            {signed(a.attack.total)}
                          </button>
                        </div>

                        <div className="tidy-table-cell" style={{ width: '8.5rem', flexShrink: 0, justifyContent: 'center', textAlign: 'center' }}>
                          <button
                            type="button"
                            className="unbutton font-default-small color-text-default"
                            title="Ver conta do bônus de dano"
                            onClick={() => {
                              setDetail({ title: `Dano: ${a.name}`, stat: a.damage.bonus, signedTotal: true });
                            }}
                          >
                            {damageText}
                            {a.extraDamage.length > 0 && (
                              <span className="color-text-lighter">
                                {' '}
                                {a.extraDamage.map((x) => `+${x.dice} ${DAMAGE_LABEL[x.type].toLowerCase()}`).join(' ')}
                              </span>
                            )}
                          </button>
                        </div>

                        <div className="tidy-table-cell font-default-small color-text-lighter" style={{ width: '4.5rem', flexShrink: 0, justifyContent: 'center' }}>
                          {reach}
                        </div>

                        <div className="tidy-table-cell flexrow" style={{ width: '9.5rem', flexShrink: 0, justifyContent: 'flex-end', gap: '0.25rem' }}>
                          {roller && (
                            <>
                              <button
                                type="button"
                                className="button button-primary button-small"
                                title="Rolar ataque"
                                onClick={() => {
                                  roller.attack(a);
                                }}
                              >
                                <i className="fas fa-dice-d20" />
                              </button>
                              <button
                                type="button"
                                className="button button-secondary button-small"
                                title="Rolar dano"
                                onClick={() => {
                                  roller.damage(a.instanceId, false);
                                }}
                              >
                                Dano
                              </button>
                              <button
                                type="button"
                                className="button button-secondary button-small"
                                title="Rolar dano crítico"
                                onClick={() => {
                                  roller.damage(a.instanceId, true);
                                }}
                              >
                                Crit
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            )}
          </section>

          {/* Death Saves Panel (when at 0 HP or active) */}
          <DeathSavesPanel
            characterId={character.id}
            state={character.deathSaves}
            currentHp={currentHp}
            canRoll={roller !== undefined}
            inCombat={inCombat}
            isGm={isGm}
            onRoll={() => {
              roller?.roll({ kind: 'death_save' });
            }}
          />

          {/* Resources, Feature Uses, Hit Dice, Held Inspiration */}
          <div className="tidy5e-embedded-panel">
            <h4 className="font-title-small color-text-gold" style={{ marginBottom: '0.4rem' }}>
              Recursos &amp; Dados de Vida
            </h4>
            <div style={{ marginBottom: '0.5rem' }}>
              <HitDiceControl character={character} hitDice={sheet.hitDice} state={view.state} canEdit={canEdit} />
            </div>
            <ResourcesControl character={character} resources={sheet.resources} canEdit={canEdit} />
            <HeldInspiration character={character} canEdit={canEdit} />
          </div>

          {canEdit && (
            <div className="tidy5e-embedded-panel">
              <FeatureUses character={character} sheet={sheet} state={view.state} />
            </div>
          )}

          {canEdit && view.state.activeMapId !== null && (
            <div className="tidy5e-embedded-panel">
              <SaveEffectForm
                title="Magia ou efeito com salvaguarda"
                defaultDc={sheet.spellcasting.classes[0]?.saveDc.total}
                targets={targets}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
