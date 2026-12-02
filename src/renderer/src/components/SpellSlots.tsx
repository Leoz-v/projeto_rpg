import { type ReactNode, useState } from 'react';
import type { DerivedSheet } from 'rules-engine';
import { availableUses } from 'rules-engine/resources';
import { availableSpellSlots, type SlotPool } from 'rules-engine/spell-slots';
import type { ChatEntry, SessionCharacter, SpellSlotRef } from '../../../shared/protocol';
import { sendIntent } from '../store/table';

/**
 * Espaços de magia na ficha (nota 0051): os disponíveis de cada círculo e da
 * Magia de Pacto, com gastar e recuperar. Os descansos devolvem no Host. Com
 * o Font of Magic (nota 0109), o espaço vira pontos e os pontos criam espaços.
 */

export function SpellSlotsControl({
  character,
  spellcasting,
  canEdit,
  conversion,
  resources = [],
}: {
  character: SessionCharacter;
  spellcasting: { slots: readonly number[]; pactSlots?: { count: number; level: number } | undefined };
  canEdit: boolean;
  conversion?: DerivedSheet['slotConversion'];
  resources?: DerivedSheet['resources'];
}) {
  const [error, setError] = useState<string | null>(null);
  const [createLevel, setCreateLevel] = useState('');
  const { levels, pact } = availableSpellSlots(spellcasting, character.spellSlotsSpent);
  const points = conversion ? resources.find((r) => r.id === conversion.resourceId) : undefined;
  const pointsLeft = points ? availableUses(points.max, character.resourcesSpent, points.id) : 0;
  const created: Readonly<Partial<Record<string, number>>> = character.spellSlotsSpent.created ?? {};
  if (levels.length === 0 && !pact && !conversion) return null;
  const send = (kind: 'spell_slot.spend' | 'spell_slot.restore' | 'spell_slot.convert', slot: SpellSlotRef): void => {
    void sendIntent({ kind, data: { characterId: character.id, slot } }).then(setError);
  };
  const create = (): void => {
    const level = Number(createLevel);
    if (!level) return;
    void sendIntent({ kind: 'spell_slot.create', data: { characterId: character.id, level } }).then((refused) => {
      setError(refused);
      if (!refused) setCreateLevel('');
    });
  };
  const option = conversion?.create.find((c) => String(c.slotLevel) === createLevel);
  const row = (label: string, pool: SlotPool, slot: SpellSlotRef) => (
    <li key={label} className="slot-row">
      <span className="slot-label">{label}</span>
      <span className="slot-pips" aria-label={`${pool.available} de ${pool.total} disponíveis`} title={`${pool.available} de ${pool.total} disponíveis`}>
        {Array.from({ length: pool.total }, (_, i) => (
          <span key={i} className={i < pool.available ? 'pip on' : 'pip'}>
            {i < pool.available ? '◆' : '◇'}
          </span>
        ))}
      </span>
      {canEdit && (
        <>
          <button type="button" className="small" disabled={pool.available === 0} onClick={() => { send('spell_slot.spend', slot); }}>
            Gastar
          </button>
          <button type="button" className="small secondary" disabled={pool.available === pool.total} onClick={() => { send('spell_slot.restore', slot); }}>
            Recuperar
          </button>
          {points && (
            <button
              type="button"
              className="small secondary"
              disabled={pool.available === 0 || pointsLeft >= points.max}
              title={`Gasta o espaço e ganha ${pool.level} ponto(s) de ${points.name}`}
              onClick={() => { send('spell_slot.convert', slot); }}
            >
              Converter em pontos
            </button>
          )}
        </>
      )}
      {slot !== 'pact' && (created[String(slot.level)] ?? 0) > 0 && <span className="hint">{created[String(slot.level)]} criado(s)</span>}
    </li>
  );
  return (
    <div className="spell-slots">
      <ul>
        {levels.map((pool) => row(`${pool.level}º círculo`, pool, { level: pool.level }))}
        {pact && row(`Pacto (${pact.level}º)`, pact, 'pact')}
      </ul>
      {conversion && points && (
        <p className="row">
          <span className="hint">
            {points.name}: {pointsLeft}/{points.max}
          </span>
          {canEdit && conversion.create.length > 0 && (
            <>
              <select aria-label="Círculo do espaço a criar" value={createLevel} onChange={(e) => { setCreateLevel(e.target.value); }}>
                <option value="">criar espaço…</option>
                {conversion.create.map((c) => (
                  <option key={c.slotLevel} value={String(c.slotLevel)} disabled={c.cost > pointsLeft}>
                    {c.slotLevel}º círculo ({c.cost} pontos)
                  </option>
                ))}
              </select>
              <button type="button" className="small" disabled={!option || option.cost > pointsLeft} title="Ação Bônus; o espaço criado some no descanso longo" onClick={create}>
                Criar espaço
              </button>
            </>
          )}
        </p>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

export function SpellSlotBody({ entry, header }: { entry: Extract<ChatEntry, { kind: 'spell_slot' }>; header: ReactNode }) {
  const label = entry.slot === 'pact' ? 'da Magia de Pacto' : `de ${entry.slot.level}º círculo`;
  const { points } = entry;
  const text =
    entry.event === 'converted'
      ? `converteu um espaço ${label} em ${points?.amount ?? 0} ponto(s)`
      : entry.event === 'created'
        ? `criou um espaço ${label} (Ação Bônus) com ${points?.amount ?? 0} ponto(s)`
        : `${entry.event === 'spent' ? 'gastou' : 'recuperou'} um espaço ${label}`;
  return (
    <li className="entry slot-event">
      {header}
      <p>
        {entry.characterName} {text} ({entry.available}/{entry.total})
        {points && ` · ${points.resource}: ${points.left}`}
      </p>
    </li>
  );
}
