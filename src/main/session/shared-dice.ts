import { MAX_SHARED_DICE, MAX_SHARED_DICE_PER_PLAYER, MAX_SHARED_THROW_DICE, type SharedDieFlick, type SharedDiePlayback, type Intent, type IntentData, type PatchOp, toPointer, type Role, type SharedDie } from '../../shared/protocol';
import { notAllowed, type SessionContext, violation } from './context';

type SharedDiceIntent = Extract<Intent, { kind: 'dice.role_style' | 'dice.roll_effect' | 'dice.player_finish' | 'dice.roll_finish' | 'dice.actor_finish' | 'dice.actor_style' | 'dice.tray_effect' | 'dice.tray_finish' | 'dice.tray_access' | 'dice.place' | 'dice.restyle' | 'dice.effect' | 'dice.move' | 'dice.remove' | 'dice.throw' | 'dice.throw_group' }>;

function nextSpot(dice: readonly SharedDie[]): SharedDie['position'] {
  // Predefined, normalized slots keep initial placements apart across viewport sizes.
  for (let slot = 0; slot < MAX_SHARED_DICE; slot++) {
    const x = 0.1 + (slot % 8) * 0.11;
    const y = 0.88 - Math.floor(slot / 8) * 0.13;
    if (!dice.some(die => Math.abs(die.position.x - x) < 0.055 && Math.abs(die.position.y - y) < 0.065)) return { x, y };
  }
  return { x: 0.5, y: 0.5 };
}

type DieRef = { id: string; expectedRevision: number };
const axis = (value: number) => Math.round(Math.max(0.05, Math.min(0.95, value)) * 10000) / 10000;

function checkedDie(dice: readonly SharedDie[], ref: DieRef, playerId: string, role: Role): SharedDie {
  const die = dice.find(entry => entry.id === ref.id);
  if (!die) throw violation('Este dado não está mais na bandeja.');
  if (role !== 'gm' && die.ownerId !== playerId) throw notAllowed('Só quem colocou o dado ou o mestre pode usá-lo.');
  if (die.revision !== ref.expectedRevision) throw violation('Este dado já mudou. Tente novamente.');
  return die;
}

function restingPosition(die: SharedDie, flick: SharedDieFlick | undefined): SharedDie['position'] {
  return flick ? {
    x: axis(flick.position.x + flick.direction.x * 0.18),
    y: axis(flick.position.y + flick.direction.y * 0.18),
  } : die.position;
}

function translateGroup(points: readonly SharedDie['position'][], dx: number, dy: number): SharedDie['position'][] {
  const limit = (delta: number, key: 'x' | 'y') => {
    const coordinates = points.map(point => point[key]);
    return Math.max(0.05 - Math.min(...coordinates), Math.min(0.95 - Math.max(...coordinates), delta));
  };
  const x = limit(dx, 'x');
  const y = limit(dy, 'y');
  return points.map(point => ({ x: axis(point.x + x), y: axis(point.y + y) }));
}

function resolvedEffect(die: SharedDie, face: number): SharedDiePlayback['effect'] {
  switch (die.effect ?? 'none') {
    case 'max_confetti': return face === die.sides ? 'confetti' : undefined;
    case 'max_sparkles': return face === die.sides ? 'sparkles' : undefined;
    case 'min_sparkles': return face === 1 ? 'sparkles' : undefined;
    case 'always_sparkles': return 'sparkles';
    case 'none': return undefined;
  }
}

function playback(die: SharedDie, flick: SharedDieFlick | undefined, effect: SharedDiePlayback['effect']): SharedDiePlayback {
  return { id: die.id, ...(flick ? { flick } : {}), ...(die.finish ? { finish: die.finish } : {}), ...(effect ? { effect } : {}) };
}

export function placeSharedDice(ctx: SessionContext, playerId: string, role: Role, requests: IntentData<'dice.place'>[],
  { ifAvailable = false }: { ifAvailable?: boolean } = {}): PatchOp[] {
  const dice = [...(ctx.current.sharedDice ?? [])];
  const problem = role !== 'gm' && ctx.current.sharedDiceAccess === 'gm'
    ? notAllowed('A bandeja compartilhada está reservada ao mestre.')
    : dice.length + requests.length > MAX_SHARED_DICE ? violation('Não há espaço para todos os dados na bandeja compartilhada.')
      : dice.filter(die => die.ownerId === playerId).length + requests.length > MAX_SHARED_DICE_PER_PLAYER
        ? violation('Você pode ter até oito dados na bandeja compartilhada.') : undefined;
  if (problem && !ifAvailable) throw problem;
  if (problem || requests.length === 0) return [];
  for (const request of requests) {
    const finish = request.finish ?? ctx.current.sharedDiceDefaultFinish;
    const effect = request.effect ?? ctx.current.sharedDiceDefaultEffect;
    dice.push({
      id: ctx.deps.newId(), ownerId: playerId, sides: request.sides, position: nextSpot(dice), face: null, revision: 1,
      ...(finish !== undefined ? { finish } : {}),
      ...(effect !== undefined && effect !== 'none' ? { effect } : {}),
    });
  }
  return [{ op: ctx.current.sharedDice === undefined ? 'add' : 'replace', path: '/sharedDice', value: dice }];
}

export function parkedTraySelection(
  ctx: SessionContext, playerId: string, role: Role, data: IntentData<'dice.tray_roll_parked'>,
) {
  if (role !== 'gm' && ctx.current.sharedDiceAccess === 'gm') throw notAllowed('A bandeja compartilhada está reservada ao mestre.');
  const tray = ctx.current.sharedDice ?? [];
  const selected = data.dice.map(ref => checkedDie(tray, ref, playerId, role));
  const launch = data.launch;
  const anchor = launch ? selected.find(die => die.id === launch.anchorId) : undefined;
  if (launch && !anchor) throw violation('O dado arremessado não faz parte da seleção.');
  const positions = selected.map(die => die.position);
  const starts = launch && anchor ? translateGroup(positions,
    launch.flick.position.x - anchor.position.x, launch.flick.position.y - anchor.position.y) : positions;
  const rests = launch ? translateGroup(starts, launch.flick.direction.x * 0.18, launch.flick.direction.y * 0.18) : positions;
  return {
    selected,
    throwDice(faces: number[]): { update: PatchOp; throws: SharedDiePlayback[] } {
      const updated = new Map<string, SharedDie>();
      const throws = selected.map((die, index) => {
        const face = faces[index];
        if (face === undefined) throw violation('Resultado ausente para o dado da mesa.');
        const start = starts[index] ?? die.position;
        updated.set(die.id, { ...die, revision: die.revision + 1, face, position: rests[index] ?? die.position });
        return playback(die, launch ? { position: start, direction: launch.flick.direction } : undefined, undefined);
      });
      return { update: { op: 'add', path: '/sharedDice', value: tray.map(die => updated.get(die.id) ?? die) }, throws };
    },
  };
}

export function sharedDiceOps(ctx: SessionContext, playerId: string, role: Role, intent: SharedDiceIntent): PatchOp[] {
  if (intent.kind === 'dice.actor_finish' || intent.kind === 'dice.actor_style') {
    const { target } = intent.data;
    const character = 'characterId' in target ? ctx.ownCharacter(playerId, role, target.characterId) : undefined;
    const token = 'tokenId' in target ? ctx.token(target.tokenId) : undefined;
    if (token && (token.characterId !== null || token.monsterId === null)) throw violation('Escolha uma criatura sem personagem vinculado.');
    if (token && role !== 'gm' && !token.ownerIds.includes(playerId)) throw notAllowed('Você não controla este NPC.');
    const actor = character ?? token;
    if (!actor) return [];
    if (intent.kind === 'dice.actor_style') {
      const { scope, style } = intent.data;
      const styles = { ...actor.diceStyles };
      if (style === null) {
        if (!styles[scope]) return [];
        // eslint-disable-next-line @typescript-eslint/no-dynamic-delete -- scope is a validated die or global, and styles is a fresh copy.
        delete styles[scope];
      } else styles[scope] = style;
      const path = toPointer(character ? 'characters' : 'tokens', actor.id, 'diceStyles');
      return Object.keys(styles).length ? [{ op: 'add', path, value: styles }] : [{ op: 'remove', path }];
    }
    const { finish } = intent.data;
    if ((actor.diceFinish ?? null) === finish) return [];
    const path = toPointer(character ? 'characters' : 'tokens', actor.id, 'diceFinish');
    return finish === null ? [{ op: 'remove', path }] : [{ op: 'add', path, value: finish }];
  }
  if (intent.kind === 'dice.player_finish') {
    const { finish } = intent.data;
    if ((ctx.current.players[playerId]?.sharedRollFinish ?? null) === finish) return [];
    const path = toPointer('players', playerId, 'sharedRollFinish');
    return finish === null ? [{ op: 'remove', path }] : [{ op: 'add', path, value: finish }];
  }
  if (intent.kind === 'dice.roll_effect') {
    ctx.requireGm(role);
    const { role: rollRole, effect } = intent.data;
    if ((ctx.current.diceRollEffects?.[rollRole] ?? 'none') === effect) return [];
    return [{ op: 'add', path: '/diceRollEffects', value: { ...ctx.current.diceRollEffects, [rollRole]: effect } }];
  }
  if (intent.kind === 'dice.role_style') {
    ctx.requireGm(role);
    const { role: roleId, scope, style } = intent.data;
    const styles = { ...ctx.current.diceRoleStyles };
    const slots = { ...styles[roleId] };
    if (JSON.stringify(slots[scope] ?? null) === JSON.stringify(style)) return [];
    // eslint-disable-next-line @typescript-eslint/no-dynamic-delete -- fixed scope enum.
    if (style === null) delete slots[scope];
    else slots[scope] = style;
    // eslint-disable-next-line @typescript-eslint/no-dynamic-delete -- fixed role enum.
    if (Object.keys(slots).length === 0) delete styles[roleId];
    else styles[roleId] = slots;
    return [{ op: 'add', path: '/diceRoleStyles', value: styles }];
  }
  if (intent.kind === 'dice.roll_finish') {
    ctx.requireGm(role);
    const finishes = { ...ctx.current.diceRollFinishes };
    const { role: rollRole, finish } = intent.data;
    if ((finishes[rollRole] ?? null) === finish) return [];
    // eslint-disable-next-line @typescript-eslint/no-dynamic-delete -- rollRole is a fixed protocol enum; unset means no campaign override.
    if (finish === null) delete finishes[rollRole];
    else finishes[rollRole] = finish;
    return [{ op: 'add', path: '/diceRollFinishes', value: finishes }];
  }
  if (intent.kind === 'dice.tray_effect') {
    if (role !== 'gm') throw notAllowed('Só o mestre muda o efeito padrão da bandeja.');
    if (intent.data.effect === (ctx.current.sharedDiceDefaultEffect ?? 'none')) return [];
    return [{ op: 'add', path: '/sharedDiceDefaultEffect', value: intent.data.effect }];
  }
  if (intent.kind === 'dice.tray_finish') {
    if (role !== 'gm') throw notAllowed('Só o mestre muda a aparência padrão da bandeja.');
    if (intent.data.finish === (ctx.current.sharedDiceDefaultFinish ?? 'midnight')) return [];
    return [{ op: 'add', path: '/sharedDiceDefaultFinish', value: intent.data.finish }];
  }
  if (intent.kind === 'dice.tray_access') {
    if (role !== 'gm') throw notAllowed('Só o mestre muda o acesso à bandeja compartilhada.');
    if (intent.data.access === (ctx.current.sharedDiceAccess ?? 'everyone')) return [];
    return [{ op: 'add', path: '/sharedDiceAccess', value: intent.data.access }];
  }
  if (intent.kind === 'dice.place') return placeSharedDice(ctx, playerId, role, [intent.data]);
  if (role !== 'gm' && ctx.current.sharedDiceAccess === 'gm') {
    throw notAllowed('A bandeja compartilhada está reservada ao mestre.');
  }
  const dice = ctx.current.sharedDice ?? [];
  const patch = (value: SharedDie[]): PatchOp => ({
    op: ctx.current.sharedDice === undefined ? 'add' : 'replace', path: '/sharedDice', value,
  });
  if (intent.kind === 'dice.throw_group') {
    const refs = intent.data.dice;
    if (refs.length < 2 || refs.length > MAX_SHARED_THROW_DICE || new Set(refs.map(ref => ref.id)).size !== refs.length) {
      throw violation('Selecione de dois a oito dados diferentes.');
    }
    // Validate the entire selection before consuming RNG or emitting a change.
    const selected = refs.map(ref => checkedDie(dice, ref, playerId, role));
    const launch = intent.data.launch;
    const anchor = launch ? selected.find(entry => entry.id === launch.anchorId) : undefined;
    if (launch && !anchor) throw violation('O dado arremessado não faz parte da seleção.');
    const original = selected.map(entry => entry.position);
    const starts = launch && anchor ? translateGroup(
      original, launch.flick.position.x - anchor.position.x, launch.flick.position.y - anchor.position.y,
    ) : original;
    const rests = launch ? translateGroup(starts, launch.flick.direction.x * 0.18, launch.flick.direction.y * 0.18) : original;
    let celebrated = false;
    const results = selected.map((entry, index) => {
      const position = starts[index] ?? entry.position;
      const flick = launch ? { position, direction: launch.flick.direction } : undefined;
      const value = ctx.deps.rng.roll(entry.sides);
      // At most one shared celebration, in selection order, even if several dice qualify.
      const effect = celebrated ? undefined : resolvedEffect(entry, value);
      if (effect) celebrated = true;
      return {
        die: { ...entry, face: value, revision: entry.revision + 1, position: rests[index] ?? entry.position },
        playback: playback(entry, flick, effect),
        roll: { sides: entry.sides, value },
      };
    });
    const sharedGroup = results.map(result => result.playback);
    const rolls = results.map(result => result.roll);
    const updated = new Map(results.map(({ die }) => [die.id, die]));
    return [
      patch(dice.map(entry => updated.get(entry.id) ?? entry)),
      ctx.appendChat({
        kind: 'roll', ...ctx.entryBase(playerId), label: 'Dados da mesa',
        formula: selected.map(entry => `1d${entry.sides}`).join('+'), visibility: 'public', sharedGroup, rolls,
        total: rolls.reduce((sum, roll) => sum + roll.value, 0),
      }),
    ];
  }

  const die = checkedDie(dice, intent.data, playerId, role);
  if (intent.kind === 'dice.remove') return [patch(dice.filter(entry => entry !== die))];

  const update = (next: SharedDie): PatchOp => patch(dice.map(entry => entry === die ? next : entry));
  if (intent.kind === 'dice.effect') {
    if ((die.effect ?? 'none') === intent.data.effect) return [];
    return [update({ ...die, effect: intent.data.effect, revision: die.revision + 1 })];
  }
  if (intent.kind === 'dice.restyle') {
    if ((die.finish ?? 'midnight') === intent.data.finish) return [];
    return [update({ ...die, finish: intent.data.finish, revision: die.revision + 1 })];
  }
  if (intent.kind === 'dice.move') {
    if (die.position.x === intent.data.position.x && die.position.y === intent.data.position.y) return [];
    return [update({ ...die, position: intent.data.position, revision: die.revision + 1 })];
  }

  // Only a fresh, explicit public throw can change a shared face.
  const face = ctx.deps.rng.roll(die.sides);
  const flick = intent.data.flick;
  // Keep the resting pose authoritative even though clients animate independently.
  const position = restingPosition(die, flick);
  return [
    update({ ...die, face, position, revision: die.revision + 1 }),
    ctx.appendChat({ kind: 'roll', ...ctx.entryBase(playerId), label: 'Dado da mesa', formula: `1d${die.sides}`,
      visibility: 'public', sharedThrow: playback(die, flick, resolvedEffect(die, face)), rolls: [{ sides: die.sides, value: face }], total: face }),
  ];
}
