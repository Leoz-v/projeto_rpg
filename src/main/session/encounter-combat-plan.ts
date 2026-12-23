import { creatureD20, creatureTraitRoll, creatureTraits, rollD20 } from 'rules-engine';
import { MAX_COMBATANTS, MIN_INITIATIVE, MAX_INITIATIVE, type EncounterBlueprint, type EncounterCombatPlan, type IntentData, type SavedEncounter } from '../../shared/protocol';
import { rollInitiatives } from './combat';
import { type SessionContext, violation } from './context';

type Variant = EncounterBlueprint['variants'][number];
type Member = EncounterCombatPlan['members'][number];
type Result = NonNullable<Member['initiative']>;
const defaultMember = (key: string): Member => ({ key, include: true, surprised: false, hidden: false });

export function clearPlanRolls(plan: EncounterCombatPlan): EncounterCombatPlan {
  return { events: plan.events, members: plan.members.map(member => {
    const copy = { ...member };
    if (copy.initiative?.source === 'roll') delete copy.initiative;
    return copy;
  }) };
}

export function preserveVariantPlan(old: Variant | undefined, incoming: Variant): Variant {
  const { name, enemies, loot } = incoming;
  if (!old || (!old.combatPlan && !old.preparedHp)) return { name, enemies, loot };
  const same = JSON.stringify(old.enemies) === JSON.stringify(enemies);
  return { name, enemies, loot, ...(old.combatPlan ? { combatPlan: same ? old.combatPlan : { members: [], events: old.combatPlan.events } } : {}),
    ...(same && old.rolledQuantities ? { rolledQuantities: old.rolledQuantities } : {}), ...(same && old.preparedHp ? { preparedHp: old.preparedHp } : {}) };
}

function templateInitiative(ctx: SessionContext, monsterId: string, surprised: boolean, manual?: number): Result {
  const creature = ctx.deps.creature(monsterId);
  if (!creature || !ctx.deps.monsterExists(monsterId)) throw violation('Monstro não encontrado no compêndio');
  const conditions = new Set<never>();
  const traits = creatureTraitRoll(creatureTraits(creature), { kind: 'initiative' }, { shield: false, conditions, bloodied: false, roll: {} });
  // A new blueprint token has no active conditions, approved passive items, armor loadout or map auras yet.
  const own = creatureD20({ label: 'Iniciativa', modifier: creature.initiative }, { conditions, exhaustion: 0 },
    { kind: 'initiative' }, { disadvantage: surprised }, [], traits);
  return { total: manual ?? Math.max(MIN_INITIATIVE, Math.min(MAX_INITIATIVE, rollD20(own.input, ctx.deps.rng).total)),
    modifier: own.input.modifier, source: manual === undefined ? 'roll' : 'manual' };
}

export function saveEncounterCombatPlan(ctx: SessionContext, record: SavedEncounter, data: IntentData<'encounter.plan.save'>,
  rollQuantity: (row: Variant['enemies'][number]) => number): Partial<SavedEncounter> {
  const variant = data.variant === undefined ? undefined : record.blueprint?.variants.find(v => v.name === data.variant);
  if (data.variant !== undefined && !variant) throw violation('Variante não encontrada');
  for (const event of data.events) ctx.requireAsset(event.image);
  const old = variant?.combatPlan ?? (variant ? undefined : record.combatPlan);
  const all = variant ? variant.enemies.flatMap((row, i) => row.positions.map((_, j) => ({
    key: String(i) + ':' + String(j), row: i, slot: j, monsterId: row.monsterId,
  }))) : record.tokenIds.map(key => ({ key, row: -1, slot: -1, monsterId: ctx.current.tokens[key]?.monsterId ?? null }));
  if (data.members.some(m => !all.some(row => row.key === m.key))) throw violation('Membro fora do plano');
  if (variant && all.some(row => !row.monsterId || !ctx.deps.monsterExists(row.monsterId))) throw violation('Monstro não encontrado no compêndio');
  const counts = variant ? variant.rolledQuantities ?? (data.preRoll ? variant.enemies.map(rollQuantity) : undefined) : undefined;
  const active = new Set(all.filter(row => variant
    ? row.slot < (counts?.[row.row] ?? variant.enemies[row.row]?.positions.length ?? 0)
    : ctx.current.tokens[row.key]?.mapId === record.mapId && !ctx.current.tokens[row.key]?.dead).map(row => row.key));
  const members = all.map(row => {
    const prior = old?.members.find(m => m.key === row.key);
    const draft = data.members.find(m => m.key === row.key);
    if (!draft) return prior ? { ...prior } : defaultMember(row.key);
    const { key, include, surprised, hidden, manualInitiative } = draft;
    const next: Member = { key, include, surprised, hidden };
    if (manualInitiative !== undefined && manualInitiative !== null) {
      next.initiative = variant && row.monsterId ? templateInitiative(ctx, row.monsterId, surprised, manualInitiative)
        : { total: manualInitiative, modifier: prior?.initiative?.modifier ?? 0, source: 'manual' };
    } else if (manualInitiative === undefined && prior?.initiative && prior.surprised === surprised) {
      next.initiative = prior.initiative;
    }
    return next;
  });
  const included = members.filter(m => m.include && active.has(m.key));
  if (included.length + data.events.length > MAX_COMBATANTS) throw violation('Limite de combatentes atingido');
  if (data.preRoll) {
    const rollable = included.filter(m => m.initiative?.source !== 'manual');
    if (variant) {
      for (const member of rollable) {
        const row = all.find(r => r.key === member.key);
        if (!row?.monsterId) throw violation('Membro inválido');
        member.initiative = templateInitiative(ctx, row.monsterId, member.surprised);
      }
    } else if (rollable.length) {
      const rolled = rollInitiatives(ctx, { tokenIds: rollable.map(m => m.key), surprisedTokenIds: rollable.filter(m => m.surprised).map(m => m.key) });
      for (const member of rollable) {
        const value = rolled.combatants.find(c => c.tokenId === member.key);
        if (value?.initiative != null) member.initiative = { total: value.initiative, modifier: value.modifier ?? 0, source: 'roll' };
      }
    }
  }
  const combatPlan: EncounterCombatPlan = { members, events: data.events };
  if (!variant) return { combatPlan };
  const blueprint = record.blueprint;
  if (!blueprint) throw violation('Modelo não encontrado');
  return { blueprint: { variants: blueprint.variants.map(v => v.name === variant.name
    ? { ...v, combatPlan, ...(counts ? { rolledQuantities: counts } : {}) } : v) } };
}
