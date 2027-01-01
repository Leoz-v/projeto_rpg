import { canUseSheet } from '../../../shared/sheet-access';
import { type ReactNode, useEffect, useState } from 'react';
import type { DamageType, DerivedSheet, SheetFeatureUse } from 'rules-engine';
import { availableUses } from 'rules-engine/resources';
import { availableSpellSlots } from 'rules-engine/spell-slots';
import { startAreaPlacement } from '../store/area-placement';
import type { ChatEntry, IntentData, Role, SessionCharacter, SessionState } from '../../../shared/protocol';
import { sendIntent } from '../store/table';
import { useFollowedChoice, useMarkedTargets, useTargetSelection } from './marked-targets';
import { FormControl } from './Forms';
import { CONDITION_LABEL, DAMAGE_LABEL } from './sheet-labels';

/** Usar características da ficha (nota 0078): o Host gasta o recurso, rola e aplica. */

const SELF = 'self';

export function FeatureUses({ character, sheet, state, onlyIds }: {
  character: SessionCharacter; sheet: DerivedSheet; state: SessionState; onlyIds?: readonly string[];
}) {
  const [openId, setOpenId] = useState<string | null>(() => onlyIds?.length === 1 ? onlyIds[0] ?? null : null);
  const [error, setError] = useState<string | null>(null);
  // A forma (Wild Shape; nota 0121) vem junto no painel completo de Ações, não no controle de uma atividade alheia.
  if (sheet.featureUses.length === 0 && !onlyIds) return <FormControl character={character} sheet={sheet} state={state} />;
  // Os usos só do descanso curto aparecem durante ele (Sorcerous Restoration; nota 0109).
  const resting = state.rest?.kind === 'short' && state.rest.characterIds.includes(character.id);
  const available = sheet.featureUses.filter(use => (onlyIds === undefined || onlyIds.includes(use.id)) &&
    use.onHit === undefined && (use.during !== 'short_rest' || resting));
  const run = (intent: Parameters<typeof sendIntent>[0], done?: () => void): void => {
    void sendIntent(intent).then((refused) => {
      setError(refused);
      if (!refused) done?.();
    });
  };
  return (
    <>
    {!onlyIds && <FormControl character={character} sheet={sheet} state={state} />}
    <section className="feature-uses" aria-label="Características">
      <h3>Usar características</h3>
      {onlyIds && !available.length && <p className="hint">Esta atividade não está disponível agora.</p>}
      <ul className="items">
        {available.map((use) => {
          const active = character.adjustments.find((a) => a.feature?.id === use.id);
          const resource = use.cost ? sheet.resources.find((r) => r.id === use.cost?.resourceId) : undefined;
          const left = resource ? availableUses(resource.max, character.resourcesSpent, resource.id) : undefined;
          // Sem usos, o outro custo (Sorcery Incarnate; nota 0109).
          const fallback = use.cost?.fallback;
          const fallbackResource = fallback ? sheet.resources.find((r) => r.id === fallback.resourceId) : undefined;
          const fallbackLeft = fallbackResource ? availableUses(fallbackResource.max, character.resourcesSpent, fallbackResource.id) : 0;
          const onFallback = fallback !== undefined && left !== undefined && left < (use.cost?.amount ?? 0) && fallbackLeft >= fallback.amount;
          const enough = left === undefined || left >= (use.cost?.amount ?? 0) || onFallback;
          // O alvo de quem age no marcado (Quivering Palm; nota 0085) já está decidido.
          const mark = use.marked !== undefined ? character.marks[use.marked] : undefined;
          const simple = use.marked !== undefined || (use.targets === 'self' && !isPool(use) && !needsWeapon(use) && !converts(use));
          return (
            <li key={use.id} className={active ? 'active' : ''}>
              <span className="item-name" title={use.note}>
                {use.name}
                {use.action !== undefined && <span className="hint"> · {use.action}</span>}
                {left !== undefined && resource && (
                  <span className="hint">
                    {' '}
                    · {left}/{resource.max}
                  </span>
                )}
                {onFallback && fallbackResource && <span className="hint"> · sem usos: {fallback.amount} de {fallbackResource.name}</span>}
                {active && <span className="tag">ativa</span>}
                {use.marked !== undefined && <span className="hint"> · {mark ? `em ${mark.targetName}` : 'ninguém marcado'}</span>}
              </span>
              <span className="item-actions">
                <button
                  type="button"
                  className="small"
                  aria-label={`Usar ${use.name}`}
                  disabled={!enough || (left === 0 && !onFallback) || (use.marked !== undefined && !mark)}
                  onClick={() => {
                    if (simple) run({ kind: 'feature.use', data: { characterId: character.id, featureId: use.id } });
                    else setOpenId(openId === use.id ? null : use.id);
                  }}
                >
                  Usar
                </button>
                {use.area && (
                  <button
                    type="button"
                    className="small secondary"
                    title="Pôr a área no mapa (de novo, para mover)"
                    onClick={() => {
                      const area = use.area;
                      if (!area) return;
                      const own = Object.values(state.tokens).find((t) => t.characterId === character.id && t.mapId === state.activeMapId);
                      startAreaPlacement({ area, label: use.name, source: { characterId: character.id, featureId: use.id }, ...(own ? { fromTokenId: own.id } : {}) });
                    }}
                  >
                    Área no mapa
                  </button>
                )}
                {active && (
                  <button type="button" className="small secondary" aria-label={`Encerrar ${use.name}`} onClick={() => { run({ kind: 'adjustment.remove', data: { characterId: character.id, adjustmentId: active.id } }); }}>
                    Encerrar
                  </button>
                )}
              </span>
              {openId === use.id && !simple && (
                <UseForm
                  character={character}
                  sheet={sheet}
                  state={state}
                  use={use}
                  left={left}
                  onUse={(data) => {
                    run({ kind: 'feature.use', data: { characterId: character.id, featureId: use.id, ...data } }, () => {
                      setOpenId(null);
                    });
                  }}
                />
              )}
            </li>
          );
        })}
      </ul>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
    </>
  );
}

const isPool = (use: SheetFeatureUse): boolean => use.parts.some((p) => p.kind === 'pool_heal' || p.kind === 'pool_restore');
const needsWeapon = (use: SheetFeatureUse): boolean => use.parts.some((p) => p.kind === 'buff' && p.weapon === true);
/** Pede uma escolha de espaço ou de quantidade (nota 0111): o espaço que paga, os usos convertidos, os espaços a recuperar. */
const converts = (use: SheetFeatureUse): boolean =>
  use.slotCost !== undefined || use.parts.some((p) => (p.kind === 'create_slot' && p.perUse !== undefined) || (p.kind === 'recover_slots' && p.levels !== undefined));

type UseData = Omit<IntentData<'feature.use'>, 'characterId' | 'featureId'>;
type PoolCondition = NonNullable<UseData['conditions']>[number];

function UseForm({ character, sheet, state, use, left, onUse }: { character: SessionCharacter; sheet: DerivedSheet; state: SessionState; use: SheetFeatureUse; left: number | undefined; onUse: (data: UseData) => void }) {
  // Bardic Inspiration: só outro personagem guarda o dado (nota 0079).
  const inspires = use.parts.some((p) => p.kind === 'inspire');
  const others = Object.values(state.tokens).filter((t) => t.mapId === state.activeMapId && t.characterId !== character.id && (!inspires || t.characterId !== null));
  const weapons = sheet.attacks.filter((a) => a.kind === 'melee');
  const split = use.parts.find((p) => p.kind === 'split_heal');
  const chosenHeal = use.parts.some((p) => p.kind === 'heal' && p.chosen);
  // A cura dividida pode incluir quem usa ("which can include you").
  const candidates = split || chosenHeal ? [...Object.values(state.tokens).filter((t) => t.mapId === state.activeMapId && t.characterId === character.id), ...others] : others;
  // O alvo marcado no mapa (nota 0310) só entra sozinho no que age nos outros: uma cura não vai para o inimigo marcado.
  const aimed = inspires || use.parts.some((p) => p.kind === 'save');
  const marked = useMarkedTargets(others.map((t) => t.id));
  const [choice, setTarget] = useFollowedChoice<string>(aimed ? marked : []);
  const target = choice ?? (aimed ? marked[0] : undefined) ?? (inspires ? (others[0]?.id ?? '') : SELF);
  // Vários alvos (Breath Weapon, Turn Undead; nota 0082): marcados na lista, até o limite.
  const many = use.targets === 'many';
  const [picked, setPicked] = useTargetSelection(candidates.map((t) => t.id), use.maxTargets);
  const damageChoices = use.parts.flatMap((p) => (p.kind === 'save' && Array.isArray(p.damage?.type) ? p.damage.type : []));
  const [damageType, setDamageType] = useState<DamageType | ''>(damageChoices[0] ?? '');
  const [amount, setAmount] = useState('0');
  const [conditions, setConditions] = useState<PoolCondition[]>([]);
  const [weapon, setWeapon] = useState(weapons[0]?.instanceId ?? '');
  const pool = isPool(use);
  const restores = use.parts.flatMap((p) => (p.kind === 'pool_restore' ? p.conditions.map((c) => ({ condition: c, cost: p.cost })) : []));
  const value = Math.max(0, Math.floor(Number(amount) || 0));
  const total = value + conditions.reduce((sum, c) => sum + (restores.find((r) => r.condition === c)?.cost ?? 0), 0);
  // Recursos convertidos (nota 0111): o espaço que paga, os usos convertidos num espaço, os espaços a recuperar.
  const pools = availableSpellSlots(sheet.spellcasting, character.spellSlotsSpent);
  const payable = use.slotCost
    ? [...pools.levels.map((p) => ({ key: String(p.level), slot: { level: p.level } as const, level: p.level, available: p.available })), ...(pools.pact ? [{ key: 'pact', slot: 'pact' as const, level: pools.pact.level, available: pools.pact.available }] : [])].filter(
        (p) => p.available > 0 && use.slotCost !== undefined && p.level >= use.slotCost.minLevel && p.level <= use.slotCost.maxLevel,
      )
    : [];
  const [slotKey, setSlotKey] = useState(payable[0]?.key ?? '');
  const paying = payable.find((p) => p.key === slotKey);
  const perUse = use.parts.find((p) => p.kind === 'create_slot')?.perUse;
  const perUseResource = perUse ? sheet.resources.find((r) => r.id === perUse.resource) : undefined;
  const perUseLeft = perUseResource ? availableUses(perUseResource.max, character.resourcesSpent, perUseResource.id) : 0;
  const recover = use.parts.find((p) => p.kind === 'recover_slots' && p.levels !== undefined);
  const recoverBudget = recover?.kind === 'recover_slots' ? (recover.levels ?? 0) : 0;
  const spentPools = recover?.kind === 'recover_slots' ? pools.levels.filter((p) => p.available < p.total && p.level <= (recover.maxSlotLevel ?? 9)) : [];
  const [recovering, setRecovering] = useState<Record<number, number>>({});
  const recoverLevels = Object.entries(recovering).flatMap(([level, count]) => Array.from({ length: count }, () => Number(level)));
  const recoverTotal = recoverLevels.reduce((sum, l) => sum + l, 0);
  // Cura dividida (Preserve Life; nota 0112): quanto cada alvo marcado recebe.
  const splitTotal = split?.kind === 'split_heal' ? split.total : 0;
  const [shares, setShares] = useState<Record<string, number>>({});
  const shareSum = picked.reduce((sum, id) => sum + (shares[id] ?? 0), 0);
  // Land's Aid (nota 0114): a cura vai numa criatura escolhida à parte.
  const [healed, setHealed] = useState('');
  return (
    <form
      className="item-use stack"
      aria-label={`Usar ${use.name}`}
      onSubmit={(e) => {
        e.preventDefault();
        onUse({
          ...(use.targets === 'one' && target !== SELF && others.some((t) => t.id === target) ? { targetTokenId: target } : {}),
          ...(many ? { targetTokenIds: picked } : {}),
          ...(damageChoices.length > 0 && damageType !== '' ? { damageType } : {}),
          ...(pool ? { amount: value, conditions } : {}),
          ...(needsWeapon(use) && weapon !== '' ? { weaponId: weapon } : {}),
          ...(paying ? { slot: paying.slot } : {}),
          ...(perUse ? { amount: value } : {}),
          ...(recover ? { slots: recoverLevels } : {}),
          ...(split ? { amounts: picked.map((id) => shares[id] ?? 0) } : {}),
          ...(chosenHeal && healed !== '' ? { targetTokenId: healed } : {}),
        });
      }}
    >
      {use.targets === 'one' && (
        <label>
          Alvo
          <select value={target} onChange={(e) => { setTarget(e.target.value); }}>
            {!inspires && <option value={SELF}>{character.name} (quem usa)</option>}
            {inspires && others.length === 0 && <option value="">nenhum outro personagem no mapa</option>}
            {others.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {many && (
        <fieldset className="stack">
          <legend>
            Alvos{use.maxTargets !== undefined && ` (até ${use.maxTargets})`}
          </legend>
          {candidates.length === 0 && <p className="hint">Nenhum outro token no mapa</p>}
          {candidates.map((t) => (
            <label key={t.id} className="check">
              <input
                type="checkbox"
                checked={picked.includes(t.id)}
                disabled={!picked.includes(t.id) && use.maxTargets !== undefined && picked.length >= use.maxTargets}
                onChange={(e) => {
                  setPicked(e.target.checked ? [...picked, t.id] : picked.filter((id) => id !== t.id));
                }}
              />
              {t.name}
            </label>
          ))}
        </fieldset>
      )}
      {damageChoices.length > 0 && (
        <label>
          Tipo de dano
          <select value={damageType} onChange={(e) => { setDamageType(e.target.value as DamageType); }}>
            {damageChoices.map((d) => (
              <option key={d} value={d}>
                {DAMAGE_LABEL[d]}
              </option>
            ))}
          </select>
        </label>
      )}
      {pool && (
        <label>
          PV a curar{left !== undefined && ` (reserva: ${left})`}
          <input type="number" min={0} max={left} value={amount} onChange={(e) => { setAmount(e.target.value); }} />
        </label>
      )}
      {restores.map((r) => (
        <label key={r.condition} className="check">
          <input
            type="checkbox"
            checked={conditions.includes(r.condition)}
            onChange={(e) => {
              setConditions(e.target.checked ? [...conditions, r.condition] : conditions.filter((c) => c !== r.condition));
            }}
          />
          tirar {CONDITION_LABEL[r.condition]} ({r.cost})
        </label>
      ))}
      {needsWeapon(use) && (
        <label>
          Arma
          <select value={weapon} onChange={(e) => { setWeapon(e.target.value); }}>
            {weapons.map((a) => (
              <option key={a.instanceId} value={a.instanceId}>
                {a.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {chosenHeal && (
        <label>
          Quem recupera PV
          <select value={healed} onChange={(e) => { setHealed(e.target.value); }}>
            <option value="">escolha…</option>
            {candidates.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {split && picked.length > 0 && (
        <fieldset className="stack">
          <legend>
            Cura de cada um ({shareSum}/{splitTotal} PV)
          </legend>
          {picked.map((id) => (
            <label key={id}>
              {candidates.find((t) => t.id === id)?.name ?? id}
              <input
                type="number"
                min={0}
                max={splitTotal}
                value={shares[id] ?? 0}
                onChange={(e) => {
                  setShares({ ...shares, [id]: Math.max(0, Math.floor(Number(e.target.value) || 0)) });
                }}
              />
            </label>
          ))}
        </fieldset>
      )}
      {use.slotCost && (
        <label>
          Espaço de magia
          <select value={slotKey} onChange={(e) => { setSlotKey(e.target.value); }}>
            {payable.length === 0 && <option value="">nenhum espaço disponível</option>}
            {payable.map((p) => (
              <option key={p.key} value={p.key}>
                {p.key === 'pact' ? `Pacto (${p.level}º)` : `${p.level}º círculo`} ({p.available})
              </option>
            ))}
          </select>
        </label>
      )}
      {perUse && perUseResource && (
        <label>
          Usos de {perUseResource.name} (até {perUseLeft}; {perUse.levels} círculo(s) cada)
          <input type="number" min={1} max={perUseLeft} value={amount} onChange={(e) => { setAmount(e.target.value); }} />
        </label>
      )}
      {recover && (
        <fieldset className="stack">
          <legend>
            Espaços a recuperar ({recoverTotal}/{recoverBudget} círculos)
          </legend>
          {spentPools.length === 0 && <p className="hint">Nenhum espaço gasto que possa voltar</p>}
          {spentPools.map((p) => {
            const count = recovering[p.level] ?? 0;
            return (
              <label key={p.level}>
                {p.level}º círculo (gastos: {p.total - p.available})
                <input
                  type="number"
                  min={0}
                  max={p.total - p.available}
                  value={count}
                  onChange={(e) => {
                    setRecovering({ ...recovering, [p.level]: Math.max(0, Math.min(p.total - p.available, Math.floor(Number(e.target.value) || 0))) });
                  }}
                />
              </label>
            );
          })}
        </fieldset>
      )}
      <button
        type="submit"
        className="small"
        disabled={
          (pool && (total < 1 || (left !== undefined && total > left))) ||
          (inspires && target === '') ||
          (many && picked.length === 0) ||
          (use.slotCost !== undefined && !paying) ||
          (perUse !== undefined && (value < 1 || value > perUseLeft || value * perUse.levels > 9)) ||
          (recover !== undefined && (recoverLevels.length === 0 || recoverTotal > recoverBudget)) ||
          (split !== undefined && (shareSum < 1 || shareSum > splitTotal)) ||
          (chosenHeal && healed === '')
        }
      >
        Confirmar{pool && ` (gasta ${total})`}
      </button>
    </form>
  );
}

export function FeatureUsedBody({ entry, header }: { entry: Extract<ChatEntry, { kind: 'feature_used' }>; header: ReactNode }) {
  return (
    <li className="entry item-used">
      {header}
      <p>
        <span className="roll-label">{entry.characterName}</span> usou {entry.featureName}
        {entry.action !== undefined && <span className="hint"> ({entry.action})</span>}
      </p>
      {entry.duration !== undefined && <p className="hint">Duração: {entry.duration}</p>}
      {entry.notes.map((n, i) => (
        <p key={i} className="hint">
          {n}
        </p>
      ))}
    </li>
  );
}

/** Quantas entradas do fim do chat ainda oferecem as características do acerto (o turno de agora, não o de horas atrás). */
const RECENT_ENTRIES = 15;

/**
 * Embaixo de um ataque que acertou (nota 0083): as características que se
 * usam no acerto (Stunning Strike, Open Hand Technique), para quem atacou e o
 * mestre. O Host confere o resto (arma, uma vez por turno, Flurry of Blows).
 */
export function StrikeFeatureActions({ entry, state, viewer }: { entry: Extract<ChatEntry, { kind: 'attack_roll' }>; state: SessionState; viewer: { playerId: string; role: Role } }) {
  const [uses, setUses] = useState<SheetFeatureUse[]>([]);
  /** O nome de cada dano extra do ataque, pelo id (o `rider` da característica). */
  const [riders, setRiders] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  /** O segundo alvo (Horde Breaker, Superior Hunter's Prey; nota 0106). */
  const [second, setSecond] = useState('');
  const characterId = entry.weapon?.characterId;
  const character = characterId !== undefined ? state.characters[characterId] : undefined;
  const recent = state.chat.slice(-RECENT_ENTRIES).some((e) => e.id === entry.id);
  const open = recent && character !== undefined && (viewer.role === 'gm' || canUseSheet(character, viewer.playerId));
  const spent = JSON.stringify(character?.resourcesSpent ?? {});
  useEffect(() => {
    let alive = true;
    if (!open || characterId === undefined) return;
    void window.vtt.characterSheet(characterId).then((result) => {
      if (!alive || !result.ok) return;
      const sheet = result.value.sheet;
      setUses((sheet?.featureUses ?? []).filter((u) => u.onHit !== undefined));
      const attack = sheet?.attacks.find((a) => a.instanceId === entry.weapon?.instanceId);
      setRiders(Object.fromEntries((attack?.riders ?? []).map((r) => [r.id, r.name])));
    });
    return () => {
      alive = false;
    };
  }, [open, characterId, spent, entry.weapon?.instanceId]);
  if (!open) return null;
  const used = new Set(state.chat.flatMap((e) => (e.kind === 'feature_used' && e.attackOf === entry.id && e.featureId !== undefined ? [e.featureId] : [])));
  const groupOf = (u: SheetFeatureUse): string => u.onHit?.group ?? u.id;
  const usedGroups = new Set(uses.filter((u) => used.has(u.id)).map(groupOf));
  const unarmed = entry.weapon?.instanceId === 'unarmed';
  const sources = new Set(entry.damage?.groups.map((g) => g.source) ?? []);
  const shown = uses.filter((u) => {
    const onHit = u.onHit;
    if (!onHit || usedGroups.has(groupOf(u))) return false;
    if (!entry.hit && onHit.miss !== true) return false;
    if (onHit.attacks === 'unarmed' && !unarmed) return false;
    const rider = onHit.rider !== undefined ? riders[onHit.rider] : undefined;
    return onHit.rider === undefined || (rider !== undefined && sources.has(rider));
  });
  if (shown.length === 0) return null;
  const original = state.tokens[entry.targetTokenId];
  const others = Object.values(state.tokens).filter((t) => t.id !== entry.targetTokenId && t.mapId === original?.mapId && !t.dead);
  const needsSecond = shown.some((u) => u.onHit?.secondTarget !== undefined);
  return (
    <li className="entry">
      <div className="proposal">
        {needsSecond && (
          <select aria-label="Outra criatura" value={second} onChange={(e) => { setSecond(e.target.value); }}>
            <option value="">Outra criatura…</option>
            {others.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        )}
        {shown.map((u) => (
          <button
            key={u.id}
            type="button"
            className="small"
            title={u.note}
            disabled={u.onHit?.secondTarget !== undefined && second === ''}
            onClick={() => {
              const targetTokenId = u.onHit?.secondTarget !== undefined && second !== '' ? second : undefined;
              void sendIntent({ kind: 'feature.use', data: { characterId: character.id, featureId: u.id, entryId: entry.id, ...(targetTokenId !== undefined ? { targetTokenId } : {}) } }).then(setError);
            }}
          >
            {u.name}
          </button>
        ))}
      </div>
      {error !== null && <p className="error">{error}</p>}
    </li>
  );
}
