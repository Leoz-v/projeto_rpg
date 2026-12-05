import {
  type Aura,
  aurasOf,
  footprintInArea,
  type NamedEffects,
  placeArea,
} from "rules-engine";
import type { PatchOp, SessionState, Token } from "../../shared/protocol";
import { rollSaves } from "./attacks";
import { untilNextTurn } from "./conditions";
import type { SessionContext } from "./context";
import { traitDamage } from "./monster-damage";
import { sideOf, traitsOf } from "./monster-traits";
import { ConditionLedger, imposeConditions } from "./spell-effects";
import { footprintOf } from "./templates";
import { activeAuras, inEmanation } from "./character-auras";
import { curseFromMonster, monsterCurseOf } from "./afflictions";

/**
 * Auras dos monstros (nota 0100), pela distância no mapa (escolha do
 * usuário): o dano em quem está na Emanação no fim do turno do dono (Fire
 * Aura) e a salvaguarda de quem começa o turno dentro dela (Fear Aura,
 * Stench). A Emanação é a do gabarito (`rules-engine/areas`). Funções do
 * executor da sessão (`HostSession`), sobre o `SessionContext`.
 */

/** O token está na Emanação de `radius` ft em volta do dono. */
function inAura(owner: Token, token: Token, radius: number): boolean {
  if (token.id === owner.id || token.mapId !== owner.mapId || token.dead)
    return false;
  return footprintInArea(
    placeArea(
      { shape: "emanation", radius },
      { at: { x: 0, y: 0 }, from: footprintOf(owner) },
    ),
    footprintOf(token),
  );
}

/** As auras no fim do turno do dono: o dano proposto ao mestre (Fire Aura) ou a salvaguarda de quem está dentro (Mucus Cloud). */
export function auraDamage(
  ctx: SessionContext,
  playerId: string,
  state: SessionState,
  owner: Token,
): PatchOp[] {
  if (owner.dead) return [];
  const incapacitated = ctx.conditionsOf(owner).conditions.has("incapacitated");
  return aurasOf(traitsOf(ctx, owner), "owner_turn_end").flatMap(
    ({ name, aura }) => {
      if (aura.notWhileIncapacitated && incapacitated) return [];
      if (aura.underwaterOnly && !owner.underwater) return [];
      const targets = Object.values(state.tokens).filter((t) =>
        inAura(owner, t, aura.radius),
      );
      if (targets.length === 0) return [];
      if (aura.save) return areaSave(ctx, playerId, owner, name, aura, targets);
      return aura.damage
        ? traitDamage(ctx, playerId, owner, name, aura.damage, targets, {
            visibility: "public",
          })
        : [];
    },
  );
}

/** O monstro morreu: as explosões (Death Burst, Death Throes; nota 0101) em quem está na Emanação dele. */
export function deathBurst(
  ctx: SessionContext,
  playerId: string,
  owner: Token,
): PatchOp[] {
  return aurasOf(traitsOf(ctx, owner), "owner_death").flatMap(
    ({ name, aura }) => {
      const targets = Object.values(ctx.current.tokens).filter((t) =>
        inAura(owner, t, aura.radius),
      );
      return targets.length > 0
        ? areaSave(ctx, playerId, owner, name, aura, targets)
        : [];
    },
  );
}

/** A salvaguarda da aura em todos os alvos de uma vez, com o dano rolado uma vez; a nota vai ao chat se alguém falha. */
function areaSave(
  ctx: SessionContext,
  playerId: string,
  owner: Token,
  name: string,
  aura: Aura,
  targets: Token[],
): PatchOp[] {
  if (!aura.save) return [];
  const label = `${name} (${owner.name})`.slice(0, 100);
  const saves = rollSaves(ctx, playerId, {
    actorName: owner.name,
    effect: {
      name: label,
      ability: aura.save.ability,
      dc: aura.save.dc,
      damage: aura.damage ?? [],
      onSuccess: aura.onSuccess ?? "none",
      conditions: aura.conditions ?? [],
    },
    targets,
    against: undefined,
    visibility: "public",
  });
  const note =
    aura.note !== undefined && saves.failed.length > 0
      ? [
          ctx.appendChat({
            kind: "turn_trigger",
            ...ctx.entryBase(playerId),
            on: "turn_end",
            tokenId: owner.id,
            name: owner.name,
            items: [{ source: label, text: aura.note.slice(0, 500) }],
          }),
        ]
      : [];
  // A maldição de quem falha (Mucus Cloud; nota 0137), depois das condições e do dano.
  const failed = saves.failed.map((t) => t.id);
  const curse =
    failed.length > 0 && monsterCurseOf(ctx, owner, name)
      ? [
          () =>
            failed.flatMap((id) => {
              const t = ctx.current.tokens[id];
              return t
                ? curseFromMonster(ctx, playerId, owner, name, t, label)
                : [];
            }),
        ]
      : [];
  return curse.length > 0
    ? ctx.inSequence([...saves.ops, ...note], curse)
    : [...saves.ops, ...note];
}

/**
 * As auras passivas dos aliados (Aura of Authority; nota 0101) que alcançam o
 * token, como efeitos com o nome da aura e do dono, para as rolagens dele.
 */
export function alliedAuraEffects(
  ctx: SessionContext,
  token: Token,
): NamedEffects[] {
  return Object.values(ctx.current.tokens).flatMap((owner) => {
    if (
      owner.characterId !== null ||
      owner.monsterId === null ||
      owner.dead ||
      owner.mapId !== token.mapId ||
      sideOf(owner) !== sideOf(token)
    )
      return [];
    const incapacitated = ctx
      .conditionsOf(owner)
      .conditions.has("incapacitated");
    return aurasOf(traitsOf(ctx, owner), "passive").flatMap(({ name, aura }) =>
      aura.effects &&
      !(aura.notWhileIncapacitated && incapacitated) &&
      (owner.id === token.id || inAura(owner, token, aura.radius))
        ? [{ name: `${name} (${owner.name})`, effects: aura.effects }]
        : [],
    );
  });
}

/**
 * As salvaguardas das auras no início do turno de quem está dentro: na
 * falha, as condições até o início do próximo turno dele; com
 * `immuneOnSuccess`, quem já salvou contra esta aura deste monstro fica imune.
 */
export function auraSaves(
  ctx: SessionContext,
  playerId: string,
  state: SessionState,
  tokenId: string,
): PatchOp[] {
  const target = state.tokens[tokenId];
  if (!target || target.dead) return [];
  const ops: PatchOp[] = [];
  for (const owner of Object.values(state.tokens)) {
    if (
      owner.characterId !== null ||
      owner.monsterId === null ||
      owner.dead ||
      owner.id === target.id ||
      owner.mapId !== target.mapId
    )
      continue;
    const incapacitated = ctx
      .conditionsOf(owner)
      .conditions.has("incapacitated");
    for (const { name, aura } of aurasOf(traitsOf(ctx, owner), "turn_start")) {
      if (!aura.save || (aura.notWhileIncapacitated && incapacitated)) continue;
      if (aura.enemiesOnly && sideOf(owner) === sideOf(target)) continue;
      if (!inAura(owner, target, aura.radius)) continue;
      const label = `${name} (${owner.name})`.slice(0, 100);
      if (
        aura.immuneOnSuccess &&
        ctx.current.chat.some(
          (e) =>
            e.kind === "save_roll" &&
            e.label === label &&
            e.results.some((r) => r.targetTokenId === target.id && r.success),
        )
      )
        continue;
      const conditions = aura.conditions ?? [];
      const saves = rollSaves(ctx, playerId, {
        actorName: owner.name,
        effect: {
          name: label,
          ability: aura.save.ability,
          dc: aura.save.dc,
          damage: [],
          onSuccess: "none",
          conditions,
        },
        targets: [target],
        against: conditions[0] ? { condition: conditions[0] } : undefined,
        visibility: "public",
        ...(conditions.length > 0
          ? {
              impose: (t: Token, entryId: string) =>
                imposeConditions(
                  ctx,
                  playerId,
                  new ConditionLedger(ctx),
                  t,
                  conditions,
                  {
                    until: untilNextTurn(ctx, "turn_start", t.id),
                    by: owner.id,
                    fromSave: entryId,
                  },
                  label,
                ),
            }
          : {}),
      });
      ops.push(...saves.ops);
      if (aura.note !== undefined && saves.failed.length > 0) {
        ops.push(
          ctx.appendChat({
            kind: "turn_trigger",
            ...ctx.entryBase(playerId),
            on: "turn_start",
            tokenId: target.id,
            name: target.name,
            items: [{ source: label, text: aura.note.slice(0, 500) }],
          }),
        );
      }
    }
  }
  return ops;
}

/**
 * O dano das auras dos personagens em quem é inimigo e começa o turno dentro
 * delas (Holy Nimbus; nota 0114): um valor fixo, proposto ao mestre.
 */
export function characterAuraDamage(
  ctx: SessionContext,
  playerId: string,
  state: SessionState,
  tokenId: string,
): PatchOp[] {
  const target = state.tokens[tokenId];
  if (!target || target.dead) return [];
  return activeAuras(state, (c) => ctx.deps.characterSheet(c)).flatMap(
    ({ owner, character, aura }) => {
      const damage = aura.enemyTurnStart;
      if (
        !damage ||
        damage.amount <= 0 ||
        sideOf(owner) === sideOf(target) ||
        !inEmanation(owner, target, aura.radius)
      )
        return [];
      return traitDamage(
        ctx,
        playerId,
        owner,
        `${damage.name} (${character.name})`,
        [{ dice: String(damage.amount), type: damage.type }],
        [target],
        { visibility: "public" },
      );
    },
  );
}
