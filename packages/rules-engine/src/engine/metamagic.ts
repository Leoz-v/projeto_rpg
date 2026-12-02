import type { DamageType } from '../schemas/common';
import type { MetamagicOption } from '../schemas/effect';
import type { Spell } from '../schemas/spell';
import type { ResolvedSpellPart } from './spells';
import type { SheetMetamagic } from './types';

/**
 * Metamagic ao conjurar (SRD 5.2.1, "Metamagic Options"; nota 0109): confere
 * se as opções escolhidas valem para a magia, quanto custam e o que mudam.
 * Quem gasta os pontos e aplica é o Host.
 */

/** As opções que se usam depois da rolagem, não ao conjurar (Empowered e Seeking). */
export const METAMAGIC_AFTER_ROLL: ReadonlySet<MetamagicOption> = new Set(['empowered', 'seeking']);

/** Os tipos que o Transmuted Spell troca entre si. */
export const TRANSMUTABLE_DAMAGE: readonly DamageType[] = ['acid', 'cold', 'fire', 'lightning', 'poison', 'thunder'];

export interface MetamagicRequest {
  options: readonly MetamagicOption[];
  /** O tipo novo do Transmuted Spell. */
  damageType?: DamageType | undefined;
}

export interface MetamagicContext {
  known: SheetMetamagic;
  /** As características com o estado ativo agora (o Innate Sorcery). */
  activeFeatures: ReadonlySet<string>;
  /** A opção sem custo do turno ainda não foi usada (Arcane Apotheosis). */
  freeAvailable: boolean;
  /** O círculo em que a magia é conjurada (o do espaço; sem espaço, o da magia). */
  castLevel: number;
  /** Os usos disponíveis de um recurso. */
  available: (resourceId: string) => number;
}

export type MetamagicResult =
  | { ok: false; error: string }
  | {
      ok: true;
      /** O que gastar, por recurso. */
      costs: { resourceId: string; amount: number }[];
      notes: string[];
      /** Círculos a mais nas partes (Twinned Spell). */
      levelBonus: number;
      /** O tipo novo do dano (Transmuted Spell). */
      transmute?: DamageType | undefined;
      /** Vantagem nas salvaguardas de Concentração desta magia (Extended Spell). */
      extendedConcentration: boolean;
      /** Usou a opção sem custo do turno. */
      freeUsed: boolean;
    };

const fail = (error: string): MetamagicResult => ({ ok: false, error });

/** A duração em minutos ("Concentration, up to 10 minutes" → 10), ou `undefined` (instantânea, até ser dissipada, especial). */
export function durationMinutes(duration: string): number | undefined {
  const match = /(\d+)\s*(round|minute|hour|day)s?/i.exec(duration);
  if (!match) return undefined;
  const amount = Number(match[1]);
  const unit = (match[2] ?? '').toLowerCase();
  const perUnit: Record<string, number> = { round: 0.1, minute: 1, hour: 60, day: 1440 };
  return amount * (perUnit[unit] ?? 0);
}

const MAX_EXTENDED_MINUTES = 24 * 60;

function minutesLabel(minutes: number): string {
  if (minutes % 1440 === 0) return `${minutes / 1440} dia(s)`;
  if (minutes % 60 === 0) return `${minutes / 60} hora(s)`;
  return `${minutes} minuto(s)`;
}

/** Os tipos de dano das partes estruturadas da magia (os à escolha também). */
function spellDamageTypes(spell: Spell): DamageType[] {
  return [...new Set(spell.resolution.flatMap((p) => ('damage' in p ? p.damage.flatMap((d) => (typeof d.type === 'string' ? [d.type] : d.type)) : [])))];
}

/** O que uma opção exige da magia; a nota para a mesa, ou o erro. */
function optionCheck(option: MetamagicOption, name: string, spell: Spell, request: MetamagicRequest, castLevel: number): { error: string } | { notes: string[] } {
  const structured = spell.resolution.length > 0;
  const textOnly = (what: string): { notes: string[] } => ({ notes: [`${name}: ${what} (magia só de texto: a mesa aplica)`] });
  switch (option) {
    case 'careful':
    case 'heightened': {
      const what = option === 'careful' ? 'escolha os protegidos na salvaguarda' : 'escolha o alvo com Desvantagem na salvaguarda';
      if (!structured) return textOnly(what);
      if (!spell.resolution.some((p) => p.kind === 'save')) return { error: `${name}: ${spell.name} não força salvaguarda` };
      return { notes: [`${name}: ${what}`] };
    }
    case 'distant': {
      const range = spell.range.trim();
      if (/^touch$/i.test(range)) return { notes: [`${name}: alcance de 30 ft`] };
      const feet = /^(\d+)\s*feet/i.exec(range);
      if (feet) return { notes: [`${name}: alcance de ${Number(feet[1]) * 2} ft`] };
      if (/mile/i.test(range)) return { notes: [`${name}: alcance dobrado (${range})`] };
      return { error: `${name}: o alcance de ${spell.name} (${range}) não dobra` };
    }
    case 'extended': {
      const minutes = durationMinutes(spell.duration);
      if (minutes === undefined || minutes < 1) return { error: `${name}: ${spell.name} dura menos de 1 minuto` };
      if (minutes >= MAX_EXTENDED_MINUTES) return { error: `${name}: ${spell.name} já dura 24 horas ou mais` };
      const notes = [`${name}: dura ${minutesLabel(Math.min(MAX_EXTENDED_MINUTES, minutes * 2))}`];
      if (spell.concentration) notes.push(`${name}: Vantagem nas salvaguardas para manter a Concentração`);
      return { notes };
    }
    case 'quickened':
      if (spell.castingTime.trim() !== 'Action') return { error: `${name}: o tempo de conjuração de ${spell.name} não é uma ação` };
      return { notes: [`${name}: conjurada como Ação Bônus; nenhuma outra magia de 1º círculo ou mais neste turno`] };
    case 'subtle':
      return { notes: [`${name}: sem componentes Verbais, Somáticos ou Materiais (menos os consumidos ou com custo)`] };
    case 'transmuted': {
      const to = request.damageType;
      if (to === undefined || !TRANSMUTABLE_DAMAGE.includes(to)) return { error: `${name}: escolha o tipo novo (ácido, frio, fogo, elétrico, veneno ou trovão)` };
      if (!structured) return textOnly('o dano de ácido, frio, fogo, elétrico, veneno ou trovão muda de tipo');
      const from = spellDamageTypes(spell).filter((t) => TRANSMUTABLE_DAMAGE.includes(t));
      if (from.length === 0) return { error: `${name}: ${spell.name} não causa dano de ácido, frio, fogo, elétrico, veneno ou trovão` };
      if (from.every((t) => t === to)) return { error: `${name}: o dano de ${spell.name} já é desse tipo` };
      return { notes: [] };
    }
    case 'twinned':
      if (spell.level === 0) return { error: `${name}: um truque não sobe de círculo` };
      if (castLevel >= 9) return { error: `${name}: a magia já está no 9º círculo` };
      if (!structured) return textOnly(`conjurada como de ${castLevel + 1}º círculo, para mais um alvo`);
      if (!spell.resolution.some((p) => p.count?.perSlot !== undefined)) return { error: `${name}: ${spell.name} não ganha alvos em círculos maiores` };
      return { notes: [`${name}: conjurada como de ${castLevel + 1}º círculo`] };
    case 'empowered':
    case 'seeking':
      return { error: `${name}: usa-se depois da rolagem, não ao conjurar` };
  }
}

/**
 * Confere as opções pedidas: conhecidas, sem repetir, uma por magia (duas com
 * o reforço do estado ativo), as exigências de cada uma e os pontos. Com a
 * opção sem custo do turno à mão, a mais cara sai de graça.
 */
export function checkMetamagic(spell: Spell, request: MetamagicRequest, ctx: MetamagicContext): MetamagicResult {
  const { options } = request;
  if (options.length === 0) return fail('Escolha uma opção de Metamagic');
  if (new Set(options).size !== options.length) return fail('Opção de Metamagic repetida');
  const boostOn = (boost: 'second_option' | 'free_once_per_turn'): SheetMetamagic['boosts'][number] | undefined =>
    ctx.known.boosts.find((b) => b.boost === boost && ctx.activeFeatures.has(b.whileFeature));
  const limit = boostOn('second_option') ? 2 : 1;
  if (options.length > limit) return fail(limit === 1 ? 'Só uma opção de Metamagic por magia' : 'No máximo duas opções de Metamagic por magia');
  if (request.damageType !== undefined && !options.includes('transmuted')) return fail('O tipo de dano novo é só do Transmuted Spell');

  const chosen = [];
  for (const option of options) {
    const known = ctx.known.options.find((o) => o.option === option);
    if (!known) return fail(`Você não conhece essa opção de Metamagic (${option})`);
    chosen.push(known);
  }
  const notes: string[] = [];
  for (const known of chosen) {
    const checked = optionCheck(known.option, known.name, spell, request, ctx.castLevel);
    if ('error' in checked) return fail(checked.error);
    notes.push(...checked.notes);
  }

  // A opção sem custo do turno: a mais cara (Arcane Apotheosis).
  const free = ctx.freeAvailable ? boostOn('free_once_per_turn') : undefined;
  const freeOption = free ? [...chosen].sort((a, b) => b.cost - a.cost)[0] : undefined;
  const costs = new Map<string, number>();
  for (const known of chosen) {
    if (known === freeOption) continue;
    costs.set(known.resourceId, (costs.get(known.resourceId) ?? 0) + known.cost);
  }
  for (const [resourceId, amount] of costs) {
    const left = ctx.available(resourceId);
    if (left < amount) return fail(`Metamagic: precisa de ${amount} ponto(s) e restam ${left}`);
  }
  if (free && freeOption) notes.push(`${free.name}: ${freeOption.name} sem custo`);
  const label = chosen.map((c) => (c === freeOption ? c.name : `${c.name} (${c.cost})`)).join(', ');
  return {
    ok: true,
    costs: [...costs].map(([resourceId, amount]) => ({ resourceId, amount })),
    notes: [`Metamagic: ${label}`, ...notes],
    levelBonus: options.includes('twinned') ? 1 : 0,
    ...(options.includes('transmuted') && request.damageType !== undefined ? { transmute: request.damageType } : {}),
    extendedConcentration: options.includes('extended') && spell.concentration,
    freeUsed: freeOption !== undefined,
  };
}

/** Troca os tipos de ácido, frio, fogo, elétrico, veneno e trovão das partes pelo novo (Transmuted Spell). */
export function transmuteParts(parts: readonly ResolvedSpellPart[], to: DamageType): ResolvedSpellPart[] {
  const swap = (type: DamageType): DamageType => (TRANSMUTABLE_DAMAGE.includes(type) ? to : type);
  return parts.map((part) => {
    if (!('damage' in part)) return part;
    const damage = part.damage.map((d) => {
      if (typeof d.type === 'string') return { ...d, type: swap(d.type) };
      const types = [...new Set(d.type.map(swap))];
      return { ...d, type: types.length === 1 && types[0] !== undefined ? types[0] : types };
    });
    return { ...part, damage };
  });
}
