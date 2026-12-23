import { MANUAL_SHEET_ROLL_TTL_MS, type Intent, type IntentData, type PatchOp, type Role } from '../../shared/protocol';
import { postChecks } from './roll-advantage';
import { makeAttack, prepareCharacterWeapon, prepareSheetD20, prepareSheetDamage, rollDamage, rollFromSheet } from './attacks';
import { requireCombatTargets } from './combat-targets';
import { type SessionContext, violation } from './context';
import { prepareHitDie, spendHitDie } from './rest';

export type ManualSheetRollIntent = Extract<Intent, { kind: 'roll.manual_prepare' | 'roll.manual_attack_prepare' | 'roll.manual_damage_prepare' | 'roll.manual_hit_die_prepare' | 'roll.manual_throw' | 'roll.manual_cancel' }>;
const RECENT_IDS_PER_PLAYER = 64;
type Pending = { requestId: string; expiresAt: number } & (
  { kind: 'check'; data: IntentData<'roll.d20'> } |
  { kind: 'attack'; data: Omit<IntentData<'roll.manual_attack_prepare'>, 'requestId'> } |
  { kind: 'damage'; data: IntentData<'roll.damage'> } |
  { kind: 'hitDie'; data: IntentData<'hit_dice.spend'> }
);

/** Ephemeral Host-only state: no pending dice, secret options, or RNG reach a snapshot. */
export class ManualSheetRolls {
  private readonly pending = new Map<string, Pending>();
  private readonly recent = new Map<string, Map<string, number>>();

  private prune(now: number): void {
    for (const [playerId, rolled] of this.recent) {
      for (const [requestId, expiresAt] of rolled) if (expiresAt <= now) rolled.delete(requestId);
      if (rolled.size === 0) this.recent.delete(playerId);
    }
    for (const [playerId, pending] of this.pending) if (pending.expiresAt <= now) this.disconnect(playerId, now);
  }

  disconnect(playerId: string, now: number): void {
    const pending = this.pending.get(playerId);
    if (!pending) return;
    this.pending.delete(playerId);
    const recent = this.recent.get(playerId) ?? new Map<string, number>();
    recent.set(pending.requestId, now + MANUAL_SHEET_ROLL_TTL_MS * 2);
    this.recent.set(playerId, recent);
    while (recent.size > RECENT_IDS_PER_PLAYER) {
      const oldest = recent.keys().next().value;
      if (oldest === undefined) break;
      recent.delete(oldest);
    }
  }

  restChanged(now: number): void {
    for (const [playerId, pending] of this.pending) {
      if (pending.kind === 'hitDie') this.disconnect(playerId, now);
    }
  }

  handle(ctx: SessionContext, playerId: string, role: Role, intent: ManualSheetRollIntent): PatchOp[] | undefined {
    const now = ctx.deps.now();
    this.prune(now);
    const pending = this.pending.get(playerId);
    const { requestId } = intent.data;
    if (intent.kind === 'roll.manual_prepare' || intent.kind === 'roll.manual_attack_prepare' || intent.kind === 'roll.manual_damage_prepare' || intent.kind === 'roll.manual_hit_die_prepare') {
      if (pending?.requestId === requestId) return undefined;
      if (pending) throw violation('Já existe um arremesso preparado. Termine ou cancele primeiro.');
      if (this.recent.get(playerId)?.has(requestId)) throw violation('Este arremesso já foi encerrado.');
      const ready = { requestId, expiresAt: now + MANUAL_SHEET_ROLL_TTL_MS };
      if (intent.kind === 'roll.manual_hit_die_prepare') {
        const { characterId, die } = intent.data;
        const data = { characterId, die };
        prepareHitDie(ctx, playerId, role, data, true);
        this.pending.set(playerId, { ...ready, kind: 'hitDie', data });
      } else if (intent.kind === 'roll.manual_damage_prepare') {
        const { characterId, instanceId, critical, versatile, visibility } = intent.data;
        const data = { characterId, instanceId, critical, versatile, visibility };
        prepareSheetDamage(ctx, playerId, role, data);
        this.pending.set(playerId, { ...ready, kind: 'damage', data });
      } else if (intent.kind === 'roll.manual_attack_prepare') {
        const { attacker, targetTokenId, advantage, disadvantage, visibility, riders, use, damageType, mastery } = intent.data;
        const data = { attacker, targetTokenId, advantage, disadvantage, visibility, riders, use, damageType, mastery };
        requireCombatTargets(ctx, playerId, role, [targetTokenId], attacker);
        prepareCharacterWeapon(ctx, playerId, role, attacker, data);
        this.pending.set(playerId, { ...ready, kind: 'attack', data: structuredClone(data) });
      } else {
        const { characterId, target, advantage, disadvantage, visibility } = intent.data;
        const data = { characterId, target, advantage, disadvantage, visibility };
        prepareSheetD20(ctx, playerId, role, data);
        this.pending.set(playerId, { ...ready, kind: 'check', data: structuredClone(data) });
      }
      return undefined;
    }
    if (intent.kind === 'roll.manual_cancel') {
      if (pending?.requestId === requestId) this.disconnect(playerId, now);
      return undefined;
    }
    if (pending?.requestId !== requestId) throw violation('Arremesso não encontrado, cancelado ou expirado.');
    // Revalidate ownership and current rules, consume once, then generate the result on the Host.
    this.disconnect(playerId, now);
    if (pending.kind === 'attack') {
      const data = pending.data;
      requireCombatTargets(ctx, playerId, role, [data.targetTokenId], data.attacker);
      // Check the weapon before Sanctuary or any other reaction can consume a roll.
      prepareCharacterWeapon(ctx, playerId, role, data.attacker, data);
      return makeAttack(ctx, playerId, role, data, undefined, undefined, undefined, undefined, intent.data.flick);
    }
    if (pending.kind === 'hitDie') {
      return spendHitDie(ctx, playerId, role, pending.data, { flick: intent.data.flick });
    }
    if (pending.kind === 'damage') {
      return [ctx.appendChat(rollDamage(ctx, playerId, role, pending.data, intent.data.flick))];
    }
    const entry = rollFromSheet(ctx, playerId, role, pending.data);
    return postChecks(ctx, [{ ...entry, ...(intent.data.flick ? { sheetLaunch: intent.data.flick } : {}) }]);
  }
}
