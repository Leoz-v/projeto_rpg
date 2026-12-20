import {
  chatDiceParts, missingParkedTrayDice, MAX_PENDING_TRAY_ROLLS, MAX_SHARED_THROW_DICE, TRAY_ROLL_TTL_MS,
  type ChatEntry, type Intent, type IntentData, type PatchOp, type PendingTrayRoll, type Role,
} from '../../shared/protocol';
import { notAllowed, type SessionContext, violation } from './context';
import { roll } from './map-tokens';
import { parkedTraySelection, placeSharedDice } from './shared-dice';

type TrayIntent = Extract<Intent, { kind: 'dice.tray_roll_start' | 'dice.tray_roll_throw' | 'dice.tray_roll_parked' | 'dice.tray_roll_spawn' | 'dice.tray_roll_finish' }>;

function replaceTray(value: PendingTrayRoll[]): PatchOp {
  return { op: 'add', path: '/pendingTrayRolls', value };
}

function settled(ctx: SessionContext, pending: PendingTrayRoll, revealWith = pending.lastThrowId): PatchOp[] {
  // Never call the RNG here. The same result survives a disconnect or campaign restart.
  if (!pending.result) return [];
  return [ctx.appendChat({ ...pending.result, trayPresented: true, ...(revealWith ? { revealWith } : {}) })];
}

export function expireTrayRolls(ctx: SessionContext, disconnectedId?: string): PatchOp[] {
  const current = ctx.current.pendingTrayRolls ?? [];
  const now = ctx.deps.now();
  const ready = current.filter(p => p.authorId === disconnectedId || ctx.current.players[p.authorId]?.connected !== true || p.expiresAt <= now);
  if (!ready.length) return [];
  const ids = new Set(ready.map(p => p.id));
  return [replaceTray(current.filter(p => !ids.has(p.id))), ...ready.flatMap(p => settled(ctx, p))];
}

function placeMissing(ctx: SessionContext, playerId: string, role: Role, pending: PendingTrayRoll, ifAvailable = false): PatchOp[] {
  const owned = (ctx.current.sharedDice ?? []).filter(die => die.ownerId === playerId);
  return placeSharedDice(ctx, playerId, role, missingParkedTrayDice(pending.slots, owned).map(sides => ({ sides })), { ifAvailable });
}

export function chatRollOps(ctx: SessionContext, playerId: string, role: Role,
  data: IntentData<'dice.roll'>, requested = false): PatchOp[] {
  const policy = ctx.current.interactiveDicePolicy ?? 'opt_in';
  const mode = data.interactive;
  const ordinary = () => [ctx.appendChat(roll(ctx, playerId, data))];
  const enabled = requested || mode === 'always' || (mode === 'table' && policy === 'opt_out');
  if (data.visibility !== 'public' || policy === 'disabled' || mode === 'never' || !enabled) return ordinary();

  const current = ctx.current.pendingTrayRolls ?? [];
  const problem = current.some(p => p.authorId === playerId) ? 'Termine seu arremesso pendente primeiro.'
    : current.length >= MAX_PENDING_TRAY_ROLLS ? 'A mesa já tem muitos arremessos pendentes.' : null;
  if (problem) {
    if (requested) throw violation(problem);
    return ordinary();
  }
  let count = 0;
  for (const part of chatDiceParts(data.formula)) if ('count' in part) count += part.count;
  if (count < 1 || count > MAX_SHARED_THROW_DICE) {
    if (requested) throw violation('O arremesso precisa de 1 a 8 dados.');
    return ordinary();
  }
  const result = roll(ctx, playerId, data);
  const pending: PendingTrayRoll = {
    id: result.id, authorId: playerId, formula: result.formula, ...(result.label ? { label: result.label } : {}),
    slots: result.rolls.map(die => ({ sides: die.sides, thrown: false })), expiresAt: result.at + TRAY_ROLL_TTL_MS, result,
  };
  return [replaceTray([...current, pending]), ...(data.autoSpawn ? placeMissing(ctx, playerId, role, pending, true) : [])];
}

export function trayRollOps(ctx: SessionContext, playerId: string, role: Role, intent: TrayIntent): PatchOp[] {
  const current = ctx.current.pendingTrayRolls ?? [];
  if (intent.kind === 'dice.tray_roll_start') {
    return chatRollOps(ctx, playerId, role, { ...intent.data, visibility: 'public' }, true);
  }
  const pending = current.find(p => p.id === intent.data.id);
  if (!pending) throw violation('O arremesso já terminou.');
  const rest = current.filter(p => p.id !== pending.id);
  if (intent.kind === 'dice.tray_roll_finish') {
    if (role !== 'gm' && pending.authorId !== playerId) throw notAllowed('Só quem rolou ou o mestre pode encerrar o arremesso.');
    return [replaceTray(rest), ...settled(ctx, pending)];
  }
  if (pending.authorId !== playerId) throw notAllowed('Só quem rolou pode arremessar esses dados.');
  if (pending.expiresAt <= ctx.deps.now()) return [replaceTray(rest), ...settled(ctx, pending)];
  if (intent.kind === 'dice.tray_roll_spawn') return placeMissing(ctx, playerId, role, pending);
  if (intent.kind === 'dice.tray_roll_parked') {
    const selection = parkedTraySelection(ctx, playerId, role, intent.data);
    const indexes: number[] = [];
    const rolls = selection.selected.map(die => {
      const slot = pending.slots.findIndex((candidate, i) => !candidate.thrown && candidate.sides === die.sides && !indexes.includes(i));
      const saved = pending.result?.rolls[slot];
      if (!saved) throw violation('Selecione somente dados do tamanho que falta nesta rolagem.');
      indexes.push(slot);
      return saved;
    });
    const { update, throws } = selection.throwDice(rolls.map(die => die.value));
    const only = throws[0];
    const part: Extract<ChatEntry, { kind: 'tray_throw' }> = {
      kind: 'tray_throw', ...ctx.entryBase(playerId), rolls,
      ...(throws.length === 1 && only ? { sharedThrow: only } : { sharedGroup: throws }),
    };
    return [update, ...present(ctx, current, pending, indexes, part)];
  }
  const { slot, flick, allRemaining } = intent.data;
  if (pending.slots[slot]?.thrown !== false) throw violation('Esse dado não está pendente.');
  // Preserve formula order even when the player grabs the last die. The Host
  // owns both the remaining slots and the values already rolled for them.
  const indexes = allRemaining ? pending.slots.flatMap((item, i) => item.thrown ? [] : [i]) : [slot];
  const rolls = indexes.map(i => {
    const die = pending.result?.rolls[i];
    if (!die) throw violation('Esse dado não está pendente.');
    return die;
  });
  const part: Extract<ChatEntry, { kind: 'tray_throw' }> = {
    kind: 'tray_throw', ...ctx.entryBase(playerId), rolls, ...(flick ? { flick } : {}),
  };
  return present(ctx, current, pending, indexes, part);
}

function present(ctx: SessionContext, current: PendingTrayRoll[], pending: PendingTrayRoll, indexes: number[],
  part: Extract<ChatEntry, { kind: 'tray_throw' }>): PatchOp[] {
  const slots = pending.slots.map((p, i) => indexes.includes(i) ? { ...p, thrown: true } : p);
  const allThrown = slots.every(p => p.thrown);
  return [
    replaceTray(allThrown ? current.filter(p => p.id !== pending.id) : current.map(p => p.id === pending.id ? { ...p, slots, lastThrowId: part.id } : p)),
    ctx.appendChat(part),
    ...(allThrown ? settled(ctx, pending, part.id) : []),
  ];
}
