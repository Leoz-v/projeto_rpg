import { useState } from 'react';
import { type ProjetoRpgTidyApi, tidy5eProjetoRpgApi } from '../ProjetoRpgTidyApi';
import type { TidyActorLimitedData } from '../host-api';
import type { TidyTheme } from '../types';
import { SheetWindow } from './SheetWindow';
import { useTidySettingsStore } from '../settings/store';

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
      <div className="sheet-body" style={{ padding: '1rem', overflowY: 'auto' }}>
        <div className="flexrow" style={{ gap: '1.25rem', alignItems: 'flex-start' }}>
          <div
            className="actor-image round"
            style={{ width: '9rem', height: '9rem', flexShrink: 0, overflow: 'hidden', borderRadius: '8px' }}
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

          <div className="flexcol flex1" style={{ gap: '0.75rem' }}>
            <div>
              <h1 className="actor-name" style={{ margin: 0 }}>
                {actor.name}
              </h1>
              {actor.subtitle && (
                <p className="font-label-medium color-text-gold" style={{ margin: '0.25rem 0 0' }}>
                  {actor.subtitle}
                </p>
              )}
            </div>

            {actor.appearance && (
              <div className="tidy5e-embedded-panel">
                <h4 className="font-title-small color-text-gold">Aparência</h4>
                <p className="font-default-longform color-text-default" style={{ margin: 0, whiteSpace: 'pre-wrap' }}>
                  {actor.appearance}
                </p>
              </div>
            )}

            {actor.publicBiography !== undefined && <div className="tidy5e-embedded-panel">
              <h4 className="font-title-small color-text-gold">Biografia pública</h4>
              <p className="font-default-longform color-text-default" style={{ margin: 0, whiteSpace: 'pre-wrap' }}>
                {actor.publicBiography.trim() || 'Nenhuma informação pública disponível.'}
              </p>
            </div>}
            {actor.sharedJournal === undefined && actor.publicBiography === undefined && <div className="tidy5e-embedded-panel">
              <h4 className="font-title-small color-text-gold">Biografia</h4>
              <p className="font-default-longform color-text-default" style={{ margin: 0, whiteSpace: 'pre-wrap' }}>
                {actor.biography && actor.biography.trim() !== ''
                  ? actor.biography
                  : 'Nenhuma informação pública disponível.'}
              </p>
            </div>}
            {actor.sharedJournal !== undefined && <section className="tidy5e-embedded-panel">
              <h4 className="font-title-small color-text-gold">Diário compartilhado</h4>
              {actor.sharedJournal.filter((entry) => entry.visibility === 'shared').map((entry) => <article key={entry.id}>
                <h5>{entry.title}</h5>
                <p className="font-default-longform" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{entry.content || '—'}</p>
              </article>)}
              {!actor.sharedJournal.some((entry) => entry.visibility === 'shared') && <p>Nenhuma anotação compartilhada.</p>}
            </section>}
          </div>
        </div>
      </div>
    </SheetWindow>
  );
}
