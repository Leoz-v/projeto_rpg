import { availableUses, effectiveConditions, shapeProblem, WILD_SHAPE, wildShapeTempHp } from 'rules-engine';
import type { Creature } from 'rules-engine/schemas';
import { type ChatEntry, type CharacterForm, type IntentData, type PatchOp, type Role, type SessionCharacter, toPointer } from '../../shared/protocol';
import { type SessionContext, violation } from './context';
import { changeResource } from './resources';

/**
 * Formas dos personagens (nota 0121): o Wild Shape (uma forma conhecida, com
 * um uso e PV temporários iguais ao nível de druida) e o Shapechange (pela
 * magia conjurada, com PV temporários iguais aos PV da primeira forma). A
 * ficha calcula a forma por cima (`deriveSheet`); o Host guarda qual é, muda o
 * tamanho dos tokens e encerra a forma. Funções do executor da sessão.
 */

type FormReason = NonNullable<Extract<ChatEntry, { kind: 'form_changed' }>['reason']>;

export function startForm(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'form.start'>): PatchOp[] {
  const { character, sheet } = ctx.sheetOf(playerId, role, data.characterId);
  if (character.deathSaves.dead) throw violation(`${character.name} está morto`);
  if (effectiveConditions(character.conditions.active.map((c) => c.condition)).has('incapacitated')) throw violation(`${character.name} está Incapacitado`);
  const creature = ctx.deps.creature(data.monsterId);
  if (!creature) throw violation('Criatura não encontrada no compêndio');
  const previous = character.form;
  const ops: PatchOp[] = [];
  let form: CharacterForm;
  let tempHp = 0;
  if ('featureId' in data.source) {
    // Wild Shape: uma forma conhecida; cada uso gasta um do recurso, mesmo trocando de forma.
    if (data.source.featureId !== WILD_SHAPE.featureId) throw violation('Esta característica não dá formas');
    const resource = sheet.resources.find((r) => r.id === WILD_SHAPE.resourceId);
    if (!resource) throw violation(`${character.name} não tem Wild Shape`);
    if (!sheet.knownForms.some((f) => f.monsterId === creature.id)) throw violation(`${creature.name} não é uma forma conhecida de ${character.name}`);
    if (availableUses(resource.max, character.resourcesSpent, resource.id) < 1) throw violation(`${character.name} não tem usos de Wild Shape`);
    ops.push(...changeResource(ctx, playerId, role, { kind: 'resource.spend', data: { characterId: character.id, resourceId: resource.id } }));
    tempHp = wildShapeTempHp(sheet.classes);
    form = { monsterId: creature.id, name: creature.name.slice(0, 100), source: { featureId: WILD_SHAPE.featureId }, sourceName: 'Wild Shape', keepItems: data.keepItems === true, keepMental: true, spells: false };
  } else {
    // Pela magia conjurada (Shapechange): a forma cabe nos limites; os PV temporários só na primeira forma da conjuração.
    const entryId = data.source.entryId;
    const entry = ctx.current.chat.find((e) => e.id === entryId);
    if (entry?.kind !== 'spell_cast' || !entry.shape) throw violation('Magia de forma não encontrada no chat');
    if (entry.characterId !== character.id || entry.shape.target !== 'self') throw violation('Esta magia não muda a forma deste personagem');
    const { shape } = entry;
    if (entry.concentration && character.concentration?.spellId !== shape.spellId) throw violation(`${character.name} não está mais concentrado em ${entry.spellName}`);
    const problem = shapeProblem(shape, creature);
    if (problem !== undefined) throw violation(problem);
    const first = !(previous && 'entryId' in previous.source && previous.source.entryId === entry.id);
    if (first) tempHp = creature.hp.average;
    form = {
      monsterId: creature.id,
      name: creature.name.slice(0, 100),
      source: { spellId: shape.spellId, entryId: entry.id },
      sourceName: entry.spellName,
      keepItems: data.keepItems === true,
      keepMental: shape.keepMental,
      spells: shape.spells === true,
      ...(entry.concentration ? { concentration: shape.spellId } : {}),
      vanishTempHp: true,
    };
  }
  // Os PV temporários não se somam: fica o maior.
  const temp = Math.max(character.hp.temp, tempHp);
  if (temp !== character.hp.temp) ops.push({ op: 'replace', path: toPointer('characters', character.id, 'hp'), value: { ...character.hp, temp } });
  ops.push({ op: 'replace', path: toPointer('characters', character.id, 'form'), value: form }, ...resizeTokens(ctx, character, creature.size[0] ?? 'medium'));
  ops.push(
    ctx.appendChat({
      kind: 'form_changed',
      ...ctx.entryBase(playerId),
      characterId: character.id,
      characterName: character.name,
      sourceName: form.sourceName.slice(0, 100),
      event: previous ? 'changed' : 'started',
      formName: form.name,
      ...(tempHp > 0 ? { tempHp } : {}),
      notes: [
        ...(form.keepItems ? ['Os itens continuam valendo'] : ['Os itens se fundem à forma']),
        ...(form.spells ? [] : ['Não pode conjurar magias']),
      ],
    }),
  );
  return ops;
}

/** O personagem deixa a forma: o dono ou o mestre (Wild Shape: Ação Bônus). */
export function endForm(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'form.end'>): PatchOp[] {
  const character = ctx.ownCharacter(playerId, role, data.characterId);
  if (!character.form) throw violation(`${character.name} não está em outra forma`);
  return leaveForm(ctx, playerId, character, 'ended');
}

/** Volta à forma verdadeira: o tamanho dos tokens e, nas magias, os PV temporários que sobraram somem. */
function leaveForm(ctx: SessionContext, playerId: string, character: SessionCharacter, reason: FormReason): PatchOp[] {
  const { form } = character;
  if (!form) return [];
  const own = ctx.deps.characterSheet({ ...character, form: null });
  return [
    { op: 'replace', path: toPointer('characters', character.id, 'form'), value: null },
    ...(form.vanishTempHp && character.hp.temp > 0 ? [{ op: 'replace' as const, path: toPointer('characters', character.id, 'hp'), value: { ...character.hp, temp: 0 } }] : []),
    ...resizeTokens(ctx, character, own?.size ?? 'medium'),
    ctx.appendChat({
      kind: 'form_changed',
      ...ctx.entryBase(playerId),
      characterId: character.id,
      characterName: character.name,
      sourceName: form.sourceName.slice(0, 100),
      event: 'ended',
      formName: form.name,
      reason,
      notes: form.vanishTempHp && character.hp.temp > 0 ? ['Os PV temporários da forma somem'] : [],
    }),
  ];
}

/** Os tokens do personagem mudam de tamanho com a forma. */
function resizeTokens(ctx: SessionContext, character: SessionCharacter, size: Creature['size'][number]): PatchOp[] {
  return Object.values(ctx.current.tokens)
    .filter((t) => t.characterId === character.id && t.size !== size)
    .map((t) => ({ op: 'replace' as const, path: toPointer('tokens', t.id, 'size'), value: size }));
}

/**
 * Depois de cada mudança (nota 0121): a forma acaba com a morte; o Wild Shape
 * também com Incapacitado; a de uma magia, quando a Concentração dela acaba.
 */
export function endedForms(ctx: SessionContext, playerId: string): PatchOp[] {
  const over: { character: SessionCharacter; reason: FormReason }[] = [];
  for (const character of Object.values(ctx.current.characters)) {
    const { form } = character;
    if (!form) continue;
    if (character.deathSaves.dead) over.push({ character, reason: 'dead' });
    else if ('featureId' in form.source && effectiveConditions(character.conditions.active.map((c) => c.condition)).has('incapacitated')) over.push({ character, reason: 'incapacitated' });
    else if (form.concentration !== undefined && character.concentration?.spellId !== form.concentration) over.push({ character, reason: 'concentration' });
  }
  if (over.length === 0) return [];
  return ctx.inSequence(
    [],
    over.map(({ character, reason }) => () => {
      const now = ctx.current.characters[character.id];
      return now ? leaveForm(ctx, playerId, now, reason) : [];
    }),
  );
}
