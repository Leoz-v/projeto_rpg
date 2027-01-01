import { canUseSheet } from '../../../shared/sheet-access';
import { isStandaloneSpellGrant } from './character-spell-grants';
import { adjustmentEnabled, isToggleableAdjustment } from '../../../shared/adjustment-state';
import type { DerivedSheet } from 'rules-engine';
import { derivedActorEffects } from './derived-actor-effects';
import type { TableView } from '../../../shared/ipc';
import { MAX_ADJUSTMENTS, type CreatureTarget, type Intent, type SessionAdjustment, type SessionCharacter, type TableCondition, type TimedEffect, type Token } from '../../../shared/protocol';
import { combatantOptions, tokenConditions } from '../canvas/conditions';
import { untilLabel } from './Conditions';
import { describeEffect } from './effect-forms';
import { adjustmentSummaryPills, summarizeEffectChanges, type EffectSummaryChange, type EffectSummaryPill } from './actor-effect-summary';
import { CONDITION_LABEL, DAMAGE_LABEL, TIMED_LABEL } from './sheet-labels';

/**
 * Modelo de dados do painel de efeitos ativos (adaptado de Visual Active Effects).
 * Unifica concentração, condições, exaustão, efeitos temporários de combate,
 * magias em tokens e ajustes de ficha em uma única lista categorizada.
 */

export type VisualEffectCategory = 'temporary' | 'passive' | 'inactive';

export type VisualEffectIconId =
  | TableCondition
  | 'exhaustion'
  | 'concentration'
  | 'spell'
  | 'feature'
  | 'adjustment'
  | 'timed'
  | 'resistance';

export interface VisualEffectAction {
  label: string;
  confirm?: string;
  /** Structural sheet editing, not ordinary play-mode lifecycle controls. */
  requiresUnlocked?: boolean;
  intent: Intent;
}

export interface VisualEffectEntry {
  id: string;
  name: string;
  category: VisualEffectCategory;
  icon: VisualEffectIconId;
  tint: string;
  badge?: { kind: 'clock' } | { kind: 'level'; text: string };
  durationLabel?: string;
  untilRound?: number;
  sourceLabel?: string;
  /** Explicit host-projected state, not inferred disabled/suppressed status. */
  stateLabel?: string;
  description?: string;
  changes?: readonly EffectSummaryChange[];
  rulesReference?: boolean;
  pills?: readonly EffectSummaryPill[];
  action?: VisualEffectAction;
  duplicateAction?: VisualEffectAction;
  toggleAction?: VisualEffectAction;
  editableAdjustmentId?: string;
  /** Exact inventory instance supplied by the host; never inferred from the display label. */
  sourceInstanceId?: string;
}

export interface GroupedActiveEffects {
  temporary: VisualEffectEntry[];
  passive: VisualEffectEntry[];
  inactive?: VisualEffectEntry[];
}

const CONDITION_TINT: Record<TableCondition, string> = {
  blinded: '#a8b3c7',
  charmed: '#f08db8',
  deafened: '#b5a8c9',
  frightened: '#c98cf2',
  grappled: '#d9a468',
  incapacitated: '#e08585',
  invisible: '#8fd6f7',
  paralyzed: '#f5d061',
  petrified: '#a3a8ad',
  poisoned: '#7ed97e',
  prone: '#d9b17e',
  restrained: '#d99a6c',
  stunned: '#f5dc6e',
  unconscious: '#e06c75',
};

const TIMED_DESCRIPTION: Record<TimedEffect['kind'], string> = {
  sap: 'Desvantagem na próxima jogada de ataque.',
  vex: 'O atacante tem Vantagem na próxima jogada de ataque contra este alvo.',
  slow: 'Deslocamento reduzido em 10 ft.',
  stunning: 'Deslocamento reduzido pela metade e o próximo ataque contra o alvo tem Vantagem.',
  resistance: 'Resistência temporária ao tipo de dano indicado.',
  studied: 'O atacante tem Vantagem na próxima jogada de ataque contra este alvo.',
  steady: 'Vantagem na próxima jogada de ataque neste turno.',
  hamstring: 'Deslocamento reduzido em 15 ft.',
  staggering: 'Desvantagem na próxima salvaguarda.',
  sundering: 'Próximo ataque contra este alvo recebe bônus de dano.',
  defended: 'Ataques subsequentes da fonte têm penalidade até o fim do turno.',
  enfeebled: 'Desvantagem na próxima jogada de ataque.',
  suppressed: 'A ilusão para até o início do próximo turno: os ataques contra a criatura não têm Desvantagem.',
  roll_advantage: 'Vantagem no próximo ataque, teste de atributo ou salvaguarda em até 10 rodadas.',
  stored_element: 'Dano adicional no primeiro acerto corpo a corpo do próximo turno. Expira no fim desse turno.',
};

/**
 * Escolhe o token cujos efeitos serão exibidos no HUD:
 * 1. O último token selecionado no mapa ativo;
 * 2. Sem seleção, para jogadores, o próprio token de personagem no mapa ativo.
 */
export function resolveActiveEffectsToken(view: TableView, selectedIds: readonly string[]): Token | null {
  const { state, info } = view;
  const activeMapId = state.activeMapId;
  if (activeMapId === null) return null;

  for (let i = selectedIds.length - 1; i >= 0; i--) {
    const id = selectedIds[i];
    if (id === undefined) continue;
    const token = state.tokens[id];
    if (token && token.mapId === activeMapId) return token;
  }

  if (info.role === 'player') {
    for (const token of Object.values(state.tokens)) {
      if (token.mapId !== activeMapId) continue;
      if (token.characterId !== null && canUseSheet(state.characters[token.characterId], info.playerId)) {
        return token;
      }
    }
    for (const token of Object.values(state.tokens)) {
      if (token.mapId !== activeMapId) continue;
      if (token.ownerIds.includes(info.playerId)) return token;
    }
  }

  return null;
}

/** Constrói a lista agrupada de efeitos ativos (temporários e passivos) para o token. */
export function buildActiveEffects(view: TableView, token: Token): GroupedActiveEffects {
  const character = token.characterId !== null ? view.state.characters[token.characterId] : undefined;
  if (token.characterId !== null && !character) return { temporary: [], passive: [] };
  return buildEffects(view, token, character, view.info.role === 'gm' || token.ownerIds.includes(view.info.playerId) || canUseSheet(character, view.info.playerId), true);
}

/** Character records exist independently of map tokens. Only a unique active
 * combat token can contribute token-specific timed effects to this sheet. */
export function buildCharacterActiveEffects(view: TableView, characterId: string, sheet?: DerivedSheet): GroupedActiveEffects {
  const character = view.state.characters[characterId];
  if (!character) return { temporary: [], passive: [] };
  const combatantIds = new Set(view.state.combat?.combatants.map(row => row.tokenId) ?? []);
  const candidates = Object.values(view.state.tokens).filter(token =>
    token.characterId === characterId && view.state.activeMapId !== null &&
    token.mapId === view.state.activeMapId && combatantIds.has(token.id));
  const token = candidates.length === 1 ? candidates[0] : undefined;
  const groups = buildEffects(view, token, character, view.info.role === 'gm' || canUseSheet(character, view.info.playerId));
  return sheet ? { ...groups, passive: [...derivedActorEffects(sheet, character.resourcesSpent), ...groups.passive] } : groups;
}

/** Only standalone GM adjustments can be copied without losing lifecycle metadata. */
export function isManualAdjustment(adjustment: SessionAdjustment): boolean {
  return !adjustment.spell && !adjustment.feature && !adjustment.weapon && !adjustment.until && !adjustment.oneAttack;
}

function buildEffects(view: TableView, token: Token | undefined, character: SessionCharacter | undefined, canControl: boolean, tokenDisplay = false): GroupedActiveEffects {
  const { state, info } = view;
  const isGm = info.role === 'gm';
  const target: CreatureTarget | undefined = character ? { characterId: character.id } : token ? { tokenId: token.id } : undefined;
  if (!target) return { temporary: [], passive: [] };

  const names = new Map<string, string>(combatantOptions(state).map((c) => [c.tokenId, c.name]));
  for (const t of Object.values(state.tokens)) {
    if (!names.has(t.id)) names.set(t.id, t.name);
  }

  const temporary: VisualEffectEntry[] = [];
  const passive: VisualEffectEntry[] = [];
  const inactive: VisualEffectEntry[] = [];

  // 1. Concentração (personagem ou monstro)
  const concentration = character ? character.concentration : token?.concentration ?? null;
  if (concentration !== null) {
    const endIntent: Intent = 'characterId' in target
      ? { kind: 'concentration.end', data: { characterId: target.characterId } }
      : { kind: 'concentration.end', data: { tokenId: target.tokenId } };
    temporary.push({
      id: `concentration:${concentration.spellId}`,
      name: concentration.name,
      category: 'temporary',
      icon: 'concentration',
      tint: '#7ec8ff',
      badge: { kind: 'clock' },
      durationLabel: 'Concentração',
      sourceLabel: 'Magia',
      description: 'Mantida por Concentração. Sofrendo dano, exige salvaguarda de Constituição.',
      pills: [{ label: 'Concentração' }, ...(concentration.advantage ? [{ label: 'Vantagem na salvaguarda de concentração' }] : [])],
      ...(canControl
        ? {
            action: {
              label: 'Encerrar concentração',
              intent: endIntent,
            },
          }
        : {}),
    });
  }

  // 2. Condições e Exaustão
  const conditions = character?.conditions ?? (token ? tokenConditions(token, state.characters) : undefined);
  if (!conditions) return { temporary, passive };
  for (const { condition, until, spell, endsOnDamage, with: linkedCondition } of conditions.active) {
    // Spell links denote conditions that end with their source spell even without a turn expiry.
    const caster = !spell ? undefined : 'characterId' in spell ? state.characters[spell.characterId] : state.tokens[spell.tokenId];
    const duration = until ? untilLabel(until, names) : spell
      ? caster?.concentration?.spellId === spell.spellId ? 'Concentração' : 'Até a magia acabar'
      : undefined;
    const entry: VisualEffectEntry = {
      id: `condition:${condition}`,
      name: CONDITION_LABEL[condition],
      category: duration ? 'temporary' : 'passive',
      icon: condition,
      tint: CONDITION_TINT[condition],
      sourceLabel: 'Condição',
      pills: [{ label: CONDITION_LABEL[condition] }, ...(spell ? [{ label: 'Origem: magia' }] : []), ...(endsOnDamage ? [{ label: 'Pode terminar ao sofrer dano' }] : []), ...(linkedCondition ? [{ label: 'Vinculada a: ' + CONDITION_LABEL[linkedCondition] }] : [])],
      ...(until ? { untilRound: until.round } : {}),
      ...(duration ? { badge: { kind: 'clock' }, durationLabel: duration } : {}),
      ...(canControl
        ? {
            action: {
              label: 'Remover condição',
              intent: { kind: 'condition.remove', data: { target, condition } },
            },
          }
        : {}),
    };
    if (duration) temporary.push(entry);
    else passive.push(entry);
  }

  if (conditions.exhaustion > 0) {
    const level = conditions.exhaustion;
    passive.push({
      id: 'exhaustion',
      name: `${CONDITION_LABEL.exhaustion} ${level}`,
      category: 'passive',
      icon: 'exhaustion',
      tint: '#e89b6c',
      badge: { kind: 'level', text: String(level) },
      sourceLabel: 'Condição',
      description: `−${level * 2} em testes d20 · −${level * 5} ft de deslocamento.`,
      ...(canControl
        ? {
            action: {
              label: level === 1 ? 'Remover exaustão' : `Reduzir para ${level - 1}`,
              intent: { kind: 'exhaustion.set', data: { target, level: level - 1 } },
            },
          }
        : {}),
    });
  }

  // 3. Efeitos temporários do combate (Sap, Vex, Slow, Resistance, etc.)
  const timedEffects = (state.combat?.effects ?? []).filter((e) => token !== undefined && e.targetTokenId === token.id);
  for (const effect of timedEffects) {
    const sourceName = names.get(effect.sourceTokenId);
    const name =
      effect.kind === 'resistance'
        ? `Resistência a ${effect.damageType ? DAMAGE_LABEL[effect.damageType] : 'dano'}`
        : effect.stored ? 'Carga elemental · +' + effect.stored.dice + ' de ' + DAMAGE_LABEL[effect.stored.type] : TIMED_LABEL[effect.kind];
    temporary.push({
      id: `timed:${effect.id}`,
      name,
      category: 'temporary',
      icon: effect.kind === 'resistance' ? 'resistance' : 'timed',
      tint: effect.kind === 'resistance' || effect.kind === 'defended' || effect.kind === 'steady' ? '#7dd8b8' : '#f2a27c',
      badge: { kind: 'clock' },
      untilRound: effect.until.round,
      durationLabel: untilLabel(effect.until, names),
      ...(sourceName ? { sourceLabel: sourceName } : {}),
      ...(effect.kind === 'suppressed' ? { stateLabel: 'Ilusão temporariamente suprimida' } : {}),
      description: TIMED_DESCRIPTION[effect.kind],
    });
  }

  // 4. Efeitos de magia em tokens de monstros
  if (token?.characterId === null) {
    for (const spellEffect of token.spellEffects) {
      const desc = spellEffect.effects.map(describeEffect).join(' · ');
      temporary.push({
        id: `token-effect:${spellEffect.id}`,
        name: spellEffect.name,
        category: 'temporary',
        icon: 'spell',
        tint: '#9ec0ff',
        badge: { kind: 'clock' },
        ...(spellEffect.until ? { untilRound: spellEffect.until.round } : {}),
        durationLabel: spellEffect.until ? untilLabel(spellEffect.until, names) : spellEffect.oneAttack ? 'Próximo ataque' : 'Efeito de magia',
        sourceLabel: 'Magia',
        changes: summarizeEffectChanges(spellEffect.effects),
        pills: adjustmentSummaryPills(spellEffect),
        ...(desc ? { description: desc } : {}),
        ...(canControl
          ? {
              action: {
                label: 'Encerrar efeito',
                intent: { kind: 'token.effect_remove', data: { tokenId: token.id, effectId: spellEffect.id } },
              },
            }
          : {}),
      });
    }
  }

  // 5. Ajustes do mestre, magias e características em personagens
  if (character) {
    for (const adj of character.adjustments) {
      if (tokenDisplay && isStandaloneSpellGrant(adj)) continue;
      const isSpell = adj.spell !== undefined;
      const isFeature = adj.feature !== undefined;
      const isTemp = isSpell || isFeature || adj.until !== undefined || adj.oneAttack === true;
      const canRemove = isGm || ((isSpell || isFeature) && canControl);
      const enabled = adjustmentEnabled(adj);
      const definedEffects = adj.suspendedEffects ?? adj.effects;
      const desc = definedEffects.map(describeEffect).join(' · ');
      const entry: VisualEffectEntry = {
        id: `adjustment:${adj.id}`,
        name: adj.name,
        category: !enabled ? 'inactive' : isTemp ? 'temporary' : 'passive',
        icon: isSpell ? 'spell' : isFeature ? 'feature' : 'adjustment',
        tint: isSpell ? '#9ec0ff' : isFeature ? '#c3a6ff' : '#ffe699',
        ...(adj.until ? { untilRound: adj.until.round } : {}),
        ...(isTemp ? { badge: { kind: 'clock' }, durationLabel: adj.until ? untilLabel(adj.until, names) : adj.oneAttack ? 'Próximo ataque' : isSpell ? 'Magia ativa' : 'Característica ativa' } : {}),
        sourceLabel: adj.weapon ? 'Arma' : isSpell ? 'Magia' : isFeature ? 'Característica' : 'Ajuste do mestre',
        changes: summarizeEffectChanges(definedEffects),
        ...(!enabled ? { stateLabel: 'Desativado · modificadores não aplicados' } : {}),
        ...(isGm && isToggleableAdjustment(adj) ? {
          editableAdjustmentId: adj.id,
          toggleAction: {
            label: enabled ? 'Desativar ajuste' : 'Reativar ajuste',
            requiresUnlocked: true,
            intent: { kind: 'adjustment.set_enabled', data: { characterId: character.id, adjustmentId: adj.id, expectedEnabled: enabled, enabled: !enabled } },
          },
        } : {}),
        pills: adjustmentSummaryPills(adj),
        ...(adj.weapon ? { sourceInstanceId: adj.weapon } : {}),
        ...(isGm && enabled && character.adjustments.length < MAX_ADJUSTMENTS && isManualAdjustment(adj) ? {
          duplicateAction: {
            label: 'Duplicar ajuste',
            requiresUnlocked: true,
            confirm: `Duplicar o ajuste "${adj.name}"? Os efeitos da cópia também serão aplicados.`,
            intent: { kind: 'adjustment.add', data: { characterId: character.id, name: ('Cópia de ' + adj.name).slice(0, 100), effects: adj.effects } },
          },
        } : {}),
        ...(desc ? { description: desc } : {}),
        ...(canRemove
          ? {
              action: {
                label: isTemp ? 'Encerrar efeito' : 'Remover ajuste',
                ...(isManualAdjustment(adj) ? { requiresUnlocked: true } : {}),
                confirm: isTemp ? `Encerrar o efeito "${adj.name}"?` : `Remover o ajuste "${adj.name}"?`,
                intent: { kind: 'adjustment.remove', data: { characterId: character.id, adjustmentId: adj.id } },
              },
            }
          : {}),
      };
      if (!enabled) inactive.push(entry);
      else if (isTemp) temporary.push(entry);
      else passive.push(entry);
    }
  }

  return { temporary, passive, ...(inactive.length ? { inactive } : {}) };
}
