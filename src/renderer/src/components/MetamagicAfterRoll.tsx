import { canUseSheet } from '../../../shared/sheet-access';
import { type ReactNode, useEffect, useState } from 'react';
import { empoweredDice } from 'rules-engine/metamagic';
import { availableUses } from 'rules-engine/resources';
import type { DamageType } from 'rules-engine/schemas';
import type { ChatEntry, Role, SessionState } from '../../../shared/protocol';
import { sendIntent } from '../store/table';
import { DAMAGE_LABEL } from './sheet-labels';

/**
 * Metamagic depois da rolagem (nota 0110): Empowered Spell nos dados do dano
 * de uma magia e Seeking Spell no ataque de magia que errou, por botão na
 * entrada do chat, para quem controla o personagem que conjurou (e o mestre).
 * O Host confere tudo; aqui é só para não oferecer o que ele recusaria.
 */

interface Viewer {
  playerId: string;
  role: Role;
}

interface KnownOption {
  name: string;
  cost: number;
}

/** O que um personagem de quem olha pode usar depois da rolagem. */
export interface AfterRollCaster {
  empowered?: KnownOption | undefined;
  seeking?: KnownOption | undefined;
  /** Os pontos que restam. */
  points: number;
  /** Quantos dados o Empowered rola de novo (CAR, mínimo 1). */
  dice: number;
}

/** Os personagens que quem olha controla e que conhecem Empowered ou Seeking (pela ficha calculada no processo main), por id. */
export function useAfterRollCasters(state: SessionState, viewer: Viewer): ReadonlyMap<string, AfterRollCaster> {
  const [found, setFound] = useState<ReadonlyMap<string, AfterRollCaster>>(new Map());
  const mine = Object.values(state.characters).filter((c) => viewer.role === 'gm' || canUseSheet(c, viewer.playerId));
  const key = JSON.stringify(mine.map((c) => [c.id, c.resourcesSpent, c.steps, c.baseScores, c.adjustments.map((a) => a.id), c.inventory.items.length]));
  useEffect(() => {
    let alive = true;
    const list = JSON.parse(key) as [string, Record<string, number>, ...unknown[]][];
    void Promise.all(
      list.map(async ([id, spent]): Promise<[string, AfterRollCaster] | undefined> => {
        const result = await window.vtt.characterSheet(id);
        const sheet = result.ok ? result.value.sheet : null;
        if (!sheet) return undefined;
        const known = (option: 'empowered' | 'seeking'): KnownOption | undefined => {
          const o = sheet.metamagic.options.find((m) => m.option === option);
          return o ? { name: o.name, cost: o.cost } : undefined;
        };
        const empowered = known('empowered');
        const seeking = known('seeking');
        if (!empowered && !seeking) return undefined;
        const resourceId = sheet.metamagic.options.find((m) => m.option === 'empowered' || m.option === 'seeking')?.resourceId;
        const resource = sheet.resources.find((r) => r.id === resourceId);
        const points = resource ? availableUses(resource.max, spent, resource.id) : 0;
        return [id, { empowered, seeking, points, dice: empoweredDice(sheet.abilities.cha.modifier) }];
      }),
    ).then((all) => {
      if (alive) setFound(new Map(all.filter((e) => e !== undefined)));
    });
    return () => {
      alive = false;
    };
  }, [key]);
  return found;
}

type CastEntry = Extract<ChatEntry, { kind: 'spell_cast' }>;
type DamageEntry = Extract<ChatEntry, { kind: 'attack_roll' | 'save_roll' | 'spell_damage' }>;

/** Os grupos de dano de cada rolagem da entrada (um projétil por resultado no dano direto). */
function damageRolls(entry: DamageEntry): { label?: string; groups: { dice: string; type: DamageType; rolls: Extract<ChatEntry, { kind: 'spell_damage' }>['results'][number]['groups'][number]['rolls'] }[] }[] {
  if (entry.kind === 'spell_damage') return entry.results.map((r) => ({ label: r.targetName, groups: r.groups }));
  return entry.damage ? [{ groups: entry.damage.groups }] : [];
}

type Pick = { result: number; group: number; die: number };
const pickKey = (p: Pick): string => `${p.result}:${p.group}:${p.die}`;

/** Os dados abaixo da média, os menores primeiro, até o limite: a escolha que a janela já traz marcada. */
function lowestBelowAverage(rolls: ReturnType<typeof damageRolls>, limit: number): Pick[] {
  const all = rolls.flatMap((r, result) => r.groups.flatMap((g, group) => g.rolls.map((d, die) => {
    const value = d.custom?.effectiveScore ?? d.custom?.score ?? d.value;
    const faces = d.custom?.values;
    const average = faces?.length ? faces.reduce((sum, face) => sum + face, 0) / faces.length : (d.sides + 1) / 2;
    return { result, group, die, value, below: !d.fixed && value < average };
  })));
  return all
    .filter((d) => d.below)
    .sort((a, b) => a.value - b.value)
    .slice(0, limit)
    .map(({ result, group, die }) => ({ result, group, die }));
}

function EmpoweredPicker({ entry, caster, option, onClose }: { entry: DamageEntry; caster: AfterRollCaster; option: KnownOption; onClose: () => void }) {
  const rolls = damageRolls(entry);
  const [picked, setPicked] = useState<Pick[]>(() => lowestBelowAverage(rolls, caster.dice));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const toggle = (p: Pick): void => {
    const on = picked.some((q) => pickKey(q) === pickKey(p));
    if (on) setPicked(picked.filter((q) => pickKey(q) !== pickKey(p)));
    else if (picked.length < caster.dice) setPicked([...picked, p]);
  };
  const send = (): void => {
    setBusy(true);
    const dice = picked.map((p) => ({ ...(entry.kind === 'spell_damage' ? { result: p.result } : {}), group: p.group, die: p.die }));
    void sendIntent({ kind: 'spell.metamagic', data: { entryId: entry.id, option: 'empowered', dice } }).then((refused) => {
      setBusy(false);
      setError(refused);
      if (!refused) onClose();
    });
  };
  return (
    <div className="empowered-picker">
      <p className="hint">
        {option.name}: escolha até {caster.dice} dado(s) para rolar de novo (vale o novo valor)
      </p>
      {rolls.map((r, result) => (
        <p key={result} className="roll-result">
          {r.label !== undefined && <span className="roll-label">{r.label}:</span>}
          {r.groups.map((g, group) =>
            g.rolls.map((d, die) => {
              const p = { result, group, die };
              const on = picked.some((q) => pickKey(q) === pickKey(p));
              return (
                <button
                  key={pickKey(p)}
                  type="button"
                  className={`die die-pick${on ? ' picked' : ''}`}
                  aria-pressed={on}
                  disabled={d.fixed}
                  title={`d${d.custom?.denomination ?? d.sides} de ${DAMAGE_LABEL[g.type].toLowerCase()}`}
                  onClick={() => {
                    toggle(p);
                  }}
                >
                  {d.custom?.effectiveScore ?? d.custom?.score ?? d.value}
                </button>
              );
            }),
          )}
        </p>
      ))}
      <button type="button" className="secondary small" disabled={busy || picked.length === 0} onClick={send}>
        Rolar {picked.length} dado(s) de novo ({option.cost} ponto{option.cost > 1 ? 's' : ''})
      </button>
      <button type="button" className="link small" onClick={onClose}>
        Cancelar
      </button>
      {error && <p className="error">{error}</p>}
    </div>
  );
}

export function MetamagicActions({ entry, state, casters }: { entry: ChatEntry; state: SessionState; casters: ReadonlyMap<string, AfterRollCaster> }) {
  const [picking, setPicking] = useState(false);
  const [damageType, setDamageType] = useState<DamageType | ''>('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (casters.size === 0) return null;
  if (entry.kind !== 'attack_roll' && entry.kind !== 'save_roll' && entry.kind !== 'spell_damage') return null;
  const { spellOf } = entry;
  if (!spellOf) return null;
  const cast = state.chat.find((e): e is CastEntry => e.kind === 'spell_cast' && e.id === spellOf.entryId);
  const caster = cast?.characterId !== undefined ? casters.get(cast.characterId) : undefined;
  if (!cast || !caster) return null;

  const changed = (part: 'roll' | 'damage'): boolean =>
    state.chat.some((e) => (e.kind === 'roll_reaction' && e.entryOf === entry.id && e.part === part) || (part === 'roll' && e.kind === 'monster_reaction' && e.entryOf === entry.id));
  const pending = Object.values(state.proposals).some((p) => p.entryId === entry.id);
  const empowered =
    caster.empowered && caster.points >= caster.empowered.cost && pending && !changed('damage') && !state.chat.some((e) => e.kind === 'metamagic_roll' && e.entryOf === entry.id)
      ? caster.empowered
      : undefined;
  const missed = entry.kind === 'attack_roll' && !entry.hit && entry.rerollOf === undefined && (!entry.damage || entry.damage.proposalId in state.proposals);
  const seeking =
    caster.seeking && caster.points >= caster.seeking.cost && missed && !changed('roll') && !state.chat.some((e) => e.kind === 'attack_roll' && e.rerollOf === entry.id) ? caster.seeking : undefined;
  if (!empowered && !seeking) return null;
  // Seeking: o tipo à escolha (Chromatic Orb) que o erro não registrou.
  const part = cast.effect?.parts[spellOf.part];
  const choices = seeking && entry.kind === 'attack_roll' && !entry.damage && part && 'damage' in part ? [...new Set(part.damage.flatMap((d) => (typeof d.type === 'string' ? [] : d.type)))] : [];

  const seek = (): void => {
    setBusy(true);
    void sendIntent({ kind: 'spell.metamagic', data: { entryId: entry.id, option: 'seeking', ...(damageType !== '' ? { damageType } : {}) } }).then((refused) => {
      setBusy(false);
      setError(refused);
    });
  };
  return (
    <div className="proposal">
      {seeking && (
        <span>
          {choices.length > 0 && (
            <select aria-label="Tipo do dano" value={damageType} onChange={(e) => { setDamageType(choices.find((t) => t === e.target.value) ?? ''); }}>
              <option value="">tipo do dano…</option>
              {choices.map((t) => (
                <option key={t} value={t}>
                  {DAMAGE_LABEL[t]}
                </option>
              ))}
            </select>
          )}
          <button type="button" className="secondary small" disabled={busy || (choices.length > 0 && damageType === '')} onClick={seek}>
            {seeking.name}: rolar o d20 de novo ({seeking.cost})
          </button>
        </span>
      )}
      {empowered && !picking && (
        <button type="button" className="secondary small" disabled={busy} onClick={() => { setPicking(true); }}>
          {empowered.name}: rolar dados do dano de novo ({empowered.cost})
        </button>
      )}
      {empowered && picking && <EmpoweredPicker entry={entry} caster={caster} option={empowered} onClose={() => { setPicking(false); }} />}
      {error && <p className="error">{error}</p>}
    </div>
  );
}

export function MetamagicRollBody({ entry, header }: { entry: Extract<ChatEntry, { kind: 'metamagic_roll' }>; header: ReactNode }) {
  return (
    <li className={`entry roll${entry.visibility === 'gm' ? ' secret' : ''}`}>
      {header}
      <p>
        <span className="roll-label">{entry.name}</span> · {entry.characterName} no dano
      </p>
      <p className="roll-result">
        {entry.rerolled.map((d, i) => (
          <span key={i} className="die" title={`d${d.sides}: era ${d.before}`}>
            {d.beforeScore ?? d.before}→{d.custom?.score ?? d.after}
          </span>
        ))}
      </p>
      {entry.targets.map((t) => (
        <p key={t.tokenId} className="hint">
          {t.name}: {t.before} → {t.after}
        </p>
      ))}
      {entry.notes.map((n, i) => (
        <p key={i} className="hint">
          {n}
        </p>
      ))}
    </li>
  );
}
