import { useState } from 'react';
import { type ProjetoRpgTidyApi, tidy5eProjetoRpgApi } from '../ProjetoRpgTidyApi';
import type { TidyActorLimitedData } from '../host-api';
import type { TidyTheme } from '../types';
import { SheetWindow } from './SheetWindow';
import { useTidySettingsStore } from '../settings/store';
import { SheetProse } from '../components/SheetProse';
import { TooltipButton } from '../tooltips/TooltipButton';

export interface TidyActorLimitedSheetProps {
  actor: TidyActorLimitedData;
  floating?: boolean;
  onClose: () => void;
  api?: ProjetoRpgTidyApi;
}

/**
 * React port of `ActorLimitedSheet.svelte` — read-only public summary shown to
 * players who have limited permission to inspect another character or NPC.
 */
export function TidyActorLimitedSheet(props: TidyActorLimitedSheetProps) {
  const { scope } = useTidySettingsStore();
  const key = JSON.stringify([scope?.campaignId, scope?.playerId, props.actor.id]);
  return <ActorLimitedSheetInstance key={key} {...props} />;
}

function ActorLimitedSheetInstance({
  actor,
  floating = false,
  onClose,
  api = tidy5eProjetoRpgApi,
}: TidyActorLimitedSheetProps) {
  const [theme, setTheme] = useState<TidyTheme>(api.config.defaultTheme);
  const [copied, setCopied] = useState(false);

  const copyName = () => {
    void navigator.clipboard?.writeText(actor.name).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    }).catch(() => {});
  };

  return (
    <SheetWindow
      floating={floating}
      sheetClass="actor limited"
      sheetId={actor.id}
      title={actor.name}
      subtitle={actor.subtitle ?? 'Visualização Limitada'}
      iconClass="fas fa-user"
      theme={theme}
      onToggleTheme={() => {
        setTheme((t) => (t === 'theme-dark' ? 'theme-light' : 'theme-dark'));
      }}
      onClose={onClose}
    >
      <header className="sheet-header flexcol theme-dark">
        <div className="sheet-header-content flexrow" style={{ padding: '0.75rem 1rem', gap: '1rem', flexDirection: 'row', alignItems: 'center' }}>
          <div
            className="actor-image round"
            style={{ width: '5rem', height: '5rem', flexShrink: 0, overflow: 'hidden', borderRadius: '8px' }}
          >
            {actor.image ? (
              <img
                src={actor.image}
                alt={actor.name}
                style={{ width: '100%', height: '100%', objectFit: 'cover' }}
              />
            ) : (
              <div className="portrait-placeholder">
                <i className="fas fa-user" />
              </div>
            )}
          </div>

          <div className="actor-details-container flexcol flex1" style={{ minWidth: 0 }}>
            <div className="actor-details-name-row flexrow" style={{ gap: '0.5rem', alignItems: 'center' }}>
              <h1 className="actor-name flex1" style={{ margin: 0 }}>
                {actor.name}
              </h1>
              <TooltipButton
                type="button"
                className="button button-borderless button-icon-only"
                aria-label="Copiar nome"
                title={copied ? 'Nome copiado' : 'Copiar nome'}
                onClick={copyName}
              >
                <i className={`fas ${copied ? 'fa-check' : 'fa-copy'}`} aria-hidden="true" />
              </TooltipButton>
            </div>
            {actor.subtitle && (
              <p className="font-label-medium color-text-gold" style={{ margin: '0.25rem 0 0' }}>
                {actor.subtitle}
              </p>
            )}
          </div>
        </div>
      </header>

      <div className="sheet-body" style={{ padding: '1rem', overflowY: 'auto' }}>
        <div className="flexcol" style={{ gap: '0.75rem' }}>
          {actor.appearance && (
            <div className="tidy5e-embedded-panel">
              <h4 className="font-title-small color-text-gold">Aparência</h4>
              <SheetProse value={actor.appearance} />
            </div>
          )}

          {actor.publicBiography !== undefined && <div className="tidy5e-embedded-panel">
            <h4 className="font-title-small color-text-gold">Biografia pública</h4>
            {actor.publicBiography.trim()
              ? <SheetProse value={actor.publicBiography} />
              : <p className="font-default-longform color-text-default" style={{ margin: 0 }}>Nenhuma informação pública disponível.</p>}
          </div>}
          {actor.sharedJournal === undefined && actor.publicBiography === undefined && <div className="tidy5e-embedded-panel">
            <h4 className="font-title-small color-text-gold">Biografia</h4>
            {actor.biography && actor.biography.trim() !== ''
              ? <SheetProse value={actor.biography} />
              : <p className="font-default-longform color-text-default" style={{ margin: 0 }}>Nenhuma informação pública disponível.</p>}
          </div>}
          {actor.sharedJournal !== undefined && <section className="tidy5e-embedded-panel">
            <h4 className="font-title-small color-text-gold">Diário compartilhado</h4>
            {actor.sharedJournal.filter((entry) => entry.visibility === 'shared').map((entry) => <article key={entry.id}>
              <h5>{entry.title}</h5>
              {entry.content.trim()
                ? <SheetProse value={entry.content} />
                : <p className="font-default-longform" style={{ margin: 0 }}>—</p>}
            </article>)}
            {!actor.sharedJournal.some((entry) => entry.visibility === 'shared') && <p>Nenhuma anotação compartilhada.</p>}
          </section>}
        </div>
      </div>
    </SheetWindow>
  );
}
