import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { AbilitySchema, AreaSchema, DamageTypeSchema, exactSpellRangeFeet, SpellSchema, type Spell } from 'rules-engine/schemas';
import { DAMAGE_NAME } from 'rules-engine';
import { resolveSpellParts } from 'rules-engine/spells';
import { MAX_CONTENT_DICE, MAX_CONTENT_FLAT, contentDefinitionProblem } from '../../shared/protocol/content';
import type { StudioSpellReview } from '../../shared/compendium-studio';
import { ProgramHeader, projectReaction, ReactionProgram } from './reaction-program';

// Uma única instrução completa. Nada do programa bruto chega à mesa.
const Dice = z.string().max(24).regex(/^[1-9]\d?d(?:3|4|6|8|10|12|20|100)(?:\+[1-9]\d{0,2})?$/);
const Damage = z.array(z.strictObject({
  dice: Dice, type: DamageTypeSchema, perSlot: Dice.optional(),
})).min(1).max(4);
const CastTargets = z.literal('cast.targets');
const Save = z.strictObject({
  op: z.literal('saving_throw'), target: z.enum(['event.source', 'cast.targets']),
  dc: z.literal('caster.spellSaveDc'), ability: AbilitySchema, damage: Damage, onSuccess: z.enum(['none', 'half']),
});
const Step = z.discriminatedUnion('op', [
  Save,
  z.strictObject({ op: z.literal('spell_attack'), target: CastTargets, attackRange: z.enum(['melee', 'ranged']), damage: Damage }),
  z.strictObject({ op: z.literal('deal_damage'), target: CastTargets, damage: Damage }),
  z.strictObject({ op: z.literal('teleport'), target: z.literal('caster'), destination: z.strictObject({
    choose: z.literal(1), withinFeet: z.int().min(1).max(10000), relativeTo: z.literal('caster'),
    requiresSight: z.literal(true), unoccupied: z.literal(true),
  }) }),
]);
const resource = z.literal('normal_cast');
const Program = ProgramHeader.extend({
  generation: z.union([
    z.strictObject({ kind: z.literal('verified_adapter') }),
    z.strictObject({ kind: z.literal('content_pattern'), pattern: z.literal('visible_self_teleport') }),
    z.strictObject({ kind: z.literal('native_damage') }),
  ]).optional(),
  cost: z.union([
    z.strictObject({ action: z.literal(1), spellResource: resource }),
    z.strictObject({ bonusAction: z.literal(1), spellResource: resource }),
    z.strictObject({ reaction: z.literal(1), spellResource: resource }),
  ]),
  trigger: z.discriminatedUnion('event', [
    z.strictObject({ event: z.literal('spell_cast'), actor: z.literal('caster') }),
    z.strictObject({ event: z.literal('damage_applied'), target: z.literal('caster'), positiveDamage: z.literal(true),
      source: z.strictObject({ ref: z.literal('event.source'), kind: z.literal('creature'),
        rangeFeet: z.int().min(1).max(120), requiresSight: z.literal(true) }) }),
  ]),
  capabilities: z.array(z.string().min(1).max(64)).min(1).max(8),
  bindings: z.strictObject({ area: AreaSchema.optional(), cantripUpgrade: z.literal('damage').optional() }).optional(),
  steps: z.tuple([Step]),
});

type Program = z.infer<typeof Program>;
type Result = { spell: Spell; review: StudioSpellReview };

export function nativeSpellReview(spell: Spell, reason?: string): StudioSpellReview {
  const native = spell.resolution.length || spell.reaction || spell.shape || spell.summon;
  return { mode: native ? 'native' : 'manual', ...(reason ? { reason } : {}) };
}

function capabilitiesMatch(program: Program, expected: string[]): boolean {
  return program.capabilities.length === expected.length && expected.every(name => program.capabilities.includes(name));
}

// Conferir o maior dano possível com a mesma progressão usada pelo Host.
function damageWithinBudget(spell: Spell): boolean {
  const [part] = resolveSpellParts(spell, { slotLevel: 9, characterLevel: 20, modifier: 0 });
  if (!part || !('damage' in part)) return true;
  let dice = 0;
  let flat = 0;
  for (const damage of part.damage) {
    for (const term of damage.dice.split('+')) {
      const [count, sides] = term.split('d');
      if (sides === undefined) flat += Number(count);
      else dice += Number(count);
    }
  }
  return dice <= MAX_CONTENT_DICE && flat <= MAX_CONTENT_FLAT;
}

function project(spell: Spell, program: Program): unknown {
  const { cost, trigger, bindings, steps: [step] } = program;
  const area = bindings?.area;
  const upgrade = bindings?.cantripUpgrade;
  if (program.generation?.kind === 'content_pattern' && step.op !== 'teleport') return;
  if (program.generation?.kind === 'native_damage' && (step.op === 'teleport' || trigger.event !== 'spell_cast')) return;
  if ((spell.area && !area) || (spell.cantripUpgrade && !upgrade)) return;
  if (spell.duration !== 'Instantaneous' || spell.concentration || spell.ritual || spell.summon || spell.shape) return;
  if (step.op !== 'teleport' && (spell.level === 0 || spell.level === 9) && step.damage.some(d => d.perSlot)) return;
  if (trigger.event === 'damage_applied') {
    if (!('reaction' in cost) || area || upgrade || step.op !== 'saving_throw' || step.target !== 'event.source' ||
        !capabilitiesMatch(program, ['damage_retaliation'])) return;
    if (exactSpellRangeFeet(spell.range) !== trigger.source.rangeFeet) return;
    // O Studio também envia o rótulo e a contagem explícita de uma criatura.
    const existing = spell.resolution[0];
    const single = existing?.kind === 'save' && existing.count?.base === 1 && existing.count.perSlot === undefined;
    return { ...spell, reaction: { kind: 'damage_retaliation', rangeFeet: trigger.source.rangeFeet },
      resolution: [{ kind: 'save', ability: step.ability, onSuccess: step.onSuccess, damage: step.damage,
        ...(single ? { count: { base: 1 } } : {}), ...(existing?.label ? { label: existing.label } : {}) }] };
  }
  if ('reaction' in cost || spell.reaction || spell.castingTime.trim().toLowerCase().replace(/^1\s+/, '') !== ('action' in cost ? 'action' : 'bonus action')) return;
  if (step.op === 'teleport') {
    if (!capabilitiesMatch(program, ['teleport']) || spell.range !== 'Self' || spell.area || area || upgrade) return;
    return { ...spell, resolution: [{ kind: 'teleport', subject: 'self', distanceFeet: step.destination.withinFeet,
      requiresSight: true, requiresUnoccupiedSpace: true }] };
  }
  if (step.target !== 'cast.targets') return;
  if (area && (step.op !== 'saving_throw' || Object.values(area).some(value => typeof value === 'number' && value > 1000))) return;
  const required: string[] = [step.op];
  if (area) required.push('area_template');
  if (upgrade) required.push('cantrip_scaling');
  if (step.damage.some(d => d.perSlot)) required.push('slot_scaling');
  if (!capabilitiesMatch(program, required)) return;
  const part = step.op === 'saving_throw' ? { kind: 'save', ability: step.ability, onSuccess: step.onSuccess }
    : step.op === 'spell_attack' ? { kind: 'attack', attackKind: step.attackRange } : { kind: 'damage' };
  return { ...spell, resolution: [{ ...part, damage: step.damage }], ...(area ? { area } : {}),
    ...(upgrade ? { cantripUpgrade: upgrade } : {}) };
}

export function compileStudioSpell(spell: Spell, exportId: string, raw: unknown, supplement: Record<string, unknown>): Result {
  const fallback = (reason: string): Result => ({ spell, review: nativeSpellReview(spell, reason) });
  if (raw !== undefined && (!raw || typeof raw !== 'object' || JSON.stringify(raw).length > 16_384)) {
    return fallback('Formato ou tamanho do programa inválido.');
  }
  const flags = z.object({ compendiumStudio: z.object({ automation: z.unknown().optional(),
    original: z.unknown().optional() }).optional() }).safeParse(supplement.flags ?? {});
  if (!flags.success && raw !== undefined) return fallback('Metadados do suplemento inválidos.');
  const studio = flags.data?.compendiumStudio;
  if (studio?.automation !== undefined && !isDeepStrictEqual(studio.automation, raw)) {
    return fallback('O programa difere da cópia no suplemento.');
  }
  if (raw === undefined) return { spell, review: nativeSpellReview(spell) };
  const simple = Program.safeParse(raw).data;
  const reaction = simple ? undefined : ReactionProgram.safeParse(raw).data;
  const program = simple ?? reaction;
  if (!program) return fallback('Programa inválido ou operação ainda não suportada.');
  const original = z.object({ source: z.string().optional(), name: z.string().optional(), level: z.int().optional() })
    .safeParse(studio?.original ?? {});
  if (program.spellId !== exportId || program.baseLevel !== spell.level || program.source.name !== spell.name ||
      !original.success || (original.data.source !== undefined && original.data.source !== program.source.edition) ||
      (original.data.name !== undefined && original.data.name !== program.source.name) ||
      (original.data.level !== undefined && original.data.level !== program.baseLevel)) {
    return fallback('A identidade, a edição ou o círculo do programa não confere.');
  }
  const candidate = SpellSchema.safeParse(simple ? project(spell, simple) : reaction && projectReaction(spell, reaction));
  if (!candidate.success || contentDefinitionProblem(candidate.data) || !damageWithinBudget(candidate.data)) {
    return fallback('Custo, alvo, dados ou capacidades incompatíveis com a conjuração nativa.');
  }
  const next = candidate.data;
  if ((spell.resolution.length && !(reaction && 'interception' in reaction) && !isDeepStrictEqual(next.resolution, spell.resolution)) ||
      (spell.area && !isDeepStrictEqual(next.area, spell.area)) ||
      (spell.reaction && !isDeepStrictEqual(next.reaction, spell.reaction)) ||
      (spell.cantripUpgrade && next.cantripUpgrade !== spell.cantripUpgrade)) {
    return fallback('O programa diverge das regras nativas da magia.');
  }
  return { spell: next, review: { mode: 'compiled' } };
}

export function studioSpellMechanics(spell: Spell): string[] {
  const lines: string[] = [];
  if (spell.reaction?.kind === 'successful_roll_interrupt') {
    lines.push('Reação a um sucesso visível a até 60 ft · rola outro d20 e mantém o menor',
      'Outra criatura à vista pode receber Vantagem no próximo ataque, teste ou salvaguarda em até 10 rodadas');
  }
  if (spell.reaction?.kind === 'damage_interception') {
    lines.push('Reação em combate · resistência a um tipo do dano pendente até o início do próximo turno',
      spell.reaction.damageTypes.map(type => DAMAGE_NAME[type]).join(' / '),
      'Primeiro acerto corpo a corpo no próximo turno · +' + spell.reaction.die + ' por círculo do mesmo tipo de dano');
  }
  if (spell.reaction?.kind === 'counterspell' && spell.reaction.method === 'ability_check') {
    lines.push('Interrompe uma conjuração visível a até 60 ft · sem devolver o espaço',
      'Até o círculo usado, anula automaticamente. Acima dele, teste do atributo de conjuração contra CD 10 + círculo da magia alvo.');
  } else if (spell.reaction?.kind === 'counterspell') {
    lines.push('Interrompe uma conjuração visível a até 60 ft · salvaguarda de CON · na falha, devolve o espaço da magia anulada');
  }
  if (spell.reaction?.kind === 'damage_retaliation') {
    lines.push('Reage ao dano recebido · origem visível a até ' + String(spell.reaction.rangeFeet) + ' ft');
  }
  const area = spell.area;
  if (area) {
    switch (area.shape) {
      case 'sphere': lines.push('Esfera de raio ' + String(area.radius) + ' ft'); break;
      case 'emanation': lines.push('Emanação de raio ' + String(area.radius) + ' ft'); break;
      case 'cylinder': lines.push('Cilindro de raio ' + String(area.radius) + ' ft e altura ' + String(area.height) + ' ft'); break;
      case 'line': lines.push('Linha de ' + String(area.length) + ' × ' + String(area.width) + ' ft'); break;
      case 'cone': lines.push('Cone de ' + String(area.length) + ' ft'); break;
      case 'cube': lines.push('Cubo de ' + String(area.size) + ' ft'); break;
    }
  }
  for (const part of spell.resolution.slice(0, 12)) {
    if (part.kind === 'buff' && part.reaction) {
      lines.push('Reavalia o ataque contra a nova CA');
      for (const effect of part.effects) {
        if (effect.type === 'flat_bonus' && effect.target === 'ac' && typeof effect.value === 'number') {
          lines.push('CA ' + (effect.value > 0 ? '+' : '') + String(effect.value));
        }
      }
      if (part.reaction.negates.length) lines.push('Anula dano direto das magias vinculadas enquanto a proteção durar');
    }
    if (part.kind === 'teleport') lines.push('Teleporte de até ' + String(part.distanceFeet) + ' ft');
    if (part.kind === 'attack') lines.push(part.attackKind === 'melee' ? 'Ataque mágico corpo a corpo' : 'Ataque mágico à distância');
    if (part.kind === 'save') lines.push('Salvaguarda de ' + part.ability.toUpperCase() +
      (part.onSuccess === 'half' ? ' · metade do dano no sucesso' : ' · sem dano no sucesso'));
    if ('damage' in part) for (const d of part.damage.slice(0, 4)) {
      const type = typeof d.type === 'string' ? DAMAGE_NAME[d.type] : d.type.map(t => DAMAGE_NAME[t]).join(' / ');
      lines.push(d.dice + ' ' + type + (d.addModifier ? ' + modificador' : '') +
        (d.perSlot ? ' · +' + d.perSlot + ' por círculo adicional' : ''));
    }
  }
  if (spell.cantripUpgrade) lines.push('Progressão de truque nos níveis 5, 11 e 17');
  return lines;
}
