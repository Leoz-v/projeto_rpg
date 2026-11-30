import { availableUses, effectiveConditions, inspirationRollOf, reduceDamage, rollDice } from 'rules-engine';
import { type ChatEntry, type IntentData, type PatchOp, type Role, toPointer } from '../../shared/protocol';
import { targetOf } from './attacks';
import { type SessionContext, violation } from './context';
import { changeResource } from './resources';
import { redactEntry } from './visibility';
import { inCombat } from './vitality';

/**
 * Usos na rolagem de outra criatura (nota 0090): Cutting Words e Improve
 * Fate, usados depois, na entrada já resolvida do chat, enquanto a
 * consequência ainda está pendente. O Host refaz a conta: o ataque que passa
 * a errar tira a proposta de dano; o dano cortado muda as propostas.
 */

const withoutChat = (ops: PatchOp[]): PatchOp[] => ops.filter((op) => !op.path.startsWith('/chat/'));

type Roll = 'attack' | 'check' | 'save' | 'damage';

export function reactToRoll(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'roll.react'>): PatchOp[] {
  const { character, sheet } = ctx.sheetOf(playerId, role, data.characterId);
  const use = sheet.rollReactions.find((r) => r.id === data.featureId);
  if (!use) throw violation('Este uso não está na ficha');
  const resource = sheet.resources.find((r) => r.id === use.resourceId);
  const left = resource ? availableUses(resource.max, character.resourcesSpent, resource.id) : 0;
  if (!resource || left < 1) throw violation(`${use.name}: sem usos`);
  if (character.deathSaves.dead) throw violation(`${character.name} está morto`);
  if (use.reaction && effectiveConditions(character.conditions.active.map((c) => c.condition)).has('incapacitated')) throw violation(`${character.name} está Incapacitado: sem Reação`);

  const entry = ctx.current.chat.find((e) => e.id === data.entryId);
  if (!entry) throw violation('A rolagem não está mais no chat');
  if (redactEntry(entry, { playerId, role }, ctx.current.tokens).kind === 'hidden_roll') throw violation('Você não vê esta rolagem');
  if (ctx.current.chat.some((e) => e.kind === 'roll_reaction' && e.entryOf === entry.id && e.part === data.part)) throw violation('Esta rolagem já foi mudada');
  if (use.apply === 'subtract' && data.sign === 'bonus') throw violation(`${use.name} só subtrai`);
  if (use.apply === 'choose' && data.sign === undefined) throw violation(`${use.name}: escolha somar ou subtrair`);

  const combat = ctx.current.combat;
  const fighting = use.reaction && combat !== null && inCombat(ctx, character.id) ? combat : undefined;
  if (fighting?.usedReactions?.some((r) => r.characterId === character.id)) throw violation(`${character.name} já usou a Reação: ela volta no início do próximo turno`);

  const kind = rollKind(entry, data.part);
  if (!kind) throw violation(data.part === 'roll' ? 'Esta rolagem não tem um d20 para mudar' : 'Esta rolagem não tem dano para mudar');
  if (!use.rolls.includes(kind)) throw violation(`${use.name} não vale nesta rolagem`);

  const rolled = rollDice(use.dice, ctx.deps.rng);
  const value = data.sign === 'bonus' ? rolled.total : -rolled.total;
  const changed = data.part === 'roll' ? changeD20(ctx, entry, value, use.apply) : changeDamage(ctx, entry, value);
  const notes = [...changed.notes];
  if (use.note !== undefined) notes.push(use.note);
  if (use.reaction && !fighting) notes.push('Fora do combate: confiram se a Reação já foi usada nesta rodada');

  const ops: PatchOp[] = [
    ctx.appendChat({
      kind: 'roll_reaction',
      ...ctx.entryBase(playerId),
      entryOf: entry.id,
      part: data.part,
      characterId: character.id,
      characterName: character.name,
      featureName: use.name.slice(0, 100),
      visibility: 'visibility' in entry ? entry.visibility : 'public',
      dice: use.dice,
      rolled: rolled.rolls.map((r) => r.value),
      value,
      before: changed.before,
      after: changed.after,
      notes: notes.slice(0, 50),
    }),
    ...withoutChat(changeResource(ctx, playerId, role, { kind: 'resource.spend', data: { characterId: character.id, resourceId: resource.id, amount: 1 } })),
    ...changed.ops,
  ];
  if (fighting) ops.push(ctx.replaceCombat({ ...fighting, usedReactions: [...(fighting.usedReactions ?? []), { characterId: character.id, round: fighting.round }] }));
  return ops;
}

/** Que tipo de rolagem a parte da entrada é, ou `undefined` se não há o que mudar. */
function rollKind(entry: ChatEntry, part: 'roll' | 'damage'): Roll | undefined {
  if (part === 'roll') {
    if (entry.kind === 'attack_roll') return 'attack';
    if (entry.kind === 'd20_roll') return inspirationRollOf(entry.target);
    return undefined;
  }
  if (entry.kind === 'attack_roll' || entry.kind === 'save_roll') return entry.damage ? 'damage' : undefined;
  if (entry.kind === 'damage_roll' || entry.kind === 'spell_damage' || entry.kind === 'mastery_damage') return 'damage';
  return undefined;
}

interface Changed {
  before: number;
  after: number;
  ops: PatchOp[];
  notes: string[];
}

/** O d20 com o valor: no ataque, o Host confere de novo contra a CA do alvo (o 20 e o 1 naturais continuam valendo). */
function changeD20(ctx: SessionContext, entry: ChatEntry, value: number, apply: 'subtract' | 'choose'): Changed {
  if (entry.kind === 'd20_roll') return { before: entry.total, after: entry.total + value, ops: [], notes: ['A mesa julga o resultado'] };
  if (entry.kind !== 'attack_roll') throw violation('Esta rolagem não tem um d20 para mudar');
  // Subtrair só muda um acerto (Cutting Words: "succeeds on an attack roll").
  if (apply === 'subtract' && !entry.hit) throw violation('Só depois de um acerto');
  const target = ctx.current.tokens[entry.targetTokenId];
  if (!target) throw violation('O alvo não está mais no mapa');
  const after = entry.total + value;
  const hits = entry.natural === 20 ? true : entry.natural === 1 ? false : after >= targetOf(ctx, target).ac;
  const ops: PatchOp[] = [];
  const notes: string[] = [];
  if (entry.hit && !hits) {
    const proposalId = entry.damage?.proposalId;
    if (proposalId !== undefined && ctx.current.proposals[proposalId]) {
      ops.push({ op: 'remove', path: toPointer('proposals', proposalId) });
      notes.push('Agora erra: o dano proposto saiu');
    } else notes.push(entry.damage ? 'Agora erra: o dano já foi aplicado ou descartado, o mestre desfaz' : 'Agora erra');
    if (entry.mastery || entry.spellOf) notes.push('O que o acerto já fez fica com o mestre');
  } else if (!entry.hit && hits) {
    notes.push('Agora acerta: o mestre rola e aplica o dano');
  } else notes.push(hits ? (entry.natural === 20 ? 'Continua acertando (20 natural)' : 'Continua acertando') : entry.natural === 1 ? 'Continua errando (1 natural)' : 'Continua errando');
  return { before: entry.total, after, ops, notes };
}

/** O dano menos o valor: nas propostas pendentes da entrada, cada uma pelas defesas do alvo; numa rolagem solta, o total. */
function changeDamage(ctx: SessionContext, entry: ChatEntry, value: number): Changed {
  if (entry.kind === 'damage_roll') return { before: entry.total, after: Math.max(0, entry.total + value), ops: [], notes: [] };
  const pending = Object.values(ctx.current.proposals).filter((p) => p.entryId === entry.id);
  if (pending.length === 0) throw violation('O dano já foi aplicado ou descartado');
  let before = 0;
  let after = 0;
  const ops: PatchOp[] = pending.map((p): PatchOp => {
    const reduced = reduceDamage(p.amount, p.parts, -value);
    before += p.amount;
    after += reduced.total;
    return { op: 'replace', path: toPointer('proposals', p.id), value: { ...p, amount: reduced.total, parts: reduced.parts } };
  });
  return { before, after, ops, notes: pending.length > 1 ? [`Em ${pending.length} alvos, pelas defesas de cada um`] : [] };
}
