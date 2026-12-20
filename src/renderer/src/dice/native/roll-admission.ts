import {
  type ActorDiceStyles, type ChatEntry, type DiceStyle,
  type RecordedDiceTerm, type SessionState, type SharedDieFinish, type CustomRollFace,
} from '../../../../shared/protocol';
import type { TableEvent, TableView } from '../../../../shared/ipc';
import type { DieKind } from './geometry';
import type { NativeDiceAppearance } from './preview';
import type { PhysicsDie } from './physics';
import { nativeAppearance } from './native-appearance';
import type { NativeDiceLibrary } from './design-library';

type RecordedFace = {
  sides: number; value: number; rolled?: number | undefined; fixed?: true | undefined;
  custom?: CustomRollFace | undefined; worldStyle?: DiceStyle | undefined;
};
type Role = 'free' | 'attack' | 'check' | 'save' | 'initiative' | 'damage' | 'healing';
type VisualFace = RecordedFace & { role: Role; finish?: SharedDieFinish | undefined; actorStyles?: ActorDiceStyles | undefined };
type DamageGroup = Extract<ChatEntry, { kind: 'damage_roll' }>['groups'][number];
type D20 = Pick<Extract<ChatEntry, { kind: 'd20_roll' }>, 'dice' | 'diceTerms' | 'modifierDice' | 'diceFinish' | 'diceStyles'>;
type LocalVisuals = { playerId: string; library: Pick<NativeDiceLibrary, 'styleFor'> };
type AppearanceState = Pick<SessionState, 'players' | 'diceRoleStyles' | 'diceRollFinishes'>;

export interface NativeRollBatch {
  entryId: string;
  dice: readonly PhysicsDie[];
  appearances: Readonly<Record<string, NativeDiceAppearance>>;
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

function damageFaces(groups: readonly DamageGroup[], finish?: SharedDieFinish, actorStyles?: ActorDiceStyles): VisualFace[] {
  return groups.flatMap(group => {
    const faces = group.diceTerms && !group.rolls.some(die => die.custom || die.fixed)
      ? termsOf(group.diceTerms) : group.rolls.filter(die => !die.fixed);
    return faces.map(face => ({ ...face, role: 'damage' as const, finish, actorStyles }));
  });
}

function d20Faces(roll: D20, role: Role): VisualFace[] {
  const modifiers = (roll.modifierDice ?? []).flatMap(group => group.rolls.filter(die => !die.fixed));
  const faces = roll.diceTerms && !modifiers.some(die => die.custom) ? termsOf(roll.diceTerms) : [
    ...roll.dice.map(value => ({ sides: 20, value })),
    ...modifiers,
  ];
  return faces.map(face => ({ ...face, role, finish: roll.diceFinish, actorStyles: roll.diceStyles }));
}

function facesFor(entry: ChatEntry): VisualFace[] {
  switch (entry.kind) {
    case 'roll':
    case 'tray_throw': {
      // A completed pending roll has already presented its individual throws.
      if (entry.kind === 'roll' && entry.trayPresented) return [];
      return entry.rolls.map((die, index) => ({
        ...die, role: 'free',
        finish: entry.sharedThrow?.finish ?? entry.sharedGroup?.[index]?.finish,
      }));
    }
    case 'd20_roll':
      return d20Faces(entry, entry.target.kind === 'save' ? 'save' : 'check');
    case 'npc_d20_roll':
      return d20Faces({ ...entry, diceTerms: entry.diceTerms, modifierDice: entry.modifierDice, diceFinish: entry.diceFinish, diceStyles: entry.diceStyles }, 'check');
    case 'damage_roll':
      return damageFaces(entry.groups, entry.diceFinish, entry.diceStyles);
    case 'attack_roll': {
      const extra = [
        ...(entry.mirrorDice ?? []).map(value => ({ sides: 6, value })),
        ...(entry.reflectionDie && !entry.reflectionDie.fixed ? [entry.reflectionDie] : []),
      ].map(die => ({ ...die, role: 'attack' as const, finish: entry.diceFinish, actorStyles: entry.diceStyles }));
      const damage = entry.damage;
      const penalty = (damage?.penaltyRolls ?? []).flatMap<RecordedFace>(roll => roll.diceTerms && !roll.rolls.some(die => die.custom || die.fixed) ? termsOf(roll.diceTerms) : roll.rolls.filter(die => !die.fixed));
      const discarded = damage?.discardedWeaponRoll;
      const unused: RecordedFace[] = discarded ? (discarded.diceTerms && !discarded.rolls.some(die => die.custom || die.fixed) ? termsOf(discarded.diceTerms) : discarded.rolls.filter(die => !die.fixed)) : [];
      return [
        ...d20Faces(entry, 'attack'), ...extra,
        ...damageFaces(damage?.groups ?? [], entry.diceFinish, entry.diceStyles),
        ...[...penalty, ...unused].map(die => ({ ...die, role: 'damage' as const, finish: entry.diceFinish, actorStyles: entry.diceStyles })),
      ];
    }
    case 'save_roll':
      return [
        ...entry.results.flatMap(result => d20Faces({ ...result, diceTerms: result.diceTerms, modifierDice: result.modifierDice, diceFinish: result.diceFinish, diceStyles: result.diceStyles }, 'save')),
        ...damageFaces(entry.damage?.groups ?? []),
      ];
    default: return [];
  }
}

function appearanceFor(face: VisualFace, kind: DieKind, entry: ChatEntry, state: AppearanceState, local?: LocalVisuals): NativeDiceAppearance {
  const isShared = (entry.kind === 'roll' || entry.kind === 'tray_throw') && (entry.sharedThrow !== undefined || entry.sharedGroup !== undefined);
  const finish = isShared ? face.finish ?? 'midnight' : state.diceRollFinishes?.[face.role] ?? face.finish ?? state.players[entry.authorId]?.sharedRollFinish ?? 'midnight';
  const tableFinish = state.diceRollFinishes?.[face.role] ?? face.finish;
  const personal = !isShared && tableFinish === undefined && face.worldStyle === undefined
    ? local?.library.styleFor(kind === 'd10ones' ? 'd100' : kind, face.custom?.denomination, entry.authorId === local.playerId)
    : undefined;
  const scope = kind === 'd2' || kind === 'd3' ? undefined : kind === 'd10ones' ? 'd100' : kind;
  const roleStyles = state.diceRoleStyles?.[face.role];
  const styles = isShared ? undefined : {
    ...personal, ...face.actorStyles?.global, ...(scope && face.actorStyles?.[scope]),
    ...roleStyles?.global, ...(scope && roleStyles?.[scope]), ...face.worldStyle,
  };
  return nativeAppearance(styles, finish);
}

/** Consumes a projected entry only. Never reconstructs outcomes from totals or formula text. */
export function prepareNativeRoll(entry: ChatEntry, state: AppearanceState, local?: LocalVisuals): NativeRollBatch | null {
  const faces = facesFor(entry);
  if (faces.length === 0 || faces.length > 16) return null;
  const dice: PhysicsDie[] = [];
  const appearances: Record<string, NativeDiceAppearance> = {};
  for (const [index, face] of faces.entries()) {
    const kind = standardKind(face.sides);
    const value = face.rolled ?? face.value;
    if (!kind || !Number.isInteger(value) || value < 1 || value > face.sides) return null;
    const id = entry.id + ':' + String(index);
    let appearance = appearanceFor(face, kind, entry, state, local);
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
    if (dice.length > 16) return null;
  }
  return { entryId: entry.id, dice, appearances };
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
