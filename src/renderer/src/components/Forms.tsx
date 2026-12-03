import { type ReactNode, useEffect, useState } from 'react';
import type { DerivedSheet } from 'rules-engine';
import { availableUses } from 'rules-engine/resources';
import type { MonsterAction, MonsterSummary } from '../../../shared/ipc';
import type { ChatEntry, SessionCharacter, SessionState } from '../../../shared/protocol';
import { sendIntent } from '../store/table';
import type { ChatViewer } from './Chat';
import { DAMAGE_LABEL, signed } from './sheet-labels';

/**
 * Formas dos personagens (nota 0121): o Wild Shape com as formas conhecidas,
 * os ataques do bloco na forma, deixar a forma e o Shapechange na entrada da
 * magia. O Host confere e aplica; a ficha calcula a forma por cima.
 */

/** Wild Shape e a forma ativa, na ficha. Sem formas conhecidas nem forma ativa, nada. */
export function FormControl({ character, sheet, state }: { character: SessionCharacter; sheet: DerivedSheet; state: SessionState }) {
  const [monsterId, setMonsterId] = useState('');
  const [keepItems, setKeepItems] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { form } = character;
  if (!form && sheet.knownForms.length === 0) return null;
  const resource = sheet.resources.find((r) => r.id === 'wild_shape');
  const left = resource ? availableUses(resource.max, character.resourcesSpent, resource.id) : 0;
  const run = (intent: Parameters<typeof sendIntent>[0]): void => {
    void sendIntent(intent).then(setError);
  };
  return (
    <section className="feature-uses" aria-label="Forma">
      <h3>Forma</h3>
      {form ? (
        <>
          <p>
            <strong>{form.name}</strong> <span className="hint">({form.sourceName}{form.keepItems ? ', com os itens' : ''}{form.spells ? '' : ', sem magias'})</span>{' '}
            <button type="button" className="link" onClick={() => { run({ kind: 'form.end', data: { characterId: character.id } }); }}>
              deixar a forma
            </button>
          </p>
          <FormAttacks character={character} monsterId={form.monsterId} state={state} onError={setError} />
        </>
      ) : null}
      {sheet.knownForms.length > 0 && (
        <div className="row">
          <select aria-label="Forma conhecida" value={monsterId} onChange={(e) => { setMonsterId(e.target.value); }}>
            <option value="">forma de Fera…</option>
            {sheet.knownForms.map((f) => (
              <option key={f.monsterId} value={f.monsterId}>
                {f.name}
              </option>
            ))}
          </select>
          <label className="check">
            <input type="checkbox" checked={keepItems} onChange={(e) => { setKeepItems(e.target.checked); }} />
            manter os itens
          </label>
          <button
            type="button"
            className="secondary small"
            disabled={monsterId === '' || left < 1}
            onClick={() => { run({ kind: 'form.start', data: { characterId: character.id, monsterId, source: { featureId: 'wild_shape' }, keepItems } }); }}
          >
            Wild Shape ({left}/{resource?.max ?? 0})
          </button>
        </div>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

/** Os ataques do bloco da forma, pelo token do personagem no mapa. */
function FormAttacks({ character, monsterId, state, onError }: { character: SessionCharacter; monsterId: string; state: SessionState; onError: (error: string | null) => void }) {
  const [actions, setActions] = useState<MonsterAction[]>([]);
  const [targetId, setTargetId] = useState('');
  useEffect(() => {
    let current = true;
    void window.vtt.monsterActions(monsterId).then((r) => {
      if (current && r.ok) setActions(r.value);
    });
    return () => {
      current = false;
    };
  }, [monsterId]);
  const own = Object.values(state.tokens).find((t) => t.characterId === character.id && t.mapId === state.activeMapId);
  const attacks = actions.filter((a): a is Extract<MonsterAction, { kind: 'attack' }> => a.kind === 'attack');
  if (!own || attacks.length === 0) return null;
  const targets = Object.values(state.tokens).filter((t) => t.mapId === state.activeMapId && t.id !== own.id);
  const target = targets.find((t) => t.id === targetId) ?? targets[0];
  return (
    <div className="row">
      <select aria-label="Alvo do ataque da forma" value={target?.id ?? ''} onChange={(e) => { setTargetId(e.target.value); }}>
        {targets.map((t) => (
          <option key={t.id} value={t.id}>
            {t.name}
          </option>
        ))}
      </select>
      {attacks.map((a) => (
        <button
          key={a.id}
          type="button"
          className="secondary small"
          disabled={!target}
          title={a.damage.map((d) => `${d.dice} ${DAMAGE_LABEL[d.type].toLowerCase()}`).join(' + ')}
          onClick={() => {
            if (target) void sendIntent({ kind: 'attack.make', data: { attacker: { tokenId: own.id, actionId: a.id }, targetTokenId: target.id, visibility: 'public' } }).then(onError);
          }}
        >
          {a.name} {signed(a.toHit)}
        </button>
      ))}
    </div>
  );
}

/** A forma da magia conjurada (Shapechange), para quem conjurou: escolher e trocar enquanto a magia dura. */
export function CastShape({ entry, state, viewer }: { entry: Extract<ChatEntry, { kind: 'spell_cast' }>; state: SessionState; viewer: ChatViewer }) {
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<MonsterSummary[]>([]);
  const [keepItems, setKeepItems] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { shape } = entry;
  useEffect(() => {
    if (!shape || query.trim().length < 2) return;
    let current = true;
    void window.vtt.searchMonsters(query).then((r) => {
      if (current && r.ok) setFound(r.value.filter((m) => m.cr <= shape.maxCr));
    });
    return () => {
      current = false;
    };
  }, [query, shape]);
  if (!shape || shape.target !== 'self' || entry.characterId === undefined) return null;
  const character = state.characters[entry.characterId];
  if (!character || (viewer.role !== 'gm' && character.ownerId !== viewer.playerId)) return null;
  if (entry.concentration && character.concentration?.spellId !== shape.spellId) return null;
  return (
    <div className="spell-parts">
      <p>
        <strong>Forma: </strong>ND até {shape.maxCr}
        {character.form && 'entryId' in character.form.source && character.form.source.entryId === entry.id ? ` · agora ${character.form.name}` : ''}
      </p>
      <div className="row">
        <input type="search" placeholder="Buscar criatura…" value={query} onChange={(e) => { setQuery(e.target.value); }} aria-label="Buscar a forma" />
        <label className="check">
          <input type="checkbox" checked={keepItems} onChange={(e) => { setKeepItems(e.target.checked); }} />
          manter os itens
        </label>
      </div>
      <ul className="items">
        {(query.trim().length < 2 ? [] : found).slice(0, 10).map((m) => (
          <li key={m.id}>
            <button
              type="button"
              className="link"
              onClick={() => {
                void sendIntent({ kind: 'form.start', data: { characterId: character.id, monsterId: m.id, source: { entryId: entry.id }, keepItems } }).then(setError);
              }}
            >
              {m.name}
            </button>
          </li>
        ))}
      </ul>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

const ENDED: Record<NonNullable<Extract<ChatEntry, { kind: 'form_changed' }>['reason']>, string> = {
  ended: 'deixou a forma',
  incapacitated: 'ficou Incapacitado',
  dead: 'morreu',
  concentration: 'a Concentração acabou',
  replaced: 'outra forma',
};

export function FormChangedBody({ entry, header }: { entry: Extract<ChatEntry, { kind: 'form_changed' }>; header: ReactNode }) {
  return (
    <li className="entry condition-event">
      {header}
      <p>
        <span className="roll-label">{entry.characterName}</span>
        {entry.event === 'ended' ? ` voltou à forma verdadeira (${entry.formName ?? ''})` : ` assumiu a forma de ${entry.formName ?? ''}`} · {entry.sourceName}
        {entry.reason !== undefined && <span className="hint"> · {ENDED[entry.reason]}</span>}
        {entry.tempHp !== undefined && <span className="tag">+{entry.tempHp} PV temporários</span>}
      </p>
      {entry.notes.map((n, i) => (
        <p key={i} className="hint">
          {n}
        </p>
      ))}
    </li>
  );
}
