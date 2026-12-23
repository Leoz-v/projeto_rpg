/**
 * WorldLab-inspired Studio UI for the standalone PixiJS 3D D&D Map Prototype.
 */

import { confirmThen } from '../../store/confirm';
import type { Asset3dCatalogStatus } from '../../../../shared/ipc';
import { heightUnitsToFeet, MAX_HEIGHT_UNITS, MIN_HEIGHT_UNITS } from '../terrain/constants';
import {
  LIQUID_PRESETS,
  findAdjacentNeighbor,
  getLiquidPreset,
  type LiquidEdgeSide,
  type LiquidPresetId,
} from '../terrain/liquidSurface';
import { getMaterial, getOverlayMaterials, getUnderlayMaterials } from '../terrain/materials';
import {
  TILE_AUTO_GENERATED,
  TILE_AUTO_SEED,
  TILE_AUTO_UNDERLAY_OVERRIDE,
  TILE_MANUAL_LOCK,
} from '../terrain/terrainGrid';
import { OVERLAY_SHAPE_NAMES, getShapeById } from '../terrain/tileSurface';
import type { MapLayerId } from '../map/mapDocument';
import { describeSaveTarget } from '../map/mapStorage';
import type { AssetScalePolicy, WorldLabAssetEntry } from '../render/assetManager';
import { AssetThumbnailRenderer } from '../render/assetThumbnails';
import {
  ASSET_PAGE_SIZE,
  computeAnchoredScrollTop,
  countAssetsByPack,
  escapeHtml,
  filterCatalogAssets,
  getAvailableCategories,
  getCategoryShortLabel,
  getCycledAsset,
  pushRecentAssetKey,
  sanitizeHexColor,
  type AssetCategoryFilter,
  type AssetRoleFilter,
} from './assetBrowserHelpers';
import { isCaveMouthEntry } from '../render/caveSystem';
import {
  classifyPropLightSource,
  LIGHTING_PRESET_LABELS,
  LIGHTING_PRESET_ORDER,
  type LightingPresetId,
} from '../render/lightingSystem';
import { classifyAmbientAnimation } from '../render/objectAnimator';
import type { CameraViewMode } from '../render/sceneManager';
import type { TerrainShadingMode } from '../render/terrainRenderer';
import { isWallDecorEntry, type WallDecorMode, type WallEdgeAlign } from '../render/wallDecoration';
import type { TerrainCliffMode } from '../tools/cliffTool';
import {
  SCULPT_PRESETS,
  type SculptBrushShape,
  type SculptFalloff,
  type SculptMaskMode,
  type TerrainBrushMode,
} from '../tools/sculptKernel';
import type {
  ActiveToolId,
  AssetSubMode,
  CliffSubMode,
  HoverTelemetry,
  LightSubMode,
  LiquidSubMode,
  PaintLayer,
  ToolController,
} from '../tools/toolController';
import type { Asset3dFolder } from '../../../../shared/ipc';
import { MapModalsController } from './mapModals';

const SCULPT_MODES: readonly TerrainBrushMode[] = [
  'RAISE',
  'LOWER',
  'SMOOTH',
  'RELAX',
  'FLATTEN',
  'TERRACE',
  'PLATEAU',
  'RIDGE',
  'VALLEY',
  'NOISE',
  'GRADE',
];

const sculptLabels: Record<TerrainBrushMode | SculptFalloff, string> = {
  RAISE: 'Elevar', LOWER: 'Baixar', SMOOTH: 'Suavizar', RELAX: 'Relaxar', FLATTEN: 'Nivelar',
  TERRACE: 'Degraus', PLATEAU: 'Platô', RIDGE: 'Crista', VALLEY: 'Vale', NOISE: 'Ruído',
  GRADE: 'Rampa', GAUSSIAN: 'Gaussiano', LINEAR: 'Linear', HARD: 'Duro',
};

const FALLOFFS: readonly SculptFalloff[] = ['SMOOTH', 'GAUSSIAN', 'LINEAR', 'HARD'];

function hexCss(hex: number): string {
  return `#${hex.toString(16).padStart(6, '0')}`;
}

function renderRs2ShapeSvg(shapeId: number, rotation: number, overlayHex: number): string {
  const geom = getShapeById(shapeId, rotation);
  const fillColor = hexCss(overlayHex);
  const polys = geom.triangles
    .map((t) => {
      const a = geom.vertices[t.a]!;
      const b = geom.vertices[t.b]!;
      const c = geom.vertices[t.c]!;
      // SVG Y grows downward, tile v grows northward (+Z); flip v so North is up
      const pts = `${(a.u * 24 + 2).toFixed(1)},${((1 - a.v) * 24 + 2).toFixed(1)} ${(b.u * 24 + 2).toFixed(1)},${((1 - b.v) * 24 + 2).toFixed(1)} ${(c.u * 24 + 2).toFixed(1)},${((1 - c.v) * 24 + 2).toFixed(1)}`;
      return `<polygon points="${pts}" fill="${t.overlay ? fillColor : '#243024'}" stroke="rgba(255,255,255,0.16)" stroke-width="0.6" />`;
    })
    .join('');
  return `<svg viewBox="0 0 28 28" xmlns="http://www.w3.org/2000/svg">${polys}</svg>`;
}

function describeAutoMeta(meta: number): string {
  const tags: string[] = [];
  if ((meta & TILE_AUTO_SEED) !== 0) tags.push('Seed');
  if ((meta & TILE_AUTO_GENERATED) !== 0) tags.push('Fringe');
  if ((meta & TILE_MANUAL_LOCK) !== 0) tags.push('Locked');
  if ((meta & TILE_AUTO_UNDERLAY_OVERRIDE) !== 0) tags.push('Substrate');
  return tags.length > 0 ? tags.join('+') : '';
}

export interface VttEditorBridge {
  /** Rótulo do botão principal (ex.: "Salvar na mesa"). */
  saveLabel: string;
  /** Informa se o mapa atual já existe na campanha do VTT. */
  isInCampaign: () => boolean;
  /** Salva o mapa 3D atual na campanha ativa (cria ou atualiza). */
  onSaveToTable: () => Promise<void>;
  /** Fecha o editor e volta para a mesa. */
  onClose: () => void;
}

export class EditorUI {
  private readonly controller: ToolController;
  private readonly topbarEl: HTMLElement;
  private readonly inspectorEl: HTMLElement;
  private readonly statusLeftEl: HTMLElement;
  private readonly statusRightEl: HTMLElement;
  private readonly mapModals: MapModalsController;
  private readonly vttBridge: VttEditorBridge | null = null;
  private vttSaving = false;

  private assetSearch = '';
  private assetPackFilter = 'ALL';
  private assetCategoryFilter: AssetCategoryFilter = 'ALL';
  private assetRoleFilter: AssetRoleFilter = 'ALL';
  private assetVisibleLimit = ASSET_PAGE_SIZE;
  private assetViewMode: 'list' | 'grid' = 'list';
  private assetTransformCollapsed = false;
  private recentAssetKeys: string[] = [];
  private lastRenderedTool: ActiveToolId | null = null;
  private pendingScrollToSelectedAsset = false;
  private preserveAssetLibraryAnchor = false;
  private resetAssetListScroll = false;
  private keydownAbort: AbortController | null = null;
  private thumbnailRenderer: AssetThumbnailRenderer | null = null;
  private thumbObserver: IntersectionObserver | null = null;
  private assetFolders: Asset3dFolder[] = [];
  private assetFoldersLoaded = false;
  private assetFoldersBusy = false;
  private assetCatalogStatus: Asset3dCatalogStatus = { phase: 'idle' };
  private unsubscribeAssetCatalog: (() => void) | null = null;
  private lastStatusLeftKey = '';
  private lastStatusRightKey = '';

  private bindAssetCatalogStatus(): void {
    let eventReceived = false;
    this.unsubscribeAssetCatalog = window.vtt.on3dAssetCatalogStatus(status => {
      eventReceived = true;
      this.showAssetCatalogStatus(status);
    });
    void window.vtt.get3dAssetCatalogStatus().then(result => {
      if (this.unsubscribeAssetCatalog && !eventReceived && result.ok) this.showAssetCatalogStatus(result.value);
    }).catch(() => undefined);
  }

  private showAssetCatalogStatus(status: Asset3dCatalogStatus = this.assetCatalogStatus): void {
    this.assetCatalogStatus = status;
    const container = this.inspectorEl.querySelector<HTMLElement>('#as-index-status');
    const progress = container?.querySelector('progress');
    const label = container?.querySelector('span');
    if (!container || !progress || !label) return;
    container.hidden = status.phase === 'idle';
    progress.hidden = status.phase === 'failed';
    const text = status.phase === 'discovering' ? 'Procurando modelos 3D…' :
      status.phase === 'indexing' ? `Indexando ${status.processed} de ${status.total} modelos (${status.reused} em cache)` :
        status.phase === 'failed' ? 'Não foi possível atualizar o catálogo. Tente recarregar.' : '';
    if (label.textContent !== text) label.textContent = text;
    if (status.phase === 'indexing') {
      progress.max = Math.max(1, status.total);
      progress.value = status.processed;
    } else progress.removeAttribute('value');
  }

  private async loadAssetFolders(): Promise<void> {
    if (this.assetFoldersLoaded) return;
    this.assetFoldersLoaded = true;
    try {
      const res = await window.vtt.list3dAssetFolders();
      if (res.ok) {
        this.assetFolders = res.value;
        if (this.controller.activeTool === 'ASSET') this.renderInspector();
      }
    } catch {
      // Ignora falha temporária de IPC ao listar pastas.
    }
  }

  constructor(
    rootEl: HTMLElement,
    controller: ToolController
  ) {
    this.controller = controller;

    rootEl.innerHTML = `
      <div class="studio-shell">
        <header class="topbar"></header>
        <aside class="inspector"></aside>
        <main class="viewport" id="viewport-host"></main>
        <footer class="statusbar">
          <div class="status-left"></div>
          <div class="status-right"></div>
        </footer>
      </div>
    `;

    this.topbarEl = rootEl.querySelector('.topbar') as HTMLElement;
    this.inspectorEl = rootEl.querySelector('.inspector') as HTMLElement;
    this.statusLeftEl = rootEl.querySelector('.status-left') as HTMLElement;
    this.statusRightEl = rootEl.querySelector('.status-right') as HTMLElement;
    this.mapModals = new MapModalsController(rootEl, controller, () => { this.render(); });

    this.controller.onStateChange = () => { this.render(); };
    this.controller.onHoverChange = (telemetry) => { this.renderStatus(telemetry); };
    this.controller.onSaveShortcut = () => {
      void this.mapModals.saveCurrentMap();
    };
    this.controller.onSaveAsShortcut = () => { this.mapModals.openSaveAsMap(); };
    this.controller.onLoadShortcut = () => { this.mapModals.openLoadMap(); };
    this.controller.isModalOpen = () => this.mapModals.isOpen;
    this.bindGlobalShortcuts();

    this.render();
    this.renderStatus({
      hit: null,
      elevationFeet: 0,
      elevationMeters: 0,
      underlayId: 0,
      overlayId: 0,
      overlayShape: 0,
      overlayRotation: 0,
      autoMetadata: 0,
      isHole: false,
      vertexShade: 0,
    });
  }

  static createShell(rootEl: HTMLElement): HTMLElement {
    rootEl.innerHTML = `
      <div class="studio-shell">
        <header class="topbar"></header>
        <aside class="inspector"></aside>
        <main class="viewport" id="viewport-host"></main>
        <footer class="statusbar">
          <div class="status-left"></div>
          <div class="status-right"></div>
        </footer>
      </div>
    `;
    return rootEl.querySelector('#viewport-host') as HTMLElement;
  }

  static mountIntoShell(rootEl: HTMLElement, controller: ToolController, vttBridge?: VttEditorBridge): EditorUI {
    const ui = Object.create(EditorUI.prototype) as EditorUI;
    Object.assign(ui, {
      controller,
      topbarEl: rootEl.querySelector('.topbar') as HTMLElement,
      inspectorEl: rootEl.querySelector('.inspector') as HTMLElement,
      statusLeftEl: rootEl.querySelector('.status-left') as HTMLElement,
      statusRightEl: rootEl.querySelector('.status-right') as HTMLElement,
      mapModals: new MapModalsController(rootEl, controller, () => { ui.render(); }, {
        isVttCampaignMode: Boolean(vttBridge),
      }),
      vttBridge: vttBridge ?? null,
      vttSaving: false,
      assetSearch: '',
      assetPackFilter: 'ALL',
      assetCategoryFilter: 'ALL',
      assetRoleFilter: 'ALL',
      assetVisibleLimit: ASSET_PAGE_SIZE,
      assetViewMode: 'list',
      assetTransformCollapsed: false,
      recentAssetKeys: [] as string[],
      lastRenderedTool: null as ActiveToolId | null,
      pendingScrollToSelectedAsset: false,
      preserveAssetLibraryAnchor: false,
      resetAssetListScroll: false,
      keydownAbort: null as AbortController | null,
      thumbnailRenderer: null as AssetThumbnailRenderer | null,
      thumbObserver: null as IntersectionObserver | null,
      assetFolders: [],
      assetFoldersLoaded: false,
      assetFoldersBusy: false,
      assetCatalogStatus: { phase: 'idle' },
      unsubscribeAssetCatalog: null,
      lastStatusLeftKey: '',
      lastStatusRightKey: '',
    });
    controller.onStateChange = () => { ui.render(); };
    controller.onHoverChange = (telemetry) => { ui.renderStatus(telemetry); };
    controller.onSaveShortcut = () => {
      if (vttBridge) {
        void ui.triggerVttSave();
      } else {
        void ui.mapModals.saveCurrentMap();
      }
    };
    controller.onSaveAsShortcut = () => { ui.mapModals.openSaveAsMap(); };
    controller.onLoadShortcut = () => { ui.mapModals.openLoadMap(); };
    controller.isModalOpen = () => ui.mapModals.isOpen;
    ui.bindGlobalShortcuts();
    if (vttBridge) ui.bindAssetCatalogStatus();
    ui.render();
    ui.renderStatus({
      hit: null,
      elevationFeet: 0,
      elevationMeters: 0,
      underlayId: 0,
      overlayId: 0,
      overlayShape: 0,
      overlayRotation: 0,
      autoMetadata: 0,
      isHole: false,
      vertexShade: 0,
    });
    return ui;
  }

  private async triggerVttSave(): Promise<void> {
    if (!this.vttBridge || this.vttSaving) return;
    this.vttSaving = true;
    this.render();
    try {
      await this.vttBridge.onSaveToTable();
    } finally {
      this.vttSaving = false;
      this.render();
    }
  }

  destroy(): void {
    this.unsubscribeAssetCatalog?.();
    this.unsubscribeAssetCatalog = null;
    this.keydownAbort?.abort();
    this.keydownAbort = null;
    this.thumbObserver?.disconnect();
    this.thumbObserver = null;
    this.thumbnailRenderer?.destroy();
    this.thumbnailRenderer = null;
    this.mapModals.destroy();
    this.controller.onStateChange = undefined;
    this.controller.onHoverChange = undefined;
    this.controller.onSaveShortcut = undefined;
    this.controller.onSaveAsShortcut = undefined;
    this.controller.onLoadShortcut = undefined;
    this.controller.isModalOpen = undefined;
  }

  private bindGlobalShortcuts(): void {
    this.keydownAbort?.abort();
    const ac = new AbortController();
    this.keydownAbort = ac;
    window.addEventListener(
      'keydown',
      (e) => {
        if (this.mapModals.isOpen) return;
        if (this.controller.activeTool !== 'ASSET') return;
        const target = e.target as HTMLElement | null;
        if (
          target &&
          (target.tagName === 'INPUT' ||
            target.tagName === 'TEXTAREA' ||
            target.tagName === 'SELECT' ||
            target.isContentEditable)
        ) {
          return;
        }
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        if (e.code === 'Comma') {
          e.preventDefault();
          this.cycleFilteredCatalogAsset(-1);
        } else if (e.code === 'Period') {
          e.preventDefault();
          this.cycleFilteredCatalogAsset(1);
        } else if (e.key === '/') {
          e.preventDefault();
          const searchInput = this.inspectorEl.querySelector<HTMLInputElement>('#as-search');
          if (searchInput) {
            searchInput.focus();
            searchInput.select();
          }
        }
      },
      { signal: ac.signal }
    );
  }

  private getFilteredCatalogAssets(): WorldLabAssetEntry[] {
    return filterCatalogAssets(this.controller.assets.entries, {
      pack: this.assetPackFilter,
      category: this.assetCategoryFilter,
      role: this.assetRoleFilter,
      search: this.assetSearch,
    });
  }

  private selectCatalogModel(
    entry: WorldLabAssetEntry | null,
    opts?: { anchorLibrary?: boolean; scrollIntoView?: boolean }
  ): void {
    if (entry) {
      this.recentAssetKeys = pushRecentAssetKey(this.recentAssetKeys, entry.key);
    }
    this.preserveAssetLibraryAnchor = opts?.anchorLibrary ?? true;
    this.pendingScrollToSelectedAsset = opts?.scrollIntoView ?? false;
    this.controller.selectCatalogAsset(entry);
  }

  private ensureVisibleIndex(index: number): void {
    if (index >= this.assetVisibleLimit) {
      this.assetVisibleLimit = Math.ceil((index + 1) / ASSET_PAGE_SIZE) * ASSET_PAGE_SIZE;
    }
  }

  private cycleFilteredCatalogAsset(delta: -1 | 1): void {
    const filtered = this.getFilteredCatalogAssets();
    const cycled = getCycledAsset(filtered, this.controller.assetTool.selectedAsset?.key, delta);
    if (!cycled) return;
    this.ensureVisibleIndex(cycled.index);
    this.selectCatalogModel(cycled.entry, { anchorLibrary: true, scrollIntoView: true });
  }

  private locateSelectedCatalogAsset(): void {
    const selected = this.controller.assetTool.selectedAsset;
    if (!selected) return;
    let filtered = this.getFilteredCatalogAssets();
    let idx = filtered.findIndex((e) => e.key === selected.key);
    if (idx === -1) {
      this.assetPackFilter = 'ALL';
      this.assetCategoryFilter = 'ALL';
      this.assetRoleFilter = 'ALL';
      this.assetSearch = '';
      filtered = this.getFilteredCatalogAssets();
      idx = filtered.findIndex((e) => e.key === selected.key);
    }
    if (idx >= 0) {
      this.ensureVisibleIndex(idx);
    }
    this.preserveAssetLibraryAnchor = true;
    this.pendingScrollToSelectedAsset = true;
    this.renderInspector();
  }

  private getThumbnailRenderer(): AssetThumbnailRenderer {
    if (!this.thumbnailRenderer) {
      this.thumbnailRenderer = new AssetThumbnailRenderer();
    }
    return this.thumbnailRenderer;
  }

  private renderAssetThumbHtml(entry: WorldLabAssetEntry | null, extraClass = ''): string {
    const cls = extraClass ? `asset-thumb ${extraClass}` : 'asset-thumb';
    if (!entry) {
      return `<div class="${cls} empty"><span class="asset-thumb-icon" aria-hidden="true">◇</span></div>`;
    }
    const renderer = this.getThumbnailRenderer();
    const cached = renderer.getCached(entry.key);
    if (cached) {
      return `<div class="${cls}"><img class="asset-thumb-img loaded" src="${cached}" alt="" loading="lazy" /></div>`;
    }
    const failed = renderer.hasFailed(entry.key);
    return `<div class="${cls} ${failed ? 'failed' : 'pending'}" data-thumb-key="${escapeHtml(entry.key)}"><span class="asset-thumb-icon" aria-hidden="true">◇</span></div>`;
  }

  private applyRenderedThumbnail(key: string, dataUrl: string | null): void {
    const placeholders = this.inspectorEl.querySelectorAll<HTMLElement>('[data-thumb-key]');
    placeholders.forEach((el) => {
      if (el.dataset.thumbKey !== key) return;
      el.removeAttribute('data-thumb-key');
      el.classList.remove('pending');
      if (dataUrl) {
        const img = document.createElement('img');
        img.className = 'asset-thumb-img';
        img.src = dataUrl;
        img.alt = '';
        el.replaceChildren(img);
        window.requestAnimationFrame(() => {
          img.classList.add('loaded');
        });
      } else {
        el.classList.add('failed');
      }
    });
  }

  private observeAssetThumbnails(): void {
    this.thumbObserver?.disconnect();
    this.thumbObserver = null;

    const renderer = this.getThumbnailRenderer();
    const entriesByKey = new Map<string, WorldLabAssetEntry>();
    for (const entry of this.controller.assets.entries) {
      entriesByKey.set(entry.key, entry);
    }

    const selected = this.controller.assetTool.selectedAsset;
    if (selected && !renderer.getCached(selected.key) && !renderer.hasFailed(selected.key)) {
      renderer.request(
        selected,
        (key, dataUrl) => {
          this.applyRenderedThumbnail(key, dataUrl);
        },
        true
      );
    }

    const assetList = this.inspectorEl.querySelector<HTMLElement>('.asset-list');
    if (!assetList) return;
    const pendingNodes = assetList.querySelectorAll<HTMLElement>('[data-thumb-key]');
    if (pendingNodes.length === 0) return;

    if (typeof IntersectionObserver === 'undefined') {
      pendingNodes.forEach((node) => {
        const key = node.dataset.thumbKey;
        const entry = key ? entriesByKey.get(key) : undefined;
        if (!entry) return;
        renderer.request(entry, (readyKey, dataUrl) => {
          this.applyRenderedThumbnail(readyKey, dataUrl);
        });
      });
      return;
    }

    const observer = new IntersectionObserver(
      (records) => {
        for (const rec of records) {
          if (!rec.isIntersecting) continue;
          const el = rec.target as HTMLElement;
          observer.unobserve(el);
          const key = el.dataset.thumbKey;
          const entry = key ? entriesByKey.get(key) : undefined;
          if (!entry) continue;
          renderer.request(entry, (readyKey, dataUrl) => {
            this.applyRenderedThumbnail(readyKey, dataUrl);
          });
        }
      },
      { root: assetList, rootMargin: '140px 0px', threshold: 0.01 }
    );

    pendingNodes.forEach((node) => {
      observer.observe(node);
    });
    this.thumbObserver = observer;
  }

  render(): void {
    this.renderTopbar();
    this.renderInspector();
    this.renderRightStatus();
  }

  private updateSliderReadout(input: HTMLInputElement, text: string): void {
    const container = input.closest('.field, .control-row');
    const readout = container?.querySelector<HTMLElement>('.field-row > strong, .control-label > .val');
    if (readout) readout.textContent = text;
  }

  private renderTopbar(): void {
    const c = this.controller;
    const tools: readonly { id: ActiveToolId; label: string; key: string }[] = [
      { id: 'SCULPT', label: 'Relevo', key: '1' },
      { id: 'PAINT', label: 'Pintura', key: '2' },
      { id: 'CLIFF', label: 'Penhascos', key: '3' },
      { id: 'LIQUID', label: 'Líquidos', key: '4' },
      { id: 'ASSET', label: 'Objetos', key: '5' },
      { id: 'LIGHT', label: 'Luz', key: '6' },
      { id: 'MEASURE', label: 'Régua', key: '7' },
      { id: 'ORBIT', label: 'Órbita', key: '8' },
    ];

    const cliffHintBySub: Record<CliffSubMode, string> = {
      cliff: 'LMB paint faceted rock cliff faces · [ / ] radius · L switch Surface/Interior',
      hole: 'LMB punch opening (reveals Interior layer below) · Shift+LMB fill restore · [ / ] radius',
      shadow: 'LMB darken cave threshold / cliff shadow (AO) · Shift+LMB lighten · [ / ] radius',
    };

    const liquidHint =
      c.liquidTool.pickingTerrainLevel
        ? 'Click any spot on the terrain to copy its exact elevation to the liquid level'
        : c.liquidTool.subMode === 'draw'
          ? 'Drag to draw flat liquid (snaps flush to existing liquid edges & inherits level) · [ / ] level'
          : 'Click select · Drag body to move · Drag edge ◇ to resize · Shift+Drag edge to continue · [ / ] level · Alt+Click delete';

    const lightHintBySub: Record<LightSubMode, string> = {
      environment: 'Adjust sun, mood presets & light colors · LMB orbit',
      place: 'LMB click terrain to place a standalone point light (no object needed) · RMB orbit',
      select: 'LMB select/drag standalone light · Alt+Click or Delete to remove · RMB orbit',
    };

    const assetHintBySub: Record<AssetSubMode, string> = {
      place: 'LMB place · Ctrl+Click select · R rotate · [ / ] scale · Alt+Click delete · L switch layer',
      select: 'Click select · Shift+Click toggle · Drag box multi-select · Drag move · R rotate · Ctrl+D duplicate · Del delete',
      replace: 'LMB click placed prop to swap with picked model · Alt+Click delete · L switch layer',
    };

    const toolHints: Record<ActiveToolId, string> = {
      SCULPT: 'Clique para esculpir · Shift inverte · [ / ] ajusta o raio · L troca de camada',
      PAINT: 'Clique para pintar · R gira · [ / ] ajusta o raio · L troca de camada',
      CLIFF: cliffHintBySub[c.cliffSubMode],
      LIQUID: liquidHint,
      ASSET: assetHintBySub[c.assetTool.subMode],
      LIGHT: lightHintBySub[c.lightTool.subMode],
      MEASURE: 'Arraste para medir distância e desnível',
      ORBIT: 'Arraste para girar · WASD move · Roda aproxima · L troca de camada',
    };

    const shading: TerrainShadingMode = c.renderer.currentShadingMode;
    const camMode: CameraViewMode = c.scene.viewMode;
    const lightPresetLabel = LIGHTING_PRESET_LABELS[c.lighting.settings.preset];
    const safeMapName = escapeHtml(c.mapName);
    const saveTargetLabel = escapeHtml(describeSaveTarget(c.saveTarget));
    const saveBtnTitle = c.saveTarget
      ? `Save directly to ${saveTargetLabel} (Ctrl+S)`
      : 'Save map to maps/ or file (Ctrl+S)';

    this.topbarEl.innerHTML = `
      <div class="topbar-row topbar-row-primary">
        <div class="topbar-cluster">
          <div class="brand">
            <span>Estúdio 3D</span>
            <span class="brand-pill">5 ft / 1,5 m</span>
          </div>
          <span class="topbar-divider"></span>
          <span class="topbar-kicker">Mapa</span>
          <button class="map-name-pill" data-action="save-as-map" title="${safeMapName} (${c.grid.width}×${c.grid.length} tiles · ${saveTargetLabel}) — Salvar como ou renomear">
            <span class="map-name-pill-title">${safeMapName}</span>${c.isDirty ? '<span class="dirty-dot">●</span>' : ''}
            <span class="map-name-pill-size">${c.grid.width}×${c.grid.length}</span>
          </button>
          <div class="toolbar-group" data-group="map">
            ${
              this.vttBridge
                ? `<button class="btn small" data-action="new-map" title="Criar mapa 3D plano, com colinas ou masmorra">Novo</button>
                   <button class="btn small" data-action="load-map" title="Importar arquivo .vttmap.json para o editor (Ctrl+O)">Importar…</button>
                   <button class="btn small" data-action="save-as-map" title="Exportar arquivo .vttmap.json no disco (Ctrl+Shift+S)">Exportar…</button>
                   <span class="topbar-divider"></span>
                   <button class="btn small vtt-campaign-btn" data-action="vtt-save" ${this.vttSaving ? 'disabled' : ''} title="Salvar mapa 3D na lista de mapas da mesa (Ctrl+S)">${this.vttSaving ? 'Salvando…' : escapeHtml(this.vttBridge.saveLabel)}</button>
                   <button class="btn small vtt-close-btn" data-action="vtt-close" title="Fechar o editor 3D e voltar para a mesa">Voltar</button>`
                : `<button class="btn small" data-action="new-map" title="Create a new map with custom size & template">Novo</button>
                   <button class="btn small ${c.isDirty ? 'primary' : ''}" data-action="save-map" title="${saveBtnTitle}">Salvar</button>
                   <button class="btn small" data-action="save-as-map" title="Save as a new name or .vttmap.json file (Ctrl+Shift+S)">Salvar como</button>
                   <button class="btn small" data-action="load-map" title="Load a saved map or open .vttmap.json (Ctrl+O)">Abrir</button>`
            }
          </div>
        </div>

        <div class="topbar-cluster">
          <span class="topbar-kicker">Camada (L)</span>
          <div class="segmented" data-group="layer">
            <button class="btn ${c.activeLayer === 'surface' ? 'active' : ''}" data-maplayer="surface" title="Superfície e teto das cavernas">Superfície</button>
            <button class="btn ${c.activeLayer === 'interior' ? 'active' : ''}" data-maplayer="interior" title="Camada subterrânea (-${c.interiorDepthFeet} ft da superfície)">Interior</button>
          </div>
          ${
            c.activeLayer === 'interior'
              ? `<button class="btn small ${c.showSurfaceGhost ? 'active' : ''}" data-action="toggle-ghost-surface" title="Show intact Surface floor faintly overhead to align cave entrances & rooms">Teto</button>`
              : ''
          }
          <span class="topbar-divider"></span>
          <span class="topbar-kicker">Vista</span>
          <div class="segmented" data-group="camera">
            <button class="btn ${camMode === 'perspective' ? 'active' : ''}" data-cam="perspective" title="Perspectiva">Persp.</button>
            <button class="btn ${camMode === 'orthographic' ? 'active' : ''}" data-cam="orthographic" title="Vista isométrica">Isom.</button>
            <button class="btn ${camMode === 'top_down' ? 'active' : ''}" data-cam="top_down" title="Vista tática de cima">Topo</button>
          </div>
          <button class="btn small" data-action="reset-cam" title="Centralizar câmera">Centrar</button>
          <span class="topbar-divider"></span>
          <div class="toolbar-group" data-group="view">
            <button class="btn small ${c.renderer.gridVisible ? 'active' : ''}" data-action="toggle-grid" title="Alternar grade tática de 5 ft">Grade</button>
            <button class="btn small ${c.assets.animationsActive ? 'active' : ''}" data-action="toggle-anim" title="Alternar animações de modelos e cenário">Animar</button>
            <button class="btn small" data-action="cycle-light" title="Alternar iluminação. Use Luz para ajustar.">☀ ${lightPresetLabel}</button>
            <button class="btn small" data-action="toggle-shading" title="Alternar sombreamento do terreno">${
              shading === 'pbr_shadows'
                ? 'Flat + Lit'
                : shading === 'worldlab_flat'
                  ? 'Flat RS2'
                  : 'Gouraud RS2'
            }</button>
          </div>
        </div>
      </div>

      <div class="topbar-row topbar-row-tools">
        <div class="topbar-cluster">
          <span class="topbar-kicker">Ferramentas</span>
          <div class="segmented" data-group="tools">
            ${tools
              .map(
                (t) =>
                  `<button class="btn ${c.activeTool === t.id ? 'active' : ''}" data-tool="${t.id}"><span class="btn-hotkey">${t.key}</span>${t.label}</button>`
              )
              .join('')}
          </div>
          <span class="topbar-divider"></span>
          <div class="toolbar-group" data-group="history">
            <button class="btn small" data-action="undo" ${c.history.canUndo ? '' : 'disabled'} title="Desfazer (Ctrl+Z)">↶ Desfazer (${c.history.undoCount})</button>
            <button class="btn small" data-action="redo" ${c.history.canRedo ? '' : 'disabled'} title="Refazer (Ctrl+Y)">↷ Refazer (${c.history.redoCount})</button>
          </div>
        </div>

        <div class="topbar-cluster">
          <span class="tool-hint-inline">${toolHints[c.activeTool]}</span>
        </div>
      </div>
    `;

    this.topbarEl.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach((btn) => {
      btn.onclick = () => { c.setActiveTool(btn.dataset.tool as ActiveToolId); };
    });
    this.topbarEl.querySelectorAll<HTMLButtonElement>('[data-maplayer]').forEach((btn) => {
      btn.onclick = () => { c.setActiveLayer(btn.dataset.maplayer as MapLayerId); };
    });
    this.topbarEl.querySelectorAll<HTMLButtonElement>('[data-cam]').forEach((btn) => {
      btn.onclick = () => {
        c.scene.setCameraViewMode(btn.dataset.cam as CameraViewMode);
        this.render();
      };
    });

    const bind = (action: string, fn: () => void): void => {
      this.topbarEl.querySelectorAll<HTMLButtonElement>(`[data-action="${action}"]`).forEach((el) => {
        el.onclick = fn;
      });
    };

    bind('undo', () => { void c.undo(); });
    bind('redo', () => { void c.redo(); });
    bind('toggle-grid', () => {
      c.setGridVisible(!c.renderer.gridVisible);
    });
    bind('toggle-ghost-surface', () => {
      c.setShowSurfaceGhost(!c.showSurfaceGhost);
    });
    bind('toggle-anim', () => {
      c.assets.setAnimationsEnabled(!c.assets.animationsActive);
      this.render();
    });
    bind('cycle-light', () => {
      const cur = c.lighting.settings.preset;
      const idx = cur === 'custom' ? -1 : LIGHTING_PRESET_ORDER.indexOf(cur);
      const next = LIGHTING_PRESET_ORDER[(idx + 1) % LIGHTING_PRESET_ORDER.length]!;
      c.applyLightingPreset(next);
    });
    bind('toggle-shading', () => {
      const next: TerrainShadingMode =
        shading === 'pbr_shadows'
          ? 'worldlab_flat'
          : shading === 'worldlab_flat'
            ? 'rs2_gouraud'
            : 'pbr_shadows';
      c.setShadingMode(next);
    });
    bind('reset-cam', () => { c.scene.resetCameraToMap(c.grid.width, c.grid.length); });
    bind('vtt-save', () => {
      void this.triggerVttSave();
    });
    bind('vtt-close', () => {
      const needsConfirm = this.controller.isDirty || (this.vttBridge !== null && !this.vttBridge.isInCampaign());
      const close = () => { this.vttBridge?.onClose(); };
      if (needsConfirm) confirmThen({ title: 'Voltar sem salvar?', detail: 'Este mapa 3D ainda não foi salvo na mesa.', action: 'Voltar sem salvar', danger: true }, close);
      else close();
    });
    bind('new-map', () => { this.mapModals.openNewMap(); });
    bind('save-map', () => {
      void this.mapModals.saveCurrentMap();
    });
    bind('save-as-map', () => { this.mapModals.openSaveAsMap(); });
    bind('load-map', () => { this.mapModals.openLoadMap(); });
  }

  private renderInspector(): void {
    this.thumbObserver?.disconnect();
    this.thumbObserver = null;
    const tool = this.controller.activeTool;
    const sameTool = this.lastRenderedTool === tool;
    const prevInspectorScrollTop = sameTool ? this.inspectorEl.scrollTop : 0;
    const prevAssetList = sameTool ? this.inspectorEl.querySelector<HTMLElement>('.asset-list') : null;
    const prevAssetListScrollTop = prevAssetList ? prevAssetList.scrollTop : 0;
    const prevSwatchGrid = sameTool ? this.inspectorEl.querySelector<HTMLElement>('.swatch-grid') : null;
    const prevSwatchGridScrollTop = prevSwatchGrid ? prevSwatchGrid.scrollTop : 0;
    const prevLibrarySection = sameTool
      ? this.inspectorEl.querySelector<HTMLElement>('#as-library-section')
      : null;
    const prevLibraryOffsetTop = prevLibrarySection ? prevLibrarySection.offsetTop : null;
    const shouldAnchorLibrary = this.preserveAssetLibraryAnchor;
    const shouldScrollToSelected = this.pendingScrollToSelectedAsset;
    const shouldResetAssetListScroll = this.resetAssetListScroll;
    this.preserveAssetLibraryAnchor = false;
    this.pendingScrollToSelectedAsset = false;
    this.resetAssetListScroll = false;
    this.lastRenderedTool = tool;

    if (tool === 'SCULPT') {
      this.renderSculptInspector();
    } else if (tool === 'PAINT') {
      this.renderPaintInspector();
    } else if (tool === 'CLIFF') {
      this.renderCliffInspector();
    } else if (tool === 'LIQUID') {
      this.renderLiquidInspector();
    } else if (tool === 'ASSET') {
      this.renderAssetInspector();
    } else if (tool === 'LIGHT') {
      this.renderLightingInspector();
    } else if (tool === 'MEASURE') {
      this.inspectorEl.innerHTML = `
        <div class="section">
          <div class="section-title">Régua de 5 ft / 1,5 m</div>
          <div class="hint-box">
            Click and drag anywhere on the terrain to measure D&D tactical grid distance
            (<strong>5 ft / 1.5 m</strong> per tile) and elevation change (<strong>Δh</strong> in feet).
          </div>
        </div>
      `;
    } else {
      this.inspectorEl.innerHTML = `
        <div class="section">
          <div class="section-title">Órbita da câmera</div>
          <div class="hint-box">
            <strong>Arrastar com o botão esquerdo ou direito</strong> Orbit camera<br/>
            <strong>Botão do meio, WASD ou setas</strong> Pan across map<br/>
            <strong>Roda do mouse</strong> Zoom in/out<br/><br/>
            Tip: Right-drag orbits and WASD pans even while Sculpt/Paint tools are active!
          </div>
        </div>
      `;
    }

    if (sameTool) {
      const nextSwatchGrid = this.inspectorEl.querySelector<HTMLElement>('.swatch-grid');
      if (nextSwatchGrid) {
        nextSwatchGrid.scrollTop = prevSwatchGridScrollTop;
      }
      const nextAssetList = this.inspectorEl.querySelector<HTMLElement>('.asset-list');
      if (nextAssetList) {
        nextAssetList.scrollTop = shouldResetAssetListScroll ? 0 : prevAssetListScrollTop;
      }
      if (shouldAnchorLibrary && tool === 'ASSET') {
        const nextLibrarySection = this.inspectorEl.querySelector<HTMLElement>('#as-library-section');
        const nextLibraryOffsetTop = nextLibrarySection ? nextLibrarySection.offsetTop : null;
        this.inspectorEl.scrollTop = computeAnchoredScrollTop(
          prevInspectorScrollTop,
          prevLibraryOffsetTop,
          nextLibraryOffsetTop
        );
      } else {
        this.inspectorEl.scrollTop = prevInspectorScrollTop;
      }
    } else {
      this.inspectorEl.scrollTop = 0;
    }

    if (shouldScrollToSelected && tool === 'ASSET') {
      const assetList = this.inspectorEl.querySelector<HTMLElement>('.asset-list');
      const activeItem = assetList?.querySelector<HTMLElement>('.asset-item.active');
      if (assetList && activeItem) {
        const listRect = assetList.getBoundingClientRect();
        const itemRect = activeItem.getBoundingClientRect();
        const itemTop = itemRect.top - listRect.top + assetList.scrollTop;
        const itemBottom = itemTop + itemRect.height;
        const viewTop = assetList.scrollTop;
        const viewBottom = viewTop + assetList.clientHeight;
        if (itemTop < viewTop) {
          assetList.scrollTop = Math.max(0, itemTop - 6);
        } else if (itemBottom > viewBottom) {
          assetList.scrollTop = Math.max(0, itemBottom - assetList.clientHeight + 6);
        }
      }
    }

    if (tool === 'ASSET') {
      this.observeAssetThumbnails();
    }
  }

  private renderSculptInspector(): void {
    const s = this.controller.sculpt;
    const underlays = getUnderlayMaterials();
    const overlays = getOverlayMaterials();
    const terraceFt = heightUnitsToFeet(s.terraceStep).toFixed(1);
    const featureFt = heightUnitsToFeet(s.featureHeight).toFixed(1);
    const slopeFt = heightUnitsToFeet(s.maxSlope).toFixed(1);

    this.inspectorEl.innerHTML = `
      <div class="section">
        <div class="section-title">Modelos de terreno</div>
        <div class="grid-2">
          ${SCULPT_PRESETS.map(
            (p) => `<button class="btn small" data-preset="${p.id}" title="${p.description}">${p.label}</button>`
          ).join('')}
        </div>
      </div>

      <div class="section">
        <div class="section-title">Relevo</div>
        <div class="grid-3">
          ${SCULPT_MODES.map(
            (m) => `<button class="btn small ${s.mode === m ? 'active' : ''}" data-mode="${m}">${sculptLabels[m]}</button>`
          ).join('')}
        </div>
      </div>

      <div class="section">
        <div class="section-title">Pincel</div>
        <div class="grid-2">
          <button class="btn small ${s.shape === 'CIRCLE' ? 'active' : ''}" data-shape="CIRCLE">Círculo</button>
          <button class="btn small ${s.shape === 'SQUARE' ? 'active' : ''}" data-shape="SQUARE">Quadrado</button>
        </div>
        <div class="grid-2">
          ${FALLOFFS.map(
            (f) => `<button class="btn small ${s.falloff === f ? 'active' : ''}" data-falloff="${f}">${sculptLabels[f]}</button>`
          ).join('')}
        </div>

        <div class="field">
          <div class="field-row"><span>Raio ([ / ])</span><strong>${s.radius} células (${s.radius * 5} ft)</strong></div>
          <input type="range" id="sc-radius" min="0" max="10" step="1" value="${s.radius}" />
        </div>

        <div class="field">
          <div class="field-row"><span>Intensidade</span><strong>${Math.round(s.strength * 100)}%</strong></div>
          <input type="range" id="sc-strength" min="0.1" max="1.5" step="0.05" value="${s.strength}" />
        </div>

        ${
          s.mode === 'TERRACE'
            ? `
          <div class="field">
            <div class="field-row"><span>Altura do degrau</span><strong>${terraceFt} ft (${s.terraceStep} u)</strong></div>
            <input type="range" id="sc-terrace-step" min="32" max="256" step="16" value="${s.terraceStep}" />
          </div>
          <div class="field">
            <div class="field-row"><span>Transição</span><strong>${s.terraceTransitionPercent}%</strong></div>
            <input type="range" id="sc-terrace-trans" min="0" max="100" step="5" value="${s.terraceTransitionPercent}" />
          </div>`
            : ''
        }

        ${
          s.mode === 'PLATEAU'
            ? `
          <div class="field">
            <div class="field-row"><span>Largura do topo</span><strong>${s.plateauInnerPercent}%</strong></div>
            <input type="range" id="sc-plateau" min="0" max="100" step="5" value="${s.plateauInnerPercent}" />
          </div>`
            : ''
        }

        ${
          s.mode === 'RIDGE' || s.mode === 'VALLEY'
            ? `
          <div class="field">
            <div class="field-row"><span>Altura</span><strong>${featureFt} ft</strong></div>
            <input type="range" id="sc-feature-h" min="32" max="384" step="16" value="${s.featureHeight}" />
          </div>
          <div class="field">
            <div class="field-row"><span>Largura da crista</span><strong>${s.ridgeCrestPercent}%</strong></div>
            <input type="range" id="sc-crest" min="0" max="80" step="5" value="${s.ridgeCrestPercent}" />
          </div>`
            : ''
        }

        ${
          s.mode === 'NOISE'
            ? `
          <div class="field">
            <div class="field-row"><span>Amplitude do ruído</span><strong>${heightUnitsToFeet(s.noiseAmplitude).toFixed(1)} ft</strong></div>
            <input type="range" id="sc-noise-amp" min="16" max="256" step="8" value="${s.noiseAmplitude}" />
          </div>`
            : ''
        }
      </div>

      <div class="section">
        <div class="section-title">Limites de edição</div>
        <div class="field">
          <div class="field-row"><span>Inclinação máxima</span><strong>${s.maxSlope === 0 ? 'Livre' : `${slopeFt} ft/célula`}</strong></div>
          <input type="range" id="sc-max-slope" min="0" max="256" step="16" value="${s.maxSlope}" />
        </div>
        <div class="field">
          <div class="field-row"><span>Área editável</span></div>
          <select id="sc-mask-mode">
            <option value="ALL" ${s.maskMode === 'ALL' ? 'selected' : ''}>Todos os vértices</option>
            <option value="HEIGHT" ${s.maskMode === 'HEIGHT' ? 'selected' : ''}>Faixa de altura</option>
            <option value="UNDERLAY" ${s.maskMode === 'UNDERLAY' ? 'selected' : ''}>Mesmo piso</option>
            <option value="OVERLAY" ${s.maskMode === 'OVERLAY' ? 'selected' : ''}>Mesma cobertura</option>
          </select>
        </div>
        ${
          s.maskMode === 'HEIGHT'
            ? `<div class="field">
                <div class="field-row"><span>Altura mínima</span><strong>${heightUnitsToFeet(s.maskMinHeight).toFixed(1)} ft</strong></div>
                <input type="range" id="sc-mask-min-h" min="${MIN_HEIGHT_UNITS}" max="${MAX_HEIGHT_UNITS}" step="32" value="${s.maskMinHeight}" />
              </div>
              <div class="field">
                <div class="field-row"><span>Altura máxima</span><strong>${heightUnitsToFeet(s.maskMaxHeight).toFixed(1)} ft</strong></div>
                <input type="range" id="sc-mask-max-h" min="${MIN_HEIGHT_UNITS}" max="${MAX_HEIGHT_UNITS}" step="32" value="${s.maskMaxHeight}" />
              </div>`
            : s.maskMode === 'UNDERLAY' || s.maskMode === 'OVERLAY'
              ? `<select id="sc-mask-mat">
                  ${(s.maskMode === 'UNDERLAY' ? underlays : overlays)
                    .map((m) => `<option value="${m.id}" ${s.maskMaterialId === m.id ? 'selected' : ''}>${escapeHtml(m.name)}</option>`)
                    .join('')}
                </select>`
              : ''
        }
        <div class="hint-box">
          Segure <strong>Shift</strong> para inverter a elevação.
          Em <strong>Rampa</strong>, arraste entre dois vértices.
        </div>
      </div>
    `;

    this.inspectorEl.querySelectorAll<HTMLButtonElement>('[data-preset]').forEach((btn) => {
      btn.onclick = () => {
        const preset = SCULPT_PRESETS.find((p) => p.id === btn.dataset.preset);
        if (preset) {
          Object.assign(s, preset.patch);
          this.render();
        }
      };
    });
    this.inspectorEl.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach((btn) => {
      btn.onclick = () => {
        s.mode = btn.dataset.mode as TerrainBrushMode;
        this.render();
      };
    });
    this.inspectorEl.querySelectorAll<HTMLButtonElement>('[data-shape]').forEach((btn) => {
      btn.onclick = () => {
        s.shape = btn.dataset.shape as SculptBrushShape;
        this.render();
      };
    });
    this.inspectorEl.querySelectorAll<HTMLButtonElement>('[data-falloff]').forEach((btn) => {
      btn.onclick = () => {
        s.falloff = btn.dataset.falloff as SculptFalloff;
        this.render();
      };
    });

    const bindRange = (id: string, onVal: (n: number) => number, format: (n: number) => string): void => {
      const el = this.inspectorEl.querySelector<HTMLInputElement>(`#${id}`);
      if (!el) return;
      el.oninput = () => {
        const val = onVal(Number(el.value));
        el.value = String(val);
        this.updateSliderReadout(el, format(val));
      };
    };

    bindRange('sc-radius', (n) => (s.radius = n), (n) => `${n} células (${n * 5} ft)`);
    bindRange('sc-strength', (n) => (s.strength = n), (n) => `${Math.round(n * 100)}%`);
    bindRange(
      'sc-terrace-step',
      (n) => (s.terraceStep = n),
      (n) => `${heightUnitsToFeet(n).toFixed(1)} ft (${n} u)`
    );
    bindRange('sc-terrace-trans', (n) => (s.terraceTransitionPercent = n), (n) => `${n}%`);
    bindRange('sc-plateau', (n) => (s.plateauInnerPercent = n), (n) => `${n}%`);
    bindRange('sc-feature-h', (n) => (s.featureHeight = n), (n) => `${heightUnitsToFeet(n).toFixed(1)} ft`);
    bindRange('sc-crest', (n) => (s.ridgeCrestPercent = n), (n) => `${n}%`);
    bindRange('sc-noise-amp', (n) => (s.noiseAmplitude = n), (n) => `${heightUnitsToFeet(n).toFixed(1)} ft`);
    bindRange(
      'sc-max-slope',
      (n) => (s.maxSlope = n),
      (n) => (n === 0 ? 'Livre' : `${heightUnitsToFeet(n).toFixed(1)} ft/célula`)
    );
    bindRange('sc-mask-min-h', (n) => (s.maskMinHeight = Math.min(n, s.maskMaxHeight)), (n) => heightUnitsToFeet(n).toFixed(1) + ' ft');
    bindRange('sc-mask-max-h', (n) => (s.maskMaxHeight = Math.max(n, s.maskMinHeight)), (n) => heightUnitsToFeet(n).toFixed(1) + ' ft');

    const maskSel = this.inspectorEl.querySelector<HTMLSelectElement>('#sc-mask-mode');
    if (maskSel) {
      maskSel.onchange = () => {
        s.maskMode = maskSel.value as SculptMaskMode;
        this.renderInspector();
      };
    }
    const matSel = this.inspectorEl.querySelector<HTMLSelectElement>('#sc-mask-mat');
    if (matSel) {
      matSel.onchange = () => {
        s.maskMaterialId = Number(matSel.value);
      };
    }
  }

  private renderPaintInspector(): void {
    const p = this.controller.paint;
    const mats = p.layer === 'UNDERLAY' ? getUnderlayMaterials() : getOverlayMaterials();
    const activeMatId = p.layer === 'UNDERLAY' ? p.underlayId : p.overlayId;

    this.inspectorEl.innerHTML = `
      <div class="section">
        <div class="section-title">Camada de pintura</div>
        <div class="grid-3">
          <button class="btn small ${p.layer === 'UNDERLAY' ? 'active' : ''}" data-layer="UNDERLAY">Piso</button>
          <button class="btn small ${p.layer === 'OVERLAY' ? 'active' : ''}" data-layer="OVERLAY">Cobertura</button>
          <button class="btn small ${p.layer === 'ERASE_OVERLAY' ? 'active' : ''}" data-layer="ERASE_OVERLAY">Apagar</button>
        </div>
        <div class="grid-2">
          <button class="btn small ${p.brushShape === 'CIRCLE' ? 'active' : ''}" data-bshape="CIRCLE">Círculo</button>
          <button class="btn small ${p.brushShape === 'SQUARE' ? 'active' : ''}" data-bshape="SQUARE">Quadrado</button>
        </div>
        <div class="field">
          <div class="field-row"><span>Raio do pincel</span><strong>${p.radius} (${p.radius === 0 ? '1 tile' : `${(p.radius * 2 + 1) * 5} ft`})</strong></div>
          <input type="range" id="pt-radius" min="0" max="6" step="1" value="${p.radius}" />
        </div>
      </div>

      ${
        p.layer === 'OVERLAY' || p.layer === 'ERASE_OVERLAY'
          ? `
        <div class="section">
          <div class="section-title">
            <span>Formas e pisos automáticos</span>
            <span>${p.autoTile ? 'Auto' : 'Manual Lock'}</span>
          </div>
          <label class="checkbox-row">
            <input type="checkbox" id="pt-autotile" ${p.autoTile ? 'checked' : ''} />
            <span>WorldLab Spatial Auto-Tiler (37-probe + edge harmonizer)</span>
          </label>
          ${
            p.autoTile
              ? `
            <div class="hint-box">
              <strong>Lost-City RS2 Auto-Tiler:</strong> uses smooth vertex contours to generate Full, Diagonal, Half, Corner, Semi-Diagonal (2:1/1:2 slopes), and Fan curves with zero sawtooth Trapezoids or flipped corners. Uncheck for <strong>Bloqueio manual</strong> to hand-place all 12 RS2 shapes.
            </div>
            <button class="btn small" id="pt-resolve-all">Recalcular formas automáticas</button>`
              : p.layer === 'OVERLAY'
                ? `
            <div class="field-row">
              <span>${OVERLAY_SHAPE_NAMES[p.overlayShape] ?? 'Full'}</span>
              <button class="btn small" id="pt-rot-btn">Rot ${p.overlayRotation * 90}° (R)</button>
            </div>
            <div class="shape-grid">
              ${OVERLAY_SHAPE_NAMES.slice(1)
                .map((name, idx) => {
                  const sid = idx + 1;
                  const shortLabel = name
                    .replace('Left Semi-Diag ', 'L-')
                    .replace('Right Semi-Diag ', 'R-')
                    .replace('Corner ', 'Crn ')
                    .replace('Trapezoid', 'Trap');
                  return `<button class="shape-tile-btn ${p.overlayShape === sid ? 'active' : ''}" data-shape-id="${sid}" title="${name}">
                    ${renderRs2ShapeSvg(sid, p.overlayRotation, getMaterial(p.overlayId).hex)}
                    <span>${shortLabel}</span>
                  </button>`;
                })
                .join('')}
            </div>`
                : `<div class="hint-box">Manual erase removes overlay & clears manual locks directly.</div>`
          }
        </div>`
          : ''
      }

      ${
        p.layer !== 'ERASE_OVERLAY'
          ? `
        <div class="section">
          <div class="section-title">
            <span>${p.layer === 'UNDERLAY' ? 'RS2 Blended Underlays' : 'Shaped Overlays'}</span>
            <span>${mats.length}</span>
          </div>
          <div class="swatch-grid">
            ${mats
              .map(
                (m) => `
              <button class="swatch-btn ${activeMatId === m.id ? 'active' : ''}" data-mat="${m.id}" title="${m.name} (${m.key})">
                <span class="swatch-dot" style="background:${hexCss(m.hex)}"></span>
                <span class="swatch-label">${m.name}</span>
              </button>`
              )
              .join('')}
          </div>
        </div>`
          : ''
      }
    `;

    this.inspectorEl.querySelectorAll<HTMLButtonElement>('[data-layer]').forEach((btn) => {
      btn.onclick = () => {
        p.layer = btn.dataset.layer as PaintLayer;
        this.renderInspector();
      };
    });
    this.inspectorEl.querySelectorAll<HTMLButtonElement>('[data-bshape]').forEach((btn) => {
      btn.onclick = () => {
        p.brushShape = btn.dataset.bshape as 'CIRCLE' | 'SQUARE';
        this.renderInspector();
      };
    });
    const rInput = this.inspectorEl.querySelector<HTMLInputElement>('#pt-radius');
    if (rInput) {
      rInput.oninput = () => {
        p.radius = Number(rInput.value);
        this.updateSliderReadout(
          rInput,
          `${p.radius} (${p.radius === 0 ? '1 tile' : `${(p.radius * 2 + 1) * 5} ft`})`
        );
      };
    }
    const autoCb = this.inspectorEl.querySelector<HTMLInputElement>('#pt-autotile');
    if (autoCb) {
      autoCb.onchange = () => {
        p.autoTile = autoCb.checked;
        this.renderInspector();
      };
    }
    const resolveAllBtn = this.inspectorEl.querySelector<HTMLButtonElement>('#pt-resolve-all');
    if (resolveAllBtn) {
      resolveAllBtn.onclick = () => {
        this.controller.resolveAllAutoSeeds();
      };
    }
    this.inspectorEl.querySelectorAll<HTMLButtonElement>('[data-shape-id]').forEach((btn) => {
      btn.onclick = () => {
        p.overlayShape = Number(btn.dataset.shapeId);
        this.renderInspector();
      };
    });
    const rotBtn = this.inspectorEl.querySelector<HTMLButtonElement>('#pt-rot-btn');
    if (rotBtn) {
      rotBtn.onclick = () => {
        p.overlayRotation = (p.overlayRotation + 1) & 3;
        this.renderInspector();
      };
    }
    this.inspectorEl.querySelectorAll<HTMLButtonElement>('[data-mat]').forEach((btn) => {
      btn.onclick = () => {
        const id = Number(btn.dataset.mat);
        if (p.layer === 'UNDERLAY') p.underlayId = id;
        else p.overlayId = id;
        this.controller.syncHoleMarkersVisibility();
        this.renderInspector();
      };
    });
  }

  private renderCliffInspector(): void {
    const c = this.controller;
    const sub = c.cliffSubMode;
    const cl = c.cliff;
    const hb = c.holeBrush;
    const sb = c.shadowBrush;
    const cliffMats = [120, 110, 109, 111, 104].map((id) => getMaterial(id));
    const holeCount = c.grid.countHoles();

    this.inspectorEl.innerHTML = `
      <div class="section">
        <div class="section-title">
          <span>Penhascos e aberturas</span>
          <span>${sub === 'cliff' ? 'Rock Faces' : sub === 'hole' ? `${holeCount} holes` : 'Vertex AO'}</span>
        </div>
        <div class="grid-3">
          <button class="btn small ${sub === 'cliff' ? 'active' : ''}" data-csub="cliff" title="Paint faceted cliff rock faces on hillsides">Penhasco</button>
          <button class="btn small ${sub === 'hole' ? 'active' : ''}" data-csub="hole" title="Punch or fill terrain cutout holes (reveals Interior layer below)">Abertura</button>
          <button class="btn small ${sub === 'shadow' ? 'active' : ''}" data-csub="shadow" title="Paint dark ambient shadow into cave mouths & cliff bases">Sombra</button>
        </div>
      </div>

      ${
        sub === 'cliff'
          ? `
        <div class="section">
          <div class="section-title">Pincel de penhascos</div>
          <div class="grid-3">
            ${(['DETECT', 'FORCE', 'ERASE'] as TerrainCliffMode[])
              .map((m) => `<button class="btn small ${cl.mode === m ? 'active' : ''}" data-cmode="${m}">${m}</button>`)
              .join('')}
          </div>
          <div class="field">
            <div class="field-row"><span>Raio ([ / ])</span><strong>${cl.radius} tiles</strong></div>
            <input type="range" id="cl-radius" min="0" max="8" step="1" value="${cl.radius}" />
          </div>
          <div class="field">
            <div class="field-row"><span>Inclinação mínima</span><strong>${heightUnitsToFeet(cl.slopeThreshold).toFixed(1)} ft/tile</strong></div>
            <input type="range" id="cl-thresh" min="24" max="160" step="8" value="${cl.slopeThreshold}" />
          </div>
          <div class="swatch-grid">
            ${cliffMats
              .map(
                (m) => `
              <button class="swatch-btn ${cl.materialId === m.id ? 'active' : ''}" data-cmat="${m.id}">
                <span class="swatch-dot" style="background:${hexCss(m.hex)}"></span>
                <span class="swatch-label">${m.name}</span>
              </button>`
              )
              .join('')}
          </div>
          <div class="hint-box">
            <strong>Detectar</strong> applies faceted rock only on steep slopes. Use <strong>Rocha da caverna</strong> to match Greyvein stone seamlessly.
          </div>
        </div>`
          : sub === 'hole'
            ? `
        <div class="section">
          <div class="section-title">
            <span>Recorte do terreno</span>
            <span>${holeCount} holes</span>
          </div>
          <div class="grid-2">
            <button class="btn small ${hb.action === 'CUTOUT' ? 'active' : ''}" data-hact="CUTOUT">Abrir</button>
            <button class="btn small ${hb.action === 'RESTORE' ? 'active' : ''}" data-hact="RESTORE">Preencher</button>
          </div>
          <div class="grid-2">
            <button class="btn small ${hb.shape === 'CIRCLE' ? 'active' : ''}" data-hshape="CIRCLE">Círculo</button>
            <button class="btn small ${hb.shape === 'SQUARE' ? 'active' : ''}" data-hshape="SQUARE">Quadrado</button>
          </div>
          <div class="field">
            <div class="field-row"><span>Raio ([ / ])</span><strong>${hb.radius} (${hb.radius === 0 ? '1 tile' : `${(hb.radius * 2 + 1) * 5} ft`})</strong></div>
            <input type="range" id="hl-radius" min="0" max="6" step="1" value="${hb.radius}" />
          </div>
          <button class="btn small" id="hl-restore-all" ${holeCount === 0 ? 'disabled' : ''}>Restore All Holes (${holeCount})</button>
          <div class="hint-box">
            Punch a 1–2 tile entrance opening on <strong>Superfície</strong> without changing your hill's shape — the <strong>Interior</strong> layer sits directly below (press <strong>L</strong> to switch layers). Hold <strong>Shift</strong> to fill restore.
          </div>
        </div>`
            : `
        <div class="section">
          <div class="section-title">
            <span>Sombras dos vértices</span>
            <span>${sb.action === 'DARKEN' ? 'Darken' : 'Erase'}</span>
          </div>
          <div class="grid-2">
            <button class="btn small ${sb.action === 'DARKEN' ? 'active' : ''}" data-sact="DARKEN">Escurecer</button>
            <button class="btn small ${sb.action === 'LIGHTEN' ? 'active' : ''}" data-sact="LIGHTEN">Clarear</button>
          </div>
          <div class="grid-2">
            <button class="btn small ${sb.shape === 'CIRCLE' ? 'active' : ''}" data-sshape="CIRCLE">Círculo</button>
            <button class="btn small ${sb.shape === 'SQUARE' ? 'active' : ''}" data-sshape="SQUARE">Quadrado</button>
          </div>
          <div class="field">
            <div class="field-row"><span>Raio ([ / ])</span><strong>${sb.radius} tiles</strong></div>
            <input type="range" id="sh-radius" min="0" max="8" step="1" value="${sb.radius}" />
          </div>
          <div class="field">
            <div class="field-row"><span>Intensidade</span><strong>${Math.round(sb.strength * 100)}%</strong></div>
            <input type="range" id="sh-str" min="0.1" max="1.0" step="0.05" value="${sb.strength}" />
          </div>
          <div class="field">
            <div class="field-row"><span>Escuridão máxima</span><strong>${Math.round(sb.maxDarkness * 100)}%</strong></div>
            <input type="range" id="sh-max" min="0.2" max="1.0" step="0.05" value="${sb.maxDarkness}" />
          </div>
          <button class="btn small" id="sh-clear-all">Limpar sombras pintadas</button>
          <div class="hint-box">
            Brush soft recessed shadow onto cave mouths, cliff bases, and under overhangs. Hold <strong>Shift</strong> to lighten.
          </div>
        </div>`
      }

      <div class="section">
        <div class="section-title">
          <span>Camada interna</span>
          <span id="cl-int-depth-badge">${c.activeLayer === 'interior' ? 'Active' : `-${c.interiorDepthFeet} ft`}</span>
        </div>
        <div class="grid-2">
          <button class="btn small ${c.activeLayer === 'surface' ? 'active' : ''}" data-clayer="surface">Superfície</button>
          <button class="btn small ${c.activeLayer === 'interior' ? 'active' : ''}" data-clayer="interior">Caverna</button>
        </div>
        <div class="field">
          <div class="field-row"><span>Profundidade da caverna</span><strong>-${c.interiorDepthFeet} ft</strong></div>
          <input type="range" id="cl-int-depth" min="6" max="30" step="2" value="${c.interiorDepthFeet}" />
        </div>
        <div class="hint-box">
          Your <strong>Superfície</strong> terrain keeps its exact shape and acts naturally as the cave roof. Switch to <strong>Interior</strong> (<strong>L</strong>) to sculpt, paint, and furnish caves underneath.
        </div>
      </div>
    `;

    this.inspectorEl.querySelectorAll<HTMLButtonElement>('[data-csub]').forEach((btn) => {
      btn.onclick = () => { c.setCliffSubMode(btn.dataset.csub as CliffSubMode); };
    });
    this.inspectorEl.querySelectorAll<HTMLButtonElement>('[data-clayer]').forEach((btn) => {
      btn.onclick = () => { c.setActiveLayer(btn.dataset.clayer as MapLayerId); };
    });
    const depthEl = this.inspectorEl.querySelector<HTMLInputElement>('#cl-int-depth');
    if (depthEl) {
      depthEl.oninput = () => {
        const wasDirty = c.isDirty;
        c.setInteriorDepthFeet(Number(depthEl.value), false);
        this.updateSliderReadout(depthEl, `-${c.interiorDepthFeet} ft`);
        const badge = this.inspectorEl.querySelector<HTMLElement>('#cl-int-depth-badge');
        if (badge && c.activeLayer !== 'interior') {
          badge.textContent = `-${c.interiorDepthFeet} ft`;
        }
        if (!wasDirty && c.isDirty) this.renderTopbar();
      };
    }

    // Cliff Brush bindings
    this.inspectorEl.querySelectorAll<HTMLButtonElement>('[data-cmode]').forEach((btn) => {
      btn.onclick = () => {
        cl.mode = btn.dataset.cmode as TerrainCliffMode;
        this.renderInspector();
      };
    });
    this.inspectorEl.querySelectorAll<HTMLButtonElement>('[data-cmat]').forEach((btn) => {
      btn.onclick = () => {
        cl.materialId = Number(btn.dataset.cmat);
        this.renderInspector();
      };
    });
    const rEl = this.inspectorEl.querySelector<HTMLInputElement>('#cl-radius');
    if (rEl) {
      rEl.oninput = () => {
        cl.radius = Number(rEl.value);
        this.updateSliderReadout(rEl, `${cl.radius} tiles`);
      };
    }
    const tEl = this.inspectorEl.querySelector<HTMLInputElement>('#cl-thresh');
    if (tEl) {
      tEl.oninput = () => {
        cl.slopeThreshold = Number(tEl.value);
        this.updateSliderReadout(tEl, `${heightUnitsToFeet(cl.slopeThreshold).toFixed(1)} ft/tile`);
      };
    }

    // Hole Brush bindings
    this.inspectorEl.querySelectorAll<HTMLButtonElement>('[data-hact]').forEach((btn) => {
      btn.onclick = () => {
        hb.action = btn.dataset.hact as 'CUTOUT' | 'RESTORE';
        this.renderInspector();
      };
    });
    this.inspectorEl.querySelectorAll<HTMLButtonElement>('[data-hshape]').forEach((btn) => {
      btn.onclick = () => {
        hb.shape = btn.dataset.hshape as 'CIRCLE' | 'SQUARE';
        this.renderInspector();
      };
    });
    const hlRad = this.inspectorEl.querySelector<HTMLInputElement>('#hl-radius');
    if (hlRad) {
      hlRad.oninput = () => {
        hb.radius = Number(hlRad.value);
        this.updateSliderReadout(
          hlRad,
          `${hb.radius} (${hb.radius === 0 ? '1 tile' : `${(hb.radius * 2 + 1) * 5} ft`})`
        );
      };
    }
    const hlRestore = this.inspectorEl.querySelector<HTMLButtonElement>('#hl-restore-all');
    if (hlRestore) {
      hlRestore.onclick = () => { c.restoreAllHoles(); };
    }

    // Shadow / AO Brush bindings
    this.inspectorEl.querySelectorAll<HTMLButtonElement>('[data-sact]').forEach((btn) => {
      btn.onclick = () => {
        sb.action = btn.dataset.sact as 'DARKEN' | 'LIGHTEN';
        this.renderInspector();
      };
    });
    this.inspectorEl.querySelectorAll<HTMLButtonElement>('[data-sshape]').forEach((btn) => {
      btn.onclick = () => {
        sb.shape = btn.dataset.sshape as 'CIRCLE' | 'SQUARE';
        this.renderInspector();
      };
    });
    const shRad = this.inspectorEl.querySelector<HTMLInputElement>('#sh-radius');
    if (shRad) {
      shRad.oninput = () => {
        sb.radius = Number(shRad.value);
        this.updateSliderReadout(shRad, `${sb.radius} tiles`);
      };
    }
    const shStr = this.inspectorEl.querySelector<HTMLInputElement>('#sh-str');
    if (shStr) {
      shStr.oninput = () => {
        sb.strength = Number(shStr.value);
        this.updateSliderReadout(shStr, `${Math.round(sb.strength * 100)}%`);
      };
    }
    const shMax = this.inspectorEl.querySelector<HTMLInputElement>('#sh-max');
    if (shMax) {
      shMax.oninput = () => {
        sb.maxDarkness = Number(shMax.value);
        this.updateSliderReadout(shMax, `${Math.round(sb.maxDarkness * 100)}%`);
      };
    }
    const shClear = this.inspectorEl.querySelector<HTMLButtonElement>('#sh-clear-all');
    if (shClear) {
      shClear.onclick = () => { c.clearAllVertexShadows(); };
    }
  }

  private renderAssetInspector(): void {
    const a = this.controller.assetTool;
    const mgr = this.controller.assets;
    const packs = mgr.getPacks();
    const packCounts = countAssetsByPack(mgr.entries);
    const availableCategories = getAvailableCategories(mgr.entries, this.assetPackFilter);
    if (this.assetCategoryFilter !== 'ALL' && !availableCategories.includes(this.assetCategoryFilter)) {
      this.assetCategoryFilter = 'ALL';
    }
    const selectedProps = this.controller.getSelectedPlacedProps();
    const isMultiSelect = selectedProps.length > 1;
    const selectedProp = mgr.getById(a.selectedPlacedId);
    const sameTypeCount = selectedProp
      ? mgr.placedAssets.filter((p) => p.entry.key === selectedProp.entry.key).length
      : 0;
    const multiSummary = (() => {
      if (!isMultiSelect) return '';
      const counts = new Map<string, number>();
      for (const p of selectedProps) {
        counts.set(p.entry.name, (counts.get(p.entry.name) ?? 0) + 1);
      }
      const entries = [...counts.entries()].sort((x, y) => y[1] - x[1]);
      const head = entries.slice(0, 3).map(([name, count]) => `${count}× ${escapeHtml(name)}`);
      if (entries.length > 3) {
        head.push(`+${entries.length - 3} more`);
      }
      return head.join(' · ');
    })();
    const anySelectedElevated = selectedProps.some((p) => Math.abs(p.yOffsetFeet) > 0.1);

    const filtered = this.getFilteredCatalogAssets();
    const visibleSlice = filtered.slice(0, this.assetVisibleLimit);
    const remainingCount = Math.max(0, filtered.length - visibleSlice.length);
    const selectedAsset = a.selectedAsset;
    const selectedFilteredIndex = selectedAsset
      ? filtered.findIndex((entry) => entry.key === selectedAsset.key)
      : -1;
    const recentEntries = this.recentAssetKeys
      .map((key) => mgr.entries.find((entry) => entry.key === key))
      .filter((entry): entry is WorldLabAssetEntry => entry !== undefined);
    const hasActiveFilters =
      this.assetPackFilter !== 'ALL' ||
      this.assetCategoryFilter !== 'ALL' ||
      this.assetRoleFilter !== 'ALL' ||
      this.assetSearch.trim().length > 0;
    const scalePresets = [0.5, 0.75, 1.0, 1.5, 2.0, 3.0];

    const activeLayer = this.controller.activeLayer;
    const layerLabel = activeLayer === 'interior' ? 'Interior' : 'Superfície';
    const layerPlacedCount = mgr.getPlacedForLayer(activeLayer).length;

    this.inspectorEl.innerHTML = `
      <div class="section">
        <div class="section-title">
          <span>Objetos</span>
          <span>${layerPlacedCount} on ${layerLabel}</span>
        </div>
        <div class="grid-3">
          <button class="btn small ${a.subMode === 'place' ? 'active' : ''}" data-asub="place" title="Hover shows live 3D ghost preview; click places asset">Colocar</button>
          <button class="btn small ${a.subMode === 'select' ? 'active' : ''}" data-asub="select" title="Click to select · Shift+Click to toggle · Drag empty space to box-select multiple props">Selecionar</button>
          <button class="btn small ${a.subMode === 'replace' ? 'active' : ''}" data-asub="replace" title="Click any placed prop to swap it with the selected catalog model">Trocar</button>
        </div>
        <div class="grid-4">
          <button class="btn small ${a.snapMode === 'center' ? 'active' : ''}" data-snap="center" title="Snap to tile/footprint center">Centro</button>
          <button class="btn small ${a.snapMode === 'corner' ? 'active' : ''}" data-snap="corner" title="Snap to tile vertex corner">Canto</button>
          <button class="btn small ${a.snapMode === 'wall' ? 'active' : ''}" data-snap="wall" title="WorldLab Wall-Decoration snap: attach to wall faces or tile edges at authored mount height">Parede</button>
          <button class="btn small ${a.snapMode === 'free' ? 'active' : ''}" data-snap="free" title="Free continuous placement">Livre</button>
        </div>
        ${
          a.snapMode !== 'wall'
            ? `
          <label class="checkbox-row" title="Raycast against placed models to stack towers, roofs, crates, or braziers flush on top">
            <input type="checkbox" id="as-stack" ${a.stackOnModels ? 'checked' : ''} />
            <span>Stack on Models (fit onto tops · green frame)</span>
          </label>`
            : ''
        }
        <label class="checkbox-row" title="Place model purely as visual decoration, disabling all floor and obstacle collision">
          <input type="checkbox" id="as-decoration" ${a.decoration ? 'checked' : ''} />
          <span>Decoração sem colisão</span>
        </label>
        ${
          a.snapMode === 'wall'
            ? `
          <div class="field">
            <div class="field-row"><span>Decoração de parede</span><strong>Montagem</strong></div>
            <div class="grid-2">
              <button class="btn small ${a.wallDecorMode === 'straight_offset' ? 'active' : ''}" data-wmode="straight_offset" title="Offset outward by supporting wall thickness">Distância da parede</button>
              <button class="btn small ${a.wallDecorMode === 'straight_no_offset' ? 'active' : ''}" data-wmode="straight_no_offset" title="Flush directly on tile edge / wall face">Rente</button>
              <button class="btn small ${a.wallDecorMode === 'diagonal_offset' ? 'active' : ''}" data-wmode="diagonal_offset" title="Diagonal wall outer face (+45°)">Exterior</button>
              <button class="btn small ${a.wallDecorMode === 'diagonal_no_offset' ? 'active' : ''}" data-wmode="diagonal_no_offset" title="Diagonal wall inner face (+225°)">Interior</button>
            </div>
          </div>
          <div class="field">
            <div class="field-row"><span>Alinhamento</span><strong>${a.wallEdgeAlign === 'corner' ? 'Corner' : 'Center'}</strong></div>
            <div class="grid-2">
              <button class="btn small ${a.wallEdgeAlign === 'center' ? 'active' : ''}" data-walign="center" title="Center along the hovered tile edge (1-tile / odd-width models)">Centro</button>
              <button class="btn small ${a.wallEdgeAlign === 'corner' ? 'active' : ''}" data-walign="corner" title="Snap to tile corner along the edge (2-tile / even-width models)">Canto</button>
            </div>
          </div>
          <div class="field">
            <div class="field-row"><span>Distância adicional</span><strong>${a.wallOffsetFeet >= 0 ? '+' : ''}${a.wallOffsetFeet.toFixed(1)} ft</strong></div>
            <input type="range" id="as-woff" min="-1" max="2" step="0.2" value="${a.wallOffsetFeet}" />
          </div>
          <div class="hint-box">
            Hover any placed <strong>wall, tower, or passage</strong> (amber frame) or tile edge (cyan frame) to mount torches, cressets, banners, canopies, and signs at authored height.
          </div>`
            : ''
        }
      </div>

      ${
        isMultiSelect
          ? `
        <div class="section">
          <div class="section-title">
            <span>Objetos selecionados</span>
            <span>${selectedProps.length} selected</span>
          </div>
          <div class="hint-box" style="margin-bottom:6px">
            ${multiSummary}
          </div>
          <div class="grid-2">
            <button class="btn small" id="as-replace-one" ${a.selectedAsset ? '' : 'disabled'} title="Swap all ${selectedProps.length} selected props with '${escapeHtml(a.selectedAsset?.name ?? '')}'">
              Replace Selected (${selectedProps.length})
            </button>
            <button class="btn small" id="as-select-all" ${layerPlacedCount === 0 ? 'disabled' : ''} title="Select all placed props on ${layerLabel} (Ctrl+A)">
              Select All (${layerPlacedCount})
            </button>
          </div>
          <label class="checkbox-row">
            <input type="checkbox" id="as-keep-scale" ${a.preserveScaleOnReplace ? 'checked' : ''} />
            <span>Manter tamanho ao trocar</span>
          </label>
          <div class="grid-3">
            <button class="btn small" id="as-dup" title="Duplicate selected group (Ctrl+D)">Duplicate (${selectedProps.length})</button>
            <button class="btn small danger" id="as-del-sel" title="Delete all selected props (Del)">Delete (${selectedProps.length})</button>
            <button class="btn small" id="as-desel" title="Clear selection (Esc)">Desmarcar</button>
          </div>
          ${
            anySelectedElevated
              ? `<button class="btn small" id="as-drop-ground" title="Reset elevation offset to 0 ft on all selected props">Colocar todos no chão</button>`
              : ''
          }
        </div>`
          : selectedProp
            ? `
        <div class="section">
          <div class="section-title">
            <span>Objeto selecionado</span>
            <span>(${selectedProp.tileX.toFixed(1)}, ${selectedProp.tileZ.toFixed(1)})</span>
          </div>
          <div class="field-row">
            <strong>${escapeHtml(selectedProp.entry.name)}</strong>
            <span class="cat-badge">${selectedProp.entry.nominalWidthTiles}×${selectedProp.entry.nominalLengthTiles} (${selectedProp.entry.nominalWidthTiles * 5}×${selectedProp.entry.nominalLengthTiles * 5} ft)</span>
          </div>
          ${
            isCaveMouthEntry(selectedProp.entry) || selectedProp.caveVoidEnabled
              ? `
            <label class="checkbox-row" title="Optional unlit pitch-black receding tunnel shell for dead-end scenic entrances">
              <input type="checkbox" id="as-sel-void" ${selectedProp.caveVoidEnabled ? 'checked' : ''} />
              <span>Fundo escuro de caverna</span>
            </label>`
              : ''
          }
          ${
            (() => {
              const lightProfile = classifyPropLightSource(selectedProp.entry);
              if (!lightProfile) return '';
              const currentColor = sanitizeHexColor(selectedProp.lightColor, hexCss(lightProfile.color));
              return `
            <div class="color-row">
              <span>Cor da luz</span>
              <span style="display:flex;align-items:center;gap:6px">
                <input type="color" id="as-prop-light-col" value="${currentColor}" />
                ${
                  selectedProp.lightColor
                    ? `<button class="btn small" id="as-prop-light-reset" title="Restaurar a cor padrão">Restaurar</button>`
                    : ''
                }
              </span>
            </div>`;
            })()
          }
          <div class="grid-2">
            <button class="btn small" id="as-replace-one" ${a.selectedAsset ? '' : 'disabled'} title="Swap this prop in-place with '${escapeHtml(a.selectedAsset?.name ?? '')}'">
              Replace w/ Pick
            </button>
            <button class="btn small" id="as-replace-all" ${a.selectedAsset ? '' : 'disabled'} title="Swap all ${sameTypeCount} '${escapeHtml(selectedProp.entry.name)}' props on the map">
              Replace All (${sameTypeCount})
            </button>
          </div>
          <label class="checkbox-row">
            <input type="checkbox" id="as-keep-scale" ${a.preserveScaleOnReplace ? 'checked' : ''} />
            <span>Manter tamanho ao trocar</span>
          </label>
          <div class="grid-3">
            <button class="btn small" id="as-dup">Duplicar</button>
            <button class="btn small danger" id="as-del-sel">Excluir</button>
            <button class="btn small" id="as-desel">Desmarcar</button>
          </div>
          ${
            Math.abs(selectedProp.yOffsetFeet) > 0.1
              ? `<button class="btn small" id="as-drop-ground" title="Reset elevation offset to 0 ft">Drop to Ground (currently ${selectedProp.yOffsetFeet >= 0 ? '+' : ''}${selectedProp.yOffsetFeet.toFixed(1)} ft)</button>`
              : ''
          }
        </div>`
            : a.subMode === 'select'
              ? `
        <div class="section">
          <div class="section-title">
            <span>Seleção múltipla</span>
            <span>${layerPlacedCount} on ${layerLabel}</span>
          </div>
          <div class="hint-box" style="margin-bottom:6px">
            <strong>Click</strong> a prop, <strong>Shift+Click</strong> to toggle, or <strong>drag a box</strong> on empty space to select multiple objects.
          </div>
          <button class="btn small" id="as-select-all" style="width:100%" ${layerPlacedCount === 0 ? 'disabled' : ''} title="Select all placed props on ${layerLabel} (Ctrl+A)">
            Select All on ${layerLabel} (${layerPlacedCount})
          </button>
        </div>`
              : ''
      }

      <div class="section">
        <button type="button" class="section-title section-toggle" id="as-toggle-transform" aria-expanded="${!this.assetTransformCollapsed}">
          <span>${this.assetTransformCollapsed ? '▸' : '▾'} Resize & Transform</span>
          <span>${this.assetTransformCollapsed ? `${a.scaleX.toFixed(2)}× · ${Math.round(a.rotationDegrees)}°` : selectedProp ? 'Live Edit' : 'Ghost Preview'}</span>
        </button>
        ${
          this.assetTransformCollapsed
            ? ''
            : `
        <div class="field">
          <div class="field-row"><span>Escala</span></div>
          <select id="as-scale-policy">
            <option value="auto_dnd" ${a.scalePolicy === 'auto_dnd' ? 'selected' : ''}>Automática (grade de 5 ft)</option>
            <option value="tile_1_5m" ${a.scalePolicy === 'tile_1_5m' ? 'selected' : ''}>Por célula (1,5 m / 5 ft)</option>
            <option value="metric_1_0m" ${a.scalePolicy === 'metric_1_0m' ? 'selected' : ''}>Original (1 m)</option>
          </select>
        </div>

        <div class="grid-3">
          ${scalePresets
            .map(
              (preset) =>
                `<button class="btn small ${Math.abs(a.scaleX - preset) < 0.02 && a.uniformScale ? 'active' : ''}" data-spreset="${preset}">${preset}×</button>`
            )
            .join('')}
        </div>

        <label class="checkbox-row">
          <input type="checkbox" id="as-uniform" ${a.uniformScale ? 'checked' : ''} />
          <span>Escala uniforme ([ / ] ou − / +)</span>
        </label>

        ${
          a.uniformScale
            ? `
          <div class="field">
            <div class="field-row"><span>Escala uniforme</span><strong>${a.scaleX.toFixed(2)}×</strong></div>
            <input type="range" id="as-scale-u" min="0.2" max="4.0" step="0.05" value="${a.scaleX}" />
          </div>`
            : `
          <div class="field">
            <div class="field-row"><span>Largura (X)</span><strong>${a.scaleX.toFixed(2)}×</strong></div>
            <input type="range" id="as-scale-x" min="0.2" max="4.0" step="0.05" value="${a.scaleX}" />
          </div>
          <div class="field">
            <div class="field-row"><span>Altura (Y)</span><strong>${a.scaleY.toFixed(2)}×</strong></div>
            <input type="range" id="as-scale-y" min="0.2" max="4.0" step="0.05" value="${a.scaleY}" />
          </div>
          <div class="field">
            <div class="field-row"><span>Profundidade (Z)</span><strong>${a.scaleZ.toFixed(2)}×</strong></div>
            <input type="range" id="as-scale-z" min="0.2" max="4.0" step="0.05" value="${a.scaleZ}" />
          </div>`
        }

        <div class="grid-2" style="margin-bottom:6px">
          <button
            class="btn small ${a.flipX ? 'active' : ''}"
            id="as-flip-x"
            title="Mirror prop horizontally along its local X axis (F)"
          >
            Flip Horizontal (F)${a.flipX ? ' ✓' : ''}
          </button>
          <button
            class="btn small ${a.showRotationGizmo ? 'active' : ''}"
            id="as-gizmo-toggle"
            title="Show or hide 3D axis rotation gizmo on selected prop (G)"
          >
            3D Gizmo (G)${a.showRotationGizmo ? ' ✓' : ''}
          </button>
        </div>

        <div class="field">
          <div class="field-row">
            <span><strong style="color:#42eb70">Y</strong> Yaw (R / Shift+R)</span>
            <strong>${Math.round(a.rotationDegrees)}°</strong>
          </div>
          <input type="range" id="as-rot-slider" min="0" max="355" step="5" value="${Math.round(a.rotationDegrees)}" />
          <div class="grid-3">
            <button class="btn small" id="as-rot-90">+90°</button>
            <button class="btn small" id="as-rot-15">+15°</button>
            <button class="btn small" id="as-rot-0">0°</button>
          </div>
        </div>

        <div class="field">
          <div class="field-row">
            <span><strong style="color:#f54747">X</strong> Pitch (X / Shift+X)</span>
            <strong>${Math.round(a.rotationXDegrees)}°</strong>
          </div>
          <input type="range" id="as-rot-x-slider" min="0" max="355" step="5" value="${Math.round(a.rotationXDegrees)}" />
          <div class="grid-3">
            <button class="btn small" id="as-rot-x-90">+90°</button>
            <button class="btn small" id="as-rot-x-15">+15°</button>
            <button class="btn small" id="as-rot-x-0">0°</button>
          </div>
        </div>

        <div class="field">
          <div class="field-row">
            <span><strong style="color:#4d9eff">Z</strong> Roll (Z / Shift+Z)</span>
            <strong>${Math.round(a.rotationZDegrees)}°</strong>
          </div>
          <input type="range" id="as-rot-z-slider" min="0" max="355" step="5" value="${Math.round(a.rotationZDegrees)}" />
          <div class="grid-3">
            <button class="btn small" id="as-rot-z-90">+90°</button>
            <button class="btn small" id="as-rot-z-15">+15°</button>
            <button class="btn small" id="as-rot-z-0">0°</button>
          </div>
        </div>

        ${
          a.rotationDegrees !== 0 || a.rotationXDegrees !== 0 || a.rotationZDegrees !== 0
            ? `<button class="btn small" id="as-rot-reset-all" style="width:100%;margin-bottom:6px">Zerar rotação</button>`
            : ''
        }

        ${
          selectedProp && a.showRotationGizmo
            ? `<div class="hint-box" style="margin-bottom:6px">Drag the <strong style="color:#f54747">X</strong>, <strong style="color:#42eb70">Y</strong>, or <strong style="color:#4d9eff">Z</strong> gizmo rings in the viewport to rotate directly (hold <strong>Shift</strong> for 15° snap).</div>`
            : ''
        }

        <div class="field">
          <div class="field-row"><span>Elevação relativa</span><strong>${(selectedProp ? selectedProp.yOffsetFeet : a.yOffsetFeet) >= 0 ? '+' : ''}${(selectedProp ? selectedProp.yOffsetFeet : a.yOffsetFeet).toFixed(1)} ft</strong></div>
          <input type="range" id="as-yoff" min="-10" max="40" step="0.5" value="${selectedProp ? selectedProp.yOffsetFeet : a.yOffsetFeet}" />
        </div>

        <div class="grid-2">
          <button class="btn small" id="as-undo">Desfazer último objeto</button>
          <button class="btn small danger" id="as-clear">Clear ${layerLabel}</button>
        </div>`
        }
      </div>

      <div class="section" id="as-library-section">
        <div class="section-title">
          <span>Modelos 3D locais</span>
          <span class="asset-title-actions">
            <span>${filtered.length} / ${mgr.entries.length}</span>
            <span class="asset-view-toggle" role="group" aria-label="Library view mode">
              <button type="button" class="btn tiny ${this.assetViewMode === 'list' ? 'active' : ''}" data-aview="list" title="List view">Lista</button>
              <button type="button" class="btn tiny ${this.assetViewMode === 'grid' ? 'active' : ''}" data-aview="grid" title="Thumbnail grid view">Grade</button>
            </span>
            ${hasActiveFilters ? `<button type="button" class="btn tiny" id="as-reset-filters" title="Limpar filtros e busca">Limpar</button>` : ''}
          </span>
        </div>
        <div class="grid-2">
          <button class="btn small" id="as-add-folder" ${this.assetFoldersBusy ? 'disabled' : ''}>+ Add Folder</button>
          <button class="btn small" id="as-reload-folders" ${this.assetFoldersBusy ? 'disabled' : ''}>Recarregar</button>
        </div>
        ${
          this.assetFolders.length > 0
            ? `<div class="field" style="gap:4px">
                ${this.assetFolders
                  .map(
                    (f) => `
                  <div class="field-row" style="gap:6px;align-items:center" title="${escapeHtml(f.path)}">
                    <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1">${escapeHtml(f.name)}${f.exists ? '' : ' (missing)'}</span>
                    <button class="btn small" style="padding:2px 6px" data-remove-folder="${escapeHtml(f.path)}" title="Remove folder">×</button>
                  </div>`
                  )
                  .join('')}
              </div>`
            : ''
        }

        <div id="as-index-status" class="asset-index-status" hidden>
          <span role="status"></span>
          <progress aria-label="Indexação dos modelos 3D"></progress>
        </div>
        <div class="asset-active-card">
          <div class="asset-active-head">
            ${this.renderAssetThumbHtml(selectedAsset, 'active-thumb')}
            <div class="asset-active-info">
              <div class="asset-active-name" title="${selectedAsset ? escapeHtml(selectedAsset.name) : 'No model selected'}">
                ${selectedAsset ? escapeHtml(selectedAsset.name) : 'No model selected'}
              </div>
              <div class="asset-active-meta">
                ${
                  selectedAsset
                    ? `<span>${escapeHtml(selectedAsset.pack)} · ${selectedAsset.nominalWidthTiles}×${selectedAsset.nominalLengthTiles} tile (${selectedAsset.nominalWidthTiles * 5}×${selectedAsset.nominalLengthTiles * 5} ft)</span>`
                    : `<span>Escolha um modelo</span>`
                }
              </div>
            </div>
          </div>
          <div class="asset-active-nav">
            <button type="button" class="btn small" id="as-prev" ${filtered.length === 0 ? 'disabled' : ''} title="Previous model in list (,)">‹</button>
            <span class="asset-nav-pos" title="Position in current filtered list">
              ${selectedFilteredIndex >= 0 ? `${selectedFilteredIndex + 1}/${filtered.length}` : selectedAsset ? 'hidden' : `0/${filtered.length}`}
            </span>
            <button type="button" class="btn small" id="as-next" ${filtered.length === 0 ? 'disabled' : ''} title="Next model in list (.)">›</button>
            <button type="button" class="btn small" id="as-locate" ${selectedAsset ? '' : 'disabled'} title="Scroll to selected model in library (clears filters if hidden)">Localizar</button>
          </div>
        </div>

        ${
          recentEntries.length > 1
            ? `
          <div class="asset-recent-strip">
            <span class="asset-recent-label">Recentes</span>
            <div class="asset-recent-chips">
              ${recentEntries
                .map(
                  (entry) => `
                <button type="button" class="asset-recent-chip ${selectedAsset?.key === entry.key ? 'active' : ''}" data-recent-key="${escapeHtml(entry.key)}" title="${escapeHtml(entry.name)} (${escapeHtml(entry.pack)})">
                  ${escapeHtml(entry.name)}
                </button>`
                )
                .join('')}
            </div>
          </div>`
            : ''
        }

        <select id="as-pack">
          <option value="ALL" ${this.assetPackFilter === 'ALL' ? 'selected' : ''}>All Packs (${mgr.entries.length})</option>
          ${packs
            .map(
              (pk) =>
                `<option value="${escapeHtml(pk)}" ${this.assetPackFilter === pk ? 'selected' : ''}>${escapeHtml(pk)} (${packCounts.get(pk) ?? 0})</option>`
            )
            .join('')}
        </select>

        ${
          availableCategories.length > 1
            ? `
          <div class="asset-cat-pills">
            <button type="button" class="btn tiny ${this.assetCategoryFilter === 'ALL' ? 'active' : ''}" data-acat="ALL">Todos</button>
            ${availableCategories
              .map(
                (cat) =>
                  `<button type="button" class="btn tiny ${this.assetCategoryFilter === cat ? 'active' : ''}" data-acat="${cat}">${getCategoryShortLabel(cat)}</button>`
              )
              .join('')}
          </div>`
            : ''
        }

        <div class="grid-3">
          <button type="button" class="btn small ${this.assetRoleFilter === 'ALL' ? 'active' : ''}" data-arole="ALL">Todos</button>
          <button type="button" class="btn small ${this.assetRoleFilter === 'WALL' ? 'active' : ''}" data-arole="WALL">Decoração</button>
          <button type="button" class="btn small ${this.assetRoleFilter === 'ANIM' ? 'active' : ''}" data-arole="ANIM">Animados</button>
        </div>

        <div class="asset-search-wrap">
          <input type="text" id="as-search" placeholder="Search 3D models (GLB/FBX/OBJ, e.g. stone wall) · /" value="${escapeHtml(this.assetSearch)}" />
          ${this.assetSearch.length > 0 ? `<button type="button" class="asset-search-clear" id="as-search-clear" title="Clear search (Esc)">×</button>` : ''}
        </div>

        <div class="asset-list ${this.assetViewMode === 'grid' ? 'grid-view' : ''} ${this.assetTransformCollapsed ? 'expanded' : ''}">
          ${
            visibleSlice.length === 0
              ? `<div class="hint-box">No matching 3D models.${hasActiveFilters ? ' Try clearing filters or search.' : ' Add a folder with .glb, .fbx, or .obj files.'}</div>`
              : visibleSlice
                  .map((entry) => {
                    const isWall = isWallDecorEntry(entry);
                    const animKind = classifyAmbientAnimation(entry);
                    const activeCls = selectedAsset?.key === entry.key ? 'active' : '';
                    if (this.assetViewMode === 'grid') {
                      return `
                  <button type="button" class="asset-item grid-card ${activeCls}" data-asset-key="${escapeHtml(entry.key)}" title="${escapeHtml(entry.name)} · ${escapeHtml(entry.pack)} (${entry.nominalWidthTiles}×${entry.nominalLengthTiles} tile)">
                    ${this.renderAssetThumbHtml(entry, 'grid-thumb')}
                    <div class="asset-grid-name">${escapeHtml(entry.name)}</div>
                    <div class="asset-grid-meta">
                      <span>${entry.nominalWidthTiles}×${entry.nominalLengthTiles}</span>
                      <span class="badge-row">
                        ${isWall ? `<span class="cat-badge wall">W</span>` : ''}
                        ${animKind !== 'none' ? `<span class="cat-badge anim">A</span>` : ''}
                        <span class="cat-badge">${getCategoryShortLabel(entry.category)}</span>
                      </span>
                    </div>
                  </button>`;
                    }
                    return `
                  <button type="button" class="asset-item list-row ${activeCls}" data-asset-key="${escapeHtml(entry.key)}">
                    ${this.renderAssetThumbHtml(entry, 'list-thumb')}
                    <div class="asset-item-body">
                      <div class="asset-item-top">
                        <span class="asset-item-name">${escapeHtml(entry.name)}</span>
                        <span class="badge-row">
                          ${isWall ? `<span class="cat-badge wall" title="Wall-mounted decoration">PAREDE</span>` : ''}
                          ${animKind !== 'none' ? `<span class="cat-badge anim" title="Embedded 3D animation">ANIM</span>` : ''}
                          <span class="cat-badge">${escapeHtml(entry.category)}</span>
                        </span>
                      </div>
                      <div class="asset-item-meta">
                        <span>${escapeHtml(entry.pack)}</span>
                        <span>${entry.nominalWidthTiles}×${entry.nominalLengthTiles} tile · ${entry.nominalWidthTiles * 5}×${entry.nominalLengthTiles * 5} ft</span>
                      </div>
                    </div>
                  </button>`;
                  })
                  .join('') +
                (remainingCount > 0
                  ? `
                <div class="asset-list-more">
                  <button type="button" class="btn small" id="as-load-more">Show +${Math.min(ASSET_PAGE_SIZE, remainingCount)} more (${remainingCount} left)</button>
                  <button type="button" class="btn small" id="as-show-all">Ver todos</button>
                </div>`
                  : '')
          }
        </div>
        <div class="hint-box">
          <strong>Navigate:</strong> <code>,</code> / <code>.</code> prev/next model · <code>/</code> search · <strong>Place:</strong> live 3D ghost · <strong>Alt+Click:</strong> delete.
        </div>
      </div>
    `;

    this.inspectorEl.querySelectorAll<HTMLButtonElement>('[data-asub]').forEach((btn) => {
      btn.onclick = () => {
        a.subMode = btn.dataset.asub as AssetSubMode;
        this.controller.refreshAssetPreview();
        this.renderInspector();
      };
    });
    const selVoidCb = this.inspectorEl.querySelector<HTMLInputElement>('#as-sel-void');
    if (selVoidCb && selectedProp) {
      selVoidCb.onchange = () => {
        this.controller.setPlacedCaveVoid(selectedProp.id, selVoidCb.checked);
      };
    }
    this.inspectorEl.querySelectorAll<HTMLButtonElement>('[data-snap]').forEach((btn) => {
      btn.onclick = () => {
        a.snapMode = btn.dataset.snap as 'center' | 'corner' | 'wall' | 'free';
        this.controller.refreshAssetPreview();
        this.renderInspector();
      };
    });
    const stackCb = this.inspectorEl.querySelector<HTMLInputElement>('#as-stack');
    if (stackCb) {
      stackCb.onchange = () => {
        a.stackOnModels = stackCb.checked;
        this.controller.refreshAssetPreview();
      };
    }
    const decorationCb = this.inspectorEl.querySelector<HTMLInputElement>('#as-decoration');
    if (decorationCb) {
      decorationCb.onchange = () => {
        this.controller.setAssetDecoration(decorationCb.checked);
        this.renderInspector();
      };
    }
    const dropGroundBtn = this.inspectorEl.querySelector<HTMLButtonElement>('#as-drop-ground');
    if (dropGroundBtn) {
      dropGroundBtn.onclick = () => {
        this.controller.setAssetElevationFeet(0);
        this.renderInspector();
      };
    }
    const propLightCol = this.inspectorEl.querySelector<HTMLInputElement>('#as-prop-light-col');
    if (propLightCol && selectedProp) {
      propLightCol.oninput = () => {
        this.controller.setPlacedPropLightColor(selectedProp.id, propLightCol.value, false);
        this.renderTopbar();
      };
      propLightCol.onchange = () => {
        this.controller.setPlacedPropLightColor(selectedProp.id, propLightCol.value, true);
      };
    }
    const propLightReset = this.inspectorEl.querySelector<HTMLButtonElement>('#as-prop-light-reset');
    if (propLightReset && selectedProp) {
      propLightReset.onclick = () => {
        this.controller.setPlacedPropLightColor(selectedProp.id, undefined, true);
      };
    }
    this.inspectorEl.querySelectorAll<HTMLButtonElement>('[data-wmode]').forEach((btn) => {
      btn.onclick = () => {
        a.wallDecorMode = btn.dataset.wmode as WallDecorMode;
        this.controller.refreshAssetPreview();
        this.renderInspector();
      };
    });
    this.inspectorEl.querySelectorAll<HTMLButtonElement>('[data-walign]').forEach((btn) => {
      btn.onclick = () => {
        a.wallEdgeAlign = btn.dataset.walign as WallEdgeAlign;
        this.controller.refreshAssetPreview();
        this.renderInspector();
      };
    });
    const woffEl = this.inspectorEl.querySelector<HTMLInputElement>('#as-woff');
    if (woffEl) {
      woffEl.oninput = () => {
        a.wallOffsetFeet = Number(woffEl.value);
        this.controller.refreshAssetPreview();
        this.updateSliderReadout(
          woffEl,
          `${a.wallOffsetFeet >= 0 ? '+' : ''}${a.wallOffsetFeet.toFixed(1)} ft`
        );
      };
    }
    const toggleTransformBtn = this.inspectorEl.querySelector<HTMLButtonElement>('#as-toggle-transform');
    if (toggleTransformBtn) {
      toggleTransformBtn.onclick = () => {
        this.assetTransformCollapsed = !this.assetTransformCollapsed;
        this.renderInspector();
      };
    }
    this.inspectorEl.querySelectorAll<HTMLButtonElement>('[data-aview]').forEach((btn) => {
      btn.onclick = () => {
        const nextMode = btn.dataset.aview === 'grid' ? 'grid' : 'list';
        if (nextMode === this.assetViewMode) return;
        this.assetViewMode = nextMode;
        this.preserveAssetLibraryAnchor = true;
        this.renderInspector();
      };
    });
    const resetFiltersBtn = this.inspectorEl.querySelector<HTMLButtonElement>('#as-reset-filters');
    if (resetFiltersBtn) {
      resetFiltersBtn.onclick = () => {
        this.assetPackFilter = 'ALL';
        this.assetCategoryFilter = 'ALL';
        this.assetRoleFilter = 'ALL';
        this.assetSearch = '';
        this.assetVisibleLimit = ASSET_PAGE_SIZE;
        this.preserveAssetLibraryAnchor = true;
        this.resetAssetListScroll = true;
        this.renderInspector();
      };
    }
    const prevBtn = this.inspectorEl.querySelector<HTMLButtonElement>('#as-prev');
    if (prevBtn) {
      prevBtn.onclick = () => {
        this.cycleFilteredCatalogAsset(-1);
      };
    }
    const nextBtn = this.inspectorEl.querySelector<HTMLButtonElement>('#as-next');
    if (nextBtn) {
      nextBtn.onclick = () => {
        this.cycleFilteredCatalogAsset(1);
      };
    }
    const locateBtn = this.inspectorEl.querySelector<HTMLButtonElement>('#as-locate');
    if (locateBtn) {
      locateBtn.onclick = () => {
        this.locateSelectedCatalogAsset();
      };
    }
    this.inspectorEl.querySelectorAll<HTMLButtonElement>('[data-recent-key]').forEach((btn) => {
      btn.onclick = () => {
        const found = mgr.entries.find((e) => e.key === btn.dataset.recentKey) ?? null;
        this.selectCatalogModel(found, { anchorLibrary: true, scrollIntoView: false });
      };
    });
    this.inspectorEl.querySelectorAll<HTMLButtonElement>('[data-acat]').forEach((btn) => {
      btn.onclick = () => {
        this.assetCategoryFilter = btn.dataset.acat as AssetCategoryFilter;
        this.assetVisibleLimit = ASSET_PAGE_SIZE;
        this.preserveAssetLibraryAnchor = true;
        this.resetAssetListScroll = true;
        this.renderInspector();
      };
    });
    this.inspectorEl.querySelectorAll<HTMLButtonElement>('[data-arole]').forEach((btn) => {
      btn.onclick = () => {
        this.assetRoleFilter = btn.dataset.arole as AssetRoleFilter;
        this.assetVisibleLimit = ASSET_PAGE_SIZE;
        this.preserveAssetLibraryAnchor = true;
        this.resetAssetListScroll = true;
        this.renderInspector();
      };
    });

    const scalePolicySel = this.inspectorEl.querySelector<HTMLSelectElement>('#as-scale-policy');
    if (scalePolicySel) {
      scalePolicySel.onchange = () => {
        a.scalePolicy = scalePolicySel.value as AssetScalePolicy;
        this.controller.applyAssetTransformChange({ scalePolicy: a.scalePolicy });
      };
    }

    this.inspectorEl.querySelectorAll<HTMLButtonElement>('[data-spreset]').forEach((btn) => {
      btn.onclick = () => {
        const v = Number(btn.dataset.spreset);
        a.scaleX = v;
        a.scaleY = v;
        a.scaleZ = v;
        this.controller.applyAssetTransformChange({ scaleX: v, scaleY: v, scaleZ: v });
        this.renderInspector();
      };
    });

    const uniCb = this.inspectorEl.querySelector<HTMLInputElement>('#as-uniform');
    if (uniCb) {
      uniCb.onchange = () => {
        a.uniformScale = uniCb.checked;
        if (a.uniformScale) {
          a.scaleY = a.scaleX;
          a.scaleZ = a.scaleX;
          this.controller.applyAssetTransformChange({
            scaleX: a.scaleX,
            scaleY: a.scaleX,
            scaleZ: a.scaleX,
          });
        }
        this.renderInspector();
      };
    }

    const bindAssetRange = (
      id: string,
      fn: (n: number) => Parameters<ToolController['applyAssetTransformChange']>[0],
      format: (n: number) => string
    ): void => {
      const el = this.inspectorEl.querySelector<HTMLInputElement>(`#${id}`);
      if (!el) return;
      el.oninput = () => {
        const wasDirty = this.controller.isDirty;
        const val = Number(el.value);
        const patch = fn(val);
        this.controller.applyAssetTransformChange(patch);
        this.updateSliderReadout(el, format(val));
        if (!wasDirty && this.controller.isDirty) this.renderTopbar();
      };
    };

    bindAssetRange(
      'as-scale-u',
      (n) => {
        a.scaleX = n;
        a.scaleY = n;
        a.scaleZ = n;
        return { scaleX: n, scaleY: n, scaleZ: n };
      },
      (n) => `${n.toFixed(2)}×`
    );
    bindAssetRange('as-scale-x', (n) => ((a.scaleX = n), { scaleX: n }), (n) => `${n.toFixed(2)}×`);
    bindAssetRange('as-scale-y', (n) => ((a.scaleY = n), { scaleY: n }), (n) => `${n.toFixed(2)}×`);
    bindAssetRange('as-scale-z', (n) => ((a.scaleZ = n), { scaleZ: n }), (n) => `${n.toFixed(2)}×`);
    bindAssetRange(
      'as-rot-slider',
      (n) => ((a.rotationDegrees = n), { rotationDegrees: n }),
      (n) => `${Math.round(n)}°`
    );
    bindAssetRange(
      'as-rot-x-slider',
      (n) => ((a.rotationXDegrees = n), { rotationXDegrees: n }),
      (n) => `${Math.round(n)}°`
    );
    bindAssetRange(
      'as-rot-z-slider',
      (n) => ((a.rotationZDegrees = n), { rotationZDegrees: n }),
      (n) => `${Math.round(n)}°`
    );

    const flipXBtn = this.inspectorEl.querySelector<HTMLButtonElement>('#as-flip-x');
    if (flipXBtn) {
      flipXBtn.onclick = () => {
        this.controller.toggleAssetFlipX();
        this.renderInspector();
      };
    }
    const gizmoToggleBtn = this.inspectorEl.querySelector<HTMLButtonElement>('#as-gizmo-toggle');
    if (gizmoToggleBtn) {
      gizmoToggleBtn.onclick = () => {
        this.controller.setShowRotationGizmo(!a.showRotationGizmo);
        this.renderInspector();
      };
    }

    const yoffEl = this.inspectorEl.querySelector<HTMLInputElement>('#as-yoff');
    if (yoffEl) {
      yoffEl.oninput = () => {
        const wasDirty = this.controller.isDirty;
        const val = Number(yoffEl.value);
        this.controller.setAssetElevationFeet(val);
        this.updateSliderReadout(yoffEl, `${val >= 0 ? '+' : ''}${val.toFixed(1)} ft`);
        if (!wasDirty && this.controller.isDirty) this.renderTopbar();
      };
    }

    const bindRotBtn = (id: string, handler: () => void): void => {
      const btn = this.inspectorEl.querySelector<HTMLButtonElement>(`#${id}`);
      if (btn) {
        btn.onclick = () => {
          handler();
          this.renderInspector();
        };
      }
    };
    bindRotBtn('as-rot-90', () => { this.controller.rotateAssetAxis('y', 90); });
    bindRotBtn('as-rot-15', () => { this.controller.rotateAssetAxis('y', 15); });
    bindRotBtn('as-rot-0', () => { this.controller.resetAssetRotation('y'); });
    bindRotBtn('as-rot-x-90', () => { this.controller.rotateAssetAxis('x', 90); });
    bindRotBtn('as-rot-x-15', () => { this.controller.rotateAssetAxis('x', 15); });
    bindRotBtn('as-rot-x-0', () => { this.controller.resetAssetRotation('x'); });
    bindRotBtn('as-rot-z-90', () => { this.controller.rotateAssetAxis('z', 90); });
    bindRotBtn('as-rot-z-15', () => { this.controller.rotateAssetAxis('z', 15); });
    bindRotBtn('as-rot-z-0', () => { this.controller.resetAssetRotation('z'); });
    bindRotBtn('as-rot-reset-all', () => { this.controller.resetAssetRotation(); });

    const repOne = this.inspectorEl.querySelector<HTMLButtonElement>('#as-replace-one');
    if (repOne) {
      repOne.onclick = () => {
        void this.controller.replaceSelectedPlaced();
      };
    }
    const repAll = this.inspectorEl.querySelector<HTMLButtonElement>('#as-replace-all');
    if (repAll) {
      repAll.onclick = () => {
        void this.controller.replaceAllMatchingSelected();
      };
    }
    const keepScaleCb = this.inspectorEl.querySelector<HTMLInputElement>('#as-keep-scale');
    if (keepScaleCb) {
      keepScaleCb.onchange = () => {
        a.preserveScaleOnReplace = keepScaleCb.checked;
      };
    }
    const selectAllBtn = this.inspectorEl.querySelector<HTMLButtonElement>('#as-select-all');
    if (selectAllBtn) {
      selectAllBtn.onclick = () => {
        this.controller.selectAllPlacedProps();
      };
    }
    const dupBtn = this.inspectorEl.querySelector<HTMLButtonElement>('#as-dup');
    if (dupBtn) {
      dupBtn.onclick = () => {
        void this.controller.duplicateSelectedPlacedProps();
      };
    }
    const delSelBtn = this.inspectorEl.querySelector<HTMLButtonElement>('#as-del-sel');
    if (delSelBtn) {
      delSelBtn.onclick = () => {
        this.controller.deleteSelectedPlacedProps();
      };
    }
    const deselBtn = this.inspectorEl.querySelector<HTMLButtonElement>('#as-desel');
    if (deselBtn) {
      deselBtn.onclick = () => { this.controller.selectPlacedProp(null); };
    }

    const undoBtn = this.inspectorEl.querySelector<HTMLButtonElement>('#as-undo');
    if (undoBtn) {
      undoBtn.onclick = () => {
        this.controller.removeLastPlacedPropOnActiveLayer();
      };
    }
    const clearBtn = this.inspectorEl.querySelector<HTMLButtonElement>('#as-clear');
    if (clearBtn) {
      clearBtn.onclick = () => {
        const layer = this.controller.activeLayer;
        const count = mgr.getPlacedForLayer(layer).length;
        if (count === 0) return;
        const targetLabel = layer === 'surface' ? 'Superfície' : 'Interior';
        confirmThen(
          {
            title: `Limpar objetos da camada ${targetLabel}?`,
            detail: `Isso removerá ${count} ${count === 1 ? 'objeto 3D' : 'objetos 3D'} da camada ${targetLabel}. Você pode desfazer com Ctrl+Z.`,
            action: 'Limpar camada',
            danger: true,
          },
          () => {
            this.controller.clearAllPlacedPropsOnActiveLayer();
          }
        );
      };
    }
    const packSel = this.inspectorEl.querySelector<HTMLSelectElement>('#as-pack');
    if (packSel) {
      packSel.onchange = () => {
        this.assetPackFilter = packSel.value;
        this.assetVisibleLimit = ASSET_PAGE_SIZE;
        this.preserveAssetLibraryAnchor = true;
        this.resetAssetListScroll = true;
        this.renderInspector();
      };
    }
    const searchInput = this.inspectorEl.querySelector<HTMLInputElement>('#as-search');
    if (searchInput) {
      searchInput.oninput = () => {
        this.assetSearch = searchInput.value;
        this.assetVisibleLimit = ASSET_PAGE_SIZE;
        this.preserveAssetLibraryAnchor = true;
        this.resetAssetListScroll = true;
        const caret = searchInput.selectionStart ?? searchInput.value.length;
        this.renderInspector();
        const nextInput = this.inspectorEl.querySelector<HTMLInputElement>('#as-search');
        if (nextInput) {
          nextInput.focus();
          nextInput.setSelectionRange(caret, caret);
        }
      };
      searchInput.onkeydown = (e) => {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          const caret = searchInput.selectionStart ?? searchInput.value.length;
          this.cycleFilteredCatalogAsset(e.key === 'ArrowDown' ? 1 : -1);
          const nextInput = this.inspectorEl.querySelector<HTMLInputElement>('#as-search');
          if (nextInput) {
            nextInput.focus();
            nextInput.setSelectionRange(caret, caret);
          }
        } else if (e.key === 'Escape') {
          e.preventDefault();
          if (this.assetSearch.length > 0) {
            this.assetSearch = '';
            this.assetVisibleLimit = ASSET_PAGE_SIZE;
            this.preserveAssetLibraryAnchor = true;
            this.resetAssetListScroll = true;
            this.renderInspector();
            const nextInput = this.inspectorEl.querySelector<HTMLInputElement>('#as-search');
            nextInput?.focus();
          } else {
            searchInput.blur();
          }
        }
      };
    }
    const searchClearBtn = this.inspectorEl.querySelector<HTMLButtonElement>('#as-search-clear');
    if (searchClearBtn) {
      searchClearBtn.onclick = () => {
        this.assetSearch = '';
        this.assetVisibleLimit = ASSET_PAGE_SIZE;
        this.preserveAssetLibraryAnchor = true;
        this.resetAssetListScroll = true;
        this.renderInspector();
        const nextInput = this.inspectorEl.querySelector<HTMLInputElement>('#as-search');
        nextInput?.focus();
      };
    }
    const loadMoreBtn = this.inspectorEl.querySelector<HTMLButtonElement>('#as-load-more');
    if (loadMoreBtn) {
      loadMoreBtn.onclick = () => {
        this.assetVisibleLimit += ASSET_PAGE_SIZE;
        this.preserveAssetLibraryAnchor = true;
        this.renderInspector();
      };
    }
    const showAllBtn = this.inspectorEl.querySelector<HTMLButtonElement>('#as-show-all');
    if (showAllBtn) {
      showAllBtn.onclick = () => {
        this.assetVisibleLimit = filtered.length;
        this.preserveAssetLibraryAnchor = true;
        this.renderInspector();
      };
    }
    this.inspectorEl.querySelectorAll<HTMLButtonElement>('[data-asset-key]').forEach((btn) => {
      btn.onclick = () => {
        const found = mgr.entries.find((e) => e.key === btn.dataset.assetKey) ?? null;
        this.selectCatalogModel(found, { anchorLibrary: true, scrollIntoView: false });
      };
    });

    this.showAssetCatalogStatus();
    if (!this.assetFoldersLoaded) {
      void this.loadAssetFolders();
    }

    const addFolderBtn = this.inspectorEl.querySelector<HTMLButtonElement>('#as-add-folder');
    if (addFolderBtn) {
      addFolderBtn.onclick = () => {
        if (this.assetFoldersBusy) return;
        this.assetFoldersBusy = true;
        this.renderInspector();
        void window.vtt
          .add3dAssetFolder()
          .then(async (res) => {
            if (res.ok && res.value !== null) {
              this.assetFolders = res.value;
              await mgr.loadCatalog();
            }
          })
          .finally(() => {
            this.assetFoldersBusy = false;
            this.renderInspector();
          });
      };
    }

    const reloadBtn = this.inspectorEl.querySelector<HTMLButtonElement>('#as-reload-folders');
    if (reloadBtn) {
      reloadBtn.onclick = () => {
        if (this.assetFoldersBusy) return;
        this.assetFoldersBusy = true;
        this.renderInspector();
        void window.vtt
          .reload3dAssets()
          .then(async (res) => {
            if (!res.ok) {
              this.showAssetCatalogStatus({ phase: 'failed' });
              return;
            }
            const foldersRes = await window.vtt.list3dAssetFolders();
            if (foldersRes.ok) this.assetFolders = foldersRes.value;
            await mgr.loadCatalog();
          })
          .catch(() => { this.showAssetCatalogStatus({ phase: 'failed' }); })
          .finally(() => {
            this.assetFoldersBusy = false;
            this.renderInspector();
          });
      };
    }

    this.inspectorEl.querySelectorAll<HTMLButtonElement>('[data-remove-folder]').forEach((btn) => {
      btn.onclick = () => {
        const folderPath = btn.dataset.removeFolder;
        if (!folderPath || this.assetFoldersBusy) return;
        this.assetFoldersBusy = true;
        this.renderInspector();
        void window.vtt
          .remove3dAssetFolder(folderPath)
          .then(async (res) => {
            if (res.ok) {
              this.assetFolders = res.value;
              await mgr.loadCatalog();
              if (this.assetPackFilter !== 'ALL' && !mgr.getPacks().includes(this.assetPackFilter)) {
                this.assetPackFilter = 'ALL';
              }
            }
          })
          .finally(() => {
            this.assetFoldersBusy = false;
            this.renderInspector();
          });
      };
    });
  }

  private renderLightingInspector(): void {
    const c = this.controller;
    const lm = c.lighting;
    const s = lm.settings;
    const lt = c.lightTool;
    const torchFeet = Math.round((9.5 * s.pointLightRangeScale * 5) / 1.5);
    const layerCustomLights = lm.getCustomLights(c.activeLayer);
    const selectedLight = lt.selectedLightId ? lm.getCustomLightById(lt.selectedLightId) : null;
    const layerLightProps = c.assets
      .getPlacedForLayer(c.activeLayer)
      .map((p) => ({ placed: p, profile: classifyPropLightSource(p.entry) }))
      .filter((item): item is { placed: (typeof item)['placed']; profile: NonNullable<(typeof item)['profile']> } => item.profile !== null);

    const lightSwatches: readonly { label: string; hex: string }[] = [
      { label: 'Torch', hex: '#ff9442' },
      { label: 'Warm', hex: '#ffd28a' },
      { label: 'White', hex: '#fff8e8' },
      { label: 'Ice', hex: '#6ec6ff' },
      { label: 'Arcane', hex: '#b76eff' },
      { label: 'Emerald', hex: '#4dff9e' },
      { label: 'Crimson', hex: '#ff3d4e' },
    ];

    this.inspectorEl.innerHTML = `
      <div class="section">
        <div class="section-title">
          <span>Luzes pontuais</span>
          <span>${layerCustomLights.length} on ${c.activeLayer}</span>
        </div>
        <div class="grid-3">
          <button class="btn small ${lt.subMode === 'environment' ? 'active' : ''}" data-lsub="environment" title="Orbit camera while adjusting environment lighting">Órbita</button>
          <button class="btn small ${lt.subMode === 'place' ? 'active' : ''}" data-lsub="place" title="Click on terrain to add a standalone light (no object required)">+ Add Light</button>
          <button class="btn small ${lt.subMode === 'select' ? 'active' : ''}" data-lsub="select" title="Click to select or drag a standalone light (Alt+Click deletes)">Selecionar e mover</button>
        </div>
        <button class="btn small primary" id="lt-add-center" style="margin-top:6px;width:100%">+ Add Light at Map Center</button>

        <div class="field" style="margin-top:8px">
          <div class="field-row"><span>${selectedLight ? 'Selected Light Name' : 'New Light Name'}</span></div>
          <input type="text" id="lt-cl-name" value="${escapeHtml(selectedLight ? selectedLight.name : lt.name)}" maxlength="80" />
        </div>
        <div class="color-row">
          <span>${selectedLight ? 'Selected Light Color' : 'New Light Color'}</span>
          <input type="color" id="lt-cl-col" value="${sanitizeHexColor(selectedLight ? selectedLight.color : lt.color, '#ff9442')}" />
        </div>
        <div style="display:flex;gap:4px;flex-wrap:wrap;margin:4px 0 6px">
          ${lightSwatches
            .map(
              (sw) =>
                `<button type="button" class="btn small" data-lswatch="${sw.hex}" title="${sw.label} (${sw.hex})" style="padding:2px 6px;display:inline-flex;align-items:center;gap:4px"><span style="width:10px;height:10px;border-radius:50%;background:${sw.hex};display:inline-block;border:1px solid rgba(255,255,255,0.35)"></span>${sw.label}</button>`,
            )
            .join('')}
        </div>
        <div class="field">
          <div class="field-row"><span>Brilho</span><strong>${(selectedLight ? selectedLight.intensity : lt.intensity).toFixed(0)}</strong></div>
          <input type="range" id="lt-cl-int" min="2" max="36" step="1" value="${selectedLight ? selectedLight.intensity : lt.intensity}" />
        </div>
        <div class="field">
          <div class="field-row"><span>Raio de luz e penumbra</span><strong>${selectedLight ? selectedLight.brightFeet : lt.brightFeet} / ${selectedLight ? selectedLight.dimFeet : lt.dimFeet} ft</strong></div>
          <div class="grid-2">
            <input type="range" id="lt-cl-bright" min="0" max="120" step="5" value="${selectedLight ? selectedLight.brightFeet : lt.brightFeet}" title="Bright radius (ft)" />
            <input type="range" id="lt-cl-dim" min="0" max="120" step="5" value="${selectedLight ? selectedLight.dimFeet : lt.dimFeet}" title="Dim radius (ft)" />
          </div>
        </div>
        <div class="field">
          <div class="field-row"><span>Altura sobre o terreno</span><strong>${(selectedLight ? selectedLight.elevationFeet : lt.elevationFeet).toFixed(1)} ft</strong></div>
          <input type="range" id="lt-cl-elev" min="0" max="40" step="0.5" value="${selectedLight ? selectedLight.elevationFeet : lt.elevationFeet}" />
        </div>
        <label class="checkbox-row">
          <input type="checkbox" id="lt-cl-flicker" ${(selectedLight ? selectedLight.flicker : lt.flicker) ? 'checked' : ''} />
          <span>Oscilação da chama</span>
        </label>
        <label class="checkbox-row">
          <input type="checkbox" id="lt-cl-snap" ${lt.snapToHalfTile ? 'checked' : ''} />
          <span>Encaixar a cada meia célula</span>
        </label>
        ${
          selectedLight
            ? `<div class="grid-2" style="margin-top:6px">
                <button class="btn small danger" id="lt-cl-del-sel">Excluir seleção</button>
                <button class="btn small" id="lt-cl-desel">Desmarcar</button>
              </div>`
            : ''
        }

        ${
          layerCustomLights.length > 0
            ? `<div style="margin-top:8px;display:flex;flex-direction:column;gap:4px">
                ${layerCustomLights
                  .map(
                    (cl) => `
                  <div style="display:flex;align-items:center;gap:6px;padding:4px 6px;border-radius:4px;background:${cl.id === lt.selectedLightId ? 'rgba(99,102,241,0.22)' : 'rgba(255,255,255,0.04)'};border:1px solid ${cl.id === lt.selectedLightId ? 'rgba(129,140,248,0.6)' : 'rgba(255,255,255,0.08)'}">
                    <input type="color" data-lcol="${escapeHtml(cl.id)}" value="${sanitizeHexColor(cl.color, '#ff9442')}" title="Edit light color" style="width:24px;height:22px;padding:0;border:none;background:none;cursor:pointer" />
                    <button type="button" class="btn small" data-lsel="${escapeHtml(cl.id)}" style="flex:1;text-align:left;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="Select (${cl.tileX.toFixed(1)}, ${cl.tileZ.toFixed(1)})">${escapeHtml(cl.name)} <span style="opacity:0.65">${cl.brightFeet}/${cl.dimFeet}ft</span></button>
                    <button type="button" class="btn small danger" data-ldel="${escapeHtml(cl.id)}" title="Delete light">×</button>
                  </div>`,
                  )
                  .join('')}
              </div>`
            : `<div class="hint-box" style="margin-top:6px">Switch to <strong>+ Add Light</strong> and click anywhere on the terrain to place a light without any 3D object.</div>`
        }
      </div>

      <div class="section">
        <div class="section-title">
          <span>Iluminação</span>
          <span>${LIGHTING_PRESET_LABELS[s.preset]}</span>
        </div>
        <div class="grid-2">
          ${LIGHTING_PRESET_ORDER.map(
            (id) =>
              `<button class="btn small ${s.preset === id ? 'active' : ''}" data-lpreset="${id}">${LIGHTING_PRESET_LABELS[id]}</button>`
          ).join('')}
        </div>
        ${
          this.controller.renderer.currentShadingMode !== 'pbr_shadows'
            ? `<div class="hint-box">
                Switch display to <strong>Flat + Lit</strong> for full real-time torch PointLights &amp; sun shadows on terrain.
                <button class="btn small primary" id="lt-enable-lit" style="margin-top:6px;width:100%">Usar iluminação plana</button>
              </div>`
            : ''
        }
      </div>

      <div class="section">
        <div class="section-title">
          <span>Fontes de luz dinâmicas</span>
          <span>${lm.customLightCount} custom · ${lm.propLightCount} props · ${lm.lavaLightCount} lava</span>
        </div>
        <label class="checkbox-row">
          <input type="checkbox" id="lt-pl-en" ${s.pointLightsEnabled ? 'checked' : ''} />
          <span>Ativar luzes, tochas e braseiros</span>
        </label>
        <label class="checkbox-row">
          <input type="checkbox" id="lt-lava-en" ${s.lavaGlowEnabled ? 'checked' : ''} ${s.pointLightsEnabled ? '' : 'disabled'} />
          <span>Brilho de lava e fogueiras</span>
        </label>
        <div class="field">
          <div class="field-row"><span>Brilho da fonte</span><strong>${s.pointLightIntensity.toFixed(2)}×</strong></div>
          <input type="range" id="lt-pl-int" min="0.2" max="2.5" step="0.05" value="${s.pointLightIntensity}" />
        </div>
        <div class="field">
          <div class="field-row"><span>Raio de luz</span><strong>${s.pointLightRangeScale.toFixed(2)}× (~${torchFeet} ft torch)</strong></div>
          <input type="range" id="lt-pl-rng" min="0.5" max="2.0" step="0.05" value="${s.pointLightRangeScale}" />
        </div>
        ${
          layerLightProps.length > 0
            ? `<div style="margin-top:6px">
                <div class="field-row" style="margin-bottom:4px"><span>Cores das luzes dos objetos</span><strong>${layerLightProps.length}</strong></div>
                <div style="display:flex;flex-direction:column;gap:4px;max-height:160px;overflow-y:auto">
                  ${layerLightProps
                    .map(({ placed, profile }) => {
                      const col = sanitizeHexColor(placed.lightColor, hexCss(profile.color));
                      return `
                    <div style="display:flex;align-items:center;gap:6px;padding:3px 6px;border-radius:4px;background:rgba(255,255,255,0.04)">
                      <input type="color" data-pcol="${escapeHtml(placed.id)}" value="${col}" title="Edit prop light color" style="width:24px;height:20px;padding:0;border:none;background:none;cursor:pointer" />
                      <span style="flex:1;font-size:11px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHtml(placed.entry.name)} <span style="opacity:0.6">(${placed.tileX.toFixed(0)}, ${placed.tileZ.toFixed(0)})</span></span>
                      ${placed.lightColor ? `<button type="button" class="btn small" data-presetcol="${escapeHtml(placed.id)}" title="Restaurar a cor padrão">↺</button>` : ''}
                    </div>`;
                    })
                    .join('')}
                </div>
              </div>`
            : `<div class="hint-box">
                Automatically creates flickering 3D point lights for <strong>Tochas de pé</strong>, <strong>Tochas de parede</strong>, <strong>Braseiros</strong>, <strong>Braseiros de parede</strong>, and <strong>Magma / Lava</strong> tiles.
              </div>`
        }
      </div>

      <div class="section">
        <div class="section-title"><span>Luz do sol e da lua</span></div>
        <div class="field">
          <div class="field-row"><span>Azimute solar</span><strong>${Math.round(s.sunAzimuthDeg)}°</strong></div>
          <input type="range" id="lt-az" min="0" max="360" step="5" value="${Math.round(s.sunAzimuthDeg)}" />
        </div>
        <div class="field">
          <div class="field-row"><span>Elevação solar</span><strong>${Math.round(s.sunElevationDeg)}°</strong></div>
          <input type="range" id="lt-el" min="8" max="85" step="2" value="${Math.round(s.sunElevationDeg)}" />
        </div>
        <div class="field">
          <div class="field-row"><span>Intensidade solar</span><strong>${s.sunIntensity.toFixed(2)}</strong></div>
          <input type="range" id="lt-sun-int" min="0" max="4" step="0.05" value="${s.sunIntensity}" />
        </div>
        <div class="color-row">
          <span>Cor do sol e da lua</span>
          <input type="color" id="lt-sun-col" value="${sanitizeHexColor(s.sunColor, '#fff5e4')}" />
        </div>
        <label class="checkbox-row">
          <input type="checkbox" id="lt-shadows" ${s.shadowsEnabled ? 'checked' : ''} />
          <span>Sombras em tempo real</span>
        </label>
      </div>

      <div class="section">
        <div class="section-title"><span>Céu, ambiente e névoa</span></div>
        <div class="field">
          <div class="field-row"><span>Luz ambiente</span><strong>${s.ambientIntensity.toFixed(2)}</strong></div>
          <input type="range" id="lt-amb" min="0.05" max="1.5" step="0.02" value="${s.ambientIntensity}" />
        </div>
        <div class="color-row">
          <span>Hemisfério celeste</span>
          <input type="color" id="lt-sky-col" value="${sanitizeHexColor(s.skyColor, '#c2d8f0')}" />
        </div>
        <div class="color-row">
          <span>Reflexo do solo</span>
          <input type="color" id="lt-gnd-col" value="${sanitizeHexColor(s.groundColor, '#524839')}" />
        </div>
        <div class="color-row">
          <span>Fundo do céu</span>
          <input type="color" id="lt-bg-col" value="${sanitizeHexColor(s.backdropColor, '#8ea9c4')}" />
        </div>
        <label class="checkbox-row">
          <input type="checkbox" id="lt-fog-en" ${s.fogEnabled ? 'checked' : ''} />
          <span>Névoa distante</span>
        </label>
        <div class="color-row">
          <span>Cor da névoa</span>
          <input type="color" id="lt-fog-col" value="${sanitizeHexColor(s.fogColor, '#99b2c9')}" />
        </div>
      </div>
    `;

    this.inspectorEl.querySelectorAll<HTMLButtonElement>('[data-lsub]').forEach((btn) => {
      btn.onclick = () => {
        c.setLightSubMode(btn.dataset.lsub as LightSubMode);
      };
    });

    const addCenterBtn = this.inspectorEl.querySelector<HTMLButtonElement>('#lt-add-center');
    if (addCenterBtn) {
      addCenterBtn.onclick = () => {
        c.addStandaloneLightAt(c.grid.width * 0.5, c.grid.length * 0.5);
      };
    }

    const clNameEl = this.inspectorEl.querySelector<HTMLInputElement>('#lt-cl-name');
    if (clNameEl) {
      clNameEl.onchange = () => {
        lt.name = clNameEl.value.trim() || 'Point Light';
        if (selectedLight) {
          c.updateCustomLightById(selectedLight.id, { name: lt.name }, true);
        }
      };
    }

    const clColEl = this.inspectorEl.querySelector<HTMLInputElement>('#lt-cl-col');
    if (clColEl) {
      clColEl.oninput = () => {
        lt.color = clColEl.value;
        if (selectedLight) {
          c.updateCustomLightById(selectedLight.id, { color: clColEl.value }, false);
          this.renderTopbar();
        }
      };
      clColEl.onchange = () => {
        lt.color = clColEl.value;
        if (selectedLight) {
          c.updateCustomLightById(selectedLight.id, { color: clColEl.value }, true);
        }
      };
    }

    this.inspectorEl.querySelectorAll<HTMLButtonElement>('[data-lswatch]').forEach((btn) => {
      btn.onclick = () => {
        const hex = btn.dataset.lswatch;
        if (!hex) return;
        lt.color = hex;
        if (selectedLight) {
          c.updateCustomLightById(selectedLight.id, { color: hex }, true);
        } else {
          this.renderInspector();
        }
      };
    });

    const bindCustomLightNum = (
      id: string,
      apply: (val: number) => void,
      format: (val: number) => string
    ): void => {
      const el = this.inspectorEl.querySelector<HTMLInputElement>(`#${id}`);
      if (!el) return;
      el.oninput = () => {
        const wasDirty = c.isDirty;
        const val = Number(el.value);
        apply(val);
        this.updateSliderReadout(el, format(val));
        if (!wasDirty && c.isDirty) this.renderTopbar();
      };
    };

    bindCustomLightNum(
      'lt-cl-int',
      (n) => {
        lt.intensity = n;
        if (selectedLight) c.updateCustomLightById(selectedLight.id, { intensity: n }, false);
      },
      (n) => n.toFixed(0)
    );
    bindCustomLightNum(
      'lt-cl-bright',
      (n) => {
        lt.brightFeet = n;
        if (selectedLight) c.updateCustomLightById(selectedLight.id, { brightFeet: n }, false);
      },
      () => `${lt.brightFeet} / ${lt.dimFeet} ft`
    );
    bindCustomLightNum(
      'lt-cl-dim',
      (n) => {
        lt.dimFeet = n;
        if (selectedLight) c.updateCustomLightById(selectedLight.id, { dimFeet: n }, false);
      },
      () => `${lt.brightFeet} / ${lt.dimFeet} ft`
    );
    bindCustomLightNum(
      'lt-cl-elev',
      (n) => {
        lt.elevationFeet = n;
        if (selectedLight) c.updateCustomLightById(selectedLight.id, { elevationFeet: n }, false);
      },
      (n) => `${n.toFixed(1)} ft`
    );

    const clFlickerEl = this.inspectorEl.querySelector<HTMLInputElement>('#lt-cl-flicker');
    if (clFlickerEl) {
      clFlickerEl.onchange = () => {
        lt.flicker = clFlickerEl.checked;
        if (selectedLight) {
          c.updateCustomLightById(selectedLight.id, { flicker: clFlickerEl.checked }, true);
        }
      };
    }

    const clSnapEl = this.inspectorEl.querySelector<HTMLInputElement>('#lt-cl-snap');
    if (clSnapEl) {
      clSnapEl.onchange = () => {
        lt.snapToHalfTile = clSnapEl.checked;
      };
    }

    const clDelSelBtn = this.inspectorEl.querySelector<HTMLButtonElement>('#lt-cl-del-sel');
    if (clDelSelBtn && selectedLight) {
      clDelSelBtn.onclick = () => {
        c.deleteCustomLight(selectedLight.id);
      };
    }

    const clDeselBtn = this.inspectorEl.querySelector<HTMLButtonElement>('#lt-cl-desel');
    if (clDeselBtn) {
      clDeselBtn.onclick = () => {
        c.selectCustomLight(null);
      };
    }

    this.inspectorEl.querySelectorAll<HTMLInputElement>('[data-lcol]').forEach((inp) => {
      const id = inp.dataset.lcol;
      if (!id) return;
      inp.oninput = () => {
        c.updateCustomLightById(id, { color: inp.value }, false);
        this.renderTopbar();
      };
      inp.onchange = () => {
        c.updateCustomLightById(id, { color: inp.value }, true);
      };
    });

    this.inspectorEl.querySelectorAll<HTMLButtonElement>('[data-lsel]').forEach((btn) => {
      const id = btn.dataset.lsel;
      if (!id) return;
      btn.onclick = () => {
        c.selectCustomLight(id);
      };
    });

    this.inspectorEl.querySelectorAll<HTMLButtonElement>('[data-ldel]').forEach((btn) => {
      const id = btn.dataset.ldel;
      if (!id) return;
      btn.onclick = () => {
        c.deleteCustomLight(id);
      };
    });

    this.inspectorEl.querySelectorAll<HTMLInputElement>('[data-pcol]').forEach((inp) => {
      const id = inp.dataset.pcol;
      if (!id) return;
      inp.oninput = () => {
        c.setPlacedPropLightColor(id, inp.value, false);
        this.renderTopbar();
      };
      inp.onchange = () => {
        c.setPlacedPropLightColor(id, inp.value, true);
      };
    });

    this.inspectorEl.querySelectorAll<HTMLButtonElement>('[data-presetcol]').forEach((btn) => {
      const id = btn.dataset.presetcol;
      if (!id) return;
      btn.onclick = () => {
        c.setPlacedPropLightColor(id, undefined, true);
      };
    });

    this.inspectorEl.querySelectorAll<HTMLButtonElement>('[data-lpreset]').forEach((btn) => {
      btn.onclick = () => {
        const id = btn.dataset.lpreset as Exclude<LightingPresetId, 'custom'>;
        this.controller.applyLightingPreset(id);
      };
    });

    const enableLitBtn = this.inspectorEl.querySelector<HTMLButtonElement>('#lt-enable-lit');
    if (enableLitBtn) {
      enableLitBtn.onclick = () => {
        this.controller.renderer.setShadingMode('pbr_shadows');
        this.render();
      };
    }

    const bindNum = (id: string, fn: (n: number) => void, format: (n: number) => string): void => {
      const el = this.inspectorEl.querySelector<HTMLInputElement>(`#${id}`);
      if (!el) return;
      el.oninput = () => {
        const wasDirty = this.controller.isDirty;
        const prevPreset = lm.settings.preset;
        const val = Number(el.value);
        fn(val);
        this.updateSliderReadout(el, format(val));
        if (!wasDirty || lm.settings.preset !== prevPreset) {
          this.renderTopbar();
        }
      };
    };

    const bindBool = (id: string, fn: (b: boolean) => void): void => {
      const el = this.inspectorEl.querySelector<HTMLInputElement>(`#${id}`);
      if (!el) return;
      el.onchange = () => {
        fn(el.checked);
        this.renderTopbar();
        this.renderInspector();
      };
    };

    const bindColor = (id: string, fn: (hex: string) => void): void => {
      const el = this.inspectorEl.querySelector<HTMLInputElement>(`#${id}`);
      if (!el) return;
      el.oninput = () => {
        fn(el.value);
        this.renderTopbar();
      };
    };

    bindNum('lt-az', (n) => { c.patchLightingSettings({ sunAzimuthDeg: n }, 'lighting:sunAzimuthDeg', false); }, (n) => `${Math.round(n)}°`);
    bindNum('lt-el', (n) => { c.patchLightingSettings({ sunElevationDeg: n }, 'lighting:sunElevationDeg', false); }, (n) => `${Math.round(n)}°`);
    bindNum('lt-sun-int', (n) => { c.patchLightingSettings({ sunIntensity: n }, 'lighting:sunIntensity', false); }, (n) => n.toFixed(2));
    bindNum('lt-amb', (n) => { c.patchLightingSettings({ ambientIntensity: n }, 'lighting:ambientIntensity', false); }, (n) => n.toFixed(2));
    bindNum('lt-pl-int', (n) => { c.patchLightingSettings({ pointLightIntensity: n }, 'lighting:pointLightIntensity', false); }, (n) => `${n.toFixed(2)}×`);
    bindNum(
      'lt-pl-rng',
      (n) => { c.patchLightingSettings({ pointLightRangeScale: n }, 'lighting:pointLightRangeScale', false); },
      (n) => `${n.toFixed(2)}× (~${Math.round((9.5 * n * 5) / 1.5)} ft torch)`
    );

    bindBool('lt-shadows', (b) => { c.patchLightingSettings({ shadowsEnabled: b }, 'lighting:shadowsEnabled', false); });
    bindBool('lt-pl-en', (b) => { c.patchLightingSettings({ pointLightsEnabled: b }, 'lighting:pointLightsEnabled', false); });
    bindBool('lt-lava-en', (b) => { c.patchLightingSettings({ lavaGlowEnabled: b }, 'lighting:lavaGlowEnabled', false); });
    bindBool('lt-fog-en', (b) => { c.patchLightingSettings({ fogEnabled: b }, 'lighting:fogEnabled', false); });

    bindColor('lt-sun-col', (hex) => { c.patchLightingSettings({ sunColor: hex }, 'lighting:sunColor', false); });
    bindColor('lt-sky-col', (hex) => { c.patchLightingSettings({ skyColor: hex }, 'lighting:skyColor', false); });
    bindColor('lt-gnd-col', (hex) => { c.patchLightingSettings({ groundColor: hex }, 'lighting:groundColor', false); });
    bindColor('lt-bg-col', (hex) => { c.patchLightingSettings({ backdropColor: hex }, 'lighting:backdropColor', false); });
    bindColor('lt-fog-col', (hex) => { c.patchLightingSettings({ fogColor: hex }, 'lighting:fogColor', false); });
  }

  private renderStatus(telemetry: HoverTelemetry): void {
    const leftKey = telemetry.hit
      ? `${telemetry.hit.tileX},${telemetry.hit.tileZ},${telemetry.hit.vertexX},${telemetry.hit.vertexZ}|${telemetry.elevationFeet.toFixed(1)}|${telemetry.underlayId}|${telemetry.overlayId}|${telemetry.overlayShape}|${telemetry.overlayRotation}|${telemetry.autoMetadata}|${telemetry.isHole ? 1 : 0}|${Math.round(telemetry.vertexShade * 100)}`
      : 'none';

    if (leftKey !== this.lastStatusLeftKey) {
      this.lastStatusLeftKey = leftKey;
      if (!telemetry.hit) {
        this.statusLeftEl.innerHTML = `<span>Passe o mouse sobre o terreno · <strong>1 célula = 5 ft (1,5 m)</strong></span>`;
      } else {
        const uName = getMaterial(telemetry.underlayId).name;
        const oName = telemetry.overlayId > 0 ? getMaterial(telemetry.overlayId).name : 'None';
        const shapeName =
          telemetry.overlayId > 0
            ? `${OVERLAY_SHAPE_NAMES[telemetry.overlayShape] ?? `#${telemetry.overlayShape}`} ${telemetry.overlayRotation * 90}°`
            : '';
        const metaTag = describeAutoMeta(telemetry.autoMetadata);
        const holeBadge = telemetry.isHole ? ` <span class="status-val" style="color:#ff7855">[CUTOUT]</span>` : '';
        const aoBadge =
          telemetry.vertexShade > 0.01
            ? `<span>Shadow/AO <span class="status-val">${Math.round(telemetry.vertexShade * 100)}%</span></span>`
            : '';
        this.statusLeftEl.innerHTML = `
          <span>Tile <span class="status-val">(${telemetry.hit.tileX}, ${telemetry.hit.tileZ})</span>${holeBadge}</span>
          <span>Vertex <span class="status-val">(${telemetry.hit.vertexX}, ${telemetry.hit.vertexZ})</span></span>
          <span>Elev <span class="status-val">${telemetry.elevationFeet.toFixed(1)} ft / ${telemetry.elevationMeters.toFixed(2)} m</span></span>
          <span>Underlay <span class="status-val">${uName}</span></span>
          <span>Overlay <span class="status-val">${oName}${shapeName ? ` (${shapeName})` : ''}${metaTag ? ` [${metaTag}]` : ''}</span></span>
          ${aoBadge}
        `;
      }
    }
    this.renderRightStatus();
  }

  private renderRightStatus(): void {
    const c = this.controller;
    const layerProps = c.assets.getPlacedForLayer(c.activeLayer).length;
    const layerLiquids = c.liquids.getForLayer(c.activeLayer).length;
    const rightKey = `${c.activeLayer}|${c.interiorDepthFeet}|${c.grid.width}x${c.grid.length}|${c.renderer.triangleCount}|${layerLiquids}/${c.liquids.count}|${layerProps}/${c.assets.placedAssets.length}`;
    if (rightKey === this.lastStatusRightKey) return;
    this.lastStatusRightKey = rightKey;

    const layerLabel = c.activeLayer === 'interior' ? `Interior (-${c.interiorDepthFeet} ft)` : 'Superfície';
    const liquidBadge =
      c.liquids.count > 0
        ? `<span>Liquids <span class="status-val">${layerLiquids} / ${c.liquids.count}</span></span>`
        : '';
    this.statusRightEl.innerHTML = `
      <span>Camada <span class="status-val">${layerLabel}</span></span>
      <span>Mapa <span class="status-val">${c.grid.width}×${c.grid.length} (${c.grid.width * 5}×${c.grid.length * 5} ft)</span></span>
      <span>Tris <span class="status-val">${c.renderer.triangleCount.toLocaleString()}</span></span>
      ${liquidBadge}
      <span>Objetos <span class="status-val">${layerProps} / ${c.assets.placedAssets.length}</span></span>
      <span>Botão direito gira · WASD move · Roda aproxima</span>
    `;
  }

  private renderLiquidInspector(): void {
    const c = this.controller;
    const lt = c.liquidTool;
    const sel = c.getSelectedLiquid();
    const layerSurfaces = c.liquids.getForLayer(c.activeLayer);
    const connectedIds = sel ? c.getConnectedLiquidIds(sel.id) : new Set<string>();
    const connectedCount = connectedIds.size;
    const adjacentNeighbor = sel ? findAdjacentNeighbor(layerSurfaces, sel) : null;
    const canMatchNeighbor =
      !!sel && !!adjacentNeighbor && Math.abs(adjacentNeighbor.levelFeet - sel.levelFeet) > 0.05;

    const activePreset = getLiquidPreset(sel?.preset ?? lt.preset);
    const activeLevel = sel ? sel.levelFeet : lt.levelFeet;
    const activeOpacity = sel?.opacity ?? lt.opacity ?? activePreset.opacity;

    this.inspectorEl.innerHTML = `
      <div class="section">
        <div class="section-title">Superfície de líquido</div>
        <div class="grid-2">
          <button class="btn small ${lt.subMode === 'draw' ? 'active' : ''}" data-lq-sub="draw" title="Click-drag on map to draw a flat liquid plane (snaps flush to neighbors)">Desenhar</button>
          <button class="btn small ${lt.subMode === 'edit' ? 'active' : ''}" data-lq-sub="edit" title="Select, move, resize edge handles, or Shift+drag edge to continue">Selecionar e ajustar</button>
        </div>
        <button class="btn small primary" style="width:100%;margin-top:6px" data-lq-action="add-center">+ Add Flat Surface at Center</button>
      </div>

      <div class="section">
        <div class="section-title">Tipo de líquido</div>
        <div class="swatch-grid">
          ${LIQUID_PRESETS.map((p) => {
            const isSel = (sel?.preset ?? lt.preset) === p.id;
            return `
              <button class="swatch ${isSel ? 'active' : ''}" data-lq-preset="${p.id}" title="${p.name}${p.emissive ? ' (Self-lit)' : ''}">
                <span class="swatch-dot" style="background:${hexCss(p.hex)}"></span>
                <span>${p.name}</span>
              </button>
            `;
          }).join('')}
        </div>
      </div>

      <div class="section">
        <div class="section-title">Nível e opacidade</div>
        <div class="control-row">
          <div class="control-label">
            <span>Nível (ft)</span>
            <span class="val">${activeLevel >= 0 ? '+' : ''}${activeLevel.toFixed(2)} ft</span>
          </div>
          <input type="range" id="lq-level-range" min="-20" max="30" step="0.25" value="${Math.max(-20, Math.min(30, activeLevel))}" />
        </div>
        <div class="grid-2" style="margin-top:4px;gap:6px;align-items:center">
          <input type="number" id="lq-level-num" class="input-field" step="0.25" min="-40" max="80" value="${activeLevel}" />
          <button class="btn small ${lt.pickingTerrainLevel ? 'active' : ''}" data-lq-action="pick-terrain" title="Click any terrain spot to copy its elevation to the liquid level">${lt.pickingTerrainLevel ? 'Click Terrain...' : 'Pick Terrain'}</button>
        </div>
        <div class="grid-4" style="margin-top:6px">
          <button class="btn small" data-lq-nudge="-1">-1 ft</button>
          <button class="btn small" data-lq-nudge="-0.25">-0.25</button>
          <button class="btn small" data-lq-nudge="0.25">+0.25</button>
          <button class="btn small" data-lq-nudge="1">+1 ft</button>
        </div>

        <div class="control-row" style="margin-top:10px">
          <div class="control-label">
            <span>Opacidade</span>
            <span class="val">${Math.round(activeOpacity * 100)}%</span>
          </div>
          <input type="range" id="lq-opacity" min="0.15" max="1" step="0.02" value="${activeOpacity}" />
        </div>
      </div>

      ${
        sel
          ? `
        <div class="section">
          <div class="section-title">Selected Surface (${sel.width}×${sel.length} tiles · ${Math.round(sel.width * 5)}×${Math.round(sel.length * 5)} ft)</div>
          <div class="grid-2" style="gap:6px">
            <label class="mini-field">
              <span>Largura (células)</span>
              <input type="number" id="lq-w" class="input-field" step="${lt.snapStep}" min="0.5" max="${c.grid.width}" value="${sel.width}" />
            </label>
            <label class="mini-field">
              <span>Comprimento (células)</span>
              <input type="number" id="lq-l" class="input-field" step="${lt.snapStep}" min="0.5" max="${c.grid.length}" value="${sel.length}" />
            </label>
            <label class="mini-field">
              <span>Origem X</span>
              <input type="number" id="lq-x" class="input-field" step="${lt.snapStep}" min="0" max="${c.grid.width - 0.5}" value="${sel.x}" />
            </label>
            <label class="mini-field">
              <span>Origem Z</span>
              <input type="number" id="lq-z" class="input-field" step="${lt.snapStep}" min="0" max="${c.grid.length - 0.5}" value="${sel.z}" />
            </label>
          </div>
        </div>

        <div class="section">
          <div class="section-title">Conectar e ampliar</div>
          <label class="check-row" title="When enabled, changing level, liquid type, or opacity updates all flush-connected segments together">
            <input type="checkbox" id="lq-link-conn" ${lt.linkConnected ? 'checked' : ''} />
            <span>Link connected segments (${connectedCount})</span>
          </label>

          <div class="control-row" style="margin-top:8px">
            <div class="control-label">
              <span>Extensão</span>
              <span class="val">${lt.continueSpan} tiles (${lt.continueSpan * 5} ft)</span>
            </div>
            <input type="range" id="lq-cont-span" min="1" max="16" step="0.5" value="${lt.continueSpan}" />
          </div>

          <div class="continue-pad">
            <span></span>
            <button class="btn small" data-lq-continue="N" title="Spawn connected segment flush on North (-Z) edge">+ North</button>
            <span></span>
            <button class="btn small" data-lq-continue="W" title="Spawn connected segment flush on West (-X) edge">+ West</button>
            <span class="continue-pad-center">Nivelar</span>
            <button class="btn small" data-lq-continue="E" title="Spawn connected segment flush on East (+X) edge">+ East</button>
            <span></span>
            <button class="btn small" data-lq-continue="S" title="Spawn connected segment flush on South (+Z) edge">+ South</button>
            <span></span>
          </div>

          <div class="grid-2" style="margin-top:8px">
            <button class="btn small" data-lq-action="match-neighbor" ${canMatchNeighbor ? '' : 'disabled'} title="Snap this surface's level to an adjacent touching liquid">Igualar ao vizinho</button>
            <button class="btn small" data-lq-action="duplicate">Duplicar</button>
          </div>
          <button class="btn small danger" style="width:100%;margin-top:6px" data-lq-action="delete-selected">Excluir superfície selecionada</button>
        </div>
      `
          : `
        <div class="section">
          <div class="hint-box">
            <strong>Draw mode:</strong> Drag on the map to place a flat liquid rectangle, or start near an existing liquid's edge to snap flush &amp; inherit its level.<br/><br/>
            <strong>Select / Resize:</strong> Drag edge <strong>◇</strong> handles to resize, or <strong>Shift+Drag</strong> any edge to pull out a connected continuation!
          </div>
        </div>
      `
      }

      <div class="section">
        <div class="section-title">Encaixe e posição</div>
        <label class="check-row">
          <input type="checkbox" id="lq-edge-snap" ${lt.edgeSnap ? 'checked' : ''} />
          <span>Encaixar nas bordas vizinhas</span>
        </label>
        <div class="control-row" style="margin-top:6px">
          <div class="control-label"><span>Passo da grade</span></div>
          <div class="grid-3">
            ${([0.25, 0.5, 1] as const)
              .map(
                (step) =>
                  `<button class="btn small ${Math.abs(lt.snapStep - step) < 0.01 ? 'active' : ''}" data-lq-step="${step}">${step} tile</button>`
              )
              .join('')}
          </div>
        </div>
      </div>

      <div class="section">
        <div class="section-title">Surfaces on ${c.activeLayer === 'interior' ? 'Interior' : 'Surface'} (${layerSurfaces.length})</div>
        ${
          layerSurfaces.length === 0
            ? `<div class="hint-box">Nenhum líquido nesta camada.</div>`
            : `<div class="liquid-list">
                ${layerSurfaces
                  .map((s) => {
                    const p = getLiquidPreset(s.preset);
                    const isSel = sel?.id === s.id;
                    const isLinked = !isSel && connectedIds.has(s.id);
                    return `
                      <div class="liquid-list-row ${isSel ? 'active' : isLinked ? 'linked' : ''}" data-lq-pick="${s.id}">
                        <span class="swatch-dot" style="background:${hexCss(s.colorHex ?? p.hex)}"></span>
                        <span class="liquid-list-label">${p.name} · ${s.width}×${s.length} · ${s.levelFeet >= 0 ? '+' : ''}${s.levelFeet.toFixed(1)}ft</span>
                        <button class="btn small danger liquid-list-del" data-lq-del="${s.id}" title="Delete surface">×</button>
                      </div>
                    `;
                  })
                  .join('')}
              </div>`
        }
      </div>
    `;

    // Bind events
    this.inspectorEl.querySelectorAll<HTMLButtonElement>('[data-lq-sub]').forEach((btn) => {
      btn.addEventListener('click', () => { c.setLiquidSubMode(btn.dataset.lqSub as LiquidSubMode); });
    });

    this.inspectorEl.querySelectorAll<HTMLButtonElement>('[data-lq-preset]').forEach((btn) => {
      btn.addEventListener('click', () => { c.setLiquidPreset(btn.dataset.lqPreset as LiquidPresetId); });
    });

    this.inspectorEl.querySelectorAll<HTMLButtonElement>('[data-lq-nudge]').forEach((btn) => {
      btn.addEventListener('click', () => { c.nudgeLiquidLevel(Number(btn.dataset.lqNudge)); });
    });

    this.inspectorEl.querySelectorAll<HTMLButtonElement>('[data-lq-continue]').forEach((btn) => {
      btn.addEventListener('click', () => {
        c.continueSelectedLiquid(btn.dataset.lqContinue as LiquidEdgeSide);
      });
    });

    this.inspectorEl.querySelectorAll<HTMLButtonElement>('[data-lq-step]').forEach((btn) => {
      btn.addEventListener('click', () => {
        lt.snapStep = Number(btn.dataset.lqStep);
        this.renderInspector();
      });
    });

    this.inspectorEl.querySelectorAll<HTMLButtonElement>('[data-lq-action]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const act = btn.dataset.lqAction;
        if (act === 'add-center') c.addLiquidAtMapCenter();
        else if (act === 'pick-terrain') {
          lt.pickingTerrainLevel = !lt.pickingTerrainLevel;
          this.render();
        } else if (act === 'match-neighbor') c.matchNeighborLiquidLevel();
        else if (act === 'duplicate') c.duplicateSelectedLiquid();
        else if (act === 'delete-selected') c.deleteSelectedLiquid();
      });
    });

    const levelRange = this.inspectorEl.querySelector<HTMLInputElement>('#lq-level-range');
    const levelNum = this.inspectorEl.querySelector<HTMLInputElement>('#lq-level-num');
    levelRange?.addEventListener('input', () => {
      const wasDirty = c.isDirty;
      c.setLiquidLevelFeet(Number(levelRange.value), false);
      const nextLevel = c.liquidTool.levelFeet;
      this.updateSliderReadout(levelRange, `${nextLevel >= 0 ? '+' : ''}${nextLevel.toFixed(2)} ft`);
      if (levelNum) levelNum.value = String(nextLevel);
      if (!wasDirty && c.isDirty) this.renderTopbar();
    });

    levelNum?.addEventListener('change', () => { c.setLiquidLevelFeet(Number(levelNum.value)); });

    const opacityRange = this.inspectorEl.querySelector<HTMLInputElement>('#lq-opacity');
    opacityRange?.addEventListener('input', () => {
      const wasDirty = c.isDirty;
      const val = Number(opacityRange.value);
      c.setLiquidOpacity(val, false);
      const nextOpacity = c.liquidTool.opacity ?? val;
      this.updateSliderReadout(opacityRange, `${Math.round(nextOpacity * 100)}%`);
      if (!wasDirty && c.isDirty) this.renderTopbar();
    });

    const bindRectInput = (id: string, key: 'x' | 'z' | 'width' | 'length'): void => {
      const el = this.inspectorEl.querySelector<HTMLInputElement>(`#${id}`);
      el?.addEventListener('change', () => {
        const val = Number(el.value);
        if (Number.isFinite(val)) {
          c.updateSelectedLiquidRect({ [key]: val });
        }
      });
    };
    bindRectInput('lq-w', 'width');
    bindRectInput('lq-l', 'length');
    bindRectInput('lq-x', 'x');
    bindRectInput('lq-z', 'z');

    const linkChk = this.inspectorEl.querySelector<HTMLInputElement>('#lq-link-conn');
    linkChk?.addEventListener('change', () => {
      lt.linkConnected = linkChk.checked;
      c.refreshLiquidOverlay();
      this.renderInspector();
    });

    const edgeSnapChk = this.inspectorEl.querySelector<HTMLInputElement>('#lq-edge-snap');
    edgeSnapChk?.addEventListener('change', () => {
      lt.edgeSnap = edgeSnapChk.checked;
    });

    const contSpan = this.inspectorEl.querySelector<HTMLInputElement>('#lq-cont-span');
    contSpan?.addEventListener('input', () => {
      lt.continueSpan = Number(contSpan.value);
      this.updateSliderReadout(contSpan, `${lt.continueSpan} tiles (${lt.continueSpan * 5} ft)`);
    });

    this.inspectorEl.querySelectorAll<HTMLElement>('[data-lq-pick]').forEach((row) => {
      row.addEventListener('click', (e) => {
        if ((e.target as HTMLElement).closest('[data-lq-del]')) return;
        lt.subMode = 'edit';
        c.selectLiquid(row.dataset.lqPick ?? null);
      });
    });

    this.inspectorEl.querySelectorAll<HTMLButtonElement>('[data-lq-del]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (btn.dataset.lqDel) c.deleteLiquidById(btn.dataset.lqDel);
      });
    });
  }
}
