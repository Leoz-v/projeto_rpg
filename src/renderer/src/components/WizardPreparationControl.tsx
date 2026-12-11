import { useState } from 'react';
import type { ClassSpellcasting } from 'rules-engine';
import type { SessionCharacter } from '../../../shared/protocol';
import { sendIntent } from '../store/table';

interface Props {
  character: SessionCharacter;
  wizard: ClassSpellcasting;
  names: Record<string, string>;
  isGm: boolean;
  inCombat: boolean;
}

export function WizardPreparationControl(props: Props) {
  const { character, wizard } = props;
  const revision = character.wizardPreparation?.revision ?? 0;
  const key = JSON.stringify([character.id, revision, wizard.spells, wizard.preparedSpells, props.isGm, props.inCombat]);
  return <PreparationEditor key={key} {...props} />;
}

function PreparationEditor({ character, wizard, names, isGm, inCombat }: Props) {
  const previous = character.wizardPreparation;
  const [draft, setDraft] = useState(() => new Set(wizard.preparedSpellIds ?? []));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const spells = [...new Set(wizard.spells)].sort((a, b) => (names[a] ?? a).localeCompare(names[b] ?? b));
  const limit = Math.min(spells.length, wizard.preparedSpells);
  const allowed = !inCombat && (!previous || previous.canChange || isGm);
  const save = async (): Promise<void> => {
    if (busy || !allowed || draft.size !== limit) return;
    setBusy(true);
    try {
      setError(await sendIntent({ kind: 'spell.prepare_wizard', data: { characterId: character.id, expectedRevision: previous?.revision ?? 0, spellIds: spells.filter(id => draft.has(id)) } }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  };
  return (
    <fieldset className="wizard-preparation">
      <legend>Preparação do Mago ({draft.size}/{limit})</legend>
      {!previous && <p className="hint">Modo legado: o grimório inteiro está habilitado até salvar a primeira preparação.</p>}
      {!allowed && <p className="hint">{inCombat ? 'Preparação indisponível em combate.' : 'Aguarde o próximo descanso longo.'}</p>}
      <p className="hint">Truques, magias concedidas e rituais do grimório seguem suas próprias regras.</p>
      {spells.map(id => (
        <label key={id} className="check">
          <input type="checkbox" checked={draft.has(id)} disabled={busy || !allowed || (!draft.has(id) && draft.size >= limit)} onChange={e => {
            const checked = e.target.checked;
            setDraft(current => {
              const next = new Set(current);
              if (checked) next.add(id); else next.delete(id);
              return next;
            });
          }} />{names[id] ?? id}
        </label>
      ))}
      {allowed && <button type="button" className="small" disabled={busy || draft.size !== limit} onClick={() => { void save(); }}>Salvar preparação</button>}
      {error && <p className="error" role="alert">{error}</p>}
    </fieldset>
  );
}
