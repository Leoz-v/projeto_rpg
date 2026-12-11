import { useEffect, useRef, useState } from 'react';
import { ABILITIES, type Ability } from 'rules-engine/schemas';
import type { SpellCatalogEntry } from '../../../shared/ipc';
import { getTableViewerRole } from '../store/table';
import { ABILITY_LABEL } from './sheet-labels';

function searchable(value: string): string {
  return value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase('pt-BR').trim();
}

export function SpellCatalogPanel({ characterId, level, allowGrant, onDone }: {
  characterId: string;
  level: number;
  allowGrant: boolean;
  onDone: () => void;
}) {
  const [entries, setEntries] = useState<SpellCatalogEntry[]>();
  const [query, setQuery] = useState('');
  const [spellId, setSpellId] = useState('');
  const [ability, setAbility] = useState<Ability | ''>('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);

  useEffect(() => {
    let live = true;
    void window.vtt.spellCatalog(level).then(result => {
      if (!live) return;
      if (result.ok) setEntries(result.value);
      else setError(result.error.message);
    }).catch((cause: unknown) => {
      if (live) setError(cause instanceof Error ? cause.message : String(cause));
    });
    return () => { live = false; };
  }, [level]);

  const results = entries?.filter(entry => searchable(entry.name).includes(searchable(query))) ?? [];
  const spell = results.find(entry => entry.id === spellId);
  const grant = async () => {
    if (pending.current || !allowGrant || getTableViewerRole() !== 'gm' || !spell || !ability || spell.level !== level) return;
    pending.current = true;
    setBusy(true);
    setError(null);
    try {
      const result = await window.vtt.sendIntent({
        kind: 'adjustment.add',
        data: {
          characterId,
          name: 'Compêndio: ' + spell.name.slice(0, 87),
          effects: [{ type: 'grant_spell', spellId: spell.id, ability, uses: level === 0 ? 'at_will' : 'slot' }],
        },
      });
      if (!result.ok) setError(result.error.message);
      else if (result.value.status === 'rejected') setError(result.value.message);
      else if (result.value.status === 'pending_gm') setError('Ação pendente de aprovação do mestre.');
      else onDone();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };

  return <section className="spell-catalog-panel stack">
    <label>Buscar magia<input value={query} onChange={event => { setQuery(event.target.value); setSpellId(''); }} disabled={busy} /></label>
    {!entries && !error && <p role="status">Carregando compêndio…</p>}
    {entries && !results.length && <p role="status">Nenhuma magia encontrada neste círculo.</p>}
    <ul className="spell-catalog-results unlist" aria-label="Magias do compêndio">
      {results.map(entry => <li key={entry.id}><button type="button" className="button button-borderless"
        aria-pressed={spell?.id === entry.id} onClick={() => { setSpellId(entry.id); setError(null); }} disabled={busy}>{entry.name}</button></li>)}
    </ul>
    {spell && <div className="spell-catalog-description">
      <strong>{spell.name}</strong>
      <p>{spell.castingTime} · {spell.range}</p>
      <p className="spell-text">{spell.description}</p>
    </div>}
    {allowGrant && <div className="stack">
      <p className="hint">{level === 0 ? 'Truque concedido à vontade.' : 'A magia concedida usa espaços e não conta no limite de preparo.'}</p>
      <label>Atributo de conjuração
        <select value={ability} onChange={event => { setAbility(ABILITIES.find(value => value === event.target.value) ?? ''); }} disabled={busy}>
          <option value="">Escolher atributo…</option>
          {ABILITIES.map(value => <option key={value} value={value}>{ABILITY_LABEL[value].long}</option>)}
        </select>
      </label>
      <button type="button" className="button button-primary" disabled={busy || !spell || !ability} onClick={() => { void grant(); }}>Conceder magia</button>
    </div>}
    {error && <p role="alert" className="error">{error}</p>}
  </section>;
}
