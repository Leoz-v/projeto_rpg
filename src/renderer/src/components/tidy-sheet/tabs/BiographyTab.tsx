import { useState } from 'react';
import type { TidyBiographyStub, TidyCharacterContext } from '../types';

const BIO_FIELDS: readonly { field: keyof TidyBiographyStub; label: string }[] = [
  { field: 'alignment', label: 'Alinhamento' },
  { field: 'gender', label: 'Gênero' },
  { field: 'age', label: 'Idade' },
  { field: 'height', label: 'Altura' },
  { field: 'weight', label: 'Peso' },
  { field: 'eyes', label: 'Olhos' },
  { field: 'skin', label: 'Pele' },
  { field: 'hair', label: 'Cabelo' },
  { field: 'faith', label: 'Fé' },
];

const PERSONALITY_ENTRIES: readonly {
  field: keyof TidyBiographyStub;
  icon: string;
  label: string;
}[] = [
  { field: 'trait', icon: 'fa-puzzle-piece', label: 'Traços de Personalidade' },
  { field: 'ideal', icon: 'fa-seedling', label: 'Ideais' },
  { field: 'bond', icon: 'fa-link', label: 'Vínculos' },
  { field: 'flaw', icon: 'fa-heart-crack', label: 'Defeitos' },
];

const DESCRIPTION_ENTRIES: readonly {
  field: keyof TidyBiographyStub;
  icon: string;
  label: string;
}[] = [
  { field: 'appearance', icon: 'fa-image-portrait', label: 'Aparência' },
  { field: 'biography', icon: 'fa-book-user', label: 'Biografia' },
];

/**
 * STUB: Tidy 5e Quadrone Biography tab layout.
 * TODO(projeto_rpg): Add biography & personality fields to SessionCharacter and
 * a `character.biography` intent so edits sync with the Host and persist in SQLite.
 */
export function BiographyTab({ ctx }: { ctx: TidyCharacterContext }) {
  const { bioStub, setBioStubField, unlocked, setUnlocked, canEdit } = ctx;
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());

  const toggle = (key: string): void => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const renderSection = (entry: { field: keyof TidyBiographyStub; icon: string; label: string }) => {
    const isExpanded = !collapsed.has(entry.field);
    const value = bioStub[entry.field];
    return (
      <article key={entry.field} className="biography-editor-container collapsible-editor">
        <div className="biography-editor-title">
          <h3 className="font-title-small flexrow">
            <button
              type="button"
              className="title unbutton flexrow flex1"
              style={{ gap: '0.4rem', alignItems: 'center' }}
              onClick={() => {
                toggle(entry.field);
              }}
            >
              <i className={`fa-solid ${entry.icon} flexshrink`} />
              <span className="flex1">{entry.label}</span>
              <i className={`fas fa-angle-right fa-fw expand-indicator${isExpanded ? ' expanded' : ''}`} />
            </button>
          </h3>
        </div>
        {isExpanded && (
          <div className="editor" style={{ paddingTop: '0.35rem' }}>
            {unlocked && canEdit ? (
              <textarea
                rows={3}
                className="flex1"
                style={{
                  width: '100%',
                  resize: 'vertical',
                  background: 'rgba(0,0,0,0.2)',
                  color: 'var(--t5e-color-text-default)',
                  border: '1px solid rgba(159, 146, 117, 0.35)',
                  borderRadius: '4px',
                  padding: '0.4rem 0.5rem',
                  fontFamily: 'var(--t5e-font-family-longform)',
                }}
                placeholder={`Escrever ${entry.label.toLowerCase()}…`}
                value={value}
                onChange={(e) => {
                  setBioStubField(entry.field, e.target.value);
                }}
              />
            ) : (
              <div className="user-select-text font-default-longform color-text-lighter">
                {value !== '' ? value : '—'}
              </div>
            )}
          </div>
        )}
      </article>
    );
  };

  return (
    <div className="tidy-tab active" data-tab="biography">
      <div className="tab-content">
        <div className="tidy5e-stub-banner">
          <i className="fas fa-flask" />
          <span>
            <strong>STUB (local):</strong> Campos de biografia e personalidade ainda não existem no protocolo do servidor; as alterações aqui ficam salvas localmente neste navegador até o suporte ser adicionado.
          </span>
        </div>

        <div className="tidy-tab-column flexcol" style={{ gap: '0.75rem', marginBottom: '0.75rem' }}>
          {DESCRIPTION_ENTRIES.map(renderSection)}
        </div>

        <div className="tidy-tab-row flexrow" style={{ gap: '1rem', alignItems: 'flex-start' }}>
          <div className="tidy-tab-column flexcol flex1" style={{ gap: '0.75rem' }}>
            {PERSONALITY_ENTRIES.map(renderSection)}
          </div>

          <div className="tidy-tab-column flexcol flex1">
            <div className="biography-editor-title title-underlined">
              <h3 className="font-title-small flexrow" style={{ gap: '0.4rem' }}>
                <i className="fa-solid fa-address-card flexshrink" />
                <span className="flex1">Características Físicas</span>
              </h3>
            </div>
            <ul className="biography-entries unlist">
              {BIO_FIELDS.map(({ field, label }) => (
                <li key={field} className="form-group flexrow" style={{ gap: '0.5rem', marginBottom: '0.35rem' }}>
                  <label className="biography-entry-label" htmlFor={`bio-${field}`} style={{ width: '6.5rem' }}>
                    {label}
                  </label>
                  <div className="form-fields flex1">
                    <input
                      id={`bio-${field}`}
                      type="text"
                      className="biography-entry-value"
                      style={{ width: '100%' }}
                      disabled={!unlocked || !canEdit}
                      value={bioStub[field]}
                      onChange={(e) => {
                        setBioStubField(field, e.target.value);
                      }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </div>

        {canEdit && !unlocked && (
          <div className="sheet-footer flexrow biography-footer" style={{ marginTop: '0.75rem' }}>
            <div className="footer-content-right flexrow">
              <button
                type="button"
                className="button button-primary button-small"
                onClick={() => {
                  setUnlocked(true);
                }}
              >
                <i className="fas fa-feather" /> Modo Edição
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
