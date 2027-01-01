import { canUseSheet } from '../../shared/sheet-access';
import { concentrationMatchesCast, concentrationMatchesLink } from '../../shared/protocol';
import { availableUses, effectiveConditions, shapeProblem, WILD_SHAPE, wildShapeTempHp } from 'rules-engine';
import type { Creature } from 'rules-engine/schemas';
import { type ChatEntry, type CreatureForm, type CreatureTarget, type IntentData, type PatchOp, type Role, type SessionCharacter, type SpellLink, type Token, toPointer } from '../../shared/protocol';
import { rollSaves } from './attacks';
import { notAllowed, type SessionContext, violation } from './context';
import { baseSizeOps, naturalSize } from './size-change';
import { requireNotCountered } from './counterspell';
import { changeResource } from './resources';

/**
 * Formas (notas 0121 e 0124): o Wild Shape (uma forma conhecida, com um uso e
 * PV temporários iguais ao nível de druida) e as magias de forma (Shapechange
 * em quem conjura; Polymorph, True Polymorph e Animal Shapes num alvo, que
 * pode ser um personagem ou um token de monstro), com PV temporários iguais
 * aos PV da primeira forma de cada alvo. A ficha e o bloco calculam a forma
 * por cima (`deriveSheet`, `tokenBlock`); o Host guarda qual é, muda o tamanho
 * dos tokens e encerra a forma. Funções do executor da sessão.
 */

type FormReason = NonNullable<Extract<ChatEntry, { kind: 'form_changed' }>['reason']>;
type CastEntry = Extract<ChatEntry, { kind: 'spell_cast' }>;
type CastShape = NonNullable<CastEntry['shape']>;

/** Quem muda de forma: um personagem (com o token dele no mapa ativo, se houver) ou um token de monstro. */
type Subject = { character: SessionCharacter; token: Token | undefined } | { character: null; token: Token };

function subjectOf(ctx: SessionContext, target: CreatureTarget): Subject {
  if ('characterId' in target) {
    const character = ctx.current.characters[target.characterId];
    if (!character) throw violation('Personagem não encontrado');
    return { character, token: characterToken(ctx, character.id) };
  }
  const token = ctx.token(target.tokenId);
  if (token.characterId === null) return { character: null, token };
  const character = ctx.current.characters[token.characterId];
  if (!character) throw violation('Personagem não encontrado');
  return { character, token };
}

/** O token do personagem no mapa ativo (ou o primeiro em qualquer mapa). */
function characterToken(ctx: SessionContext, characterId: string): Token | undefined {
  const tokens = Object.values(ctx.current.tokens).filter((t) => t.characterId === characterId);
  return tokens.find((t) => t.mapId === ctx.current.activeMapId) ?? tokens[0];
}

const nameOf = (s: Subject): string => (s.character ? s.character.name : s.token.name);
const formOf = (s: Subject): CreatureForm | null => (s.character ? s.character.form : s.token.form);

export function startForm(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'form.start'>): PatchOp[] {
  const creature = ctx.deps.creature(data.monsterId);
  if (!creature) throw violation('Criatura não encontrada no compêndio');
  if ('featureId' in data.source) return wildShape(ctx, playerId, role, data, data.source.featureId, creature);
  const entryId = data.source.entryId;
  const entry = ctx.current.chat.find((e): e is CastEntry => e.id === entryId && e.kind === 'spell_cast');
  if (!entry?.shape) throw violation('Magia de forma não encontrada no chat');
  requireNotCountered(ctx, entry.id);
  const { shape } = entry;
  const caster = casterOf(ctx, entry, shape);
  if (role !== 'gm' && !caster.controlledBy(playerId)) throw notAllowed('Só quem conjurou escolhe a forma');
  if (entry.concentration && !concentratingCast(ctx, caster.link, entry.id)) throw violation(`${entry.characterName} não está mais concentrado em ${entry.spellName}`);
  const subject = subjectOf(ctx, data.target);
  if (subject.character ? subject.character.deathSaves.dead : subject.token.dead) throw violation(`${nameOf(subject)} está morto`);
  if (shape.target === 'self' && !isCaster(subject, caster.link)) throw violation('Esta magia não muda a forma deste alvo');
  const problem = shapeProblem({ ...shape, maxCr: maxCrFor(ctx, shape, subject) }, creature);
  if (problem !== undefined) throw violation(problem);
  const previous = formOf(subject);
  const same = previous !== null && 'entryId' in previous.source && previous.source.entryId === entry.id;
  if (same && shape.reshape !== true) throw violation(`A forma de ${nameOf(subject)} por ${entry.spellName} já foi escolhida`);
  // Um alvo só (Polymorph, True Polymorph): a magia vale para a primeira criatura que mudou ou fez a salvaguarda.
  if (shape.target === 'other' && shape.many !== true && !same && spent(ctx, entry.id)) throw violation(`${entry.spellName} já foi usada em outro alvo`);
  const keepItems = shape.target === 'self' && data.keepItems === true;
  if (shape.save === undefined || data.willing === true) {
    if (data.willing === true && shape.save !== undefined && role !== 'gm' && !subject.character && subject.token.ownerIds.length === 0) throw violation('Só o mestre diz se o monstro aceita a magia');
    return applyShape(ctx, playerId, subject, entry, creature, { keepItems });
  }
  // O alvo que não quer mudar faz a salvaguarda (Polymorph, True Polymorph); a falha aplica a forma.
  if (!subject.token) throw violation(`${nameOf(subject)} precisa de um token no mapa para a salvaguarda`);
  if (shape.dc === undefined) throw violation(`${entry.spellName} sem CD de salvaguarda`);
  return rollSaves(ctx, playerId, {
    actorName: entry.characterName,
    effect: { name: entry.spellName, ability: shape.save, dc: shape.dc, damage: [], onSuccess: 'none', conditions: [] },
    targets: [subject.token],
    against: { source: 'spell' },
    visibility: 'public',
    impose: (_target, saveEntryId) => ({ ops: applyShape(ctx, playerId, subject, entry, creature, { keepItems, fromSave: saveEntryId }), notes: [`forma de ${creature.name}`] }),
    pending: { form: { entryId: entry.id, monsterId: creature.id } },
  }).ops;
}

/** Wild Shape: uma forma conhecida; cada uso gasta um do recurso, mesmo trocando de forma. */
function wildShape(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'form.start'>, featureId: string, creature: Creature): PatchOp[] {
  const target = subjectOf(ctx, data.target);
  if (!target.character) return swapBlock(ctx, playerId, role, target.token, featureId, creature);
  const { character, sheet } = ctx.sheetOf(playerId, role, target.character.id);
  if (character.deathSaves.dead) throw violation(`${character.name} está morto`);
  if (effectiveConditions(character.conditions.active.map((c) => c.condition)).has('incapacitated')) throw violation(`${character.name} está Incapacitado`);
  if (featureId !== WILD_SHAPE.featureId) throw violation('Esta característica não dá formas');
  const resource = sheet.resources.find((r) => r.id === WILD_SHAPE.resourceId);
  if (!resource) throw violation(`${character.name} não tem Wild Shape`);
  if (!sheet.knownForms.some((f) => f.monsterId === creature.id)) throw violation(`${creature.name} não é uma forma conhecida de ${character.name}`);
  if (availableUses(resource.max, character.resourcesSpent, resource.id) < 1) throw violation(`${character.name} não tem usos de Wild Shape`);
  const ops = changeResource(ctx, playerId, role, { kind: 'resource.spend', data: { characterId: character.id, resourceId: resource.id } });
  const form: CreatureForm = { monsterId: creature.id, name: creature.name.slice(0, 100), source: { featureId: WILD_SHAPE.featureId }, sourceName: 'Wild Shape', keepItems: data.keepItems === true, keepMental: true, spells: false };
  return [...ops, ...putForm(ctx, playerId, { character, token: target.token }, form, creature, wildShapeTempHp(sheet.classes))];
}

/**
 * A troca de bloco do monstro (Incubus Form, Succubus Form; nota 0125): só o
 * mestre (o Host não confere o Descanso Longo); o bloco inteiro troca, com os
 * PV do token. Voltar é deixar a forma.
 */
function swapBlock(ctx: SessionContext, playerId: string, role: Role, token: Token, featureId: string, creature: Creature): PatchOp[] {
  ctx.requireGm(role);
  const own = token.monsterId !== null ? ctx.deps.creature(token.monsterId) : undefined;
  const trait = own?.traits.find((t) => t.id === featureId && t.becomes?.monsterId === creature.id);
  if (!trait) throw violation(`${token.name} não troca de bloco para ${creature.name}`);
  if (token.form) throw violation(`${token.name} já está em outra forma`);
  if (token.shift) throw violation(`${token.name} precisa voltar à forma verdadeira antes`);
  const form: CreatureForm = {
    monsterId: creature.id,
    name: creature.name.slice(0, 100),
    source: { featureId: trait.id },
    sourceName: trait.name.slice(0, 100),
    keepItems: false,
    keepMental: false,
    spells: true,
    locked: true,
    takesType: true,
    swap: true,
  };
  return putForm(ctx, playerId, { character: null, token }, form, creature, 0);
}

/** Quem conjurou a magia de forma: o personagem ou o token do monstro, e quem o controla. */
function casterOf(ctx: SessionContext, entry: CastEntry, shape: CastShape): { link: SpellLink; controlledBy: (playerId: string) => boolean } {
  if (entry.characterId !== undefined) {
    const id = entry.characterId;
    return { link: { characterId: id, spellId: shape.spellId }, controlledBy: (p) => canUseSheet(ctx.current.characters[id], p) };
  }
  if (entry.tokenId !== undefined) {
    const id = entry.tokenId;
    return { link: { tokenId: id, spellId: shape.spellId }, controlledBy: (p) => { const t = ctx.current.tokens[id]; return t !== undefined && ctx.controls(p, t); } };
  }
  throw violation('Magia sem quem conjurou');
}

/** Quem conjurou ainda se concentra na magia (personagem ou monstro). */
function concentrating(ctx: SessionContext, link: SpellLink): boolean {
  const holder = 'characterId' in link ? ctx.current.characters[link.characterId] : ctx.current.tokens[link.tokenId];
  return concentrationMatchesLink(holder?.concentration, link);
}

function concentratingCast(ctx: SessionContext, link: SpellLink, entryId: string): boolean {
  const holder = 'characterId' in link ? ctx.current.characters[link.characterId] : ctx.current.tokens[link.tokenId];
  return concentrationMatchesCast(holder?.concentration, link.spellId, entryId);
}

function isCaster(subject: Subject, link: SpellLink): boolean {
  return 'characterId' in link ? subject.character?.id === link.characterId : !subject.character && subject.token.id === link.tokenId;
}

/** O Nível de Desafio máximo: o da magia, ou o do alvo (o ND do monstro; o nível do personagem). */
function maxCrFor(ctx: SessionContext, shape: CastShape, subject: Subject): number {
  if (shape.maxCr !== 'target') return shape.maxCr;
  if (subject.character) return ctx.deps.characterSheet(subject.character)?.level ?? 0;
  const own = subject.token.monsterId !== null ? ctx.deps.creature(subject.token.monsterId) : undefined;
  if (!own) throw violation(`${subject.token.name} não tem Nível de Desafio conhecido`);
  return own.cr;
}

/** A magia de um alvo só já mudou alguém ou já pediu uma salvaguarda. */
function spent(ctx: SessionContext, entryId: string): boolean {
  const fromEntry = (f: CreatureForm | null) => f !== null && 'entryId' in f.source && f.source.entryId === entryId;
  return (
    Object.values(ctx.current.characters).some((c) => fromEntry(c.form)) ||
    Object.values(ctx.current.tokens).some((t) => fromEntry(t.form)) ||
    ctx.current.chat.some((e) => e.kind === 'save_roll' && e.failure?.form?.entryId === entryId)
  );
}

/** A forma da magia no alvo: PV temporários só na primeira forma desta conjuração nele. */
function applyShape(ctx: SessionContext, playerId: string, subject: Subject, entry: CastEntry, creature: Creature, options: { keepItems: boolean; fromSave?: string }): PatchOp[] {
  const shape = entry.shape;
  if (!shape) return [];
  const previous = formOf(subject);
  const first = !(previous && 'entryId' in previous.source && previous.source.entryId === entry.id);
  const holder = entry.characterId !== undefined ? ctx.current.characters[entry.characterId] : entry.tokenId !== undefined ? ctx.current.tokens[entry.tokenId] : undefined;
  const casting = entry.concentration && holder?.concentration?.castingId !== undefined ? { castingId: entry.id } : {};
  const caster = entry.characterId !== undefined ? { characterId: entry.characterId, spellId: shape.spellId, ...casting } : entry.tokenId !== undefined ? { tokenId: entry.tokenId, spellId: shape.spellId, ...casting } : undefined;
  const form: CreatureForm = {
    monsterId: creature.id,
    name: creature.name.slice(0, 100),
    source: { spellId: shape.spellId, entryId: entry.id },
    sourceName: entry.spellName,
    keepItems: options.keepItems,
    keepMental: shape.keepMental,
    spells: shape.spells === true,
    ...(entry.concentration && caster ? { concentration: caster } : {}),
    vanishTempHp: true,
    ...(shape.endsWithoutTempHp ? { endsWithoutTempHp: true as const } : {}),
    ...(shape.target === 'other' && shape.targetEnds !== true && !(caster && isCaster(subject, caster)) ? { locked: true as const } : {}),
    ...(shape.takesType ? { takesType: true as const } : {}),
    ...(options.fromSave !== undefined ? { fromSave: options.fromSave } : {}),
  };
  return putForm(ctx, playerId, subject, form, creature, first ? creature.hp.average : 0);
}

/** Guarda a forma, os PV temporários (não se somam: fica o maior), o tamanho dos tokens e a entrada do chat. */
function putForm(ctx: SessionContext, playerId: string, subject: Subject, form: CreatureForm, creature: Creature, tempHp: number): PatchOp[] {
  const previous = formOf(subject);
  const size = creature.size[0] ?? 'medium';
  const ops: PatchOp[] = [];
  const notes = [
    ...(subject.character ? [form.keepItems ? 'Os itens continuam valendo' : 'Os itens se fundem à forma'] : []),
    ...(form.spells ? [] : ['Não pode conjurar magias']),
    ...(form.endsWithoutTempHp ? ['A forma acaba sem os PV temporários'] : []),
  ];
  if (subject.character) {
    const { character } = subject;
    const temp = Math.max(character.hp.temp, tempHp);
    if (temp !== character.hp.temp) ops.push({ op: 'replace', path: toPointer('characters', character.id, 'hp'), value: { ...character.hp, temp } });
    ops.push({ op: 'replace', path: toPointer('characters', character.id, 'form'), value: form }, ...resizeTokens(ctx, character, size));
  } else {
    const { token } = subject;
    const hp = token.hp;
    if (hp && Math.max(hp.temp, tempHp) !== hp.temp) ops.push({ op: 'replace', path: toPointer('tokens', token.id, 'hp'), value: { ...hp, temp: Math.max(hp.temp, tempHp) } });
    // O tamanho de antes sem o Enlarge/Reduce, que entra por cima da forma (nota 0143).
    const own = { ...form, size: previous?.size ?? naturalSize(token) };
    ops.push({ op: 'replace', path: toPointer('tokens', token.id, 'form'), value: own }, ...baseSizeOps(token, size));
  }
  ops.push(
    ctx.appendChat({
      kind: 'form_changed',
      ...ctx.entryBase(playerId),
      ...(subject.character ? { characterId: subject.character.id } : { tokenId: subject.token.id }),
      characterName: nameOf(subject),
      sourceName: form.sourceName.slice(0, 100),
      event: previous ? 'changed' : 'started',
      formName: form.name,
      ...(tempHp > 0 ? { tempHp } : {}),
      notes,
    }),
  );
  return ops;
}

/**
 * A falha que esperava (Resistência Lendária, dado de inspiração) aplica a
 * forma, se a magia ainda vale (nota 0124).
 */
export function formFromSave(ctx: SessionContext, playerId: string, failure: { entryId: string; monsterId: string }, token: Token, saveEntryId: string): PatchOp[] {
  const entry = ctx.current.chat.find((e): e is CastEntry => e.id === failure.entryId && e.kind === 'spell_cast');
  const creature = ctx.deps.creature(failure.monsterId);
  if (!entry?.shape || !creature) return [];
  const caster = casterOf(ctx, entry, entry.shape);
  if (entry.concentration && !concentratingCast(ctx, caster.link, entry.id)) return [];
  const subject = subjectOf(ctx, { tokenId: token.id });
  return applyShape(ctx, playerId, subject, entry, creature, { keepItems: false, fromSave: saveEntryId });
}

/** A falha que virou sucesso (nota 0124): a forma que ela pôs acaba. */
export function undoFormFromSave(ctx: SessionContext, playerId: string, token: Token, saveEntryId: string): PatchOp[] {
  const subject = subjectOf(ctx, { tokenId: token.id });
  return formOf(subject)?.fromSave === saveEntryId ? leaveForm(ctx, playerId, subject, 'saved') : [];
}

/** Deixar a forma: quem controla a criatura (se a forma deixa) ou o mestre. */
export function endForm(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'form.end'>): PatchOp[] {
  const subject = subjectOf(ctx, data.target);
  if (subject.character) ctx.ownCharacter(playerId, role, subject.character.id);
  else if (role !== 'gm' && !ctx.controls(playerId, subject.token)) throw notAllowed('Você não controla este token');
  const form = formOf(subject);
  if (!form) throw violation(`${nameOf(subject)} não está em outra forma`);
  if (form.locked && role !== 'gm') throw violation(`A forma de ${nameOf(subject)} só acaba com o fim de ${form.sourceName}`);
  return leaveForm(ctx, playerId, subject, 'ended');
}

/** Volta à forma verdadeira: o tamanho dos tokens e, nas magias, os PV temporários que sobraram somem. */
function leaveForm(ctx: SessionContext, playerId: string, subject: Subject, reason: FormReason): PatchOp[] {
  const form = formOf(subject);
  if (!form) return [];
  const ops: PatchOp[] = [];
  let vanished: boolean;
  if (subject.character) {
    const { character } = subject;
    const own = ctx.deps.characterSheet({ ...character, form: null });
    vanished = form.vanishTempHp === true && character.hp.temp > 0;
    ops.push({ op: 'replace', path: toPointer('characters', character.id, 'form'), value: null });
    if (vanished) ops.push({ op: 'replace', path: toPointer('characters', character.id, 'hp'), value: { ...character.hp, temp: 0 } });
    ops.push(...resizeTokens(ctx, character, own?.size ?? 'medium'));
  } else {
    const { token } = subject;
    vanished = form.vanishTempHp === true && (token.hp?.temp ?? 0) > 0;
    ops.push({ op: 'replace', path: toPointer('tokens', token.id, 'form'), value: null });
    // O Shape-Shift do outro bloco não vale no de volta.
    if (form.swap && token.shift) ops.push({ op: 'replace', path: toPointer('tokens', token.id, 'shift'), value: null });
    if (vanished && token.hp) ops.push({ op: 'replace', path: toPointer('tokens', token.id, 'hp'), value: { ...token.hp, temp: 0 } });
    if (form.size !== undefined) ops.push(...baseSizeOps(token, form.size));
  }
  ops.push(
    ctx.appendChat({
      kind: 'form_changed',
      ...ctx.entryBase(playerId),
      ...(subject.character ? { characterId: subject.character.id } : { tokenId: subject.token.id }),
      characterName: nameOf(subject),
      sourceName: form.sourceName.slice(0, 100),
      event: 'ended',
      formName: form.name,
      reason,
      notes: vanished ? ['Os PV temporários da forma somem'] : [],
    }),
  );
  return ops;
}

/** Os tokens do personagem mudam de tamanho com a forma. */
function resizeTokens(ctx: SessionContext, character: SessionCharacter, size: Creature['size'][number]): PatchOp[] {
  return Object.values(ctx.current.tokens)
    .filter((t) => t.characterId === character.id)
    .flatMap((t) => baseSizeOps(t, size));
}

/**
 * Depois de cada mudança (notas 0121 e 0124): a forma acaba com a morte; o
 * Wild Shape também com Incapacitado; a de uma magia, quando a Concentração de
 * quem conjurou acaba; a do Polymorph, sem os PV temporários.
 */
export function endedForms(ctx: SessionContext, playerId: string): PatchOp[] {
  const over: { subject: Subject; reason: FormReason }[] = [];
  const check = (subject: Subject, form: CreatureForm, dead: boolean, temp: number): void => {
    const reason: FormReason | undefined = dead
      ? 'dead'
      : 'featureId' in form.source && subject.character && effectiveConditions(subject.character.conditions.active.map((c) => c.condition)).has('incapacitated')
        ? 'incapacitated'
        : form.concentration !== undefined && !concentrating(ctx, form.concentration)
          ? 'concentration'
          : form.endsWithoutTempHp && temp === 0
            ? 'temp_hp'
            : undefined;
    if (reason) over.push({ subject, reason });
  };
  for (const character of Object.values(ctx.current.characters)) {
    if (character.form) check({ character, token: undefined }, character.form, character.deathSaves.dead, character.hp.temp);
  }
  for (const token of Object.values(ctx.current.tokens)) {
    // A troca de bloco (Incubus Form) fica com a morte: só o mestre a desfaz.
    if (token.form && token.characterId === null) check({ character: null, token }, token.form, token.dead && token.form.swap !== true, token.hp?.temp ?? 0);
  }
  if (over.length === 0) return [];
  return ctx.inSequence(
    [],
    over.map(({ subject, reason }) => () => {
      if (subject.character) {
        const character = ctx.current.characters[subject.character.id];
        return character ? leaveForm(ctx, playerId, { character, token: undefined }, reason) : [];
      }
      const token = ctx.current.tokens[subject.token.id];
      return token ? leaveForm(ctx, playerId, { character: null, token }, reason) : [];
    }),
  );
}
