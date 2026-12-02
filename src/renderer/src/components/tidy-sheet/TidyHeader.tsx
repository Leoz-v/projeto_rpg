import { useEffect, useRef, useState } from 'react';
import { MAX_EXHAUSTION_LEVEL } from '../../../../shared/protocol';
import type { PortraitShape, TidyCharacterContext, TidyTabId } from './types';

interface TidyHeaderProps {
  ctx: TidyCharacterContext;
  activeTab: TidyTabId;
  onSelectTab: (tab: TidyTabId) => void;
  sidebarExpanded: boolean;
  onToggleSidebar: () => void;
  onOpenScoreEditor: () => void;
}

const TABS: readonly { id: TidyTabId; label: string; icon: string }[] = [
  { id: 'actions', label: 'Ações', icon: 'fas fa-dice-d20' },
  { id: 'inventory', label: 'Inventário', icon: 'fas fa-box-open' },
  { id: 'spellbook', label: 'Magias', icon: 'fas fa-wand-sparkles' },
  { id: 'features', label: 'Características', icon: 'fas fa-star' },
  { id: 'effects', label: 'Efeitos', icon: 'fas fa-bolt' },
  { id: 'biography', label: 'Biografia', icon: 'fas fa-book-open' },
];

const PORTRAIT_SHAPES: readonly { shape: PortraitShape; label: string; icon: string }[] = [
  { shape: 'round', label: 'Redondo', icon: 'fa-circle-user' },
  { shape: 'square', label: 'Quadrado', icon: 'fa-square-user' },
  { shape: 'transparent', label: 'Transparente', icon: 'fa-user' },
  { shape: 'token', label: 'Token', icon: 'fa-circle' },
];

export function TidyHeader({
  ctx,
  activeTab,
  onSelectTab,
  sidebarExpanded,
  onToggleSidebar,
  onOpenScoreEditor,
}: TidyHeaderProps) {
  const { character, sheet, canEdit, unlocked, actions, setDetail } = ctx;

  // Name inline editing (when unlocked)
  const [nameDraft, setNameDraft] = useState(character.name);
  const [seenName, setSeenName] = useState(character.name);
  if (seenName !== character.name) {
    setSeenName(character.name);
    setNameDraft(character.name);
  }

  // HP direct/delta input
  const [hpInputFocused, setHpInputFocused] = useState(false);
  const [hpDraft, setHpDraft] = useState(String(ctx.hp.value));
  const hpInputRef = useRef<HTMLInputElement | null>(null);

  // Temp HP / Temp Max overlay bar
  const [hpOverlayOpen, setHpOverlayOpen] = useState(false);
  const [tempDraft, setTempDraft] = useState(String(ctx.hp.temp));
  const [tempMaxDraft, setTempMaxDraft] = useState('0');
  const tempInputRef = useRef<HTMLInputElement | null>(null);

  // Exhaustion bar toggle
  const [exhaustionBarFocused, setExhaustionBarFocused] = useState(false);

  const openHpInput = (): void => {
    setHpDraft(String(ctx.hp.value));
    setHpInputFocused(true);
  };

  const openHpOverlay = (): void => {
    setTempDraft(String(ctx.hp.temp));
    setHpOverlayOpen(true);
  };

  useEffect(() => {
    if (hpInputFocused) {
      hpInputRef.current?.focus();
      hpInputRef.current?.select();
    }
  }, [hpInputFocused]);

  useEffect(() => {
    if (hpOverlayOpen) {
      tempInputRef.current?.focus();
      tempInputRef.current?.select();
    }
  }, [hpOverlayOpen]);

  const commitHp = (): void => {
    setHpInputFocused(false);
    if (hpDraft.trim() !== String(ctx.hp.value)) {
      void actions.applyHpValue(hpDraft);
    }
  };

  const commitTempHp = (): void => {
    if (tempDraft.trim() !== String(ctx.hp.temp)) {
      void actions.applyTempHp(tempDraft);
    }
    setHpOverlayOpen(false);
  };

  const actorIsDead =
    character.deathSaves.dead ||
    (ctx.hp.value === 0 && ctx.hp.max > 0 && character.deathSaves.failures >= 3 && character.deathSaves.successes < 3);

  const hasHeldInspiration = character.inspiration !== null;

  return (
    <header className="sheet-header flexcol theme-dark">
      <div className="sheet-header-content flexrow">
        <div className="actor-details-container flexcol">
          {/* Context Row: Name + Rest buttons + Subtitle + Inspiration + Level/PB */}
          <div className="actor-context-row flexrow">
            <div className="flexcol flex1">
              <div className="actor-details-name-row" data-tidy-sheet-part="name-header-row">
                {unlocked && canEdit ? (
                  <input
                    type="text"
                    className="actor-name flex1 h1 uninput"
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
                  <h1 className="actor-name flex1" data-tidy-sheet-part="actor-name" title={character.name}>
                    <span>{character.name}</span>
                  </h1>
                )}

                {canEdit && (
                  <div className="sheet-header-actions flexrow" data-tidy-sheet-part="sheet-header-actions-container">
                    <button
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
                    </button>
                    <button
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
                    </button>
                  </div>
                )}
              </div>

              {/* Character Subtitle Row */}
              <div className="actor-details-subtitle-row" data-tidy-sheet-part="actor-details-row">
                <div className="actor-subtitle flexrow" data-tidy-sheet-part="subtitle-row">
                  {ctx.speeds.map((sp) => (
                    <span key={sp.key} className="speed main-speed flexrow" style={{ gap: '0.25rem' }}>
                      <button
                        type="button"
                        className="unbutton flexrow"
                        style={{ gap: '0.2rem' }}
                        title="Ver origem do deslocamento"
                        onClick={() => {
                          if (sp.stat) setDetail({ title: sp.label, stat: sp.stat, signedTotal: false });
                        }}
                      >
                        <span className="color-text-gold font-label-medium">{sp.label}</span>
                        <span className="color-text-default font-data-medium">{sp.value}</span>
                        <span className="color-text-lighter font-label-medium">{sp.units}</span>
                      </button>
                      <div className="divider-dot" />
                    </span>
                  ))}

                  {ctx.senses.map((sense) => (
                    <span key={sense.key} className="sense main-sense hide-under-600 flexrow" style={{ gap: '0.25rem' }}>
                      <span className="color-text-gold font-label-medium">{sense.label}</span>
                      <span className="color-text-default font-data-medium">{sense.value}</span>
                      <span className="color-text-lighter font-label-medium">{sense.units}</span>
                      <div className="divider-dot" />
                    </span>
                  ))}

                  {ctx.sizeLabel && (
                    <>
                      <span className="size">
                        <span className="font-label-medium color-text-gold">{ctx.sizeLabel}</span>
                      </span>
                      <div className="divider-dot" />
                    </>
                  )}

                  {ctx.speciesName && (
                    <>
                      <span className="species hide-under-600">
                        <span className="font-label-medium color-text-gold">{ctx.speciesName}</span>
                      </span>
                      <div className="divider-dot hide-under-600" />
                    </>
                  )}

                  {ctx.backgroundName && (
                    <>
                      <span className="species hide-under-700">
                        <span className="font-label-medium color-text-gold">{ctx.backgroundName}</span>
                      </span>
                      <div className="divider-dot hide-under-700" />
                    </>
                  )}

                  {ctx.classes.map((entry, i) => (
                    <span key={entry.classId} className="class flexrow" style={{ gap: '0.25rem' }}>
                      <span className="color-text-gold font-label-medium">
                        {entry.name}
                        {entry.subclassName ? ` (${entry.subclassName})` : ''}
                      </span>
                      <span className="color-text-default font-data-medium">{entry.levels}</span>
                      {entry.spellcasting && (
                        <>
                          <span className="color-text-lighter font-label-medium dc">
                            {entry.spellcasting.ability} CD
                          </span>
                          <span className="color-text-default font-data-medium">{entry.spellcasting.dc}</span>
                        </>
                      )}
                      {i < ctx.classes.length - 1 && <div className="divider-dot" />}
                    </span>
                  ))}
                </div>
              </div>
            </div>

            {/* Inspiration + Level / Proficiency Bonus */}
            <div className="level-container flex0 flexrow">
              <div
                className={`inspiration-badge theme-dark ${hasHeldInspiration ? 'stacked' : 'single'}`}
                data-tidy-sheet-part="inspiration-tracker-container"
              >
                {/* TODO(projeto_rpg): Heroic Inspiration toggle is not yet in SessionCharacter;
                    currently reflects held Bardic Inspiration dice when present. */}
                <button
                  type="button"
                  className={`inspiration button button-borderless button-icon-only single${hasHeldInspiration ? ' inspired' : ''}`}
                  aria-label="Inspiração"
                  title={
                    character.inspiration
                      ? `${character.inspiration.name} (${character.inspiration.dice}) — de ${character.inspiration.giverName}`
                      : 'Inspiração Heroica (TODO: ainda não implementado no protocolo)'
                  }
                  onClick={() => {
                    if (character.inspiration) {
                      setDetail({
                        title: character.inspiration.name,
                        text: `Dado guardado: ${character.inspiration.dice} (concedido por ${character.inspiration.giverName}). Use-o na aba de Ações ou após uma rolagem.`,
                      });
                    } else {
                      ctx.setErrorBanner('Inspiração Heroica (toggle simples) ainda não está no protocolo — dados de Inspiração Bárdica aparecem aqui quando recebidos.');
                    }
                  }}
                >
                  {hasHeldInspiration && (
                    <span className="inspiration-level theme-dark">
                      <span className="level font-data-small color-text-inverse">{character.inspiration?.dice}</span>
                    </span>
                  )}
                </button>
              </div>

              <div className="level-block">
                <span className="level bonus font-data-xlarge color-text-default" title="Nível do personagem">
                  {sheet.level}
                </span>
                <div className="proficiency-bonus flexrow" title="Bônus de Proficiência">
                  <span className="label font-label-medium color-text-gold">BP</span>
                  <span className="modifier font-label-medium color-text-lightest">{ctx.proficiencyBonus.sign}</span>
                  <span className="value font-data-medium color-text-default">{ctx.proficiencyBonus.value}</span>
                </div>
              </div>
            </div>
          </div>

          {/* Abilities Row: AC Shield + 6 Ability Badges + Initiative & Concentration */}
          <div className="abilities-container">
            <div className="abilities-container-inner">
            <div className="ac-container flexcol aux-config">
              <div
                className="shield pointer"
                role="button"
                tabIndex={0}
                title="Classe de Armadura — clique para ver a conta"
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
              </div>
              <div className="ability-labels flexcol">
                <span className="label font-label-medium color-text-gold">Valor</span>
                <span className="divider" />
                <span className="label font-label-medium color-text-gold">Salv.</span>
              </div>
            </div>

            {ctx.abilities.map((ability) => (
              <div
                key={ability.key}
                className={`ability aux-config ${ability.key}${ability.saveProficient ? ' has-proficiency' : ''}`}
                data-tidy-sheet-part="ability-container"
              >
                <div
                  className={`ability-bonus-container${ability.saveProficient ? ' proficient' : ''}`}
                  data-tidy-sheet-part="ability-mod-container"
                >
                  <button
                    type="button"
                    className="button-borderless ability-roll-button"
                    data-tidy-sheet-part="ability-roller"
                    title={`Rolar teste de ${ability.label} (clique direito para ver a conta)`}
                    disabled={!canEdit}
                    onClick={() => {
                      actions.rollAbility(ability.key);
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      setDetail({ title: ability.label, stat: ability.stat, signedTotal: false });
                    }}
                  >
                    <span className="ability-abbr color-text-gold">{ability.abbr}</span>
                    <span className="ability-label-container">
                      <span className="modifier font-label-xlarge color-text-lightest" data-tidy-sheet-part="ability-mod">
                        {ability.mod.sign}
                      </span>
                      <span className="value bonus font-data-xlarge color-text-default" data-tidy-sheet-part="ability-value">
                        {ability.mod.value}
                      </span>
                    </span>
                  </button>
                </div>

                <div className="ability-score-container">
                  <button
                    type="button"
                    className="ability-score unbutton"
                    title={unlocked ? `Editar atributos (${ability.label}: ${ability.score})` : `${ability.label}: ${ability.score} — clique para ver a conta`}
                    data-tidy-sheet-part="ability-score"
                    onClick={() => {
                      if (unlocked && canEdit) {
                        onOpenScoreEditor();
                      } else {
                        setDetail({ title: ability.label, stat: ability.stat, signedTotal: false });
                      }
                    }}
                  >
                    <span className="font-title-small color-text-default">{ability.score}</span>
                    {ability.saveProficient && (
                      <span className={`ability-proficiency-indicator${unlocked ? ' config-button-visible' : ''}`} />
                    )}
                  </button>
                  {canEdit && (
                    <button
                      type="button"
                      aria-label={`Editar atributos (${ability.label})`}
                      title="Abrir editor de atributos base"
                      className={`button button-borderless button-icon-only button-config aux-config-target${unlocked ? '' : ' hidden'}`}
                      onClick={onOpenScoreEditor}
                    >
                      <i className="fas fa-cog" />
                    </button>
                  )}
                </div>

                <div className="ability-save-container">
                  <button
                    type="button"
                    aria-label={`Rolar salvaguarda de ${ability.label}`}
                    title={`Rolar salvaguarda de ${ability.label} (clique direito para ver a conta)`}
                    className="button-borderless ability-save flexrow saving-throw"
                    data-tidy-sheet-part="ability-save-roller"
                    disabled={!canEdit}
                    onClick={() => {
                      actions.rollSave(ability.key);
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      setDetail({ title: `Salvaguarda de ${ability.label}`, stat: ability.saveStat, signedTotal: true });
                    }}
                  >
                    <span className="modifier font-label-medium color-text-lightest">{ability.save.sign}</span>
                    <span className="value save font-data-medium color-text-default">{ability.save.value}</span>
                    <span className="icon">
                      <i className="fas fa-shield-heart" />
                    </span>
                  </button>
                </div>
              </div>
            ))}

            {/* Initiative & Concentration Column */}
            <div className="ability initiative flexcol aux-config">
              <div className="initiative-score-container" title="Iniciativa — clique para rolar, clique direito para ver a conta">
                <button
                  type="button"
                  className="ability-roll-button button-borderless"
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
                </button>
              </div>

              <div className="concentration flexcol aux-config">
                <div className="flexrow concentration-bonus">
                  {ctx.isConcentrating ? (
                    <i
                      className="active-concentration-icon fas fa-arrow-rotate-left fa-spin fa-spin-reverse color-text-gold-emphasis"
                      title={`Concentrando em ${character.concentration?.name ?? 'magia'}`}
                    />
                  ) : (
                    <i className="fas fa-head-side-brain color-text-gold" />
                  )}
                  <span className="modifier font-label-medium color-text-lightest">{ctx.concentrationSave.sign}</span>
                  <span className="value font-data-medium color-text-default">{ctx.concentrationSave.value}</span>
                </div>
                <button
                  type="button"
                  className="unbutton concentration-roll-button"
                  disabled={!canEdit}
                  title="Rolar salvaguarda de Concentração (CON)"
                  onClick={() => {
                    actions.rollConcentration();
                  }}
                >
                  <span className="label font-label-medium color-text-gold">Conc.</span>
                </button>
              </div>
            </div>
            </div>
          </div>
        </div>

        {/* Right side: Portrait + Death Saves Overlay + HP / Hit Dice / Exhaustion Vitals */}
        <div className="actor-vitals-container">
          <div
            className={`actor-image ${ctx.portraitShape}${ctx.showDeathSaves ? ' death-saves-open' : ''}${actorIsDead ? ' dead' : ''}`}
            style={{ position: 'relative' }}
          >
            {ctx.portraitSrc ? (
              <img
                src={ctx.portraitSrc}
                alt={character.name}
                className={`pointer${actorIsDead ? ' dead' : ''}`}
              />
            ) : (
              <div className="portrait-placeholder" title="Retrato do personagem (vinculado à imagem do token no mapa)">
                <i className="fas fa-user-shield" />
              </div>
            )}
            {actorIsDead && <div className="dead-overlay" />}
          </div>

          {ctx.showDeathSaves && (
            <div className="death-saves-overlay">
              <div className="failures flexcol" data-tidy-sheet-part="death-save-failures">
                {[0, 1, 2].map((i) => {
                  const filled = character.deathSaves.failures >= i + 1;
                  return (
                    <button
                      key={`fail-${i}`}
                      type="button"
                      aria-label="Falha na salvaguarda contra a morte"
                      title="Falha na salvaguarda contra a morte"
                      className={`button button-borderless button-icon-only${filled ? ' checked' : ''}`}
                      disabled={!ctx.isGm}
                      onClick={() => {
                        const next = filled ? character.deathSaves.failures - 1 : character.deathSaves.failures + 1;
                        void actions.setDeathSaves(character.deathSaves.successes, next);
                      }}
                    >
                      <i className="fas fa-skull" />
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                aria-label="Rolar salvaguarda contra a morte"
                title="Rolar salvaguarda contra a morte (clique direito para zerar, se mestre)"
                className="death-save-roll-button button button-borderless button-icon-only"
                disabled={!canEdit}
                onClick={() => {
                  actions.rollDeathSave();
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  if (ctx.isGm) void actions.resetDeathSaves();
                }}
              >
                <i className="fas fa-dice-d20" />
              </button>

              <div className="successes flexcol" data-tidy-sheet-part="death-save-successes">
                {[0, 1, 2].map((i) => {
                  const filled = character.deathSaves.successes >= i + 1;
                  return (
                    <button
                      key={`succ-${i}`}
                      type="button"
                      aria-label="Sucesso na salvaguarda contra a morte"
                      title="Sucesso na salvaguarda contra a morte"
                      className={`button button-borderless button-icon-only${filled ? ' checked' : ''}`}
                      disabled={!ctx.isGm}
                      onClick={() => {
                        const next = filled ? character.deathSaves.successes - 1 : character.deathSaves.successes + 1;
                        void actions.setDeathSaves(next, character.deathSaves.failures);
                      }}
                    >
                      <i className="fas fa-heart" />
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {unlocked && (
            <div className="portrait-shape-config">
              <button
                type="button"
                className="button button-borderless button-icon-only button-config"
                title="Formato do retrato"
                aria-label="Formato do retrato"
              >
                <i className="fas fa-gear" />
              </button>
              <div className="portrait-shape-options" role="group">
                {PORTRAIT_SHAPES.map(({ shape, label, icon }) => (
                  <button
                    key={shape}
                    type="button"
                    className={`button button-borderless button-icon-only button-config${shape === ctx.portraitShape ? ' active' : ''}`}
                    aria-pressed={shape === ctx.portraitShape}
                    aria-label={label}
                    title={label}
                    onClick={() => {
                      ctx.setPortraitShape(shape);
                    }}
                  >
                    <i className={`fas ${icon}`} />
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="actor-vitals theme-dark">
            {/* HP Bar Row */}
            <div className="hp-row flexrow aux-config">
              <div
                className="meter progress hit-points"
                style={{ '--bar-percentage': `${ctx.hp.pct}%` } as React.CSSProperties}
              >
                {!hpInputFocused ? (
                  <button
                    type="button"
                    className="label pointer"
                    disabled={!canEdit}
                    title="Clique para alterar PV (ex.: -5, +10 ou valor exato). Clique direito para PV temporários."
                    onClick={openHpInput}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      if (canEdit) openHpOverlay();
                    }}
                  >
                    <div className="value" aria-label="PV atuais">
                      {ctx.hp.value}
                    </div>
                    <div className="separator">/</div>
                    <div className="max" aria-label="PV máximos">
                      {ctx.hp.max}
                    </div>
                  </button>
                ) : (
                  <input
                    ref={hpInputRef}
                    type="text"
                    className="hp-input uninput"
                    aria-label="Alterar pontos de vida (aceita +N, -N ou valor)"
                    value={hpDraft}
                    onChange={(e) => {
                      setHpDraft(e.target.value);
                    }}
                    onBlur={commitHp}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        commitHp();
                      } else if (e.key === 'Escape') {
                        e.preventDefault();
                        setHpDraft(String(ctx.hp.value));
                        setHpInputFocused(false);
                      }
                    }}
                  />
                )}
              </div>

              {!unlocked && (
                ctx.hp.temp > 0 ? (
                  <button
                    type="button"
                    className="temp-hp label pointer unbutton"
                    title="PV temporários — clique para editar"
                    disabled={!canEdit}
                    onClick={openHpOverlay}
                  >
                    <span className="modifier font-label-large color-text-lighter">+</span>
                    <span className="value font-data-large color-text-default">{ctx.hp.temp}</span>
                  </button>
                ) : canEdit ? (
                  <button
                    type="button"
                    aria-label="PV temporários"
                    title="Definir PV temporários"
                    className="button button-borderless button-icon-only temp-hp"
                    onClick={openHpOverlay}
                  >
                    <i className="fas fa-hand-holding-heart" />
                  </button>
                ) : null
              )}

              {hpOverlayOpen && (
                <div className="hp-overlay-bar flexrow">
                  <span className="font-label-medium color-text-gold">Max</span>
                  <input
                    type="text"
                    className="hp-temp-input uninput"
                    aria-label="PV máximo temporário (stub)"
                    title="TODO: Temp Max ainda não suportado no protocolo"
                    value={tempMaxDraft}
                    onChange={(e) => {
                      setTempMaxDraft(e.target.value);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void actions.applyTempMaxStub();
                        setHpOverlayOpen(false);
                      } else if (e.key === 'Escape') {
                        setHpOverlayOpen(false);
                      }
                    }}
                  />
                  <span className="font-label-medium color-text-gold">Temp</span>
                  <input
                    ref={tempInputRef}
                    type="text"
                    className="hp-temp-input uninput"
                    aria-label="PV temporários"
                    value={tempDraft}
                    onChange={(e) => {
                      setTempDraft(e.target.value);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        commitTempHp();
                      } else if (e.key === 'Escape') {
                        setHpOverlayOpen(false);
                      }
                    }}
                  />
                  <button
                    type="button"
                    aria-label="Aplicar PV temporários"
                    title="Aplicar"
                    className="button-borderless button-icon-only"
                    onClick={commitTempHp}
                  >
                    <i className="fas fa-check" />
                  </button>
                  <button
                    type="button"
                    aria-label="Fechar"
                    className="button-borderless button-icon-only"
                    onClick={() => {
                      setHpOverlayOpen(false);
                    }}
                  >
                    <i className="fas fa-times" />
                  </button>
                </div>
              )}
            </div>

            {/* Bottom Vitals Row: Hit Dice + Exhaustion + Death Saves Toggle */}
            <div className="actor-vitals-row">
              {exhaustionBarFocused ? (
                <div className="exhaustion-bar flexrow">
                  {Array.from({ length: MAX_EXHAUSTION_LEVEL + 1 }, (_, i) => (
                    <button
                      key={i}
                      type="button"
                      aria-label={`Exaustão nível ${i}`}
                      title={`Exaustão nível ${i}`}
                      className={`button button-borderless button-icon-only button-config${i === ctx.exhaustion ? ' active' : ''}`}
                      onClick={() => {
                        void actions.setExhaustion(i);
                        setExhaustionBarFocused(false);
                      }}
                    >
                      {i}
                    </button>
                  ))}
                  <button
                    type="button"
                    aria-label="Fechar barra de exaustão"
                    className="button button-borderless button-icon-only button-config"
                    onClick={() => {
                      setExhaustionBarFocused(false);
                    }}
                  >
                    <i className="fas fa-times" />
                  </button>
                </div>
              ) : (
                <>
                  <div className="hd-row-container aux-config">
                    <button
                      type="button"
                      className="unbutton hd-row aux-config-target"
                      title="Dados de Vida — clique para ver a conta de PV máximos"
                      onClick={() => {
                        setDetail({ title: 'Pontos de Vida máximos', stat: sheet.hpMax, signedTotal: false });
                      }}
                    >
                      <div
                        className="meter progress hit-die view-only"
                        style={{ '--bar-percentage': `${ctx.hd.pct}%` } as React.CSSProperties}
                      >
                        <span className="label">
                          <div className="value">{ctx.hd.current}</div>
                          <div className="separator color-text-gold">/</div>
                          <div className="max">{ctx.hd.max}</div>
                          <div className="hd-label">DV</div>
                        </span>
                      </div>
                    </button>
                  </div>

                  {(canEdit || ctx.exhaustion > 0) && (
                    <div className={`exhaustion${ctx.exhaustion > 0 ? ' exhausted' : ''}`}>
                      <button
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
                      </button>
                    </div>
                  )}

                  {(canEdit || unlocked) && (
                    <div className={`death-saves aux-config${ctx.showDeathSaves ? ' dying' : ''}`}>
                      <button
                        type="button"
                        className={`button button-borderless button-icon-only button-death-saves${actorIsDead ? ' dead' : ''}`}
                        aria-label={ctx.showDeathSaves ? 'Ocultar salvaguardas contra a morte' : 'Mostrar salvaguardas contra a morte'}
                        title="Alternar salvaguardas contra a morte no retrato"
                        onClick={() => {
                          ctx.setShowDeathSaves(!ctx.showDeathSaves);
                        }}
                      >
                        <i className="fas fa-skull" />
                      </button>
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
        <button
          type="button"
          className="sidebar-toggle button button-borderless"
          title={sidebarExpanded ? 'Recolher barra lateral' : 'Expandir barra lateral'}
          aria-label={sidebarExpanded ? 'Recolher barra lateral' : 'Expandir barra lateral'}
          onClick={onToggleSidebar}
        >
          {sidebarExpanded ? (
            <>
              <i className="fa-solid fa-caret-left" />
              <i className="fa-solid fa-sidebar-flip" />
            </>
          ) : (
            <>
              <i className="fa-solid fa-sidebar" />
              <i className="fa-solid fa-caret-right" />
            </>
          )}
        </button>

        <nav className="tidy-tabs actor-tabs" role="tablist" aria-label="Seções da ficha">
          {TABS.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                className={`item${active ? ' active' : ''}`}
                data-tab={tab.id}
                onClick={() => {
                  onSelectTab(tab.id);
                }}
              >
                <i className={tab.icon} />
                <span className="tab-title">{tab.label}</span>
              </button>
            );
          })}
        </nav>
      </div>
    </header>
  );
}
