import type { DerivedSheet } from 'rules-engine';
import { currentHitPoints } from 'rules-engine/hit-points';
import { availableHitDice } from 'rules-engine/rest';
import { ABILITIES, SKILLS } from 'rules-engine/schemas';
import type { CharacterSheetView, TableView } from '../../../../shared/ipc';
import { MAX_EXHAUSTION_LEVEL, type SessionCharacter, TableConditionSchema } from '../../../../shared/protocol';
import { sendIntent } from '../../store/table';
import type { Roller } from '../SheetRolls';
import { ABILITY_LABEL, nameOf, SENSE_LABEL, SIZE_LABEL, SKILL_LABEL } from '../sheet-labels';
import type {
  ModifierParts,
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

/**
 * Resolves a character portrait URL from any linked map token with an imageHash.
 * TODO(projeto_rpg): Add a dedicated `portraitHash` field to SessionCharacter so
 * characters without a placed token can also store a custom portrait.
 */
export function resolveCharacterPortrait(view: TableView, characterId: string): string | null {
  for (const token of Object.values(view.state.tokens)) {
    if (token.characterId === characterId && token.image) {
      return `vtt-asset://${token.image}`;
    }
  }
  return null;
}

export function buildAbilities(sheet: DerivedSheet): TidyAbilityEntry[] {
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

export function buildSkills(sheet: DerivedSheet): TidySkillEntry[] {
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

export function buildSpeeds(sheet: DerivedSheet): TidySpeedSenseEntry[] {
  const entries: TidySpeedSenseEntry[] = [
    {
      key: 'walk',
      label: 'Deslocamento',
      value: sheet.speed.walk.total,
      units: 'ft',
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
        value: sheet.speed[k].total,
        units: 'ft',
        stat: sheet.speed[k],
      });
    }
  }
  return entries;
}

export function buildSenses(sheet: DerivedSheet): TidySpeedSenseEntry[] {
  return sheet.senses.map((s) => ({
    key: s.sense,
    label: SENSE_LABEL[s.sense],
    value: s.range,
    units: 'ft',
  }));
}

export function buildSubtitleClasses(
  sheet: DerivedSheet,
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
  sheet: DerivedSheet,
  character: SessionCharacter,
): { current: number; max: number; pct: number } {
  const pools = availableHitDice(sheet.hitDice, character.hitDiceSpent);
  const current = pools.reduce((acc, p) => acc + p.available, 0);
  const max = pools.reduce((acc, p) => acc + p.count, 0);
  const pct = max > 0 ? Math.round((current / max) * 100) : 0;
  return { current, max, pct };
}

export function computeHpSummary(
  sheet: DerivedSheet,
  character: SessionCharacter,
): { value: number; max: number; temp: number; pct: number } {
  const max = sheet.hpMax.total;
  const value = currentHitPoints(max, character.hp);
  const pct = max > 0 ? Math.max(0, Math.min(100, Math.round((value / max) * 100))) : 0;
  return { value, max, temp: character.hp.temp, pct };
}

export function resolveHeaderMetadata(
  sheetView: CharacterSheetView,
  sheet: DerivedSheet,
): { speciesName: string | null; backgroundName: string | null; sizeLabel: string | null } {
  return {
    speciesName: sheet.speciesId ? nameOf(sheet.speciesId, sheetView.names) : null,
    backgroundName: sheet.backgroundId ? nameOf(sheet.backgroundId, sheetView.names) : null,
    sizeLabel: sheet.size ? SIZE_LABEL[sheet.size] : null,
  };
}

/**
 * Parses a Tidy 5e delta or absolute numeric input (e.g. "+5", "-8", "24")
 * and translates it into a `projeto_rpg` `hp.change` intent.
 */
function parseDeltaOrAbsolute(raw: string, current: number): { delta: number } | null {
  const trimmed = raw.trim();
  if (trimmed === '') return null;
  if (trimmed.startsWith('+') || trimmed.startsWith('-')) {
    const parsed = Number.parseInt(trimmed, 10);
    if (!Number.isFinite(parsed)) return null;
    return { delta: parsed };
  }
  const target = Number.parseInt(trimmed, 10);
  if (!Number.isFinite(target) || target < 0) return null;
  return { delta: target - current };
}

export function createTidyActions(params: {
  character: SessionCharacter;
  sheet: DerivedSheet;
  roller: Roller | undefined;
  onError: (msg: string | null) => void;
}): TidySheetActions {
  const { character, sheet, roller, onError } = params;
  const characterId = character.id;
  const target = { characterId };

  const dispatch = async (intent: Parameters<typeof sendIntent>[0]): Promise<string | null> => {
    const err = await sendIntent(intent);
    onError(err);
    return err;
  };

  return {
    rename: async (name) => {
      const trimmed = name.trim();
      if (trimmed === '' || trimmed === character.name) return null;
      return dispatch({ kind: 'character.update', data: { characterId, name: trimmed } });
    },

    remove: async () => {
      return dispatch({ kind: 'character.remove', data: { characterId } });
    },

    applyHpValue: async (rawInput) => {
      const current = currentHitPoints(sheet.hpMax.total, character.hp);
      const parsed = parseDeltaOrAbsolute(rawInput, current);
      if (!parsed || parsed.delta === 0) return null;
      if (parsed.delta < 0) {
        return dispatch({
          kind: 'hp.change',
          data: { target, change: { kind: 'damage', amount: Math.abs(parsed.delta) } },
        });
      }
      return dispatch({
        kind: 'hp.change',
        data: { target, change: { kind: 'healing', amount: parsed.delta } },
      });
    },

    applyTempHp: async (rawInput) => {
      const trimmed = rawInput.trim();
      if (trimmed === '') return null;
      let nextTemp: number;
      if (trimmed.startsWith('+') || trimmed.startsWith('-')) {
        const delta = Number.parseInt(trimmed, 10);
        if (!Number.isFinite(delta)) return null;
        nextTemp = Math.max(0, character.hp.temp + delta);
      } else {
        const parsed = Number.parseInt(trimmed, 10);
        if (!Number.isFinite(parsed) || parsed < 0) return null;
        nextTemp = parsed;
      }
      return dispatch({
        kind: 'hp.change',
        data: { target, change: { kind: 'temp', amount: nextTemp } },
      });
    },

    applyTempMaxStub: () => {
      // TODO(projeto_rpg): Add tempmax HP override intent or adjustment helper.
      const msg = 'Ajuste de PV máximo temporário (Temp Max) ainda não suportado pelo protocolo; use Ajustes do Mestre.';
      onError(msg);
      return Promise.resolve(msg);
    },

    setExhaustion: async (level) => {
      const clamped = Math.max(0, Math.min(MAX_EXHAUSTION_LEVEL, Math.round(level)));
      return dispatch({ kind: 'exhaustion.set', data: { target, level: clamped } });
    },

    toggleCondition: async (condition, active) => {
      const parsed = TableConditionSchema.safeParse(condition);
      if (!parsed.success) return null;
      if (active) {
        return dispatch({ kind: 'condition.remove', data: { target, condition: parsed.data } });
      }
      return dispatch({ kind: 'condition.add', data: { target, condition: parsed.data } });
    },

    setDeathSaves: async (successes, failures) => {
      const clampedS = Math.max(0, Math.min(3, successes));
      const clampedF = Math.max(0, Math.min(3, failures));
      return dispatch({
        kind: 'death.set',
        data: {
          characterId,
          deathSaves: {
            successes: clampedS,
            failures: clampedF,
            stable: clampedS >= 3,
            dead: clampedF >= 3,
          },
        },
      });
    },

    resetDeathSaves: async () => {
      return dispatch({
        kind: 'death.set',
        data: {
          characterId,
          deathSaves: { successes: 0, failures: 0, stable: false, dead: false },
        },
      });
    },

    rollDeathSave: () => {
      roller?.roll({ kind: 'death_save' });
    },

    startRest: async (kind) => {
      return dispatch({ kind: 'rest.start', data: { kind, characterIds: [characterId] } });
    },

    toggleEquip: async (instanceId, equipped) => {
      return dispatch({ kind: 'inventory.update', data: { characterId, instanceId, equipped } });
    },

    toggleAttune: async (instanceId, attuned) => {
      return dispatch({ kind: 'inventory.update', data: { characterId, instanceId, attuned } });
    },

    setQuantity: async (instanceId, quantity) => {
      return dispatch({
        kind: 'inventory.update',
        data: { characterId, instanceId, quantity: Math.max(1, Math.floor(quantity)) },
      });
    },

    removeItem: async (instanceId) => {
      return dispatch({ kind: 'inventory.remove', data: { characterId, instanceId } });
    },

    updateCurrency: async (currency) => {
      return dispatch({ kind: 'inventory.currency', data: { characterId, currency } });
    },

    rollAbility: (ability) => {
      // TODO(projeto_rpg): Add `kind: 'ability'` to SheetRollTarget so raw ability checks
      // get native advantage/disadvantage/exhaustion rules from the Host rules-engine.
      const mod = sheet.abilities[ability].modifier;
      const formula = mod === 0 ? '1d20' : mod > 0 ? `1d20+${mod}` : `1d20${mod}`;
      void dispatch({
        kind: 'dice.roll',
        data: { formula, label: `${character.name} · ${ABILITY_LABEL[ability].long}`, visibility: 'public' },
      });
    },

    rollSave: (ability) => {
      roller?.roll({ kind: 'save', ability });
    },

    rollSkill: (skill) => {
      roller?.roll({ kind: 'skill', skill });
    },

    rollInitiative: () => {
      roller?.roll({ kind: 'initiative' });
    },

    rollConcentration: () => {
      // Concentration save is a Constitution saving throw in 5e.
      roller?.roll({ kind: 'save', ability: 'con' });
    },
  };
}
