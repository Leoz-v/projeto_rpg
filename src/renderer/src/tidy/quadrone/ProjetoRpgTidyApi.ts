import { useSyncExternalStore } from 'react';
import type { ProjetoRpgOnExtensionVisible } from './extensions/extension-lifetime';
import type { ProjetoRpgSectionCommand, RegisteredSectionCommand } from './extensions/section-commands';
import type { ProjetoRpgRowCommand, RegisteredRowCommand } from './extensions/row-commands';
import ApiConstants from '../api/ApiConstants';
import { CONSTANTS } from '../constants';
import { FoundryBridgeAdapter } from './FoundryBridgeAdapter';
import {
  type CharacterSheetView,
  type IpcResult,
  type MonsterBlockView,
  type ProjetoRpgHostBridge,
  type ProjetoRpgIntent,
  createWindowVttBridge,
  callHost,
} from './host-api';
import { tidySettingsStore } from './settings/store';
import { tidyThemeEngine } from './theme/engine';

let nextExtensionLifetimeKey = 0;

interface ExtensionViewLifetime {
  /** Start a visibility-scoped effect. Return a cleanup or use the abort signal. */
  onVisible?: ProjetoRpgOnExtensionVisible;
  /** Assigned by the API to each registration. */
  readonly lifetimeKey?: number;
}

export interface ProjetoRpgTabDefinition extends ExtensionViewLifetime {
  id: string;
  title: string;
  iconClass?: string;
  /** Optional count of visible entries; zero or unavailable counts are omitted. */
  itemCount?: (context: unknown) => number;
  enabled?: (context: unknown) => boolean;
  /** Optional custom render callback (React node or HTML string) for host extensions. */
  render?: (context: unknown) => unknown;
}

export interface ProjetoRpgContentDefinition extends ExtensionViewLifetime {
  id: string;
  injectParams: {
    selector: string;
    position?: 'beforebegin' | 'afterbegin' | 'beforeend' | 'afterend';
  };
  enabled?: (context: unknown) => boolean;
  render?: (context: unknown) => unknown;
}

export interface ProjetoRpgHeaderControl {
  id: string;
  label: string;
  icon: string;
  visible?: (context: unknown) => boolean;
  onClick: (context: unknown) => void;
}

export interface ProjetoRpgSheetConfig {
  defaultTheme: 'theme-dark' | 'theme-light';
  defaultPortraitShape: 'round' | 'square' | 'transparent' | 'full' | 'token';
  showExhaustionBar: boolean;
  showDeathSavesToggle: boolean;
  /** Default sheet override flags keyed by sheet type (`character`, `npc`, `item`). */
  defaultSheets: Record<string, boolean>;
}

type ReadyListener = (api: ProjetoRpgTidyApi) => void;

/**
 * `projeto_rpg` adaptation of `Tidy5eSheetsApi`
 * (https://kgar.github.io/foundry-vtt-tidy-5e-sheets/classes/Tidy5eSheetsApi.html).
 *
 * Replaces Foundry VTT globals (`Hooks`, `game.modules`, `DocumentSheetConfig`,
 * Handlebars/jQuery content injection) with a standalone TypeScript API wired to
 * `projeto_rpg`'s `window.vtt` IPC bridge (`ProjetoRpgHostBridge`).
 *
 * Methods that depend on Foundry-only concepts (e.g., Handlebars templates, Foundry
 * Compendium packs, Foundry ActiveEffect sheets) are explicitly marked `TODO`/`STUB`.
 */
export class ProjetoRpgTidyApi {
  private static _instance: ProjetoRpgTidyApi | undefined;

  readonly constants = ApiConstants;
  readonly adapter: FoundryBridgeAdapter;
  readonly theme = tidyThemeEngine;
  readonly settings = tidySettingsStore;

  readonly config: ProjetoRpgSheetConfig = {
    defaultTheme: 'theme-dark',
    defaultPortraitShape: 'transparent',
    showExhaustionBar: true,
    showDeathSavesToggle: true,
    defaultSheets: {
      character: true,
      npc: true,
      item: true,
      container: true,
      group: true,
      encounter: true,
      vehicle: true,
      faction: true,
    },
  };

  private readonly characterTabs: ProjetoRpgTabDefinition[] = [];
  private readonly npcTabs: ProjetoRpgTabDefinition[] = [];
  private readonly itemTabs: ProjetoRpgTabDefinition[] = [];
  private readonly containerTabs: ProjetoRpgTabDefinition[] = [];
  private readonly groupTabs: ProjetoRpgTabDefinition[] = [];
  private readonly encounterTabs: ProjetoRpgTabDefinition[] = [];
  private readonly vehicleTabs: ProjetoRpgTabDefinition[] = [];
  private readonly factionTabs: ProjetoRpgTabDefinition[] = [];
  private readonly characterContent: ProjetoRpgContentDefinition[] = [];
  private readonly headerControls: ProjetoRpgHeaderControl[] = [];
  private readonly sectionCommands: RegisteredSectionCommand[] = [];
  private readonly rowCommands: RegisteredRowCommand[] = [];
  private readonly readyListeners = new Set<ReadyListener>();
  private readonly extensionListeners = new Set<() => void>();
  private extensionRevision = 0;
  private initialized = false;

  private constructor(bridge: ProjetoRpgHostBridge = createWindowVttBridge()) {
    this.adapter = new FoundryBridgeAdapter(bridge);
  }

  /** Returns the singleton `ProjetoRpgTidyApi` instance (analogous to `Tidy5eSheetsApi._getApi()`). */
  static getInstance(): ProjetoRpgTidyApi {
    ProjetoRpgTidyApi._instance ??= new ProjetoRpgTidyApi();
    return ProjetoRpgTidyApi._instance;
  }

  /** Create an independent API instance for a separate host or test. */
  static create(bridge: ProjetoRpgHostBridge = createWindowVttBridge()): ProjetoRpgTidyApi {
    return new ProjetoRpgTidyApi(bridge);
  }

  /** Replaces the underlying `projeto_rpg` IPC host bridge (useful for tests or custom hosts). */
  setHostBridge(bridge: ProjetoRpgHostBridge): void {
    this.adapter.setHostBridge(bridge);
  }

  getHostBridge(): ProjetoRpgHostBridge {
    return this.adapter.getHostBridge();
  }

  /** Marks the API ready and notifies subscribers (replaces `Hooks.callAll('tidy5e-sheet.ready', api)`). */
  markReady(): void {
    if (this.initialized) return;
    this.initialized = true;
    const listeners = [...this.readyListeners];
    this.readyListeners.clear();
    const errors: unknown[] = [];
    for (const listener of listeners) {
      try {
        listener(this);
      } catch (error) {
        errors.push(error);
      }
    }
    if (errors.length) throw new AggregateError(errors, 'Tidy API readiness listener failed');
  }

  /** Subscribes to API readiness (replaces `Hooks.once('tidy5e-sheet.ready', fn)`). */
  onReady(listener: ReadyListener): () => void {
    if (this.initialized) {
      listener(this);
      return () => {};
    }
    this.readyListeners.add(listener);
    return () => {
      this.readyListeners.delete(listener);
    };
  }

  // --- Core Tidy5eSheetsApi surface ---

  getSheetPartSelector(sheetPart: string): string {
    return `[${CONSTANTS.SHEET_PART_ATTRIBUTE}="${sheetPart}"]`;
  }

  isTidy5eCharacterSheet(app: unknown): boolean {
    return (
      typeof app === 'object' &&
      app !== null &&
      'sheetKind' in app &&
      (app as { sheetKind?: string }).sheetKind === 'character'
    );
  }

  isTidy5eNpcSheet(app: unknown): boolean {
    return (
      typeof app === 'object' &&
      app !== null &&
      'sheetKind' in app &&
      (app as { sheetKind?: string }).sheetKind === 'npc'
    );
  }

  isTidy5eItemSheet(app: unknown): boolean {
    return (
      typeof app === 'object' &&
      app !== null &&
      'sheetKind' in app &&
      (app as { sheetKind?: string }).sheetKind === 'item'
    );
  }

  isTidy5eContainerSheet(app: unknown): boolean {
    return (
      typeof app === 'object' &&
      app !== null &&
      'sheetKind' in app &&
      (app as { sheetKind?: string }).sheetKind === 'container'
    );
  }

  isTidy5eGroupSheet(app: unknown): boolean {
    return (
      typeof app === 'object' &&
      app !== null &&
      'sheetKind' in app &&
      (app as { sheetKind?: string }).sheetKind === 'group'
    );
  }

  isTidy5eEncounterSheet(app: unknown): boolean {
    return (
      typeof app === 'object' &&
      app !== null &&
      'sheetKind' in app &&
      (app as { sheetKind?: string }).sheetKind === 'encounter'
    );
  }

  isTidy5eVehicleSheet(app: unknown): boolean {
    return (
      typeof app === 'object' &&
      app !== null &&
      'sheetKind' in app &&
      (app as { sheetKind?: string }).sheetKind === 'vehicle'
    );
  }

  isTidy5eFactionSheet(app: unknown): boolean {
    return (
      typeof app === 'object' &&
      app !== null &&
      'sheetKind' in app &&
      (app as { sheetKind?: string }).sheetKind === 'faction'
    );
  }

  /** Subscribe to live extension registration and disposal for this API instance. */
  readonly subscribeExtensions = (listener: () => void): (() => void) => {
    this.extensionListeners.add(listener);
    return () => { this.extensionListeners.delete(listener); };
  };

  readonly getExtensionRevision = (): number => this.extensionRevision;

  private notifyExtensionChange(): void {
    this.extensionRevision++;
    for (const listener of [...this.extensionListeners]) {
      if (!this.extensionListeners.has(listener)) continue;
      try {
        listener();
      } catch (error) {
        console.error('Tidy extension registry listener failed:', error);
      }
    }
  }

  private registerExtension<T extends { id: string }>(registry: T[], entry: T): () => void {
    if (!entry.id.trim() || registry.some(current => current.id === entry.id)) return () => {};
    registry.push(entry);
    this.notifyExtensionChange();
    return () => {
      // Use the exact registration, not its ID: stale cleanup cannot remove a replacement.
      const index = registry.indexOf(entry);
      if (index < 0) return;
      registry.splice(index, 1);
      this.notifyExtensionChange();
    };
  }

  registerCharacterTab(tab: ProjetoRpgTabDefinition): () => void {
    return this.registerExtension(this.characterTabs, { ...tab, lifetimeKey: ++nextExtensionLifetimeKey });
  }

  getRegisteredCharacterTabs(): readonly ProjetoRpgTabDefinition[] {
    return this.characterTabs.map((entry) => ({ ...entry }));
  }

  registerCharacterContent(content: ProjetoRpgContentDefinition): () => void {
    return this.registerExtension(this.characterContent, { ...content, injectParams: { ...content.injectParams }, lifetimeKey: ++nextExtensionLifetimeKey });
  }

  getRegisteredCharacterContent(): readonly ProjetoRpgContentDefinition[] {
    return this.characterContent.map((entry) => ({ ...entry, injectParams: { ...entry.injectParams } }));
  }

  registerNpcTab(tab: ProjetoRpgTabDefinition): () => void {
    return this.registerExtension(this.npcTabs, { ...tab, lifetimeKey: ++nextExtensionLifetimeKey });
  }

  getRegisteredNpcTabs(): readonly ProjetoRpgTabDefinition[] {
    return this.npcTabs.map((entry) => ({ ...entry }));
  }

  registerItemTab(tab: ProjetoRpgTabDefinition): () => void {
    return this.registerExtension(this.itemTabs, { ...tab, lifetimeKey: ++nextExtensionLifetimeKey });
  }

  getRegisteredItemTabs(): readonly ProjetoRpgTabDefinition[] {
    return this.itemTabs.map((entry) => ({ ...entry }));
  }

  registerContainerTab(tab: ProjetoRpgTabDefinition): () => void {
    return this.registerExtension(this.containerTabs, { ...tab, lifetimeKey: ++nextExtensionLifetimeKey });
  }

  getRegisteredContainerTabs(): readonly ProjetoRpgTabDefinition[] {
    return this.containerTabs.map((entry) => ({ ...entry }));
  }

  registerGroupTab(tab: ProjetoRpgTabDefinition): () => void {
    return this.registerExtension(this.groupTabs, { ...tab, lifetimeKey: ++nextExtensionLifetimeKey });
  }

  getRegisteredGroupTabs(): readonly ProjetoRpgTabDefinition[] {
    return this.groupTabs.map((entry) => ({ ...entry }));
  }

  registerEncounterTab(tab: ProjetoRpgTabDefinition): () => void {
    return this.registerExtension(this.encounterTabs, { ...tab, lifetimeKey: ++nextExtensionLifetimeKey });
  }

  getRegisteredEncounterTabs(): readonly ProjetoRpgTabDefinition[] {
    return this.encounterTabs.map((entry) => ({ ...entry }));
  }

  registerVehicleTab(tab: ProjetoRpgTabDefinition): () => void {
    return this.registerExtension(this.vehicleTabs, { ...tab, lifetimeKey: ++nextExtensionLifetimeKey });
  }

  getRegisteredVehicleTabs(): readonly ProjetoRpgTabDefinition[] {
    return this.vehicleTabs.map((entry) => ({ ...entry }));
  }

  registerFactionTab(tab: ProjetoRpgTabDefinition): () => void {
    return this.registerExtension(this.factionTabs, { ...tab, lifetimeKey: ++nextExtensionLifetimeKey });
  }

  getRegisteredFactionTabs(): readonly ProjetoRpgTabDefinition[] {
    return this.factionTabs.map((entry) => ({ ...entry }));
  }

  registerHeaderControl(control: ProjetoRpgHeaderControl): () => void {
    return this.registerExtension(this.headerControls, { ...control });
  }

  getRegisteredHeaderControls(): readonly ProjetoRpgHeaderControl[] {
    return this.headerControls.map((entry) => ({ ...entry }));
  }

  /** Append a trusted section menu command without replacing native labels or actions. */
  registerSectionCommand(command: ProjetoRpgSectionCommand): () => void {
    if (!command.label.trim()) return () => {};
    return this.registerExtension(this.sectionCommands, { ...command, registration: Symbol(command.id) });
  }

  getRegisteredSectionCommands(): readonly RegisteredSectionCommand[] {
    return this.sectionCommands.map(entry => ({ ...entry }));
  }

  /** Append a trusted inventory/spell command to the menu or action column. */
  registerRowCommand(command: ProjetoRpgRowCommand): () => void {
    if (!command.label.trim() || !['inventory', 'spell'].includes(command.rowKind) ||
        (command.placement !== undefined && !['menu', 'inline'].includes(command.placement))) return () => {};
    return this.registerExtension(this.rowCommands, { ...command, registration: Symbol(command.id) });
  }

  getRegisteredRowCommands(): readonly RegisteredRowCommand[] {
    return this.rowCommands.map(entry => ({ ...entry }));
  }

  /**
   * Toggles whether a sheet type uses the Tidy 5e Quadrone sheet by default.
   * Replaces Foundry's `DocumentSheetConfig.updateDefaultSheets`.
   */
  useDefaultSheet(
    sheetType: 'character' | 'npc' | 'item' | 'container' | 'group' | 'encounter' | 'vehicle' | 'faction',
    enabled = true,
  ): void {
    this.config.defaultSheets[sheetType] = enabled;
  }

  // --- projeto_rpg Host IPC Shortcuts ---

  loadCharacterSheet(characterId: string): Promise<IpcResult<CharacterSheetView>> {
    return callHost(() => this.adapter.getHostBridge().characterSheet(characterId));
  }

  loadMonsterBlock(monsterId: string): Promise<IpcResult<MonsterBlockView | null>> {
    const bridge = this.adapter.getHostBridge();
    if (!bridge.monsterBlock) {
      return Promise.resolve({
        ok: false,
        error: { code: 'NO_HOST', message: 'Host bridge does not implement monsterBlock()' },
      });
    }
    return callHost(() => bridge.monsterBlock!(monsterId));
  }

  dispatchIntent(intent: ProjetoRpgIntent): Promise<string | null> {
    return this.adapter.dispatch(intent);
  }

  // --- Foundry-only Tidy5eSheetsApi methods (explicit STUBs) ---

  /**
   * STUB: Handlebars tabs are Foundry VTT-specific.
   * Use `registerCharacterTab` (or `registerNpcTab`, `registerItemTab`, etc.) with a React render callback.
   */
  /** @deprecated Register a React tab instead. */
  registerHandlebarsTabStub(tabId: string): void {
    console.warn('Handlebars não é suportado; registre uma aba React:', tabId);
  }

  /** @deprecated Use `registerGroupTab` instead. */
  registerGroupTabStub(tab: ProjetoRpgTabDefinition): void {
    this.registerGroupTab(tab);
  }
}

export const tidy5eProjetoRpgApi = ProjetoRpgTidyApi.getInstance();

/** Keep mounted sheets and settings in sync with registrations on their own API. */
export function useTidyExtensions(api: ProjetoRpgTidyApi): void {
  useSyncExternalStore(api.subscribeExtensions, api.getExtensionRevision, api.getExtensionRevision);
}
