import type {SyncedSheetPreferences} from '../host-api';
import type {TidySettingsState} from './types';
import {validatedSettings} from './store';

/** Protocol 117 is deliberately narrower than the local settings registry. */
export const SYNCED_VISUAL_KEYS = [
  'colorScheme','useContextMenu','swapAbilityScoreAndBonus','inlineActivitiesPosition','characterSheetTabOrganization',
  'referenceTooltipCondition','referenceTooltipCreatureType','referenceTooltipFavorite','referenceTooltipSkill',
  'referenceTooltipTool','referenceTooltipMastery','referenceTooltipProperty',
] as const satisfies readonly (keyof SyncedSheetPreferences & keyof TidySettingsState)[];

export function exportVisualPreferences(state:TidySettingsState):SyncedSheetPreferences {
  return Object.fromEntries(SYNCED_VISUAL_KEYS.map(key=>[key,state[key]])) as unknown as SyncedSheetPreferences;
}
/** Reject incomplete or malformed profiles atomically; ignore unknown fields. */
export function importVisualPreferences(value:unknown):SyncedSheetPreferences|undefined {
  if(!value||typeof value!=='object'||Array.isArray(value))return undefined;
  const input=value as Record<string,unknown>;
  if(!SYNCED_VISUAL_KEYS.every(key=>Object.hasOwn(input,key)))return undefined;
  const selected=Object.fromEntries(SYNCED_VISUAL_KEYS.map(key=>[key,input[key]]));
  const validated=validatedSettings(selected);
  if(!SYNCED_VISUAL_KEYS.every(key=>Object.hasOwn(validated,key)))return undefined;
  return validated as SyncedSheetPreferences;
}
