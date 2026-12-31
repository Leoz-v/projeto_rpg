/**
 * WorldLab-inspired Studio UI for the standalone PixiJS 3D D&D Map Prototype.
 */

import { confirmThen } from '../../store/confirm';
import type { Asset3dCatalogStatus } from '../../../../shared/ipc';
import { heightUnitsToFeet, MAX_HEIGHT_UNITS, MIN_HEIGHT_UNITS, MIN_PROP_OFFSET_FEET, MAX_PROP_OFFSET_FEET } from '../terrain/constants';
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
import { OVERLAY_SHAPE_NAMES, getShapeById, overlayShapeLabel } from '../terrain/tileSurface';
import { DEFAULT_VARIATION_PERCENT, MAX_PATCH_SCALE, MAX_UNDERLAY_BLEND_WINDOW, MAX_VARIATION_STRENGTH, MIN_PATCH_SCALE, UNDERLAY_BLEND_PRESETS, sameUnderlayBlend } from '../terrain/underlayBlend';
import { arrangements, type Arrangement } from '../tools/placementArrangement';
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
  getCategoryLabel,
  getAssetDisplayName,
  getAssetDisplayTitle,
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
import { formatEditorNumber } from './editorLocale';
import { renderPathInspector } from './pathInspector';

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
  GRADE: 'Rampa', GAUSSIAN: 'Gaussiano', LINEAR: 'Linear', HARD: 'Borda rígida',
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
  if ((meta & TILE_AUTO_SEED) !== 0) tags.push('Semente');
  if ((meta & TILE_AUTO_GENERATED) !== 0) tags.push('Borda');
  if ((meta & TILE_MANUAL_LOCK) !== 0) tags.push('Travado');
  if ((meta & TILE_AUTO_UNDERLAY_OVERRIDE) !== 0) tags.push('Solo ajustado');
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
    this.controller.onAssetMessage = undefined;
    this.controller.onSaveShortcut = undefined;
    this.controller.onSaveAsShortcut = undefined;
    this.controller.onLoadShortcut = undefined;
    this.controller.isModalOpen = undefined;
  }

  private bindGlobalShortcuts(): void {
    this.controller.onAssetMessage = (message, isError) => { this.mapModals.showToast(message, isError); };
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
      { id: 'PATH', label: 'Traçados', key: '9' },
    ];

    const cliffHintBySub: Record<CliffSubMode, string> = {
      cliff: 'Clique para pintar faces rochosas · [ / ] raio · L troca de camada',
      hole: 'Clique para abrir recorte (revela o Interior abaixo) · Shift+Clique preenche · [ / ] raio',
      shadow: 'Clique para escurecer bordas e sombras (AO) · Shift+Clique clareia · [ / ] raio',
    };

    const liquidHint =
      c.liquidTool.pickingTerrainLevel
        ? 'Clique em qualquer ponto do terreno para copiar sua elevação para o nível do líquido'
        : c.liquidTool.subMode === 'draw'
          ? 'Arraste para desenhar líquido plano (encaixa nas bordas vizinhas e herda o nível) · [ / ] nível'
          : 'Clique seleciona · Arraste move · Alça ◇ redimensiona · Shift+Arraste borda continua · [ / ] nível · Alt+Clique exclui';

    const lightHintBySub: Record<LightSubMode, string> = {
      environment: 'Ajuste sol, predefinições e cores da luz · Botão esquerdo gira',
      place: 'Clique no terreno para colocar uma luz pontual avulsa · Botão direito gira a câmera',
      select: 'Clique para selecionar/arrastar uma luz pontual · Alt+Clique ou Delete remove · Botão direito gira a câmera',
    };

    const assetHintBySub: Record<AssetSubMode, string> = {
      place: 'Clique coloca · Ctrl+Clique seleciona · R gira · [ / ] escala · Alt+Clique exclui · L troca de camada',
      select: 'Shift+Clique alterna · Arraste move ou seleciona · Ctrl+C copia · Ctrl+V cola no cursor · Ctrl+D duplica · R gira · Del exclui',
      replace: 'Clique num objeto para trocar pelo modelo escolhido · Alt+Clique exclui · L troca de camada',
    };

    const toolHints: Record<ActiveToolId, string> = {
      PATH: c.pathMode === 'select' ? 'Selecione um traçado · Arraste os pontos · Shift + clique insere · Enter aplica' :
        'Clique para marcar pontos · Enter aplica · Backspace remove o último · Esc cancela',
      SCULPT: 'Clique para esculpir · Shift inverte · [ / ] ajusta o raio · L troca de camada',
      PAINT: 'Clique para pintar · R gira · [ / ] ajusta o raio · L troca de camada',
      CLIFF: cliffHintBySub[c.cliffSubMode],
      LIQUID: liquidHint,
      ASSET: assetHintBySub[c.assetTool.subMode],
      LIGHT: lightHintBySub[c.lightTool.subMode],
      MEASURE: 'Arraste para medir distância e desnível',
      ORBIT: 'Arraste para girar · WASD movimenta · Roda do mouse aproxima/afasta · L troca de camada',
    };

    const shading: TerrainShadingMode = c.renderer.currentShadingMode;
    const camMode: CameraViewMode = c.scene.viewMode;
    const lightPresetLabel = LIGHTING_PRESET_LABELS[c.lighting.settings.preset];
    const safeMapName = escapeHtml(c.mapName);
    const saveTargetLabel = escapeHtml(describeSaveTarget(c.saveTarget));
    const saveBtnTitle = c.saveTarget
      ? `Salvar diretamente em ${saveTargetLabel} (Ctrl+S)`
      : 'Salvar mapa em maps/ ou arquivo (Ctrl+S)';

    this.topbarEl.innerHTML = `
      <div class="topbar-row topbar-row-primary">
        <div class="topbar-cluster">
          <div class="brand">
            <span>Estúdio 3D</span>
            <span class="brand-pill">5 ft / 1,5 m</span>
          </div>
          <span class="topbar-divider"></span>
          <span class="topbar-kicker">Mapa</span>
          <button class="map-name-pill" data-action="save-as-map" title="${safeMapName} (${c.grid.width}×${c.grid.length} células · ${saveTargetLabel}) — Salvar como ou renomear">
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
                : `<button class="btn small" data-action="new-map" title="Criar novo mapa com tamanho e modelo personalizados">Novo</button>
                   <button class="btn small ${c.isDirty ? 'primary' : ''}" data-action="save-map" title="${saveBtnTitle}">Salvar</button>
                   <button class="btn small" data-action="save-as-map" title="Salvar com novo nome ou arquivo .vttmap.json (Ctrl+Shift+S)">Salvar como</button>
                   <button class="btn small" data-action="load-map" title="Abrir mapa salvo ou arquivo .vttmap.json (Ctrl+O)">Abrir</button>`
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
              ? `<button class="btn small ${c.showSurfaceGhost ? 'active' : ''}" data-action="toggle-ghost-surface" title="Mostrar o piso da Superfície translúcido acima para alinhar entradas de cavernas e salas">Teto</button>`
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
                ? 'Plano + Luz'
                : shading === 'worldlab_flat'
                  ? 'Plano RS2'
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
    } else if (tool === 'PATH') {
      renderPathInspector(this.inspectorEl, this.controller);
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
            Clique e arraste em qualquer ponto do terreno para medir a distância tática
            (<strong>5 ft / 1,5 m</strong> por célula) e o desnível (<strong>Δh</strong> em pés).
          </div>
        </div>
      `;
    } else {
      this.inspectorEl.innerHTML = `
        <div class="section">
          <div class="section-title">Órbita da câmera</div>
          <div class="hint-box">
            <strong>Arrastar com o botão esquerdo ou direito</strong> Girar câmera<br/>
            <strong>Botão do meio, WASD ou setas</strong> Mover pelo mapa<br/>
            <strong>Roda do mouse</strong> Aproximar ou afastar<br/><br/>
            Dica: arrastar com o botão direito gira e WASD movimenta mesmo com as ferramentas de Relevo ou Pintura ativas.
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
    const terraceFt = formatEditorNumber(heightUnitsToFeet(s.terraceStep), 1);
    const featureFt = formatEditorNumber(heightUnitsToFeet(s.featureHeight), 1);
    const slopeFt = formatEditorNumber(heightUnitsToFeet(s.maxSlope), 1);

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
            <div class="field-row"><span>Amplitude do ruído</span><strong>${formatEditorNumber(heightUnitsToFeet(s.noiseAmplitude), 1)} ft</strong></div>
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
            <option value="UNDERLAY" ${s.maskMode === 'UNDERLAY' ? 'selected' : ''}>Por material do solo base</option>
            <option value="OVERLAY" ${s.maskMode === 'OVERLAY' ? 'selected' : ''}>Por material do revestimento</option>
          </select>
        </div>
        ${
          s.maskMode === 'HEIGHT'
            ? `<div class="field">
                <div class="field-row"><span>Altura mínima</span><strong>${formatEditorNumber(heightUnitsToFeet(s.maskMinHeight), 1)} ft</strong></div>
                <input type="range" id="sc-mask-min-h" min="${MIN_HEIGHT_UNITS}" max="${MAX_HEIGHT_UNITS}" step="32" value="${s.maskMinHeight}" />
              </div>
              <div class="field">
                <div class="field-row"><span>Altura máxima</span><strong>${formatEditorNumber(heightUnitsToFeet(s.maskMaxHeight), 1)} ft</strong></div>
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
      (n) => `${formatEditorNumber(heightUnitsToFeet(n), 1)} ft (${n} u)`
    );
    bindRange('sc-terrace-trans', (n) => (s.terraceTransitionPercent = n), (n) => `${n}%`);
    bindRange('sc-plateau', (n) => (s.plateauInnerPercent = n), (n) => `${n}%`);
    bindRange('sc-feature-h', (n) => (s.featureHeight = n), (n) => `${formatEditorNumber(heightUnitsToFeet(n), 1)} ft`);
    bindRange('sc-crest', (n) => (s.ridgeCrestPercent = n), (n) => `${n}%`);
    bindRange('sc-noise-amp', (n) => (s.noiseAmplitude = n), (n) => `${formatEditorNumber(heightUnitsToFeet(n), 1)} ft`);
    bindRange(
      'sc-max-slope',
      (n) => (s.maxSlope = n),
      (n) => (n === 0 ? 'Livre' : `${formatEditorNumber(heightUnitsToFeet(n), 1)} ft/célula`)
    );
    bindRange('sc-mask-min-h', (n) => (s.maskMinHeight = Math.min(n, s.maskMaxHeight)), (n) => formatEditorNumber(heightUnitsToFeet(n), 1) + ' ft');
    bindRange('sc-mask-max-h', (n) => (s.maskMaxHeight = Math.max(n, s.maskMinHeight)), (n) => formatEditorNumber(heightUnitsToFeet(n), 1) + ' ft');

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
    const blend = this.controller.grid.underlayBlend;
    const blendPreset = UNDERLAY_BLEND_PRESETS.find((preset) => sameUnderlayBlend(preset, blend));

    this.inspectorEl.innerHTML = `
      <div class="section">
        <div class="section-title">Camada de pintura</div>
        <div class="grid-3">
          <button class="btn small ${p.layer === 'UNDERLAY' ? 'active' : ''}" data-layer="UNDERLAY" title="Pintar o solo base, com transições suaves entre materiais vizinhos">Solo base</button>
          <button class="btn small ${p.layer === 'OVERLAY' ? 'active' : ''}" data-layer="OVERLAY" title="Aplicar um revestimento sobre o solo base, com contornos definidos">Revestimento</button>
          <button class="btn small ${p.layer === 'ERASE_OVERLAY' ? 'active' : ''}" data-layer="ERASE_OVERLAY" title="Remover apenas o revestimento, preservando o solo base">Apagar</button>
        </div>
        <div class="hint-box">
          ${p.layer === 'UNDERLAY'
            ? 'Pinte o solo base: grama, terra, areia ou rocha, com transições suaves.'
            : p.layer === 'OVERLAY'
              ? 'Aplique materiais sobre o solo base, como caminhos, pisos ou trechos de grama, com formas e bordas definidas.'
              : 'Remova o revestimento para expor o solo base.'}
        </div>
        <div class="grid-2">
          <button class="btn small ${p.brushShape === 'CIRCLE' ? 'active' : ''}" data-bshape="CIRCLE">Círculo</button>
          <button class="btn small ${p.brushShape === 'SQUARE' ? 'active' : ''}" data-bshape="SQUARE">Quadrado</button>
        </div>
        <div class="field">
          <div class="field-row"><span>Raio do pincel</span><strong>${p.radius} (${p.radius === 0 ? '1 célula' : `${(p.radius * 2 + 1) * 5} ft`})</strong></div>
          <input type="range" id="pt-radius" min="0" max="6" step="1" value="${p.radius}" />
        </div>
      </div>

      ${p.layer === 'UNDERLAY' ? `
        <div class="section">
          <div class="section-title">Mescla do solo base</div>
          <div class="field">
            <div class="field-row"><span>Predefinição</span></div>
            <select id="pt-blend-preset" aria-label="Predefinição de mescla do solo base">
              <option value="custom" ${blendPreset ? '' : 'selected'} disabled>Personalizada</option>
              ${UNDERLAY_BLEND_PRESETS.map((preset) =>
                `<option value="${preset.id}" ${blendPreset?.id === preset.id ? 'selected' : ''}>${preset.label}</option>`).join('')}
            </select>
          </div>
          <div class="hint-box">${blendPreset?.description ?? 'Mescla personalizada.'} A configuração vale para todo o solo base da camada atual (${this.controller.activeLayer === 'interior' ? 'Interior' : 'Superfície'}).</div>
          <div class="field">
            <div class="field-row" title="Largura da região de materiais vizinhos; não altera o tamanho do pincel"><span>Alcance</span><strong>${blend.windowSize} × ${blend.windowSize} células</strong></div>
            <input type="range" id="pt-blend-window" aria-label="Alcance da mescla" min="1" max="${MAX_UNDERLAY_BLEND_WINDOW}" step="1" value="${blend.windowSize}" />
          </div>
          <div class="field">
            <div class="field-row" title="Quanto a mistura de materiais vizinhos altera a cor local"><span>Intensidade</span><strong>${blend.strength}%</strong></div>
            <input type="range" id="pt-blend-strength" aria-label="Intensidade da mescla" min="0" max="100" step="1" value="${blend.strength}" />
          </div>
          <div class="section-title">Variação de cor</div>
          <div class="field">
            <div class="field-row" title="Contraste das manchas naturais de tonalidade, saturação e luminosidade. 0% elimina a variação procedural."><span>Variação das cores</span><strong>${blend.variationStrength ?? DEFAULT_VARIATION_PERCENT}%</strong></div>
            <input type="range" id="pt-blend-variation" aria-label="Variação das cores do solo" min="0" max="${MAX_VARIATION_STRENGTH}" step="1" value="${blend.variationStrength ?? DEFAULT_VARIATION_PERCENT}" />
          </div>
          <div class="field">
            <div class="field-row" title="Tamanho das manchas de cor; valores menores criam detalhes mais próximos. Não altera o alcance da mescla."><span>Escala das manchas</span><strong>${blend.patchScale ?? DEFAULT_VARIATION_PERCENT}%</strong></div>
            <input type="range" id="pt-blend-patch-scale" aria-label="Escala das manchas de cor" min="${MIN_PATCH_SCALE}" max="${MAX_PATCH_SCALE}" step="1" value="${blend.patchScale ?? DEFAULT_VARIATION_PERCENT}" />
          </div>
        </div>` : ''}

      ${
        p.layer === 'OVERLAY' || p.layer === 'ERASE_OVERLAY'
          ? `
        <div class="section">
          <div class="section-title">
            <span>Formas do revestimento</span>
            <span>${p.autoTile ? 'Auto' : 'Manual'}</span>
          </div>
          <label class="checkbox-row">
            <input type="checkbox" id="pt-autotile" ${p.autoTile ? 'checked' : ''} />
            <span>Ajuste automático das formas (suavização de bordas)</span>
          </label>
          ${
            p.autoTile
              ? `
            <div class="hint-box">
              <strong>Ajuste automático de formas:</strong> suaviza contornos para gerar formas inteiras, diagonais, meias-células, cantos e curvas sem serrilhado. Desmarque para entrar no <strong>Bloqueio manual</strong> e posicionar as 12 formas livremente.
            </div>
            <button class="btn small" id="pt-resolve-all">Recalcular formas automáticas</button>`
              : p.layer === 'OVERLAY'
                ? `
            <div class="field-row">
              <span>${overlayShapeLabel(p.overlayShape)}</span>
              <button class="btn small" id="pt-rot-btn">Girar ${p.overlayRotation * 90}° (R)</button>
            </div>
            <div class="shape-grid">
              ${OVERLAY_SHAPE_NAMES.slice(1)
                .map((name, idx) => {
                  const sid = idx + 1;
                  const shortLabel = ['Inteira', 'Diagonal', 'Metade', 'Canto P', 'Canto G', 'Trapézio',
                    'Esq. P', 'Dir. P', 'Esq. G', 'Dir. G', 'Leque P', 'Leque G'][idx] ?? name;
                  return `<button class="shape-tile-btn ${p.overlayShape === sid ? 'active' : ''}" data-shape-id="${sid}" title="${name}">
                    ${renderRs2ShapeSvg(sid, p.overlayRotation, getMaterial(p.overlayId).hex)}
                    <span>${shortLabel}</span>
                  </button>`;
                })
                .join('')}
            </div>`
                : `<div class="hint-box">No modo manual, apagar remove o revestimento e limpa os bloqueios de forma.</div>`
          }
        </div>`
          : ''
      }

      ${
        p.layer !== 'ERASE_OVERLAY'
          ? `
        <div class="section">
          <div class="section-title">
            <span>${p.layer === 'UNDERLAY' ? 'Materiais do solo base' : 'Materiais de revestimento'}</span>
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
          `${p.radius} (${p.radius === 0 ? '1 célula' : `${(p.radius * 2 + 1) * 5} ft`})`
        );
      };
    }
    const presetSelect = this.inspectorEl.querySelector<HTMLSelectElement>('#pt-blend-preset');
    if (presetSelect) {
      presetSelect.onchange = () => {
        const preset = UNDERLAY_BLEND_PRESETS.find((entry) => entry.id === presetSelect.value);
        if (preset) this.controller.setUnderlayBlend(preset);
      };
    }
    const windowInput = this.inspectorEl.querySelector<HTMLInputElement>('#pt-blend-window');
    if (windowInput) {
      windowInput.oninput = () => { this.updateSliderReadout(windowInput, `${windowInput.value} × ${windowInput.value} células`); };
      windowInput.onchange = () => { this.controller.setUnderlayBlend({ ...blend, windowSize: Number(windowInput.value) }); };
    }
    const strengthInput = this.inspectorEl.querySelector<HTMLInputElement>('#pt-blend-strength');
    if (strengthInput) {
      strengthInput.oninput = () => { this.updateSliderReadout(strengthInput, `${strengthInput.value}%`); };
      strengthInput.onchange = () => { this.controller.setUnderlayBlend({ ...blend, strength: Number(strengthInput.value) }); };
    }
    const variationInput = this.inspectorEl.querySelector<HTMLInputElement>('#pt-blend-variation');
    if (variationInput) {
      variationInput.oninput = () => { this.updateSliderReadout(variationInput, `${variationInput.value}%`); };
      variationInput.onchange = () => { this.controller.setUnderlayBlend({ ...blend, variationStrength: Number(variationInput.value) }); };
    }
    const patchScaleInput = this.inspectorEl.querySelector<HTMLInputElement>('#pt-blend-patch-scale');
    if (patchScaleInput) {
      patchScaleInput.oninput = () => { this.updateSliderReadout(patchScaleInput, `${patchScaleInput.value}%`); };
      patchScaleInput.onchange = () => { this.controller.setUnderlayBlend({ ...blend, patchScale: Number(patchScaleInput.value) }); };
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

    const cliffModeLabels: Record<TerrainCliffMode, string> = {
      DETECT: 'Detectar',
      FORCE: 'Forçar',
      ERASE: 'Apagar',
    };

    this.inspectorEl.innerHTML = `
      <div class="section">
        <div class="section-title">
          <span>Penhascos e aberturas</span>
          <span>${sub === 'cliff' ? 'Faces rochosas' : sub === 'hole' ? `${holeCount} ${holeCount === 1 ? 'abertura' : 'aberturas'}` : 'Sombra (AO)'}</span>
        </div>
        <div class="grid-3">
          <button class="btn small ${sub === 'cliff' ? 'active' : ''}" data-csub="cliff" title="Pintar faces rochosas facetadas em encostas">Penhasco</button>
          <button class="btn small ${sub === 'hole' ? 'active' : ''}" data-csub="hole" title="Abrir ou preencher recortes no terreno (revela a camada Interior abaixo)">Abertura</button>
          <button class="btn small ${sub === 'shadow' ? 'active' : ''}" data-csub="shadow" title="Pintar sombra ambiente em entradas de cavernas e bases de penhascos">Sombra</button>
        </div>
      </div>

      ${
        sub === 'cliff'
          ? `
        <div class="section">
          <div class="section-title">Pincel de penhascos</div>
          <div class="grid-3">
            ${(['DETECT', 'FORCE', 'ERASE'] as TerrainCliffMode[])
              .map((m) => `<button class="btn small ${cl.mode === m ? 'active' : ''}" data-cmode="${m}">${cliffModeLabels[m]}</button>`)
              .join('')}
          </div>
          <div class="field">
            <div class="field-row"><span>Raio ([ / ])</span><strong>${cl.radius} ${cl.radius === 1 ? 'célula' : 'células'}</strong></div>
            <input type="range" id="cl-radius" min="0" max="8" step="1" value="${cl.radius}" />
          </div>
          <div class="field">
            <div class="field-row"><span>Inclinação mínima</span><strong>${formatEditorNumber(heightUnitsToFeet(cl.slopeThreshold), 1)} ft/célula</strong></div>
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
            <strong>Detectar</strong> aplica rocha facetada apenas em encostas íngremes. Use <strong>Rocha da caverna</strong> para combinar perfeitamente com pedra subterrânea.
          </div>
        </div>`
          : sub === 'hole'
            ? `
        <div class="section">
          <div class="section-title">
            <span>Recorte do terreno</span>
            <span>${holeCount} ${holeCount === 1 ? 'abertura' : 'aberturas'}</span>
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
            <div class="field-row"><span>Raio ([ / ])</span><strong>${hb.radius} (${hb.radius === 0 ? '1 célula' : `${(hb.radius * 2 + 1) * 5} ft`})</strong></div>
            <input type="range" id="hl-radius" min="0" max="6" step="1" value="${hb.radius}" />
          </div>
          <button class="btn small" id="hl-restore-all" ${holeCount === 0 ? 'disabled' : ''}>Restaurar todas as aberturas (${holeCount})</button>
          <div class="hint-box">
            Abra uma entrada de 1–2 células na <strong>Superfície</strong> sem alterar o formato da colina — a camada <strong>Interior</strong> fica logo abaixo (pressione <strong>L</strong> para alternar). Segure <strong>Shift</strong> para preencher.
          </div>
        </div>`
            : `
        <div class="section">
          <div class="section-title">
            <span>Sombras dos vértices</span>
            <span>${sb.action === 'DARKEN' ? 'Escurecer' : 'Clarear'}</span>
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
            <div class="field-row"><span>Raio ([ / ])</span><strong>${sb.radius} ${sb.radius === 1 ? 'célula' : 'células'}</strong></div>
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
            Pinte sombras suaves em bocas de caverna, bases de penhascos e sob saliências. Segure <strong>Shift</strong> para clarear.
          </div>
        </div>`
      }

      <div class="section">
        <div class="section-title">
          <span>Camada interna</span>
          <span id="cl-int-depth-badge">${c.activeLayer === 'interior' ? 'Ativa' : `-${c.interiorDepthFeet} ft`}</span>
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
          Sua <strong>Superfície</strong> mantém o formato exato e funciona naturalmente como teto da caverna. Alterne para o <strong>Interior</strong> (<strong>L</strong>) para esculpir, pintar e mobiliar cavernas abaixo.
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
        this.updateSliderReadout(rEl, `${cl.radius} ${cl.radius === 1 ? 'célula' : 'células'}`);
      };
    }
    const tEl = this.inspectorEl.querySelector<HTMLInputElement>('#cl-thresh');
    if (tEl) {
      tEl.oninput = () => {
        cl.slopeThreshold = Number(tEl.value);
        this.updateSliderReadout(tEl, `${formatEditorNumber(heightUnitsToFeet(cl.slopeThreshold), 1)} ft/célula`);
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
          `${hb.radius} (${hb.radius === 0 ? '1 célula' : `${(hb.radius * 2 + 1) * 5} ft`})`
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
        this.updateSliderReadout(shRad, `${sb.radius} ${sb.radius === 1 ? 'célula' : 'células'}`);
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
    const tx = this.controller.getActiveAssetTransformState();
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
        const name = getAssetDisplayName(p.entry);
        counts.set(name, (counts.get(name) ?? 0) + 1);
      }
      const entries = [...counts.entries()].sort((x, y) => y[1] - x[1]);
      const head = entries.slice(0, 3).map(([name, count]) => `${count}× ${escapeHtml(name)}`);
      if (entries.length > 3) {
        head.push(`+${entries.length - 3} mais`);
      }
      return head.join(' · ');
    })();
    const { groupPivot, pickingGroupPivot, lastArrangement } = this.controller;
    const pivotOptions = { median: 'Centro do grupo', active: 'Objeto principal', individual: 'Individual', pick: 'Escolher célula' };
    const pivotMode = pickingGroupPivot || typeof groupPivot === 'object' ? 'pick' : groupPivot;
    const canRepeat = lastArrangement && selectedProps.length >= arrangements[lastArrangement].minimum;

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
          <span>${layerPlacedCount} em ${layerLabel}</span>
        </div>
        <div class="grid-3">
          <button class="btn small ${a.subMode === 'place' ? 'active' : ''}" data-asub="place" title="Mostra prévia 3D ao passar o mouse; clique para posicionar">Colocar</button>
          <button class="btn small ${a.subMode === 'select' ? 'active' : ''}" data-asub="select" title="Clique seleciona · Shift+Clique alterna · Arraste no vazio para seleção em caixa">Selecionar</button>
          <button class="btn small ${a.subMode === 'replace' ? 'active' : ''}" data-asub="replace" title="Clique em qualquer objeto no mapa para trocá-lo pelo modelo selecionado">Trocar</button>
        </div>
        <div class="grid-4">
          <button class="btn small ${a.snapMode === 'center' ? 'active' : ''}" data-snap="center" title="Encaixar no centro da célula">Centro</button>
          <button class="btn small ${a.snapMode === 'corner' ? 'active' : ''}" data-snap="corner" title="Encaixar no vértice/canto da célula">Canto</button>
          <button class="btn small ${a.snapMode === 'wall' ? 'active' : ''}" data-snap="wall" title="Fixar em faces de parede ou arestas da célula na altura correta">Parede</button>
          <button class="btn small ${a.snapMode === 'free' ? 'active' : ''}" data-snap="free" title="Posicionamento livre sem grade">Livre</button>
        </div>
        ${
          a.snapMode !== 'wall'
            ? `
          <label class="checkbox-row" title="Detecta modelos abaixo do cursor para empilhar torres, telhados, caixas ou braseiros sobre o topo">
            <input type="checkbox" id="as-stack" ${a.stackOnModels ? 'checked' : ''} />
            <span>Empilhar sobre modelos (encaixe no topo · borda verde)</span>
          </label>`
            : ''
        }
        <label class="checkbox-row" title="Coloca o modelo apenas como decoração visual, desativando colisão de piso e obstáculos">
          <input type="checkbox" id="as-decoration" ${tx.decoration ? 'checked' : ''} />
          <span>Decoração sem colisão</span>
        </label>
        ${
          a.snapMode === 'wall'
            ? `
          <div class="field">
            <div class="field-row"><span>Decoração de parede</span><strong>Montagem</strong></div>
            <div class="grid-2">
              <button class="btn small ${a.wallDecorMode === 'straight_offset' ? 'active' : ''}" data-wmode="straight_offset" title="Deslocar para fora pela espessura da parede de apoio">Distância da parede</button>
              <button class="btn small ${a.wallDecorMode === 'straight_no_offset' ? 'active' : ''}" data-wmode="straight_no_offset" title="Rente à aresta da célula ou face da parede">Rente</button>
              <button class="btn small ${a.wallDecorMode === 'diagonal_offset' ? 'active' : ''}" data-wmode="diagonal_offset" title="Face externa de parede diagonal (+45°)">Exterior</button>
              <button class="btn small ${a.wallDecorMode === 'diagonal_no_offset' ? 'active' : ''}" data-wmode="diagonal_no_offset" title="Face interna de parede diagonal (+225°)">Interior</button>
            </div>
          </div>
          <div class="field">
            <div class="field-row"><span>Alinhamento</span><strong>${a.wallEdgeAlign === 'corner' ? 'Canto' : 'Centro'}</strong></div>
            <div class="grid-2">
              <button class="btn small ${a.wallEdgeAlign === 'center' ? 'active' : ''}" data-walign="center" title="Centralizar na aresta da célula (modelos de largura ímpar)">Centro</button>
              <button class="btn small ${a.wallEdgeAlign === 'corner' ? 'active' : ''}" data-walign="corner" title="Encaixar no canto da célula ao longo da aresta (modelos de largura par)">Canto</button>
            </div>
          </div>
          <div class="field">
            <div class="field-row"><span>Distância adicional</span><strong>${a.wallOffsetFeet >= 0 ? '+' : ''}${formatEditorNumber(a.wallOffsetFeet, 1)} ft</strong></div>
            <input type="range" id="as-woff" min="-1" max="2" step="0.2" value="${a.wallOffsetFeet}" />
          </div>
          <div class="hint-box">
            Passe o mouse sobre qualquer <strong>parede, torre ou passagem</strong> (borda âmbar) ou aresta de célula (borda ciano) para fixar tochas, braseiros, estandartes, toldos e placas na altura correta.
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
            <span>${selectedProps.length} selecionados</span>
          </div>
          <div class="hint-box" style="margin-bottom:6px">
            ${multiSummary}
            ${selectedProp ? `<br>Principal · ${escapeHtml(getAssetDisplayName(selectedProp.entry))} (${formatEditorNumber(selectedProp.tileX, 1)}; ${formatEditorNumber(selectedProp.tileZ, 1)})` : ''}
          </div>
          <div class="grid-2">
            <button class="btn small" id="as-replace-one" ${a.selectedAsset ? '' : 'disabled'} title="Trocar todos os ${selectedProps.length} objetos selecionados por '${escapeHtml(a.selectedAsset ? getAssetDisplayName(a.selectedAsset) : '')}'">
              Trocar selecionados (${selectedProps.length})
            </button>
            <button class="btn small" id="as-select-all" ${layerPlacedCount === 0 ? 'disabled' : ''} title="Selecionar todos os objetos em ${layerLabel} (Ctrl+A)">
              Selecionar todos (${layerPlacedCount})
            </button>
          </div>
          <label class="checkbox-row">
            <input type="checkbox" id="as-keep-scale" ${a.preserveScaleOnReplace ? 'checked' : ''} />
            <span>Manter tamanho ao trocar</span>
          </label>
          <div class="grid-3">
            <button class="btn small" id="as-dup" title="Duplicar grupo selecionado (Ctrl+D)">Duplicar (${selectedProps.length})</button>
            <button class="btn small danger" id="as-del-sel" title="Excluir todos os objetos selecionados (Del)">Excluir (${selectedProps.length})</button>
            <button class="btn small" id="as-desel" title="Limpar seleção (Esc)">Desmarcar</button>
          </div>
        </div>
        <div class="section">
          <div class="section-title">Organizar seleção</div>
          <div class="grid-2">
            ${Object.entries(arrangements).map(([key, { label, minimum }]) => `
              <button class="btn small" data-arrange="${key}"
                ${selectedProps.length < minimum ? 'disabled title="Selecione pelo menos três objetos"' : ''}>${label}</button>
            `).join('')}
          </div>
          ${canRepeat ? `<button class="btn small" id="as-repeat-arrangement" data-arrange="${lastArrangement}">Repetir · ${arrangements[lastArrangement].label}</button>` : ''}
          <div class="field-row">Pivô do giro (Y)</div>
          <div class="grid-2">
            ${Object.entries(pivotOptions).map(([mode, label]) => `
              <button class="btn small ${pivotMode === mode ? 'active' : ''}" data-group-pivot="${mode}"
                aria-pressed="${pivotMode === mode}">${label}</button>
            `).join('')}
          </div>
          ${pickingGroupPivot
            ? '<div class="hint-box" role="status">Clique em uma célula do mapa para definir o pivô. Esc cancela.</div>'
            : typeof groupPivot === 'object'
              ? `<div class="hint-box">Pivô na célula X ${Math.floor(groupPivot.tileX)} · Z ${Math.floor(groupPivot.tileZ)}</div>`
              : ''}
        </div>`
          : selectedProp
            ? `
        <div class="section">
          <div class="section-title">
            <span>Objeto selecionado</span>
            <span>(${formatEditorNumber(selectedProp.tileX, 1)}; ${formatEditorNumber(selectedProp.tileZ, 1)})</span>
          </div>
          <div class="field-row">
            <strong>${escapeHtml(getAssetDisplayName(selectedProp.entry))}</strong>
            <span class="cat-badge">${selectedProp.entry.nominalWidthTiles}×${selectedProp.entry.nominalLengthTiles} (${selectedProp.entry.nominalWidthTiles * 5}×${selectedProp.entry.nominalLengthTiles * 5} ft)</span>
          </div>
          ${
            isCaveMouthEntry(selectedProp.entry) || selectedProp.caveVoidEnabled
              ? `
            <label class="checkbox-row" title="Túnel escuro opcional sem iluminação para entradas cênicas sem saída">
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
            <button class="btn small" id="as-replace-one" ${a.selectedAsset ? '' : 'disabled'} title="Trocar este objeto pelo modelo '${escapeHtml(a.selectedAsset ? getAssetDisplayName(a.selectedAsset) : '')}'">
              Trocar pelo escolhido
            </button>
            <button class="btn small" id="as-replace-all" ${a.selectedAsset ? '' : 'disabled'} title="Trocar todos os ${sameTypeCount} objetos '${escapeHtml(getAssetDisplayName(selectedProp.entry))}' no mapa">
              Trocar todos (${sameTypeCount})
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
          <button class="btn small" data-arrange="ground">${arrangements.ground.label}</button>
        </div>`
            : a.subMode === 'select'
              ? `
        <div class="section">
          <div class="section-title">
            <span>Seleção múltipla</span>
            <span>${layerPlacedCount} em ${layerLabel}</span>
          </div>
          <div class="hint-box" style="margin-bottom:6px">
            <strong>Clique</strong> num objeto, <strong>Shift+Clique</strong> para alternar ou <strong>arraste uma caixa</strong> no espaço vazio para selecionar vários objetos.
          </div>
          <button class="btn small" id="as-select-all" style="width:100%" ${layerPlacedCount === 0 ? 'disabled' : ''} title="Selecionar todos os objetos em ${layerLabel} (Ctrl+A)">
            Selecionar todos em ${layerLabel} (${layerPlacedCount})
          </button>
        </div>`
              : ''
      }

      <div class="section">
        <button type="button" class="section-title section-toggle" id="as-toggle-transform" aria-expanded="${!this.assetTransformCollapsed}">
          <span>${this.assetTransformCollapsed ? '▸' : '▾'} Tamanho e transformação</span>
          <span>${this.assetTransformCollapsed ? `${formatEditorNumber(tx.scaleX, 2)}× · ${Math.round(tx.rotationDegrees)}°` : selectedProp ? 'Edição ao vivo' : 'Prévia'}</span>
        </button>
        ${
          this.assetTransformCollapsed
            ? ''
            : `
        <div class="field">
          <div class="field-row"><span>Escala</span></div>
          <select id="as-scale-policy">
            <option value="auto_dnd" ${tx.scalePolicy === 'auto_dnd' ? 'selected' : ''}>Automática (grade de 5 ft)</option>
            <option value="tile_1_5m" ${tx.scalePolicy === 'tile_1_5m' ? 'selected' : ''}>Por célula (1,5 m / 5 ft)</option>
            <option value="metric_1_0m" ${tx.scalePolicy === 'metric_1_0m' ? 'selected' : ''}>Original (1 m)</option>
          </select>
        </div>

        <div class="grid-3">
          ${scalePresets
            .map(
              (preset) =>
                `<button class="btn small ${Math.abs(tx.scaleX - preset) < 0.02 && tx.uniformScale ? 'active' : ''}" data-spreset="${preset}">${preset.toLocaleString('pt-BR')}×</button>`
            )
            .join('')}
        </div>

        <label class="checkbox-row">
          <input type="checkbox" id="as-uniform" ${tx.uniformScale ? 'checked' : ''} />
          <span>Escala uniforme ([ / ] ou − / +)</span>
        </label>

        ${
          tx.uniformScale
            ? `
          <div class="field">
            <div class="field-row"><span>Escala uniforme</span><strong>${formatEditorNumber(tx.scaleX, 2)}×</strong></div>
            <input type="range" id="as-scale-u" min="0.2" max="4.0" step="0.05" value="${tx.scaleX}" />
          </div>`
            : `
          <div class="field">
            <div class="field-row"><span>Largura (X)</span><strong>${formatEditorNumber(tx.scaleX, 2)}×</strong></div>
            <input type="range" id="as-scale-x" min="0.2" max="4.0" step="0.05" value="${tx.scaleX}" />
          </div>
          <div class="field">
            <div class="field-row"><span>Altura (Y)</span><strong>${formatEditorNumber(tx.scaleY, 2)}×</strong></div>
            <input type="range" id="as-scale-y" min="0.2" max="4.0" step="0.05" value="${tx.scaleY}" />
          </div>
          <div class="field">
            <div class="field-row"><span>Profundidade (Z)</span><strong>${formatEditorNumber(tx.scaleZ, 2)}×</strong></div>
            <input type="range" id="as-scale-z" min="0.2" max="4.0" step="0.05" value="${tx.scaleZ}" />
          </div>`
        }

        <div class="grid-2" style="margin-bottom:6px">
          <button
            class="btn small ${tx.flipX ? 'active' : ''}"
            id="as-flip-x"
            title="Espelhar objeto horizontalmente no eixo X local (F)"
          >
            Espelhar horizontal (F)${tx.flipX ? ' ✓' : ''}
          </button>
          <button
            class="btn small ${a.showRotationGizmo ? 'active' : ''}"
            id="as-gizmo-toggle"
            title="Mostrar ou ocultar o controle de rotação 3D no objeto selecionado (G)"
          >
            Gizmo 3D (G)${a.showRotationGizmo ? ' ✓' : ''}
          </button>
        </div>

        <div class="field">
          <div class="field-row">
            <span><strong style="color:#42eb70">Y</strong> Giro (R / Shift+R)</span>
            <strong>${Math.round(tx.rotationDegrees)}°</strong>
          </div>
          <input type="range" id="as-rot-slider" min="0" max="355" step="5" value="${Math.round(tx.rotationDegrees)}" />
          <div class="grid-3">
            <button class="btn small" id="as-rot-90">+90°</button>
            <button class="btn small" id="as-rot-15">+15°</button>
            <button class="btn small" id="as-rot-0">0°</button>
          </div>
        </div>

        <div class="field">
          <div class="field-row">
            <span><strong style="color:#f54747">X</strong> Inclinação (X / Shift+X)</span>
            <strong>${Math.round(tx.rotationXDegrees)}°</strong>
          </div>
          <input type="range" id="as-rot-x-slider" min="0" max="355" step="5" value="${Math.round(tx.rotationXDegrees)}" />
          <div class="grid-3">
            <button class="btn small" id="as-rot-x-90">+90°</button>
            <button class="btn small" id="as-rot-x-15">+15°</button>
            <button class="btn small" id="as-rot-x-0">0°</button>
          </div>
        </div>

        <div class="field">
          <div class="field-row">
            <span><strong style="color:#4d9eff">Z</strong> Rotação lateral (Z / Shift+Z)</span>
            <strong>${Math.round(tx.rotationZDegrees)}°</strong>
          </div>
          <input type="range" id="as-rot-z-slider" min="0" max="355" step="5" value="${Math.round(tx.rotationZDegrees)}" />
          <div class="grid-3">
            <button class="btn small" id="as-rot-z-90">+90°</button>
            <button class="btn small" id="as-rot-z-15">+15°</button>
            <button class="btn small" id="as-rot-z-0">0°</button>
          </div>
        </div>

        ${
          tx.rotationDegrees !== 0 || tx.rotationXDegrees !== 0 || tx.rotationZDegrees !== 0
            ? `<button class="btn small" id="as-rot-reset-all" style="width:100%;margin-bottom:6px">Zerar rotação</button>`
            : ''
        }

        ${
          selectedProp && a.showRotationGizmo
            ? `<div class="hint-box" style="margin-bottom:6px">Arraste os anéis <strong style="color:#f54747">X</strong>, <strong style="color:#42eb70">Y</strong> ou <strong style="color:#4d9eff">Z</strong> no cenário para girar diretamente (segure <strong>Shift</strong> para passos de 15°).</div>`
            : ''
        }

        <div class="field">
          <div class="field-row"><span>Elevação relativa</span><strong>${tx.yOffsetFeet >= 0 ? '+' : ''}${formatEditorNumber(tx.yOffsetFeet, 1)} ft</strong></div>
          <input type="range" id="as-yoff" min="${MIN_PROP_OFFSET_FEET}" max="${MAX_PROP_OFFSET_FEET}" step="0.5" value="${tx.yOffsetFeet}" />
        </div>

        <div class="grid-2">
          <button class="btn small" id="as-undo">Desfazer último objeto</button>
          <button class="btn small danger" id="as-clear">Limpar ${layerLabel}</button>
        </div>`
        }
      </div>

      <div class="section" id="as-library-section">
        <div class="section-title">
          <span>Modelos 3D locais</span>
          <span class="asset-title-actions">
            <span>${filtered.length} / ${mgr.entries.length}</span>
            <span class="asset-view-toggle" role="group" aria-label="Modo de exibição da biblioteca">
              <button type="button" class="btn tiny ${this.assetViewMode === 'list' ? 'active' : ''}" data-aview="list" title="Exibição em lista">Lista</button>
              <button type="button" class="btn tiny ${this.assetViewMode === 'grid' ? 'active' : ''}" data-aview="grid" title="Exibição em grade de miniaturas">Grade</button>
            </span>
            ${hasActiveFilters ? `<button type="button" class="btn tiny" id="as-reset-filters" title="Limpar filtros e busca">Limpar</button>` : ''}
          </span>
        </div>
        <div class="grid-2">
          <button class="btn small" id="as-add-folder" ${this.assetFoldersBusy ? 'disabled' : ''}>+ Adicionar pasta</button>
          <button class="btn small" id="as-reload-folders" ${this.assetFoldersBusy ? 'disabled' : ''}>Recarregar</button>
        </div>
        ${
          this.assetFolders.length > 0
            ? `<div class="field" style="gap:4px">
                ${this.assetFolders
                  .map(
                    (f) => `
                  <div class="field-row" style="gap:6px;align-items:center" title="${escapeHtml(f.path)}">
                    <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1">${escapeHtml(f.name)}${f.exists ? '' : ' (ausente)'}</span>
                    <button class="btn small" style="padding:2px 6px" data-remove-folder="${escapeHtml(f.path)}" title="Remover pasta">×</button>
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
              <div class="asset-active-name" title="${selectedAsset ? escapeHtml(getAssetDisplayTitle(selectedAsset)) : 'Nenhum modelo selecionado'}">
                ${selectedAsset ? escapeHtml(getAssetDisplayName(selectedAsset)) : 'Nenhum modelo selecionado'}
              </div>
              <div class="asset-active-meta">
                ${
                  selectedAsset
                    ? `<span>${escapeHtml(selectedAsset.pack)} · ${selectedAsset.nominalWidthTiles}×${selectedAsset.nominalLengthTiles} cél. (${selectedAsset.nominalWidthTiles * 5}×${selectedAsset.nominalLengthTiles * 5} ft)</span>`
                    : `<span>Escolha um modelo</span>`
                }
              </div>
            </div>
          </div>
          <div class="asset-active-nav">
            <button type="button" class="btn small" id="as-prev" ${filtered.length === 0 ? 'disabled' : ''} title="Modelo anterior na lista (,)">‹</button>
            <span class="asset-nav-pos" title="Posição na lista filtrada atual">
              ${selectedFilteredIndex >= 0 ? `${selectedFilteredIndex + 1}/${filtered.length}` : selectedAsset ? 'oculto' : `0/${filtered.length}`}
            </span>
            <button type="button" class="btn small" id="as-next" ${filtered.length === 0 ? 'disabled' : ''} title="Próximo modelo na lista (.)">›</button>
            <button type="button" class="btn small" id="as-locate" ${selectedAsset ? '' : 'disabled'} title="Rolar até o modelo selecionado na biblioteca (limpa filtros se oculto)">Localizar</button>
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
                <button type="button" class="asset-recent-chip ${selectedAsset?.key === entry.key ? 'active' : ''}" data-recent-key="${escapeHtml(entry.key)}" title="${escapeHtml(getAssetDisplayTitle(entry))} (${escapeHtml(entry.pack)})">
                  ${escapeHtml(getAssetDisplayName(entry))}
                </button>`
                )
                .join('')}
            </div>
          </div>`
            : ''
        }

        <select id="as-pack">
          <option value="ALL" ${this.assetPackFilter === 'ALL' ? 'selected' : ''}>Todos os pacotes (${mgr.entries.length})</option>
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
                  `<button type="button" class="btn tiny ${this.assetCategoryFilter === cat ? 'active' : ''}" data-acat="${cat}" title="${getCategoryLabel(cat)}">${getCategoryShortLabel(cat)}</button>`
              )
              .join('')}
          </div>`
            : ''
        }

        <div class="grid-3">
          <button type="button" class="btn small ${this.assetRoleFilter === 'ALL' ? 'active' : ''}" data-arole="ALL">Todos</button>
          <button type="button" class="btn small ${this.assetRoleFilter === 'WALL' ? 'active' : ''}" data-arole="WALL" title="Modelos montados em paredes">De parede</button>
          <button type="button" class="btn small ${this.assetRoleFilter === 'ANIM' ? 'active' : ''}" data-arole="ANIM" title="Modelos com animação">Animados</button>
        </div>

        <div class="asset-search-wrap">
          <input type="text" id="as-search" placeholder="Buscar modelos 3D (GLB/FBX/OBJ, ex.: parede) · /" value="${escapeHtml(this.assetSearch)}" />
          ${this.assetSearch.length > 0 ? `<button type="button" class="asset-search-clear" id="as-search-clear" title="Limpar busca (Esc)">×</button>` : ''}
        </div>

        <div class="asset-list ${this.assetViewMode === 'grid' ? 'grid-view' : ''} ${this.assetTransformCollapsed ? 'expanded' : ''}">
          ${
            visibleSlice.length === 0
              ? `<div class="hint-box">Nenhum modelo 3D encontrado.${hasActiveFilters ? ' Tente limpar os filtros ou a busca.' : ' Adicione uma pasta com arquivos .glb, .fbx ou .obj.'}</div>`
              : visibleSlice
                  .map((entry) => {
                    const isWall = isWallDecorEntry(entry);
                    const animKind = classifyAmbientAnimation(entry);
                    const activeCls = selectedAsset?.key === entry.key ? 'active' : '';
                    if (this.assetViewMode === 'grid') {
                      return `
                  <button type="button" class="asset-item grid-card ${activeCls}" data-asset-key="${escapeHtml(entry.key)}" title="${escapeHtml(getAssetDisplayTitle(entry))} · ${escapeHtml(entry.pack)} (${entry.nominalWidthTiles}×${entry.nominalLengthTiles} cél.)">
                    ${this.renderAssetThumbHtml(entry, 'grid-thumb')}
                    <div class="asset-grid-name">${escapeHtml(getAssetDisplayName(entry))}</div>
                    <div class="asset-grid-meta">
                      <span>${entry.nominalWidthTiles}×${entry.nominalLengthTiles}</span>
                      <span class="badge-row">
                        ${isWall ? `<span class="cat-badge wall" title="Decoração de parede">P</span>` : ''}
                        ${animKind !== 'none' ? `<span class="cat-badge anim" title="Modelo animado">A</span>` : ''}
                        <span class="cat-badge" title="${getCategoryLabel(entry.category)}">${getCategoryShortLabel(entry.category)}</span>
                      </span>
                    </div>
                  </button>`;
                    }
                    return `
                  <button type="button" class="asset-item list-row ${activeCls}" data-asset-key="${escapeHtml(entry.key)}" title="${escapeHtml(getAssetDisplayTitle(entry))}">
                    ${this.renderAssetThumbHtml(entry, 'list-thumb')}
                    <div class="asset-item-body">
                      <div class="asset-item-top">
                        <span class="asset-item-name">${escapeHtml(getAssetDisplayName(entry))}</span>
                        <span class="badge-row">
                          ${isWall ? `<span class="cat-badge wall" title="Decoração montada em parede">PAREDE</span>` : ''}
                          ${animKind !== 'none' ? `<span class="cat-badge anim" title="Animação 3D embutida">ANIM</span>` : ''}
                          <span class="cat-badge" title="${getCategoryLabel(entry.category)}">${getCategoryShortLabel(entry.category)}</span>
                        </span>
                      </div>
                      <div class="asset-item-meta">
                        <span>${escapeHtml(entry.pack)}</span>
                        <span>${entry.nominalWidthTiles}×${entry.nominalLengthTiles} cél. · ${entry.nominalWidthTiles * 5}×${entry.nominalLengthTiles * 5} ft</span>
                      </div>
                    </div>
                  </button>`;
                  })
                  .join('') +
                (remainingCount > 0
                  ? `
                <div class="asset-list-more">
                  <button type="button" class="btn small" id="as-load-more">Mostrar +${Math.min(ASSET_PAGE_SIZE, remainingCount)} (restam ${remainingCount})</button>
                  <button type="button" class="btn small" id="as-show-all">Ver todos</button>
                </div>`
                  : '')
          }
        </div>
        <div class="hint-box">
          <strong>Navegar:</strong> <code>,</code> / <code>.</code> anterior/próximo · <code>/</code> buscar · <strong>Colocar:</strong> prévia 3D · <strong>Alt+Clique:</strong> excluir.
        </div>
      </div>
    `;

    this.inspectorEl.querySelectorAll<HTMLButtonElement>('[data-asub]').forEach((btn) => {
      btn.onclick = () => {
        this.controller.setAssetSubMode(btn.dataset.asub as AssetSubMode);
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
    this.inspectorEl.querySelectorAll<HTMLButtonElement>('[data-arrange]').forEach(btn => {
      btn.onclick = () => { this.controller.arrangeSelectedProps(btn.dataset.arrange as Arrangement); };
    });
    this.inspectorEl.querySelectorAll<HTMLButtonElement>('[data-group-pivot]').forEach(btn => {
      btn.onclick = () => { this.controller.setGroupPivot(btn.dataset.groupPivot as keyof typeof pivotOptions); };
    });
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
          `${a.wallOffsetFeet >= 0 ? '+' : ''}${formatEditorNumber(a.wallOffsetFeet, 1)} ft`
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
        this.controller.applyAssetTransformChange({ scalePolicy: scalePolicySel.value as AssetScalePolicy });
      };
    }

    this.inspectorEl.querySelectorAll<HTMLButtonElement>('[data-spreset]').forEach((btn) => {
      btn.onclick = () => {
        const v = Number(btn.dataset.spreset);
        this.controller.applyAssetTransformChange({ scaleX: v, scaleY: v, scaleZ: v });
        this.renderInspector();
      };
    });

    const uniCb = this.inspectorEl.querySelector<HTMLInputElement>('#as-uniform');
    if (uniCb) {
      uniCb.onchange = () => {
        this.controller.setAssetUniformScale(uniCb.checked);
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
        const applied = patch?.rotationDegrees === undefined ? val : tx.rotationDegrees;
        if (applied !== val) el.value = String(applied);
        this.updateSliderReadout(el, format(applied));
        if (!wasDirty && this.controller.isDirty) this.renderTopbar();
      };
    };

    bindAssetRange(
      'as-scale-u',
      (n) => ({ scaleX: n, scaleY: n, scaleZ: n }),
      (n) => `${formatEditorNumber(n, 2)}×`
    );
    bindAssetRange('as-scale-x', (n) => ({ scaleX: n }), (n) => `${formatEditorNumber(n, 2)}×`);
    bindAssetRange('as-scale-y', (n) => ({ scaleY: n }), (n) => `${formatEditorNumber(n, 2)}×`);
    bindAssetRange('as-scale-z', (n) => ({ scaleZ: n }), (n) => `${formatEditorNumber(n, 2)}×`);
    bindAssetRange(
      'as-rot-slider',
      (n) => ({ rotationDegrees: n }),
      (n) => `${Math.round(n)}°`
    );
    bindAssetRange(
      'as-rot-x-slider',
      (n) => ({ rotationXDegrees: n }),
      (n) => `${Math.round(n)}°`
    );
    bindAssetRange(
      'as-rot-z-slider',
      (n) => ({ rotationZDegrees: n }),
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
        this.updateSliderReadout(yoffEl, `${val >= 0 ? '+' : ''}${formatEditorNumber(val, 1)} ft`);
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
      { label: 'Tocha', hex: '#ff9442' },
      { label: 'Quente', hex: '#ffd28a' },
      { label: 'Branca', hex: '#fff8e8' },
      { label: 'Gelo', hex: '#6ec6ff' },
      { label: 'Arcana', hex: '#b76eff' },
      { label: 'Esmeralda', hex: '#4dff9e' },
      { label: 'Carmesim', hex: '#ff3d4e' },
    ];
    const lightLayerLabel = c.activeLayer === 'interior' ? 'Interior' : 'Superfície';

    this.inspectorEl.innerHTML = `
      <div class="section">
        <div class="section-title">
          <span>Luzes pontuais</span>
          <span>${layerCustomLights.length} em ${lightLayerLabel}</span>
        </div>
        <div class="grid-3">
          <button class="btn small ${lt.subMode === 'environment' ? 'active' : ''}" data-lsub="environment" title="Girar a câmera enquanto ajusta a iluminação do ambiente">Órbita</button>
          <button class="btn small ${lt.subMode === 'place' ? 'active' : ''}" data-lsub="place" title="Clique no terreno para adicionar uma luz avulsa (sem precisar de objeto)">+ Nova luz</button>
          <button class="btn small ${lt.subMode === 'select' ? 'active' : ''}" data-lsub="select" title="Clique para selecionar ou arrastar uma luz avulsa (Alt+Clique exclui)">Selecionar e mover</button>
        </div>
        <button class="btn small primary" id="lt-add-center" style="margin-top:6px;width:100%">+ Adicionar luz no centro do mapa</button>

        <div class="field" style="margin-top:8px">
          <div class="field-row"><span>${selectedLight ? 'Nome da luz selecionada' : 'Nome da nova luz'}</span></div>
          <input type="text" id="lt-cl-name" value="${escapeHtml(selectedLight ? selectedLight.name : lt.name)}" maxlength="80" />
        </div>
        <div class="color-row">
          <span>${selectedLight ? 'Cor da luz selecionada' : 'Cor da nova luz'}</span>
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
          <div class="field-row"><span>Brilho</span><strong>${formatEditorNumber((selectedLight ? selectedLight.intensity : lt.intensity), 0)}</strong></div>
          <input type="range" id="lt-cl-int" min="2" max="36" step="1" value="${selectedLight ? selectedLight.intensity : lt.intensity}" />
        </div>
        <div class="field">
          <div class="field-row"><span>Raio de luz e penumbra</span><strong>${selectedLight ? selectedLight.brightFeet : lt.brightFeet} / ${selectedLight ? selectedLight.dimFeet : lt.dimFeet} ft</strong></div>
          <div class="grid-2">
            <input type="range" id="lt-cl-bright" min="0" max="120" step="5" value="${selectedLight ? selectedLight.brightFeet : lt.brightFeet}" title="Raio de luz clara (ft)" />
            <input type="range" id="lt-cl-dim" min="0" max="120" step="5" value="${selectedLight ? selectedLight.dimFeet : lt.dimFeet}" title="Raio de penumbra (ft)" />
          </div>
        </div>
        <div class="field">
          <div class="field-row"><span>Altura sobre o terreno</span><strong>${formatEditorNumber((selectedLight ? selectedLight.elevationFeet : lt.elevationFeet), 1)} ft</strong></div>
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
                    <input type="color" data-lcol="${escapeHtml(cl.id)}" value="${sanitizeHexColor(cl.color, '#ff9442')}" title="Editar cor da luz" style="width:24px;height:22px;padding:0;border:none;background:none;cursor:pointer" />
                    <button type="button" class="btn small" data-lsel="${escapeHtml(cl.id)}" style="flex:1;text-align:left;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="Selecionar (${formatEditorNumber(cl.tileX, 1)}; ${formatEditorNumber(cl.tileZ, 1)})">${escapeHtml(cl.name)} <span style="opacity:0.65">${cl.brightFeet}/${cl.dimFeet} ft</span></button>
                    <button type="button" class="btn small danger" data-ldel="${escapeHtml(cl.id)}" title="Excluir luz">×</button>
                  </div>`,
                  )
                  .join('')}
              </div>`
            : `<div class="hint-box" style="margin-top:6px">Alterne para <strong>+ Nova luz</strong> e clique em qualquer ponto do terreno para posicionar uma luz sem precisar de objeto 3D.</div>`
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
                Mude a exibição para <strong>Plano + Luz</strong> para ver luzes dinâmicas e sombras do sol em tempo real no terreno.
                <button class="btn small primary" id="lt-enable-lit" style="margin-top:6px;width:100%">Ativar iluminação plana</button>
              </div>`
            : ''
        }
      </div>

      <div class="section">
        <div class="section-title">
          <span>Fontes de luz dinâmicas</span>
          <span>${lm.customLightCount} pontuais · ${lm.propLightCount} objetos · ${lm.lavaLightCount} lava</span>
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
          <div class="field-row"><span>Brilho da fonte</span><strong>${formatEditorNumber(s.pointLightIntensity, 2)}×</strong></div>
          <input type="range" id="lt-pl-int" min="0.2" max="2.5" step="0.05" value="${s.pointLightIntensity}" />
        </div>
        <div class="field">
          <div class="field-row"><span>Raio de luz</span><strong>${formatEditorNumber(s.pointLightRangeScale, 2)}× (~${torchFeet} ft para tocha)</strong></div>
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
                      <input type="color" data-pcol="${escapeHtml(placed.id)}" value="${col}" title="Editar cor da luz do objeto" style="width:24px;height:20px;padding:0;border:none;background:none;cursor:pointer" />
                      <span style="flex:1;font-size:11px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHtml(getAssetDisplayName(placed.entry))} <span style="opacity:0.6">(${formatEditorNumber(placed.tileX, 0)}; ${formatEditorNumber(placed.tileZ, 0)})</span></span>
                      ${placed.lightColor ? `<button type="button" class="btn small" data-presetcol="${escapeHtml(placed.id)}" title="Restaurar a cor padrão">↺</button>` : ''}
                    </div>`;
                    })
                    .join('')}
                </div>
              </div>`
            : `<div class="hint-box">
                Cria automaticamente luzes 3D oscilantes para <strong>Tochas de pé</strong>, <strong>Tochas de parede</strong>, <strong>Braseiros</strong>, <strong>Braseiros de parede</strong> e áreas de <strong>Magma / lava</strong>.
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
          <div class="field-row"><span>Intensidade solar</span><strong>${formatEditorNumber(s.sunIntensity, 2)}</strong></div>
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
          <div class="field-row"><span>Luz ambiente</span><strong>${formatEditorNumber(s.ambientIntensity, 2)}</strong></div>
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
        lt.name = clNameEl.value.trim() || 'Luz pontual';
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
      (n) => formatEditorNumber(n, 0)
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
      (n) => `${formatEditorNumber(n, 1)} ft`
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
    bindNum('lt-sun-int', (n) => { c.patchLightingSettings({ sunIntensity: n }, 'lighting:sunIntensity', false); }, (n) => formatEditorNumber(n, 2));
    bindNum('lt-amb', (n) => { c.patchLightingSettings({ ambientIntensity: n }, 'lighting:ambientIntensity', false); }, (n) => formatEditorNumber(n, 2));
    bindNum('lt-pl-int', (n) => { c.patchLightingSettings({ pointLightIntensity: n }, 'lighting:pointLightIntensity', false); }, (n) => `${formatEditorNumber(n, 2)}×`);
    bindNum(
      'lt-pl-rng',
      (n) => { c.patchLightingSettings({ pointLightRangeScale: n }, 'lighting:pointLightRangeScale', false); },
      (n) => `${formatEditorNumber(n, 2)}× (~${Math.round((9.5 * n * 5) / 1.5)} ft para tocha)`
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
        const oName = telemetry.overlayId > 0 ? getMaterial(telemetry.overlayId).name : 'Nenhum';
        const shapeName =
          telemetry.overlayId > 0
            ? `${overlayShapeLabel(telemetry.overlayShape)} ${telemetry.overlayRotation * 90}°`
            : '';
        const metaTag = describeAutoMeta(telemetry.autoMetadata);
        const holeBadge = telemetry.isHole ? ` <span class="status-val" style="color:#ff7855">[ABERTURA]</span>` : '';
        const aoBadge =
          telemetry.vertexShade > 0.01
            ? `<span>Sombra <span class="status-val">${Math.round(telemetry.vertexShade * 100)}%</span></span>`
            : '';
        this.statusLeftEl.innerHTML = `
          <span>Célula <span class="status-val">(${telemetry.hit.tileX}, ${telemetry.hit.tileZ})</span>${holeBadge}</span>
          <span>Vértice <span class="status-val">(${telemetry.hit.vertexX}, ${telemetry.hit.vertexZ})</span></span>
          <span>Elevação <span class="status-val">${formatEditorNumber(telemetry.elevationFeet, 1)} ft / ${formatEditorNumber(telemetry.elevationMeters, 2)} m</span></span>
          <span>Solo base <span class="status-val">${uName}</span></span>
          <span>Revestimento <span class="status-val">${oName}${shapeName ? ` (${shapeName})` : ''}${metaTag ? ` [${metaTag}]` : ''}</span></span>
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
        ? `<span>Líquidos <span class="status-val">${layerLiquids} / ${c.liquids.count}</span></span>`
        : '';
    this.statusRightEl.innerHTML = `
      <span>Camada <span class="status-val">${layerLabel}</span></span>
      <span>Mapa <span class="status-val">${c.grid.width}×${c.grid.length} (${c.grid.width * 5}×${c.grid.length * 5} ft)</span></span>
      <span>Triângulos <span class="status-val">${c.renderer.triangleCount.toLocaleString('pt-BR')}</span></span>
      ${liquidBadge}
      <span>Objetos <span class="status-val">${layerProps} / ${c.assets.placedAssets.length}</span></span>
      <span>Botão direito gira a câmera · WASD movimenta · Roda do mouse aproxima/afasta</span>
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
          <button class="btn small ${lt.subMode === 'draw' ? 'active' : ''}" data-lq-sub="draw" title="Clique e arraste no mapa para desenhar um plano de líquido (encaixa nos vizinhos)">Desenhar</button>
          <button class="btn small ${lt.subMode === 'edit' ? 'active' : ''}" data-lq-sub="edit" title="Selecione, mova, redimensione pelas alças ou use Shift+Arraste numa borda para continuar">Selecionar e ajustar</button>
        </div>
        <button class="btn small primary" style="width:100%;margin-top:6px" data-lq-action="add-center">+ Adicionar superfície plana no centro</button>
      </div>

      <div class="section">
        <div class="section-title">Tipo de líquido</div>
        <div class="swatch-grid">
          ${LIQUID_PRESETS.map((p) => {
            const isSel = (sel?.preset ?? lt.preset) === p.id;
            return `
              <button class="swatch ${isSel ? 'active' : ''}" data-lq-preset="${p.id}" title="${p.name}${p.emissive ? ' (Emissivo)' : ''}">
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
            <span class="val">${activeLevel >= 0 ? '+' : ''}${formatEditorNumber(activeLevel, 2)} ft</span>
          </div>
          <input type="range" id="lq-level-range" min="-20" max="30" step="0.25" value="${Math.max(-20, Math.min(30, activeLevel))}" />
        </div>
        <div class="grid-2" style="margin-top:4px;gap:6px;align-items:center">
          <input type="number" id="lq-level-num" class="input-field" step="0.25" min="-40" max="80" value="${activeLevel}" />
          <button class="btn small ${lt.pickingTerrainLevel ? 'active' : ''}" data-lq-action="pick-terrain" title="Clique em qualquer ponto do terreno para copiar sua elevação para o nível do líquido">${lt.pickingTerrainLevel ? 'Clique no terreno…' : 'Capturar terreno'}</button>
        </div>
        <div class="grid-4" style="margin-top:6px">
          <button class="btn small" data-lq-nudge="-1">-1 ft</button>
          <button class="btn small" data-lq-nudge="-0.25">-0,25</button>
          <button class="btn small" data-lq-nudge="0.25">+0,25</button>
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
          <div class="section-title">Superfície selecionada (${sel.width}×${sel.length} cél. · ${Math.round(sel.width * 5)}×${Math.round(sel.length * 5)} ft)</div>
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
          <label class="check-row" title="Quando ativado, alterar nível, tipo ou opacidade atualiza todos os segmentos conectados juntos">
            <input type="checkbox" id="lq-link-conn" ${lt.linkConnected ? 'checked' : ''} />
            <span>Vincular segmentos conectados (${connectedCount})</span>
          </label>

          <div class="control-row" style="margin-top:8px">
            <div class="control-label">
              <span>Extensão</span>
              <span class="val">${lt.continueSpan} células (${lt.continueSpan * 5} ft)</span>
            </div>
            <input type="range" id="lq-cont-span" min="1" max="16" step="0.5" value="${lt.continueSpan}" />
          </div>

          <div class="continue-pad">
            <span></span>
            <button class="btn small" data-lq-continue="N" title="Criar segmento conectado rente à borda Norte (-Z)">+ Norte</button>
            <span></span>
            <button class="btn small" data-lq-continue="W" title="Criar segmento conectado rente à borda Oeste (-X)">+ Oeste</button>
            <span class="continue-pad-center">Nivelar</span>
            <button class="btn small" data-lq-continue="E" title="Criar segmento conectado rente à borda Leste (+X)">+ Leste</button>
            <span></span>
            <button class="btn small" data-lq-continue="S" title="Criar segmento conectado rente à borda Sul (+Z)">+ Sul</button>
            <span></span>
          </div>

          <div class="grid-2" style="margin-top:8px">
            <button class="btn small" data-lq-action="match-neighbor" ${canMatchNeighbor ? '' : 'disabled'} title="Igualar o nível desta superfície ao líquido vizinho encostado">Igualar ao vizinho</button>
            <button class="btn small" data-lq-action="duplicate">Duplicar</button>
          </div>
          <button class="btn small danger" style="width:100%;margin-top:6px" data-lq-action="delete-selected">Excluir superfície selecionada</button>
        </div>
      `
          : `
        <div class="section">
          <div class="hint-box">
            <strong>Modo Desenhar:</strong> arraste no mapa para criar um retângulo plano de líquido, ou comece perto de uma borda existente para encaixar e herdar o nível.<br/><br/>
            <strong>Selecionar e ajustar:</strong> arraste as alças <strong>◇</strong> para redimensionar ou use <strong>Shift+Arraste</strong> em qualquer borda para estender um segmento conectado.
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
                  `<button class="btn small ${Math.abs(lt.snapStep - step) < 0.01 ? 'active' : ''}" data-lq-step="${step}">${formatEditorNumber(step, step === 0.25 ? 2 : step === 0.5 ? 1 : 0)} cél.</button>`
              )
              .join('')}
          </div>
        </div>
      </div>

      <div class="section">
        <div class="section-title">Superfícies em ${c.activeLayer === 'interior' ? 'Interior' : 'Superfície'} (${layerSurfaces.length})</div>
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
                        <span class="liquid-list-label">${p.name} · ${s.width}×${s.length} · ${s.levelFeet >= 0 ? '+' : ''}${formatEditorNumber(s.levelFeet, 1)} ft</span>
                        <button class="btn small danger liquid-list-del" data-lq-del="${s.id}" title="Excluir superfície">×</button>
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
      this.updateSliderReadout(levelRange, `${nextLevel >= 0 ? '+' : ''}${formatEditorNumber(nextLevel, 2)} ft`);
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
      this.updateSliderReadout(contSpan, `${lt.continueSpan} células (${lt.continueSpan * 5} ft)`);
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
