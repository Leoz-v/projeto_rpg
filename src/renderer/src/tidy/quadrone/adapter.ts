import { convertLength, lengthUnitLabel } from '../../store/measurements';
import type { FoundryBridgeAdapter } from './FoundryBridgeAdapter';
import type {
  CharacterSheetView,
  ProjetoRpgDerivedSheet,
  Roller,
  SessionCharacter,
  TableView,
} from './host-api';
import {
  ABILITIES,
  ABILITY_LABEL,
  MAX_EXHAUSTION_LEVEL,
  SKILL_LABEL,
  SKILLS,
  availableHitDice,
  currentHitPoints,
  isTableCondition,
  nameOf,
  senseLabel,
  sizeLabel,
} from './labels';
import type {
  ModifierParts,
  PortraitShape,
  TidyAbilityEntry,
  TidyBiographyStub,
  TidyClassSubtitleEntry,
  TidySheetActions,
  TidySkillEntry,
  TidySpeedSenseEntry,
} from './types';

export function splitModifier(value: number): ModifierParts {
  return {
    sign: value < 0 ? '-' : '+',
    value: String(Math.abs(value)),
  };
}

export const EMPTY_BIO_STUB: TidyBiographyStub = {
  appearance: '',
  biography: '',
  trait: '',
  ideal: '',
  bond: '',
  flaw: '',
  alignment: '',
  gender: '',
  age: '',
  height: '',
  weight: '',
  eyes: '',
  skin: '',
  hair: '',
  faith: '',
};

/** Prefer the character artwork unless Token mode requests the linked map
 * artwork. A character window does not identify a specific placed token, so
 * only use a single distinct image from the current map (or, when not on that
 * map, the visible linked tokens). Never guess between different token images. */
export function resolveCharacterPortrait(view: TableView, characterId: string, shape?: PortraitShape): string | null {
  const character = view.state.characters[characterId];
  if (!character) return null;
  const characterPortrait = character.portrait ? `vtt-asset://${character.portrait}` : null;
  if (shape !== 'token' && characterPortrait !== null) return characterPortrait;

  const linked = Object.values(view.state.tokens).filter(token => token.characterId === characterId);
  if (shape === 'token') {
    const active = linked.filter(token => token.mapId === view.state.activeMapId);
    const images = [...new Set((active.length ? active : linked).flatMap(token => token.image ? [token.image] : []))];
    return images.length === 1 ? `vtt-asset://${images[0]}` : characterPortrait;
  }
  // Retain the legacy fallback for characters without stored artwork.
  const fallback = linked.find(token => token.image)?.image;
  return fallback ? `vtt-asset://${fallback}` : null;
}

export function buildAbilities(sheet: ProjetoRpgDerivedSheet): TidyAbilityEntry[] {
  return ABILITIES.map((key) => {
    const stat = sheet.abilities[key];
    const saveStat = sheet.saves[key];
    return {
      key,
      abbr: ABILITY_LABEL[key].short.toUpperCase(),
      label: ABILITY_LABEL[key].long,
      score: stat.total,
      mod: splitModifier(stat.modifier),
      save: splitModifier(saveStat.total),
      saveProficient: saveStat.proficient,
      stat,
      saveStat,
    };
  });
}

export function buildSkills(sheet: ProjetoRpgDerivedSheet): TidySkillEntry[] {
  return [...SKILLS]
    .sort((a, b) => SKILL_LABEL[a].localeCompare(SKILL_LABEL[b], 'pt-BR'))
    .map((key) => {
      const stat = sheet.skills[key];
      return {
        key,
        label: SKILL_LABEL[key],
        ability: stat.ability,
        abilityAbbr: ABILITY_LABEL[stat.ability].short.toUpperCase(),
        proficiency: stat.proficiency,
        modifier: splitModifier(stat.total),
        passive: stat.passive.total,
        stat,
      };
    });
}

export function buildSpeeds(sheet: ProjetoRpgDerivedSheet): TidySpeedSenseEntry[] {
  const units = lengthUnitLabel();
  const entries: TidySpeedSenseEntry[] = [
    {
      key: 'walk',
      label: 'Deslocamento',
      value: convertLength(sheet.speed.walk.total),
      units,
      stat: sheet.speed.walk,
    },
  ];
  const extras: readonly (readonly ['fly' | 'swim' | 'climb' | 'burrow', string])[] = [
    ['fly', 'Voo'],
    ['swim', 'Natação'],
    ['climb', 'Escalada'],
    ['burrow', 'Escavação'],
  ];
  for (const [k, label] of extras) {
    if (sheet.speed[k].total > 0) {
      entries.push({
        key: k,
        label,
        value: convertLength(sheet.speed[k].total),
        units,
        stat: sheet.speed[k],
      });
    }
  }
  return entries;
}

export function buildSenses(sheet: ProjetoRpgDerivedSheet): TidySpeedSenseEntry[] {
  const units = lengthUnitLabel();
  return sheet.senses.map((s) => ({
    key: s.sense,
    label: senseLabel(s.sense),
    value: convertLength(s.range),
    units,
  }));
}

export function buildSubtitleClasses(
  sheet: ProjetoRpgDerivedSheet,
  names: Record<string, string>,
): TidyClassSubtitleEntry[] {
  return sheet.classes.map((c) => {
    const casting = sheet.spellcasting.classes.find((sc) => sc.classId === c.classId);
    return {
      classId: c.classId,
      name: nameOf(c.classId, names),
      ...(c.subclassId ? { subclassName: nameOf(c.subclassId, names) } : {}),
      levels: c.level,
      ...(casting
        ? {
            spellcasting: {
              ability: ABILITY_LABEL[casting.ability].short.toUpperCase(),
              dc: casting.saveDc.total,
            },
          }
        : {}),
    };
  });
}

export function computeHitDiceSummary(
  sheet: ProjetoRpgDerivedSheet,
  character: SessionCharacter,
): { current: number; max: number; pct: number } {
  const pools = availableHitDice(sheet.hitDice, character.hitDiceSpent);
  const current = pools.reduce((acc, p) => acc + p.available, 0);
  const max = pools.reduce((acc, p) => acc + p.count, 0);
  const pct = max > 0 ? Math.round((current / max) * 100) : 0;
  return { current, max, pct };
}

export function computeHpSummary(
  sheet: ProjetoRpgDerivedSheet,
  character: SessionCharacter,
): { value: number; max: number; temp: number; pct: number } {
  const max = sheet.hpMax.total;
  const value = currentHitPoints(max, character.hp);
  const pct = max > 0 ? Math.max(0, Math.min(100, Math.round((value / max) * 100))) : 0;
  return { value, max, temp: character.hp.temp, pct };
}

export function resolveHeaderMetadata(
  sheetView: CharacterSheetView,
  sheet: ProjetoRpgDerivedSheet,
): { speciesName: string | null; backgroundName: string | null; sizeLabel: string | null } {
  return {
    speciesName: sheet.speciesId ? nameOf(sheet.speciesId, sheetView.names) : null,
    backgroundName: sheet.backgroundId ? nameOf(sheet.backgroundId, sheetView.names) : null,
    sizeLabel: sheet.size ? sizeLabel(sheet.size) : null,
  };
}

/**
 * Default standalone `Roller` backed by `FoundryBridgeAdapter` when a host does not
 * supply a custom `useRoller` hook (e.g. with advantage/target/rider toolbar state).
 */
export function createDefaultRoller(
  characterId: string,
  adapter: FoundryBridgeAdapter,
  onError: (msg: string | null) => void,
): Roller {
  const report = (promise: Promise<string | null>): void => {
    void promise.then((err) => {
      if (err) onError(err);
    }, (error: unknown) => onError(error instanceof Error ? error.message : String(error)));
  };

  return {
    roll: (target) => {
      report(
        adapter.dispatch({
          kind: 'roll.d20',
          data: { characterId, target, visibility: 'public' },
        }),
      );
    },
    rollWithMode: (target, mode) => {
      report(adapter.dispatch({
        kind: 'roll.d20',
        data: { characterId, target, visibility: 'public',
          ...(mode === 'advantage' ? { advantage: true } : mode === 'disadvantage' ? { disadvantage: true } : {}) },
      }));
    },
    attack: (attack) => {
      report(adapter.rollAttack(characterId, attack.instanceId));
    },
    damage: (instanceId, critical) => {
      report(adapter.rollDamage(characterId, instanceId, critical));
    },
  };
}

/**
 * Parses a Tidy 5e delta or absolute numeric input (e.g. "+5", "-8", "24")
 * and translates it into a `projeto_rpg` `hp.change` intent.
 */
function parseDeltaOrAbsolute(raw: string, current: number): { delta: number } | null {
  const trimmed = raw.trim();
  if (!/^[+-]?\d+$/.test(trimmed)) return null;
  if (trimmed.startsWith('+') || trimmed.startsWith('-')) {
    const parsed = Number(trimmed);
    if (!Number.isSafeInteger(parsed)) return null;
    return { delta: parsed };
  }
  const target = Number(trimmed);
  if (!Number.isSafeInteger(target) || target < 0) return null;
  return Number.isSafeInteger(target - current) ? { delta: target - current } : null;
}

export function createTidyActions(params: {
  character: SessionCharacter;
  sheet: ProjetoRpgDerivedSheet;
  adapter: FoundryBridgeAdapter;
  roller: Roller | undefined;
  onError: (msg: string | null) => void;
}): TidySheetActions {
  const { character, sheet, adapter, roller, onError } = params;
  const characterId = character.id;

  const run = async (action: Promise<string | null>): Promise<string | null> => {
    let err: string | null;
    try {
      err = await action;
    } catch (error: unknown) {
      err = error instanceof Error ? error.message : String(error);
    }
    onError(err);
    return err;
  };

  const applyMaxHp = async (rawInput: string): Promise<string | null> => {
    const text = rawInput.trim();
    const target = /^\d+$/.test(text) ? Number(text) : NaN;
    if (!Number.isSafeInteger(target) || target < 1 || target > 100_000) {
      const error = 'Informe um máximo de PV inteiro entre 1 e 100000.';
      onError(error);
      return error;
    }
    return run(adapter.addMaxHpAdjustment(characterId, target - sheet.hpMax.total));
  };

  return {
    rename: async (name) => {
      const trimmed = name.trim();
      if (trimmed === '' || trimmed === character.name) return null;
      return run(adapter.renameCharacter(characterId, trimmed));
    },

    choosePortrait: async () => {
      const picked = await adapter.importAsset();
      if (!picked.ok) {
        onError(picked.error);
        return picked.error;
      }
      if (!picked.asset) return null;
      return run(adapter.setCharacterPortrait(characterId, picked.asset.sha256));
    },

    removePortrait: async () => {
      return run(adapter.setCharacterPortrait(characterId, null));
    },

    remove: async () => {
      return run(adapter.removeCharacter(characterId));
    },

    applyHpValue: async (rawInput) => {
      const current = currentHitPoints(sheet.hpMax.total, character.hp);
      const parsed = parseDeltaOrAbsolute(rawInput, current);
      if (rawInput.trim() === '') return null;
      if (!parsed) {
        const error = 'Informe um número inteiro válido de pontos de vida.';
        onError(error);
        return error;
      }
      if (parsed.delta === 0) return null;
      if (parsed.delta < 0) {
        return run(adapter.changeHitPoints(characterId, 'damage', Math.abs(parsed.delta)));
      }
      return run(adapter.changeHitPoints(characterId, 'healing', parsed.delta));
    },

    applyTempHp: async (rawInput) => {
      const trimmed = rawInput.trim();
      if (trimmed === '') return null;
      const parsed = /^[+-]?\d+$/.test(trimmed) ? Number(trimmed) : NaN;
      const nextTemp = /^[+-]/.test(trimmed) ? Math.max(0, character.hp.temp + parsed) : parsed;
      if (!Number.isSafeInteger(parsed) || !Number.isSafeInteger(nextTemp) || nextTemp < 0) {
        const error = 'Informe um número inteiro válido de pontos de vida temporários.';
        onError(error);
        return error;
      }
      return run(adapter.changeHitPoints(characterId, 'temp', nextTemp));
    },

    applyMaxHp,

    setExhaustion: async (level) => {
      const clamped = Math.max(0, Math.min(MAX_EXHAUSTION_LEVEL, Math.round(level)));
      return run(adapter.setExhaustion(characterId, clamped));
    },

    setHeroicInspiration: async (value) => {
      return run(adapter.setHeroicInspiration(characterId, value));
    },

    toggleCondition: async (condition, active) => {
      if (!isTableCondition(condition)) return null;
      return run(adapter.toggleCondition(characterId, condition, active));
    },

    setDeathSaves: async (successes, failures) => {
      const clampedS = Math.max(0, Math.min(3, successes));
      const clampedF = Math.max(0, Math.min(3, failures));
      return run(
        adapter.setDeathSaves(characterId, {
          successes: clampedS,
          failures: clampedF,
          stable: clampedS >= 3,
          dead: clampedF >= 3,
        }),
      );
    },

    resetDeathSaves: async () => {
      return run(
        adapter.setDeathSaves(characterId, {
          successes: 0,
          failures: 0,
          stable: false,
          dead: false,
        }),
      );
    },

    rollDeathSave: () => {
      if (roller) {
        roller.roll({ kind: 'death_save' });
      } else {
        void run(adapter.rollDeathSave(characterId));
      }
    },

    startRest: async (kind) => {
      return run(adapter.startRest(characterId, kind));
    },

    toggleEquip: async (instanceId, equipped) => {
      return run(adapter.updateInventoryItem(characterId, instanceId, { equipped }));
    },

    toggleAttune: async (instanceId, attuned) => {
      return run(adapter.updateInventoryItem(characterId, instanceId, { attuned }));
    },

    setQuantity: async (instanceId, quantity) => {
      return run(
        adapter.updateInventoryItem(characterId, instanceId, {
          quantity,
        }),
      );
    },

    readItem: async (instanceId) => {
      return run(adapter.readInventoryItem(characterId, instanceId));
    },

    removeItem: async (instanceId) => {
      return run(adapter.removeInventoryItem(characterId, instanceId));
    },

    updateCurrency: async (currency) => {
      return run(adapter.updateCurrency(characterId, currency));
    },

    rollAbility: (ability) => {
      if (roller) {
        roller.roll({ kind: 'ability', ability });
      } else {
        void run(adapter.rollCharacterAbility(characterId, ability));
      }
    },

    rollSave: (ability) => {
      if (roller) {
        roller.roll({ kind: 'save', ability });
      } else {
        void run(adapter.rollSave(characterId, ability));
      }
    },

    rollSkill: (skill) => {
      if (roller) {
        roller.roll({ kind: 'skill', skill });
      } else {
        void run(adapter.rollSkill(characterId, skill));
      }
    },

    rollInitiative: () => {
      if (roller) {
        roller.roll({ kind: 'initiative' });
      } else {
        void run(adapter.rollInitiative(characterId));
      }
    },

    rollConcentration: () => {
      // Concentration save is a Constitution saving throw in 5e.
      if (roller) {
        roller.roll({ kind: 'save', ability: 'con' });
      } else {
        void run(adapter.rollSave(characterId, 'con'));
      }
    },
  };
}
