import type { ChoiceOption } from '../applications/ChoiceDialogs';
import { ThemeImportService } from './import-service';
import type { ThemeSettings, WorldThemeSetting, WorldThemesSetting } from './types';
import { validateThemeSettings } from './validation';

/** A bundle can contain duplicate source IDs. Each file entry is an independent choice. */
export function parseSheetThemeChoices(raw: string, filename: string): ChoiceOption<WorldThemeSetting>[] {
  const single=ThemeImportService.parseThemeJson(raw,filename.replace(/\.[^.]+$/,''));
  const themes=single?[single]:ThemeImportService.parseBundleJson(raw);
  return themes.map((theme,index)=>({id:String(index),label:theme.name||'Tema '+(index+1),value:theme}));
}

/** Caller supplies the current campaign/player theme library. */
export function sheetThemePresetChoices(themes: WorldThemesSetting): ChoiceOption<WorldThemeSetting>[] {
  return Object.values(themes).map(theme=>({id:theme.id,label:theme.name||'Tema',value:theme})).sort((a,b)=>a.label.localeCompare(b.label,'pt-BR'));
}

/** Export only explicit sheet overrides; no world defaults, filters or document identity. */
export function makeSheetThemeExport(name: string, draft: Partial<ThemeSettings>, id: string): WorldThemeSetting {
  return {id,name,sort:0,filterMode:'basic',isWorldDefault:false,settings:validateThemeSettings(draft)};
}
