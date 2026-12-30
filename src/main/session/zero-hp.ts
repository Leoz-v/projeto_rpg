import { singleTest } from './roll-advantage';
import { availableUses, clampExhaustionCauses, currentHitPoints, d20StepNotes, type DerivedSheet, rollD20, sheetD20, zeroHpDc } from 'rules-engine';
import { type ChatEntry, type IntentData, type PatchOp, type PendingZeroHp, type Role, type SessionCharacter, toPointer } from '../../shared/protocol';
import { withCauses } from './conditions';
import { type SessionContext, violation } from './context';
import { changeResource } from './resources';
import { changeCharacterHp } from './vitality';
import { modifierDiceFields, recordedSheetDiceTerms } from './d20-playback';

/**
 * Usos ao cair a 0 PV (nota 0089): Relentless Endurance e Relentless Rage.
 * Quando o dano leva um personagem a 0 PV sem matar, e ele tem um uso à mão,
 * o Host guarda a espera em `pendingZeroHp` até a próxima mudança de PV; o
 * dono ou o mestre decide com `zero_hp.resolve`. Funções do executor da sessão.
 */

const withoutChat = (ops: PatchOp[]): PatchOp[] => ops.filter((op) => !op.path.startsWith('/chat/'));

/**
 * O que acontece com a espera numa mudança de PV do personagem: a anterior
 * sai e, se o dano o levou a 0 sem matar, entra uma nova com o que vale agora.
 * A espera inteira é trocada (`replace`), para duas mudanças na mesma ação não
 * removerem a mesma chave duas vezes.
 */
export function zeroHpWait(ctx: SessionContext, character: SessionCharacter, sheet: DerivedSheet, dropped: boolean, exhaustionAdded = 0): PatchOp[] {
  const all = ctx.current.pendingZeroHp;
  const others = Object.fromEntries(Object.entries(all).filter(([, p]) => p.characterId !== character.id));
  const options = dropped ? zeroHpOptions(character, sheet) : [];
  if (options.length === 0) return Object.keys(others).length === Object.keys(all).length ? [] : [{ op: 'replace', path: '/pendingZeroHp', value: others }];
  const id = ctx.deps.newId();
  const pending: PendingZeroHp = {
    id,
    characterId: character.id,
    characterName: character.name,
    options,
    // Os estados que a queda encerra (a Rage acaba com Inconsciente) voltam se ele recuperar PV.
    restore: character.adjustments.filter((a) => a.feature?.endsOn.some((e) => e === 'unconscious' || e === 'incapacitated') === true),
    ...(exhaustionAdded > 0 ? { exhaustionAdded } : {}),
  };
  return [{ op: 'replace', path: '/pendingZeroHp', value: { ...others, [id]: pending } }];
}

/** Os usos com recurso à mão (e, com `whileFeature`, com o estado ativo ao cair), com a CD de agora. */
function zeroHpOptions(character: SessionCharacter, sheet: DerivedSheet): PendingZeroHp['options'] {
  return sheet.zeroHp.flatMap((use) => {
    const resource = sheet.resources.find((r) => r.id === use.resourceId);
    if (!resource || availableUses(resource.max, character.resourcesSpent, resource.id) < 1) return [];
    if (use.whileFeature !== undefined && !character.adjustments.some((a) => a.feature?.id === use.whileFeature)) return [];
    const spent = character.resourcesSpent[resource.id] ?? 0;
    return [{ featureId: use.id, name: use.name.slice(0, 100), ...(use.save ? { dc: zeroHpDc(use.save, spent) } : {}) }];
  });
}

/** Decide a espera: sem `featureId`, não usa; com ele, gasta o uso, rola a salvaguarda (se houver) e põe os PV. */
export function resolveZeroHp(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'zero_hp.resolve'>): PatchOp[] {
  const pending = ctx.current.pendingZeroHp[data.pendingId];
  if (!pending) throw violation('Não há mais o que decidir: os PV já mudaram');
  const { character, sheet } = ctx.sheetOf(playerId, role, pending.characterId);
  const base = { ...ctx.entryBase(playerId), characterId: character.id, characterName: character.name };
  const others = Object.fromEntries(Object.entries(ctx.current.pendingZeroHp).filter(([id]) => id !== pending.id));
  const drop: PatchOp = { op: 'replace', path: '/pendingZeroHp', value: others };
  if (data.featureId === undefined) return [ctx.appendChat({ kind: 'zero_hp', ...base, used: false, notes: [] }), drop];

  const option = pending.options.find((o) => o.featureId === data.featureId);
  if (!option) throw violation('Este uso não vale nesta queda');
  const use = sheet.zeroHp.find((u) => u.id === option.featureId);
  const resource = use ? sheet.resources.find((r) => r.id === use.resourceId) : undefined;
  if (!use || !resource) throw violation('Este uso não está mais na ficha');
  const left = availableUses(resource.max, character.resourcesSpent, resource.id);
  if (left < 1) throw violation(`${use.name}: sem usos`);
  if (character.deathSaves.dead) throw violation(`${character.name} está morto`);
  if (currentHitPoints(sheet.hpMax.total, character.hp) !== 0) throw violation(`${character.name} não está a 0 PV`);

  const spend = withoutChat(changeResource(ctx, playerId, role, { kind: 'resource.spend', data: { characterId: character.id, resourceId: resource.id, amount: 1 } }));
  const notes: string[] = [];
  let save: Extract<ChatEntry, { kind: 'zero_hp' }>['save'];
  if (use.save) {
    const dc = option.dc ?? zeroHpDc(use.save, character.resourcesSpent[resource.id] ?? 0);
    const baseRoll = sheetD20(sheet, { kind: 'save', ability: use.save.ability });
    if (!baseRoll) throw violation('O personagem ainda não tem ficha');
    const { roll, ops } = singleTest(ctx, character, baseRoll);
    spend.push(...ops);
    const result = rollD20({ ...roll.input, dc }, ctx.deps.rng);
    save = {
      ability: use.save.ability, dc, mode: roll.input.mode,
      dice: result.dice, natural: result.natural, modifier: roll.input.modifier, total: result.total, success: result.success === true,
      ...modifierDiceFields(result.steps), ...recordedSheetDiceTerms(result, roll.input.mode),
    };
    notes.push(...d20StepNotes(result.steps));
    if (!save.success) {
      notes.push('Falhou: continua a 0 PV');
      return [ctx.appendChat({ kind: 'zero_hp', ...base, featureName: use.name.slice(0, 100), used: true, save, notes: notes.slice(0, 50) }), drop, ...spend];
    }
  }
  // De 0 PV, a cura põe os PV no valor do uso (e tira o Inconsciente); ela mesma tira a espera.
  const healed = changeCharacterHp(ctx, playerId, character, sheet, { kind: 'healing', amount: use.hp }, false, false, false, save ? base.id : undefined);
  const revertExhaustionOps: PatchOp[] = [];
  if (pending.exhaustionAdded && healed.after.conditions.exhaustion > 0) {
    const nextExhaustion = Math.max(0, healed.after.conditions.exhaustion - pending.exhaustionAdded);
    const revertedConditions = withCauses(
      { ...healed.after.conditions, exhaustion: nextExhaustion },
      clampExhaustionCauses(healed.after.conditions.exhaustionFrom, nextExhaustion),
    );
    revertExhaustionOps.push({ op: 'replace', path: toPointer('characters', character.id, 'conditions'), value: revertedConditions });
    notes.push('Exaustão da queda revertida');
  }
  const back = pending.restore.filter((a) => !character.adjustments.some((x) => x.id === a.id));
  if (back.length > 0) notes.push(`Voltou: ${back.map((a) => a.name).join(', ')}`);
  notes.unshift(`${use.hp} PV em vez de 0`);
  return [
    ctx.appendChat({ kind: 'zero_hp', ...base, featureName: use.name.slice(0, 100), used: true, ...(save ? { save } : {}), hp: use.hp, notes: notes.slice(0, 50) }),
    ...spend,
    ...healed.ops,
    ...revertExhaustionOps,
    ...(back.length > 0 ? [{ op: 'replace' as const, path: toPointer('characters', character.id, 'adjustments'), value: [...character.adjustments, ...back] }] : []),
  ];
}
