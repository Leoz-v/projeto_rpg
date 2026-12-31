import { contextBridge, type IpcRendererEvent, ipcRenderer } from 'electron';
import { IpcChannel, type Asset3dCatalogStatus, type TableFeedEvent, type UpdateStatus, type VttApi, type WindowDisplay } from '../shared/ipc';

const api: VttApi = {
  getAppInfo: () => ipcRenderer.invoke(IpcChannel.getAppInfo),
  getPreferences: () => ipcRenderer.invoke(IpcChannel.getPreferences),
  getWindowDisplay: () => ipcRenderer.invoke(IpcChannel.getWindowDisplay),
  setWindowDisplay: change => ipcRenderer.invoke(IpcChannel.setWindowDisplay, change),
  onWindowDisplay: listener => {
    const handler = (_event: IpcRendererEvent, state: WindowDisplay): void => { listener(state); };
    ipcRenderer.on(IpcChannel.windowDisplayEvent, handler);
    return () => { ipcRenderer.removeListener(IpcChannel.windowDisplayEvent, handler); };
  },
  listCampaigns: () => ipcRenderer.invoke(IpcChannel.listCampaigns),
  deleteCampaign: (id) => ipcRenderer.invoke(IpcChannel.deleteCampaign, id),
  recoveryIdentity: () => ipcRenderer.invoke(IpcChannel.recoveryIdentity),
  recoveryPlayers: id => ipcRenderer.invoke(IpcChannel.recoveryPlayers, id),
  approvePlayerKey: request => ipcRenderer.invoke(IpcChannel.approvePlayerKey, request),
  browseCompendium: (query) => ipcRenderer.invoke(IpcChannel.browseCompendium, query),
  searchMonsters: (query) => ipcRenderer.invoke(IpcChannel.searchMonsters, query),
  hostTable: (request) => ipcRenderer.invoke(IpcChannel.hostTable, request),
  joinTable: (request) => ipcRenderer.invoke(IpcChannel.joinTable, request),
  leaveTable: () => ipcRenderer.invoke(IpcChannel.leaveTable),
  retryPersistence: () => ipcRenderer.invoke(IpcChannel.retryPersistence),
  exportRecovery: mode => ipcRenderer.invoke(IpcChannel.exportRecovery, mode),
  openRecovery: () => ipcRenderer.invoke(IpcChannel.openRecovery),
  restoreRecovery: (id) => ipcRenderer.invoke(IpcChannel.restoreRecovery, id),
  getTable: () => ipcRenderer.invoke(IpcChannel.getTable),
  sendIntent: (intent) => ipcRenderer.invoke(IpcChannel.sendIntent, intent),
  importAsset: () => ipcRenderer.invoke(IpcChannel.importAsset),
  importSound: () => ipcRenderer.invoke(IpcChannel.importSound),
  importModel: () => ipcRenderer.invoke(IpcChannel.importModel),
  voiceCommand: (command) => ipcRenderer.invoke(IpcChannel.voiceCommand, command),
  voiceRoster: () => ipcRenderer.invoke(IpcChannel.voiceRoster),
  effectTargets: () => ipcRenderer.invoke(IpcChannel.effectTargets),
  save3dMapAsset: (json) => ipcRenderer.invoke(IpcChannel.save3dMapAsset, json),
  list3dAssetFolders: () => ipcRenderer.invoke(IpcChannel.list3dAssetFolders),
  add3dAssetFolder: () => ipcRenderer.invoke(IpcChannel.add3dAssetFolder),
  remove3dAssetFolder: (folderPath) => ipcRenderer.invoke(IpcChannel.remove3dAssetFolder, folderPath),
  reload3dAssets: () => ipcRenderer.invoke(IpcChannel.reload3dAssets),
  get3dAssetCatalogStatus: () => ipcRenderer.invoke(IpcChannel.asset3dCatalogStatus),
  on3dAssetCatalogStatus: (listener) => {
    const handler = (_event: IpcRendererEvent, status: Asset3dCatalogStatus): void => { listener(status); };
    ipcRenderer.on(IpcChannel.asset3dCatalogEvent, handler);
    return () => { ipcRenderer.removeListener(IpcChannel.asset3dCatalogEvent, handler); };
  },
  characterSheet: (characterId) => ipcRenderer.invoke(IpcChannel.characterSheet, characterId),
  chatHistory: (before, limit) => ipcRenderer.invoke(IpcChannel.chatHistory, { before, limit }),
  creationOptions: () => ipcRenderer.invoke(IpcChannel.creationOptions),
  spellCatalog: (level) => ipcRenderer.invoke(IpcChannel.spellCatalog, level),
  contentTemplates: (kind) => ipcRenderer.invoke(IpcChannel.contentTemplates, kind),
  reportError: (text) => ipcRenderer.invoke(IpcChannel.reportError, text),
  copyDiagnostics: () => ipcRenderer.invoke(IpcChannel.copyDiagnostics),
  contentTemplate: (request) => ipcRenderer.invoke(IpcChannel.contentTemplate, request),
  previewMonsterBlock: (definition) => ipcRenderer.invoke(IpcChannel.previewMonsterBlock, definition),
  exportHomebrew: (contentIds) => ipcRenderer.invoke(IpcChannel.exportHomebrew, contentIds),
  importHomebrew: () => ipcRenderer.invoke(IpcChannel.importHomebrew),
  exportRollTables: (ids) => ipcRenderer.invoke(IpcChannel.exportRollTables, ids),
  importRollTables: () => ipcRenderer.invoke(IpcChannel.importRollTables),
  monsterEnvironments: () => ipcRenderer.invoke(IpcChannel.monsterEnvironments),
  previewStudioPackage: mode => ipcRenderer.invoke(IpcChannel.previewStudioPackage, mode),
  cancelStudioPreview: () => ipcRenderer.invoke(IpcChannel.cancelStudioPreview),
  importStudioPackage: id => ipcRenderer.invoke(IpcChannel.importStudioPackage, id),
  installStudioPackage: id => ipcRenderer.invoke(IpcChannel.installStudioPackage, id),
  enableStudioPackage: request => ipcRenderer.invoke(IpcChannel.enableStudioPackage, request),
  previewStudioRevision: request => ipcRenderer.invoke(IpcChannel.previewStudioRevision, request),
  listStudioPackages: () => ipcRenderer.invoke(IpcChannel.listStudioPackages),
  removeStudioRevision: revision => ipcRenderer.invoke(IpcChannel.removeStudioRevision, revision),
  browseStudioPackage: query => ipcRenderer.invoke(IpcChannel.browseStudioPackage, query),
  detailStudioEntry: query => ipcRenderer.invoke(IpcChannel.detailStudioEntry, query),
  applyStudioReference: request => ipcRenderer.invoke(IpcChannel.applyStudioReference, request),
  importStudioSelection: selection => ipcRenderer.invoke(IpcChannel.importStudioSelection, selection),
  previewItemEdit: (request) => ipcRenderer.invoke(IpcChannel.previewItemEdit, request),
  searchItems: (query) => ipcRenderer.invoke(IpcChannel.searchItems, query),
  inventoryLabels: (entries) => ipcRenderer.invoke(IpcChannel.inventoryLabels, entries),
  groupSheetSnapshot: (id) => ipcRenderer.invoke(IpcChannel.groupSheetSnapshot, id),
  encounterInventorySnapshot: (id) => ipcRenderer.invoke(IpcChannel.encounterInventorySnapshot, id),
  characterHpMaxima: () => ipcRenderer.invoke(IpcChannel.characterHpMaxima),
  monsterBlock: (monsterId) => ipcRenderer.invoke(IpcChannel.monsterBlock, monsterId),
  npcDefenses: (tokenId) => ipcRenderer.invoke(IpcChannel.npcDefenses, tokenId),
  tokenVisionProfiles: () => ipcRenderer.invoke(IpcChannel.tokenVisionProfiles),
  tokenVisionPreview: (tokenId) => ipcRenderer.invoke(IpcChannel.tokenVisionPreview, tokenId),
  monsterActions: (monsterId) => ipcRenderer.invoke(IpcChannel.monsterActions, monsterId),
  traps: () => ipcRenderer.invoke(IpcChannel.traps),
  hazards: () => ipcRenderer.invoke(IpcChannel.hazards),
  afflictions: () => ipcRenderer.invoke(IpcChannel.afflictions),
  vessels: () => ipcRenderer.invoke(IpcChannel.vessels),
  craftPlan: (choice) => ipcRenderer.invoke(IpcChannel.craftPlan, choice),
  getUpdateStatus: () => ipcRenderer.invoke(IpcChannel.getUpdateStatus),
  installUpdate: () => ipcRenderer.invoke(IpcChannel.installUpdate),
  onUpdateStatus: (listener) => {
    const handler = (_event: IpcRendererEvent, payload: UpdateStatus): void => {
      listener(payload);
    };
    ipcRenderer.on(IpcChannel.updateEvent, handler);
    return () => {
      ipcRenderer.removeListener(IpcChannel.updateEvent, handler);
    };
  },
  onTableEvent: (listener) => {
    // O evento do Electron não passa para o renderer: só o payload.
    const handler = (_event: IpcRendererEvent, payload: TableFeedEvent): void => {
      listener(payload);
    };
    ipcRenderer.on(IpcChannel.tableEvent, handler);
    return () => {
      ipcRenderer.removeListener(IpcChannel.tableEvent, handler);
    };
  },
};

contextBridge.exposeInMainWorld('vtt', api);
