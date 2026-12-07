import { type Condition, withoutDependents } from 'rules-engine';
import { type ConditionState, type IntentData, MAX_REPEAT_SAVES, type PatchOp, type RepeatSave, type Role, sameSpellLink, type SessionState, type Token, toPointer } from '../../shared/protocol';
import { rollSaves } from './attacks';
import { notAllowed, type SessionContext, violation } from './context';
import { ConditionLedger, imposeConditions } from './spell-effects';

/**
 * Salvaguardas repetidas (nota 0144): a magia ou a ação de monstro que o
 * alvo falhou guarda nas condições dele a salvaguarda que ele repete. O Host
 * rola no fim (ou no início) de cada turno dele no combate, ao sofrer dano, ou
 * pelo botão; no sucesso, o que veio dela acaba nele. Com etapas (nota 0145),
 * os sucessos e as falhas se contam: o efeito acaba nos `need` sucessos, e nas
 * `need` falhas as condições viram as da etapa final (Petrificado). Funções do
 * executor da sessão (`HostSession`), sobre o `SessionContext`.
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

/** A salvaguarda repetida do token, com o caminho das condições dele. */
function repeatOf(ctx: SessionContext, tokenId: string, repeatId: string): { token: Token; holder: NonNullable<ReturnType<typeof holderIn>>; repeat: RepeatSave } | undefined {
  const token = ctx.current.tokens[tokenId];
  const holder = token ? holderIn(ctx.current, token) : undefined;
  const repeat = holder?.conditions.repeats?.find((r) => r.id === repeatId);
  return token && holder && repeat ? { token, holder, repeat } : undefined;
}

/** Troca a salvaguarda repetida pela `next` (a contagem das etapas). */
function replaceRepeat(found: NonNullable<ReturnType<typeof repeatOf>>, next: RepeatSave): PatchOp[] {
  const { holder, repeat } = found;
  const repeats = (holder.conditions.repeats ?? []).map((r) => (r.id === repeat.id ? next : r));
  return [{ op: 'replace', path: holder.path, value: { ...holder.conditions, repeats } }];
}

/** A contagem das etapas para o chat: "1 sucesso, 2 falhas de 3". */
function tally(stage: NonNullable<RepeatSave['stage']>): string {
  const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;
  return `${plural(stage.successes, 'sucesso', 'sucessos')}, ${plural(stage.failures, 'falha', 'falhas')} de ${stage.need}`;
}

/** Um sucesso na repetida: com etapas, conta até `need`; senão (ou no último), o efeito acaba. */
export function repeatSucceeded(ctx: SessionContext, playerId: string, tokenId: string, repeatId: string): PatchOp[] {
  const found = repeatOf(ctx, tokenId, repeatId);
  if (!found) return [];
  const { stage } = found.repeat;
  if (stage && stage.successes + 1 < stage.need) return replaceRepeat(found, { ...found.repeat, stage: { ...stage, successes: stage.successes + 1 } });
  return endRepeat(ctx, playerId, tokenId, repeatId);
}

/**
 * Uma falha na repetida com etapas (nota 0145): conta até `need`; na última,
 * as condições que vieram dela viram as da etapa final, com o mesmo vínculo
 * (a magia, a falha original), e a repetida acaba ou segue sem etapas.
 */
export function repeatFailed(ctx: SessionContext, playerId: string, tokenId: string, repeatId: string): PatchOp[] {
  const found = repeatOf(ctx, tokenId, repeatId);
  const stage = found?.repeat.stage;
  if (!found || !stage) return [];
  const { token, holder, repeat } = found;
  if (stage.failures + 1 < stage.need) return replaceRepeat(found, { ...repeat, stage: { ...stage, failures: stage.failures + 1 } });
  // `then: 'repeat'` (o Paralisado do sopro de prata): segue como a repetida simples, sem etapas.
  const plain: RepeatSave = { ...repeat, stage: undefined };
  const repeats = (holder.conditions.repeats ?? []).flatMap((r) => (r.id !== repeat.id ? [r] : stage.then === 'repeat' ? [plain] : []));
  const { becomes } = stage;
  // Sem etapa final (Contagion), as condições ficam e a repetida acaba.
  if (!becomes) return [{ op: 'replace', path: holder.path, value: { ...holder.conditions, repeats } }];
  const removed = holder.conditions.active.filter((c) => fromRepeat(repeat, c));
  const ops: PatchOp[] = [{ op: 'replace', path: holder.path, value: { ...holder.conditions, active: withoutDependents(holder.conditions.active.filter((c) => !fromRepeat(repeat, c))), repeats } }];
  const logTarget = token.characterId !== null ? { characterId: token.characterId } : { tokenId: token.id };
  const name = token.characterId !== null ? (ctx.current.characters[token.characterId]?.name ?? token.name) : token.name;
  for (const { condition } of removed) {
    if (becomes.includes(condition)) continue;
    ops.push(ctx.appendChat({ kind: 'condition_changed', ...ctx.entryBase(playerId), target: logTarget, targetName: name, change: { kind: 'removed', condition }, notes: [`${repeat.name}: falhou de novo`.slice(0, 200)] }));
  }
  const [anchor] = removed;
  return ctx.inSequence(ops, [
    () => {
      const now = ctx.current.tokens[token.id];
      if (!now) return [];
      const timing = {
        ...(anchor?.spell ? { spell: anchor.spell } : {}),
        ...(anchor?.by !== undefined ? { by: anchor.by } : {}),
        ...(stage.endsOnDamage ? { endsOnDamage: { entryId: repeat.save } } : {}),
        fromSave: repeat.save,
      };
      return imposeConditions(ctx, playerId, new ConditionLedger(ctx), now, becomes, timing, repeat.name).ops;
    },
  ]);
}

/** A falha da repetida que virou sucesso depois (uma reação): desconta a falha e vale o sucesso. */
export function undoRepeatFailure(ctx: SessionContext, playerId: string, tokenId: string, repeatId: string): { ops: PatchOp[]; notes: string[] } {
  const found = repeatOf(ctx, tokenId, repeatId);
  // A última falha já levou à etapa final (ou a repetida acabou de outro jeito): fica com o mestre.
  if (!found) return { ops: [], notes: ['A salvaguarda repetida já saiu do alvo: o mestre confere as condições'] };
  const { stage } = found.repeat;
  const before = stage && stage.failures > 0 ? replaceRepeat(found, { ...found.repeat, stage: { ...stage, failures: stage.failures - 1 } }) : [];
  return { ops: ctx.inSequence(before, [() => repeatSucceeded(ctx, playerId, tokenId, repeatId)]), notes: [] };
}

/** O sucesso da repetida que virou falha depois: só com etapas e o efeito ainda nela (desconta o sucesso e vale a falha). */
export function flipRepeatToFailure(ctx: SessionContext, playerId: string, tokenId: string, repeatId: string): { ops: PatchOp[]; notes: string[] } {
  const found = repeatOf(ctx, tokenId, repeatId);
  const stage = found?.repeat.stage;
  if (!found || !stage || stage.successes === 0) return { ops: [], notes: ['O efeito que a salvaguarda repetida encerrou fica com o mestre'] };
  const before = replaceRepeat(found, { ...found.repeat, stage: { ...stage, successes: stage.successes - 1 } });
  return { ops: ctx.inSequence(before, [() => repeatFailed(ctx, playerId, tokenId, repeatId)]), notes: [] };
}

/** Rola a salvaguarda repetida; no sucesso, ela acaba (ou conta, com etapas). Com Resistência Lendária ou inspiração, a falha espera a decisão. */
function rollRepeat(ctx: SessionContext, playerId: string, token: Token, repeat: RepeatSave, why: string, advantage: boolean): PatchOp[] {
  const holder = holderIn(ctx.current, token);
  const condition: Condition | undefined = holder?.conditions.active.find((c) => fromRepeat(repeat, c))?.condition;
  const against = repeat.magical || condition ? { ...(repeat.magical ? { source: 'spell' as const } : {}), ...(condition ? { condition } : {}) } : undefined;
  const counted = repeat.stage && repeat.stage.need > 1 ? ` (${tally(repeat.stage)})` : '';
  const saves = rollSaves(ctx, playerId, {
    actorName: repeat.name,
    effect: { name: `${repeat.name}: ${why}${counted}`.slice(0, 100), ability: repeat.ability, dc: repeat.dc, damage: repeat.damage ?? [], onSuccess: 'none', conditions: [] },
    targets: [token],
    against,
    visibility: 'public',
    ...(advantage ? { declared: { advantage: true } } : {}),
    pending: { repeat: { id: repeat.id } },
  });
  if (saves.succeeded.length > 0) return ctx.inSequence(saves.ops, [() => repeatSucceeded(ctx, playerId, token.id, repeat.id)]);
  if (saves.failed.length > 0 && repeat.stage) return ctx.inSequence(saves.ops, [() => repeatFailed(ctx, playerId, token.id, repeat.id)]);
  return saves.ops;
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
