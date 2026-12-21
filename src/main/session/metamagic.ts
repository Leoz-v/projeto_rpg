import { applyDamage, availableUses, checkAfterRoll, type DamageGroup, damageNotes, damagePartsOf, type DiePick, empoweredDice, rerollDamageDice, saveDamage } from 'rules-engine';
import { type ChatEntry, type DamageProposal, type IntentData, type PatchOp, type RecordedDiceTerm, type Role, type Token, toPointer } from '../../shared/protocol';
import { saveOf, targetOf } from './attacks';
import { activeFeatures, freeMetamagic, seekSpellAttack } from './casting';
import { type SessionContext, violation } from './context';
import { changeResource } from './resources';
import { alreadyChanged } from './roll-reactions';

/**
 * Metamagic depois da rolagem (nota 0110): Empowered Spell rola de novo os
 * dados escolhidos do dano de uma magia, e Seeking Spell, o d20 do ataque de
 * magia que errou. Só quem conjurou (o dono do personagem, ou o mestre), uma
 * vez por rolagem, gastando os pontos da opção (ou a opção sem custo do turno).
 */

const withoutChat = (ops: PatchOp[]): PatchOp[] => ops.filter((op) => !op.path.startsWith('/chat/'));

type AttackEntry = Extract<ChatEntry, { kind: 'attack_roll' }>;
type SaveEntry = Extract<ChatEntry, { kind: 'save_roll' }>;
type SpellDamageEntry = Extract<ChatEntry, { kind: 'spell_damage' }>;

export function useMetamagicAfterRoll(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'spell.metamagic'>): PatchOp[] {
  const entry = ctx.current.chat.find((e) => e.id === data.entryId);
  if (!entry) throw violation('A rolagem não está mais no chat');
  const spellOf = 'spellOf' in entry ? entry.spellOf : undefined;
  const cast = spellOf ? ctx.current.chat.find((e) => e.id === spellOf.entryId) : undefined;
  if (cast?.kind !== 'spell_cast') throw violation('Só numa rolagem de magia');
  if (cast.characterId === undefined) throw violation('Só nas magias de um personagem');
  const { character, sheet } = ctx.sheetOf(playerId, role, cast.characterId);
  if (character.deathSaves.dead) throw violation(`${character.name} está morto`);

  const free = freeMetamagic(ctx, character);
  const checked = checkAfterRoll(data.option, {
    known: sheet.metamagic,
    activeFeatures: activeFeatures(character),
    freeAvailable: free.available,
    available: (id) => {
      const resource = sheet.resources.find((r) => r.id === id);
      return resource ? availableUses(resource.max, character.resourcesSpent, id) : 0;
    },
  });
  if (!checked.ok) throw violation(checked.error);
  const notes = [...checked.notes];
  const costOps: PatchOp[] = [];
  if (checked.cost) {
    const { resourceId, amount } = checked.cost;
    const resource = sheet.resources.find((r) => r.id === resourceId);
    costOps.push(...withoutChat(changeResource(ctx, playerId, role, { kind: 'resource.spend', data: { characterId: character.id, resourceId, amount } })));
    if (resource) notes.push(`${resource.name}: ${availableUses(resource.max, character.resourcesSpent, resourceId) - amount}/${resource.max}`);
  }
  if (checked.freeUsed) {
    const used = free.use();
    costOps.push(...used.ops);
    notes.push(...used.notes);
  }

  if (data.option === 'seeking') {
    if (data.dice !== undefined) throw violation('Seeking Spell rola o d20, não os dados do dano');
    if (entry.kind !== 'attack_roll') throw violation(`${checked.name}: só num ataque de magia`);
    const ops = seeking(ctx, playerId, role, entry, data.damageType, [`${checked.name}: d20 de novo (era ${entry.natural}, total ${entry.total})`, ...notes]);
    return [...ops, ...costOps];
  }
  if (data.damageType !== undefined) throw violation('O tipo de dano é só do Seeking Spell');
  if (!data.dice) throw violation(`${checked.name}: escolha os dados para rolar de novo`);
  const limit = empoweredDice(sheet.abilities.cha.modifier);
  if (data.dice.length > limit) throw violation(`${checked.name}: até ${limit} dado(s)`);
  const done = empowered(ctx, entry, data.dice);
  return [
    ctx.appendChat({
      kind: 'metamagic_roll',
      ...ctx.entryBase(playerId),
      entryOf: entry.id,
      option: 'empowered',
      characterId: character.id,
      characterName: character.name,
      name: checked.name.slice(0, 100),
      visibility: 'visibility' in entry ? entry.visibility : 'public',
      rerolled: done.rerolled,
      ...empoweredPlayback(entry, done.rerolled),
      targets: done.targets,
      notes: [...notes, ...done.notes].map((n) => n.slice(0, 200)).slice(0, 50),
    }),
    ...done.ops,
    ...costOps,
  ];
}

/** Seeking Spell: só no ataque que errou, sem outra mudança no d20 e uma vez. A metade do dano do erro sai. */
function seeking(ctx: SessionContext, playerId: string, role: Role, entry: AttackEntry, damageType: IntentData<'spell.metamagic'>['damageType'], notes: string[]): PatchOp[] {
  if (entry.rerollOf !== undefined) throw violation('Esta já é a rolagem nova do Seeking Spell: vale ela');
  if (ctx.current.chat.some((e) => e.kind === 'attack_roll' && e.rerollOf === entry.id)) throw violation('Este ataque já foi rolado de novo');
  if (entry.hit) throw violation('Seeking Spell: só depois de um ataque que errou');
  if (alreadyChanged(ctx, entry.id, 'roll', undefined)) throw violation('Esta rolagem já foi mudada');
  const ops: PatchOp[] = [];
  // Acid Arrow: o erro propôs metade do dano; a rolagem nova decide.
  if (entry.damage) {
    if (!(entry.damage.proposalId in ctx.current.proposals)) throw violation('O dano do erro já foi aplicado ou descartado: o mestre decide');
    ops.push({ op: 'remove', path: toPointer('proposals', entry.damage.proposalId) });
  }
  return [...ops, ...seekSpellAttack(ctx, playerId, role, entry, damageType ?? entry.damage?.groups[0]?.type, notes)];
}

interface Empowered {
  rerolled: (Extract<ReturnType<typeof rerollDamageDice>, { ok: true }>['rerolled'][number] & { result?: number })[];
  targets: { tokenId: string; name: string; before: number; after: number }[];
  ops: PatchOp[];
  notes: string[];
}

/** Group only the replacement dice, in the order actually rolled. Never count untouched dice in this throw. */
function empoweredPlayback(
  entry: ChatEntry,
  picks: Empowered['rerolled'],
): { diceTerms?: RecordedDiceTerm[] } {
  const diceTerms: RecordedDiceTerm[] = [];
  const seen = new Set<string>();
  let previous: string | undefined;
  for (const pick of picks) {
    const groups = entry.kind === 'attack_roll' || entry.kind === 'save_roll' ? entry.damage?.groups
      : entry.kind === 'spell_damage' ? entry.results[pick.result ?? 0]?.groups : undefined;
    const group = groups?.[pick.group];
    const terms = group?.diceTerms;
    if (!group || !terms || group.rolls.some(die => die.fixed) || terms.reduce((count, term) => count + term.count, 0) !== group.rolls.length) return {};
    let offset = 0;
    const termIndex = terms.findIndex(term => {
      offset += term.count;
      return pick.die < offset;
    });
    const source = terms[termIndex];
    if (source?.sides !== pick.sides || source.keep !== undefined) return {};
    const key = `${pick.result ?? 0}:${pick.group}:${termIndex}`;
    if (key !== previous) {
      // Non-contiguous terms would require reordering physical faces. Keep plain playback instead.
      if (seen.has(key)) return {};
      seen.add(key);
      previous = key;
      diceTerms.push({ sides: source.sides, count: 0, total: 0, ...(source.sign === -1 ? { sign: -1 } : {}), results: [] });
    }
    const term = diceTerms.at(-1);
    if (!term) return {};
    term.count++;
    term.total += pick.custom?.score ?? pick.after;
    term.results.push({ face: pick.after, status: 'kept' });
  }
  return diceTerms.length ? { diceTerms } : {};
}

/** Empowered Spell: rola de novo os dados escolhidos e troca as propostas pendentes pelo dano novo, pelas defesas de cada alvo. */
function empowered(ctx: SessionContext, entry: ChatEntry, picks: NonNullable<IntentData<'spell.metamagic'>['dice']>): Empowered {
  if (ctx.current.chat.some((e) => e.kind === 'metamagic_roll' && e.entryOf === entry.id)) throw violation('O dano já foi rolado de novo');
  if (alreadyChanged(ctx, entry.id, 'damage', undefined)) throw violation('O dano já foi mudado');
  if (entry.kind === 'attack_roll') return empoweredAttack(ctx, entry, onlyFirst(picks));
  if (entry.kind === 'save_roll') return empoweredSave(ctx, entry, onlyFirst(picks));
  if (entry.kind === 'spell_damage') return empoweredDirect(ctx, entry, picks);
  throw violation('Esta rolagem não tem dano de magia');
}

/** Numa rolagem só (ataque, salvaguarda), sem projétil. */
function onlyFirst(picks: NonNullable<IntentData<'spell.metamagic'>['dice']>): DiePick[] {
  if (picks.some((p) => (p.result ?? 0) !== 0)) throw violation('Esta rolagem tem um dano só');
  return picks.map(({ group, die }) => ({ group, die }));
}

function reroll(ctx: SessionContext, groups: readonly DamageGroup[], picks: readonly DiePick[]): Extract<ReturnType<typeof rerollDamageDice>, { ok: true }> {
  // A later metamagic choice is a separate event. Its amended groups must not
  // reuse the structured terms from the original throw.
  const clean = (group: DamageGroup & { diceTerms?: unknown }): DamageGroup => {
    const copy = { ...group };
    delete copy.diceTerms;
    return copy;
  };
  const done = rerollDamageDice(groups.map(clean), picks, ctx.deps.rng);
  if (!done.ok) throw violation(done.error);
  return done;
}

/** A proposta pendente que o Host pode trocar: sem reação ao dano já usada nela. */
function openProposal(ctx: SessionContext, proposalId: string | undefined): DamageProposal | undefined {
  const proposal = proposalId !== undefined ? ctx.current.proposals[proposalId] : undefined;
  if (proposal?.reaction) throw violation(`O dano já teve ${proposal.reaction.name}: o mestre acerta o valor`);
  return proposal;
}

const replaceProposal = (proposal: DamageProposal, damage: { total: number; parts: DamageProposal['parts'] }): PatchOp => ({
  op: 'replace',
  path: toPointer('proposals', proposal.id),
  value: { ...proposal, amount: damage.total, parts: damage.parts },
});

function empoweredAttack(ctx: SessionContext, entry: AttackEntry, picks: DiePick[]): Empowered {
  if (!entry.damage) throw violation('Este ataque não tem dano');
  const proposal = openProposal(ctx, entry.damage.proposalId);
  if (!proposal) throw violation('O dano já foi aplicado ou descartado');
  const token = ctx.current.tokens[entry.targetTokenId];
  if (!token) throw violation('O alvo não está mais no mapa');
  const done = reroll(ctx, entry.damage.groups, picks);
  // No erro com metade (Acid Arrow), cada tipo pela metade, como no ataque.
  const instances = done.groups.map((g) => ({ amount: entry.hit ? g.total : Math.floor(g.total / 2), type: g.type }));
  const applied = applyDamage(targetOf(ctx, token).defenses, instances, ctx.deps.rng);
  return {
    rerolled: done.rerolled,
    targets: [{ tokenId: token.id, name: token.name, before: proposal.amount, after: applied.total }],
    ops: [replaceProposal(proposal, { total: applied.total, parts: damagePartsOf(applied.instances) })],
    notes: damageNotes(applied),
  };
}

/** O resultado atual da salvaguarda do alvo: depois de um dado de inspiração ou de um uso na rolagem. */
function saveSuccess(ctx: SessionContext, entry: SaveEntry, token: Token, success: boolean): boolean {
  const changed = ctx.current.chat.findLast((e) => e.kind === 'roll_reaction' && e.entryOf === entry.id && e.part === 'roll' && e.target?.tokenId === token.id);
  if (changed?.kind === 'roll_reaction' && changed.target) return changed.target.after;
  const inspired = token.characterId !== null ? ctx.current.chat.find((e) => e.kind === 'inspiration_roll' && e.entryOf === entry.id && e.characterId === token.characterId) : undefined;
  return inspired?.kind === 'inspiration_roll' && inspired.success !== undefined ? inspired.success : success;
}

function empoweredSave(ctx: SessionContext, entry: SaveEntry, picks: DiePick[]): Empowered {
  if (!entry.damage) throw violation('Esta salvaguarda não tem dano');
  if (Object.values(ctx.current.pendingSaves).some((p) => p.entryId === entry.id)) throw violation('Uma falha ainda espera o mestre (Resistência Lendária)');
  if (Object.values(ctx.current.pendingInspirations).some((p) => p.wait.kind === 'save' && p.wait.save.entryId === entry.id)) throw violation('Uma falha ainda espera a inspiração');
  const done = reroll(ctx, entry.damage.groups, picks);
  const incoming = done.groups.map((g) => ({ amount: g.total, type: g.type }));
  const result: Empowered = { rerolled: done.rerolled, targets: [], ops: [], notes: [] };
  for (const r of entry.results) {
    if (!r.damage) continue;
    const proposal = openProposal(ctx, r.damage.proposalId);
    const token = ctx.current.tokens[r.targetTokenId];
    if (!proposal || !token) {
      if (r.damage.proposalId !== undefined) result.notes.push(`${r.targetName}: o dano já foi aplicado ou descartado, o mestre acerta`);
      continue;
    }
    const save = saveOf(ctx, token, entry.ability, entry.against, entry.declared);
    const applied = saveDamage({ damage: incoming, onSuccess: entry.onSuccess, defenses: save.defenses, evasion: save.evasion }, saveSuccess(ctx, entry, token, r.success), ctx.deps.rng);
    result.targets.push({ tokenId: token.id, name: token.name, before: proposal.amount, after: applied.total });
    result.ops.push(replaceProposal(proposal, { total: applied.total, parts: damagePartsOf(applied.instances) }));
  }
  if (result.ops.length === 0) throw violation('O dano já foi aplicado ou descartado');
  return result;
}

function empoweredDirect(ctx: SessionContext, entry: SpellDamageEntry, picks: NonNullable<IntentData<'spell.metamagic'>['dice']>): Empowered {
  const byResult = new Map<number, DiePick[]>();
  for (const p of picks) byResult.set(p.result ?? 0, [...(byResult.get(p.result ?? 0) ?? []), { group: p.group, die: p.die }]);
  const result: Empowered = { rerolled: [], targets: [], ops: [], notes: [] };
  for (const [index, list] of byResult) {
    const r = entry.results[index];
    if (!r) throw violation('Esse projétil não está na rolagem');
    const proposal = openProposal(ctx, r.proposalId);
    const token = ctx.current.tokens[r.targetTokenId];
    if (!proposal || !token) throw violation(`${r.targetName}: o dano já foi aplicado ou descartado`);
    const done = reroll(ctx, r.groups, list);
    result.rerolled.push(...done.rerolled.map((d) => ({ result: index, ...d })));
    const applied = applyDamage(targetOf(ctx, token).defenses, done.groups.map((g) => ({ amount: g.total, type: g.type })), ctx.deps.rng);
    result.targets.push({ tokenId: token.id, name: token.name, before: proposal.amount, after: applied.total });
    result.ops.push(replaceProposal(proposal, { total: applied.total, parts: damagePartsOf(applied.instances) }));
  }
  return result;
}
