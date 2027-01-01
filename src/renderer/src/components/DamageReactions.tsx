import { canUseSheet } from '../../../shared/sheet-access';
import { useEffect, useState } from 'react';
import type { SheetDamageReaction } from 'rules-engine/damage-reactions';
import { damageReactionProblem, interceptionChoices, resistibleTypes } from 'rules-engine/damage-reactions';
import { availableUses } from 'rules-engine/resources';
import type { DamageProposal, Role, SessionCharacter, SessionState } from '../../../shared/protocol';
import { slotCastersFor, type SlotCaster } from './Counterspell';
import { sendIntent } from '../store/table';
import { DAMAGE_LABEL } from './sheet-labels';

/**
 * Reações ao sofrer dano na proposta (nota 0088): o dono do personagem alvo e
 * o mestre veem os botões das reações da ficha que valem neste dano. O Host
 * confere tudo de novo; aqui é só para não oferecer o que ele recusaria.
 */

interface Viewer {
  playerId: string;
  role: Role;
}

/** Uma arma corpo a corpo da ficha, para o ataque de revide (Retaliation; nota 0106). */
interface MeleeWeapon {
  instanceId: string;
  name: string;
}

/** As reações da ficha (calculada no processo main) com usos do recurso à mão, e as armas corpo a corpo. */
function useDamageReactions(character?: SessionCharacter) {
  const characterId = character?.id;
  const name = character?.name ?? '';
  const spent = JSON.stringify(character?.resourcesSpent ?? {});
  const slots = JSON.stringify(character?.spellSlotsSpent ?? {});
  const build = JSON.stringify([character?.steps, character?.adjustments.map(a => a.id)]);
  const [spells, setSpells] = useState<SlotCaster[]>([]);
  const [found, setFound] = useState<SheetDamageReaction[]>([]);
  const [melee, setMelee] = useState<MeleeWeapon[]>([]);
  useEffect(() => {
    let alive = true;
    if (characterId === undefined) return;
    void window.vtt.characterSheet(characterId).then((result) => {
      if (!alive || !result.ok) return;
      const sheet = result.value.sheet;
      const spentNow = JSON.parse(spent) as Record<string, number>;
      setSpells(slotCastersFor(result, characterId, name, JSON.parse(slots) as SessionCharacter['spellSlotsSpent'], 'damage_interception', spentNow));
      setMelee((sheet?.attacks ?? []).filter((a) => a.kind === 'melee').map((a) => ({ instanceId: a.instanceId, name: a.name })));
      setFound(
        (sheet?.damageReactions ?? []).filter((r) => {
          if (r.resourceId === undefined) return true;
          const resource = sheet?.resources.find((x) => x.id === r.resourceId);
          return resource !== undefined && availableUses(resource.max, spentNow, resource.id) > 0;
        }),
      );
    });
    return () => {
      alive = false;
    };
  }, [characterId, spent, name, slots, build]);
  return { reactions: found, melee, spells };
}

export function DamageReactionActions({ proposal, state, viewer }: { proposal: DamageProposal; state: SessionState; viewer: Viewer }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [type, setType] = useState('');
  const [weapon, setWeapon] = useState('');
  const characterId = state.tokens[proposal.targetTokenId]?.characterId ?? undefined;
  const character = characterId !== undefined ? state.characters[characterId] : undefined;
  const controls = character !== undefined && (viewer.role === 'gm' || canUseSheet(character, viewer.playerId));
  const { reactions, melee, spells } = useDamageReactions(controls && !proposal.reaction ? character : undefined);
  if (!character || !controls) return null;
  if (proposal.reaction) return <p className="hint">{proposal.reaction.name} usada neste dano.</p>;
  const sourceIndex = state.chat.findIndex(e => e.id === proposal.entryId);
  const source = state.chat[sourceIndex];
  const attack = source?.kind === 'attack_roll' ? { attackRange: source.range, weaponAttack: source.spellOf === undefined } : {};
  const context = { attackHit: source?.kind === 'attack_roll' && source.hit, parts: proposal.parts, amount: proposal.amount, ...attack };
  const usable = reactions.filter((r) => damageReactionProblem(r, context) === undefined);
  const intercepts = spells.length > 0 && !state.combat?.preparing &&
    sourceIndex > state.chat.findLastIndex(e => e.kind === 'combat_event' && e.event === 'started') &&
    proposal.amount > 0 && source && source.kind !== 'hidden_roll' &&
    state.combat?.combatants.some(c => c.tokenId === proposal.targetTokenId)
    ? spells.flatMap(s => s.characterId === character.id && s.profile.kind === 'damage_interception'
      ? interceptionChoices(s.profile, proposal.parts).map(damageType => ({ ...s, damageType })) : [])
    : [];
  if (!usable.length && !intercepts.length) return null;
  const fighting = state.combat?.combatants.some((c) => state.tokens[c.tokenId]?.characterId === character.id) === true;
  const used = fighting && (state.combat?.usedReactions ?? []).some((r) => r.characterId === character.id);
  const types = resistibleTypes(proposal.parts);
  const send = (reaction: SheetDamageReaction): void => {
    setBusy(true);
    const damageType = reaction.reduce?.kind === 'resistance' && types.length > 1 ? types.find((t) => t === type) : undefined;
    const instanceId = reaction.strikeBack?.kind === 'attack' ? (melee.find((m) => m.instanceId === weapon) ?? melee[0])?.instanceId : undefined;
    void sendIntent({ kind: 'damage.react', data: { proposalId: proposal.id, reactionId: reaction.id, ...(damageType ? { damageType } : {}), ...(instanceId !== undefined ? { instanceId } : {}) } }).then((refused) => {
      setBusy(false);
      setError(refused);
    });
  };
  return (
    <div className="proposal">
      {used && <p className="hint">{character.name} já usou a Reação nesta rodada.</p>}
      {intercepts.map(({ spellId, spellName, damageType, slots, free }) => (
        <div key={spellId + damageType}>
          <span>{spellName} · {DAMAGE_LABEL[damageType]} </span>
          {[...slots, ...(free ? [{ slot: undefined, label: 'Grátis' }] : [])].map(({ slot, label }) => (
            <button key={label} type="button" className="secondary small" disabled={busy || used}
              aria-label={spellName + ' · ' + DAMAGE_LABEL[damageType] + ' · ' + label}
              title="Resistência até o início do próximo turno e dano extra no primeiro acerto corpo a corpo desse turno"
              onClick={() => {
                setBusy(true);
                void sendIntent({ kind: 'spell.cast', data: { characterId: character.id, spellId,
                  using: slot ? { slot } : 'free', intercept: { proposalId: proposal.id, damageType } } }).then(refused => {
                  setBusy(false);
                  setError(refused);
                });
              }}>{label}</button>
          ))}
        </div>
      ))}
      {usable.some((r) => r.strikeBack?.kind === 'attack') && melee.length > 1 && (
        <select aria-label="Arma do revide" value={weapon} onChange={(e) => { setWeapon(e.target.value); }}>
          {melee.map((m) => (
            <option key={m.instanceId} value={m.instanceId}>
              {m.name}
            </option>
          ))}
        </select>
      )}
      {usable.some((r) => r.reduce?.kind === 'resistance') && types.length > 1 && (
        <select aria-label="Tipo de dano da Resistência" value={type} onChange={(e) => { setType(e.target.value); }}>
          <option value="">Resistência a…</option>
          {types.map((t) => (
            <option key={t} value={t}>
              {DAMAGE_LABEL[t]}
            </option>
          ))}
        </select>
      )}
      {usable.map((r) => (
        <button
          key={r.id}
          type="button"
          className="secondary small"
          title={r.note}
          disabled={busy || used || (r.reduce?.kind === 'resistance' && types.length > 1 && type === '')}
          onClick={() => { send(r); }}
        >
          Reação: {r.name}
        </button>
      ))}
      {error && <p className="error">{error}</p>}
    </div>
  );
}
