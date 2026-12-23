import {
  type ActorDiceStyles, type ChatEntry, type DiceStyle,
  type RecordedDiceTerm, type SessionState, type SharedDieFinish, type CustomRollFace, type SharedDieFlick,
  type SharedDiePlayback, type SharedDieEffect,
} from '../../../../shared/protocol';
import type { TableEvent, TableView } from '../../../../shared/ipc';
import type { DieKind } from './geometry';
import type { NativeDiceAppearance } from './preview';
import type { PhysicsDie } from './physics';
import { nativeAppearance } from './native-appearance';
import { faceSlot, triggeredEffect, type FaceEffect } from './face-art';
import type { NativeDiceLibrary } from './design-library';

type RecordedFace = {
  sides: number; value: number; rolled?: number | undefined; fixed?: true | undefined;
  custom?: CustomRollFace | undefined; worldStyle?: DiceStyle | undefined;
};
type Role = 'free' | 'attack' | 'check' | 'save' | 'initiative' | 'damage' | 'healing';
type DamageGroup = Extract<ChatEntry, { kind: 'damage_roll' }>['groups'][number];
type VisualFace = RecordedFace & {
  role: Role; finish?: SharedDieFinish; actorStyles?: ActorDiceStyles;
  damageType?: DamageGroup['type']; shared?: SharedDiePlayback;
};
type RollRecord = { rolls?: readonly RecordedFace[]; diceTerms?: readonly RecordedDiceTerm[] };
type D20 = { dice: readonly number[] } & Partial<Pick<Extract<ChatEntry, { kind: 'd20_roll' }>,
  'diceTerms' | 'modifierDice' | 'diceFinish' | 'diceStyles'>>;
type LocalVisuals = { playerId: string; library: Pick<NativeDiceLibrary, 'styleFor'> };
type AppearanceState = Pick<SessionState, 'players' | 'diceRoleStyles' | 'diceRollFinishes' | 'diceRollEffects'>;

export interface NativeRollBatch {
  entryId: string;
  dice: readonly PhysicsDie[];
  appearances: Readonly<Record<string, NativeDiceAppearance>>;
  celebration?: { id: string; effect: FaceEffect };
  launch?: SharedDieFlick;
}

/** Native shapes for complete projected results. Unsupported shapes and incomplete records remain text-only. */
function standardKind(sides: number): DieKind | undefined {
  switch (sides) {
    case 2: return 'd2';
    case 3: return 'd3';
    case 4: return 'd4';
    case 6: return 'd6';
    case 8: return 'd8';
    case 10: return 'd10';
    case 12: return 'd12';
    case 20: return 'd20';
    case 100: return 'd100';
    default: return undefined;
  }
}

function termsOf(terms: readonly RecordedDiceTerm[]): RecordedFace[] {
  return terms.flatMap(term => term.results.map(result => ({ sides: term.sides, value: result.face })));
}

function recorded(roll: RollRecord | undefined, role: Role): VisualFace[] {
  if (!roll) return [];
  const dice = roll.rolls ?? [];
  const faces = roll.diceTerms?.length && !dice.some(die => die.custom || die.fixed || die.worldStyle)
    ? termsOf(roll.diceTerms) : dice.filter(die => !die.fixed);
  return faces.map(face => ({ ...face, role }));
}

function single(die: RecordedFace | undefined, role: Role): VisualFace[] {
  return die && !die.fixed ? [{ ...die, role }] : [];
}

function damageFaces(groups: readonly (RollRecord & Pick<DamageGroup, 'type'>)[], finish?: SharedDieFinish, actorStyles?: ActorDiceStyles): VisualFace[] {
  return groups.flatMap(group => recorded(group, 'damage').map(face => ({ ...face, damageType: group.type, finish, actorStyles })));
}

function d20Faces(roll: D20, role: Role): VisualFace[] {
  const modifiers = (roll.modifierDice ?? []).flatMap(group => group.rolls);
  const faces = roll.diceTerms?.length && !modifiers.some(die => die.custom || die.fixed) ? termsOf(roll.diceTerms) : [
    ...roll.dice.map(value => ({ sides: 20, value })),
    ...modifiers.filter(die => !die.fixed),
  ];
  return faces.map(face => ({ ...face, role, finish: roll.diceFinish, actorStyles: roll.diceStyles }));
}

function facesFor(entry: ChatEntry): VisualFace[] {
  switch (entry.kind) {
    case 'roll':
    case 'tray_throw': {
      // A completed pending roll has already presented its individual throws.
      if (entry.kind === 'roll' && entry.trayPresented) return [];
      if (entry.kind === 'roll' && !entry.sharedThrow && !entry.sharedGroup) return recorded(entry, 'free');
      return entry.rolls.map((die, index) => {
        const shared = entry.sharedThrow ?? entry.sharedGroup?.[index];
        return { ...die, role: 'free', finish: shared?.finish, shared };
      });
    }
    case 'd20_roll':
    case 'npc_d20_roll': {
      const kind = entry.target.kind;
      return d20Faces(entry, kind === 'initiative' || kind === 'attack' ? kind : kind === 'save' || kind === 'death_save' ? 'save' : 'check');
    }
    case 'initiative_roll': return entry.results.flatMap(result => d20Faces(result, 'initiative'));
    case 'ability_roll': return entry.sets.flatMap(set => set.dice.map(value => ({ sides: 6, value, role: 'check' as const })));
    case 'death_save':
    case 'concentration_save': return d20Faces(entry, 'save');
    case 'zero_hp': return entry.save ? d20Faces(entry.save, 'save') : [];
    case 'scroll_check': return d20Faces(entry, 'check');
    case 'hit_die':
    case 'npc_hit_die':
      return entry.kind === 'hit_die' && entry.fixedMaximum ? [] : recorded({ rolls: [{ sides: entry.die, value: entry.roll }], diceTerms: entry.diceTerms }, 'healing');
    case 'recharge_roll': return single({ sides: 6, value: entry.roll }, 'free');
    case 'item_charges':
      return recorded({ rolls: entry.d20 === undefined ? [] : [{ sides: 20, value: entry.d20 }], diceTerms: entry.diceTerms }, 'free');
    case 'trinket_rolled': return recorded({ rolls: [{ sides: 100, value: entry.roll }], diceTerms: entry.diceTerms }, 'free');
    case 'crafting': return entry.materialsRoll === undefined ? [] : single({ sides: 100, value: entry.materialsRoll }, 'free');
    case 'item_used': return [...recorded(entry.table, 'free'), ...recorded(entry.table?.sub, 'free')];
    case 'summoned': return single(entry.randomDraw?.die, 'free');
    case 'affliction': return recorded(entry.roll, 'save');
    case 'turn_trigger': return entry.items.flatMap(item => recorded(item.roll, item.healed ? 'healing' : 'free'));
    case 'dawn': return entry.items.flatMap(item => recorded(item.roll, 'free'));
    case 'travel': return [
      ...recorded(entry.encounterRoll, 'free'),
      ...(entry.checks ?? []).flatMap(check => d20Faces(check, 'check')),
    ];
    case 'trap_triggered':
    case 'hazard_applied': return [
      ...recorded(entry.setupRoll, 'free'),
      ...entry.results.flatMap(result => [
        ...(result.checkRoll ? d20Faces(result.checkRoll, 'check') : []),
        ...damageFaces(result.damageRoll ?? []),
      ]),
    ];
    case 'inspiration_roll':
      return entry.effect === 'twenty' ? [] : recorded({ rolls: entry.recordedDice, diceTerms: entry.diceTerms }, 'check');
    case 'metamagic_roll':
      return recorded({ rolls: entry.rerolled.map(die => ({ sides: die.sides, value: die.after, custom: die.custom })), diceTerms: entry.diceTerms }, 'damage');
    case 'roll_reaction':
      // Only rerolls explicitly identify the raw values as d20s. Never parse the formula.
      return entry.reroll ? d20Faces({ ...entry, dice: entry.rolled }, 'save')
        : recorded({ diceTerms: entry.diceTerms }, entry.part === 'damage' ? 'damage' : 'check');
    case 'damage_reaction': return recorded({ diceTerms: entry.roll?.diceTerms }, 'damage');
    case 'monster_action': return [
      ...(entry.inventoryRolls ?? []).flatMap(roll => recorded(roll, 'free')),
      ...recorded(entry.scrollRoll, 'check'), ...recorded(entry.healingRoll, 'healing'),
      ...recorded(entry.tempHp, 'healing'),
    ];
    case 'spell_cast': return [
      ...(entry.counter?.kind === 'ability_check' ? d20Faces(entry.counter, 'check') : []),
      ...recorded(entry.itemChargeRoll, 'free'), ...single(entry.slotRefundDie, 'free'),
      ...recorded(entry.overchannel?.backlash, 'damage'),
    ];
    case 'spell_applied': return [
      ...(!entry.healing?.full && !entry.healing?.rollUnused ? recorded(entry.healing, 'healing') : []),
      ...entry.results.flatMap(result => recorded(result.hpMaxRoll, 'healing')),
    ];
    case 'spell_damage': return entry.results.flatMap(result => [
      ...single(result.reflectionDie, 'save'),
      ...(result.duplicateDamage ? [] : damageFaces(result.groups)),
    ]);
    case 'trait_damage': return damageFaces([entry.group, ...(entry.more ?? [])]);
    case 'damage_roll':
      return damageFaces(entry.groups, entry.diceFinish, entry.diceStyles);
    case 'attack_roll': {
      const extra = [
        ...(entry.mirrorDice ?? []).map(value => ({ sides: 6, value })),
        ...(entry.reflectionDie && !entry.reflectionDie.fixed ? [entry.reflectionDie] : []),
      ].map(die => ({ ...die, role: 'attack' as const, finish: entry.diceFinish, actorStyles: entry.diceStyles }));
      const damage = entry.damage;
      const penalty = (damage?.penaltyRolls ?? []).flatMap(roll => recorded(roll, 'damage'));
      const discarded = damage?.discardedWeaponRoll;
      return [
        ...d20Faces(entry, 'attack'), ...extra,
        ...damageFaces(damage?.groups ?? [], entry.diceFinish, entry.diceStyles),
        ...penalty.map(die => ({ ...die, finish: entry.diceFinish, actorStyles: entry.diceStyles })),
        ...damageFaces(discarded ? [discarded] : [], entry.diceFinish, entry.diceStyles),
      ];
    }
    case 'save_roll':
      return [
        ...entry.results.flatMap(result => d20Faces(result, 'save')),
        ...damageFaces(entry.damage?.groups ?? []),
      ];
    default: return [];
  }
}

function appearanceFor(face: VisualFace, kind: DieKind, entry: ChatEntry, state: AppearanceState, local?: LocalVisuals) {
  const isShared = (entry.kind === 'roll' || entry.kind === 'tray_throw') && (entry.sharedThrow !== undefined || entry.sharedGroup !== undefined);
  const finish = isShared ? face.finish ?? 'midnight' : state.diceRollFinishes?.[face.role] ?? face.finish ?? state.players[entry.authorId]?.sharedRollFinish ?? 'midnight';
  const tableFinish = state.diceRollFinishes?.[face.role] ?? face.finish;
  const personal = !isShared && tableFinish === undefined && face.worldStyle === undefined
    ? local?.library.styleFor(kind === 'd10ones' ? 'd100' : kind, face.custom?.denomination, entry.authorId === local.playerId)
    : undefined;
  const scope = kind === 'd2' || kind === 'd3' ? undefined : kind === 'd10ones' ? 'd100' : kind;
  const roleStyles = state.diceRoleStyles?.[face.role];
  const damageStyles = face.damageType && state.diceRoleStyles?.[face.damageType];
  const overrides = isShared ? undefined : {
    ...face.actorStyles?.global, ...(scope && face.actorStyles?.[scope]),
    ...roleStyles?.global, ...(scope && roleStyles?.[scope]),
    ...damageStyles?.global, ...(scope && damageStyles?.[scope]), ...face.worldStyle,
  };
  const appearance = nativeAppearance({ ...personal, ...overrides }, finish);
  const customFinish = overrides?.material || overrides?.texture ? undefined : personal?.finish;
  const visual: NativeDiceAppearance = { ...appearance, ...(personal?.faces && { faces: personal.faces }),
    ...(personal?.model && { model: personal.model }), ...(customFinish && { finish: customFinish }) };
  return { visual, rules: personal?.rules };
}

function celebration(face: VisualFace, value: number, effect?: SharedDieEffect): SharedDiePlayback['effect'] {
  if (face.shared) return face.shared.effect;
  if (effect === 'always_sparkles') return 'sparkles';
  if (effect === 'min_sparkles' && value === 1) return 'sparkles';
  if (value !== face.sides) return undefined;
  if (effect === 'max_confetti') return 'confetti';
  return effect === 'max_sparkles' ? 'sparkles' : undefined;
}

// A projection can lose individual dice or actor styles without losing its chat ID.
export function rollProjection(entry: ChatEntry): string {
  return JSON.stringify([entry.kind, entry.authorId, 'visibility' in entry && entry.visibility,
    'sheetLaunch' in entry && entry.sheetLaunch, entry.kind === 'tray_throw' && entry.flick, facesFor(entry)]);
}

const trayLimit = 16;

/** Validate the entire entry before scheduling any part of it. */
function prepareEntry(entry: ChatEntry, state: AppearanceState, local: LocalVisuals | undefined, limit: number): NativeRollBatch | null {
  const faces = facesFor(entry);
  if (!faces.length || faces.reduce((n, face) => n + (face.sides === 100 ? 2 : 1), 0) > limit) return null;
  const dice: PhysicsDie[] = [];
  const appearances: Record<string, NativeDiceAppearance> = {};
  const batch: NativeRollBatch = { entryId: entry.id, dice, appearances };
  const publicRoll = !('visibility' in entry && entry.visibility !== 'public');
  let ruleMatch: NativeRollBatch['celebration'];
  const launch = faces[0]?.shared?.flick ?? ('sheetLaunch' in entry ? entry.sheetLaunch : entry.kind === 'tray_throw' ? entry.flick : undefined);
  if (launch) batch.launch = launch;
  for (const [index, face] of faces.entries()) {
    const kind = standardKind(face.sides);
    const value = face.rolled ?? face.value;
    if (!kind || !Number.isInteger(value) || value < 1 || value > face.sides) return null;
    const id = entry.id + ':' + String(index);
    const target = kind === 'd100' ? id + ':tens' : id;
    const { visual, rules } = appearanceFor(face, kind, entry, state, local);
    if (publicRoll && !batch.celebration) {
      const effect = celebration(face, value, state.diceRollEffects?.[face.role]);
      if (effect) batch.celebration = { id: target, effect };
      else if (!ruleMatch && rules) {
        const match = triggeredEffect(rules, value, face.sides);
        if (match) ruleMatch = { id: target, effect: match };
      }
    }
    let appearance = visual;
    if (face.custom) {
      // The physical face is an index, not its score. Only use the immutable
      // Host snapshot; the campaign definition may have changed or been deleted.
      const values = face.custom.values;
      if (!values || ![4, 6, 8, 10, 12, 20].includes(face.sides)
        || values.length !== face.sides
        || values.some(score => !Number.isInteger(score) || Math.abs(score) > 1000)
        || values[value - 1] !== face.custom.score) return null;
      appearance = { ...appearance, faceLabels: values.map(String) };
    }
    if (kind === 'd100') {
      // Decompose a complete Host result, not the formula or total. The
      // conventional all-zero pair is the visual representation of 100.
      const percentile = value % 100;
      const tens = id + ':tens';
      const ones = id + ':ones';
      dice.push({ id: tens, kind, value: percentile - percentile % 10 }, { id: ones, kind: 'd10ones', value: percentile % 10 });
      appearances[tens] = appearance;
      appearances[ones] = appearance;
    } else {
      dice.push({ id, kind, value });
      appearances[id] = appearance;
    }
  }
  // A projected table effect has priority across the entire throw.
  if (!batch.celebration && publicRoll) {
    for (const die of dice) {
      const effect = appearances[die.id]?.faces?.[faceSlot(die.kind, die.value)]?.effect;
      if (effect) {
        batch.celebration = { id: die.id, effect };
        break;
      }
    }
  }
  if (!batch.celebration && ruleMatch) batch.celebration = ruleMatch;
  return batch;
}

export function prepareNativeRoll(entry: ChatEntry, state: AppearanceState, local?: LocalVisuals): NativeRollBatch | null {
  return prepareEntry(entry, state, local, trayLimit);
}

/** Split near the midpoint, keeping percentile pairs and the six 4d6 sets intact. */
export function prepareNativeBatches(entry: ChatEntry, state: AppearanceState, local: LocalVisuals): NativeRollBatch[] {
  const roll = prepareEntry(entry, state, local, 2 * trayLimit);
  if (!roll) return [];
  if (roll.dice.length <= trayLimit) return [roll];
  const dice = [...roll.dice];
  let cut = Math.ceil(dice.length / 2);
  if (dice[cut]?.kind === 'd10ones') {
    if (dice.length === 2 * trayLimit) {
      // A pair straddles two full trays. The odd prefix must contain a single.
      const single = dice.findIndex(die => die.kind !== 'd100' && die.kind !== 'd10ones');
      const moved = dice.splice(single, 1);
      dice.splice(cut, 0, ...moved);
    } else cut--;
  }
  return [dice.slice(0, cut), dice.slice(cut)].map(part => {
    const batch = { ...roll, dice: part };
    if (!part.some(die => die.id === roll.celebration?.id)) delete batch.celebration;
    return batch;
  });
}

export type RollWindow = Pick<TableView, 'rev' | 'chatFrom' | 'chatEpoch' | 'state'>;

/** A resync/history replacement establishes a new baseline; only fresh appended entries play. */
export function createNativeRollCursor(initial: RollWindow) {
  let campaign = initial.state.campaign.id;
  let rev = initial.rev;
  let epoch = initial.chatEpoch ?? 0;
  let end = initial.chatFrom + initial.state.chat.length;
  let lastIds = new Set(initial.state.chat.map(entry => entry.id));
  return {
    accept(event: TableEvent): { entries: readonly ChatEntry[]; reset: boolean } {
      if (event.kind !== 'state') return { entries: [], reset: event.kind === 'closed' };
      if (event.state.campaign.id === campaign && event.rev < rev) return { entries: [], reset: false };
      const nextEpoch = event.chatEpoch ?? epoch;
      const nextEnd = event.chatFrom + event.state.chat.length;
      const nextIds = new Set(event.state.chat.map(entry => entry.id));
      const reset = campaign !== event.state.campaign.id || nextEpoch !== epoch || nextEnd < end || event.chatFrom > end;
      const entries = reset || event.rev === rev ? [] : event.state.chat.filter((entry, index) =>
        event.chatFrom + index >= end && !lastIds.has(entry.id));
      campaign = event.state.campaign.id;
      rev = event.rev;
      epoch = nextEpoch;
      end = nextEnd;
      lastIds = nextIds;
      return { entries, reset };
    },
  };
}
