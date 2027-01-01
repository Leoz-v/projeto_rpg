import { canUseSheet } from '../../../shared/sheet-access';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import type { DerivedSheet } from 'rules-engine';
import { availableUses } from 'rules-engine/resources';
import { shapeShiftOf } from 'rules-engine/forms';
import type { MonsterAction, MonsterBlockView, MonsterSummary } from '../../../shared/ipc';
import type { ChatEntry, CreatureForm, CreatureTarget, SessionCharacter, SessionState, Token } from '../../../shared/protocol';
import { sendIntent, useTable } from '../store/table';
import type { ChatViewer } from './Chat';
import { useTargetChoice } from './marked-targets';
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
  const targets = Object.values(state.tokens).filter((t) => t.mapId === state.activeMapId && t.id !== own?.id);
  const [targetId, setTargetId] = useTargetChoice(targets.map((t) => t.id));
  const target = targets.find((t) => t.id === targetId) ?? targets[0];
  if (!own || attacks.length === 0) return null;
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

type TokenFormProps = {
  token: Token;
  onError: (error: string | null) => void;
  isGm?: boolean;
  pending?: boolean;
  execute?: (action: () => Promise<string | null>) => void;
};

function useTokenFormMutation({ onError, pending, execute }: TokenFormProps) {
  const inFlight = useRef(false);
  const [busy, setBusy] = useState(false);
  const blocked = !!pending || busy;
  const run = (intent: Parameters<typeof sendIntent>[0]): void => {
    if (blocked || inFlight.current) return;
    if (execute) { execute(() => sendIntent(intent)); return; }
    inFlight.current = true;
    setBusy(true);
    void Promise.resolve().then(() => sendIntent(intent)).then(onError, (error: unknown) => {
      onError(error instanceof Error ? error.message : String(error));
    }).finally(() => {
      inFlight.current = false;
      setBusy(false);
    });
  };
  return { blocked, run };
}

export function canEndTokenForm(form: CreatureForm | null, isGm: boolean): boolean {
  return form !== null && (!form.locked || isGm);
}

/** The existing NPC form-end control, shared with the authorized Tidy sheet. */
export function TokenForm(props: TokenFormProps) {
  const { token, isGm = true } = props;
  const { blocked, run } = useTokenFormMutation(props);
  const { form } = token;
  if (!form) return null;
  return (
    <p>
      <strong>Forma: {form.name}</strong> <span className="hint">{formDetails(form)}</span>{' '}
      {!canEndTokenForm(form, isGm) ? <span className="hint">· acaba com o fim da magia</span> :
        <button type="button" className="link" disabled={blocked}
          onClick={() => { if (canEndTokenForm(form, isGm)) run({ kind: 'form.end', data: { target: { tokenId: token.id } } }); }}>
          deixar a forma
        </button>}
    </p>
  );
}

/** The same block-selection policy as the existing GM form selector. */
export function tokenShiftBlockId(token: Pick<Token, 'characterId' | 'form' | 'monsterId'>): string | null {
  if (token.characterId !== null) return null;
  return token.form?.swap ? token.form.monsterId : token.form ? null : token.monsterId;
}

export function useTokenShiftBlock(token: Token, enabled = true): MonsterBlockView | null {
  const blockId = enabled ? tokenShiftBlockId(token) : null;
  const key = JSON.stringify([token.id, blockId, enabled]);
  const [loaded, setLoaded] = useState<{ key: string; block: MonsterBlockView | null } | null>(null);
  useEffect(() => {
    if (blockId === null) return;
    let current = true;
    void window.vtt.monsterBlock(blockId).then(result => {
      if (current) setLoaded({ key, block: result.ok ? result.value : null });
    }, () => { if (current) setLoaded({ key, block: null }); });
    return () => { current = false; };
  }, [key, blockId]);
  return blockId !== null && loaded?.key === key ? loaded.block : null;
}

export function tokenShiftOptions(token: Token, block: MonsterBlockView | null, isGm: boolean) {
  const matched = block && block.creature.id === tokenShiftBlockId(token) ? block : null;
  const found = matched ? shapeShiftOf(matched.creature) : undefined;
  const swaps = matched && isGm && !token.form && !token.shift
    ? matched.creature.traits.filter(t => t.becomes !== undefined) : [];
  const currentId = token.shift?.formId ?? null;
  const atZero = token.hp !== null && token.hp.damage >= token.hp.max;
  const shiftBlocked = token.dead || (currentId !== null && currentId === found?.shift.atZeroHp && atZero);
  return { found, swaps, currentId, shiftBlocked };
}

/** Shared native host controls, including the true form and GM-only swaps. */
export function TokenShiftControls(props: TokenFormProps & { block: MonsterBlockView | null }) {
  const { token, block, isGm = true } = props;
  const { blocked, run } = useTokenFormMutation(props);
  const { found, swaps, currentId, shiftBlocked } = tokenShiftOptions(token, block, isGm);
  if (!found && swaps.length === 0) return null;
  return (
    <div className="row" role="group" aria-label="Forma do monstro">
      {found && (
        <>
          <span className="hint">Shape-Shift:</span>
          {[{ id: null, name: found.shift.trueForm.name }, ...found.shift.forms].map((f) => (
            <button key={f.id ?? 'true'} type="button" className="secondary small" aria-pressed={currentId === f.id}
              disabled={blocked || shiftBlocked || currentId === f.id}
              onClick={() => { if (!shiftBlocked && currentId !== f.id) run({ kind: 'monster.shift', data: { tokenId: token.id, formId: f.id } }); }}>
              {f.name}
            </button>
          ))}
          {shiftBlocked && <span className="hint">{token.dead ? 'Criatura morta.' : 'A 0 PV, esta forma não pode ser deixada.'}</span>}
        </>
      )}
      {swaps.map(t => t.becomes ? (
        <button key={t.id} type="button" className="secondary small" disabled={blocked}
          onClick={() => { if (isGm && !token.form && !token.shift && t.becomes) run({ kind: 'form.start', data: { target: { tokenId: token.id }, monsterId: t.becomes.monsterId, source: { featureId: t.id } } }); }}>
          {t.name}
        </button>
      ) : null)}
    </div>
  );
}

/** Keep the original GM panel on the same form controls. */
export function TokenShift(props: TokenFormProps) {
  const block = useTokenShiftBlock(props.token);
  return <TokenShiftControls {...props} block={block} />;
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
  const [willing, setWilling] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { shape } = entry;
  const targets = shape?.target === 'self' ? [] : Object.values(state.tokens).filter((t) => t.mapId === state.activeMapId && !t.dead);
  const [targetId, setTargetId] = useTargetChoice(targets.map((t) => t.id));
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
  const controls = viewer.role === 'gm' || (character ? canUseSheet(character, viewer.playerId) : (casterToken?.ownerIds.includes(viewer.playerId) ?? false));
  if (!controls) return null;
  if (entry.concentration && holder.concentration?.spellId !== shape.spellId) return null;
  const self = shape.target === 'self';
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
