import { type AreaTemplate as AreaShape, placeArea } from 'rules-engine/areas';
import type { DamageType, SpellAnimation } from 'rules-engine/schemas';
import type { MapEffect } from '../../../shared/map-effect';
import { type AreaTemplate, type ChatEntry, type SessionState, type Token, WORLD_UNITS_PER_CELL } from '../../../shared/protocol';
import type { FxElement } from './fx-elements';
import { liveEntries, preciselySeen, type EffectToken, type LiveSnapshot } from './live-entries';

/** `slash`, `pierce`, `impact`: melee. `arrow`, `bolt`, `dart`: travel to the target. `burst`: only the target. `words`: nothing but what the attack did. */
export type CombatFxStyle = 'slash' | 'pierce' | 'impact' | 'arrow' | 'bolt' | 'dart' | 'burst' | 'words';

interface FxBase {
  /** The chat entry: the effect waits for its dice, like the text does. */
  entryId: string;
  mapId: string;
  /** Absent when the viewer does not see who acted: only the target shows anything. */
  sourceTokenId?: string;
  color: number;
  element: FxElement;
  /** Its own look and sound (note 0289), instead of the element's. */
  design?: MapEffect;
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
  /** Who was caught in it, among those this viewer sees. */
  witnessIds: readonly string[];
}

/** Hit points that changed on one token. */
export interface HpFxEvent extends FxBase {
  style: 'hp';
  targetTokenId: string;
  change: 'damage' | 'healing' | 'temporary';
  /** Absent when this viewer does not see the hit points: only the light shows. */
  amount?: number;
  /** Just the number, without light or sound. */
  plain?: true;
}

export type CombatFxEvent = TokenFxEvent | AreaFxEvent | HpFxEvent;

type Look = Pick<CombatFxEvent, 'color' | 'element' | 'design'>;
const STEEL: Look = { color: 0xe8edf5, element: 'steel' };
const ARCANE: Look = { color: 0xb9a5ff, element: 'arcane' };
/** Damage of an unknown or physical kind, when it is a number. */
const WOUND: Look = { color: 0xff7d6e, element: 'steel' };
const HEALED: Look = { color: 0x74e8a0, element: 'holy' };
const SHIELDED: Look = { color: 0x7fc0ff, element: 'arcane' };
export const LOOKS: Record<DamageType, Look> = {
  slashing: STEEL, piercing: STEEL, bludgeoning: STEEL,
  acid: { color: 0xa6e22e, element: 'ooze' }, cold: { color: 0x8fdcff, element: 'frost' }, fire: { color: 0xff7a1f, element: 'fire' },
  force: { color: 0xb48cff, element: 'arcane' }, lightning: { color: 0x7db4ff, element: 'storm' }, necrotic: { color: 0x8d5bb8, element: 'shadow' },
  poison: { color: 0x5fbf4a, element: 'ooze' }, psychic: { color: 0xff7ad1, element: 'arcane' }, radiant: { color: 0xffe27a, element: 'holy' },
  thunder: { color: 0x9fb4d9, element: 'sonic' },
};
/** The movement chosen for a spell (note 0278), in the terms of the drawing. */
export const MOTIONS: Record<NonNullable<SpellAnimation['motion']> | MapEffect['motion'], CombatFxStyle> = {
  projectile: 'bolt', missiles: 'dart', arrow_shot: 'arrow', blade: 'slash', impact_only: 'burst', no_animation: 'words',
  thrust: 'pierce', blow: 'impact',
};
const FLIES: ReadonlySet<CombatFxStyle | undefined> = new Set<CombatFxStyle>(['bolt', 'dart', 'arrow']);

/** What the GM chose for a spell or weapon: an effect of the campaign (note 0290) or, without one, the spell's own animation. */
type Chosen = Pick<SpellAnimation, 'look' | 'color'> & { motion?: SpellAnimation['motion'] | MapEffect['motion']; design?: MapEffect };

/** The look of the damage, unless the spell chose another. */
function lookOf(type: DamageType | undefined, chosen: Chosen | undefined, fallback: Look): Look {
  if (chosen?.design) return { color: Number.parseInt(chosen.design.colors.main.slice(1), 16), element: chosen.design.matter, design: chosen.design };
  const base = chosen?.look ? LOOKS[chosen.look] : type ? LOOKS[type] : fallback;
  return chosen?.color ? { ...base, color: Number.parseInt(chosen.color.slice(1), 16) } : base;
}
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

/** What is left for who wants no animation: misses, criticals and hit points. */
export function numbersOnly(events: readonly CombatFxEvent[]): CombatFxEvent[] {
  return events.flatMap((event): CombatFxEvent[] => {
    if (event.style === 'area') return [];
    if (event.style === 'hp') return event.amount === undefined ? [] : [{ ...event, plain: true }];
    return event.hit && !event.critical ? [] : [{ ...event, style: 'words' }];
  });
}

/** The part of the spell behind an entry, while the cast is still in the chat window. */
function spellPart(chat: readonly ChatEntry[], spellOf: SpellOf | undefined, campaign: SessionState['mapEffects']) {
  if (!spellOf) return undefined;
  const cast = chat.find((entry) => entry.id === spellOf.entryId);
  if (cast?.kind !== 'spell_cast') return undefined;
  const chosen: Chosen | undefined = designed(campaign, cast.effect?.mapEffect) ?? cast.effect?.animation;
  return { cast, part: cast.effect?.parts[spellOf.part], chosen };
}

/** An effect that was deleted since leaves the automatic look. */
function designed(campaign: SessionState['mapEffects'], id: string | undefined): Chosen | undefined {
  const design = id === undefined ? undefined : campaign?.effects[id]?.effect;
  return design && { motion: design.motion, design };
}

function attackStyle(entry: Attack, type: DamageType | undefined): CombatFxStyle {
  const magical = entry.spellOf !== undefined || (type !== undefined && !PHYSICAL.has(type));
  if (entry.range === 'ranged') return magical ? 'bolt' : 'arrow';
  if (type === 'piercing') return 'pierce';
  return type === 'bludgeoning' ? 'impact' : 'slash';
}

type Seen = EffectToken & Pick<Token, 'characterId' | 'position' | 'size' | 'hp'>;
type Templates = SessionState['templates'];
type Characters = Readonly<Record<string, Pick<SessionState['characters'][string], 'hp'>>>;
type FxSnapshot<T extends Seen> = LiveSnapshot<T> & { state: { templates: Templates; characters: Characters; mapEffects?: SessionState['mapEffects'] } };

/**
 * The template an effect was resolved with. The Host names the spell part on
 * both; actions and items have no such link, but an instant area leaves the map
 * in the same change that resolves it.
 */
function templatesOf(entry: ChatEntry & { spellOf?: SpellOf | undefined }, mapId: string, before: Templates, after: Templates): AreaTemplate[] {
  const here = Object.values(before).filter((t) => t.mapId === mapId);
  const own = here.filter((t) => t.source && 'entryId' in t.source && t.source.entryId === entry.spellOf?.entryId && t.source.part === entry.spellOf.part);
  if (own.length) return own;
  const settled = here.filter((t) => t.source && !('entryId' in t.source) && !after[t.id]);
  return settled.length === 1 ? settled : [];
}

/** The type that did most of the damage behind an entry, when this viewer received it. */
function woundOf(chat: readonly ChatEntry[], entryId: string | undefined, targetTokenId: string): Look {
  const source = entryId === undefined ? undefined : chat.find((entry) => entry.id === entryId);
  const groups = source?.kind === 'attack_roll' || source?.kind === 'save_roll' ? source.damage?.groups
    : source?.kind === 'spell_damage' ? source.results.find((result) => result.targetTokenId === targetTokenId)?.groups
      : source?.kind === 'trait_damage' ? [source.group] : undefined;
  const main = groups?.reduce((most, group) => (group.total > most.total ? group : most));
  return main && !PHYSICAL.has(main.type) ? LOOKS[main.type] : WOUND;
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
  const events: (Omit<TokenFxEvent, 'index' | 'count'> | Omit<AreaFxEvent, 'index' | 'count'> | Omit<HpFxEvent, 'index' | 'count'>)[] = [];
  const add = (sourceTokenId: string | undefined, event: Omit<TokenFxEvent, 'index' | 'count' | 'mapId' | 'sourceTokenId'>) => {
    if (!seen(event.targetTokenId)) return;
    const source = sourceTokenId !== undefined && sourceTokenId !== event.targetTokenId && seen(sourceTokenId) ? { sourceTokenId } : {};
    events.push({ ...event, ...source, mapId });
  };

  const fresh = liveEntries(before, after);
  const told = new Set<string>();
  const tell = (event: Omit<HpFxEvent, 'index' | 'count' | 'mapId' | 'style'>) => {
    if (!seen(event.targetTokenId)) return;
    told.add(event.targetTokenId);
    events.push({ ...event, style: 'hp', mapId });
  };
  for (const entry of fresh) {
    if (entry.kind === 'damage_applied') {
      tell({ entryId: entry.id, targetTokenId: entry.targetTokenId, change: 'damage', amount: entry.amount, ...woundOf(state.chat, entry.revealWith, entry.targetTokenId) });
    } else if (entry.kind === 'attack_roll') {
      const { part, chosen: spell } = spellPart(state.chat, entry.spellOf, state.mapEffects) ?? {};
      const chosen = spell ?? designed(state.mapEffects, entry.mapEffect);
      const declared = part?.kind === 'attack' ? part.damage[0]?.type : undefined;
      // A miss records no damage; the spell still says its type.
      const type = entry.damage?.groups[0]?.type ?? (typeof declared === 'string' ? declared : undefined);
      add(entry.attackerName === UNKNOWN_ACTOR ? undefined : entry.attackerTokenId, {
        entryId: entry.id, targetTokenId: entry.targetTokenId, style: chosen?.motion ? MOTIONS[chosen.motion] : attackStyle(entry, type),
        ...lookOf(type, chosen, entry.spellOf ? ARCANE : STEEL), hit: entry.hit, critical: entry.critical,
      });
    } else if (entry.kind === 'spell_damage') {
      const spell = spellPart(state.chat, entry.spellOf, state.mapEffects);
      const darts = spell?.part?.kind === 'damage' && spell.part.count > 1;
      const caster = entry.casterName === UNKNOWN_ACTOR ? undefined : casterOf(spell?.cast);
      const style = spell?.chosen?.motion ? MOTIONS[spell.chosen.motion] : darts ? 'dart' : 'burst';
      for (const result of entry.results) {
        const type = result.groups[0]?.type;
        add(style === 'burst' && !spell?.chosen?.design?.advanced ? undefined : caster, {
          entryId: entry.id, targetTokenId: result.targetTokenId, style,
          ...lookOf(type, spell?.chosen, ARCANE), hit: true, critical: false,
        });
      }
    } else if (entry.kind === 'save_roll' && entry.damage) {
      const type = entry.damage.groups[0]?.type;
      const spell = spellPart(state.chat, entry.spellOf, state.mapEffects);
      const look = lookOf(type, spell?.chosen, ARCANE);
      const motion = spell?.chosen?.motion && MOTIONS[spell.chosen.motion];
      if (motion === 'words') continue;
      const templates = templatesOf(entry, mapId, before.state.templates, state.templates);
      // An area that stays breaks out once; later saves in it only touch who made them.
      const again = before.state.chat.some((e) => e.kind === 'save_roll' && e.spellOf !== undefined
        && e.spellOf.entryId === entry.spellOf?.entryId && e.spellOf.part === entry.spellOf.part);
      let drewArea = false;
      for (const template of templates) {
        const shape = template.lasting && again ? undefined : shapeOf(template, before.state.tokens);
        if (!shape) continue;
        drewArea = true;
        const caster = entry.actorName === UNKNOWN_ACTOR ? undefined : template.fromTokenId ?? casterOf(spell?.cast);
        const thrown = shape.shape === 'circle' && seen(caster) && (motion ? FLIES.has(motion) : template.area.shape === 'sphere');
        events.push({
          entryId: entry.id, mapId, style: 'area', shape, ...look,
          witnessIds: entry.results.map((result) => result.targetTokenId).filter(seen),
          arrival: thrown ? 'shot' : template.area.shape === 'cylinder' && motion !== 'burst' ? 'fall' : 'none',
          // Layers can also be drawn on who cast it.
          ...((thrown || look.design?.advanced) && caster !== undefined && seen(caster) ? { sourceTokenId: caster } : {}),
        });
      }
      if (drewArea) continue;
      for (const result of entry.results) {
        if (result.success && entry.onSuccess === 'none') continue;
        const caster = motion === undefined || (motion === 'burst' && !spell?.chosen?.design?.advanced) || entry.actorName === UNKNOWN_ACTOR ? undefined : casterOf(spell?.cast);
        add(caster, { entryId: entry.id, targetTokenId: result.targetTokenId, style: motion ?? 'burst', ...look, hit: true, critical: false });
      }
    }
  }

  // What was really recovered comes from the hit points, not from the roll: it
  // stops at the maximum, can be shared out, or can be blocked by a curse.
  const first = fresh[0];
  if (first) {
    const hpOf = (from: FxSnapshot<T>['state'], token: T | undefined) =>
      token && (token.characterId !== null ? from.characters[token.characterId]?.hp : token.hp);
    for (const [id, token] of Object.entries(state.tokens)) {
      const was = hpOf(before.state, before.state.tokens[id]);
      const now = hpOf(state, token);
      if (!was || !now || told.has(id)) continue;
      if (now.damage < was.damage) tell({ entryId: first.id, targetTokenId: id, change: 'healing', amount: was.damage - now.damage, ...HEALED });
      else if (now.temp > was.temp) tell({ entryId: first.id, targetTokenId: id, change: 'temporary', amount: now.temp - was.temp, ...SHIELDED });
    }
    for (const entry of fresh) {
      if (entry.kind !== 'spell_applied' || !entry.healing) continue;
      const change = entry.healing.temporary ? { change: 'temporary' as const, ...SHIELDED } : { change: 'healing' as const, ...HEALED };
      for (const { targetTokenId } of entry.results) if (!told.has(targetTokenId)) tell({ entryId: entry.id, targetTokenId, ...change });
    }
  }
  return events.map((event, index) => ({ ...event, index, count: events.length }));
}
