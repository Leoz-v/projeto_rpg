/**
 * Espaços de magia (SRD 5.2.1, "Spell Slots" e "Pact Magic"; nota 0051). A
 * ficha dá quantos há de cada círculo; a mesa guarda só os gastos.
 * Sem dependências de valor: a tela importa por `rules-engine/spell-slots`.
 */

/**
 * Espaços gastos: por círculo ("1" → quantos de 1º círculo) e os da Magia de
 * Pacto. `created`: espaços a mais por círculo, criados com pontos (Font of
 * Magic; nota 0109), que somem no descanso longo.
 */
export interface SpellSlotsSpent {
  byLevel: Readonly<Partial<Record<string, number>>>;
  pact: number;
  created?: Readonly<Partial<Record<string, number>>> | undefined;
}

export const NO_SPELL_SLOTS_SPENT: SpellSlotsSpent = { byLevel: {}, pact: 0 };

export interface SlotPool {
  level: number;
  total: number;
  available: number;
}

/**
 * Espaços que ainda podem ser gastos: por círculo (os da ficha mais os
 * criados) e os da Magia de Pacto. Gastos a mais (depois de desfazer um
 * nível) contam como 0.
 */
export function availableSpellSlots(
  spellcasting: { slots: readonly number[]; pactSlots?: { count: number; level: number } | undefined },
  spent: SpellSlotsSpent,
): { levels: SlotPool[]; pact: SlotPool | undefined } {
  const created = spent.created ?? {};
  const levels = Array.from({ length: 9 }, (_, i) => i + 1).flatMap((level) => {
    const total = (spellcasting.slots[level - 1] ?? 0) + (created[String(level)] ?? 0);
    if (total <= 0) return [];
    return [{ level, total, available: Math.max(0, total - (spent.byLevel[String(level)] ?? 0)) }];
  });
  const pactSlots = spellcasting.pactSlots;
  const pact = pactSlots && pactSlots.count > 0 ? { level: pactSlots.level, total: pactSlots.count, available: Math.max(0, pactSlots.count - spent.pact) } : undefined;
  return { levels, pact };
}

/** O que cada descanso devolve: o longo, todos (e os criados somem); o curto, os da Magia de Pacto. */
export function spellSlotsAfterRest(spent: SpellSlotsSpent, rest: 'short' | 'long'): SpellSlotsSpent {
  return rest === 'long' ? NO_SPELL_SLOTS_SPENT : { ...spent, pact: 0 };
}

// --- Recursos convertidos em espaços (nota 0111) --------------------------------

type Spellcasting = Parameters<typeof availableSpellSlots>[0];

/** Um a mais (ou a menos) num registro por círculo; o círculo que chega a 0 sai. */
function bump(record: Readonly<Partial<Record<string, number>>>, level: number, delta: number): Record<string, number> {
  const key = String(level);
  const count = Math.max(0, (record[key] ?? 0) + delta);
  return Object.fromEntries([...Object.entries(record).filter((e): e is [string, number] => e[0] !== key && e[1] !== undefined), ...(count > 0 ? [[key, count] as const] : [])]);
}

/** Um espaço criado do círculo, que some no descanso longo (Font of Magic, Wild Resurgence). */
export const withCreatedSlot = (spent: SpellSlotsSpent, level: number): SpellSlotsSpent => ({ ...spent, created: bump(spent.created ?? {}, level, 1) });

/** Um espaço do círculo (ou de Pacto) gasto. */
export const withSpentSlot = (spent: SpellSlotsSpent, slot: { level: number } | 'pact'): SpellSlotsSpent =>
  slot === 'pact' ? { ...spent, pact: spent.pact + 1 } : { ...spent, byLevel: bump(spent.byLevel, slot.level, 1) };

/**
 * Recupera os espaços da Magia de Pacto gastos: até a metade do máximo,
 * arredondada para cima (Magical Cunning), ou todos (Eldritch Master).
 */
export function recoverPactSlots(spellcasting: Spellcasting, spent: SpellSlotsSpent, mode: 'half' | 'all'): { ok: false; error: string } | { ok: true; spent: SpellSlotsSpent; recovered: number } {
  const pact = spellcasting.pactSlots;
  if (!pact || pact.count === 0) return { ok: false, error: 'Sem espaços da Magia de Pacto' };
  const used = Math.min(spent.pact, pact.count);
  if (used === 0) return { ok: false, error: 'Nenhum espaço da Magia de Pacto gasto' };
  const recovered = Math.min(used, mode === 'all' ? pact.count : Math.ceil(pact.count / 2));
  return { ok: true, spent: { ...spent, pact: used - recovered }, recovered };
}

/**
 * Recupera os espaços gastos dos círculos escolhidos (um por item da lista),
 * somando até `budget` círculos e nenhum acima de `maxSlotLevel` (Arcane
 * Recovery, Natural Recovery).
 */
export function recoverChosenSlots(
  spellcasting: Spellcasting,
  spent: SpellSlotsSpent,
  levels: readonly number[],
  limits: { budget: number; maxSlotLevel: number },
): { ok: false; error: string } | { ok: true; spent: SpellSlotsSpent } {
  if (levels.length === 0) return { ok: false, error: 'Escolha os espaços para recuperar' };
  const high = levels.find((l) => l > limits.maxSlotLevel);
  if (high !== undefined) return { ok: false, error: `Nenhum espaço acima do ${limits.maxSlotLevel}º círculo` };
  const total = levels.reduce((sum, l) => sum + l, 0);
  if (total > limits.budget) return { ok: false, error: `Os círculos somam ${total}; o limite é ${limits.budget}` };
  let next = spent;
  for (const level of levels) {
    const pool = availableSpellSlots(spellcasting, next).levels.find((p) => p.level === level);
    if (!pool || pool.available >= pool.total) return { ok: false, error: `Nenhum espaço de ${level}º círculo gasto para recuperar` };
    next = { ...next, byLevel: bump(next.byLevel, level, -1) };
  }
  return { ok: true, spent: next };
}
