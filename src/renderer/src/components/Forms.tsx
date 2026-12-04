import { type ReactNode, useEffect, useState } from 'react';
import type { DerivedSheet } from 'rules-engine';
import { availableUses } from 'rules-engine/resources';
import { shapeShiftOf } from 'rules-engine/forms';
import type { MonsterAction, MonsterBlockView, MonsterSummary } from '../../../shared/ipc';
import type { ChatEntry, CreatureForm, CreatureTarget, SessionCharacter, SessionState, Token } from '../../../shared/protocol';
import { sendIntent, useTable } from '../store/table';
import type { ChatViewer } from './Chat';
import { crLabel, DAMAGE_LABEL, signed } from './sheet-labels';

/**
 * Formas (notas 0121 e 0124): o Wild Shape com as formas conhecidas, os
 * ataques do bloco na forma, deixar a forma e as magias de forma na entrada
 * da magia (Shapechange em quem conjura; Polymorph, True Polymorph e Animal
 * Shapes num alvo). O Host confere e aplica; a ficha e o bloco calculam a
 * forma por cima.
 */

/** "(Polymorph, com os itens, sem magias)". */
function formDetails(form: CreatureForm): string {
  return `(${form.sourceName}${form.keepItems ? ', com os itens' : ''}${form.spells ? '' : ', sem magias'})`;
}

/** Wild Shape e a forma ativa, na ficha. Sem formas conhecidas nem forma ativa, nada. */
export function FormControl({ character, sheet, state }: { character: SessionCharacter; sheet: DerivedSheet; state: SessionState }) {
  const table = useTable();
  const isGm = table.status === 'table' && table.view.info.role === 'gm';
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
            <strong>{form.name}</strong> <span className="hint">{formDetails(form)}</span>{' '}
            {form.locked && !isGm ? (
              <span className="hint">· acaba com o fim da magia</span>
            ) : (
              <button type="button" className="link" onClick={() => { run({ kind: 'form.end', data: { target: { characterId: character.id } } }); }}>
                deixar a forma
              </button>
            )}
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
            onClick={() => { run({ kind: 'form.start', data: { target: { characterId: character.id }, monsterId, source: { featureId: 'wild_shape' }, keepItems } }); }}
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

/** A forma de um token de monstro (nota 0124), no painel do mestre: a forma, de onde veio e encerrar. */
export function TokenForm({ token, onError }: { token: Token; onError: (error: string | null) => void }) {
  const { form } = token;
  if (!form) return null;
  return (
    <p>
      <strong>Forma: {form.name}</strong> <span className="hint">{formDetails(form)}</span>{' '}
      <button type="button" className="link" onClick={() => { void sendIntent({ kind: 'form.end', data: { target: { tokenId: token.id } } }).then(onError); }}>
        deixar a forma
      </button>
    </p>
  );
}

/**
 * O Shape-Shift do monstro e a troca de bloco (Incubus Form; nota 0125), no
 * painel do mestre: as formas do próprio bloco e a forma verdadeira. Numa
 * forma de magia, nada.
 */
export function TokenShift({ token, onError }: { token: Token; onError: (error: string | null) => void }) {
  const blockId = token.form?.swap ? token.form.monsterId : token.form ? null : token.monsterId;
  const [block, setBlock] = useState<MonsterBlockView | null>(null);
  useEffect(() => {
    let current = true;
    if (blockId !== null) {
      void window.vtt.monsterBlock(blockId).then((r) => {
        if (current && r.ok) setBlock(r.value);
      });
    }
    return () => {
      current = false;
    };
  }, [blockId]);
  if (!block || blockId === null) return null;
  const found = shapeShiftOf(block.creature);
  const swaps = token.form ? [] : block.creature.traits.filter((t) => t.becomes !== undefined);
  if (!found && swaps.length === 0) return null;
  const run = (intent: Parameters<typeof sendIntent>[0]): void => {
    void sendIntent(intent).then(onError);
  };
  const currentId = token.shift?.formId ?? null;
  return (
    <div className="row" role="group" aria-label="Forma do monstro">
      {found && (
        <>
          <span className="hint">Shape-Shift:</span>
          {[{ id: null, name: found.shift.trueForm.name }, ...found.shift.forms].map((f) => (
            <button key={f.id ?? 'true'} type="button" className="secondary small" aria-pressed={currentId === f.id} disabled={currentId === f.id} onClick={() => { run({ kind: 'monster.shift', data: { tokenId: token.id, formId: f.id } }); }}>
              {f.name}
            </button>
          ))}
        </>
      )}
      {swaps.map((t) =>
        t.becomes ? (
          <button key={t.id} type="button" className="secondary small" onClick={() => { if (t.becomes) run({ kind: 'form.start', data: { target: { tokenId: token.id }, monsterId: t.becomes.monsterId, source: { featureId: t.id } } }); }}>
            {t.name}
          </button>
        ) : null,
      )}
    </div>
  );
}

/**
 * A forma da magia conjurada, para quem conjurou: no Shapechange, a própria
 * (trocar enquanto a magia dura); no Polymorph, True Polymorph e Animal
 * Shapes, a de um alvo no mapa, com a salvaguarda dele rolada pelo Host.
 */
export function CastShape({ entry, state, viewer }: { entry: Extract<ChatEntry, { kind: 'spell_cast' }>; state: SessionState; viewer: ChatViewer }) {
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<MonsterSummary[]>([]);
  const [keepItems, setKeepItems] = useState(false);
  const [targetId, setTargetId] = useState('');
  const [willing, setWilling] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { shape } = entry;
  useEffect(() => {
    if (!shape || query.trim().length < 2) return;
    let current = true;
    void window.vtt.searchMonsters(query).then((r) => {
      if (current && r.ok) setFound(r.value.filter((m) => (shape.maxCr === 'target' || m.cr <= shape.maxCr)));
    });
    return () => {
      current = false;
    };
  }, [query, shape]);
  if (!shape) return null;
  const character = entry.characterId !== undefined ? state.characters[entry.characterId] : undefined;
  const casterToken = entry.tokenId !== undefined ? state.tokens[entry.tokenId] : undefined;
  const holder = character ?? casterToken;
  if (!holder) return null;
  const controls = viewer.role === 'gm' || (character ? character.ownerId === viewer.playerId : (casterToken?.ownerIds.includes(viewer.playerId) ?? false));
  if (!controls) return null;
  if (entry.concentration && holder.concentration?.spellId !== shape.spellId) return null;
  const self = shape.target === 'self';
  const targets = self ? [] : Object.values(state.tokens).filter((t) => t.mapId === state.activeMapId && !t.dead);
  const target = targets.find((t) => t.id === targetId) ?? targets[0];
  const fromEntry = (f: CreatureForm | null): boolean => f !== null && 'entryId' in f.source && f.source.entryId === entry.id;
  const shifted = [...Object.values(state.characters).filter((c) => fromEntry(c.form)), ...Object.values(state.tokens).filter((t) => t.characterId === null && fromEntry(t.form))].map((c) => `${c.name} (${c.form?.name ?? ''})`);
  const goal: CreatureTarget | undefined = self ? (character ? { characterId: character.id } : casterToken ? { tokenId: casterToken.id } : undefined) : target ? { tokenId: target.id } : undefined;
  const limits = [shape.maxCr === 'target' ? 'ND até o do alvo (ou o nível)' : `ND até ${crLabel(shape.maxCr)}`, ...(shape.maxSize ? ['Grande ou menor'] : []), ...(shape.types?.includes('beast') ? ['Fera'] : [])];
  return (
    <div className="spell-parts">
      <p>
        <strong>Forma: </strong>
        {limits.join(' · ')}
        {shifted.length > 0 ? ` · agora ${shifted.join(', ')}` : ''}
      </p>
      <div className="row">
        {!self && (
          <label>
            Alvo{' '}
            <select value={target?.id ?? ''} onChange={(e) => { setTargetId(e.target.value); }}>
              {targets.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          Criatura{' '}
          <input type="search" placeholder="Buscar…" value={query} onChange={(e) => { setQuery(e.target.value); }} />
        </label>
        {self && (
          <label className="check">
            <input type="checkbox" checked={keepItems} onChange={(e) => { setKeepItems(e.target.checked); }} />
            manter os itens
          </label>
        )}
        {shape.save !== undefined && (
          <label className="check" title="Sem a salvaguarda: o alvo aceita a magia">
            <input type="checkbox" checked={willing} onChange={(e) => { setWilling(e.target.checked); }} />
            alvo voluntário
          </label>
        )}
      </div>
      {shape.save !== undefined && !willing && shape.dc !== undefined && <p className="hint">O alvo faz a salvaguarda de Sabedoria (CD {shape.dc}); na falha, muda de forma.</p>}
      <ul className="items">
        {(query.trim().length < 2 ? [] : found).slice(0, 10).map((m) => (
          <li key={m.id}>
            <button
              type="button"
              className="link"
              disabled={!goal}
              onClick={() => {
                if (goal) void sendIntent({ kind: 'form.start', data: { target: goal, monsterId: m.id, source: { entryId: entry.id }, ...(self ? { keepItems } : {}), ...(willing ? { willing } : {}) } }).then(setError);
              }}
            >
              {m.name} <span className="hint">ND {crLabel(m.cr)}</span>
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
  temp_hp: 'acabaram os PV temporários',
  saved: 'a salvaguarda virou sucesso',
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
