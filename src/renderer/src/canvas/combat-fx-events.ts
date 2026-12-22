import type { DamageType } from 'rules-engine/schemas';
import type { ChatEntry } from '../../../shared/protocol';
import type { FxElement } from './fx-elements';
import { liveEntries, preciselySeen, type EffectToken, type LiveSnapshot } from './live-entries';

/** `slash`, `pierce`, `impact`: melee. `arrow`, `bolt`, `dart`: travel to the target. `burst`: only the target. */
export type CombatFxStyle = 'slash' | 'pierce' | 'impact' | 'arrow' | 'bolt' | 'dart' | 'burst';

export interface CombatFxEvent {
  /** The chat entry: the effect waits for its dice, like the text does. */
  entryId: string;
  mapId: string;
  /** Absent when the viewer does not see who acted: only the target shows anything. */
  sourceTokenId?: string;
  targetTokenId: string;
  style: CombatFxStyle;
  color: number;
  element: FxElement;
  hit: boolean;
  critical: boolean;
  /** Position among the effects of the same moment, to stagger them. */
  index: number;
  count: number;
}

type Look = Pick<CombatFxEvent, 'color' | 'element'>;
const STEEL: Look = { color: 0xe8edf5, element: 'steel' };
const ARCANE: Look = { color: 0xb9a5ff, element: 'arcane' };
const LOOKS: Record<DamageType, Look> = {
  slashing: STEEL, piercing: STEEL, bludgeoning: STEEL,
  acid: { color: 0xa6e22e, element: 'ooze' }, cold: { color: 0x8fdcff, element: 'frost' }, fire: { color: 0xff7a1f, element: 'fire' },
  force: { color: 0xb48cff, element: 'arcane' }, lightning: { color: 0x7db4ff, element: 'storm' }, necrotic: { color: 0x8d5bb8, element: 'shadow' },
  poison: { color: 0x5fbf4a, element: 'ooze' }, psychic: { color: 0xff7ad1, element: 'arcane' }, radiant: { color: 0xffe27a, element: 'holy' },
  thunder: { color: 0x9fb4d9, element: 'storm' },
};
const PHYSICAL: ReadonlySet<DamageType | undefined> = new Set<DamageType>(['slashing', 'piercing', 'bludgeoning']);
/** The Host replaces the name of an actor the viewer must not identify. */
const UNKNOWN_ACTOR = 'Desconhecido';

type Attack = Extract<ChatEntry, { kind: 'attack_roll' }>;
type SpellOf = NonNullable<Attack['spellOf']>;

/** Keeps the effects whose target is seen, and forgets an origin that is not. */
export function visibleFx(events: readonly CombatFxEvent[], seen: (tokenId: string) => boolean): CombatFxEvent[] {
  return events.flatMap(({ sourceTokenId, ...event }) => {
    if (!seen(event.targetTokenId)) return [];
    return [sourceTokenId !== undefined && seen(sourceTokenId) ? { ...event, sourceTokenId } : event];
  });
}

/** The part of the spell behind an entry, while the cast is still in the chat window. */
function spellPart(chat: readonly ChatEntry[], spellOf: SpellOf | undefined) {
  if (!spellOf) return undefined;
  const cast = chat.find((entry) => entry.id === spellOf.entryId);
  return cast?.kind === 'spell_cast' ? { cast, part: cast.effect?.parts[spellOf.part] } : undefined;
}

function attackStyle(entry: Attack, type: DamageType | undefined): CombatFxStyle {
  const magical = entry.spellOf !== undefined || (type !== undefined && !PHYSICAL.has(type));
  if (entry.range === 'ranged') return magical ? 'bolt' : 'arrow';
  if (type === 'piercing') return 'pierce';
  return type === 'bludgeoning' ? 'impact' : 'slash';
}

/**
 * Attack and spell effects from two adjacent snapshots of this viewer. Only
 * recorded facts are drawn: nothing here decides or repeats a rule, and no
 * spell is recognized by name or id.
 */
export function deriveCombatFx<T extends EffectToken & { characterId: string | null }>(
  before: LiveSnapshot<T>, after: LiveSnapshot<T>,
): CombatFxEvent[] {
  const { state } = after;
  const mapId = state.activeMapId;
  if (!mapId) return [];
  const gm = after.info.role === 'gm';
  const seen = (id: string | undefined): boolean => {
    const token = id === undefined ? undefined : state.tokens[id];
    return preciselySeen(token, gm) && token.mapId === mapId;
  };
  const events: Omit<CombatFxEvent, 'index' | 'count'>[] = [];
  const add = (sourceTokenId: string | undefined, event: Omit<CombatFxEvent, 'index' | 'count' | 'mapId' | 'sourceTokenId'>) => {
    if (!seen(event.targetTokenId)) return;
    const source = sourceTokenId !== undefined && sourceTokenId !== event.targetTokenId && seen(sourceTokenId) ? { sourceTokenId } : {};
    events.push({ ...event, ...source, mapId });
  };

  for (const entry of liveEntries(before, after)) {
    if (entry.kind === 'attack_roll') {
      const part = spellPart(state.chat, entry.spellOf)?.part;
      const declared = part?.kind === 'attack' ? part.damage[0]?.type : undefined;
      // A miss records no damage; the spell still says its type.
      const type = entry.damage?.groups[0]?.type ?? (typeof declared === 'string' ? declared : undefined);
      add(entry.attackerName === UNKNOWN_ACTOR ? undefined : entry.attackerTokenId, {
        entryId: entry.id, targetTokenId: entry.targetTokenId, style: attackStyle(entry, type),
        ...(type ? LOOKS[type] : entry.spellOf ? ARCANE : STEEL), hit: entry.hit, critical: entry.critical,
      });
    } else if (entry.kind === 'spell_damage') {
      const spell = spellPart(state.chat, entry.spellOf);
      const darts = spell?.part?.kind === 'damage' && spell.part.count > 1;
      const { tokenId, characterId } = spell?.cast ?? {};
      // The same character can have several tokens here: the origin is then unknown.
      const own = characterId === undefined ? [] : Object.values(state.tokens).filter((t) => t.characterId === characterId && t.mapId === mapId);
      const caster = entry.casterName === UNKNOWN_ACTOR ? undefined : tokenId ?? (own.length === 1 ? own[0]?.id : undefined);
      for (const result of entry.results) {
        const type = result.groups[0]?.type;
        add(darts ? caster : undefined, {
          entryId: entry.id, targetTokenId: result.targetTokenId, style: darts ? 'dart' : 'burst',
          ...(type ? LOOKS[type] : ARCANE), hit: true, critical: false,
        });
      }
    }
  }
  return events.map((event, index) => ({ ...event, index, count: events.length }));
}
