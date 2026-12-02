import { availableSpellSlots } from 'rules-engine';
import { type Intent, type PatchOp, type Role, type SessionCharacter, type SpellSlotRef, toPointer } from '../../shared/protocol';
import { type SessionContext, violation } from './context';

/** Espaços de magia gastos e recuperados (nota 0051). Funções do executor da sessão (`HostSession`), sobre o `SessionContext`. */

/** Gasta ou recupera um espaço de magia (de um círculo, ou da Magia de Pacto), conferindo a ficha. */
export function changeSpellSlot(ctx: SessionContext, playerId: string, role: Role, intent: Extract<Intent, { kind: 'spell_slot.spend' | 'spell_slot.restore' }>): PatchOp[] {
  const { character, sheet } = ctx.sheetOf(playerId, role, intent.data.characterId);
  const { slot } = intent.data;
  const pools = availableSpellSlots(sheet.spellcasting, character.spellSlotsSpent);
  const pool = slot === 'pact' ? pools.pact : pools.levels.find((p) => p.level === slot.level);
  const label = slot === 'pact' ? 'da Magia de Pacto' : `de ${slot.level}º círculo`;
  if (!pool) throw violation(`${character.name} não tem espaços ${label}`);
  const spend = intent.kind === 'spell_slot.spend';
  if (spend && pool.available === 0) throw violation(`${character.name} não tem espaço ${label} disponível`);
  if (!spend && pool.available === pool.total) throw violation(`${character.name} não gastou nenhum espaço ${label}`);
  const delta = spend ? 1 : -1;
  const spent = character.spellSlotsSpent;
  let next: SessionCharacter['spellSlotsSpent'];
  if (slot === 'pact') {
    next = { ...spent, pact: Math.max(0, spent.pact + delta) };
  } else {
    const key = String(slot.level) as keyof SessionCharacter['spellSlotsSpent']['byLevel'];
    const count = Math.max(0, (spent.byLevel[key] ?? 0) + delta);
    // Círculo sem nada gasto sai do registro.
    const byLevel = Object.fromEntries([...Object.entries(spent.byLevel).filter(([k]) => k !== key), ...(count > 0 ? [[key, count] as const] : [])]);
    next = { ...spent, byLevel };
  }
  return [
    { op: 'replace', path: toPointer('characters', character.id, 'spellSlotsSpent'), value: next },
    ctx.appendChat({
      kind: 'spell_slot',
      ...ctx.entryBase(playerId),
      characterId: character.id,
      characterName: character.name,
      event: spend ? 'spent' : 'restored',
      slot,
      available: pool.available - delta,
      total: pool.total,
    }),
  ];
}

/** Um a mais (ou a menos) num registro por círculo; o círculo que chega a 0 sai. */
function bump(record: Readonly<Partial<Record<string, number>>>, level: number, delta: number): Record<string, number> {
  const key = String(level);
  const count = Math.max(0, (record[key] ?? 0) + delta);
  return Object.fromEntries([...Object.entries(record).filter((e): e is [string, number] => e[0] !== key && e[1] !== undefined), ...(count > 0 ? [[key, count] as const] : [])]);
}

/**
 * Font of Magic (nota 0109): gasta o espaço e ganha pontos iguais ao círculo
 * (sem passar do máximo), ou gasta os pontos e cria um espaço do círculo,
 * que some no descanso longo. Uma entrada só no chat, com os dois lados.
 */
export function convertSpellSlot(ctx: SessionContext, playerId: string, role: Role, intent: Extract<Intent, { kind: 'spell_slot.convert' | 'spell_slot.create' }>): PatchOp[] {
  const { character, sheet } = ctx.sheetOf(playerId, role, intent.data.characterId);
  const conversion = sheet.slotConversion;
  if (!conversion) throw violation(`${character.name} não troca espaços de magia por pontos`);
  const resource = sheet.resources.find((r) => r.id === conversion.resourceId);
  if (!resource) throw violation(`${character.name} não tem ${conversion.resourceId}`);
  const { name } = conversion;
  const spent = character.spellSlotsSpent;
  const pointsSpent = Math.min(character.resourcesSpent[resource.id] ?? 0, resource.max);
  const pools = availableSpellSlots(sheet.spellcasting, spent);
  const withPoints = (used: number): Record<string, number> =>
    Object.fromEntries([...Object.entries(character.resourcesSpent).filter(([id]) => id !== resource.id), ...(used > 0 ? [[resource.id, used] as const] : [])]);
  const entry = (event: 'converted' | 'created', slot: SpellSlotRef, available: number, total: number, amount: number, used: number): PatchOp =>
    ctx.appendChat({
      kind: 'spell_slot',
      ...ctx.entryBase(playerId),
      characterId: character.id,
      characterName: character.name,
      event,
      slot,
      available,
      total,
      points: { amount, resource: resource.name.slice(0, 100), left: resource.max - used },
    });

  if (intent.kind === 'spell_slot.convert') {
    const { slot } = intent.data;
    const pool = slot === 'pact' ? pools.pact : pools.levels.find((p) => p.level === slot.level);
    if (!pool || pool.available === 0) throw violation(`${character.name} não tem esse espaço disponível`);
    const gained = Math.min(pool.level, pointsSpent);
    if (gained === 0) throw violation(`${name}: ${resource.name} já no máximo`);
    const next = slot === 'pact' ? { ...spent, pact: spent.pact + 1 } : { ...spent, byLevel: bump(spent.byLevel, pool.level, 1) };
    const used = pointsSpent - gained;
    return [
      { op: 'replace', path: toPointer('characters', character.id, 'spellSlotsSpent'), value: next },
      { op: 'replace', path: toPointer('characters', character.id, 'resourcesSpent'), value: withPoints(used) },
      entry('converted', slot, pool.available - 1, pool.total, gained, used),
    ];
  }
  const { level } = intent.data;
  const option = conversion.create.find((c) => c.slotLevel === level);
  if (!option) throw violation(`${name}: ainda não cria espaço de ${level}º círculo`);
  const left = resource.max - pointsSpent;
  if (left < option.cost) throw violation(`${name}: o espaço de ${level}º círculo custa ${option.cost} e restam ${left}`);
  const pool = pools.levels.find((p) => p.level === level);
  if ((pool?.total ?? 0) >= 20) throw violation(`${name}: espaços demais de ${level}º círculo`);
  const used = pointsSpent + option.cost;
  return [
    { op: 'replace', path: toPointer('characters', character.id, 'spellSlotsSpent'), value: { ...spent, created: bump(spent.created ?? {}, level, 1) } },
    { op: 'replace', path: toPointer('characters', character.id, 'resourcesSpent'), value: withPoints(used) },
    entry('created', { level }, (pool?.available ?? 0) + 1, (pool?.total ?? 0) + 1, option.cost, used),
  ];
}
