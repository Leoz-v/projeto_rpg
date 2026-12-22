import { type AreaTemplate as AreaShape, placeArea } from 'rules-engine/areas';
import type { DamageType } from 'rules-engine/schemas';
import { type AreaTemplate, type ChatEntry, type SessionState, type Token, WORLD_UNITS_PER_CELL } from '../../../shared/protocol';
import type { FxElement } from './fx-elements';
import { liveEntries, preciselySeen, type EffectToken, type LiveSnapshot } from './live-entries';

/** `slash`, `pierce`, `impact`: melee. `arrow`, `bolt`, `dart`: travel to the target. `burst`: only the target. */
export type CombatFxStyle = 'slash' | 'pierce' | 'impact' | 'arrow' | 'bolt' | 'dart' | 'burst';

interface FxBase {
  /** The chat entry: the effect waits for its dice, like the text does. */
  entryId: string;
  mapId: string;
  /** Absent when the viewer does not see who acted: only the target shows anything. */
  sourceTokenId?: string;
  color: number;
  element: FxElement;
  /** Position among the effects of the same moment, to stagger them. */
  index: number;
  count: number;
}

/** An effect on one token. */
export interface TokenFxEvent extends FxBase {
  style: CombatFxStyle;
  targetTokenId: string;
  hit: boolean;
  critical: boolean;
}

/** An effect over an area of the map, in squares. */
export interface AreaFxEvent extends FxBase {
  style: 'area';
  shape: AreaShape;
  /** `shot`: something flies to the center first. `fall`: it comes from above. */
  arrival: 'shot' | 'fall' | 'none';
}

export type CombatFxEvent = TokenFxEvent | AreaFxEvent;

type Look = Pick<CombatFxEvent, 'color' | 'element'>;
const STEEL: Look = { color: 0xe8edf5, element: 'steel' };
const ARCANE: Look = { color: 0xb9a5ff, element: 'arcane' };
const LOOKS: Record<DamageType, Look> = {
  slashing: STEEL, piercing: STEEL, bludgeoning: STEEL,
  acid: { color: 0xa6e22e, element: 'ooze' }, cold: { color: 0x8fdcff, element: 'frost' }, fire: { color: 0xff7a1f, element: 'fire' },
  force: { color: 0xb48cff, element: 'arcane' }, lightning: { color: 0x7db4ff, element: 'storm' }, necrotic: { color: 0x8d5bb8, element: 'shadow' },
  poison: { color: 0x5fbf4a, element: 'ooze' }, psychic: { color: 0xff7ad1, element: 'arcane' }, radiant: { color: 0xffe27a, element: 'holy' },
  thunder: { color: 0x9fb4d9, element: 'sonic' },
};
const PHYSICAL: ReadonlySet<DamageType | undefined> = new Set<DamageType>(['slashing', 'piercing', 'bludgeoning']);
/** The Host replaces the name of an actor the viewer must not identify. */
const UNKNOWN_ACTOR = 'Desconhecido';

type Attack = Extract<ChatEntry, { kind: 'attack_roll' }>;
type SpellOf = NonNullable<Attack['spellOf']>;

/** Keeps the effects whose target is seen, and forgets an origin that is not. An area is already on this viewer's map. */
export function visibleFx(events: readonly CombatFxEvent[], seen: (tokenId: string) => boolean): CombatFxEvent[] {
  return events.flatMap(({ sourceTokenId, ...event }) => {
    if (event.style !== 'area' && !seen(event.targetTokenId)) return [];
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

type Seen = EffectToken & Pick<Token, 'characterId' | 'position' | 'size'>;
type Templates = SessionState['templates'];
type FxSnapshot<T extends Seen> = LiveSnapshot<T> & { state: { templates: Templates } };

/**
 * The template an effect was resolved with. The Host names the spell part on
 * both; actions and items have no such link, but an instant area leaves the map
 * in the same change that resolves it.
 */
function templateOf(entry: ChatEntry & { spellOf?: SpellOf | undefined }, mapId: string, before: Templates, after: Templates): AreaTemplate | undefined {
  const here = Object.values(before).filter((t) => t.mapId === mapId);
  const own = here.find((t) => t.source && 'entryId' in t.source && t.source.entryId === entry.spellOf?.entryId && t.source.part === entry.spellOf.part);
  if (own) return own;
  const settled = here.filter((t) => t.source && !('entryId' in t.source) && !after[t.id]);
  return settled.length === 1 ? settled[0] : undefined;
}

/** The area as the map draws it, or nothing when this viewer cannot place it. */
function shapeOf<T extends Seen>({ area, at, fromTokenId }: AreaTemplate, tokens: Readonly<Record<string, T>>): AreaShape | undefined {
  const from = fromTokenId === undefined ? undefined : tokens[fromTokenId];
  const leaves = area.shape === 'cone' || area.shape === 'line' || area.shape === 'emanation' || (area.shape === 'cube' && area.origin === 'self');
  if (leaves && !from) return undefined;
  return placeArea(area, { at, ...(from ? { from: { x: from.position.x / WORLD_UNITS_PER_CELL, y: from.position.y / WORLD_UNITS_PER_CELL, size: from.size } } : {}) });
}

/**
 * Attack and spell effects from two adjacent snapshots of this viewer. Only
 * recorded facts are drawn: nothing here decides or repeats a rule, and no
 * spell is recognized by name or id.
 */
export function deriveCombatFx<T extends Seen>(before: FxSnapshot<T>, after: FxSnapshot<T>): CombatFxEvent[] {
  const { state } = after;
  const mapId = state.activeMapId;
  if (!mapId) return [];
  const gm = after.info.role === 'gm';
  const seen = (id: string | undefined): boolean => {
    const token = id === undefined ? undefined : state.tokens[id];
    return preciselySeen(token, gm) && token.mapId === mapId;
  };
  /** Who cast it, if it is one known token here: the same character can have several. */
  const casterOf = (cast: Extract<ChatEntry, { kind: 'spell_cast' }> | undefined): string | undefined => {
    if (!cast || cast.tokenId !== undefined) return cast?.tokenId;
    const own = cast.characterId === undefined ? [] : Object.values(state.tokens).filter((t) => t.characterId === cast.characterId && t.mapId === mapId);
    return own.length === 1 ? own[0]?.id : undefined;
  };
  const events: (Omit<TokenFxEvent, 'index' | 'count'> | Omit<AreaFxEvent, 'index' | 'count'>)[] = [];
  const add = (sourceTokenId: string | undefined, event: Omit<TokenFxEvent, 'index' | 'count' | 'mapId' | 'sourceTokenId'>) => {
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
      const caster = entry.casterName === UNKNOWN_ACTOR ? undefined : casterOf(spell?.cast);
      for (const result of entry.results) {
        const type = result.groups[0]?.type;
        add(darts ? caster : undefined, {
          entryId: entry.id, targetTokenId: result.targetTokenId, style: darts ? 'dart' : 'burst',
          ...(type ? LOOKS[type] : ARCANE), hit: true, critical: false,
        });
      }
    } else if (entry.kind === 'save_roll' && entry.damage) {
      const type = entry.damage.groups[0]?.type;
      const look = type ? LOOKS[type] : ARCANE;
      const template = templateOf(entry, mapId, before.state.templates, state.templates);
      // An area that stays breaks out once; later saves in it only touch who made them.
      const again = template?.lasting && before.state.chat.some((e) => e.kind === 'save_roll' && e.spellOf !== undefined
        && e.spellOf.entryId === entry.spellOf?.entryId && e.spellOf.part === entry.spellOf.part);
      const shape = template && !again ? shapeOf(template, before.state.tokens) : undefined;
      if (template && shape) {
        const caster = entry.actorName === UNKNOWN_ACTOR ? undefined : template.fromTokenId ?? casterOf(spellPart(state.chat, entry.spellOf)?.cast);
        const thrown = template.area.shape === 'sphere' && seen(caster);
        events.push({
          entryId: entry.id, mapId, style: 'area', shape, ...look,
          arrival: thrown ? 'shot' : template.area.shape === 'cylinder' ? 'fall' : 'none',
          ...(thrown && caster !== undefined ? { sourceTokenId: caster } : {}),
        });
        continue;
      }
      for (const result of entry.results) {
        if (result.success && entry.onSuccess === 'none') continue;
        add(undefined, { entryId: entry.id, targetTokenId: result.targetTokenId, style: 'burst', ...look, hit: true, critical: false });
      }
    }
  }
  return events.map((event, index) => ({ ...event, index, count: events.length }));
}
