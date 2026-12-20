import type { Rng } from 'rules-engine';
import { chatDiceParts, type CustomDiceTerm, type CustomRollFace, type Intent, MAX_CUSTOM_DICE_TERMS, type PatchOp, type RecordedDiceTerm, type Role, type DiceStyle, type WorldDieDesign, MAX_WORLD_DICE_DESIGNS } from '../../shared/protocol';
import { type SessionContext, violation } from './context';

export function rollChatDice(formula: string, catalog: readonly CustomDiceTerm[], rng: Rng, designs: readonly WorldDieDesign[] = []) {
  const parts = Array.from(chatDiceParts(formula), part => {
    if ('flat' in part) return part;
    const sides = Number(part.denomination);
    if (Number.isFinite(sides)) {
      const design = part.worldDesign === undefined ? undefined : designs.find(item => item.alias === part.worldDesign);
      if (part.worldDesign !== undefined && design?.sides !== sides) {
        throw violation(`O visual ${part.worldDesign} não está publicado para d${sides}.`);
      }
      return { ...part, sides, term: undefined, worldStyle: design?.style };
    }
    const term = catalog.find(item => item.denomination === part.denomination);
    if (!term) throw violation(`O dado d${part.denomination} não existe nesta campanha.`);
    return { ...part, sides: term.values.length, term, worldStyle: undefined };
  });

  // Validate the entire formula against the current catalog before consuming any RNG.
  const rolls: { sides: number; value: number; custom?: CustomRollFace; worldStyle?: DiceStyle }[] = [];
  const diceTerms: RecordedDiceTerm[] = [];
  let total = 0;
  for (const part of parts) {
    if ('flat' in part) {
      total += part.flat;
      continue;
    }
    if (part.count === 0) continue;
    const term: RecordedDiceTerm = { sides: part.sides, count: part.count, total: 0, sign: part.sign === -1 ? -1 : 1, results: [] };
    diceTerms.push(term);
    for (let i = 0; i < part.count; i++) {
      const value = rng.roll(part.sides);
      const score = part.term?.values[value - 1] ?? value;
      total += part.sign * score;
      term.total += score;
      term.results.push({ face: value, status: 'kept' });
      rolls.push({ sides: part.sides, value, ...(part.term ? { custom: { denomination: part.denomination, score, values: [...part.term.values] } } : {}), ...(part.worldStyle ? { worldStyle: { ...part.worldStyle } } : {}) });
    }
  }
  return { rolls, total, diceTerms };
}

export function worldDiceDesignOps(ctx: SessionContext, role: Role, intent: Extract<Intent, { kind: 'dice.world_design_save' | 'dice.world_design_remove' }>): PatchOp[] {
  ctx.requireGm(role);
  const current = ctx.current.worldDiceDesigns ?? [];
  const remaining = current.filter(design => design.alias !== intent.data.alias);
  if (intent.kind === 'dice.world_design_remove' && remaining.length === current.length) return [];
  if (intent.kind === 'dice.world_design_save') {
    if (remaining.length >= MAX_WORLD_DICE_DESIGNS) throw violation('A biblioteca de dados da mesa está cheia.');
    remaining.push(intent.data);
    remaining.sort((a, b) => a.alias.localeCompare(b.alias));
  }
  return [{ op: 'add', path: '/worldDiceDesigns', value: remaining }];
}

export function customDiceTermOps(ctx: SessionContext, role: Role, intent: Extract<Intent, { kind: 'dice.term_save' | 'dice.term_remove' }>): PatchOp[] {
  ctx.requireGm(role);
  const catalog = ctx.current.customDiceTerms ?? [];
  const remaining = catalog.filter(term => term.denomination !== intent.data.denomination);
  if (intent.kind === 'dice.term_remove' && remaining.length === catalog.length) return [];
  if (intent.kind === 'dice.term_save') {
    if (remaining.length >= MAX_CUSTOM_DICE_TERMS) throw violation('A campanha atingiu o limite de dados personalizados.');
    remaining.push(intent.data);
    remaining.sort((a, b) => a.denomination.localeCompare(b.denomination));
  }
  return [{ op: 'add', path: '/customDiceTerms', value: remaining }];
}
