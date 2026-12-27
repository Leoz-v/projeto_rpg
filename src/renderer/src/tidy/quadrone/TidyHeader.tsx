import { TooltipButton } from './tooltips/TooltipButton';
import { TidyTooltip } from './tooltips/TooltipPortal';
import { ActorSidebarToggle } from './components/ActorSidebarToggle';
import { BankedInspirationBadge } from './components/BankedInspiration';
import { CharacterSubtitle } from './components/CharacterSubtitle';
import { characterInCombat, deathSaveTrayState } from './features/death-saves';
import { CharacterHitPoints } from './components/CharacterHitPoints';
import { useEffect, useId, useRef, useState } from 'react';
import type { ProjetoRpgTabDefinition } from './ProjetoRpgTidyApi';
import { MAX_EXHAUSTION_LEVEL } from './labels';
import { useTidySetting } from './settings/store';
import { useCharacterAbilityLayout } from './components/character-ability-layout';
import { TidyAbilityScore } from './components/TidyAbilityScore';
import { TidyActorPortrait } from './components/TidyActorPortrait';
import { TidyHitDice } from './components/TidyHitDice';
import { TidyTabs } from './components/TidyTabs';
import type { Ability } from './host-api';
import type { TidyCharacterContext, TidyTabId } from './types';

interface TidyHeaderProps {
  ctx: TidyCharacterContext;
  basicTheme?: boolean;
  activeTab: TidyTabId;
  onSelectTab: (tab: TidyTabId) => void;
  extraTabs?: ReadonlySet<string>;
  onExtraTab?: (tab: TidyTabId) => void;
  customTabs?: readonly ProjetoRpgTabDefinition[];
  configuredTabs?: readonly ProjetoRpgTabDefinition[];
  sidebarExpanded: boolean;
  onToggleSidebar: () => void;
  onOpenScoreEditor: () => void;
}

export const CHARACTER_TABS: readonly { id: TidyTabId; label: string; icon: string }[] = [
  { id: 'actions', label: 'Ações', icon: 'fas fa-dice-d20' },
  { id: 'attributes', label: 'Atributos', icon: 'fas fa-sliders' },
  { id: 'inventory', label: 'Inventário', icon: 'fas fa-box-open' },
  { id: 'spellbook', label: 'Magias', icon: 'fas fa-wand-sparkles' },
  { id: 'features', label: 'Características', icon: 'fas fa-star' },
  { id: 'effects', label: 'Efeitos', icon: 'fas fa-bolt' },
  { id: 'biography', label: 'Biografia', icon: 'fas fa-book-open' },
  { id: 'journal', label: 'Diário', icon: 'fas fa-feather' },
  { id: 'bastion', label: 'Bastião', icon: 'fas fa-chess-rook' },
];

export function TidyHeader({
  ctx,
  basicTheme = false,
  activeTab,
  onSelectTab,
  extraTabs,
  onExtraTab,
  customTabs = [],
  configuredTabs,
  sidebarExpanded,
  onToggleSidebar,
  onOpenScoreEditor,
}: TidyHeaderProps) {
  const { character, sheet, canEdit, unlocked, actions, setDetail } = ctx;
  const [swapAbilityScoreAndBonus] = useTidySetting('swapAbilityScoreAndBonus');
  const [tabOrganization] = useTidySetting('characterSheetTabOrganization');
  const headerRef = useRef<HTMLElement>(null);
  const abilityLayout = useCharacterAbilityLayout(headerRef, ctx.abilities.length);
  const tabs = configuredTabs ?? [...CHARACTER_TABS.map(tab => ({ id: tab.id, title: tab.label, iconClass: tab.icon })), ...customTabs];
  // The host owns creation-method validation and derived scores.
  const baseScores = character.baseScores;
  const scoreSnapshot = JSON.stringify(baseScores);
  const inlineEditable = canEdit && unlocked && (baseScores?.method === 'point_buy' ||
    (baseScores?.method === 'manual' && ctx.isGm));
  const scoreWriteLocked = useRef(false);
  const [pendingScore, setPendingScore] = useState<{ before: string; accepted: boolean } | null>(null);
  useEffect(() => {
    if (pendingScore?.accepted && pendingScore.before !== scoreSnapshot) {
      scoreWriteLocked.current = false;
      setPendingScore(null);
    }
  }, [pendingScore, scoreSnapshot]);

  const commitAbilityScore = async (ability: Ability, raw: string, startedAt: string): Promise<void> => {
    if (!inlineEditable || !baseScores || scoreWriteLocked.current) return;
    const method = baseScores.method;
    if (method !== 'manual' && method !== 'point_buy') return;
    if (method === 'manual' && !ctx.isGm) return;
    if (startedAt !== scoreSnapshot) {
      ctx.setErrorBanner('Os atributos mudaram durante a edição. Tente novamente.');
      return;
    }
    const value = /^\d+$/.test(raw.trim()) ? Number(raw.trim()) : NaN;
    const min = method === 'point_buy' ? 8 : 1;
    const max = method === 'point_buy' ? 15 : 30;
    if (!Number.isSafeInteger(value) || value < min || value > max) {
      ctx.setErrorBanner(`Informe um valor inteiro entre ${min} e ${max}.`);
      return;
    }
    if (value === baseScores.scores[ability]) return;
    scoreWriteLocked.current = true;
    setPendingScore({ before: scoreSnapshot, accepted: false });
    let error: string | null;
    try {
      error = await ctx.adapter.updateBaseScores(character.id, {
        method, scores: { ...baseScores.scores, [ability]: value },
      });
    } catch (cause) {
      error = cause instanceof Error ? cause.message : String(cause);
    }
    ctx.setErrorBanner(error);
    if (error !== null) {
      scoreWriteLocked.current = false;
      setPendingScore(null);
    } else {
      // Wait for the authoritative view before sending another whole-score update.
      setPendingScore({ before: scoreSnapshot, accepted: true });
    }
  };

  // Name inline editing (when unlocked)
  const [nameDraft, setNameDraft] = useState(character.name);
  const [seenName, setSeenName] = useState(character.name);
  if (seenName !== character.name) {
    setSeenName(character.name);
    setNameDraft(character.name);
  }

  // Exhaustion bar toggle
  const [exhaustionBarFocused, setExhaustionBarFocused] = useState(false);

  const actorIsDead = character.deathSaves.dead;
  const deathSavesId = useId();
  const deathTray = deathSaveTrayState(ctx.hp, character.deathSaves, characterInCombat(ctx.view.state, character.id), canEdit);
  const canAdjustSaves = canEdit && ctx.isGm && !actorIsDead && ctx.hp.max > 0 && ctx.hp.value === 0;
  const canResetSaves = canAdjustSaves && (character.deathSaves.successes > 0 || character.deathSaves.failures > 0 || character.deathSaves.stable);
  const deathToggleLabel = ctx.showDeathSaves ? 'Ocultar salvaguardas contra a morte' : 'Mostrar salvaguardas contra a morte';

  const hasHeldInspiration = character.inspiration !== null;
  const hasHeroicInspiration = character.heroicInspiration === true;

  return (
    <header ref={headerRef} className="sheet-header flexcol">
      <div className="sheet-header-content flexrow">
        <div className="actor-details-container flexcol">
          {/* Context Row: Name + Rest buttons + Subtitle + Inspiration + Level/PB */}
          <div className="actor-context-row flexrow">
            <div className="flexcol flex1">
              <div className="actor-details-name-row" data-tidy-sheet-part="name-header-row">
                {unlocked && canEdit ? (
                  <input
                    type="text"
                    className="actor-name flex1 h1"
                    data-tidy-sheet-part="actor-name"
                    aria-label="Nome do personagem"
                    maxLength={100}
                    value={nameDraft}
                    onChange={(e) => {
                      setNameDraft(e.target.value);
                    }}
                    onBlur={() => {
                      void actions.rename(nameDraft);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.currentTarget.blur();
                      } else if (e.key === 'Escape') {
                        setNameDraft(character.name);
                        e.currentTarget.blur();
                      }
                    }}
                  />
                ) : (
                  <h1 className="actor-name flex1" data-tidy-sheet-part="actor-name" >
                    <TidyTooltip content={`Copiar nome: ${character.name}`} renderTrigger={trigger => <a {...trigger}
                      className="cursor highlight-on-hover"
                      role="button"
                      tabIndex={0}
                      aria-label="Copiar nome do personagem"
                      onClick={() => {
                        void (async () => {
                          try { await navigator.clipboard.writeText(character.name); }
                          catch { ctx.setErrorBanner('Não foi possível copiar o nome.'); }
                        })();
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          e.currentTarget.click();
                        }
                      }}
                    >
                      {character.name}
                    </a>} />
                  </h1>
                )}

                {canEdit && (
                  <div className="sheet-header-actions flexrow" data-tidy-sheet-part="sheet-header-actions-container">
                    <TooltipButton
                      type="button"
                      className="button button-icon-only button-gold"
                      title={ctx.isGm ? 'Iniciar descanso curto' : 'Descanso curto (somente o mestre inicia descansos na mesa)'}
                      aria-label="Descanso curto"
                      disabled={!ctx.isGm || ctx.view.state.combat !== null}
                      onClick={() => {
                        void actions.startRest('short');
                      }}
                    >
                      <i className="fas fa-utensils" />
                    </TooltipButton>
                    <TooltipButton
                      type="button"
                      className="button button-icon-only button-gold"
                      title={ctx.isGm ? 'Iniciar descanso longo' : 'Descanso longo (somente o mestre inicia descansos na mesa)'}
                      aria-label="Descanso longo"
                      disabled={!ctx.isGm || ctx.view.state.combat !== null}
                      onClick={() => {
                        void actions.startRest('long');
                      }}
                    >
                      <i className="fas fa-campground" />
                    </TooltipButton>
                  </div>
                )}
              </div>

              <CharacterSubtitle
                speeds={ctx.speeds}
                senses={ctx.senses}
                size={ctx.sizeLabel}
                species={ctx.speciesName}
                alignment={ctx.bioStub.alignment}
                classes={ctx.classes}
                basicTheme={basicTheme}
                inspectSpeed={(label, stat) => setDetail({ title: label, stat, signedTotal: false })}
              />
            </div>

            {/* Inspiration + Level / Proficiency Bonus */}
            <div className="level-container flex0 flexrow">
              <BankedInspirationBadge ctx={ctx} />
              <div
                className={`inspiration-badge theme-dark ${hasHeldInspiration ? 'stacked' : 'single'}`}
                data-tidy-sheet-part="inspiration-tracker-container"
              >
                <TooltipButton
                  type="button"
                  className={`inspiration button button-borderless button-icon-only ${hasHeldInspiration ? 'stacked' : 'single'}${hasHeroicInspiration || hasHeldInspiration ? ' inspired' : ''}`}
                  aria-label="Inspiração Heroica"
                  aria-pressed={hasHeroicInspiration}
                  disabled={!canEdit && !hasHeldInspiration}
                  title={
                    hasHeroicInspiration
                      ? 'Inspiração Heroica ativa — clique para gastar/desativar'
                      : character.inspiration
                        ? `${character.inspiration.name} (${character.inspiration.dice}) — clique para ativar Inspiração Heroica`
                        : 'Inspiração Heroica — clique para ativar'
                  }
                  onClick={() => {
                    if (canEdit) {
                      void actions.setHeroicInspiration(!hasHeroicInspiration);
                    } else if (character.inspiration) {
                      setDetail({
                        title: character.inspiration.name,
                        text: `Dado guardado: ${character.inspiration.dice} (concedido por ${character.inspiration.giverName}).`,
                      });
                    }
                  }}
                >
                  {hasHeldInspiration && (
                    <span className="inspiration-level theme-dark">
                      <span className="level font-data-small color-text-inverse">{character.inspiration?.dice}</span>
                    </span>
                  )}
                </TooltipButton>
              </div>

              <div className="level-block">
                <TidyTooltip content={`Nível do personagem: ${sheet.level}`} renderTrigger={trigger => <span {...trigger} className="level bonus font-data-xlarge color-text-default" tabIndex={0}>
                  {sheet.level}
                </span>} />
                <TidyTooltip content={`Bônus de Proficiência: ${ctx.proficiencyBonus.sign}${ctx.proficiencyBonus.value}`} renderTrigger={trigger => <div {...trigger} className="proficiency-bonus flexrow" tabIndex={0}>
                  <span className="label font-label-medium color-text-gold">BP</span>
                  <span className="modifier font-label-medium color-text-lightest">{ctx.proficiencyBonus.sign}</span>
                  <span className="value font-data-medium color-text-default">{ctx.proficiencyBonus.value}</span>
                </div>} />
              </div>
            </div>
          </div>

          {/* Abilities Row: AC Shield + 6 Ability Badges + Initiative & Concentration */}
          <div className={`abilities-container${abilityLayout ? ` ${abilityLayout}` : ''}${ctx.abilities.length > 6 ? ' abilities-overflow' : ''}`}>
            <div className="abilities-container-inner flexrow">
            <div className="ac-container flexcol aux-config">
              <TidyTooltip content="Classe de Armadura — clique para ver a conta" renderTrigger={trigger => <div {...trigger}
                className="shield pointer"
                role="button"
                tabIndex={0}
                aria-label={`Classe de Armadura: ${sheet.ac.total}`}
                onClick={() => {
                  setDetail({ title: 'Classe de Armadura', stat: sheet.ac, signedTotal: false });
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setDetail({ title: 'Classe de Armadura', stat: sheet.ac, signedTotal: false });
                  }
                }}
              >
                <span className="ac-value color-text-default">{sheet.ac.total}</span>
                <span className="ac-label font-label-medium color-text-gold">CA</span>
              </div>} />
              <div className="ability-labels flexcol">
                <span className="label font-label-medium color-text-gold">{swapAbilityScoreAndBonus ? 'Mod.' : 'Valor'}</span>
                <span className="divider" />
                <span className="label font-label-medium color-text-gold">Salv.</span>
              </div>
            </div>

            {ctx.abilities.map((ability) => (
              <TidyAbilityScore key={ability.key} ctx={ctx} ability={ability}
                swap={swapAbilityScoreAndBonus} inlineEditable={inlineEditable}
                pending={pendingScore !== null} sourceSnapshot={scoreSnapshot}
                onScoreChanged={commitAbilityScore} onOpenScoreEditor={onOpenScoreEditor} />
            ))}

            {/* Initiative & Concentration Column */}
            <div className="ability initiative flexcol aux-config">
              <div className={`initiative-score-container${Number(ctx.initiative.value) >= 10 ? ' double-digit' : ''}`}>
                <TooltipButton
                  type="button"
                  className="ability-roll-button button-borderless"
                  aria-label="Iniciativa" title="Iniciativa — clique para rolar, clique direito para ver a conta"
                  disabled={!canEdit}
                  onClick={() => {
                    actions.rollInitiative();
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    setDetail({ title: 'Iniciativa', stat: sheet.initiative, signedTotal: true });
                  }}
                >
                  <span className="ability-abbr color-text-gold">INI</span>
                  <span className="ability-label-container initiative-bonus">
                    <span className="modifier color-text-lightest">{ctx.initiative.sign}</span>
                    <span className="bonus color-text-default">{ctx.initiative.value}</span>
                  </span>
                </TooltipButton>
              </div>

              <div className="concentration flexcol aux-config">
                <div className="flexrow concentration-bonus">
                  {ctx.isConcentrating ? (
                    <TidyTooltip content={`Concentrando em ${character.concentration?.name ?? 'magia'}`} renderTrigger={trigger => <i {...trigger}
                      className="active-concentration-icon fas fa-arrow-rotate-left fa-spin fa-spin-reverse color-text-gold-emphasis" role="img" tabIndex={0} aria-label={`Concentrando em ${character.concentration?.name ?? 'magia'}`} />} />
                  ) : (
                    <i className="fas fa-head-side-brain color-text-gold" />
                  )}
                  <span className="modifier font-label-medium color-text-lightest">{ctx.concentrationSave.sign}</span>
                  <span className="value font-data-medium color-text-default">{ctx.concentrationSave.value}</span>
                </div>
                <TooltipButton
                  type="button"
                  className="unbutton concentration-roll-button"
                  disabled={!canEdit}
                  title="Rolar salvaguarda de Concentração (CON)"
                  onClick={() => {
                    actions.rollConcentration();
                  }}
                >
                  <span className="label font-label-medium color-text-gold">Concentração</span>
                </TooltipButton>
              </div>
            </div>
            </div>
          </div>
        </div>

        {/* Right side: Portrait + Death Saves Overlay + HP / Hit Dice / Exhaustion Vitals */}
        <div className="actor-vitals-container" data-tidy-sheet-part="actor-vitals-container">
          <TidyActorPortrait
            src={ctx.portraitSrc}
            name={character.name}
            shape={ctx.portraitShape}
            dead={actorIsDead}
            showDeathSaves={ctx.showDeathSaves}
            onEdit={canEdit && unlocked ? () => { void actions.choosePortrait(); } : undefined}
            onRemove={canEdit && unlocked && character.portrait ? () => { void actions.removePortrait(); } : undefined}
            onShapeChange={canEdit && unlocked ? ctx.setPortraitShape : undefined}
          >
          {ctx.showDeathSaves && (
            <div id={deathSavesId} className="death-saves-overlay" role="group" aria-label="Salvaguardas contra a morte">
              <div className="failures flexcol" data-tidy-sheet-part="death-save-failures">
                {[0, 1, 2].map((i) => {
                  const filled = character.deathSaves.failures >= i + 1;
                  return (
                    <TooltipButton
                      key={`fail-${i}`}
                      type="button"
                      aria-label="Falha na salvaguarda contra a morte"
                      title="Falha na salvaguarda contra a morte"
                      className={`button button-borderless button-icon-only${filled ? ' checked' : ''}`}
                      aria-pressed={filled}
                      disabled={!canAdjustSaves}
                      onClick={() => {
                        const next = filled ? Math.max(0, character.deathSaves.failures - 1) : Math.min(3, character.deathSaves.failures + 1);
                        void actions.setDeathSaves(character.deathSaves.successes, next);
                      }}
                    >
                      <i className="fas fa-skull" />
                    </TooltipButton>
                  );
                })}
              </div>

              {deathTray.canRoll ? <TooltipButton
                type="button"
                aria-label="Rolar salvaguarda contra a morte"
                title={deathTray.hint}
                className="death-save-roll-button button button-borderless button-icon-only"
                data-tidy-sheet-part="death-save-roller"
                onClick={() => { if (deathTray.canRoll) actions.rollDeathSave(); }}
              >
                <i className="fas fa-dice-d20" aria-hidden="true" />
              </TooltipButton> : <TidyTooltip content={deathTray.hint} renderTrigger={trigger => <span {...trigger} className="death-tray-status font-label-medium" tabIndex={0}>
                {deathTray.label}
              </span>} />}

              <div className="successes flexcol" data-tidy-sheet-part="death-save-successes">
                {[0, 1, 2].map((i) => {
                  const filled = character.deathSaves.successes >= i + 1;
                  return (
                    <TooltipButton
                      key={`succ-${i}`}
                      type="button"
                      aria-label="Sucesso na salvaguarda contra a morte"
                      title="Sucesso na salvaguarda contra a morte"
                      className={`button button-borderless button-icon-only${filled ? ' checked' : ''}`}
                      aria-pressed={filled}
                      disabled={!canAdjustSaves}
                      onClick={() => {
                        const next = filled ? Math.max(0, character.deathSaves.successes - 1) : Math.min(3, character.deathSaves.successes + 1);
                        void actions.setDeathSaves(next, character.deathSaves.failures);
                      }}
                    >
                      <i className="fas fa-heart" />
                    </TooltipButton>
                  );
                })}
              </div>
              {canResetSaves && <TooltipButton type="button" className="button button-borderless button-icon-only death-tray-reset"
                aria-label="Zerar contagem de salvaguardas contra a morte" title="Zerar contagem"
                onClick={() => { if (canResetSaves) void actions.resetDeathSaves(); }}>
                <i className="fas fa-rotate-left" aria-hidden="true" />
              </TooltipButton>}
            </div>
          )}

          </TidyActorPortrait>

          <div className="actor-vitals theme-dark">
            <CharacterHitPoints key={character.id} ctx={ctx} />

            {/* Bottom Vitals Row: Hit Dice + Exhaustion + Death Saves Toggle */}
            <div className="actor-vitals-row">
              {exhaustionBarFocused && canEdit && ctx.api.config.showExhaustionBar ? (
                <div className="exhaustion-bar flexrow">
                  {Array.from({ length: MAX_EXHAUSTION_LEVEL + 1 }, (_, i) => (
                    <TooltipButton
                      key={i}
                      type="button"
                      aria-label={`Exaustão nível ${i}`}
                      aria-pressed={i === ctx.exhaustion}
                      title={`Exaustão nível ${i}`}
                      className={`button button-borderless button-icon-only button-config${i === ctx.exhaustion ? ' active' : ''}`}
                      onClick={() => {
                        void actions.setExhaustion(i);
                        setExhaustionBarFocused(false);
                      }}
                    >
                      {i}
                    </TooltipButton>
                  ))}
                  <TooltipButton
                    type="button"
                    aria-label="Fechar barra de exaustão"
                    className="button button-borderless button-icon-only button-config"
                    onClick={() => {
                      setExhaustionBarFocused(false);
                    }}
                  >
                    <i className="fas fa-times" />
                  </TooltipButton>
                </div>
              ) : (
                <>
                  <TidyHitDice ctx={ctx} />

                  {ctx.api.config.showExhaustionBar && (canEdit || ctx.exhaustion > 0) && (
                    <div className={`exhaustion${ctx.exhaustion > 0 ? ' exhausted' : ''}`}>
                      <TooltipButton
                        type="button"
                        className="button button-borderless button-icon-only"
                        aria-label="Exaustão"
                        title={`Exaustão: nível ${ctx.exhaustion}`}
                        disabled={!canEdit}
                        onClick={() => {
                          setExhaustionBarFocused(true);
                        }}
                      >
                        <i className="fas fa-heart-pulse" />
                        <span className="value">{ctx.exhaustion}</span>
                      </TooltipButton>
                    </div>
                  )}

                  {ctx.api.config.showDeathSavesToggle && (
                    <div className={`death-saves aux-config${deathTray.dying ? ' dying' : ''}`}>
                      <TooltipButton type="button"
                        className={`button button-borderless button-icon-only button-death-saves${actorIsDead ? ' dead' : ''}`}
                        aria-expanded={ctx.showDeathSaves}
                        aria-controls={ctx.showDeathSaves ? deathSavesId : undefined}
                        aria-label={deathToggleLabel}
                        title={deathToggleLabel}
                        onClick={() => ctx.setShowDeathSaves(!ctx.showDeathSaves)}
                      >
                        <i className="fas fa-skull" aria-hidden="true" />
                      </TooltipButton>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Tabs Row */}
      <div className="tabs-row">
        <ActorSidebarToggle expanded={sidebarExpanded} onToggle={onToggleSidebar} />

        <TidyTabs tabs={tabs} selectedTabId={activeTab} extraTabs={extraTabs}
          onTabSelected={onSelectTab} onExtraTab={onExtraTab}
          showIcons={tabOrganization !== 'compact'}
          cssClass={tabOrganization === 'compact' ? 'actor-tabs compact-tabs' : 'actor-tabs'}
          label="Seções da ficha" tabContext={ctx} />
      </div>
    </header>
  );
}
