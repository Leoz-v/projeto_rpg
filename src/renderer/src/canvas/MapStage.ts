// O PixiJS gera código de shader com `new Function`, que a CSP da tela bloqueia; este módulo troca por versões prontas.
import 'pixi.js/unsafe-eval';
import { formatLength } from '../store/measurements';
import { Application, BufferImageSource, CanvasSource, Container, type FederatedPointerEvent, Graphics, ImageSource, Rectangle, Sprite, Text, Texture } from 'pixi.js';
import { areaCells, type AreaTemplate as AreaShape, cellInArea, CONE_HALF_ANGLE, type GridPoint, placeArea } from 'rules-engine/areas';
import type { Area } from 'rules-engine/schemas';
import { spaceSquares, type Footprint, type GridCell } from 'rules-engine/space';
import { snapTeleportCorner, teleportDestinationProblem, teleportMapSight } from '../../../shared/teleportation';
import type { VisionProfile } from 'rules-engine/vision';
import {
  type ExtractedPropLight,
  type FogCell,
  type FogMode,
  type GameMap,
  computeMapLightGrid,
  offsetLightCenter,
  computeTokenVisionGrid,
  type VisionGrid,
  type NewWallSegment,
  type Point,
  pointToSegmentDistance,
  type SessionState,
  type Token,
  type TokenLook,
  type WallKind,
  wallIsDoor,
  type WallSegment,
  WORLD_UNITS_PER_CELL,
} from '../../../shared/protocol';
import { stepTokenByCameraDirection } from '../canvas3d/render/tokenGeometry3d';
import { canTraverseMap, mapMoveDirection, type TokenMoveMode, type TopDownMovementSurface } from './token-movement';
import { snapWallPoint, type LightHudTarget, type WallSnapKind, type WallTool } from '../components/lighting-hud-helpers';
import type { MapHudEvents } from './map-hud';
import {
  clampFogCell,
  fogSignature,
  type FogTool,
  type FogViewer,
  isViewerObserverToken,
  worldToFogCell,
} from './fog-render';
import { type Camera, fitMap, placeToken, screenToWorld, stepRotation, toggleSelection, tokenSide, worldToScreen, zoomAt } from './geometry';
import { type Health, healthColor, LOST_HP_COLOR } from './health';
import { composeSmooth2dVisionAndLight, LIGHT_TINT_LAYER_ALPHA, type VisionMaskBuffer } from './lighting-2d';
import { backgroundWorldRect, backgroundWorldSize } from './map-grid';
import {
  DEFAULT_RULER_OPTIONS,
  formatRulerLabel,
  gridCellCenterWorld,
  measureRulerPath,
  measureRulerRadius,
  type RulerOptions,
  worldToGridCell,
} from './ruler';
import {
  computePipOrigin,
  DEFAULT_TARGETING_SETTINGS,
  drawTargetReticle,
  drawTokenMarker,
  resolveReticleColor,
  shouldTargetOnLeftClick,
  type TargetingSettings,
  targetingVisualSignature,
  type TargetPipEntry,
} from './targeting';
import { DEFAULT_TOKEN_LOOK, type FrameTone, GOLD, placeArtwork, resolveArtworkKind, SQUARE_CORNER, STUD_RADIUS, TOKEN_ACCENTS, TOKEN_FRAMES } from './token-frame';
import { TOKEN_SELECTION_MARKER } from './token-indicators';
import { TokenGlide } from './token-glide';
import { fitMarks, MarkTextures, tokenTitle, type TokenMark } from './token-marks';
import { calculateTokenScatterOffsets } from './token-scatter';
import { coveredLabels, splitTokenName } from './token-names';
import { VisionLightingFilter } from './vision-filter';
import { CombatFx, type FxAnchor } from './combat-fx';
import { visibleFx, type CombatFxEvent } from './combat-fx-events';
import { preciselySeen } from './live-entries';
import { fxAudio } from './fx-sound';
import { prefersReducedMistMotion, TeleportMist } from './teleport-mist';
import { mistStillVisible, type TeleportMistEvent } from './teleport-mist-events';
import { loadMediaTexture } from './animated-media';
import { RenderOnDemand } from './render-on-demand';
import { TextureCache } from './texture-cache';

/**
 * O mapa em PixiJS v8, desacoplado do React (CLAUDE.md): a tela entrega a
 * cena (`setScene`) e recebe as intenções (`onMove`, `onSelect`). Nada aqui
 * muda o estado da campanha: soltar um token só pede o `token.move`; quem
 * decide é o Host, e a posição volta pela próxima cena.
 */

export interface RenderedMapBackground {
  /** Identificador de cache (ex.: SHA-256 do `scene3d`). */
  key: string;
  source: HTMLCanvasElement;
  cellPx: number;
  movementSurface: TopDownMovementSurface;
}

export interface Scene {
  map: GameMap | null;
  showGmLightIcons?: boolean;
  /** Fundo 2D renderizado a partir de um mapa 3D (câmera de topo), quando aberto no visualizador 2D. */
  renderedBackground?: RenderedMapBackground | null;
  tokens: readonly Token[];
  /** O usuário pode arrastar este token (mestre, ou dono do token). */
  canDrag: (token: Token) => boolean;
  /** Tokens selecionados (Shift+clique permite múltiplos). */
  selectedIds: readonly string[];
  /** Tokens marcados como alvo (duplo clique direito). */
  targetedIds: readonly string[];
  /** Token do combatente da vez, ou `null` (sem combate). */
  activeId: string | null;
  /** Condições e efeitos do token, para os ícones acima dele. */
  marks: (token: Token) => readonly TokenMark[];
  /** PV para a barra do token, ou `null` (sem barra). */
  health: (token: Token) => Health | null;
  /** Se o token deve exibir a marca visual de morto (0 PV / `deathSaves.dead` / override do mestre). */
  isDead: (token: Token) => boolean;
  /** Quem está vendo o mapa (mestre ou jogador), para a névoa de guerra. */
  viewer: FogViewer;
  /** Perspectiva visual da prévia, sem alterar permissões do mestre. */
  fogViewer?: FogViewer;
  /** Ferramenta de edição de névoa ativa (só para o mestre). */
  fogTool: FogTool;
  /** Ferramenta de edição de paredes/portas no 2D (só para o mestre). */
  wallTool?: WallTool;
  keyboardMovementBlocked?: boolean;
  onMapPing?: (point: Point) => void;
  selectingRouteToken?: boolean;
  /** Perfis de visão por token vindos da ficha/monstro (IPC). */
  visionProfiles?: Readonly<Record<string, VisionProfile>>;
  /** Personagens da sessão, para associar dono e condições à visão. */
  characters?: SessionState['characters'];
  /** Fontes de luz embutidas no documento 3D do mapa ativo, se houver. */
  bakedPropLights?: readonly ExtractedPropLight[];
  /** Gabaritos de área no mapa (nota 0099), já posicionados. */
  /** The tokens that attack and spell effects may show: during a token's vision preview, only what it sees. */
  effectTokens?: readonly Token[];
  templates?: readonly AreaShape[];
  /** As armadilhas escondidas, só na tela do mestre (nota 0128): as desarmadas em tom apagado. */
  traps?: readonly { shape: AreaShape; armed: boolean }[];
  /** Gabaritos com seus alvos para mira rápida via `Alt+Clique` na área (nota 0122). */
  templateTargets?: readonly { shape: AreaShape; targetTokenIds: readonly string[] }[];
  /** Preferências locais de mira (modo, estilo de retículo, indicadores). */
  targeting?: TargetingSettings;
  /** Outros jogadores que miram cada token (para bolinhas/retratos de indicador). */
  otherTargets?: Readonly<Record<string, readonly TargetPipEntry[]>>;
}

/** Posicionar uma área (nota 0099): a prévia segue o ponteiro e o clique confirma o ponto. */
export interface AreaPlacement {
  area: Area;
  from?: Footprint | undefined;
  teleport?: { tokenId: string; distanceFeet: number; requiresSight: boolean; selected?: Point | undefined };
  onPlace: (at: GridPoint) => void;
  onBlocked?: (message: string) => void;
}

export interface MapStageHandle {
  /** Centro da área visível em unidades lógicas do mundo: onde o mestre coloca um token novo. */
  viewCenter(): Point;
  centerOn?(point: Point): void;
}

export type BackgroundStatus = 'loading' | 'ready' | 'failed';

export interface MapStageEvents extends MapHudEvents {
  onMove: (tokenId: string, to: Point, mode: TokenMoveMode) => void;
  onSelect: (tokenIds: string[]) => void;
  onRotate: (tokenId: string, rotation: number) => void;
  onOpenSheet: (tokenId: string) => void;
  /** A imagem de fundo do mapa: `failed` só depois das novas tentativas. */
  onBackground?: (status: BackgroundStatus) => void;
  onToggleTarget: (tokenId: string) => void;
  onTargetToken?: (tokenId: string, shiftKey: boolean) => void;
  onTargetTemplate?: (tokenIds: string[], shiftKey: boolean) => void;
  onFogPaint: (mapId: string, mode: FogMode, cells: FogCell[]) => void;
  onFogRect: (mapId: string, mode: FogMode, from: FogCell, to: FogCell) => void;
  onDoorToggle?: (mapId: string, wallId: string) => void;
  onLightToggle?: (mapId: string, lightId: string) => void;
  onPropLightToggle?: (mapId: string, propLightId: string, nextState: 'on' | 'off') => void;
  onWallAdd?: (mapId: string, wall: NewWallSegment) => void;
  onWallRemove?: (mapId: string, wallIds: string[]) => void;
  onWallHeight?: (mapId: string, wallId: string) => void;
  onWallConvert?: (mapId: string, wallId: string) => void;
  onWallFlip?: (mapId: string, wallId: string) => void;
}

const COLORS = {
  background: 0x101115,
  mapFloor: 0x252b33,
  grid: 0xffffff,
  border: 0xe9b66f,
  playerToken: TOKEN_ACCENTS.player,
  otherToken: TOKEN_ACCENTS.other,
  outline: 0x0e191c,
  active: 0x5fd38d,
  target: 0xff5a5f,
  facing: 0xffffff,
  elevation: 0x6fb6ff,
  label: 0xe8e6ef,
  rulerLine: 0xffd166,
  rulerStart: 0x38bdf8,
  rulerEnd: 0xff7849,
  rulerArea: 0xff7849,
  trap: 0xe5484d,
  trapDisarmed: 0x6b6874,
  rulerBadgeBg: 0x0f131a,
  deadCross: 0xff5555,
  hiddenRing: 0xa799ff,
};

const ZOOM_SPEED = 0.0015;
const HEALTH_BAR_HEIGHT = 13;
const NAME_FONT_SIZE = 23;
/** Abaixo disto na tela o nome não se lê: some, menos no selecionado e no da vez, que crescem até aqui. */
const MIN_NAME_PX = 10;
const MARK_SIZE = 35;
const MARK_GAP = 2;
const TEMP_HP_COLOR = 0x6fb6ff;
const DRAG_THRESHOLD_PX = 5;
const DOUBLE_CLICK_MS = 350;

/** Ponto central aproximado de um gabarito de área (em quadrados), para desempatar cliques em áreas sobrepostas. */
function templateAnchor(shape: AreaShape): GridPoint {
  switch (shape.shape) {
    case 'circle':
      return shape.center;
    case 'cone':
    case 'line':
      return shape.origin;
    case 'square':
      return { x: shape.corner.x + shape.size / 10, y: shape.corner.y + shape.size / 10 };
    case 'emanation':
      return { x: shape.around.x + 0.5, y: shape.around.y + 0.5 };
  }
}

/** Contorno do token na forma dele, a partir do centro. */
function traceToken(g: Graphics, shape: TokenLook['shape'], center: number, radius: number): Graphics {
  return shape === 'square'
    ? g.roundRect(center - radius, center - radius, radius * 2, radius * 2, radius * SQUARE_CORNER)
    : g.circle(center, center, radius);
}

/** Barra de PV sob o token: fundo, PV atuais na cor do estado e os temporários em azul por cima. */
function drawHealthBar(bar: Graphics, side: number, health: Health | null): void {
  bar.clear();
  bar.visible = health !== null;
  if (!health) return;
  const width = side * 0.9;
  const x = (side - width) / 2;
  const total = Math.max(health.max, health.current + health.temp);
  bar.roundRect(x - 2, -2, width + 4, HEALTH_BAR_HEIGHT + 4, 5).fill(COLORS.outline);
  // O trecho perdido continua visível, para comparar com o total.
  bar.rect(x, 0, width, HEALTH_BAR_HEIGHT).fill(LOST_HP_COLOR);
  if (health.current > 0) {
    const filled = (width * health.current) / total;
    bar.rect(x, 0, filled, HEALTH_BAR_HEIGHT).fill(healthColor(health));
    bar.rect(x, 0, filled, HEALTH_BAR_HEIGHT * 0.35).fill({ color: 0xffffff, alpha: 0.22 });
  }
  if (health.temp > 0) bar.rect(x + (width * health.current) / total, 0, (width * health.temp) / total, HEALTH_BAR_HEIGHT).fill(TEMP_HP_COLOR);
}

interface TokenView {
  container: Container;
  /** Área de clique, em coordenadas do `container`. */
  hit: Rectangle;
  /** Corpo rotacionável do token (disco, retrato e indicador de frente). */
  body: Container;
  /** Contorno de seleção: só aparece ou some, sem redesenhar o token. */
  selection: Graphics;
  /** Anel do combatente da vez. */
  turn: Graphics;
  /** Retículo de alvo do jogador local. */
  targetRing: Graphics;
  /** Imagem personalizada de alvo (quando `indicatorStyle === 'custom-image'`). */
  targetCustomSprite: Container;
  /** Indicadores (bolinhas ou retratos) de outros jogadores mirando este token. */
  targetPips: Container;
  /** Assinatura do último desenho do retículo. */
  reticleSig: string;
  /** Assinatura do último desenho dos pips. */
  pipsSig: string;
  /** Rótulo de elevação (visível quando `elevation !== 0`). */
  elevationLabel: Text;
  /** Fundo da etiqueta de elevação. */
  elevationPlate: Graphics;
  nameLabel: Text;
  /** Redução do nome para caber na largura do token. */
  nameScale: number;
  /** Falso quando a criatura é só pressentida. */
  nameAllowed: boolean;
  /** Barra de PV, redesenhada a cada cena (barata). */
  bar: Graphics;
  /** O que, se mudar, exige redesenhar (posição, seleção, rotação e cursor não exigem). */
  signature: string;
}

interface DragItem {
  id: string;
  origin: Point;
  offset: Point;
}

interface ActiveDrag {
  primaryId: string;
  startScreen: Point;
  started: boolean;
  shiftOnDown: boolean;
  items: DragItem[];
}

interface RightAction {
  tokenId: string | null;
  light?: LightHudTarget;
  startScreen: Point;
  camera: Camera;
  panning: boolean;
}

function assetUrl(sha256: string): string {
  return `vtt-asset://${sha256}`;
}

/** Carrega imagem estática, WebP animado ou vídeo WebM/MP4 do protocolo `vtt-asset://`. */
async function loadTexture(sha256: string): Promise<Texture | null> {
  return loadMediaTexture(assetUrl(sha256));
}

export interface WorldLayers {
  world: Container;
  sceneLayer: Container;
  backgroundLayer: Container;
  gridLayer: Graphics;
  lightTintLayer: Container;
  tokenLayer: Container;
  fogLayer: Container;
  wallOverlayLayer: Container;
  lightOverlayLayer: Container;
  fogPreviewLayer: Graphics;
  rulerLayer: Graphics;
  templateLayer: Graphics;
}

/**
 * Monta as camadas do mundo 2D na ordem de desenho e desativa o hit-testing nas
 * camadas não interativas (principalmente névoa e régua, acima dos tokens): com
 * `app.stage.eventMode = 'static'`, o PixiJS v8 propaga o modo para baixo e o
 * sprite da névoa engoliria os cliques nos tokens se ficasse em `'passive'`.
 */
export function createWorldLayers(): WorldLayers {
  const world = new Container();
  const sceneLayer = new Container();
  const backgroundLayer = new Container();
  const gridLayer = new Graphics();
  const lightTintLayer = new Container();
  const tokenLayer = new Container();
  const fogLayer = new Container();
  const wallOverlayLayer = new Container();
  const lightOverlayLayer = new Container();
  const fogPreviewLayer = new Graphics();
  const rulerLayer = new Graphics();
  const templateLayer = new Graphics();
  templateLayer.eventMode = 'none';
  backgroundLayer.eventMode = 'none';
  gridLayer.eventMode = 'none';
  lightTintLayer.eventMode = 'none';
  fogLayer.eventMode = 'none';
  fogPreviewLayer.eventMode = 'none';
  rulerLayer.eventMode = 'none';
  sceneLayer.addChild(backgroundLayer, gridLayer, lightTintLayer, tokenLayer);
  world.addChild(sceneLayer, fogLayer, templateLayer, wallOverlayLayer, lightOverlayLayer, fogPreviewLayer, rulerLayer);
  return {
    world,
    sceneLayer,
    backgroundLayer,
    gridLayer,
    lightTintLayer,
    tokenLayer,
    fogLayer,
    wallOverlayLayer,
    lightOverlayLayer,
    fogPreviewLayer,
    rulerLayer,
    templateLayer,
  };
}

export class MapStage {
  /** Toda mudança na cena pede um quadro aqui (nota 0389). */
  private readonly frames = new RenderOnDemand();
  private readonly world: Container;
  private readonly teleportMist=new TeleportMist();

  /** Deslize dos tokens até a posição que o Host confirmou (nota 0395). */
  private readonly glide = new TokenGlide(prefersReducedMistMotion);
  private readonly markTextures = new MarkTextures();
  private glideMapId: string | undefined;

  private tickGlide(): void {
    const now = performance.now();
    for (const id of this.glide.ids()) {
      const at = this.glide.at(id, now);
      const view = this.views.get(id);
      if (at && view) this.showAt(view, at, this.glide.targetOf(id));
    }
  }

  /** Desenha o token em `at`; o clique vale em `target`, onde ele está de verdade durante um deslize. */
  private showAt(view: TokenView, at: Point, target: Point = at): void {
    view.container.position.set(at.x, at.y);
    view.hit.x = target.x - at.x;
    view.hit.y = target.y - at.y;
  }

  /** Encerra o deslize na posição final: o arrasto parte de lá. */
  private settle(ids: readonly string[]): void {
    for (const id of ids) {
      const target = this.glide.targetOf(id);
      const view = this.views.get(id);
      this.glide.stop(id);
      if (target && view) this.showAt(view, target);
    }
  }

  playTeleportMist(events:readonly TeleportMistEvent[]):TeleportMistEvent[]{
    if(this.destroyed)return [];
    for (const event of events) this.placeTeleported(event.tokenId);
    // During a vision preview, only what the chosen token sees.
    const shown=events.filter(event=>this.scene.effectTokens?.some(token=>token.id===event.tokenId));
    this.teleportMist.play(shown);
    if(shown.length&&!prefersReducedMistMotion())fxAudio.play({moment:'teleport',element:'arcane'});
    return shown;
  }
  private tickTeleportMist():void{
    this.teleportMist.tick(event=>[event.from,event.to].map(t=>{
      const side=tokenSide(t.size);
      return {x:t.position.x+side/2,y:t.position.y+side/2,radius:side*0.55};
    }),event=>mistStillVisible(event,this.scene.map?.id,this.scene.effectTokens??[],this.scene.viewer.role==='gm'));
  }
  private readonly combatFx = new CombatFx((cue) => { fxAudio.play(cue); });

  /** Plays what can be seen here and returns it: an unseen origin leaves only the effect on the target. */
  playCombatFx(events: readonly CombatFxEvent[]): CombatFxEvent[] {
    if (this.destroyed) return [];
    const shown = visibleFx(events, (id) => this.fxAnchor(id) !== undefined);
    this.combatFx.play(shown);
    return shown;
  }
  private fxAnchor(id: string): FxAnchor | undefined {
    const token = this.scene.effectTokens?.find((t) => t.id === id);
    if (!preciselySeen(token, this.scene.viewer.role === 'gm')) return undefined;
    const radius = tokenSide(token.size) / 2;
    return { x: token.position.x + radius, y: token.position.y + radius, radius };
  }
  private readonly sceneLayer: Container;
  private readonly backgroundLayer: Container;
  private readonly gridLayer: Graphics;
  private readonly lightTintLayer: Container;
  private readonly tokenLayer: Container;
  private readonly fogLayer: Container;
  private readonly wallOverlayLayer: Container;
  private readonly lightOverlayLayer: Container;
  private readonly fogPreviewLayer: Graphics;
  private readonly rulerLayer: Graphics;
  private readonly templateLayer: Graphics;
  private areaPlacement: AreaPlacement | undefined;
  private teleportSight: VisionGrid | undefined;
  private areaPreview: GridPoint | undefined;
  private readonly rulerHud = new Container();
  private readonly rulerBadgeBg = new Graphics();
  private readonly rulerBadgeText: Text;
  private readonly views = new Map<string, TokenView>();
  /** Tokens cujo nome cairia sobre outro token. */
  private coveredNames: ReadonlySet<string> = new Set();
  private scatterOffsets = new Map<string, Point>();
  private readonly textures = new TextureCache<Texture>();
  private visionMask: VisionMaskBuffer | undefined;
  private visionMaskSprite: Sprite | undefined;
  private visionMaskTexture: Texture | undefined;
  private lightTintCanvas: HTMLCanvasElement | undefined;
  private lightTintSprite: Sprite | undefined;
  private lightTintTexture: Texture | undefined;
  private visionFilter: VisionLightingFilter | undefined;
  private shownFogKey = '';
  private renderedBgTexture: Texture | null = null;
  private camera: Camera = { x: 0, y: 0, zoom: 1 };
  private readonly zoomListeners = new Set<() => void>();
  private readonly observer: ResizeObserver;
  private scene: Scene = {
    map: null,
    tokens: [],
    canDrag: () => false,
    selectedIds: [],
    targetedIds: [],
    activeId: null,
    marks: () => [],
    health: () => null,
    isDead: () => false,
    viewer: { role: 'player', playerId: '' },
    fogTool: 'none',
  };
  private shownMapKey = '';
  private drag: ActiveDrag | undefined;
  private pan: { from: Point; camera: Camera } | undefined;
  private rightAction: RightAction | undefined;
  private lastLeftClick: { time: number; tokenId: string } | undefined;
  private lastRightClick: { time: number; tokenId: string } | undefined;
  private rulerMode = false;
  private onWaypoint: ((world: Point) => void) | undefined;
  private rulerOptions: RulerOptions = { ...DEFAULT_RULER_OPTIONS };
  private rulerDragging = false;
  private rulerPoints: GridCell[] = [];
  private fogBrush: { mapId: string; mode: FogMode; cells: Map<string, FogCell> } | undefined;
  private fogRect: { mapId: string; mode: FogMode; from: FogCell; to: FogCell } | undefined;
  private wallDraft:
    | {
        mapId: string;
        kind: WallKind;
        x1: number;
        y1: number;
        x2: number;
        y2: number;
        snap1: WallSnapKind;
        snap2: WallSnapKind;
      }
    | undefined;
  private destroyed = false;

  private constructor(
    private readonly app: Application,
    private readonly events: MapStageEvents,
  ) {
    const layers = createWorldLayers();
    this.world = layers.world;
    this.sceneLayer = layers.sceneLayer;
    this.sceneLayer.addChild(this.teleportMist.graphics, this.combatFx.view);
    this.world.addChild(this.combatFx.labels);
    // O PixiJS desenharia todo quadro, mesmo com o mapa parado.
    // eslint-disable-next-line @typescript-eslint/unbound-method -- o contexto vai no segundo argumento.
    app.ticker.remove(app.render, app);
    app.ticker.add(() => {
      // Lido antes do avanço: o fim de um efeito ainda precisa de um quadro para apagá-lo.
      const animating = this.teleportMist.playing || this.combatFx.playing || this.glide.playing;
      this.tickGlide();
      this.tickTeleportMist();
      this.combatFx.tick(this.scene.map?.id, (id) => this.fxAnchor(id));
      if (this.frames.take(performance.now(), animating)) app.render();
    });
    this.backgroundLayer = layers.backgroundLayer;
    this.gridLayer = layers.gridLayer;
    this.lightTintLayer = layers.lightTintLayer;
    this.tokenLayer = layers.tokenLayer;
    this.fogLayer = layers.fogLayer;
    this.wallOverlayLayer = layers.wallOverlayLayer;
    this.lightOverlayLayer = layers.lightOverlayLayer;
    this.fogPreviewLayer = layers.fogPreviewLayer;
    this.rulerLayer = layers.rulerLayer;
    this.templateLayer = layers.templateLayer;
    this.rulerBadgeText = new Text({
      text: '',
      style: {
        fill: COLORS.rulerLine,
        fontSize: 13,
        fontWeight: '700',
        fontFamily: 'system-ui, sans-serif',
      },
      resolution: 2,
    });
    this.rulerBadgeText.anchor.set(0.5, 0.5);
    this.rulerHud.addChild(this.rulerBadgeBg, this.rulerBadgeText);
    this.rulerHud.visible = false;
    this.rulerHud.eventMode = 'none';
    app.stage.addChild(this.world, this.rulerHud);
    app.stage.eventMode = 'static';
    app.stage.hitArea = app.screen;
    app.stage.on('pointerdown', (e) => {
      this.stageDown(e);
      this.frames.request();
    });
    app.stage.on('globalpointermove', (e) => {
      this.pointerMove(e);
      this.frames.request();
    });
    app.stage.on('pointerup', (e) => {
      this.pointerUp(e);
      this.frames.request();
    });
    app.stage.on('pointerupoutside', (e) => {
      this.pointerUp(e);
      this.frames.request();
    });
    app.stage.on('pointercancel', () => {
      this.pointerCancel();
      this.frames.request();
    });
    app.canvas.tabIndex = 0;
    app.canvas.setAttribute('aria-label', 'Mapa: setas ou WASD para mover os tokens selecionados');
    app.canvas.addEventListener('pointerdown', this.focusCanvas);
    app.canvas.addEventListener('keydown', this.onKeyDown);
    app.canvas.addEventListener('wheel', this.onWheel, { passive: false });
    app.canvas.addEventListener('contextmenu', this.onContextMenu);
    // Pixi acompanha a janela. Recolher um painel muda só o elemento do mapa.
    this.observer = new ResizeObserver(() => { app.queueResize(); });
    if (app.resizeTo instanceof HTMLElement) this.observer.observe(app.resizeTo);
    let viewport = { width: app.screen.width, height: app.screen.height };
    app.renderer.on('resize', () => {
      app.stage.hitArea = app.screen;
      const { width, height } = app.screen;
      const map = this.scene.map;
      const fitted = map && fitMap(map, viewport);
      const { x, y, zoom } = this.camera;
      if (map && fitted && x === fitted.x && y === fitted.y && zoom === fitted.zoom) {
        this.setCamera(fitMap(map, app.screen));
      } else {
        this.setCamera({ zoom, x: x + (width - viewport.width) / 2, y: y + (height - viewport.height) / 2 });
      }
      viewport = { width, height };
    });
  }

  /** Cria o palco dentro de `host`, que define o tamanho (acompanha o redimensionamento). */
  static async create(host: HTMLElement, events: MapStageEvents): Promise<MapStage> {
    const app = new Application();
    await app.init({ resizeTo: host, background: COLORS.background, antialias: true, autoDensity: true, resolution: window.devicePixelRatio });
    host.appendChild(app.canvas);
    return new MapStage(app, events);
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.textures.close();
    this.observer.disconnect();
    this.renderedBgTexture?.destroy(true);
    this.renderedBgTexture = null;
    this.sceneLayer.filters = [];
    this.visionFilter?.destroy();
    this.visionFilter = undefined;
    this.combatFx.destroy();
    this.glide.clear();
    this.visionMaskSprite?.destroy();
    if (this.visionMaskTexture !== Texture.EMPTY) this.visionMaskTexture?.destroy(true);
    this.lightTintSprite?.destroy();
    this.lightTintTexture?.destroy(true);
    this.app.canvas.removeEventListener('pointerdown', this.focusCanvas);
    this.app.canvas.removeEventListener('keydown', this.onKeyDown);
    this.app.canvas.removeEventListener('wheel', this.onWheel);
    this.app.canvas.removeEventListener('contextmenu', this.onContextMenu);
    this.markTextures.destroy();
    this.app.destroy({ removeView: true, releaseGlobalResources: false }, { children: true, texture: true });
  }

  /** Centro da área visível, no mundo: onde o mestre coloca um token novo. */
  viewCenter(): Point {
    return screenToWorld(this.camera, { x: this.app.screen.width / 2, y: this.app.screen.height / 2 });
  }

  readonly zoomLevel = (): number => this.camera.zoom;
  readonly watchZoom = (listener: () => void) => {
    this.zoomListeners.add(listener);
    return () => { this.zoomListeners.delete(listener); };
  };

  zoomFromCenter(factor: number): void {
    const { width, height } = this.app.screen;
    this.setCamera(zoomAt(this.camera, { x: width / 2, y: height / 2 }, factor));
  }

  centerOn(point: Point): void {
    const { zoom } = this.camera;
    this.setCamera({ zoom, x: this.app.screen.width / 2 - point.x * zoom, y: this.app.screen.height / 2 - point.y * zoom });
  }

  frameMap(): void {
    if (this.scene.map) this.setCamera(fitMap(this.scene.map, this.app.screen));
  }

  /** Converte coordenadas de viewport (`clientX`, `clientY`) para o mundo lógico. */
  projectPin(position: Point): Point {
    return worldToScreen(this.camera, position);
  }

  clientToWorld(clientX: number, clientY: number): Point {
    const rect = this.app.canvas.getBoundingClientRect();
    return screenToWorld(this.camera, { x: clientX - rect.left, y: clientY - rect.top });
  }

  setScene(scene: Scene): void {
    if (this.destroyed) return;
    this.frames.request();
    if (this.scene.map?.id !== scene.map?.id) this.cancelDrag();
    this.scene = scene;
    this.refreshTeleportSight();
    const map = scene.map;
    const renderedKey = scene.renderedBackground?.key ?? '';
    const mapKey = map
      ? `${map.id}:${map.width}x${map.height}:${map.background ?? ''}:${map.cellPx ?? ''}:${map.gridOffsetX ?? 0},${map.gridOffsetY ?? 0}:${renderedKey}`
      : '';
    if (mapKey !== this.shownMapKey) {
      const changedMap = map?.id !== this.shownMapKey.split(':')[0];
      this.shownMapKey = mapKey;
      if (changedMap) {
        this.clearRuler();
        this.textures.mapChanged();
      }
      this.drawMap(map, scene.renderedBackground ?? null);
      if (map && changedMap) this.setCamera(fitMap(map, this.app.screen));
    }
    this.syncTokens();
    this.syncFog();
    // Marker visibility is local UI state, never a reason to rebuild the fog texture.
    for (const badge of this.lightOverlayLayer.children) {
      if (badge.label.startsWith('runtime:') || badge.label.startsWith('prop:')) {
        badge.visible = scene.viewer.role !== 'gm' || scene.showGmLightIcons !== false;
      }
    }
    this.drawTemplates();
    this.updateCursor();
  }

  /** Liga ou desliga o modo de posicionar uma área (nota 0099). */
  setAreaPlacement(placement: AreaPlacement | null): void {
    if (this.destroyed) return;
    this.frames.request();
    this.areaPlacement = placement ?? undefined;
    this.refreshTeleportSight();
    this.areaPreview = undefined;
    if (placement) {
      this.cancelDrag();
      this.clearRuler();
    }
    this.drawTemplates();
    this.updateCursor();
  }

  /** Cache da visão local de quem conjura; nunca consulta estado oculto do Host. */
  private refreshTeleportSight(): void {
    this.teleportSight = undefined;
    const rule = this.areaPlacement?.teleport;
    const map = this.scene.map;
    if (!rule?.requiresSight || !map || !map.fog.autoEnabled || map.scene3d !== null) return;
    const token = this.scene.tokens.find(t => t.id === rule.tokenId && t.mapId === map.id);
    const profile = token && this.scene.visionProfiles?.[token.id];
    if (!token || !profile) return;
    this.teleportSight = computeTokenVisionGrid(map, token, profile, computeMapLightGrid(map, this.scene.tokens,{bakedPropLights:this.scene.bakedPropLights??[]}));
  }

  /** O ponto da área sob o ponteiro: a Esfera e o Cilindro na interseção mais próxima, o Cubo no canto da célula. */
  private areaPointAt(e: FederatedPointerEvent): GridPoint {
    const world = screenToWorld(this.camera, e.global);
    const x = world.x / WORLD_UNITS_PER_CELL;
    const y = world.y / WORLD_UNITS_PER_CELL;
    const rule=this.areaPlacement?.teleport;
    const token=rule&&this.scene.tokens.find(t=>t.id===rule.tokenId);
    if(token){
      const p=snapTeleportCorner(world,spaceSquares(token.size));
      return {x:p.x/WORLD_UNITS_PER_CELL,y:p.y/WORLD_UNITS_PER_CELL};
    }
    const shape = this.areaPlacement?.area.shape;
    if (shape === 'sphere' || shape === 'cylinder') return { x: Math.round(x), y: Math.round(y) };
    if (shape === 'cube') return { x: Math.floor(x), y: Math.floor(y) };
    return { x, y };
  }

  private teleportCandidate(at:GridPoint):{blocked:string|undefined;unknown:boolean}{
    const rule=this.areaPlacement?.teleport,map=this.scene.map;
    if(!map||!rule)return {blocked:'Conjurador indisponível',unknown:false};
    const token=this.scene.tokens.find(t=>t.id===rule.tokenId&&t.mapId===map.id);
    if(!token)return {blocked:'Conjurador indisponível',unknown:false};
    const destination={x:at.x*WORLD_UNITS_PER_CELL,y:at.y*WORLD_UNITS_PER_CELL};
    const problem=teleportDestinationProblem(map,token,destination,map.scene3d===null?this.scene.tokens:[],rule.distanceFeet);
    if(problem)return {blocked:problem==='range'?'Destino fora do alcance':problem==='bounds'?'Fora do mapa':'Destino indisponível',unknown:false};
    // In a top-down rendering of native 3D, elevation and collision are
    // verified by the Host. Do not reject from projected token overlap.
    if(map.scene3d!==null)return {blocked:undefined,unknown:true};
    const visible=!rule.requiresSight?true:teleportMapSight(map,token,destination,this.teleportSight);
    return {blocked:visible===false?'Destino sem visão confirmada':undefined,unknown:visible===undefined};
  }

  /** Os gabaritos da cena e a prévia: as células cobertas e o contorno da forma. */
  private drawTemplates(): void {
    const g = this.templateLayer;
    g.clear();
    const map = this.scene.map;
    if (!map) return;
    for (const shape of this.scene.templates ?? []) this.drawArea(g, shape, COLORS.rulerArea, map.width, map.height);
    for (const trap of this.scene.traps ?? []) this.drawArea(g, trap.shape, trap.armed ? COLORS.trap : COLORS.trapDisarmed, map.width, map.height);
    const placing = this.areaPlacement;
    if (placing?.teleport) {
      const { tokenId, distanceFeet } = placing.teleport;
      const token = this.scene.tokens.find(t => t.id === tokenId && t.mapId === map.id);
      if (!token) return;
      const u = WORLD_UNITS_PER_CELL;
      const half = spaceSquares(token.size) / 2;
      const from = { x: token.position.x / u + half, y: token.position.y / u + half };
      g.circle(from.x * u, from.y * u, distanceFeet / 5 * u).stroke({ width: 3, color: COLORS.rulerLine, alpha: 0.8 });
      const selected = placing.teleport.selected;
      if (selected) {
        const side = spaceSquares(token.size) * u;
        g.rect(selected.x, selected.y, side, side).stroke({ width: 5, color: 0xffd166, alpha: 1 });
      }
      if (this.areaPreview) {
        const at = this.areaPreview;
        const candidate=this.teleportCandidate(at);
        const color=candidate.blocked?0xef6464:candidate.unknown?0xffd166:0x42c98c;
        const side=spaceSquares(token.size)*u;
        g.rect(at.x*u,at.y*u,side,side).fill({color,alpha:0.25}).stroke({color,width:4,alpha:1});
      }
      return;
    }
    if (placing && this.areaPreview) {
      this.drawArea(g, placeArea(placing.area, { at: this.areaPreview, ...(placing.from ? { from: placing.from } : {}) }), COLORS.rulerLine, map.width, map.height);
    }
  }

  private drawArea(g: Graphics, shape: AreaShape, color: number, width: number, height: number): void {
    const u = WORLD_UNITS_PER_CELL;
    for (const cell of areaCells(shape, width, height)) g.rect(cell.x * u, cell.y * u, u, u).fill({ color, alpha: 0.22 });
    const stroke = { width: 4, color, alpha: 0.9 };
    switch (shape.shape) {
      case 'circle':
        g.circle(shape.center.x * u, shape.center.y * u, (shape.radius / 5) * u).stroke(stroke);
        break;
      case 'square':
        g.rect(shape.corner.x * u, shape.corner.y * u, (shape.size / 5) * u, (shape.size / 5) * u).stroke(stroke);
        break;
      case 'line': {
        const len = (shape.length / 5) * u;
        const half = ((shape.width / 5) * u) / 2;
        const cos = Math.cos(shape.angle);
        const sin = Math.sin(shape.angle);
        const ox = shape.origin.x * u;
        const oy = shape.origin.y * u;
        g.poly([ox - sin * half, oy + cos * half, ox + sin * half, oy - cos * half, ox + cos * len + sin * half, oy + sin * len - cos * half, ox + cos * len - sin * half, oy + sin * len + cos * half]).stroke(stroke);
        break;
      }
      case 'cone': {
        const len = (shape.length / 5) * u;
        const reach = len / Math.cos(CONE_HALF_ANGLE);
        const ox = shape.origin.x * u;
        const oy = shape.origin.y * u;
        const a = shape.angle - CONE_HALF_ANGLE;
        const b = shape.angle + CONE_HALF_ANGLE;
        g.poly([ox, oy, ox + Math.cos(a) * reach, oy + Math.sin(a) * reach, ox + Math.cos(b) * reach, oy + Math.sin(b) * reach]).stroke(stroke);
        break;
      }
      case 'emanation':
        break;
    }
  }

  private activeWallTool(): WallTool {
    return this.scene.viewer.role === 'gm' ? (this.scene.wallTool ?? 'none') : 'none';
  }

  private updateCursor(): void {
    const activeFog = this.scene.viewer.role === 'gm' && this.scene.fogTool !== 'none';
    const crosshair = this.rulerMode || this.areaPlacement !== undefined || activeFog || this.activeWallTool() !== 'none';
    this.app.canvas.style.cursor = crosshair ? 'crosshair' : '';
    for (const [id, view] of this.views) {
      if (this.drag?.started === true && this.drag.items.some((item) => item.id === id)) {
        view.container.cursor = 'grabbing';
        continue;
      }
      const token = this.scene.tokens.find((t) => t.id === id);
      view.container.cursor = crosshair ? 'crosshair' : token && this.scene.canDrag(token) ? 'grab' : 'pointer';
    }
  }

  /** Ativa ou desativa a ferramenta local de régua (sem `Intent`). */
  setRulerMode(active: boolean, route?: { points: GridCell[]; onWaypoint: (world: Point) => void }): void {
    if (this.destroyed) return;
    this.rulerMode = active;
    this.onWaypoint = route?.onWaypoint;
    if (route) {
      this.rulerDragging = false;
      this.rulerPoints = route.points;
      this.renderRuler();
    }
    if (active) {
      this.cancelDrag();
      this.pan = undefined;
      this.rightAction = undefined;
    } else {
      this.clearRuler();
    }
    this.updateCursor();
  }

  /** Atualiza modo (linha/raio) e unidade (`ft`/`m`) da régua. */
  setRulerOptions(options: RulerOptions): void {
    if (this.destroyed) return;
    this.frames.request();
    const shapeChanged = this.rulerOptions.shape !== options.shape;
    this.rulerOptions = { ...options };
    if (shapeChanged) {
      this.clearRuler();
    } else if (this.rulerPoints.length >= 2) {
      this.renderRuler();
    }
  }

  /** Limpa a medição atual da régua. */
  clearRuler(): void {
    this.frames.request();
    this.rulerDragging = false;
    this.rulerPoints = [];
    this.rulerLayer.clear();
    this.rulerHud.visible = false;
  }

  private visualPosition(token: Token): Point {
    const offset = this.scatterOffsets.get(token.id);
    if (!offset) return token.position;
    return { x: token.position.x + offset.x, y: token.position.y + offset.y };
  }

  /** Um teletransporte não desliza: o token aparece no destino. */
  private placeTeleported(tokenId: string): void {
    this.glide.jump(tokenId, performance.now());
    const token = this.scene.tokens.find((t) => t.id === tokenId);
    const view = this.views.get(tokenId);
    if (!token || !view) return;
    const pos = this.visualPosition(token);
    this.showAt(view, pos);
    this.frames.request();
  }

  /** Nome legível: some com o mapa afastado, menos no token selecionado e no da vez. */
  private updateNameLabel(id: string, view: TokenView): void {
    const size = NAME_FONT_SIZE * this.camera.zoom;
    const important = view.selection.visible || view.turn.visible;
    view.nameLabel.visible = view.nameAllowed && (size >= MIN_NAME_PX || important) && (important || !this.coveredNames.has(id));
    view.nameLabel.scale.set(view.nameScale * Math.max(1, MIN_NAME_PX / size));
  }

  /** O Host recusou o movimento: o token volta para onde o estado diz. */
  revert(tokenId: string): void {
    this.frames.request();
    this.glide.stop(tokenId);
    const token = this.scene.tokens.find((t) => t.id === tokenId);
    const view = this.views.get(tokenId);
    if (token && view) {
      const pos = this.visualPosition(token);
      this.showAt(view, pos);
      view.body.rotation = (token.rotation * Math.PI) / 180;
    }
  }

  private setCamera(camera: Camera): void {
    this.frames.request();
    const zoomChanged = this.camera.zoom !== camera.zoom;
    this.camera = camera;
    this.world.position.set(camera.x, camera.y);
    this.world.scale.set(camera.zoom);
    if (zoomChanged) {
      for (const [id, view] of this.views) this.updateNameLabel(id, view);
      this.zoomListeners.forEach((listener) => { listener(); });
    }
    this.positionRulerHud();
  }

  private renderRuler(): void {
    this.frames.request();
    this.rulerLayer.clear();
    const firstCell = this.rulerPoints[0];
    const lastCell = this.rulerPoints[this.rulerPoints.length - 1];
    if (this.rulerPoints.length < 2 || !firstCell || !lastCell) {
      this.rulerHud.visible = false;
      return;
    }

    const centers = this.rulerPoints.map(gridCellCenterWorld);
    const first = gridCellCenterWorld(firstCell);
    const last = gridCellCenterWorld(lastCell);
    const measurement =
      this.rulerOptions.shape === 'radius'
        ? measureRulerRadius(firstCell, lastCell)
        : measureRulerPath(this.rulerPoints);

    if (this.rulerOptions.shape === 'radius') {
      const radiusWorld =
        measurement.squares > 0 ? measurement.squares * WORLD_UNITS_PER_CELL : WORLD_UNITS_PER_CELL * 0.5;
      this.rulerLayer
        .circle(first.x, first.y, radiusWorld)
        .fill({ color: COLORS.rulerArea, alpha: 0.18 })
        .stroke({ width: 6, color: COLORS.rulerEnd, alpha: 0.9 });
      if (measurement.squares > 0) {
        this.rulerLayer
          .moveTo(first.x, first.y)
          .lineTo(last.x, last.y)
          .stroke({ width: 10, color: COLORS.outline, alpha: 0.7, cap: 'round' });
        this.rulerLayer
          .moveTo(first.x, first.y)
          .lineTo(last.x, last.y)
          .stroke({ width: 5, color: COLORS.rulerLine, alpha: 0.95, cap: 'round' });
      }
      this.rulerLayer
        .circle(first.x, first.y, 12)
        .fill(COLORS.rulerStart)
        .stroke({ width: 4, color: COLORS.outline });
      if (measurement.squares > 0) {
        this.rulerLayer
          .circle(last.x, last.y, 10)
          .fill(COLORS.rulerEnd)
          .stroke({ width: 4, color: COLORS.outline });
      }
    } else {
      const hasLength = centers.some((p, i) => {
        const prev = centers[i - 1];
        return prev !== undefined && (p.x !== prev.x || p.y !== prev.y);
      });
      if (hasLength) {
        this.rulerLayer.moveTo(first.x, first.y);
        for (const pt of centers.slice(1)) {
          this.rulerLayer.lineTo(pt.x, pt.y);
        }
        this.rulerLayer.stroke({ width: 12, color: COLORS.outline, alpha: 0.75, cap: 'round', join: 'round' });

        this.rulerLayer.moveTo(first.x, first.y);
        for (const pt of centers.slice(1)) {
          this.rulerLayer.lineTo(pt.x, pt.y);
        }
        this.rulerLayer.stroke({ width: 6, color: COLORS.rulerLine, alpha: 0.95, cap: 'round', join: 'round' });
      }
      for (let i = 0; i < centers.length; i += 1) {
        const pt = centers[i];
        if (!pt) continue;
        const isFirst = i === 0;
        const isLast = i === centers.length - 1;
        const fill = isFirst ? COLORS.rulerStart : isLast ? COLORS.rulerEnd : COLORS.rulerLine;
        const r = isFirst || isLast ? 12 : 9;
        this.rulerLayer.circle(pt.x, pt.y, r).fill(fill).stroke({ width: 4, color: COLORS.outline });
      }
    }

    this.rulerBadgeText.text = formatRulerLabel(measurement, this.rulerOptions.unit);
    const padX = 10;
    const padY = 5;
    const w = this.rulerBadgeText.width + padX * 2;
    const h = this.rulerBadgeText.height + padY * 2;
    this.rulerBadgeBg
      .clear()
      .roundRect(-w / 2, -h / 2, w, h, 6)
      .fill({ color: COLORS.rulerBadgeBg, alpha: 0.9 })
      .stroke({ width: 1.5, color: COLORS.rulerLine, alpha: 0.8 });
    this.rulerHud.visible = true;
    this.positionRulerHud();
  }

  private positionRulerHud(): void {
    const prevCell = this.rulerPoints[this.rulerPoints.length - 2];
    const currCell = this.rulerPoints[this.rulerPoints.length - 1];
    if (!prevCell || !currCell || !this.rulerHud.visible) return;
    const prev = gridCellCenterWorld(prevCell);
    const curr = gridCellCenterWorld(currCell);
    const midScreen = worldToScreen(this.camera, { x: (prev.x + curr.x) / 2, y: (prev.y + curr.y) / 2 });
    this.rulerHud.position.set(midScreen.x, midScreen.y - 22);
  }

  /** Pede de novo a imagem de fundo que falhou. */
  retryBackground(): void {
    this.frames.request();
    this.drawMap(this.scene.map, this.scene.renderedBackground ?? null);
  }

  private drawMap(map: GameMap | null, renderedBackground: RenderedMapBackground | null): void {
    this.backgroundLayer.removeChildren().forEach((child) => { child.destroy(); });
    this.renderedBgTexture?.destroy(true);
    this.renderedBgTexture = null;
    this.events.onBackground?.(map?.background && !renderedBackground ? 'loading' : 'ready');
    const g = this.gridLayer.clear();
    if (!map) return;
    const width = map.width * WORLD_UNITS_PER_CELL;
    const height = map.height * WORLD_UNITS_PER_CELL;
    // Piso na camada de fundo: aparece em mapas sem imagem e nas bordas parciais quando `cellPx` não divide exato.
    this.backgroundLayer.addChild(new Graphics().rect(0, 0, width, height).fill(COLORS.mapFloor));
    for (let x = 0; x <= width; x += WORLD_UNITS_PER_CELL) g.moveTo(x, 0).lineTo(x, height);
    for (let y = 0; y <= height; y += WORLD_UNITS_PER_CELL) g.moveTo(0, y).lineTo(width, y);
    g.stroke({ width: 1.5, color: COLORS.grid, alpha: 0.14 });
    g.rect(0, 0, width, height).stroke({ width: 2, color: COLORS.border, alpha: 0.6 });
    if (!map.background && !renderedBackground) {
      // Marcas de cinco em cinco casas, sem alterar a imagem importada.
      const step = WORLD_UNITS_PER_CELL * 5;
      for (let x = step; x < width; x += step) {
        g.moveTo(x, 0).lineTo(x, 10).moveTo(x, height).lineTo(x, height - 10);
      }
      for (let y = step; y < height; y += step) {
        g.moveTo(0, y).lineTo(10, y).moveTo(width, y).lineTo(width - 10, y);
      }
      for (const x of [0, width]) {
        for (const y of [0, height]) {
          const dx = x === 0 ? 1 : -1;
          const dy = y === 0 ? 1 : -1;
          g.moveTo(x + dx * 36, y - dy * 5).lineTo(x - dx * 5, y - dy * 5).lineTo(x - dx * 5, y + dy * 36);
          g.moveTo(x + dx * 18, y).lineTo(x, y + dy * 18);
        }
      }
      g.stroke({ width: 2, color: COLORS.border, alpha: 0.85 });
    }

    if (renderedBackground) {
      const texture = new Texture({ source: new ImageSource({ resource: renderedBackground.source }) });
      this.renderedBgTexture = texture;
      const size = backgroundWorldSize(
        { width: map.width, height: map.height, cellPx: renderedBackground.cellPx },
        { width: renderedBackground.source.width, height: renderedBackground.source.height },
      );
      const sprite = new Sprite(texture);
      sprite.width = size.width;
      sprite.height = size.height;
      this.backgroundLayer.addChild(sprite);
      return;
    }

    if (map.background) {
      const sha = map.background;
      const cellPx = map.cellPx;
      const offsetX = map.gridOffsetX ?? 0;
      const offsetY = map.gridOffsetY ?? 0;
      void this.texture(sha).then((texture) => {
        // O mapa pode ter mudado enquanto a imagem carregava.
        if (
          this.destroyed ||
          this.scene.map?.id !== map.id ||
          this.scene.map.background !== sha ||
          this.scene.map.cellPx !== cellPx ||
          (this.scene.map.gridOffsetX ?? 0) !== offsetX ||
          (this.scene.map.gridOffsetY ?? 0) !== offsetY
        ) return;
        this.events.onBackground?.(texture ? 'ready' : 'failed');
        if (!texture) return;
        const rect = backgroundWorldRect(map, { width: texture.width, height: texture.height });
        const sprite = new Sprite(texture);
        sprite.position.set(rect.x, rect.y);
        sprite.width = rect.width;
        sprite.height = rect.height;
        if (rect.x < 0 || rect.y < 0 || rect.x + rect.width > width || rect.y + rect.height > height) {
          const clip = new Graphics().rect(0, 0, width, height).fill(0xffffff);
          this.backgroundLayer.addChild(clip);
          sprite.mask = clip;
        }
        this.backgroundLayer.addChild(sprite);
        this.frames.request();
      });
    }
  }

  private texture(sha256: string): Promise<Texture | null> {
    return this.textures.get(sha256, async () => {
      const texture = await loadTexture(sha256);
      // Vídeo e WebP animado avisam a cada quadro novo.
      texture?.source.on('update', this.frames.request);
      return texture;
    });
  }

  private customImageTexture(url: string): Promise<Texture | null> {
    return this.textures.get(`url:${url}`, () => new Promise<Texture | null>((resolve) => {
      const img = new Image();
      img.onload = () => {
        resolve(new Texture({ source: new ImageSource({ resource: img }) }));
      };
      img.onerror = () => {
        resolve(null);
      };
      img.src = url;
    }));
  }

  private syncTokens(): void {
    const mapId = this.scene.map?.id;
    const visible = this.scene.tokens.filter((t) => t.mapId === mapId);
    const ids = new Set(visible.map((t) => t.id));
    for (const [id, view] of this.views) {
      if (ids.has(id)) continue;
      if (this.drag?.items.some((item) => item.id === id)) this.drag = undefined;
      view.container.destroy({ children: true });
      this.views.delete(id);
      this.glide.stop(id);
    }
    const selectedSet = new Set(this.scene.selectedIds);
    const targetedSet = new Set(this.scene.targetedIds);
    const targeting = this.scene.targeting ?? DEFAULT_TARGETING_SETTINGS;
    const visualSig = targetingVisualSignature(targeting);
    this.scatterOffsets = calculateTokenScatterOffsets(visible, {
      isDead: this.scene.isDead,
    });
    // Noutro mapa, o mesmo token aparece direto na posição nova.
    const sameMap = this.glideMapId === mapId;
    this.glideMapId = mapId;
    if (!sameMap) this.glide.clear();
    const now = performance.now();
    this.coveredNames = coveredLabels(visible.map((token) => {
      const side = tokenSide(token.size);
      return { id: token.id, ...this.visualPosition(token), width: side, height: side };
    }), HEALTH_BAR_HEIGHT + 8, 34);
    for (const token of visible) {
      const marks = this.scene.marks(token);
      const dead = this.scene.isDead(token);
      const detLevel = token.detectionLevel ?? 'precise';
      const detFilters = token.detectionFilters?.join(',') ?? '';
      const signature = [token.name, token.size, token.image ?? '', token.ownerIds.length > 0, token.hidden, dead, JSON.stringify(marks), detLevel, detFilters, JSON.stringify(token.look ?? null)].join('|');
      let view = this.views.get(token.id);
      if (view?.signature !== signature) {
        const old = view?.container;
        view = { ...this.drawToken(token, marks, dead), signature };
        // Redesenhado no meio de um arrasto ou deslize: continua onde estava.
        const pos = old ? old.position : this.visualPosition(token);
        view.container.position.set(pos.x, pos.y);
        old?.destroy({ children: true });
        this.views.set(token.id, view);
        this.tokenLayer.addChild(view.container);
      }
      view.selection.visible = selectedSet.has(token.id);
      view.turn.visible = this.scene.activeId === token.id;
      this.updateNameLabel(token.id, view);
      const isTargeted = targetedSet.has(token.id);
      this.updateTokenReticle(view, token, isTargeted, targeting, visualSig);
      const pips = this.scene.otherTargets?.[token.id] ?? [];
      this.updateTokenPips(view, token, pips, targeting, visualSig);
      view.body.rotation = (token.rotation * Math.PI) / 180;
      if (token.elevation !== 0) {
        view.elevationLabel.text = token.elevation > 0 ? `↑ ${formatLength(token.elevation)}` : `↓ ${formatLength(Math.abs(token.elevation))}`;
        view.elevationLabel.visible = true;
        const plate = view.elevationLabel;
        view.elevationPlate.clear()
          .roundRect(plate.x - 6, plate.y - 2, plate.width + 12, plate.height + 4, 8)
          .fill({ color: COLORS.outline, alpha: 0.9 }).stroke({ color: COLORS.elevation, width: 2 });
      } else {
        view.elevationLabel.visible = false;
      }
      view.elevationPlate.visible = view.elevationLabel.visible;
      if (token.detectionLevel === 'imprecise') {
        view.bar.clear();
      } else {
        drawHealthBar(view.bar, tokenSide(token.size), this.scene.health(token));
      }
      const isDragged = this.drag?.started === true && this.drag.items.some((item) => item.id === token.id);
      if (!isDragged) {
        view.container.cursor = this.rulerMode ? 'crosshair' : this.scene.canDrag(token) ? 'grab' : 'pointer';
        // Quem está sendo arrastado fica onde o ponteiro está, até soltar.
        const target = this.visualPosition(token);
        const shown = view.container.position;
        const pos = sameMap ? this.glide.moveTo(token.id, { x: shown.x, y: shown.y }, target, now) : target;
        this.showAt(view, pos, target);
      }
    }
  }

  private drawToken(token: Token, marks: readonly TokenMark[], dead: boolean): Omit<TokenView, 'signature'> {
    const side = tokenSide(token.size);
    const radius = side / 2;
    const container = new Container();
    const body = new Container();
    body.pivot.set(radius, radius);
    body.position.set(radius, radius);

    const imprecise = token.detectionLevel === 'imprecise';
    const { mark, number, stem } = splitTokenName(token.name);
    const look = (imprecise ? undefined : token.look) ?? DEFAULT_TOKEN_LOOK;
    const color = imprecise ? 0x334155 : look.color !== null ? Number.parseInt(look.color.slice(1), 16)
      : token.ownerIds.length > 0 ? COLORS.playerToken : COLORS.otherToken;
    const strokeColor = imprecise ? 0x94a3b8 : token.hidden ? COLORS.hiddenRing : COLORS.outline;
    const frame = TOKEN_FRAMES[look.frame];
    const tones: Record<FrameTone, number> = { ink: strokeColor, accent: color, gold: GOLD };
    const disc = traceToken(new Graphics(), look.shape, radius, frame.base * side).fill({ color, alpha: imprecise ? 0.55 : 1 });
    for (const ring of frame.under) traceToken(disc, look.shape, radius, ring.radius * side).stroke({ width: ring.width * side, color: tones[ring.tone] });
    // Contornos por cima do retrato.
    const trim = new Graphics();
    for (const ring of frame.over) traceToken(trim, look.shape, radius, ring.radius * side).stroke({ width: ring.width * side, color: tones[ring.tone] });
    if (frame.studs !== undefined) {
      for (const [x, y] of [[-1, 0], [1, 0], [0, -1], [0, 1]] as const) {
        trim.circle(radius + x * frame.studs * side, radius + y * frame.studs * side, side * STUD_RADIUS).fill(GOLD);
      }
    }
    /** Fundo, moldura, seta de frente e escurecimento de morto: somem quando a arte já vem pronta. */
    const portraitParts: Graphics[] = [disc, trim];
    if (token.hidden) body.alpha = 0.5;
    if (imprecise) {
      // Silhueta anônima (1-para-1 com `#impreciseMesh` em `vision-5e/scripts/token.mjs`).
      const q = new Text({
        text: '?',
        style: { fill: 0xe2e8f0, fontSize: Math.max(24, side * 0.45), fontWeight: '700', fontFamily: 'system-ui, sans-serif' },
        resolution: 2,
      });
      q.anchor.set(0.5, 0.5);
      q.position.set(radius, radius);
      body.addChild(disc, q);
    } else {
      // Indicador discreto de frente no topo do disco (gira junto com o corpo do token).
      const arrowTipY = radius - radius * 0.92;
      const arrowHalfW = Math.max(6, radius * 0.16);
      const arrowDepth = Math.max(8, radius * 0.22);
      const facing = new Graphics()
        .moveTo(radius, arrowTipY - arrowDepth * 0.45)
        .lineTo(radius - arrowHalfW, arrowTipY + arrowDepth * 0.55)
        .lineTo(radius + arrowHalfW, arrowTipY + arrowDepth * 0.55)
        .closePath()
        .fill({ color: COLORS.facing, alpha: 0.9 })
        .stroke({ width: Math.max(2, side * 0.025), color: COLORS.outline });
      portraitParts.push(facing);
      body.addChild(disc, trim, facing);
    }

    // Sobreposições de filtros de detecção (`vision-5e`: ping, outline, auras de Detect Magic/Evil/Thoughts/Life/Thermal).
    const detectionOverlay = new Graphics();
    const filters = token.detectionFilters ?? [];
    for (let i = 0; i < filters.length; i++) {
      const f = filters[i];
      const ringR = radius * (1.02 + i * 0.07);
      if (f === 'ping') {
        detectionOverlay
          .circle(radius, radius, radius * 0.65)
          .stroke({ width: Math.max(2, side * 0.025), color: 0xffffff, alpha: 0.65 })
          .circle(radius, radius, radius * 0.96)
          .stroke({ width: Math.max(2, side * 0.025), color: 0xffffff, alpha: 0.45 });
      } else if (f === 'outline' || f === 'outline_wave') {
        detectionOverlay
          .circle(radius, radius, ringR)
          .stroke({ width: Math.max(3, side * 0.04), color: 0xffffff, alpha: f === 'outline_wave' ? 0.85 : 0.7 });
      } else if (f && f !== 'none') {
        const glowColor =
          f === 'glow_yellow'
            ? 0xfacc15
            : f === 'glow_magenta'
              ? 0xe879f9
              : f === 'glow_green'
                ? 0x4ade80
                : f === 'glow_cyan'
                  ? 0x22d3ee
                  : f === 'glow_teal'
                    ? 0x14b8a6
                    : f === 'glow_red'
                      ? 0xf87171
                      : 0xfb923c;
        detectionOverlay
          .circle(radius, radius, ringR)
          .stroke({ width: Math.max(5, side * 0.065), color: glowColor, alpha: 0.75 });
      }
    }

    const selection = new Graphics();
    if (look.shape === 'square' && look.style !== 'ready') {
      for (const part of TOKEN_SELECTION_MARKER) traceToken(selection, 'square', radius, side * 0.492).stroke({ color: part.color, width: part.width * side });
    } else drawTokenMarker(selection, side, TOKEN_SELECTION_MARKER);
    selection.visible = false;
    // Combatente da vez: um contorno verde por fora do token.
    const turn = traceToken(new Graphics(), look.style === 'ready' ? 'circle' : look.shape, radius, radius * 1.1).stroke({ width: Math.max(4, side * 0.05), color: COLORS.active });
    turn.visible = false;

    // Retículo de alvo e indicadores de outros jogadores (desenhados sob demanda em `syncTokens`).
    const targetRing = new Graphics();
    targetRing.visible = false;
    const targetCustomSprite = new Container();
    targetCustomSprite.visible = false;
    const targetPips = new Container();

    container.addChild(turn, detectionOverlay, targetRing, targetCustomSprite, body, selection, targetPips);

    if (!token.image && !imprecise && !dead) {
      // A inicial permanece na vertical quando o jogador gira o token.
      disc.circle(radius, radius, radius * 0.89).stroke({ color: 0xffe3ac, alpha: 0.8, width: side * 0.022 })
        .circle(radius, radius, radius * 0.76).fill({ color: COLORS.outline, alpha: 0.33 })
        .stroke({ color: 0xffe3ac, alpha: 0.6, width: side * 0.012 });
      for (const direction of [-1, 1]) {
        disc.circle(radius * (1 + direction * 0.82), radius, side * 0.027).fill(0xffe3ac);
      }
      const initial = new Text({
        text: mark,
        style: { fill: 0xfff5df, fontSize: side * 0.48, fontFamily: 'Girassol', stroke: { color: COLORS.outline, width: side * 0.035 } },
        resolution: 2,
      });
      initial.anchor.set(0.5);
      if (initial.width > side * 0.64) initial.scale.set((side * 0.64) / initial.width);
      initial.position.set(radius, radius);
      initial.alpha = body.alpha;
      container.addChild(initial);
    }

    if (token.image && !imprecise) {
      const sha = token.image;
      void this.texture(sha).then((texture) => {
        if (!texture || container.destroyed) return;
        const kind = resolveArtworkKind(look, texture.source.resource);
        // Versões reduzidas da imagem: sem elas, um retrato grande fica serrilhado no tamanho do token.
        if (texture.source instanceof ImageSource) texture.source.autoGenerateMipmaps = true;
        const sprite = new Sprite(texture);
        const place = placeArtwork(kind, look, texture.width, texture.height, side);
        sprite.setSize(place.width, place.height);
        sprite.anchor.set(0.5);
        sprite.position.set(radius + place.x, radius + place.y);
        if (kind === 'ready') {
          for (const part of portraitParts) part.visible = false;
          if (dead) sprite.tint = 0x777777;
          body.addChild(sprite);
        } else {
          const mask = traceToken(new Graphics(), look.shape, radius, frame.picture * side).fill(0xffffff);
          sprite.mask = mask;
          body.addChildAt(mask, 1);
          body.addChildAt(sprite, 2);
        }
        this.frames.request();
      });
    }

    if (dead) {
      const crossInset = radius * 0.45;
      const shade = traceToken(new Graphics(), look.shape, radius, radius * 0.88).fill({ color: COLORS.outline, alpha: 0.55 });
      portraitParts.push(shade);
      const deadOverlay = new Graphics()
        .moveTo(radius - crossInset, radius - crossInset)
        .lineTo(radius + crossInset, radius + crossInset)
        .moveTo(radius + crossInset, radius - crossInset)
        .lineTo(radius - crossInset, radius + crossInset)
        .stroke({ width: Math.max(10, side * 0.14), color: COLORS.outline, cap: 'round' })
        .moveTo(radius - crossInset, radius - crossInset)
        .lineTo(radius + crossInset, radius + crossInset)
        .moveTo(radius + crossInset, radius - crossInset)
        .lineTo(radius - crossInset, radius + crossInset)
        .stroke({ width: Math.max(6, side * 0.08), color: COLORS.deadCross, cap: 'round' });
      container.addChild(shade, deadOverlay);
    }

    const label = new Text({
      text: token.hidden ? `${token.name} (oculto)` : token.name,
      style: { fill: COLORS.label, fontSize: NAME_FONT_SIZE, fontFamily: 'Signika Negative', stroke: { color: COLORS.background, width: 6 } },
      resolution: 2,
    });
    if (label.width > side - 4) {
      const suffix = number ? ` ${number}` : '';
      const prefix = Array.from(stem).slice(0, Math.max(2, Math.floor(side / 13) - suffix.length));
      do {
        prefix.pop();
        label.text = `${prefix.join('')}…${suffix}${token.hidden ? ' (oculto)' : ''}`;
      } while (prefix.length > 1 && label.width > side - 4);
      if (label.width > side - 4) label.scale.set((side - 4) / label.width);
    }
    if (token.hidden) label.alpha = 0.7;
    label.anchor.set(0.5, 0);
    label.position.set(radius, side + 4 + HEALTH_BAR_HEIGHT + 4);
    const bar = new Graphics();
    bar.position.set(0, side + 4);

    const elevationLabel = new Text({
      text: '',
      style: { fill: COLORS.elevation, fontSize: 20, fontWeight: '700', fontFamily: 'system-ui, sans-serif' },
      resolution: 2,
    });
    // Da beirada direita para fora, sem cobrir o rosto ou a inicial.
    elevationLabel.position.set(side - 30, 0);
    const elevationPlate = new Graphics();
    elevationPlate.visible = false;
    elevationLabel.visible = false;

    container.addChild(label, bar, elevationPlate, elevationLabel);
    if (!imprecise) {
      // Condições e efeitos numa fila acima do token.
      const step = MARK_SIZE + MARK_GAP;
      const row = fitMarks(marks, Math.max(3, Math.floor((side * 1.1) / step)));
      row.forEach((mark, i) => {
        const icon = new Sprite(this.markTextures.get(mark));
        icon.setSize(MARK_SIZE, MARK_SIZE);
        icon.position.set(radius - (row.length * step - MARK_GAP) / 2 + i * step, -MARK_SIZE - 6);
        container.addChild(icon);
      });
    }

    container.eventMode = 'static';
    const hit = new Rectangle(0, 0, side, side);
    container.hitArea = hit;
    if (!imprecise) {
      const canvas = this.app.canvas;
      const title = tokenTitle(token.name, marks);
      const clearTitle = () => { if (canvas.title === title) canvas.removeAttribute('title'); };
      container.on('pointerenter', () => { canvas.title = title; });
      container.on('pointerleave', clearTitle);
      container.on('destroyed', clearTitle);
    }
    container.on('pointerdown', (e) => {
      this.tokenDown(token.id, e);
    });
    return {
      container,
      hit,
      body,
      selection,
      turn,
      targetRing,
      targetCustomSprite,
      targetPips,
      reticleSig: '',
      pipsSig: '',
      elevationLabel,
      elevationPlate,
      nameLabel: label,
      nameScale: label.scale.x,
      nameAllowed: !imprecise,
      bar,
    };
  }

  private updateTokenReticle(
    view: TokenView,
    token: Token,
    isTargeted: boolean,
    targeting: TargetingSettings,
    visualSig: string,
  ): void {
    if (!isTargeted) {
      view.targetRing.visible = false;
      view.targetCustomSprite.visible = false;
      return;
    }
    const color = resolveReticleColor(targeting, token, this.scene.viewer.playerId, this.scene.viewer.role === 'gm');
    const nextSig = `${visualSig}|${color}|${token.size}`;
    const useCustom = targeting.indicatorStyle === 'custom-image' && targeting.customImageUrl.trim().length > 0;
    if (view.reticleSig !== nextSig) {
      view.reticleSig = nextSig;
      const side = tokenSide(token.size);
      view.targetCustomSprite.removeChildren().forEach((child) => {
        child.destroy({ children: true });
      });
      if (useCustom) {
        drawTargetReticle(view.targetRing, side, 'default', color);
        const url = targeting.customImageUrl.trim();
        const scale = targeting.customImageScale;
        void this.customImageTexture(url).then((tex) => {
          if (view.container.destroyed || view.reticleSig !== nextSig) return;
          if (!tex) return;
          const sprite = new Sprite(tex);
          sprite.anchor.set(0.5);
          sprite.position.set(side / 2, side / 2);
          sprite.width = side * scale;
          sprite.height = side * scale;
          view.targetCustomSprite.addChild(sprite);
          view.targetCustomSprite.visible = this.scene.targetedIds.includes(token.id);
          view.targetRing.visible = false;
          this.frames.request();
        });
      } else {
        const style = targeting.indicatorStyle === 'custom-image' ? 'default' : targeting.indicatorStyle;
        drawTargetReticle(view.targetRing, side, style, color);
      }
    }
    view.targetCustomSprite.visible = useCustom && view.targetCustomSprite.children.length > 0;
    view.targetRing.visible = !view.targetCustomSprite.visible;
  }

  private updateTokenPips(
    view: TokenView,
    token: Token,
    pips: readonly TargetPipEntry[],
    targeting: TargetingSettings,
    visualSig: string,
  ): void {
    const nextSig = `${visualSig}|${pips.map((p) => `${p.playerId}:${p.color}:${p.imageSha ?? ''}`).join(',')}`;
    if (view.pipsSig === nextSig) return;
    view.pipsSig = nextSig;
    view.targetPips.removeChildren().forEach((child) => {
      child.destroy({ children: true });
    });
    if (pips.length === 0) return;

    const side = tokenSide(token.size);
    const origin = computePipOrigin(side, side, pips.length, targeting);
    const r = targeting.pipSize;
    const step = targeting.pipOffset;
    const borderW = targeting.borderThickness;

    for (let i = 0; i < pips.length; i++) {
      const entry = pips[i];
      if (!entry) continue;
      const cx = origin.x + r + i * step + targeting.pipOffsetX;
      const cy = origin.y + r + targeting.pipOffsetY;
      const pipContainer = new Container();

      if (targeting.portraitPips && entry.imageSha !== null) {
        const baseCircle = new Graphics().circle(cx, cy, r).fill(entry.color);
        pipContainer.addChild(baseCircle);
        const sha = entry.imageSha;
        void this.texture(sha).then((tex) => {
          if (!tex || pipContainer.destroyed || view.pipsSig !== nextSig) return;
          const diameter = r * 2 * targeting.pipImgScale;
          const sprite = new Sprite(tex);
          sprite.anchor.set(0.5);
          sprite.position.set(cx, cy);
          sprite.width = diameter;
          sprite.height = diameter;
          const mask = new Graphics().circle(cx, cy, r).fill(0xffffff);
          sprite.mask = mask;
          pipContainer.addChildAt(mask, 1);
          pipContainer.addChildAt(sprite, 2);
          this.frames.request();
        });
        if (borderW > 0) {
          const border = new Graphics()
            .circle(cx, cy, r)
            .stroke({ width: borderW, color: 0x000000 })
            .circle(cx, cy, r)
            .stroke({ width: Math.max(1, borderW / 2), color: entry.color });
          pipContainer.addChild(border);
        }
      } else {
        const dot = new Graphics()
          .circle(cx, cy, Math.max(4, r * 0.65))
          .fill(entry.color)
          .stroke({ width: Math.max(1, borderW), color: 0x000000 });
        pipContainer.addChild(dot);
      }

      view.targetPips.addChild(pipContainer);
    }
  }

  private cancelDrag(): void {
    const drag = this.drag;
    if (!drag) return;
    this.drag = undefined;
    for (const item of drag.items) {
      const view = this.views.get(item.id);
      if (view) {
        this.showAt(view, item.origin);
      }
    }
    this.updateCursor();
  }

  /** O sistema interrompeu o ponteiro: desfaz qualquer operação em andamento sem aplicar nada. */
  private pointerCancel(): void {
    this.pan = undefined;
    this.rightAction = undefined;
    this.rulerDragging = false;
    this.fogBrush = undefined;
    this.fogRect = undefined;
    this.wallDraft = undefined;
    this.fogPreviewLayer.clear();
    this.cancelDrag();
    this.updateCursor();
  }

  private tokenDown(id: string, e: FederatedPointerEvent): void {
    // Botão do meio sempre faz pan, inclusive sobre tokens.
    if (e.button === 1) {
      e.stopPropagation();
      this.events.onCloseHud();
      this.pan = { from: { x: e.global.x, y: e.global.y }, camera: this.camera };
      return;
    }
    // Em modo régua ou com ferramenta de névoa/paredes ativa, botão esquerdo vai para a ferramenta do palco.
    if (e.button === 0 && (this.rulerMode || this.areaPlacement !== undefined || (this.scene.viewer.role === 'gm' && (this.scene.fogTool !== 'none' || this.activeWallTool() !== 'none')))) {
      return;
    }

    e.stopPropagation();

    // Botão direito em token: arrastar faz pan; clique curto abre HUD; duplo clique direito marca alvo.
    if (e.button === 2) {
      this.rightAction = {
        tokenId: id,
        startScreen: { x: e.global.x, y: e.global.y },
        camera: this.camera,
        panning: false,
      };
      return;
    }

    if (e.button !== 0) return;

    this.events.onCloseHud();

    const token = this.scene.tokens.find((t) => t.id === id);
    const container = this.views.get(id)?.container;
    if (!token || !container) return;
    this.settle([id, ...this.scene.selectedIds]);
    if (this.scene.selectingRouteToken) {
      if (this.scene.canDrag(token)) this.events.onSelect([id]);
      return;
    }

    const targeting = this.scene.targeting ?? DEFAULT_TARGETING_SETTINGS;
    if (
      shouldTargetOnLeftClick({
        mode: targeting.mode,
        isGm: this.scene.viewer.role === 'gm',
        isOwner: this.scene.canDrag(token),
        altHeld: e.altKey,
      })
    ) {
      this.lastLeftClick = undefined;
      if (this.events.onTargetToken) {
        this.events.onTargetToken(id, e.shiftKey);
      } else {
        this.events.onToggleTarget(id);
      }
      return;
    }

    // Duplo clique esquerdo abre a ficha referenciada pelo token.
    const now = performance.now();
    if (!e.shiftKey && this.lastLeftClick && this.lastLeftClick.tokenId === id && now - this.lastLeftClick.time <= DOUBLE_CLICK_MS) {
      this.lastLeftClick = undefined;
      this.events.onSelect([id]);
      this.events.onOpenSheet(id);
      return;
    }
    this.lastLeftClick = { time: now, tokenId: id };

    const alreadySelected = this.scene.selectedIds.includes(id);
    if (!e.shiftKey && !alreadySelected) {
      this.events.onSelect([id]);
    }

    if (this.scene.canDrag(token)) {
      const world = screenToWorld(this.camera, e.global);
      const groupIds = !e.shiftKey && alreadySelected ? this.scene.selectedIds : [id];
      const items: DragItem[] = [];
      for (const gid of groupIds) {
        const t = this.scene.tokens.find((x) => x.id === gid);
        const c = this.views.get(gid)?.container;
        if (t && c && this.scene.canDrag(t)) {
          items.push({ id: gid, origin: { x: c.x, y: c.y }, offset: { x: world.x - c.x, y: world.y - c.y } });
        }
      }
      if (items.length > 0) {
        this.drag = {
          primaryId: id,
          startScreen: { x: e.global.x, y: e.global.y },
          started: false,
          shiftOnDown: e.shiftKey,
          items,
        };
      }
    } else if (e.shiftKey) {
      this.events.onSelect(toggleSelection(this.scene.selectedIds, id, true));
    } else if (alreadySelected && this.scene.selectedIds.length > 1) {
      this.events.onSelect([id]);
    }
  }

  private stageDown(e: FederatedPointerEvent): void {
    if (e.button === 2) {
      this.rightAction = {
        tokenId: null,
        startScreen: { x: e.global.x, y: e.global.y },
        camera: this.camera,
        panning: false,
      };
      return;
    }

    // Botão do meio: mantém comportamento atual (pan da câmera).
    if (e.button === 1) {
      this.events.onCloseHud();
      this.pan = { from: { x: e.global.x, y: e.global.y }, camera: this.camera };
      return;
    }

    if (e.button !== 0) return;

    const map = this.scene.map;
    if(this.areaPlacement?.teleport){
      const at=this.areaPointAt(e);
      const candidate=this.teleportCandidate(at);
      this.areaPreview=at;this.drawTemplates();
      if(candidate.blocked)this.areaPlacement.onBlocked?.(candidate.blocked);
      else this.areaPlacement.onPlace(at);
      return;
    }
    const wallTool = this.activeWallTool();
    if (map && wallTool !== 'none') {
      this.events.onCloseHud();
      const world = screenToWorld(this.camera, e.global);
      const cellX = world.x / WORLD_UNITS_PER_CELL;
      const cellY = world.y / WORLD_UNITS_PER_CELL;
      if (wallTool === 'erase' || wallTool === 'height' || wallTool === 'convert' || wallTool === 'flip') {
        let bestId: string | null = null;
        let bestDist = 0.4;
        for (const w of map.walls) {
          if (w.layer !== 'surface') continue;
          if (wallTool === 'height' && w.kind !== 'wall' && w.kind !== 'terrain_wall') continue;
          if (wallTool === 'flip' && w.kind !== 'one_way') continue;
          const d = pointToSegmentDistance({ x: cellX, y: cellY }, w);
          if (d <= bestDist) {
            bestDist = d;
            bestId = w.id;
          }
        }
        if (bestId !== null) {
          if (wallTool === 'height') this.events.onWallHeight?.(map.id, bestId);
          else if (wallTool === 'convert') this.events.onWallConvert?.(map.id, bestId);
          else if (wallTool === 'flip') this.events.onWallFlip?.(map.id, bestId);
          else this.events.onWallRemove?.(map.id, [bestId]);
        }
        return;
      }
      const surfaceWalls = map.walls.filter((w) => w.layer === 'surface');
      const start = snapWallPoint(cellX, cellY, map.width, map.height, {
        existingWalls: surfaceWalls,
        disableMagnet: e.shiftKey,
      });
      this.wallDraft = {
        mapId: map.id,
        kind: wallTool,
        x1: start.x,
        y1: start.y,
        x2: start.x,
        y2: start.y,
        snap1: start.snapped,
        snap2: start.snapped,
      };
      this.drawWallPreview();
      return;
    }
    if (map && this.scene.viewer.role === 'gm' && this.scene.fogTool !== 'none') {
      this.events.onCloseHud();
      const world = screenToWorld(this.camera, e.global);
      if (this.scene.fogTool === 'brush-cover' || this.scene.fogTool === 'brush-reveal') {
        const mode: FogMode = this.scene.fogTool === 'brush-cover' ? 'cover' : 'reveal';
        const cells = new Map<string, FogCell>();
        const cell = worldToFogCell(world, map);
        if (cell) cells.set(`${cell.x},${cell.y}`, cell);
        this.fogBrush = { mapId: map.id, mode, cells };
        this.drawFogPreview();
        return;
      }
      const mode: FogMode = this.scene.fogTool === 'rect-cover' ? 'cover' : 'reveal';
      const cell = clampFogCell(world, map);
      this.fogRect = { mapId: map.id, mode, from: cell, to: cell };
      this.drawFogPreview();
      return;
    }
    if (this.areaPlacement) {
      if (map) this.areaPlacement.onPlace(this.areaPointAt(e));
      return;
    }
    if (this.rulerMode) {
      if (map) {
        this.events.onCloseHud();
        const world = screenToWorld(this.camera, e.global);
        if (this.onWaypoint) {
          this.onWaypoint(world);
          return;
        }
        const cell = worldToGridCell(world, map);
        if (this.rulerOptions.shape === 'line' && e.shiftKey && this.rulerPoints.length >= 2) {
          this.rulerPoints = [...this.rulerPoints, cell];
        } else {
          this.rulerPoints = [cell, cell];
        }
        this.rulerDragging = true;
        this.renderRuler();
      }
      return;
    }

    const targeting = this.scene.targeting ?? DEFAULT_TARGETING_SETTINGS;
    if (map && e.altKey && targeting.templateTargeting && (this.scene.templateTargets?.length ?? 0) > 0) {
      const world = screenToWorld(this.camera, e.global);
      const gx = world.x / WORLD_UNITS_PER_CELL;
      const gy = world.y / WORLD_UNITS_PER_CELL;
      const cell = { x: Math.floor(gx), y: Math.floor(gy) };
      let best: { shape: AreaShape; targetTokenIds: readonly string[] } | undefined;
      let bestDist = Infinity;
      for (const entry of this.scene.templateTargets ?? []) {
        if (!cellInArea(entry.shape, cell)) continue;
        const anchor = templateAnchor(entry.shape);
        const dist = Math.hypot(anchor.x - gx, anchor.y - gy);
        if (dist < bestDist) {
          bestDist = dist;
          best = entry;
        }
      }
      if (best) {
        this.events.onCloseHud();
        this.events.onTargetTemplate?.([...best.targetTokenIds], e.shiftKey);
        return;
      }
    }

    if (this.scene.onMapPing && (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey) {
      this.scene.onMapPing(screenToWorld(this.camera, e.global));
      return;
    }

    // Clique esquerdo no canvas vazio: fecha HUD e limpa seleção (sem fazer pan).
    this.events.onCloseHud();
    if (!e.shiftKey && this.scene.selectedIds.length > 0) {
      this.events.onSelect([]);
    }
  }

  private pointerMove(e: FederatedPointerEvent): void {
    // Apertar o direito com o esquerdo já apertado não gera `pointerdown` (Pointer Events):
    // chega como `pointermove` com o botão em `buttons`. Cancela a operação em andamento.
    if ((e.buttons & 2) !== 0 && (this.drag || this.rulerDragging || this.fogBrush || this.fogRect || this.wallDraft)) {
      if (this.rulerDragging) this.clearRuler();
      this.pointerCancel();
      return;
    }
    if (this.areaPlacement) {
      this.areaPreview = this.areaPointAt(e);
      this.drawTemplates();
    }
    if (this.wallDraft) {
      const map = this.scene.map;
      if (!map || map.id !== this.wallDraft.mapId) return;
      const world = screenToWorld(this.camera, e.global);
      const surfaceWalls = map.walls.filter((w) => w.layer === 'surface');
      const end = snapWallPoint(world.x / WORLD_UNITS_PER_CELL, world.y / WORLD_UNITS_PER_CELL, map.width, map.height, {
        existingWalls: surfaceWalls,
        disableMagnet: e.shiftKey,
      });
      if (end.x !== this.wallDraft.x2 || end.y !== this.wallDraft.y2 || end.snapped !== this.wallDraft.snap2) {
        this.wallDraft.x2 = end.x;
        this.wallDraft.y2 = end.y;
        this.wallDraft.snap2 = end.snapped;
        this.drawWallPreview();
      }
      return;
    }
    if (this.fogBrush) {
      const map = this.scene.map;
      if (!map || map.id !== this.fogBrush.mapId) return;
      const cell = worldToFogCell(screenToWorld(this.camera, e.global), map);
      if (cell) {
        const key = `${cell.x},${cell.y}`;
        if (!this.fogBrush.cells.has(key)) {
          this.fogBrush.cells.set(key, cell);
          this.drawFogPreview();
        }
      }
      return;
    }
    if (this.fogRect) {
      const map = this.scene.map;
      if (!map || map.id !== this.fogRect.mapId) return;
      const to = clampFogCell(screenToWorld(this.camera, e.global), map);
      if (to.x !== this.fogRect.to.x || to.y !== this.fogRect.to.y) {
        this.fogRect.to = to;
        this.drawFogPreview();
      }
      return;
    }
    if (this.rulerDragging && this.rulerPoints.length >= 2 && this.scene.map) {
      const cell = worldToGridCell(screenToWorld(this.camera, e.global), this.scene.map);
      const last = this.rulerPoints[this.rulerPoints.length - 1];
      if (!last || cell.x !== last.x || cell.y !== last.y) {
        this.rulerPoints = [...this.rulerPoints.slice(0, -1), cell];
        this.renderRuler();
      }
      return;
    }
    if (this.drag) {
      if (!this.drag.started) {
        if (Math.hypot(e.global.x - this.drag.startScreen.x, e.global.y - this.drag.startScreen.y) < DRAG_THRESHOLD_PX) {
          return;
        }
        this.drag.started = true;
        for (const item of this.drag.items) {
          const c = this.views.get(item.id)?.container;
          this.settle([item.id]);
          if (c) {
            c.cursor = 'grabbing';
            this.tokenLayer.addChild(c);
          }
        }
      }
      const world = screenToWorld(this.camera, e.global);
      for (const item of this.drag.items) {
        this.views.get(item.id)?.container.position.set(world.x - item.offset.x, world.y - item.offset.y);
      }
      return;
    }
    if (this.rightAction) {
      const { startScreen, camera } = this.rightAction;
      if (!this.rightAction.panning) {
        if (Math.hypot(e.global.x - startScreen.x, e.global.y - startScreen.y) < DRAG_THRESHOLD_PX) {
          return;
        }
        this.rightAction.panning = true;
        this.events.onCloseHud();
        this.app.canvas.style.cursor = 'grabbing';
      }
      this.setCamera({ ...camera, x: camera.x + e.global.x - startScreen.x, y: camera.y + e.global.y - startScreen.y });
      return;
    }
    if (this.pan) {
      const { from, camera } = this.pan;
      this.setCamera({ ...camera, x: camera.x + e.global.x - from.x, y: camera.y + e.global.y - from.y });
    }
  }

  private pointerUp(e: FederatedPointerEvent): void {
    // O `pointerup` só vem quando o último botão é solto, seja ele qual for.
    this.pan = undefined;
    const action = this.rightAction;
    this.rightAction = undefined;
    if (e.button === 1) return;
    if (e.button === 2) {
      if(this.areaPlacement?.teleport){this.updateCursor();return;}
      if (!action) return;
      if (action.panning) {
        this.updateCursor();
        return;
      }
      if (action.light && this.scene.viewer.role === 'gm' && this.scene.map?.id === action.light.mapId) {
        this.lastRightClick = undefined;
        const light = action.light;
        this.selectLight(light);
        this.events.onOpenLightHud(light, () => {
          if (this.destroyed || this.scene.map?.id !== light.mapId || this.scene.showGmLightIcons === false) return null;
          // Scene updates rebuild badges, so resolve the current one by identity.
          const badge = this.lightOverlayLayer.getChildByLabel(light.kind + ':' + light.id);
          if (!badge) return null;
          const center = worldToScreen(this.camera, badge.position);
          const radius = 14 * this.camera.zoom;
          return { x: center.x - radius, y: center.y, width: 2 * radius };
        });
        return;
      }
      if (action.tokenId !== null) {
        const now = performance.now();
        if (this.lastRightClick && this.lastRightClick.tokenId === action.tokenId && now - this.lastRightClick.time <= DOUBLE_CLICK_MS) {
          this.lastRightClick = undefined;
          this.events.onCloseHud();
          this.events.onToggleTarget(action.tokenId);
          return;
        }
        this.lastRightClick = { time: now, tokenId: action.tokenId };
        const token = this.scene.tokens.find((t) => t.id === action.tokenId);
        if (token) {
          this.events.onOpenHud(token.id, () => {
            const view = this.views.get(token.id);
            if (this.destroyed || !view || !view.container.visible) return null;
            const pos = worldToScreen(this.camera, view.container.position);
            const width = view.body.pivot.x * 2 * this.camera.zoom;
            return { x: pos.x, y: pos.y + width / 2, width };
          });
        }
      } else {
        this.events.onCloseHud();
      }
      return;
    }

    if (e.button !== 0) return;

    this.rulerDragging = false;
    if (this.wallDraft) {
      const draft = this.wallDraft;
      this.wallDraft = undefined;
      this.fogPreviewLayer.clear();
      if (Math.hypot(draft.x2 - draft.x1, draft.y2 - draft.y1) >= 0.1) {
        this.events.onWallAdd?.(draft.mapId, {
          x1: draft.x1,
          y1: draft.y1,
          x2: draft.x2,
          y2: draft.y2,
          kind: draft.kind,
          layer: 'surface',
        });
      }
      return;
    }
    if (this.fogBrush) {
      const { mapId, mode, cells } = this.fogBrush;
      this.fogBrush = undefined;
      this.fogPreviewLayer.clear();
      if (cells.size > 0) this.events.onFogPaint(mapId, mode, [...cells.values()]);
      return;
    }
    if (this.fogRect) {
      const { mapId, mode, from, to } = this.fogRect;
      this.fogRect = undefined;
      this.fogPreviewLayer.clear();
      this.events.onFogRect(mapId, mode, from, to);
      return;
    }
    const drag = this.drag;
    if (!drag) return;
    this.drag = undefined;
    this.updateCursor();

    if (!drag.started) {
      // Foi clique (não arrasto): aplica Shift+seleção ou reduz seleção múltipla ao token clicado.
      if (drag.shiftOnDown) {
        this.events.onSelect(toggleSelection(this.scene.selectedIds, drag.primaryId, true));
      } else if (this.scene.selectedIds.length > 1) {
        this.events.onSelect([drag.primaryId]);
      }
      return;
    }

    const map = this.scene.map;
    if (!map) return;
    const snapToGrid = !e.shiftKey;
    for (const item of drag.items) {
      const view = this.views.get(item.id)?.container;
      const token = this.scene.tokens.find((t) => t.id === item.id);
      if (!view || !token) continue;
      const to = placeToken({ x: view.x, y: view.y }, token.size, map, snapToGrid);
      if (token.mapId === map.id && this.scene.canDrag(token)
        && (to.x !== token.position.x || to.y !== token.position.y) && this.canTraverse(token, to, 'drag')) {
        view.position.set(to.x, to.y);
        this.events.onMove(token.id, to, 'drag');
      } else {
        const pos = this.visualPosition(token);
        view.position.set(pos.x, pos.y);
      }
    }
  }

  private syncFog(): void {
    const map = this.scene.map;
    const fogOptions = {
      ...(this.scene.visionProfiles ? { visionProfiles: this.scene.visionProfiles } : {}),
      ...(this.scene.characters ? { characters: this.scene.characters } : {}),
      ...(this.scene.bakedPropLights ? { bakedPropLights: this.scene.bakedPropLights } : {}),
    };
    const fogViewer = this.scene.fogViewer ?? this.scene.viewer;
    const key = fogSignature(map, this.scene.tokens, fogViewer, fogOptions);
    if (key === this.shownFogKey) return;
    this.shownFogKey = key;
    if (!map) {
      if (this.visionFilter) this.visionFilter.enabled = false;
      if (this.visionMaskSprite) this.visionMaskSprite.visible = false;
      if (this.lightTintSprite) this.lightTintSprite.visible = false;
      this.wallOverlayLayer.removeChildren().forEach((c) => { c.destroy({ children: true }); });
      this.lightOverlayLayer.removeChildren().forEach((c) => { c.destroy({ children: true }); });
      return;
    }

    if (!this.visionMask || !this.lightTintCanvas || !this.visionMaskSprite || !this.lightTintSprite || !this.visionMaskTexture || !this.lightTintTexture) {
      this.visionMask = { width: 0, height: 0, data: new Uint8ClampedArray(0) };
      this.lightTintCanvas = document.createElement('canvas');
      this.lightTintCanvas.width = map.width;
      this.lightTintCanvas.height = map.height;

      this.visionMaskTexture = Texture.EMPTY;
      this.visionMaskSprite = new Sprite(this.visionMaskTexture);
      this.visionMaskSprite.renderable = false;
      this.visionMaskSprite.eventMode = 'none';
      this.fogLayer.addChild(this.visionMaskSprite);

      this.lightTintTexture = new Texture({
        source: new CanvasSource({ resource: this.lightTintCanvas, scaleMode: 'linear' }),
      });
      this.lightTintSprite = new Sprite(this.lightTintTexture);
      this.lightTintSprite.alpha = LIGHT_TINT_LAYER_ALPHA;
      this.lightTintSprite.eventMode = 'none';
      this.lightTintLayer.addChild(this.lightTintSprite);

      this.visionFilter = new VisionLightingFilter(this.visionMaskSprite);
      this.sceneLayer.filters = [this.visionFilter];
    }

    const maskData = this.visionMask.data;
    const { selfUnseenTokenIds } = composeSmooth2dVisionAndLight(
      this.visionMask,
      this.lightTintCanvas,
      map,
      this.scene.tokens,
      fogViewer,
      fogOptions,
    );

    const worldW = map.width * WORLD_UNITS_PER_CELL;
    const worldH = map.height * WORLD_UNITS_PER_CELL;
    if (this.visionMask.data !== maskData || this.visionMaskTexture === Texture.EMPTY) {
      // Tamanho novo: outra textura sobre o buffer novo. O filtro lê a textura do sprite a cada quadro.
      if (this.visionMaskTexture !== Texture.EMPTY) this.visionMaskTexture.destroy(true);
      this.visionMaskTexture = new Texture({
        source: new BufferImageSource({
          resource: this.visionMask.data,
          width: this.visionMask.width,
          height: this.visionMask.height,
          format: 'rgba8unorm',
          alphaMode: 'no-premultiply-alpha',
          scaleMode: 'linear',
        }),
      });
      this.visionMaskSprite.texture = this.visionMaskTexture;
    } else {
      this.visionMaskTexture.source.update();
    }
    this.lightTintTexture.source.update();
    this.visionMaskSprite.visible = true;
    this.visionMaskSprite.width = worldW;
    this.visionMaskSprite.height = worldH;
    this.lightTintSprite.visible = true;
    this.lightTintSprite.width = worldW;
    this.lightTintSprite.height = worldH;
    if (this.visionFilter) this.visionFilter.enabled = true;

    this.syncWallAndDoorOverlays(map);
    this.syncLightOverlays(map, selfUnseenTokenIds);
  }

  private isCellRevealedForPlayer(map: GameMap, cellX: number, cellY: number): boolean {
    const mask = this.visionMask;
    if (!mask || mask.width <= 0 || mask.height <= 0 || map.width <= 0 || map.height <= 0) return true;
    const px = Math.min(mask.width - 1, Math.max(0, Math.floor((cellX / map.width) * mask.width)));
    const py = Math.min(mask.height - 1, Math.max(0, Math.floor((cellY / map.height) * mask.height)));
    const offset = (py * mask.width + px) * 4;
    const bright = mask.data[offset + 1] ?? 0;
    const fogFill = mask.data[offset + 3] ?? 255;
    return bright > 0 || fogFill < 250;
  }

  private drawDashedLine(g: Graphics, x1: number, y1: number, x2: number, y2: number, color: number): void {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    if (len < 1) return;
    const dash = 14;
    const gap = 10;
    let t = 0;
    while (t < len) {
      const next = Math.min(len, t + dash);
      g.moveTo(x1 + (dx * t) / len, y1 + (dy * t) / len).lineTo(x1 + (dx * next) / len, y1 + (dy * next) / len);
      t += dash + gap;
    }
    g.stroke({ width: 6, color, alpha: 0.9 });
  }

  private wallKindColor(kind: WallKind): number {
    switch (kind) {
      case 'door':
        return 0xfb923c;
      case 'secret_door':
        return 0xeab308;
      case 'window':
        return 0x38bdf8;
      case 'terrain_wall':
        return 0xa3e635;
      case 'invisible_wall':
        return 0x22d3ee;
      case 'ethereal_wall':
        return 0xa855f7;
      case 'one_way':
        return 0xf472b6;
      case 'wall':
      default:
        return 0xf59e0b;
    }
  }

  private drawOneWayTick(g: Graphics, x1: number, y1: number, x2: number, y2: number, color: number): void {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    if (len < 1e-3) return;
    // Normal do lado esquerdo (lado transparente de `wallBlocksFromPoint`): (dy/len, -dx/len).
    const nx = dy / len;
    const ny = -dx / len;
    const mx = (x1 + x2) * 0.5;
    const my = (y1 + y2) * 0.5;
    const tipX = mx + nx * 18;
    const tipY = my + ny * 18;
    const ux = dx / len;
    const uy = dy / len;
    g.moveTo(mx, my).lineTo(tipX, tipY);
    g.moveTo(tipX, tipY).lineTo(tipX - nx * 7 - ux * 6, tipY - ny * 7 - uy * 6);
    g.moveTo(tipX, tipY).lineTo(tipX - nx * 7 + ux * 6, tipY - ny * 7 + uy * 6);
    g.stroke({ width: 3.5, color, alpha: 0.92, cap: 'round' });
  }

  private drawWallPreview(): void {
    const g = this.fogPreviewLayer.clear();
    if (!this.wallDraft) return;
    const { kind, x1, y1, x2, y2, snap1, snap2 } = this.wallDraft;
    const color = this.wallKindColor(kind);
    const wx1 = x1 * WORLD_UNITS_PER_CELL;
    const wy1 = y1 * WORLD_UNITS_PER_CELL;
    const wx2 = x2 * WORLD_UNITS_PER_CELL;
    const wy2 = y2 * WORLD_UNITS_PER_CELL;
    g.circle(wx1, wy1, 10).fill({ color, alpha: 0.9 });
    g.circle(wx2, wy2, 10).fill({ color, alpha: 0.9 });
    if (snap1 !== 'none') {
      g.circle(wx1, wy1, 16).stroke({ width: 2.5, color: snap1 === 'endpoint' ? 0x34d399 : 0xf8fafc, alpha: 0.9 });
    }
    if (snap2 !== 'none') {
      g.circle(wx2, wy2, 16).stroke({ width: 2.5, color: snap2 === 'endpoint' ? 0x34d399 : 0xf8fafc, alpha: 0.9 });
    }
    g.moveTo(wx1, wy1).lineTo(wx2, wy2).stroke({ width: 8, color, alpha: 0.9, cap: 'round' });
    if (kind === 'one_way') {
      this.drawOneWayTick(g, wx1, wy1, wx2, wy2, color);
    }
  }

  private isOverlayInteractive(): boolean {
    if (this.rulerMode) return false;
    return !(this.scene.viewer.role === 'gm' && (this.scene.fogTool !== 'none' || this.activeWallTool() !== 'none'));
  }

  private syncWallAndDoorOverlays(map: GameMap): void {
    this.wallOverlayLayer.removeChildren().forEach((c) => { c.destroy({ children: true }); });
    const isGm = (this.scene.fogViewer ?? this.scene.viewer).role === 'gm' && !this.scene.viewer.previewTokenId;
    const surfaceWalls = map.walls.filter((w) => w.layer === 'surface');
    if (surfaceWalls.length === 0) return;

    if (isGm) {
      const g = new Graphics();
      g.eventMode = 'none';
      for (const w of surfaceWalls) {
        const wx1 = w.x1 * WORLD_UNITS_PER_CELL;
        const wy1 = w.y1 * WORLD_UNITS_PER_CELL;
        const wx2 = w.x2 * WORLD_UNITS_PER_CELL;
        const wy2 = w.y2 * WORLD_UNITS_PER_CELL;
        if (wallIsDoor(w) && w.open) {
          this.drawDashedLine(g, wx1, wy1, wx2, wy2, 0x34d399);
          continue;
        }
        const color = this.wallKindColor(w.kind);
        if (w.kind === 'invisible_wall' || w.kind === 'ethereal_wall' || w.kind === 'secret_door') {
          this.drawDashedLine(g, wx1, wy1, wx2, wy2, color);
          continue;
        }
        g.moveTo(wx1, wy1).lineTo(wx2, wy2).stroke({ width: w.kind === 'terrain_wall' ? 5 : 6, color, alpha: 0.85 });
        if (w.kind === 'one_way') {
          this.drawOneWayTick(g, wx1, wy1, wx2, wy2, color);
        }
      }
      this.wallOverlayLayer.addChild(g);
    }

    for (const door of surfaceWalls) {
      if (!wallIsDoor(door)) continue;
      if (!isGm && (door.kind === 'secret_door' && !door.open)) continue;
      if (!isGm && !this.isDoorVisibleToPlayer(map, door)) continue;
      const mx = ((door.x1 + door.x2) * 0.5) * WORLD_UNITS_PER_CELL;
      const my = ((door.y1 + door.y2) * 0.5) * WORLD_UNITS_PER_CELL;
      const badge = new Container();
      badge.position.set(mx, my);
      const isSecret = door.kind === 'secret_door';
      const bg = new Graphics()
        .roundRect(-13, -13, 26, 26, 6)
        .fill({ color: door.open ? 0x123828 : door.locked ? 0x451a1a : isSecret ? 0x422006 : 0x3f230d, alpha: 0.92 })
        .stroke({ width: 2.5, color: door.open ? 0x34d399 : door.locked ? 0xf87171 : isSecret ? 0xeab308 : 0xfb923c });
      const symbol = new Text({
        text: door.open ? '□' : door.locked ? '🔒' : isSecret ? 'S' : '■',
        style: { fill: 0xf8fafc, fontSize: 13, fontFamily: 'system-ui, sans-serif', fontWeight: isSecret ? '700' : '400' },
        resolution: 2,
      });
      symbol.anchor.set(0.5, 0.5);
      badge.addChild(bg, symbol);
      badge.eventMode = 'static';
      badge.cursor = 'pointer';
      badge.on('pointerdown', (e) => {
        if (e.button !== 0 || !this.isOverlayInteractive()) return;
        e.stopPropagation();
        this.events.onDoorToggle?.(map.id, door.id);
      });
      this.wallOverlayLayer.addChild(badge);
    }
  }

  private isDoorVisibleToPlayer(map: GameMap, door: WallSegment): boolean {
    const mx = (door.x1 + door.x2) * 0.5;
    const my = (door.y1 + door.y2) * 0.5;
    return (
      this.isCellRevealedForPlayer(map, mx, my) ||
      this.isCellRevealedForPlayer(map, door.x1, door.y1) ||
      this.isCellRevealedForPlayer(map, door.x2, door.y2)
    );
  }

  private syncLightOverlays(map: GameMap, selfUnseenTokenIds: ReadonlySet<string>): void {
    this.lightOverlayLayer.removeChildren().forEach((c) => { c.destroy({ children: true }); });
    const fogViewer = this.scene.fogViewer ?? this.scene.viewer;
    const isGm = fogViewer.role === 'gm' && !this.scene.viewer.previewTokenId;
    const tokenById = new Map(this.scene.tokens.map((t) => [t.id, t]));

    for (const light of map.lights) {
      if (light.layer !== 'surface') continue;
      if (!isGm && light.ownerId !== fogViewer.playerId) continue;
      let cx: number;
      let cy: number;
      if (light.attach.kind === 'point') {
        const center = offsetLightCenter(light.attach.x, light.attach.y, light.offset, map.width, map.height);
        cx = center.x * WORLD_UNITS_PER_CELL;
        cy = center.y * WORLD_UNITS_PER_CELL;
      } else {
        const holder = tokenById.get(light.attach.tokenId);
        if (!holder || holder.mapId !== map.id) continue;
        const side = tokenSide(holder.size);
        const center = offsetLightCenter((holder.position.x + side / 2) / WORLD_UNITS_PER_CELL,
          (holder.position.y + side / 2) / WORLD_UNITS_PER_CELL, light.offset, map.width, map.height);
        cx = center.x * WORLD_UNITS_PER_CELL + side * 0.35;
        cy = center.y * WORLD_UNITS_PER_CELL - side * 0.35;
      }
      const parsedLightColor = /^#[0-9a-fA-F]{6}$/.test(light.color)
        ? parseInt(light.color.slice(1), 16)
        : 0xffa94d;
      const badge = this.createLightBadge(
        cx,
        cy,
        light.kind === 'darkness' ? '🌑' : '💡',
        light.enabled,
        light.kind === 'darkness' ? 0xa855f7 : parsedLightColor,
        () => {
          this.events.onLightToggle?.(map.id, light.id);
        },
        { kind: 'runtime', id: light.id, mapId: map.id },
      );
      this.lightOverlayLayer.addChild(badge);
    }

    const bakedProps = this.scene.bakedPropLights ?? [];
    for (const prop of bakedProps) {
      if (prop.layer !== 'surface') continue;
      const override = map.propLightOverrides[prop.id];
      if (override === 'removed' && !isGm) continue;
      if (!isGm) {
        const nearControlled = this.scene.tokens.some((t) => {
          if (t.mapId !== map.id || !isViewerObserverToken(t, fogViewer.playerId, this.scene.characters)) return false;
          const side = tokenSide(t.size);
          const tx = (t.position.x + side * 0.5) / WORLD_UNITS_PER_CELL;
          const ty = (t.position.y + side * 0.5) / WORLD_UNITS_PER_CELL;
          return Math.hypot(tx - prop.x, ty - prop.y) <= 2.5 + side / (WORLD_UNITS_PER_CELL * 2);
        });
        if (!nearControlled) continue;
      }
      const active = override === undefined;
      const propColor = map.propLightSettings?.[prop.id]?.color ?? prop.color;
      const parsedPropColor = /^#[0-9a-fA-F]{6}$/.test(propColor)
        ? parseInt(propColor.slice(1), 16)
        : 0xff9442;
      const badge = this.createLightBadge(
        (prop.x + (map.propLightSettings?.[prop.id]?.offset?.x ?? 0)) * WORLD_UNITS_PER_CELL,
        (prop.y + (map.propLightSettings?.[prop.id]?.offset?.y ?? 0)) * WORLD_UNITS_PER_CELL,
        override === 'removed' ? '✕' : prop.key === 'standalone_light' ? '💡' : '🔥',
        active,
        override === 'removed' ? 0x64748b : parsedPropColor,
        () => {
          this.events.onPropLightToggle?.(map.id, prop.id, active ? 'off' : 'on');
        },
        { kind: 'prop', id: prop.id, mapId: map.id },
      );
      this.lightOverlayLayer.addChild(badge);
    }

    for (const tokenId of selfUnseenTokenIds) {
      const token = tokenById.get(tokenId);
      if (!token || token.mapId !== map.id) continue;
      const side = tokenSide(token.size);
      const radius = side / 2;
      const marker = new Container();
      marker.eventMode = 'none';
      marker.position.set(token.position.x, token.position.y);
      const ring = new Graphics()
        .circle(radius, radius, radius * 0.94)
        .stroke({ width: Math.max(4, side * 0.06), color: 0xa78bfa, alpha: 0.95 });
      const name = new Text({
        text: token.name,
        style: { fill: 0xe2e8f0, fontSize: 22, fontFamily: 'system-ui, sans-serif', stroke: { color: 0x0f172a, width: 5 } },
        resolution: 2,
      });
      name.anchor.set(0.5, 0);
      name.position.set(radius, side + 8);
      marker.addChild(ring, name);
      this.lightOverlayLayer.addChild(marker);
    }
  }

  private selectLight(target: LightHudTarget): void {
    this.events.onSelectLight?.(target, () => {
      if (this.destroyed || this.scene.map?.id !== target.mapId || this.scene.showGmLightIcons === false || this.scene.viewer.previewTokenId) return null;
      const badge = this.lightOverlayLayer.getChildByLabel(target.kind + ':' + target.id);
      if (!badge) return null;
      const source = target.kind === 'runtime' ? this.scene.map.lights.find(light => light.id === target.id) : undefined;
      const holderId = source?.attach.kind === 'token' ? source.attach.tokenId : undefined;
      const holder = holderId ? this.scene.tokens.find(token => token.id === holderId) : undefined;
      const corner = holder ? tokenSide(holder.size) * 0.35 : 0;
      const center = worldToScreen(this.camera, { x: badge.x - corner, y: badge.y + corner });
      const unit = WORLD_UNITS_PER_CELL * this.camera.zoom;
      return { ...center, axes: { x: { x: unit, y: 0 }, y: { x: 0, y: unit } } };
    });
  }

  private createLightBadge(
    x: number,
    y: number,
    glyph: string,
    active: boolean,
    accent: number,
    onToggle: () => void,
    target: LightHudTarget,
  ): Container {
    const c = new Container();
    c.label = target.kind + ':' + target.id;
    c.visible = this.scene.viewer.role !== 'gm' || this.scene.showGmLightIcons !== false;
    c.position.set(x, y);
    const bg = new Graphics()
      .circle(0, 0, 14)
      .fill({ color: active ? 0x1e1b2e : 0x0f172a, alpha: active ? 0.92 : 0.72 })
      .stroke({ width: 2, color: active ? accent : 0x475569 });
    const icon = new Text({
      text: glyph,
      style: { fill: active ? 0xf8fafc : 0x94a3b8, fontSize: 13, fontFamily: 'system-ui, sans-serif' },
      resolution: 2,
    });
    icon.anchor.set(0.5, 0.5);
    icon.alpha = active ? 1 : 0.55;
    c.addChild(bg, icon);
    c.eventMode = 'static';
    c.cursor = 'pointer';
    c.on('pointerdown', (e) => {
      if (!this.isOverlayInteractive() || this.areaPlacement) return;
      if (e.button === 2 && this.scene.viewer.role === 'gm') {
        e.stopPropagation();
        this.rightAction = { tokenId: null, light: target, startScreen: { x: e.global.x, y: e.global.y }, camera: this.camera, panning: false };
      } else if (e.button === 0) {
        e.stopPropagation();
        if (this.scene.viewer.role === 'gm' && !e.altKey && this.events.onSelectLight) {
          this.selectLight(target);
        } else {
          this.events.onCloseHud();
          onToggle();
        }
      }
    });
    return c;
  }

  private drawFogPreview(): void {
    const g = this.fogPreviewLayer.clear();
    if (this.fogBrush) {
      const color = this.fogBrush.mode === 'cover' ? 0x6c5ce7 : 0x5fd38d;
      for (const cell of this.fogBrush.cells.values()) {
        g.rect(cell.x * WORLD_UNITS_PER_CELL, cell.y * WORLD_UNITS_PER_CELL, WORLD_UNITS_PER_CELL, WORLD_UNITS_PER_CELL);
      }
      g.fill({ color, alpha: 0.35 }).stroke({ width: 3, color, alpha: 0.9 });
      return;
    }
    if (this.fogRect) {
      const color = this.fogRect.mode === 'cover' ? 0x6c5ce7 : 0x5fd38d;
      const minX = Math.min(this.fogRect.from.x, this.fogRect.to.x);
      const maxX = Math.max(this.fogRect.from.x, this.fogRect.to.x);
      const minY = Math.min(this.fogRect.from.y, this.fogRect.to.y);
      const maxY = Math.max(this.fogRect.from.y, this.fogRect.to.y);
      g.rect(
        minX * WORLD_UNITS_PER_CELL,
        minY * WORLD_UNITS_PER_CELL,
        (maxX - minX + 1) * WORLD_UNITS_PER_CELL,
        (maxY - minY + 1) * WORLD_UNITS_PER_CELL,
      )
        .fill({ color, alpha: 0.3 })
        .stroke({ width: 4, color, alpha: 0.9 });
    }
  }

  private canTraverse(token: Token, to: Point, mode: TokenMoveMode): boolean {
    const { map, viewer, renderedBackground } = this.scene;
    return map !== null && canTraverseMap(map, token, to, viewer.role, mode, renderedBackground?.movementSurface);
  }

  private readonly focusCanvas = (): void => {
    this.frames.request();
    this.app.canvas.focus({ preventScroll: true });
  };

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    const { map, canDrag, tokens, selectedIds, fogTool, keyboardMovementBlocked } = this.scene;
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.isComposing || !map
      || this.drag || this.rulerMode || this.areaPlacement || fogTool !== 'none'
      || this.activeWallTool() !== 'none' || keyboardMovementBlocked) return;
    const direction = mapMoveDirection(event.code);
    if (!direction) return;
    event.preventDefault();
    // Um passo pelo teclado interrompe a sequência de duplo clique.
    this.lastLeftClick = undefined;
    const movable = tokens.filter(token => token.mapId === map.id && selectedIds.includes(token.id)
      && this.views.has(token.id) && canDrag(token));
    if (movable.length === 0) {
      this.events.onCloseHud();
      const stride = WORLD_UNITS_PER_CELL * this.camera.zoom;
      this.setCamera({ ...this.camera, x: this.camera.x - direction.strafe * stride, y: this.camera.y + direction.forward * stride });
      return;
    }
    for (const token of movable) {
      // Azimute zero corresponde à câmera fixa do mapa 2D: norte é para cima.
      const to = stepTokenByCameraDirection(token, map, 0, direction.forward, direction.strafe);
      if ((to.x !== token.position.x || to.y !== token.position.y) && this.canTraverse(token, to, 'walk')) {
        this.events.onMove(token.id, to, 'walk');
      }
    }
  };

  private readonly onContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
  };

  private readonly onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    if ((e.ctrlKey || e.metaKey || e.shiftKey) && this.scene.selectedIds.length > 0) {
      const controllable = this.scene.selectedIds
        .map((id) => this.scene.tokens.find((t) => t.id === id))
        .filter((t): t is Token => t !== undefined && this.scene.canDrag(t));
      if (controllable.length > 0) {
        const fast = e.shiftKey;
        for (const token of controllable) {
          const next = stepRotation(token.rotation, e.deltaY, fast);
          const view = this.views.get(token.id);
          if (view) view.body.rotation = (next * Math.PI) / 180;
          this.frames.request();
          if (next !== token.rotation) this.events.onRotate(token.id, next);
        }
        return;
      }
    }
    this.events.onCloseHud();
    this.setCamera(zoomAt(this.camera, { x: e.offsetX, y: e.offsetY }, Math.exp(-e.deltaY * ZOOM_SPEED)));
  };
}
