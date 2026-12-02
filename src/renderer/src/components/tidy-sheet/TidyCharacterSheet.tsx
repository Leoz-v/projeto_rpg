import { useCallback, useEffect, useMemo, useState } from 'react';
import type { CharacterSheetView, TableView } from '../../../../shared/ipc';
import '../../styles/tidy5e-bridge.css';
import { AbilityScoresEditor } from '../AbilityScoresEditor';
import { useRoller } from '../SheetRolls';
import { signed } from '../sheet-labels';
import {
  buildAbilities,
  buildSkills,
  buildSenses,
  buildSpeeds,
  buildSubtitleClasses,
  computeHitDiceSummary,
  computeHpSummary,
  createTidyActions,
  EMPTY_BIO_STUB,
  resolveCharacterPortrait,
  resolveHeaderMetadata,
  splitModifier,
} from './adapter';
import { TidyHeader } from './TidyHeader';
import { TidySidebar } from './TidySidebar';
import { ActionsTab } from './tabs/ActionsTab';
import { BiographyTab } from './tabs/BiographyTab';
import { EffectsTab } from './tabs/EffectsTab';
import { FeaturesTab } from './tabs/FeaturesTab';
import { InventoryTab } from './tabs/InventoryTab';
import { SpellbookTab } from './tabs/SpellbookTab';
import type {
  PortraitShape,
  SheetDetail,
  TidyBiographyStub,
  TidyCharacterContext,
  TidyTabId,
  TidyTheme,
} from './types';

type Load =
  | { status: 'loading' }
  | { status: 'ready'; view: CharacterSheetView }
  | { status: 'error'; message: string };

function useSheet(characterId: string, revision: string): Load {
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  useEffect(() => {
    let alive = true;
    void window.vtt.characterSheet(characterId).then((result) => {
      if (!alive) return;
      setLoad(
        result.ok
          ? { status: 'ready', view: result.value }
          : { status: 'error', message: result.error.message },
      );
    });
    return () => {
      alive = false;
    };
  }, [characterId, revision]);
  return load;
}

function readLocalSet(key: string): Set<string> {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return new Set();
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.filter((x): x is string => typeof x === 'string')) : new Set();
  } catch {
    return new Set();
  }
}

function readLocalBio(key: string): TidyBiographyStub {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return EMPTY_BIO_STUB;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return EMPTY_BIO_STUB;
    return { ...EMPTY_BIO_STUB, ...(parsed as Partial<TidyBiographyStub>) };
  } catch {
    return EMPTY_BIO_STUB;
  }
}

export function TidyCharacterSheet({
  view,
  characterId,
  onClose,
}: {
  view: TableView;
  characterId: string;
  onClose: () => void;
}) {
  const record = view.state.characters[characterId];
  const isGm = view.info.role === 'gm';
  const canEdit = record !== undefined && (isGm || record.ownerId === view.info.playerId);
  const load = useSheet(characterId, JSON.stringify(record ?? null));

  const [activeTab, setActiveTab] = useState<TidyTabId>('actions');
  const [sidebarExpanded, setSidebarExpanded] = useState(true);
  const [unlocked, setUnlocked] = useState(false);
  const [theme, setTheme] = useState<TidyTheme>('theme-dark');
  const [portraitShape, setPortraitShape] = useState<PortraitShape>('round');
  const [showDeathSaves, setShowDeathSaves] = useState(false);
  const [editingScores, setEditingScores] = useState(false);
  const [detail, setDetail] = useState<SheetDetail | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const favStorageKey = `vtt:tidy5e:favorites:${characterId}`;
  const bioStorageKey = `vtt:tidy5e:bio:${characterId}`;
  const [favorites, setFavorites] = useState<ReadonlySet<string>>(() => readLocalSet(favStorageKey));
  const [bioStub, setBioStub] = useState<TidyBiographyStub>(() => readLocalBio(bioStorageKey));

  const rolls = useRoller(characterId);
  const roller = canEdit ? rolls.roller : undefined;

  useEffect(() => {
    if (!record) onClose();
  }, [record, onClose]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        if (detail !== null) setDetail(null);
        else onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose, detail]);

  const toggleFavorite = useCallback((id: string): void => {
    setFavorites((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      try {
        window.localStorage.setItem(favStorageKey, JSON.stringify([...next]));
      } catch {
        // Ignore storage quota errors
      }
      return next;
    });
  }, [favStorageKey]);

  const setBioStubField = useCallback((field: keyof TidyBiographyStub, value: string): void => {
    setBioStub((prev) => {
      const next = { ...prev, [field]: value };
      try {
        window.localStorage.setItem(bioStorageKey, JSON.stringify(next));
      } catch {
        // Ignore storage quota errors
      }
      return next;
    });
  }, [bioStorageKey]);

  const sheetView = load.status === 'ready' ? load.view : null;
  const sheet = sheetView?.sheet ?? null;

  const ctx: TidyCharacterContext | null = useMemo(() => {
    if (!record || !sheetView || !sheet) return null;
    const hp = computeHpSummary(sheet, record);
    const hd = computeHitDiceSummary(sheet, record);
    const meta = resolveHeaderMetadata(sheetView, sheet);
    const actions = createTidyActions({
      character: record,
      sheet,
      roller,
      onError: setErrorBanner,
    });
    return {
      view,
      character: record,
      sheetView,
      sheet,
      ownerName: view.state.players[record.ownerId]?.displayName ?? 'Desconhecido',
      isGm,
      canEdit,
      unlocked,
      setUnlocked,
      theme,
      setTheme,
      portraitSrc: resolveCharacterPortrait(view, characterId),
      portraitShape,
      setPortraitShape,
      showDeathSaves: showDeathSaves || (hp.value === 0 && hp.max > 0),
      setShowDeathSaves,
      hp,
      hd,
      exhaustion: record.conditions.exhaustion,
      isConcentrating: record.concentration !== null,
      concentrationSave: splitModifier(sheet.saves.con.total),
      initiative: splitModifier(sheet.initiative.total),
      proficiencyBonus: splitModifier(sheet.proficiencyBonus),
      abilities: buildAbilities(sheet),
      skills: buildSkills(sheet),
      speeds: buildSpeeds(sheet),
      senses: buildSenses(sheet),
      classes: buildSubtitleClasses(sheet, sheetView.names),
      speciesName: meta.speciesName,
      backgroundName: meta.backgroundName,
      sizeLabel: meta.sizeLabel,
      rolls,
      roller,
      actions,
      detail,
      setDetail,
      errorBanner,
      setErrorBanner,
      favorites,
      toggleFavorite,
      bioStub,
      setBioStubField,
    };
  }, [
    record,
    sheetView,
    sheet,
    view,
    characterId,
    isGm,
    canEdit,
    unlocked,
    theme,
    portraitShape,
    showDeathSaves,
    rolls,
    roller,
    detail,
    errorBanner,
    favorites,
    toggleFavorite,
    bioStub,
    setBioStubField,
  ]);

  if (!record) return null;

  const ownerName = view.state.players[record.ownerId]?.displayName ?? 'Desconhecido';
  const showScoreEditor = canEdit && (record.baseScores === null || editingScores);

  const handleDelete = (): void => {
    if (!window.confirm(`Excluir ${record.name}? Isso não pode ser desfeito.`)) return;
    if (ctx) {
      void ctx.actions.remove();
    }
  };

  return (
    <div
      className="tidy5e-modal-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className={`tidy5e-sheet application quadrone actor character themed ${theme}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="tidy-sheet-title"
      >
        {/* Foundry ApplicationV2-style Window Header */}
        <div className="window-header">
          <div className="window-header-left">
            <i className="fas fa-scroll color-text-gold" />
            <h2 id="tidy-sheet-title" className="window-title">
              {record.name}
            </h2>
            <span className="font-default-small color-text-lighter">({ownerName})</span>
          </div>

          <div className="window-controls">
            {canEdit && (
              <button
                type="button"
                className={`header-control${unlocked ? ' active' : ''}`}
                title={unlocked ? 'Alternar para Modo Jogo (bloquear edição)' : 'Alternar para Modo Edição'}
                onClick={() => {
                  setUnlocked((u) => !u);
                }}
              >
                <i className={`fas fa-${unlocked ? 'lock-open' : 'lock'}`} />
                <span>{unlocked ? 'Edição' : 'Jogo'}</span>
              </button>
            )}

            <button
              type="button"
              className="header-control"
              title={theme === 'theme-dark' ? 'Mudar para tema claro' : 'Mudar para tema escuro'}
              onClick={() => {
                setTheme((t) => (t === 'theme-dark' ? 'theme-light' : 'theme-dark'));
              }}
            >
              <i className={`fas fa-${theme === 'theme-dark' ? 'sun' : 'moon'}`} />
            </button>

            {canEdit && (
              <button
                type="button"
                className="header-control danger"
                title="Excluir personagem"
                aria-label="Excluir personagem"
                onClick={handleDelete}
              >
                <i className="fas fa-trash" />
              </button>
            )}

            <button
              type="button"
              className="header-control"
              aria-label="Fechar ficha"
              title="Fechar ficha (Esc)"
              onClick={onClose}
            >
              <i className="fas fa-times" />
            </button>
          </div>
        </div>

        {/* Window Content */}
        <div className="window-content">
          {errorBanner && (
            <div
              className="flexrow"
              role="alert"
              style={{
                padding: '0.4rem 0.85rem',
                background: 'rgba(154, 42, 48, 0.35)',
                borderBottom: '1px solid rgba(255, 120, 120, 0.35)',
                color: '#ffd5d7',
                gap: '0.5rem',
              }}
            >
              <i className="fas fa-triangle-exclamation" />
              <span className="flex1 font-default-small">{errorBanner}</span>
              <button
                type="button"
                className="unbutton"
                aria-label="Dispensar aviso"
                onClick={() => {
                  setErrorBanner(null);
                }}
              >
                <i className="fas fa-times" />
              </button>
            </div>
          )}

          {showScoreEditor && (
            <div style={{ padding: '0.75rem 1rem', overflowY: 'auto' }}>
              <div className="tidy5e-embedded-panel">
                <AbilityScoresEditor
                  key={record.baseScores?.method ?? 'none'}
                  character={record}
                  isGm={isGm}
                  onDone={() => {
                    setEditingScores(false);
                  }}
                />
              </div>
            </div>
          )}

          {load.status === 'loading' && (
            <div style={{ padding: '1.5rem' }}>
              <p className="color-text-lighter">Calculando a ficha…</p>
            </div>
          )}

          {load.status === 'error' && (
            <div style={{ padding: '1.5rem' }}>
              <p className="error">{load.message}</p>
            </div>
          )}

          {load.status === 'ready' && load.view.sheet === null && !canEdit && (
            <div style={{ padding: '1.5rem' }}>
              <p className="color-text-lighter">Os atributos ainda não foram definidos.</p>
            </div>
          )}

          {ctx && (
            <>
              <TidyHeader
                ctx={ctx}
                activeTab={activeTab}
                onSelectTab={setActiveTab}
                sidebarExpanded={sidebarExpanded}
                onToggleSidebar={() => {
                  setSidebarExpanded((s) => !s);
                }}
                onOpenScoreEditor={() => {
                  setEditingScores(true);
                }}
              />

              <div className="sheet-body">
                <div className="main-content">
                  <TidySidebar ctx={ctx} expanded={sidebarExpanded} />

                  <div className="tidy-tab-contents">
                    {activeTab === 'actions' && <ActionsTab ctx={ctx} />}
                    {activeTab === 'inventory' && <InventoryTab ctx={ctx} />}
                    {activeTab === 'spellbook' && <SpellbookTab ctx={ctx} />}
                    {activeTab === 'features' && <FeaturesTab ctx={ctx} />}
                    {activeTab === 'effects' && <EffectsTab ctx={ctx} />}
                    {activeTab === 'biography' && <BiographyTab ctx={ctx} />}
                  </div>
                </div>
              </div>
            </>
          )}
        </div>

        {/* Stat Breakdown / Feature Description Popover */}
        {detail && (
          <aside className="tidy5e-detail-drawer" aria-label="Detalhes">
            <div className="tidy5e-detail-drawer-header">
              <h4>{detail.title}</h4>
              <button
                type="button"
                className="unbutton"
                aria-label="Fechar detalhes"
                onClick={() => {
                  setDetail(null);
                }}
              >
                <i className="fas fa-times" />
              </button>
            </div>
            {'text' in detail ? (
              <p className="font-default-longform" style={{ margin: 0, whiteSpace: 'pre-wrap' }}>
                {detail.text}
              </p>
            ) : (
              <table className="breakdown">
                <tbody>
                  {detail.stat.parts.map((part, i) => (
                    <tr key={i}>
                      <td>{part.label}</td>
                      <td>{signed(part.value)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td>Total</td>
                    <td>{detail.signedTotal ? signed(detail.stat.total) : detail.stat.total}</td>
                  </tr>
                </tfoot>
              </table>
            )}
          </aside>
        )}
      </div>
    </div>
  );
}
