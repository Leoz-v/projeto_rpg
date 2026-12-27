import { TooltipButton } from '../tooltips/TooltipButton';
import { TidyTooltip } from '../tooltips/TooltipPortal';
import { CONDITION_SUMMARIES } from '../../../../../shared/condition-summaries';
import { useRef, useState } from 'react';
import { useTidyContextMenu } from '../context-menu/FloatingContextMenu';
import { buildItemContextMenu } from '../context-menu/builders';
import { rowMenuKeyboard } from '../context-menu/secondary-row-menu';
import { useTidySetting } from '../settings/store';
import { useTabPanelAttributes, useTabPanelActive } from '../components/TidyPersistentTab';
import { conditionPresentation, canChangeCondition } from '../features/condition-presentation';
import { GameIcon } from '../components/GameIcon';
import {
  CONDITION_LABEL,
  MAX_EXHAUSTION_LEVEL,
  TABLE_CONDITIONS,
  combatantOptions,
} from '../labels';
import { FavoriteAction } from '../components/TidyItemTable';
import { FieldToggle } from '../components/FieldToggle';
import { AdjustmentPanel } from '../components/AdjustmentPanel';
import type { TidyCharacterContext } from '../types';

export function EffectsTab({ ctx }: { ctx: TidyCharacterContext }) {
  const panel = useTabPanelAttributes('effects');
  const { character, view, canEdit, actions, slots, sheet, isGm } = ctx;
  const panelActive = useTabPanelActive();
  const [conditionsOpen, setConditionsOpen] = useState(true);
  const [menusEnabled] = useTidySetting('useContextMenu');
  const [conditionReferences] = useTidySetting('referenceTooltipCondition');
  const { openMenu } = useTidyContextMenu();
  const latest = useRef({ ctx, panelActive, conditionsOpen, menusEnabled });
  latest.current = { ctx, panelActive, conditionsOpen, menusEnabled };
  const permissions = { canEdit: canEdit && panelActive, isGm };
  const stateFor = (id: string) => conditionPresentation(id, character.conditions, sheet.defenses.conditionImmunities, view.state.tokens);
  const exhaustionState = stateFor('exhaustion');
  const canIncreaseExhaustion = canChangeCondition(exhaustionState, permissions, 'add');
  const combatants = combatantOptions(view.state);

  return (
    <div {...panel}>
      <div className="tab-content">
        <div className="tidy-table-container">
          {/* GM Adjustments (Active Effects equivalent in projeto_rpg) */}
          {(slots.adjustments || (canEdit && ctx.unlocked) || character.adjustments.length > 0) && <div className={slots.adjustments ? "tidy-host-effect-stack" : "tidy5e-embedded-panel"}>
            {slots.adjustments ? slots.adjustments({ ctx }) : <AdjustmentPanel ctx={ctx} />}
          </div>}

          {/* ActorConditionsQuadrone.svelte */}
          <section className="tidy-table" data-tidy-section-key="conditions">
            <header className="tidy-table-header-row theme-dark">
              <div className="tidy-table-header-cell header-label-cell primary">
                <TooltipButton type="button" className={`button button-borderless expand-button ${conditionsOpen ? 'expanded' : 'collapsed'}`}
                  aria-label={conditionsOpen ? 'Recolher condições' : 'Expandir condições'} aria-expanded={conditionsOpen}
                  onClick={() => setConditionsOpen(value => !value)}><i className="fas fa-angle-right" aria-hidden="true" /></TooltipButton>
                <h3>Condições</h3>
              </div>
            </header>

            {conditionsOpen && <ul className="conditions-list tidy-effects-conditions">
              {(['blinded','charmed','deafened','exhaustion',...TABLE_CONDITIONS.slice(3)] as const).map((condition) => {
                const conditionTooltip = conditionReferences ? (
                  <div className="tidy-reference-tooltip">
                    <strong>{CONDITION_LABEL[condition]}</strong>
                    <p>{CONDITION_SUMMARIES[condition]}</p>
                  </div>
                ) : null;
                if (condition === 'exhaustion') return (
              <li key="exhaustion" className={`condition exhaustion${ctx.exhaustion > 0 ? ' active' : ''}`} data-condition-id="exhaustion">
                <div className="condition-toggle-label effect-toggle" data-tidy-sheet-part="condition-toggle">
                  <GameIcon name="exhaustion" />
                  <TidyTooltip content={conditionTooltip} disabled={!conditionReferences} theme={ctx.theme}>
                    <span className="flex1 truncate">{CONDITION_LABEL.exhaustion}</span>
                  </TidyTooltip>
                  {exhaustionState.immune && <i className="fas fa-shield-virus color-text-lighter" role="img" aria-label="Imunidade a exaustão" title={exhaustionState.immunityLabel} />}
                  <article className={`tidy-inline-quantity-tracker${!canEdit ? ' disabled' : ''}`}>
                    <TooltipButton type="button" className="unbutton command decrementer" disabled={!permissions.canEdit || ctx.exhaustion <= 0} aria-label="Diminuir exaustão"
                      onClick={() => { if (permissions.canEdit && ctx.exhaustion > 0) void actions.setExhaustion(ctx.exhaustion - 1); }}><i className="fa-solid fa-minus" /></TooltipButton>
                    <span className="quantity-tracker-input-wrapper">
                      <input type="text" className="uninput quantity-tracker-input" aria-label="Exaustão" value={ctx.exhaustion} readOnly disabled={!canEdit} />
                    </span>
                    <TooltipButton type="button" className="unbutton command incrementer" disabled={!canIncreaseExhaustion || ctx.exhaustion >= MAX_EXHAUSTION_LEVEL} aria-label="Aumentar exaustão"
                      onClick={() => { if (canIncreaseExhaustion && ctx.exhaustion < MAX_EXHAUSTION_LEVEL) void actions.setExhaustion(ctx.exhaustion + 1); }}><i className="fa-solid fa-plus" /></TooltipButton>
                  </article>
                </div>
              </li>
                );
                const state = stateFor(condition);
                const isActive = state.active;
                const canToggle = canChangeCondition(state, permissions, isActive ? 'remove' : 'add');
                const favoriteId = 'condition:' + condition;
                const favorite = ctx.favorites.has(favoriteId);
                const menu = (event: Parameters<typeof openMenu>[0]) => {
                  if (!panelActive || !menusEnabled) return;
                  openMenu(event, buildItemContextMenu({ canEdit: false, isFavorite: favorite, onToggleFavorite: () => {
                    const now = latest.current;
                    if (now.panelActive && now.conditionsOpen && now.menusEnabled && now.ctx.character.id === character.id && now.ctx.favorites.has(favoriteId) === favorite)
                      now.ctx.toggleFavorite(favoriteId);
                  } }), ctx.theme);
                };
                return (
                  <li
                    key={condition}
                    className={`condition${isActive ? ' active' : ''}`}
                    data-condition-id={condition}
                    onContextMenu={menu}
                    onKeyDown={event => { if (panelActive && menusEnabled) rowMenuKeyboard(event, menu); }}
                    title={state.subtitle ? CONDITION_LABEL[condition] + ' · ' + state.subtitle : CONDITION_LABEL[condition]}
                  >
                    <div className="condition-toggle-label effect-toggle" data-tidy-sheet-part="condition-toggle">
                      <GameIcon name={condition} />
                      <TidyTooltip content={conditionTooltip} disabled={!conditionReferences} theme={ctx.theme}>
                        <span className="flex1 truncate">{CONDITION_LABEL[condition]}</span>
                      </TidyTooltip>
                      {state.immune && <i className="fas fa-shield-virus color-text-lighter" role="img" aria-label={isGm ? 'Imunidade (mestre pode aplicar)' : 'Imunidade'} title={state.immunityLabel} />}
                      {state.duration && <i className="fas fa-clock color-text-lighter" role="img" aria-label={state.duration} title={state.duration} />}
                      <FieldToggle checked={isActive} disabled={!canToggle} label={CONDITION_LABEL[condition]}
                        onChange={() => { if (canToggle) void actions.toggleCondition(condition, isActive); }} />
                      {!menusEnabled && <FavoriteAction active={favorite} toggle={() => ctx.toggleFavorite(favoriteId)} />}
                    </div>
                  </li>
                );
              })}

            </ul>}
          </section>

          {/* Combat duration picker for conditions */}
          {canEdit && combatants.length > 0 && slots.conditionsControl && (
            <div className="tidy5e-embedded-panel">
              <h4 className="font-title-small color-text-gold" style={{ marginBottom: '0.35rem' }}>
                Condições com duração em combate
              </h4>
              {slots.conditionsControl({ ctx, combatants })}
            </div>
          )}


        </div>
      </div>
    </div>
  );
}
