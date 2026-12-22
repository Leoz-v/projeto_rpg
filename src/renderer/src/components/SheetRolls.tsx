import { useState } from 'react';
import type { AttackRider, DamageType, DerivedSheet, WeaponMastery } from 'rules-engine';
import type { AttackUse, IntentData, SheetRollTarget } from '../../../shared/protocol';
import { sendIntent, useTable } from '../store/table';
import { useTargetChoice } from './marked-targets';
import type { ManualThrowPresentation, ManualThrowRequest } from './ManualSheetThrow';
import { DAMAGE_LABEL, MASTERY_LABEL } from './sheet-labels';

/**
 * Rolar a partir da ficha: a tela só pede (`roll.d20`, `roll.damage`); o Host
 * calcula o modificador e as regras com o motor e rola com o RNG dele. O
 * resultado aparece no chat.
 */

export interface Roller {
  roll: (target: SheetRollTarget, mode?: Declared) => void;
  /** Ataque com a arma: contra o alvo escolhido (CA, dano proposto) ou, sem alvo, só a rolagem. */
  attack: (attack: DerivedSheet['attacks'][number]) => void;
  attackManual?: (attack: DerivedSheet['attacks'][number]) => void;
  damage: (instanceId: string, critical: boolean) => void;
  damageManual?: (instanceId: string, critical: boolean, name: string) => void;
}

/** Um token que pode ser alvo. */
export interface TargetOption {
  id: string;
  name: string;
}

type Declared = 'normal' | 'advantage' | 'disadvantage';

export interface RollState {
  roller: Roller;
  declared: Declared;
  setDeclared: (d: Declared) => void;
  secret: boolean;
  setSecret: (s: boolean) => void;
  versatile: boolean;
  setVersatile: (v: boolean) => void;
  targetId: string | null;
  setTargetId: (id: string | null) => void;
  /** Dano extra marcado para o próximo ataque, com o tipo escolhido. */
  riders: ReadonlyMap<string, DamageType | undefined>;
  setRider: (id: string, on: boolean, damageType?: DamageType) => void;
  /** Opções trocadas por dados de cada dano extra marcado (Cunning Strike; nota 0085). */
  riderOptions: ReadonlyMap<string, readonly string[]>;
  setRiderOption: (riderId: string, optionId: string, on: boolean) => void;
  /** De onde vem o próximo ataque (nota 0104): a ação Attack, o ataque extra da Light ou outro. */
  use: AttackUse;
  setUse: (u: AttackUse) => void;
  /** Outro tipo de dano no próximo ataque (arma do pacto, Empowered Strikes); `null`, o do ataque. */
  damageType: DamageType | null;
  setDamageType: (t: DamageType | null) => void;
  /** A maestria que troca a da arma no próximo ataque (Tactical Master; nota 0105); `null`, a da arma. */
  mastery: WeaponMastery | null;
  setMastery: (m: WeaponMastery | null) => void;
  error: string | null;
}

export function useRoller(characterId: string, prepareManual?: (request: ManualThrowRequest, presentation: ManualThrowPresentation) => void): RollState {
  const [declared, setDeclared] = useState<Declared>('normal');
  const [secret, setSecret] = useState(false);
  const [versatile, setVersatile] = useState(false);
  // O alvo segue o marcado no mapa (nota 0310). Conferir aqui os tokens vale também nos favoritos e no item, sem a barra na tela.
  const table = useTable();
  const state = table.status === 'table' ? table.view.state : undefined;
  const [target, setTarget] = useTargetChoice(Object.values(state?.tokens ?? {}).filter((t) => t.mapId === state?.activeMapId && t.characterId !== characterId).map((t) => t.id));
  const targetId = target === '' ? null : target;
  const setTargetId = (id: string | null): void => { setTarget(id ?? ''); };
  const [riders, setRiders] = useState<ReadonlyMap<string, DamageType | undefined>>(new Map());
  const [riderOptions, setRiderOptions] = useState<ReadonlyMap<string, readonly string[]>>(new Map());
  const [use, setUse] = useState<AttackUse>('attack');
  const [damageType, setDamageType] = useState<DamageType | null>(null);
  const [mastery, setMastery] = useState<WeaponMastery | null>(null);
  const [error, setError] = useState<string | null>(null);
  const visibility = secret ? ('gm' as const) : ('public' as const);
  const declaredFlags = {
    ...(declared === 'advantage' ? { advantage: true } : {}),
    ...(declared === 'disadvantage' ? { disadvantage: true } : {}),
  };
  const performAttack = ({ instanceId, name, riders: available, damageTypes, mastery: weaponMastery }: DerivedSheet['attacks'][number], manual = false): void => {
    const stage = manual ? prepareManual : undefined;
    if (targetId === null) {
      const target = { kind: 'attack', instanceId } as const;
      if (stage) stage({ characterId, target, ...declaredFlags, visibility }, { label: name, onRolled: () => { setDeclared('normal'); } });
      else roller.roll(target);
      return;
    }
    // Só o que este ataque tem; sem tipo escolhido, vai o primeiro.
    const chosen = available
      .filter((r) => r.mode === 'choice' && riders.has(r.id))
      .map((r) => {
        const options = (riderOptions.get(r.id) ?? []).filter((id) => r.options?.list.some((o) => o.id === id) === true);
        return { id: r.id, ...(r.types.length > 1 ? { damageType: riders.get(r.id) ?? r.types[0] } : {}), ...(options.length > 0 ? { options: [...options] } : {}) };
      });
    // Só o que este ataque permite: o tipo entre os dele, a troca numa arma de maestria.
    const otherType = damageType !== null && damageTypes?.includes(damageType) === true ? damageType : undefined;
    const swap = mastery !== null && weaponMastery?.available === true ? mastery : undefined;
    const data = {
        attacker: { characterId, instanceId },
        targetTokenId: targetId,
        ...declaredFlags,
        visibility,
        ...(chosen.length > 0 ? { riders: chosen } : {}),
        ...(use !== 'attack' ? { use } : {}),
        ...(otherType !== undefined ? { damageType: otherType } : {}),
        ...(swap !== undefined ? { mastery: swap } : {}),
    } satisfies IntentData<'attack.make'>;
    const onRolled = () => {
      setError(null);
      setDeclared('normal');
      setUse('attack');
      setMastery(null);
      setRiders(new Map());
      setRiderOptions(new Map());
    };
    if (stage) stage(data, { label: name, onRolled });
    else void sendIntent({ kind: 'attack.make', data }).then(refused => {
      if (refused) setError(refused);
      else onRolled();
    });
  };
  const damageData = (instanceId: string, critical: boolean): IntentData<'roll.damage'> =>
    ({ characterId, instanceId, ...(critical ? { critical } : {}), ...(versatile ? { versatile } : {}), visibility });
  const roller: Roller = {
    attack: (attack) => { performAttack(attack); },
    ...(prepareManual ? { attackManual: (attack: DerivedSheet['attacks'][number]) => { performAttack(attack, true); } } : {}),
    roll: (target, mode = declared) => {
      const flags = mode === 'advantage' ? { advantage: true } : mode === 'disadvantage' ? { disadvantage: true } : {};
      void sendIntent({
        kind: 'roll.d20',
        data: {
          characterId,
          target,
          ...flags,
          visibility,
        },
      }).then((refused) => {
        setError(refused);
        // A vantagem declarada vale para uma rolagem.
        if (!refused) setDeclared('normal');
      });
    },
    damage: (instanceId, critical) => {
      void sendIntent({ kind: 'roll.damage', data: damageData(instanceId, critical) }).then(setError);
    },
    ...(prepareManual ? { damageManual: (instanceId: string, critical: boolean, name: string) => {
      prepareManual(damageData(instanceId, critical), {
        label: (critical ? 'Dano crítico: ' : 'Dano: ') + name, onRolled: () => { setError(null); },
      });
    } } : {}),
  };
  const setRider = (id: string, on: boolean, damageType?: DamageType): void => {
    const next = new Map(riders);
    if (on) next.set(id, damageType);
    else next.delete(id);
    setRiders(next);
  };
  const setRiderOption = (riderId: string, optionId: string, on: boolean): void => {
    const current = riderOptions.get(riderId) ?? [];
    const next = new Map(riderOptions);
    next.set(riderId, on ? [...current.filter((id) => id !== optionId), optionId] : current.filter((id) => id !== optionId));
    setRiderOptions(next);
  };
  return { roller, declared, setDeclared, secret, setSecret, versatile, setVersatile, targetId, setTargetId, riders, setRider, riderOptions, setRiderOption, use, setUse, damageType, setDamageType, mastery, setMastery, error };
}

const DECLARED: readonly { value: Declared; label: string }[] = [
  { value: 'normal', label: 'Normal' },
  { value: 'advantage', label: 'Vantagem' },
  { value: 'disadvantage', label: 'Desvantagem' },
];

/** O dano extra à escolha de algum dos ataques, sem repetir. */
export function choiceRiders(sheet: DerivedSheet): AttackRider[] {
  const all = sheet.attacks.flatMap((a) => a.riders.filter((r) => r.mode === 'choice'));
  return all.filter((r, j) => all.findIndex((x) => x.id === r.id) === j);
}

/** As opções de um dano extra marcado, cada uma pagando dados dele (Cunning Strike; nota 0085). O Host confere o custo. */
function RiderOptions({ rider, state }: { rider: AttackRider; state: RollState }) {
  const options = rider.options;
  if (!options) return null;
  const picked = state.riderOptions.get(rider.id) ?? [];
  return (
    <span className="rider-options" role="group" aria-label={`Opções de ${rider.name}`}>
      {options.list.map((o) => {
        const on = picked.includes(o.id);
        const full = !on && picked.length >= options.max;
        return (
          <label key={o.id} className="check" title={o.available ? undefined : `Precisa de ${o.requires?.name ?? 'um item'} no inventário`}>
            <input
              type="checkbox"
              checked={on}
              disabled={!o.available || full}
              onChange={(e) => {
                state.setRiderOption(rider.id, o.id, e.target.checked);
              }}
            />
            {o.name}
            {o.dice > 0 ? ` (−${String(o.dice)} dado${o.dice > 1 ? 's' : ''})` : ''}
          </label>
        );
      })}
      {options.max > 1 && <span className="hint">até {options.max}</span>}
    </span>
  );
}

/** Opções da próxima rolagem: Vantagem/Desvantagem declarada, secreta, duas mãos. */
const USES: readonly { value: AttackUse; label: string; title: string }[] = [
  { value: 'attack', label: 'Ação Attack', title: 'Conta nos ataques da ação Attack do turno (Extra Attack)' },
  { value: 'light', label: 'Ataque extra (Light)', title: 'Ação Bônus com outra arma Light: sem o modificador no dano, a menos que tenha Two-Weapon Fighting' },
  { value: 'other', label: 'Outro', title: 'Reação, ataque de oportunidade ou característica: não conta' },
];

export function RollToolbar({
  state,
  hasVersatile,
  targets,
  riders,
  damageTypes = [],
  masterySwap = [],
}: {
  state: RollState;
  hasVersatile: boolean;
  targets: readonly TargetOption[];
  riders: readonly AttackRider[];
  /** Outros tipos de dano à escolha nos ataques: a arma do pacto (nota 0104), o Empowered Strikes (nota 0105). */
  damageTypes?: readonly DamageType[];
  /** As maestrias que trocam a da arma (Tactical Master; nota 0105). */
  masterySwap?: readonly WeaponMastery[];
}) {
  // Alvo que saiu do mapa deixa de valer.
  const targetId = state.targetId !== null && targets.some((t) => t.id === state.targetId) ? state.targetId : '';
  return (
    <div className="roll-toolbar">
      <label>
        Alvo dos ataques
        <select
          value={targetId}
          onChange={(e) => {
            state.setTargetId(e.target.value === '' ? null : e.target.value);
          }}
        >
          <option value="">sem alvo (só rolar)</option>
          {targets.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      </label>
      <span className="hint">Próxima rolagem:</span>
      <div className="method-tabs">
        {DECLARED.map((d) => (
          <button
            key={d.value}
            type="button"
            className={`pill${state.declared === d.value ? ' active' : ''}`}
            title={d.value === 'normal' ? undefined : 'Circunstância que a ficha não sabe (ou concedida pelo mestre); vale para uma rolagem e se anula com a oposta'}
            onClick={() => {
              state.setDeclared(d.value);
            }}
          >
            {d.label}
          </button>
        ))}
      </div>
      <label className="check">
        <input
          type="checkbox"
          checked={state.secret}
          onChange={(e) => {
            state.setSecret(e.target.checked);
          }}
        />
        secreta (só o mestre vê)
      </label>
      {hasVersatile && (
        <label className="check">
          <input
            type="checkbox"
            checked={state.versatile}
            onChange={(e) => {
              state.setVersatile(e.target.checked);
            }}
          />
          duas mãos (Versatile)
        </label>
      )}
      {targetId !== '' && (
        <label>
          Próximo ataque
          <select
            value={state.use}
            title={USES.find((u) => u.value === state.use)?.title}
            onChange={(e) => {
              state.setUse(USES.find((u) => u.value === e.target.value)?.value ?? 'attack');
            }}
          >
            {USES.map((u) => (
              <option key={u.value} value={u.value} title={u.title}>
                {u.label}
              </option>
            ))}
          </select>
        </label>
      )}
      {targetId !== '' && masterySwap.length > 0 && (
        <label title="Tactical Master: troca a maestria de uma arma cuja maestria você usa, só no próximo ataque">
          Maestria do próximo ataque
          <select
            value={state.mastery ?? ''}
            onChange={(e) => {
              state.setMastery(masterySwap.find((m) => m === e.target.value) ?? null);
            }}
          >
            <option value="">a da arma</option>
            {masterySwap.map((m) => (
              <option key={m} value={m}>
                {MASTERY_LABEL[m]}
              </option>
            ))}
          </select>
        </label>
      )}
      {targetId !== '' && damageTypes.length > 0 && (
        <label title="Arma do pacto ou Empowered Strikes: vale nos ataques que permitem o tipo">
          Tipo de dano
          <select
            value={state.damageType ?? ''}
            onChange={(e) => {
              state.setDamageType(damageTypes.find((t) => t === e.target.value) ?? null);
            }}
          >
            <option value="">o do ataque</option>
            {damageTypes.map((t) => (
              <option key={t} value={t}>
                {DAMAGE_LABEL[t]}
              </option>
            ))}
          </select>
        </label>
      )}
      {targetId !== '' && riders.length > 0 && (
        <fieldset className="attack-riders">
          <legend>Dano extra no próximo ataque</legend>
          {riders.map((r) => (
            <span key={r.id} className="check">
              <label className="check" title={r.note}>
                <input
                  type="checkbox"
                  checked={state.riders.has(r.id)}
                  onChange={(e) => {
                    state.setRider(r.id, e.target.checked, r.types.length > 1 ? r.types[0] : undefined);
                  }}
                />
                {r.name} (+{r.dice}
                {r.oncePerTurn ? ', 1×/turno' : ''}
                {r.forgoAdvantage ? ', sem Vantagem' : ''}
                {r.cost ? ', gasta um uso' : ''})
              </label>
              {state.riders.has(r.id) && r.types.length > 1 && (
                <select
                  aria-label={`Tipo de dano de ${r.name}`}
                  value={state.riders.get(r.id) ?? r.types[0]}
                  onChange={(e) => {
                    state.setRider(r.id, true, r.types.find((t) => t === e.target.value));
                  }}
                >
                  {r.types.map((t) => (
                    <option key={t} value={t}>
                      {DAMAGE_LABEL[t]}
                    </option>
                  ))}
                </select>
              )}
              {state.riders.has(r.id) && r.options && <RiderOptions rider={r} state={state} />}
            </span>
          ))}
        </fieldset>
      )}
      {state.error && (
        <p className="error" role="alert">
          {state.error}
        </p>
      )}
    </div>
  );
}

/** Botão pequeno de rolar (d20). */
export function RollButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" className="roll-button" title={label} aria-label={label} onClick={onClick}>
      d20
    </button>
  );
}
