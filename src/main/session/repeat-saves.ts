import { type Condition, withoutDependents } from 'rules-engine';
import { type ConditionState, type IntentData, MAX_REPEAT_SAVES, type PatchOp, type RepeatSave, type Role, sameSpellLink, type SessionState, type Token, toPointer } from '../../shared/protocol';
import { rollSaves } from './attacks';
import { notAllowed, type SessionContext, violation } from './context';
import type { ConditionLedger } from './spell-effects';

/**
 * Salvaguardas repetidas (nota 0144): a magia ou a ação de monstro que o
 * alvo falhou guarda nas condições dele a salvaguarda que ele repete. O Host
 * rola no fim (ou no início) de cada turno dele no combate, ao sofrer dano, ou
 * pelo botão; no sucesso, o que veio dela acaba nele. Funções do executor da
 * sessão (`HostSession`), sobre o `SessionContext`.
 */

/** Onde ficam as condições da criatura do token, e os efeitos de magia nela. */
function holderIn(state: SessionState, token: Token): { path: string; conditions: ConditionState; effects: { spell?: RepeatSave['spell'] | undefined }[] } | undefined {
  if (token.characterId !== null) {
    const character = state.characters[token.characterId];
    return character ? { path: toPointer('characters', character.id, 'conditions'), conditions: character.conditions, effects: character.adjustments } : undefined;
  }
  return { path: toPointer('tokens', token.id, 'conditions'), conditions: token.conditions, effects: token.spellEffects };
}

/** A condição veio desta salvaguarda (a falha dela, ou a mesma magia). */
const fromRepeat = (r: RepeatSave, c: ConditionState['active'][number]): boolean => c.fromSave === r.save || (r.spell !== undefined && sameSpellLink(c.spell, r.spell));

/** Ainda há na criatura algo que veio da salvaguarda: uma condição ou um efeito da magia. */
function linked(holder: NonNullable<ReturnType<typeof holderIn>>, r: RepeatSave): boolean {
  if (holder.conditions.active.some((c) => fromRepeat(r, c))) return true;
  const { spell } = r;
  return spell !== undefined && holder.effects.some((e) => sameSpellLink(e.spell, spell));
}

/**
 * Guarda a salvaguarda que o alvo repete, sobre as condições da mesma ação
 * (`ledger`); a mesma magia (ou a mesma falha) não entra duas vezes.
 */
export function addRepeat(ctx: SessionContext, ledger: ConditionLedger, token: Token, repeat: Omit<RepeatSave, 'id'>): PatchOp[] {
  const holder = ledger.holder(token);
  if (!holder) return [];
  const { spell } = repeat;
  const kept = (holder.state.repeats ?? []).filter((r) => !(spell ? sameSpellLink(r.spell, spell) : r.save === repeat.save));
  if (kept.length >= MAX_REPEAT_SAVES) return [];
  const state: ConditionState = { ...holder.state, repeats: [...kept, { ...repeat, name: repeat.name.slice(0, 100), id: ctx.deps.newId() }] };
  ledger.set(holder.path, state);
  return [{ op: 'replace', path: holder.path, value: state }];
}

/**
 * O sucesso: as condições que vieram da salvaguarda (e as que dependem delas),
 * os efeitos da magia na criatura e a própria salvaguarda saem.
 */
export function endRepeat(ctx: SessionContext, playerId: string, tokenId: string, repeatId: string): PatchOp[] {
  const token = ctx.current.tokens[tokenId];
  const holder = token ? holderIn(ctx.current, token) : undefined;
  const repeat = holder?.conditions.repeats?.find((r) => r.id === repeatId);
  if (!token || !holder || !repeat) return [];
  const note = `${repeat.name}: salvou`.slice(0, 200);
  const logTarget = token.characterId !== null ? { characterId: token.characterId } : { tokenId: token.id };
  const name = token.characterId !== null ? (ctx.current.characters[token.characterId]?.name ?? token.name) : token.name;
  const removed = holder.conditions.active.filter((c) => fromRepeat(repeat, c));
  const repeats = (holder.conditions.repeats ?? []).filter((r) => r.id !== repeat.id);
  const state: ConditionState = { ...holder.conditions, active: withoutDependents(holder.conditions.active.filter((c) => !fromRepeat(repeat, c))), repeats };
  const ops: PatchOp[] = [{ op: 'replace', path: holder.path, value: state }];
  for (const { condition } of removed) {
    ops.push(ctx.appendChat({ kind: 'condition_changed', ...ctx.entryBase(playerId), target: logTarget, targetName: name, change: { kind: 'removed', condition }, notes: [note] }));
  }
  const { spell } = repeat;
  if (spell) {
    const character = token.characterId !== null ? ctx.current.characters[token.characterId] : undefined;
    const list = character ? character.adjustments : token.spellEffects;
    const gone = list.filter((a) => sameSpellLink(a.spell, spell));
    const [first] = gone;
    if (first) {
      const path = character ? toPointer('characters', character.id, 'adjustments') : toPointer('tokens', token.id, 'spellEffects');
      ops.push(
        { op: 'replace', path, value: list.filter((a) => !gone.includes(a)) },
        ctx.appendChat({ kind: 'spell_effect_ended', ...ctx.entryBase(playerId), ...logTarget, characterName: name, effectName: first.name.slice(0, 100), reason: 'saved' }),
      );
    }
  }
  return ops;
}

/** Rola a salvaguarda repetida; no sucesso, ela acaba. Com Resistência Lendária ou inspiração, o sucesso espera a decisão. */
function rollRepeat(ctx: SessionContext, playerId: string, token: Token, repeat: RepeatSave, why: string, advantage: boolean): PatchOp[] {
  const holder = holderIn(ctx.current, token);
  const condition: Condition | undefined = holder?.conditions.active.find((c) => fromRepeat(repeat, c))?.condition;
  const against = repeat.magical || condition ? { ...(repeat.magical ? { source: 'spell' as const } : {}), ...(condition ? { condition } : {}) } : undefined;
  const saves = rollSaves(ctx, playerId, {
    actorName: repeat.name,
    effect: { name: `${repeat.name}: ${why}`.slice(0, 100), ability: repeat.ability, dc: repeat.dc, damage: repeat.damage ?? [], onSuccess: 'none', conditions: [] },
    targets: [token],
    against,
    visibility: 'public',
    ...(advantage ? { declared: { advantage: true } } : {}),
    pending: { repeat: { id: repeat.id } },
  });
  if (saves.succeeded.length === 0) return saves.ops;
  return ctx.inSequence(saves.ops, [() => endRepeat(ctx, playerId, token.id, repeat.id)]);
}

/** As salvaguardas que a criatura do token repete neste momento do turno dela. */
export function repeatSavesAt(ctx: SessionContext, playerId: string, tokenId: string, on: 'turn_start' | 'turn_end'): PatchOp[] {
  const token = ctx.current.tokens[tokenId];
  const holder = token ? holderIn(ctx.current, token) : undefined;
  if (!token || !holder) return [];
  const due = (holder.conditions.repeats ?? []).filter((r) => r.at === on && linked(holder, r) && (r.whileCondition === undefined || holder.conditions.active.some((c) => c.condition === r.whileCondition)));
  if (due.length === 0) return [];
  const why = on === 'turn_end' ? 'fim do turno' : 'início do turno';
  return ctx.inSequence(
    [],
    due.map((r) => () => {
      const now = ctx.current.tokens[tokenId];
      return now && holderIn(ctx.current, now)?.conditions.repeats?.some((x) => x.id === r.id) ? rollRepeat(ctx, playerId, now, r, why, false) : [];
    }),
  );
}

/** Ao sofrer dano: as salvaguardas que se repetem com o dano (Hideous Laughter, com Vantagem; Dominate Person). */
export function repeatSavesOnDamage(ctx: SessionContext, playerId: string, tokenId: string): PatchOp[] {
  const token = ctx.current.tokens[tokenId];
  const holder = token ? holderIn(ctx.current, token) : undefined;
  if (!token || !holder) return [];
  const due = (holder.conditions.repeats ?? []).filter((r) => r.onDamage !== undefined && linked(holder, r));
  return ctx.inSequence(
    [],
    due.map((r) => () => {
      const now = ctx.current.tokens[tokenId];
      return now && holderIn(ctx.current, now)?.conditions.repeats?.some((x) => x.id === r.id) ? rollRepeat(ctx, playerId, now, r, 'sofreu dano', r.onDamage === 'advantage') : [];
    }),
  );
}

/** O botão (`save.repeat`): o dono da criatura ou o mestre repete agora (fora do combate, ou a que se repete com uma ação). */
export function repeatSaveNow(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'save.repeat'>): PatchOp[] {
  let token: Token | undefined;
  if ('characterId' in data.target) {
    const character = ctx.ownCharacter(playerId, role, data.target.characterId);
    const tokens = Object.values(ctx.current.tokens).filter((t) => t.characterId === character.id);
    token = tokens.find((t) => t.mapId === ctx.current.activeMapId) ?? tokens[0];
    if (!token) throw violation(`${character.name} não tem token no mapa`);
  } else {
    token = ctx.token(data.target.tokenId);
    if (token.characterId !== null) throw violation('As salvaguardas do personagem ficam no personagem');
    if (role !== 'gm' && !ctx.controls(playerId, token)) throw notAllowed('Você não controla este token');
  }
  const holder = holderIn(ctx.current, token);
  const repeat = holder?.conditions.repeats?.find((r) => r.id === data.repeatId);
  if (!holder || !repeat) throw violation('Salvaguarda não encontrada (já acabou)');
  return rollRepeat(ctx, playerId, token, repeat, repeat.at === 'action' ? 'ação' : 'agora', false);
}

/** Depois de cada mudança: a salvaguarda sem nada que veio dela na criatura (a magia acabou, o mestre tirou) sai. */
export function orphanRepeats(ctx: SessionContext): PatchOp[] {
  const ops: PatchOp[] = [];
  const prune = (path: string, holder: NonNullable<ReturnType<typeof holderIn>>): void => {
    const list = holder.conditions.repeats;
    if (!list || list.length === 0) return;
    const kept = list.filter((r) => linked(holder, r));
    if (kept.length !== list.length) ops.push({ op: 'replace', path, value: { ...holder.conditions, repeats: kept } });
  };
  for (const character of Object.values(ctx.current.characters)) {
    prune(toPointer('characters', character.id, 'conditions'), { path: '', conditions: character.conditions, effects: character.adjustments });
  }
  for (const token of Object.values(ctx.current.tokens)) {
    if (token.characterId === null) prune(toPointer('tokens', token.id, 'conditions'), { path: '', conditions: token.conditions, effects: token.spellEffects });
  }
  return ops;
}
