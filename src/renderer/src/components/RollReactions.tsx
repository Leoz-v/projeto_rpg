import { canUseSheet } from '../../../shared/sheet-access';
import { RollOutcome } from './RollOutcome';
import { type ReactNode, useEffect, useState } from 'react';
import type { SheetRollReaction } from 'rules-engine/damage-reactions';
import { inspirationRollOf } from 'rules-engine/inspiration';
import { availableUses } from 'rules-engine/resources';
import type { ChatEntry, Role, SessionState, SessionCharacter } from '../../../shared/protocol';
import { rollWindow, sheetToken } from '../../../shared/roll-interruption';
import { slotCastersFor, type SlotCaster } from './Counterspell';
import { sendIntent } from '../store/table';

/**
 * Usos na rolagem de outra criatura (notas 0090 e 0091): Cutting Words,
 * Improve Fate e Countercharm, por botão na entrada do chat (na salvaguarda
 * forçada, em cada alvo), para quem controla o personagem que os
 * tem (e o mestre). O Host confere tudo; aqui é só para não oferecer o que ele
 * recusaria.
 */

interface Viewer {
  playerId: string;
  role: Role;
}

/** Um personagem de quem olha, com os usos que ainda têm recurso. */
export interface RollReactor {
  characterId: string;
  name: string;
  uses: SheetRollReaction[];
  spells: SlotCaster[];
}

/** Os personagens que quem olha controla e que têm usos à mão (pela ficha calculada no processo main). */
export function useRollReactors(state: SessionState, viewer: Viewer): RollReactor[] {
  const [found, setFound] = useState<RollReactor[]>([]);
  const mine = Object.values(state.characters).filter((c) => viewer.role === 'gm' || canUseSheet(c, viewer.playerId));
  // A ficha muda com as escolhas, os ajustes e o inventário: qualquer um deles pede a ficha de novo.
  const key = JSON.stringify(mine.map((c) => [c.id, c.name, c.resourcesSpent, c.spellSlotsSpent, c.steps, c.baseScores, c.adjustments.map((a) => a.id), c.inventory.items.length]));
  useEffect(() => {
    let alive = true;
    const list = JSON.parse(key) as [string, string, Record<string, number>, SessionCharacter['spellSlotsSpent'], ...unknown[]][];
    void Promise.all(
      list.map(async ([id, name, spent, slots]) => {
        const result = await window.vtt.characterSheet(id);
        const sheet = result.ok ? result.value.sheet : null;
        const uses = (sheet?.rollReactions ?? []).filter((u) => {
          if (u.resourceId === undefined) return true;
          const resource = sheet?.resources.find((r) => r.id === u.resourceId);
          return resource !== undefined && availableUses(resource.max, spent, resource.id) > 0;
        });
        const spells = slotCastersFor(result, id, name, slots, 'successful_roll_interrupt', spent);
        return { characterId: id, name, uses, spells };
      }),
    ).then((all) => {
      if (alive) setFound(all.filter((r) => r.uses.length > 0 || r.spells.length > 0));
    });
    return () => {
      alive = false;
    };
  }, [key]);
  return found;
}

type Roll = 'attack' | 'check' | 'save' | 'damage';

/**
 * A salvaguarda de um alvo ainda pode mudar (nota 0091): sem falha à espera do
 * mestre ou da inspiração, sem Resistência Lendária usada, e com dano pendente
 * ou entre as rolagens recentes. Devolve se ela salvou (o dado de inspiração já usado conta).
 */
function openSave(entry: Extract<ChatEntry, { kind: 'save_roll' }>, tokenId: string, state: SessionState, recent: boolean): { success: boolean } | undefined {
  const result = entry.results.find((r) => r.targetTokenId === tokenId);
  const token = state.tokens[tokenId];
  if (!result || !token) return undefined;
  if (Object.values(state.pendingSaves).some((p) => p.entryId === entry.id && p.targetTokenId === tokenId)) return undefined;
  if (Object.values(state.pendingInspirations).some((p) => p.wait.kind === 'save' && p.wait.save.entryId === entry.id && p.wait.save.targetTokenId === tokenId)) return undefined;
  if (state.chat.some((e) => e.kind === 'legendary_resistance' && e.saveEntryId === entry.id && e.tokenId === tokenId && e.used)) return undefined;
  const pending = Object.values(state.proposals).some((p) => p.entryId === entry.id && p.targetTokenId === tokenId);
  if (!pending && !recent) return undefined;
  const inspired = token.characterId !== null ? state.chat.find((e) => e.kind === 'inspiration_roll' && e.entryOf === entry.id && e.characterId === token.characterId) : undefined;
  return { success: inspired?.kind === 'inspiration_roll' && inspired.success !== undefined ? inspired.success : result.success };
}

/** O tipo da rolagem da parte e se ainda há o que mudar nela (a proposta pendente, ou uma rolagem recente). */
function target(entry: ChatEntry, part: 'roll' | 'damage', state: SessionState, recent: boolean): Roll | undefined {
  const pending = (id: string | undefined): boolean => id !== undefined && id in state.proposals;
  const fromEntry = Object.values(state.proposals).some((p) => p.entryId === entry.id);
  if (part === 'roll') {
    if (entry.kind === 'attack_roll') return (entry.hit ? pending(entry.damage?.proposalId) || (!entry.damage && recent) : recent) ? 'attack' : undefined;
    if (entry.kind === 'd20_roll') return recent ? inspirationRollOf(entry.target) : undefined;
    return undefined;
  }
  if (entry.kind === 'damage_roll') return recent ? 'damage' : undefined;
  if (entry.kind === 'attack_roll' || entry.kind === 'save_roll' || entry.kind === 'spell_damage' || entry.kind === 'mastery_damage') return fromEntry ? 'damage' : undefined;
  return undefined;
}

export function RollReactionActions({
  entry,
  part,
  state,
  reactors,
  recent,
  targetTokenId,
  role,
}: {
  entry: ChatEntry;
  part: 'roll' | 'damage';
  state: SessionState;
  reactors: RollReactor[];
  role: Role;
  recent: boolean;
  /** Na salvaguarda forçada, o alvo (nota 0091). */
  targetTokenId?: string;
}) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [beneficiary, setBeneficiary] = useState('');
  const [dc, setDc] = useState('');
  if (reactors.length === 0) return null;
  if (
    state.chat.some(
      (e) =>
        (e.kind === 'roll_reaction' && e.entryOf === entry.id && e.part === part && e.target?.tokenId === targetTokenId) ||
        // A reação de um monstro também conta como a mudança da rolagem (nota 0095).
        (e.kind === 'monster_reaction' && part === 'roll' && e.entryOf === entry.id && (targetTokenId === undefined || e.target?.tokenId === targetTokenId)),
    )
  )
    return null;
  const save = entry.kind === 'save_roll' && part === 'roll' && targetTokenId !== undefined ? openSave(entry, targetTokenId, state, recent) : undefined;
  const kind = entry.kind === 'save_roll' && part === 'roll' ? (save ? 'save' : undefined) : target(entry, part, state, recent);
  const check = entry.kind === 'd20_roll' || entry.kind === 'npc_d20_roll';
  const interrupt = part === 'roll' && reactors.some(r => r.spells.length) &&
    ((entry.kind === 'save_roll' && save?.success) || (entry.kind === 'attack_roll' &&
      !state.chat.some(e => e.kind === 'spell_reaction' && e.entryOf === entry.id)) || (check && role === 'gm'))
    ? rollWindow(state, entry, targetTokenId) : undefined;
  const spells = interrupt ? reactors.flatMap(r => sheetToken(state, r.characterId) &&
    !state.combat?.usedReactions?.some(u => u.characterId === r.characterId) ? r.spells : []) : [];
  if (!kind && !spells.length) return null;
  const fits = (u: SheetRollReaction): boolean => {
    if (!kind || !u.rolls.includes(kind)) return false;
    if (u.apply === 'subtract' && part === 'roll' && entry.kind === 'attack_roll' && !entry.hit) return false;
    // Countercharm: só na falha contra um efeito que impõe Enfeitiçado ou Amedrontado.
    if (u.apply === 'reroll') return save !== undefined && !save.success && entry.kind === 'save_roll' && entry.conditions.some((c) => u.against?.includes(c) ?? true);
    return true;
  };
  const options = reactors.flatMap((r) => r.uses.filter(fits).map((u) => ({ reactor: r, use: u })));
  if (!options.length && !spells.length) return null;
  const send = (characterId: string, featureId: string, sign?: 'bonus' | 'penalty'): void => {
    setBusy(true);
    void sendIntent({ kind: 'roll.react', data: { characterId, featureId, entryId: entry.id, part, ...(sign ? { sign } : {}), ...(targetTokenId !== undefined ? { targetTokenId } : {}) } }).then((refused) => {
      setBusy(false);
      setError(refused);
    });
  };
  const label = (name: string, who: string): string => (reactors.length > 1 ? `${name} (${who})` : name);
  return (
    <div className="proposal">
      {interrupt && spells.length > 0 && <>
        {check && <label>CD do teste
          <input type="number" min={1} max={40} value={dc} onChange={e => { setDc(e.target.value); }} />
        </label>}
        <select aria-label="Quem recebe Vantagem" value={beneficiary} onChange={e => { setBeneficiary(e.target.value); }}>
          <option value="">Sem transferir Vantagem</option>
          {state.combat?.combatants.map(c => {
            const token = state.tokens[c.tokenId];
            if (!token || token.id === interrupt.actorId || token.hidden || (!token.characterId && !token.monsterId) ||
                state.combat?.effects.some(e => e.kind === 'roll_advantage' && e.targetTokenId === token.id)) return null;
            return <option key={token.id} value={token.id}>{token.name}</option>;
          })}
        </select>
        {spells.map(s => (
          <div key={s.characterId + s.spellId}>
            <span>{s.spellName} · {s.name} · manter o menor d20 </span>
            {[...s.slots, ...(s.free ? [{ slot: undefined, label: 'Grátis' }] : [])].map(({ slot, label }) => (
              <button key={label} className="secondary small" type="button" aria-label={s.spellName + ' · ' + s.name + ' · ' + label}
                disabled={busy || (check && (!Number.isInteger(Number(dc)) || Number(dc) < 1 || Number(dc) > Math.min(interrupt.total, 40)))}
                onClick={() => {
                  setBusy(true);
                  void sendIntent({ kind: 'spell.cast', data: { characterId: s.characterId, spellId: s.spellId,
                    using: slot ? { slot } : 'free', interruptRoll: { entryId: entry.id, ...(targetTokenId ? { targetTokenId } : {}),
                      ...(beneficiary ? { beneficiaryId: beneficiary } : {}), ...(check ? { checkDc: Number(dc) } : {}) } } })
                    .then(refused => { setBusy(false); setError(refused); });
                }}>{label}</button>
            ))}
          </div>
        ))}
      </>}
      {options.map(({ reactor, use }) =>
        use.apply === 'reroll' ? (
          <button key={`${reactor.characterId}-${use.id}`} type="button" className="secondary small" title={use.note} disabled={busy} onClick={() => { send(reactor.characterId, use.id); }}>
            {label(use.name, reactor.name)}: rolar de novo{use.advantage ? ' com Vantagem' : ''}
          </button>
        ) : use.apply === 'subtract' ? (
          <button key={`${reactor.characterId}-${use.id}`} type="button" className="secondary small" title={use.note} disabled={busy} onClick={() => { send(reactor.characterId, use.id); }}>
            {label(use.name, reactor.name)}: −{use.dice}
            {part === 'damage' ? ' no dano' : ''}
          </button>
        ) : (
          <span key={`${reactor.characterId}-${use.id}`}>
            <button type="button" className="secondary small" title={use.note} disabled={busy} onClick={() => { send(reactor.characterId, use.id, 'bonus'); }}>
              {label(use.name, reactor.name)}: +{use.dice}
            </button>
            <button type="button" className="secondary small" title={use.note} disabled={busy} onClick={() => { send(reactor.characterId, use.id, 'penalty'); }}>
              −{use.dice}
            </button>
          </span>
        ),
      )}
      {error && <p className="error">{error}</p>}
    </div>
  );
}

export function RollReactionBody({ entry, header }: { entry: Extract<ChatEntry, { kind: 'roll_reaction' }>; header: ReactNode }) {
  return (
    <li className={`entry roll${entry.visibility === 'gm' ? ' secret' : ''}`}>
      {header}
      <p>
        <span className="roll-label">{entry.featureName}</span> · {entry.characterName} {entry.part === 'damage' ? 'no dano' : entry.target ? `na salvaguarda de ${entry.target.name}` : 'no d20'}
      </p>
      <p className="roll-result">
        <span className="roll-label">{entry.reroll ? `de novo${entry.reroll.mode === 'advantage' ? ', com Vantagem' : entry.reroll.mode === 'disadvantage' ? ', com Desvantagem' : ''}` : entry.dice}</span>
        {entry.rolled.map((v, i) => (
          <span key={i} className={`die${entry.reroll && i !== entry.rolled.indexOf(entry.reroll.natural) ? ' dropped' : ''}`}>
            {v}
          </span>
        ))}
        {!entry.reroll && <span className="modifier">{entry.value >= 0 ? `+${entry.value}` : `−${-entry.value}`}</span>}
        <span className="roll-score">
          <span className="total">
            {entry.before} → {entry.after}
          </span>
          {entry.target && <RollOutcome success={entry.target.after} />}
        </span>
      </p>
      {entry.notes.map((n, i) => (
        <p key={i} className="hint">
          {n}
        </p>
      ))}
    </li>
  );
}
