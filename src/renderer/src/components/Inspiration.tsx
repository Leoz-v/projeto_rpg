import { RollOutcome } from './RollOutcome';
import { type ReactNode, useEffect, useState } from 'react';
import type { SheetSelfInspiration } from 'rules-engine';
import type { Ability } from 'rules-engine/schemas';
import { HEROIC_INSPIRATION, type InspirationRoll, inspirationRollOf, inspirationUseless, selfUseLabel } from 'rules-engine/inspiration';
import { availableUses } from 'rules-engine/resources';
import type { ChatEntry, IntentData, PendingAttack, PendingInspiration, Role, SessionCharacter, SessionState } from '../../../shared/protocol';
import { sendIntent } from '../store/table';

/**
 * Dados de inspiração (nota 0079): o dado guardado na ficha, o botão nas
 * rolagens da ficha e o ataque que errou e espera a decisão.
 */

interface Viewer {
  playerId: string;
  role: Role;
}

const controls = (character: SessionCharacter | undefined, viewer: Viewer): boolean => character !== undefined && (viewer.role === 'gm' || character.ownerId === viewer.playerId);

/** A rolagem que falhou, para saber o que ainda a muda: o 1 natural só se salva mudando o d20 (nota 0087). */
interface Failed {
  fumble: boolean;
  critical: boolean;
  /** Salvaguarda contra a Morte. */
  death?: boolean;
}

const helps = (failed: Failed, kind: InspirationRoll, use: SheetSelfInspiration['use']): boolean =>
  inspirationUseless({ steps: [], fumble: failed.fumble, critical: failed.critical }, failed.death === true ? 'death' : kind, use) === undefined;

/** Os usos próprios com usos à mão que mudam esta rolagem, pela ficha calculada no processo main. */
function useSelfInspirations(character: SessionCharacter | undefined, kind: InspirationRoll, enabled: boolean, failed: Failed, ability?: Ability): SheetSelfInspiration[] {
  const [found, setFound] = useState<SheetSelfInspiration[]>([]);
  const id = character?.id;
  const spent = JSON.stringify(character?.resourcesSpent ?? {});
  const { fumble, critical, death } = failed;
  // A Inspiração Heroica rola de novo, como um uso próprio (nota 0112).
  const heroic = character?.heroicInspiration === true && helps({ fumble, critical, death }, kind, 'reroll');
  useEffect(() => {
    let alive = true;
    if (!enabled || id === undefined) return;
    void window.vtt.characterSheet(id).then((result) => {
      if (!alive || !result.ok) return;
      const sheet = result.value.sheet;
      const usable = (sheet?.selfInspirations ?? []).filter((s) => {
        const spentNow = JSON.parse(spent) as Record<string, number>;
        // Pago com os usos de um recurso, ou com as cargas de um item ativo (Ring of Evasion; nota 0116).
        const cost = s.itemCharges;
        const resource = sheet?.resources.find((r) => r.id === s.resourceId);
        const paid = cost
          ? (sheet?.inventory.some((l) => l.itemId === cost.itemId && l.active && (l.charges?.available ?? 0) >= cost.amount) ?? false)
          : resource !== undefined && availableUses(resource.max, spentNow, resource.id) > 0;
        return s.rolls.includes(kind) && (s.ability === undefined || s.ability === ability) && paid && helps({ fumble, critical, death }, kind, s.use);
      });
      setFound(heroic ? [...usable, HEROIC_INSPIRATION] : usable);
    });
    return () => {
      alive = false;
    };
  }, [id, kind, enabled, spent, fumble, critical, death, heroic, ability]);
  return enabled ? found : [];
}

/** Os botões: o dado guardado (se um dado somado muda a rolagem) e os usos próprios. */
function InspirationButtons({ character, selves, heldHelps, onUse }: { character: SessionCharacter; selves: SheetSelfInspiration[]; heldHelps: boolean; onUse: (selfId?: string) => void }) {
  const held = heldHelps ? character.inspiration : null;
  return (
    <>
      {held && (
        <button type="button" className="small" title={`Dado de ${held.giverName}`} onClick={() => { onUse(); }}>
          Somar {held.name} ({held.dice})
        </button>
      )}
      {selves.map((s) => (
        <button key={s.id} type="button" className="small" onClick={() => { onUse(s.id); }}>
          {selfUseLabel(s)}
        </button>
      ))}
    </>
  );
}

/** Embaixo da última rolagem da ficha de um personagem: somar o dado depois de ver o resultado. */
export function D20InspirationActions({ entry, state, viewer }: { entry: Extract<ChatEntry, { kind: 'd20_roll' }>; state: SessionState; viewer: Viewer }) {
  const [error, setError] = useState<string | null>(null);
  const character = state.characters[entry.characterId];
  const latest = state.chat.findLast((e) => e.kind === 'd20_roll' && e.characterId === entry.characterId)?.id === entry.id;
  const done = state.chat.some((e) => e.kind === 'inspiration_roll' && e.entryOf === entry.id);
  const kind = inspirationRollOf(entry.target);
  const failed: Failed = { fumble: entry.fumble, critical: entry.critical, death: entry.target.kind === 'death_save' };
  const open = latest && !done && controls(character, viewer) && !(kind === 'attack' && entry.critical);
  // Acertar (Peerless Aim) só num ataque contra um alvo, que o Host julga (nota 0105).
  const selves = useSelfInspirations(character, kind, open, failed).filter((s) => s.use !== 'hit');
  const heldHelps = helps(failed, kind, 'die');
  if (!open || !character || ((!character.inspiration || !heldHelps) && selves.length === 0)) return null;
  const use = (selfId?: string): void => {
    const data: IntentData<'inspiration.use'> = { characterId: character.id, entryId: entry.id, ...(selfId !== undefined ? { selfId } : {}) };
    void sendIntent({ kind: 'inspiration.use', data }).then(setError);
  };
  return (
    <li className="entry">
      <div className="proposal">
        <InspirationButtons character={character} selves={selves} heldHelps={heldHelps} onUse={use} />
      </div>
      {error !== null && <p className="error">{error}</p>}
    </li>
  );
}

/** O ataque que errou e espera: quem atacou soma o dado ou aceita o erro; os outros veem que espera. */
export function PendingAttackEntry({ pending, state, viewer }: { pending: PendingAttack; state: SessionState; viewer: Viewer }) {
  const [error, setError] = useState<string | null>(null);
  const character = state.characters[pending.characterId];
  const mine = controls(character, viewer) || pending.authorId === viewer.playerId;
  const failed: Failed = { fumble: pending.roll.natural === 1, critical: false };
  const selves = useSelfInspirations(character, 'attack', mine, failed);
  const decide = (inspiration?: { selfId?: string }): void => {
    void sendIntent({ kind: 'attack.resolve', data: { pendingId: pending.id, ...(inspiration ? { inspiration } : {}) } }).then(setError);
  };
  return (
    <li className="entry roll">
      <p>
        <span className="roll-label">{pending.label}</span> · {pending.characterName} → {pending.targetName}
      </p>
      <p className="roll-result">
        {pending.roll.dice.map((value, i) => (
          <span key={i} className={`die${value !== pending.roll.natural ? ' dropped' : ''}`}>
            {value}
          </span>
        ))}
        <span className="total">= {pending.roll.total}</span>
        <span className="tag">errou</span>
      </p>
      {mine && character ? (
        <div className="proposal">
          <InspirationButtons character={character} selves={selves} heldHelps={helps(failed, 'attack', 'die')} onUse={(selfId) => { decide(selfId !== undefined ? { selfId } : {}); }} />
          <button type="button" className="secondary small" onClick={() => { decide(); }}>
            Aceitar o erro
          </button>
        </div>
      ) : (
        <p className="hint">Aguardando {pending.characterName} decidir se usa a inspiração</p>
      )}
      {error !== null && <p className="error">{error}</p>}
    </li>
  );
}

/** A salvaguarda que falhou e espera (nota 0080): o dono soma o dado ou aceita a falha; os outros veem que espera. */
export function PendingInspirationEntry({ pending, state, viewer }: { pending: PendingInspiration; state: SessionState; viewer: Viewer }) {
  const [error, setError] = useState<string | null>(null);
  const character = state.characters[pending.characterId];
  const mine = controls(character, viewer);
  const failed: Failed = { fumble: pending.roll.natural === 1, critical: false, death: pending.wait.kind === 'death' };
  // O atributo da salvaguarda (o Ring of Evasion só vale em DES): o da entrada, ou CON na Concentração.
  const wait = pending.wait;
  const saveEntry = wait.kind === 'save' ? state.chat.find((e) => e.id === wait.save.entryId) : undefined;
  const ability = saveEntry?.kind === 'save_roll' ? saveEntry.ability : wait.kind === 'concentration' ? 'con' : undefined;
  const selves = useSelfInspirations(character, 'save', mine, failed, ability);
  const decide = (inspiration?: { selfId?: string }): void => {
    void sendIntent({ kind: 'inspiration.save', data: { pendingId: pending.id, ...(inspiration ? { inspiration } : {}) } }).then(setError);
  };
  return (
    <li className="entry roll">
      <p>
        <span className="roll-label">{pending.label}</span> · {pending.characterName} · CD {pending.dc}
      </p>
      <p className="roll-result">
        {pending.roll.dice.map((value, i) => (
          <span key={i} className={`die${value !== pending.roll.natural ? ' dropped' : ''}`}>
            {value}
          </span>
        ))}
        <span className="total">= {pending.roll.total}</span>
        <span className="tag">falhou</span>
      </p>
      {mine && character ? (
        <div className="proposal">
          <InspirationButtons character={character} selves={selves} heldHelps={helps(failed, 'save', 'die')} onUse={(selfId) => { decide(selfId !== undefined ? { selfId } : {}); }} />
          <button type="button" className="secondary small" onClick={() => { decide(); }}>
            Aceitar a falha
          </button>
        </div>
      ) : (
        <p className="hint">Aguardando {pending.characterName} decidir se usa a inspiração</p>
      )}
      {error !== null && <p className="error">{error}</p>}
    </li>
  );
}

export function InspirationRollBody({ entry, header }: { entry: Extract<ChatEntry, { kind: 'inspiration_roll' }>; header: ReactNode }) {
  return (
    <li className={`entry roll${entry.visibility === 'gm' ? ' secret' : ''}`}>
      {header}
      <p>
        <span className="roll-label">{entry.featureName}</span> · {entry.characterName}
        {entry.giverName !== undefined && <span className="hint"> (dado de {entry.giverName})</span>}
      </p>
      <p className="roll-result">
        {entry.effect === 'twenty' ? <span className="hint">o d20 vira</span> : entry.effect === 'reroll' ? <span className="hint">rolou de novo</span> : <code>{entry.dice}</code>}
        <span className="die">{entry.value}</span>
        <span className="total">novo total = {entry.total}</span>
        {entry.success !== undefined && <RollOutcome success={entry.success}>{entry.success ? 'passou' : 'falhou'}</RollOutcome>}
      </p>
      {entry.notes.map((n, i) => (
        <p key={i} className="hint">
          {n}
        </p>
      ))}
    </li>
  );
}

/** Na ficha: o dado guardado, com o descarte. */
export function HeldInspiration({ character, canEdit }: { character: SessionCharacter; canEdit: boolean }) {
  const [error, setError] = useState<string | null>(null);
  const held = character.inspiration;
  if (!held) return null;
  return (
    <section className="held-inspiration" aria-label="Dado de inspiração">
      <p>
        <strong>{held.name}</strong>: {held.dice} <span className="hint">(de {held.giverName}; use depois de ver uma rolagem que falhou)</span>
        {canEdit && (
          <button
            type="button"
            className="small secondary"
            onClick={() => {
              void sendIntent({ kind: 'inspiration.discard', data: { characterId: character.id } }).then(setError);
            }}
          >
            Descartar
          </button>
        )}
      </p>
      {error !== null && <p className="error">{error}</p>}
    </section>
  );
}

/** Na ficha: a Inspiração Heroica (nota 0112). O mestre dá e tira; quem tem usa depois de uma rolagem d20 que falhou. */
export function HeroicInspiration({ character, isGm }: { character: SessionCharacter; isGm: boolean }) {
  const [error, setError] = useState<string | null>(null);
  if (!character.heroicInspiration && !isGm) return null;
  const set = (value: boolean): void => {
    void sendIntent({ kind: 'heroic.set', data: { characterId: character.id, value } }).then(setError);
  };
  return (
    <section className="held-inspiration" aria-label="Inspiração Heroica">
      <p>
        <strong>Inspiração Heroica</strong>: {character.heroicInspiration ? 'sim' : 'não'}
        {character.heroicInspiration && <span className="hint"> (rola de novo um d20 que falhou)</span>}
        {isGm && (
          <button type="button" className="small secondary" onClick={() => { set(!character.heroicInspiration); }}>
            {character.heroicInspiration ? 'Tirar' : 'Dar'}
          </button>
        )}
      </p>
      {error !== null && <p className="error">{error}</p>}
    </section>
  );
}
