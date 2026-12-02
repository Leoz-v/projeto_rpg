import { MAX_EXHAUSTION_LEVEL, TableConditionSchema } from '../../../../../shared/protocol';
import { combatantOptions } from '../../../canvas/conditions';
import { Adjustments } from '../../Adjustments';
import { ConditionsControl } from '../../Conditions';
import { CONDITION_LABEL } from '../../sheet-labels';
import type { TidyCharacterContext } from '../types';

const ALL_CONDITIONS = TableConditionSchema.options;

export function EffectsTab({ ctx }: { ctx: TidyCharacterContext }) {
  const { character, view, canEdit, isGm, actions } = ctx;
  const activeSet = new Set(character.conditions.active.map((a) => a.condition));

  return (
    <div className="tidy-tab active" data-tab="effects">
      <div className="tab-content">
        <div className="tidy-table-container">
          {/* Tidy 5e Quadrone Conditions Grid */}
          <section className="tidy-table" data-tidy-section-key="conditions">
            <header className="tidy-table-header-row theme-dark">
              <div className="tidy-table-header-cell header-label-cell primary">
                <h3>Condições</h3>
              </div>
            </header>

            <ul className="conditions-list">
              {ALL_CONDITIONS.map((condition) => {
                const isActive = activeSet.has(condition);
                return (
                  <li
                    key={condition}
                    className={`condition${isActive ? ' active' : ''}`}
                    data-condition-id={condition}
                  >
                    <button
                      type="button"
                      className="unbutton flexrow"
                      style={{ width: '100%', gap: '0.45rem', padding: '0.35rem 0.5rem', alignItems: 'center' }}
                      disabled={!canEdit}
                      aria-pressed={isActive}
                      onClick={() => {
                        void actions.toggleCondition(condition, isActive);
                      }}
                    >
                      <i
                        className={`fas ${isActive ? 'fa-circle-check color-text-gold' : 'fa-circle color-text-lightest'}`}
                      />
                      <span className="font-label-medium">{CONDITION_LABEL[condition]}</span>
                    </button>
                  </li>
                );
              })}

              {/* Exhaustion tile */}
              <li className={`condition exhaustion${ctx.exhaustion > 0 ? ' active' : ''}`}>
                <div className="flexrow" style={{ width: '100%', gap: '0.35rem', padding: '0.35rem 0.5rem', alignItems: 'center' }}>
                  <i className={`fas fa-heart-pulse ${ctx.exhaustion > 0 ? 'color-text-gold' : 'color-text-lightest'}`} />
                  <span className="font-label-medium flex1">
                    {CONDITION_LABEL.exhaustion} ({ctx.exhaustion}/{MAX_EXHAUSTION_LEVEL})
                  </span>
                  {canEdit && (
                    <>
                      <button
                        type="button"
                        className="button button-borderless button-icon-only"
                        disabled={ctx.exhaustion <= 0}
                        aria-label="Diminuir exaustão"
                        onClick={() => {
                          void actions.setExhaustion(ctx.exhaustion - 1);
                        }}
                      >
                        <i className="fas fa-minus" />
                      </button>
                      <button
                        type="button"
                        className="button button-borderless button-icon-only"
                        disabled={ctx.exhaustion >= MAX_EXHAUSTION_LEVEL}
                        aria-label="Aumentar exaustão"
                        onClick={() => {
                          void actions.setExhaustion(ctx.exhaustion + 1);
                        }}
                      >
                        <i className="fas fa-plus" />
                      </button>
                    </>
                  )}
                </div>
              </li>
            </ul>
          </section>

          {/* Combat duration picker for conditions */}
          {canEdit && combatantOptions(view.state).length > 0 && (
            <div className="tidy5e-embedded-panel">
              <h4 className="font-title-small color-text-gold" style={{ marginBottom: '0.35rem' }}>
                Condições com duração em combate
              </h4>
              <ConditionsControl
                target={{ characterId: character.id }}
                state={character.conditions}
                canEdit={canEdit}
                combatants={combatantOptions(view.state)}
              />
            </div>
          )}

          {/* GM Adjustments (Active Effects equivalent in projeto_rpg) */}
          <div className="tidy5e-embedded-panel">
            <Adjustments character={character} isGm={isGm} canEdit={canEdit} />
          </div>
        </div>
      </div>
    </div>
  );
}
