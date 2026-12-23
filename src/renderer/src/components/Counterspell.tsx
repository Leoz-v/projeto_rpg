import { type ReactNode, useEffect, useState } from 'react';
import { availableSpellSlots } from 'rules-engine/spell-slots';
import { availableUses } from 'rules-engine/resources';
import { spellReactionProfile, type SpellReactionProfile } from 'rules-engine/schemas';
import type { ChatEntry, SessionState, SpellSlotRef } from '../../../shared/protocol';
import { sendIntent } from '../store/table';

/**
 * Counterspell (nota 0138): o botão na magia conjurada para os personagens
 * de quem olha que têm a magia e um espaço de 3º círculo ou maior, e a
 * entrada da magia anulada. O Host confere a Reação, o alcance e se a magia
 * já teve efeito; aqui é só para não oferecer o que não cabe.
 */

export interface Viewer {
  playerId: string;
  role: 'gm' | 'player';
}

type CastEntry = Extract<ChatEntry, { kind: 'spell_cast' }>;

/** O id da magia no compêndio (o motor exporta `COUNTERSPELL_ID`, fora do pacote da tela). */
const COUNTERSPELL = 'counterspell';

export interface SlotCaster {
  characterId: string;
  name: string;
  spellId: string;
  spellName: string;
  profile: SpellReactionProfile;
  /** Os espaços que dão para a magia (do círculo dela ou maior), com algum disponível. */
  slots: { slot: SpellSlotRef; label: string }[];
  free?: boolean;
}

export function slotCastersFor(result: Awaited<ReturnType<typeof window.vtt.characterSheet>>, id: string, name: string,
  spent: Parameters<typeof availableSpellSlots>[1], kind: SpellReactionProfile['kind'], resources?: Record<string, number>): SlotCaster[] {
  const sheet = result.ok ? result.value.sheet : null;
  if (!result.ok || !sheet || !sheet.spellcasting.canCast) return [];
  const pools = availableSpellSlots(sheet.spellcasting, spent);
  return sheet.spellcasting.castable.flatMap((castable): SlotCaster[] => {
    const definition = result.value.spellDetails?.[castable.spellId]?.definition;
    const profile = definition && spellReactionProfile(definition);
    if (!definition || !profile || profile.kind !== kind) return [];
    const use = castable.free;
    const free = resources !== undefined && (use === 'at_will' || (typeof use === 'object' &&
      sheet.resources.some(r => r.id === use.resourceId && availableUses(r.max, resources, r.id) > 0)));
    const slots = !castable.slots ? [] : [
      ...pools.levels.filter((p) => p.level >= castable.level && p.available > 0).map((p) => ({ slot: { level: p.level }, label: `${p.level}º` })),
      ...(pools.pact && pools.pact.level >= castable.level && pools.pact.available > 0 ? [{ slot: 'pact' as const, label: `Pacto (${pools.pact.level}º)` }] : []),
    ];
    return slots.length || free ? [{ characterId: id, name, spellId: castable.spellId, spellName: definition.name, profile, slots, free }] : [];
  });
}

/**
 * Os personagens de quem olha que podem conjurar a magia `spellId` com um
 * espaço agora (pela ficha calculada no processo main): o Counterspell e o
 * Shield (nota 0141).
 */
export function useSlotCasters(state: SessionState, viewer: Viewer, kind: SpellReactionProfile['kind']): SlotCaster[] {
  const [found, setFound] = useState<SlotCaster[]>([]);
  const mine = Object.values(state.characters).filter((c) => viewer.role === 'gm' || c.ownerId === viewer.playerId);
  const key = JSON.stringify(mine.map((c) => [c.id, c.name, c.spellSlotsSpent, c.steps, c.adjustments.map((a) => a.id)]));
  useEffect(() => {
    let alive = true;
    const list = JSON.parse(key) as [string, string, Parameters<typeof availableSpellSlots>[1], ...unknown[]][];
    void Promise.all(
      list.map(async ([id, name, spent]): Promise<SlotCaster[]> => {
        const result = await window.vtt.characterSheet(id);
        return slotCastersFor(result, id, name, spent, kind);
      }),
    ).then((all) => {
      if (alive) setFound(all.flat());
    });
    return () => {
      alive = false;
    };
  }, [key, kind]);
  return found;
}

/** A magia foi anulada (ou já teve efeito), pelo que está no chat. */
export function castCountered(state: SessionState, entryId: string): boolean {
  return state.chat.some((e) => e.kind === 'spell_countered' && e.entryOf === entryId);
}

function castUsed(state: SessionState, entry: CastEntry): boolean {
  return state.chat.some((e) => ('spellOf' in e && e.spellOf?.entryId === entry.id) || (e.kind === 'summoned' && e.entryOf === entry.id));
}

/** A magia ainda pode ser anulada: tem id, não é o próprio Counterspell, e nada dela foi usado. */
export function counterOpen(state: SessionState, entry: CastEntry): boolean {
  return entry.spellId !== undefined && entry.spellId !== COUNTERSPELL && !castCountered(state, entry.id) && !castUsed(state, entry);
}

export function CounterspellActions({ entry, state, viewer }: { entry: CastEntry; state: SessionState; viewer: Viewer }) {
  const casters = useSlotCasters(state, viewer, 'counterspell');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const used = new Set(state.combat?.usedReactions?.flatMap((r) => (r.characterId !== undefined ? [r.characterId] : [])) ?? []);
  const options = casters.filter((c) => c.characterId !== entry.characterId && !used.has(c.characterId));
  if (!counterOpen(state, entry) || options.length === 0) return null;
  const send = (characterId: string, spellId: string, slot: SpellSlotRef): void => {
    setBusy(true);
    void sendIntent({ kind: 'spell.cast', data: { characterId, spellId, using: { slot }, counter: { entryId: entry.id } } }).then((refused) => {
      setBusy(false);
      setError(refused);
    });
  };
  return (
    <div className="proposal">
      {options.flatMap((c) =>
        c.slots.map((s) => (
          <button
            key={`${c.characterId}-${c.spellId}-${s.label}`}
            type="button"
            className="secondary small"
            disabled={busy}
            title={`Reação: ${c.name} conjura Counterspell com um espaço ${s.label}; ${entry.characterName} faz uma salvaguarda de Constituição`}
            onClick={() => {
              send(c.characterId, c.spellId, s.slot);
            }}
          >
            {c.spellName} ({c.name}, {s.label})
          </button>
        )),
      )}
      {error && <p className="error">{error}</p>}
    </div>
  );
}

export function SpellCounteredBody({ entry, header }: { entry: Extract<ChatEntry, { kind: 'spell_countered' }>; header: ReactNode }) {
  return (
    <li className="entry roll">
      {header}
      <p>
        <span className="roll-label">{entry.spellName}</span> · {entry.casterName} <span className="tag miss-tag">anulada</span>
      </p>
      <p className="hint">Counterspell de {entry.by}: a magia se dissipa sem efeito</p>
      {entry.notes.map((n, i) => (
        <p key={i} className="hint">
          {n}
        </p>
      ))}
    </li>
  );
}
