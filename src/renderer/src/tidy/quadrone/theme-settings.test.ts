import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_TIDY_SETTINGS, TidySettingsStore } from './settings/store';
import {
  THEME_CLASS_DARK,
  deriveDarkerAccent,
  getColorWithContrast,
  getForegroundAtContrast,
} from './theme/color-functions';
import { TidyThemeEngine } from './theme/engine';
import { ThemeImportService } from './theme/import-service';
import { ThemeStylesProvider } from './theme/styles-provider';

describe('Theme 3.0 engine (1-to-1 port)', () => {
  it('computes APCA contrast and derives OKLCH darker accent colors', () => {
    const contrast = getColorWithContrast('rgb(116, 27, 43)');
    expect(contrast.themeClass).toBe(THEME_CLASS_DARK);
    expect(contrast.passesContrast).toBe(true);

    const darker = deriveDarkerAccent('#741b2b');
    expect(darker.startsWith('rgb(')).toBe(true);

    const fg = getForegroundAtContrast('#741b2b', '#ffffff', 'body');
    expect(fg.startsWith('rgb(')).toBe(true);
  });

  it('retains all five upstream portrait shapes, including uncropped full artwork', () => {
    expect(TidyThemeEngine.getActorPortraitShapes()).toEqual(['round', 'transparent', 'square', 'full', 'token']);
    const parsed = ThemeImportService.parseThemeJson(
      JSON.stringify({ version: 3, id: 'full-art', settings: { portraitShape: 'full' } }),
      'Full artwork',
    );
    expect(parsed?.settings.portraitShape).toBe('full');
  });

  it('generates full CSS variable declarations for accent, header, rarity, and spellcasting', () => {
    const settings = TidyThemeEngine.getDefaultThemeSettings({
      accentColor: '#3a747e',
      headerBackgroundColor: '#1b2838',
      rarityColors: { legendary: '#ff8000' },
      spellPreparationMethodColors: { pact: '#a335ee' },
    });
    const decls = ThemeStylesProvider.create(settings, {
      doc: { id: 'pc-1', documentName: 'Actor', type: 'character' },
    });

    expect(decls.some((d) => d.selector === '.tidy5e-sheet[data-tidy-sheet-id="pc-1"]:not([data-tidy-theme-scope])')).toBe(true);
    const props = decls.flatMap((d) => d.ruleset.map((r) => r.property));
    expect(props).toContain('--t5e-theme-color-default');
    expect(props).toContain('--t5e-theme-color-foreground');
    expect(props).toContain('--t5e-theme-color-header');
    expect(props).toContain('--t5e-color-rarity-legendary');
    expect(props).toContain('--t5e-color-spellcasting-pact');
  });

  it('imports v1, v2, v3, and bundle .tidy5e-theme payloads cleanly', () => {
    const v1 = ThemeImportService.parseThemeJson(
      JSON.stringify({ version: 1, variables: { '--t5e-primary-accent-color': 'rgba(58, 116, 126, 1)' } }),
      'Kiligir',
    );
    expect(v1?.name).toBe('Kiligir');
    expect(v1?.settings.accentColor).toBe('rgba(58, 116, 126, 1)');

    const v3Json = ThemeImportService.serializeTheme({
      id: 'dark-gold',
      name: 'Dark Gold',
      isWorldDefault: true,
      sort: 0,
      filterMode: 'basic',
      settings: { accentColor: '#9f9275' },
    });
    const parsedV3 = ThemeImportService.parseThemeJson(v3Json);
    expect(parsedV3?.id).toBe('dark-gold');
    expect(parsedV3?.settings.accentColor).toBe('#9f9275');

    const bundleJson = ThemeImportService.serializeBundle(parsedV3 ? [parsedV3] : []);
    expect(ThemeImportService.parseBundleJson(bundleJson)).toHaveLength(1);
  });
});

describe('TidySettingsStore (1-to-1 port)', () => {
  it('persists, notifies subscribers, and resets cleanly', () => {
    const backing = new Map<string, string>();
    const storage = {
      getItem: (k: string) => backing.get(k) ?? null,
      setItem: (k: string, v: string) => {
        backing.set(k, v);
      },
    };
    const store = new TidySettingsStore(storage);
    let notifications = 0;
    const unsub = store.subscribe(() => {
      notifications += 1;
    });

    expect(store.get('useContextMenu')).toBe(DEFAULT_TIDY_SETTINGS.useContextMenu);
    store.set('swapAbilityScoreAndBonus', true);
    expect(store.get('swapAbilityScoreAndBonus')).toBe(true);
    expect(notifications).toBe(1);

    const reloaded = new TidySettingsStore(storage);
    expect(reloaded.get('swapAbilityScoreAndBonus')).toBe(true);

    store.reset();
    expect(store.get('swapAbilityScoreAndBonus')).toBe(false);
    unsub();
  });
});

describe('persisted data validation', () => {
  it('ignores invalid settings and unknown keys while preserving valid fields', () => {
    const storage = {
      getItem: () => JSON.stringify({
        useContextMenu: 'false',
        swapAbilityScoreAndBonus: true,
        colorScheme: 'invalid',
        defaultCharacterSheetTabs: [null],
        sectionExpansionState: { pc: { attacks: 'false' } },
        extra: 'unexpected',
      }),
      setItem: () => {},
    };
    const store = new TidySettingsStore(storage);
    expect(store.get('useContextMenu')).toBe(DEFAULT_TIDY_SETTINGS.useContextMenu);
    expect(store.get('swapAbilityScoreAndBonus')).toBe(true);
    expect(store.get('colorScheme')).toBe(DEFAULT_TIDY_SETTINGS.colorScheme);
    expect(store.get('defaultCharacterSheetTabs')).toEqual(DEFAULT_TIDY_SETTINGS.defaultCharacterSheetTabs);
    expect(store.get('sectionExpansionState')).toEqual({});
    expect(store.getSnapshot()).not.toHaveProperty('extra');
  });

  it('filters invalid theme fields and skips malformed bundle entries', () => {
    const themes = ThemeImportService.parseBundleJson(JSON.stringify([
      null,
      { version: 99 },
      { version: 3, id: 'valid', settings: {
        accentColor: '#123456',
        useBasicTheme: 'yes',
        headerColor: 'red; } body { color: blue',
        portraitShape: 'invalid',
        rarityColors: { common: '#abcdef', 'bad;key': '#fff', rare: 2 },
      } },
    ]));
    expect(themes).toHaveLength(1);
    expect(themes[0]?.settings).toEqual({
      accentColor: '#123456',
      rarityColors: { common: '#abcdef' },
    });
  });
});

describe('campaign-scoped themes', () => {
  it('isolates world and sheet settings and CSS selectors', () => {
    const backing = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => backing.get(key) ?? null,
      setItem: (key: string, value: string) => { backing.set(key, value); },
      removeItem: (key: string) => { backing.delete(key); },
    });
    try {
      const engine = new TidyThemeEngine();
      const a = { campaignId: 'a', playerId: 'p' };
      const b = { campaignId: 'b', playerId: 'p' };
      const c = { campaignId: 'a', playerId: 'q' };
      engine.saveWorldThemes({
        default: { id: 'default', name: 'Default', isWorldDefault: true, sort: 0, filterMode: 'basic', settings: { accentColor: '#112233' } },
      }, a);
      engine.saveSheetThemeSettings({ id: 'pc', scope: a }, { accentColor: '#445566' });
      expect(engine.getSheetThemeSettings({ doc: { id: 'other', scope: a } }).accentColor).toBe('#112233');
      expect(engine.getSheetThemeSettings({ doc: { id: 'pc', scope: a } }).accentColor).toBe('#445566');
      expect(engine.getRawSheetThemeSettings('pc', b)).toEqual({});
      expect(engine.getRawSheetThemeSettings('pc', c)).toEqual({});
      expect(engine.getWorldThemes(b)).toEqual({});
      const settings = TidyThemeEngine.getDefaultThemeSettings();
      const selectorA = ThemeStylesProvider.create(settings, { doc: { id: 'pc', scope: a } })[0]?.selector;
      const selectorB = ThemeStylesProvider.create(settings, { doc: { id: 'pc', scope: b } })[0]?.selector;
      expect(selectorA).toContain('data-tidy-theme-scope');
      expect(selectorA).not.toBe(selectorB);
      engine.clearSheetThemeSettings({ id: 'pc', scope: a });
      expect(engine.getRawSheetThemeSettings('pc', a)).toEqual({});
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('embedded appearance resolution',()=>{
  it('inherits the resolved parent palette only when enabled and keeps child overrides',()=>{
    const values=new Map<string,string>();
    vi.stubGlobal('localStorage',{getItem:(key:string)=>values.get(key)??null,setItem:(key:string,value:string)=>values.set(key,value),removeItem:(key:string)=>values.delete(key)});
    try{
      const engine=new TidyThemeEngine(),scope={campaignId:'campaign',playerId:'player'};
      engine.saveWorldThemes({
        actor:{id:'actor',name:'Actor',isWorldDefault:false,sort:0,filterMode:'basic',documentNames:['Actor'],types:['character'],settings:{accentColor:'#112233',rarityColors:{rare:'#223344'}}},
        item:{id:'item',name:'Item',isWorldDefault:false,sort:1,filterMode:'basic',documentNames:['Item'],types:['weapon'],settings:{accentColor:'#445566'}},
      },scope);
      engine.saveSheetThemeSettings({id:'pc',scope},{headerColor:'#123456'});
      engine.saveSheetThemeSettings({id:'sword',scope},{rarityColors:{rare:'#abcdef'}});
      const doc={id:'sword',documentName:'Item',type:'weapon',scope,parent:{id:'pc',documentName:'Actor',type:'character'}};
      const inherited=engine.getSheetThemeSettings({doc});
      expect(inherited.accentColor).toBe('#112233');
      expect(inherited.headerColor).toBe('#123456');
      expect(inherited.rarityColors.rare).toBe('#abcdef');
      expect(engine.getSheetThemeSettings({doc,inheritEmbedded:false}).accentColor).toBe('#445566');
      expect(engine.getSheetThemeSettings({doc:{...doc,parent:{id:'sword',documentName:'Actor',type:'character'}}}).accentColor).toBe('#445566');
      expect(engine.getSheetThemeSettings({doc:{...doc,scope:{...scope,playerId:'other'}}}).headerColor).toBe('');
    }finally{vi.unstubAllGlobals();}
  });
  it('isolates rendered instance selectors and releases only their declarations',()=>{
    const engine=new TidyThemeEngine(),scope={campaignId:'c',playerId:'p'};
    const doc={id:'same',scope,sheetElementId:'render-one'};
    const other={...doc,sheetElementId:'render-two'};
    engine.applySheetTheme({doc,settingsOverride:{accentColor:'#123456'}});
    engine.applySheetTheme({doc:other,settingsOverride:{accentColor:'#654321'}});
    expect(engine.buildCssText()).toContain('render-one');
    expect(engine.buildCssText()).toContain('render-two');
    engine.releaseSheetElement(doc);
    expect(engine.buildCssText()).not.toContain('render-one');
    expect(engine.buildCssText()).toContain('render-two');
  });
});
