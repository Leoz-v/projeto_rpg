import { formatLength } from '../../store/measurements';
import { Container3D, CubeGeometry, CylinderGeometry, FlatMaterial, Material3D, Mesh3D, PlaneGeometry } from '@pixi/3d';
import { Container, Graphics, ImageSource, Sprite, Text, Texture } from 'pixi.js';
import { type Point, type Token, type TokenLook, WORLD_UNITS_PER_CELL } from '../../../../shared/protocol';
import { CombatFx, type FxAnchor } from '../../canvas/combat-fx';
import { type CombatFxEvent, visibleFx } from '../../canvas/combat-fx-events';
import { preciselySeen } from '../../canvas/live-entries';
import { fxAudio } from '../../canvas/fx-sound';
import { prefersReducedMistMotion, TeleportMist } from '../../canvas/teleport-mist';
import { mistStillVisible,type TeleportMistEvent } from '../../canvas/teleport-mist-events';
import { type LightHudTarget, pickLightHudMarker } from '../../components/lighting-hud-helpers';
import type { MapHudEvents } from '../../canvas/map-hud';
import { allowsMapShortcut } from '../../canvas/map-keyboard';
import { stepRotation, toggleSelection, tokenSide } from '../../canvas/geometry';
import { type Health, healthColor, LOST_HP_COLOR } from '../../canvas/health';
import { type Scene } from '../../canvas/MapStage';
import { DEFAULT_TARGETING_SETTINGS, shouldTargetOnLeftClick, type TargetingSettings } from '../../canvas/targeting';
import { artworkSpan, DEFAULT_TOKEN_LOOK, paintTokenArtwork, resolveArtworkKind, SQUARE_CORNER } from '../../canvas/token-frame';
import type { TokenArtworkKind } from '../../canvas/token-artwork';
import { defaultBaseAccent } from '../../canvas/token-base-finish';
import {
  TOKEN_MARKER_PLANE_SCALE, TOKEN_SELECTION_MARKER, type TokenMarkerPart, tokenTargetMarker,
} from '../../canvas/token-indicators';
import { TargetPips } from '../../canvas/target-pips';
import { rulerOrigin } from '../../canvas/ruler-path';
import { TokenGlide } from '../../canvas/token-glide';
import { type HandMotion, grabHand, moveHand, handPose, stepPose, stepTiming } from './tokenMotion3d';
import { fitMarks, MarkTextures, tokenTitle } from '../../canvas/token-marks';
import {
  coveredScreenLabels, fitTokenNameLabel, resolveTokenNameLabel, splitTokenName,
  TOKEN_INITIAL_FONT, TOKEN_MIN_NAME_PX, TOKEN_NAME_FONT, TOKEN_NAME_FONT_SIZE,
} from '../../canvas/token-names';
import { calculateTokenScatterOffsets, type Rect } from '../../canvas/token-scatter';
import { mapMoveDirection } from '../../canvas/token-movement';
import { METERS_PER_FOOT, METERS_PER_HEIGHT_UNIT, TILE_SIZE_METERS } from '../terrain/constants';
import type { TerrainGrid } from '../terrain/terrainGrid';
import {
  checkTokenMovement3d,
  type GroundSurfaceSampler,
  pickGroundSurface,
  sampleGroundSurfaceY,
} from './groundSurface3d';
import type { CameraViewMode, SceneManager } from './sceneManager';
import { FxRenderer3d } from './fxRenderer3d';
import { MiniatureModel, MiniatureSources } from './tokenMiniature';
import { applyVisionMaskToMaterial, visionLighting3dBit } from './visionShader3d';
import { cameraTargetToWorld2d, pieceHeight, pieceLiesFlat, pieceThickness, pickToken3d, plinthHeight, stepTokenByCameraDirection, tokenTo3dFootprint, world3dToTokenCorner } from './tokenGeometry3d';
import { PlinthMaterials, plinthGeometry } from './tokenPlinth';

/**
 * Renderização e interação de tokens (jogadores e NPCs) no mapa 3D:
 * - Modo `top_down`: sprites planos dimensionados pelo tamanho D&D, como no mapa 2D.
 * - Modos `perspective` e `orthographic`: peças com pedestal e volume (nota 0396). O
 *   retrato fica em pé, de frente para a câmera; a arte pronta e os mortos, deitados.
 * - HUD 2D sincronizada (nome, barra de PV e condições), seleção e arrasto com `token.move`.
 */

const COLORS = {
  background: 0x16151a,
  outline: '#14121c',
  active: 0x5fd38d,
  target: 0xff5a5f,
  elevation: 0x6fb6ff,
  label: 0xe8e6ef,
  tempHp: 0x6fb6ff,
};

const HEALTH_BAR_WIDTH = 56;
const HEALTH_BAR_HEIGHT = 7;
const MARK_SIZE = 20;
const TEX_SIZE = 256;
/** O retrato é visto de perto na câmera 3D: textura maior que a dos anéis. */
const ARTWORK_SIZE = 512;
const ARTWORK_UNIT = ARTWORK_SIZE / TEX_SIZE;
const DRAG_THRESHOLD_PX = 5;
const DOUBLE_CLICK_MS = 350;

export interface TokenRenderer3dEvents extends MapHudEvents {
  onSelect: (tokenIds: string[]) => void;
  onMove: (tokenId: string, to: Point, mode: 'drag' | 'walk') => void;
  onRotate: (tokenId: string, rotation: number) => void;
  onOpenSheet: (tokenId: string) => void;
  onToggleTarget: (tokenId: string) => void;
  onTargetToken?: (tokenId: string, shiftKey: boolean) => void;
}

interface Token3dEntry {
  token: Token;
  signature: string;
  root: Container3D;
  piece: Container3D;
  hand: HandMotion | null;
  pendingFrom?: Point;
  /** Grupo rotacionado em torno de Y conforme `token.rotation`. */
  facingGroup: Container3D;
  /** Sprite plano no chão (visível no modo `top_down`, idêntico ao 2D). */
  topDownMesh: Mesh3D;
  topDownMat: FlatMaterial;
  /** Base colorida no chão (visível em `perspective`/`orthographic`). */
  baseMesh: Mesh3D;
  baseMat: FlatMaterial;
  /** Pedestal com o acabamento escolhido em Aparência. */
  plinth: Mesh3D;
  /** Retrato em pé: gira para ficar de frente para a câmera. */
  stand: Container3D;
  socket: Mesh3D;
  standBody: Mesh3D;
  standArt: Mesh3D;
  standMat: FlatMaterial;
  bodyMat: Material3D;
  /** Deitado sobre o pedestal: arte pronta ou morto. */
  flat: boolean;
  /** Miniatura própria, quando já carregou; até lá vale a peça padrão (nota 0397). */
  mini: MiniatureModel | null;
  /** Contorno de seleção, coplanar ao retrato. */
  selection: Mesh3D;
  /** Anel verde do combatente da vez no chão. */
  turnRing: Mesh3D;
  /** Retículo vermelho de alvo, coplanar ao retrato. */
  targetMarker: Mesh3D;
  /** Textura procedural do medalhão (descartada ao atualizar/destruir). */
  medallionTex: Texture;
  /** Quanto a arte passa da área do token (1 = cabe nela). */
  artworkSpan: number;
  /** Textura da base circular (descartada ao atualizar/destruir). */
  baseTex: Texture;
  /** HUD 2D projetada na tela (nome, PV, condições, elevação). */
  hud: Container;
  nameLabel: Text;
  /** Redução do nome para caber na largura do token em unidades do mundo. */
  nameScale: number;
  nameAllowed: boolean;
  /** Quem mais está mirando este token. */
  pips: TargetPips;
  /** Ícones de condições e efeitos, centrados acima do token. */
  marks: Container;
  marksSig: string;
  title: string;
  /** Canto do token no mapa como está desenhado; `null` depois de um arrasto. */
  shown: Point | null;
  elevLabel: Text;
  hpBar: Graphics;
  /** Posição 3D atual (metros), atualizada ao arrastar. */
  worldX: number;
  worldZ: number;
  groundY: number;
  sideMeters: number;
}

/** Carrega uma imagem do `AssetStore` por `<img>` (respeitando CSP). */
function loadTokenImage(sha256: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      resolve(img);
    };
    img.onerror = () => {
      resolve(null);
    };
    img.src = `vtt-asset://${sha256}`;
  });
}

/**
 * Gera a textura do token (retrato emoldurado, iniciais ou arte pronta; notas
 * 0393 e 0394), com marcas de oculto e morto. `span` diz quanto a arte passa da
 * área do token: o plano cresce na mesma proporção, para não cortá-la.
 */
function createMedallionTexture(name: string, fillCss: string, img: HTMLImageElement | null, look: TokenLook, flags: { hidden: boolean; dead: boolean; imprecise?: boolean }): { texture: Texture; span: number; kind: TokenArtworkKind } {
  const kind = img ? resolveArtworkKind(look, img) : 'portrait';
  const span = artworkSpan(kind, look);
  const canvas = document.createElement('canvas');
  canvas.width = ARTWORK_SIZE;
  canvas.height = ARTWORK_SIZE;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const half = ARTWORK_SIZE / 2;
    ctx.translate(half, half);
    ctx.scale(1 / span, 1 / span);
    ctx.translate(-half, -half);
    ctx.save();
    if (flags.hidden) ctx.globalAlpha = 0.5;
    if (flags.dead && kind === 'ready') ctx.filter = 'brightness(0.47)';
    paintTokenArtwork(ctx, ARTWORK_SIZE, { look, kind, image: img, accent: fillCss, ink: flags.hidden ? '#a799ff' : COLORS.outline });
    ctx.filter = 'none';
    if (!img) {
      if (flags.imprecise) {
        ctx.fillStyle = '#e2e8f0';
        ctx.font = `700 ${ARTWORK_SIZE * 0.45}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('?', half, half);
      } else if (!flags.dead) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(half, half, half * 0.89, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(255, 227, 172, 0.8)';
        ctx.lineWidth = ARTWORK_SIZE * 0.022;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(half, half, half * 0.76, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(20, 18, 28, 0.33)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(255, 227, 172, 0.6)';
        ctx.lineWidth = ARTWORK_SIZE * 0.012;
        ctx.stroke();

        ctx.fillStyle = '#ffe3ac';
        for (const direction of [-1, 1]) {
          ctx.beginPath();
          ctx.arc(half * (1 + direction * 0.82), half, ARTWORK_SIZE * 0.027, 0, Math.PI * 2);
          ctx.fill();
        }

        const { mark } = splitTokenName(name);
        ctx.font = `${ARTWORK_SIZE * 0.48}px '${TOKEN_INITIAL_FONT}', Georgia, serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const maxMarkWidth = ARTWORK_SIZE * 0.64;
        const measured = ctx.measureText(mark).width;
        ctx.translate(half, half);
        if (measured > maxMarkWidth && measured > 0) {
          const scale = maxMarkWidth / measured;
          ctx.scale(scale, scale);
        }
        ctx.lineJoin = 'round';
        ctx.lineWidth = ARTWORK_SIZE * 0.035;
        ctx.strokeStyle = COLORS.outline;
        ctx.strokeText(mark, 0, 0);
        ctx.fillStyle = '#fff5df';
        ctx.fillText(mark, 0, 0);
        ctx.restore();
      }
    }
    ctx.restore();

    if (flags.dead) {
      ctx.save();
      if (kind === 'portrait') {
        const shade = half * 0.87;
        ctx.beginPath();
        if (look.shape === 'square') ctx.roundRect(half - shade, half - shade, shade * 2, shade * 2, shade * SQUARE_CORNER);
        else ctx.arc(half, half, shade, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(20, 18, 28, 0.55)';
        ctx.fill();
      }
      const inset = half * 0.45;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(half - inset, half - inset);
      ctx.lineTo(half + inset, half + inset);
      ctx.moveTo(half + inset, half - inset);
      ctx.lineTo(half - inset, half + inset);
      ctx.lineWidth = ARTWORK_UNIT * 28;
      ctx.strokeStyle = COLORS.outline;
      ctx.stroke();
      ctx.lineWidth = ARTWORK_UNIT * 16;
      ctx.strokeStyle = '#ff5555';
      ctx.stroke();
      ctx.restore();
    }
  }
  return { texture: new Texture({ source: new ImageSource({ resource: canvas, autoGenerateMipmaps: true }) }), span, kind };
}

/** Gera uma textura circular para a base ou o turno. */
function createRingTexture(strokeCss: string, lineWidth: number, inlay = false, withFacingArrow = false, square = false): Texture {
  const canvas = document.createElement('canvas');
  canvas.width = TEX_SIZE;
  canvas.height = TEX_SIZE;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const half = TEX_SIZE / 2;
    const r = half - lineWidth;
    ctx.beginPath();
    if (square) ctx.roundRect(lineWidth, lineWidth, r * 2, r * 2, 24);
    else ctx.arc(half, half, r, 0, Math.PI * 2);
    if (inlay) {
      ctx.lineWidth = lineWidth + 7;
      ctx.strokeStyle = '#422617';
      ctx.stroke();
      ctx.lineWidth = lineWidth + 4;
      ctx.strokeStyle = '#dbad6b';
      ctx.stroke();
    }
    ctx.lineWidth = lineWidth;
    ctx.strokeStyle = strokeCss;
    ctx.stroke();

    if (withFacingArrow) {
      const tipY = half - r - 7;
      ctx.beginPath();
      ctx.moveTo(half, tipY);
      ctx.lineTo(half - 17, tipY + 29);
      ctx.lineTo(half, tipY + 23);
      ctx.lineTo(half + 17, tipY + 29);
      ctx.closePath();
      ctx.fillStyle = '#ffe3a6';
      ctx.fill();
      ctx.lineWidth = 4;
      ctx.strokeStyle = COLORS.outline;
      ctx.stroke();
    }
  }
  return new Texture({ source: new ImageSource({ resource: canvas }) });
}

// A mesma geometria do Pixi 2D, em uma textura reutilizada por todos os tokens.
function createMarkerTexture(parts: readonly TokenMarkerPart[]): Texture {
  const canvas = document.createElement('canvas');
  canvas.width = TEX_SIZE;
  canvas.height = TEX_SIZE;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const side = TEX_SIZE / TOKEN_MARKER_PLANE_SCALE;
    const pixel = (point: number): number => TEX_SIZE / 2 + point * side;
    const css = (color: number): string => `#${color.toString(16).padStart(6, '0')}`;
    ctx.lineCap = 'round';
    for (const part of parts) {
      ctx.beginPath();
      if (part.kind === 'circle') {
        ctx.arc(pixel(part.x), pixel(part.y), part.radius * side, 0, Math.PI * 2);
        if (part.fill !== undefined) {
          ctx.fillStyle = css(part.fill);
          ctx.fill();
        }
      } else {
        ctx.moveTo(pixel(part.x), pixel(part.y));
        ctx.lineTo(pixel(part.toX), pixel(part.toY));
      }
      ctx.strokeStyle = css(part.color);
      ctx.lineWidth = part.width * side;
      ctx.stroke();
    }
  }
  return new Texture({ source: new ImageSource({ resource: canvas }) });
}

function drawScreenHealthBar(bar: Graphics, health: Health | null): void {
  bar.clear();
  bar.visible = health !== null;
  if (!health) return;
  const x = -HEALTH_BAR_WIDTH / 2;
  const total = Math.max(health.max, health.current + health.temp);
  bar.roundRect(x - 1, -1, HEALTH_BAR_WIDTH + 2, HEALTH_BAR_HEIGHT + 2, 2).fill(0x14121c);
  bar.rect(x, 0, HEALTH_BAR_WIDTH, HEALTH_BAR_HEIGHT).fill(LOST_HP_COLOR);
  if (health.current > 0) {
    bar.rect(x, 0, (HEALTH_BAR_WIDTH * health.current) / total, HEALTH_BAR_HEIGHT).fill(healthColor(health));
  }
  if (health.temp > 0) {
    bar
      .rect(x + (HEALTH_BAR_WIDTH * health.current) / total, 0, (HEALTH_BAR_WIDTH * health.temp) / total, HEALTH_BAR_HEIGHT)
      .fill(COLORS.tempHp);
  }
}

/** Token artwork is world geometry; interaction rings and the HUD remain ungraded. */
export function createTokenArtworkMaterial(texture: Texture): FlatMaterial {
  return new FlatMaterial({
    baseColorTexture: texture,
    alphaMode: 'blend',
    doubleSided: true,
    extraBits: [visionLighting3dBit],
  });
}

export class TokenRenderer3d {
  private readonly tokensRoot: Container3D;
  private readonly hudContainer: Container;
  private readonly lightMarkers = new Container();
  private lightEntries: { target: LightHudTarget; badge: Container; x: number; z: number; elevation: number; tokenId: string | null }[] = [];
  private readonly planeGeo: PlaneGeometry;
  private readonly plinthGeo = plinthGeometry(false);
  private readonly squarePlinthGeo = plinthGeometry(true);
  private readonly bases = new PlinthMaterials();
  private readonly coinGeo: CylinderGeometry;
  private readonly squareGeo: CubeGeometry;
  private readonly selectionTex: Texture;
  private readonly selectionMat: FlatMaterial;
  private readonly turnRingTex: Texture;
  private readonly turnRingMat: FlatMaterial;
  private readonly targetMarkerTex: Texture;
  private readonly targetMarkerMat: FlatMaterial;
  private readonly entries = new Map<string, Token3dEntry>();
  private visionMask: [Texture, number, number, boolean, boolean] | null = null;
  private scatterOffsets = new Map<string, Point>();
  /** Deslize até a posição que o Host confirmou (nota 0395). */
  private readonly glide = new TokenGlide(prefersReducedMistMotion, stepTiming);
  private readonly markTextures = new MarkTextures();
  private readonly miniatures = new MiniatureSources();
  private glideMapId: string | undefined;
  private hoverTitle = '';
  private readonly pipTextures = new Map<string, Promise<Texture | null>>();
  private readonly imageCache = new Map<string, Promise<HTMLImageElement | null>>();
  private readonly eventAbort = new AbortController();

  private sceneState: Scene = {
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

  private drag: {
    primaryId: string;
    x: number;
    y: number;
    pointer: number;
    started: boolean;
    shiftOnDown: boolean;
    items: { id: string; offsetX: number; offsetZ: number }[];
  } | null = null;
  private downClient: { x: number; y: number; button: number; tokenId: string | null; light?: LightHudTarget | null } | null = null;
  private lastLeftClick: { time: number; tokenId: string } | null = null;
  private lastRightClick: { time: number; tokenId: string } | null = null;
  private interactionEnabled = true;
  private readonly teleportMist=new TeleportMist();
  private readonly fx3d: FxRenderer3d;
  private readonly combatFx: CombatFx;
  /** Heights of the ground under an area, by quarter of a square. */
  private readonly groundHeights = new Map<string, number>();

  /**
   * Plays what can be seen here and returns it. The effects lie over the fog,
   * so an area needs someone in sight inside it.
   */
  playCombatFx(events: readonly CombatFxEvent[]): CombatFxEvent[] {
    if (this.destroyed) return [];
    const { role, previewTokenId } = this.sceneState.viewer;
    const everything = role === 'gm' && !previewTokenId;
    const seen = (id: string) => this.fxAnchor(id) !== undefined;
    const shown = visibleFx(events, seen).filter((event) => event.style !== 'area' || everything || event.witnessIds.some(seen));
    this.combatFx.play(shown);
    return shown;
  }
  /** The token on the screen: its middle, where the portrait stands. */
  private fxAnchor(id: string): FxAnchor | undefined {
    const token = this.sceneState.effectTokens?.find((t) => t.id === id);
    const entry = this.entries.get(id);
    if (!entry || !preciselySeen(token, this.sceneState.viewer.role === 'gm')) return undefined;
    const y = entry.groundY + (this.sceneMgr.viewMode === 'top_down' ? 0.06 : entry.sideMeters * 0.55);
    const center = this.sceneMgr.worldToCanvasPoint({ x: entry.worldX, y, z: entry.worldZ });
    if (!center) return undefined;
    const scale = this.pixelsPerMeter(entry.worldX, y, entry.worldZ, center);
    const metersPerUnit = TILE_SIZE_METERS / WORLD_UNITS_PER_CELL;
    return {
      ...center,
      radius: Math.max(8, (entry.sideMeters / 2) * scale),
      square: Math.max(20, TILE_SIZE_METERS * scale),
      map: {
        x: entry.worldX / metersPerUnit,
        y: entry.worldZ / metersPerUnit,
        radius: (entry.sideMeters / 2) / metersPerUnit,
        groundY: entry.groundY,
        bodyY: y,
      },
    };
  }
  /** Pixels per meter across the view at a point: depth is foreshortened, width is not. */
  private pixelsPerMeter(x: number, y: number, z: number, center: Point): number {
    const right = this.sceneMgr.worldToCanvasPoint({ x: x + 0.5, y, z });
    const down = this.sceneMgr.worldToCanvasPoint({ x, y, z: z + 0.5 });
    if (!right || !down) return 0;
    const a = right.x - center.x, b = right.y - center.y, c = down.x - center.x, d = down.y - center.y;
    // The longer axis of the ellipse a small ground circle becomes.
    const sum = a * a + b * b + c * c + d * d;
    return 2 * Math.sqrt((sum + Math.sqrt(Math.max(0, sum * sum - 4 * (a * d - b * c) ** 2))) / 2);
  }
  private tickCombatFx(): void {
    if (!this.combatFx.playing) { this.groundHeights.clear(); return; }
    this.combatFx.tick(this.sceneState.map?.id, (id) => this.fxAnchor(id), performance.now());
  }

  playTeleportMist(events:readonly TeleportMistEvent[]):TeleportMistEvent[]{
    if(this.destroyed)return [];
    // Um teletransporte não desliza: o token aparece no destino.
    for (const event of events) {
      this.glide.jump(event.tokenId, performance.now());
      const entry = this.entries.get(event.tokenId);
      if (entry) {
        entry.hand = null;
        delete entry.pendingFrom;
        this.showAt(entry, entry.token.position);
      }
    }
    // During a vision preview, only what the chosen token sees.
    const shown=events.filter(event=>this.sceneState.effectTokens?.some(token=>token.id===event.tokenId));
    this.teleportMist.play(shown);
    if(shown.length&&!prefersReducedMistMotion())fxAudio.play({moment:'teleport',element:'arcane'});
    return shown;
  }
  private tickTeleportMist():void{
    this.teleportMist.tick(event=>[event.from,event.to].map(t=>{
      const fp=tokenTo3dFootprint(t,this.grid,this.groundSurface);
      const y=fp.groundY+fp.sideMeters*0.4;
      const center=this.sceneMgr.worldToCanvasPoint({x:fp.centerX,y,z:fp.centerZ});
      if(!center)return null;
      const edges=[
        this.sceneMgr.worldToCanvasPoint({x:fp.centerX+fp.sideMeters*0.65,y,z:fp.centerZ}),
        this.sceneMgr.worldToCanvasPoint({x:fp.centerX,y,z:fp.centerZ+fp.sideMeters*0.65}),
      ];
      const radius=Math.max(12,Math.min(220,Math.max(0,...edges.map(edge=>edge?Math.hypot(edge.x-center.x,edge.y-center.y):0))));
      return {...center,radius};
    }),event=>mistStillVisible(event,this.sceneState.map?.id,this.sceneState.effectTokens??[],this.sceneState.viewer.role==='gm'));
  }
  private teleportPicker: ((destination: Point | null) => void) | undefined;

  setTeleportPicker(picker: ((destination: Point | null) => void) | undefined): void {
    if(this.destroyed||this.sceneMgr.isDestroyed)return;
    this.teleportPicker = picker;
    this.sceneMgr.app.canvas.style.cursor = picker ? 'crosshair' : '';
    this.downClient = null;
    this.syncKeyboardPanMode();
  }
  private lastViewMode: CameraViewMode;
  private destroyed = false;

  constructor(
    private readonly sceneMgr: SceneManager,
    private readonly grid: TerrainGrid,
    private readonly events: TokenRenderer3dEvents,
    private readonly groundSurface?: GroundSurfaceSampler,
  ) {
    this.tokensRoot = new Container3D({ label: 'tokensRoot' });
    this.sceneMgr.worldRoot.addChild(this.tokensRoot);

    const quarterTile = TILE_SIZE_METERS / 4;
    this.fx3d = new FxRenderer3d({
      parent: this.sceneMgr.overlayRoot,
      camera: this.sceneMgr.view.camera,
      sampleGroundY: (wx, wz) => {
        const key = `${String(Math.round(wx / quarterTile))}:${String(Math.round(wz / quarterTile))}`;
        let ground = this.groundHeights.get(key);
        if (ground === undefined) {
          ground = sampleGroundSurfaceY(this.grid, wx, wz, this.groundSurface?.getWalkableSurfaces() ?? []);
          this.groundHeights.set(key, ground);
        }
        return ground;
      },
    });
    this.combatFx = new CombatFx((cue) => { fxAudio.play(cue); }, undefined, this.fx3d);

    this.hudContainer = new Container();
    this.hudContainer.eventMode = 'none';
    this.sceneMgr.hudLayer.addChild(this.hudContainer);
    this.hudContainer.addChild(this.teleportMist.graphics);
    // Over the whole token HUD, which grows with every new token.
    this.sceneMgr.hudLayer.addChild(this.combatFx.labels);
    this.lightMarkers.eventMode = 'none';
    this.hudContainer.addChild(this.lightMarkers);

    this.planeGeo = new PlaneGeometry({ width: 1, height: 1, flipV: true });
    applyVisionMaskToMaterial(this.bases.socket, Texture.WHITE, 1, 1, false, false);
    this.coinGeo = new CylinderGeometry({ radiusTop: 0.478, radiusBottom: 0.478, height: 1, radialSegments: 40 });
    this.squareGeo = new CubeGeometry({ width: 0.95, height: 1, depth: 0.95 });
    this.selectionTex = createMarkerTexture(TOKEN_SELECTION_MARKER);
    this.selectionMat = new FlatMaterial({
      baseColorTexture: this.selectionTex,
      alphaMode: 'blend',
      doubleSided: true,
    });
    this.turnRingTex = createRingTexture('#5fd38d', 16);
    this.turnRingMat = new FlatMaterial({
      baseColorTexture: this.turnRingTex,
      alphaMode: 'blend',
      doubleSided: true,
    });
    this.targetMarkerTex = createMarkerTexture(tokenTargetMarker(COLORS.target));
    this.targetMarkerMat = new FlatMaterial({
      baseColorTexture: this.targetMarkerTex,
      alphaMode: 'blend',
      doubleSided: true,
    });

    this.lastViewMode = this.sceneMgr.viewMode;
    this.attachPointerListeners();
    const fonts: FontFaceSet | undefined = typeof document !== 'undefined' ? document.fonts : undefined;
    if (fonts) {
      void fonts.ready.then(() => {
        if (this.destroyed) return;
        for (const entry of this.entries.values()) {
          if (entry.token.image !== null || entry.token.detectionLevel === 'imprecise') continue;
          const look = entry.token.look ?? DEFAULT_TOKEN_LOOK;
          const fillCss = look.color ?? defaultBaseAccent(entry.token.ownerIds.length > 0);
          const flags = { hidden: entry.token.hidden, dead: this.sceneState.isDead(entry.token), imprecise: false };
          const { texture: nextTex } = createMedallionTexture(entry.token.name, fillCss, null, look, flags);
          const prevTex = entry.medallionTex;
          entry.medallionTex = nextTex;
          entry.topDownMat.textures.baseColor = nextTex;
          entry.standMat.textures.baseColor = nextTex;
          prevTex.destroy(true);
        }
      });
    }
  }

  rulerTokenAt(clientX: number, clientY: number, world: Point): Token | undefined {
    const ray = this.sceneMgr.clientPointToRay(clientX, clientY);
    const tokens = Array.from(this.entries.values(), entry => entry.token);
    const hit = pickToken3d(ray, tokens, this.grid, this.sceneMgr.viewMode, this.groundSurface, this.scatterOffsets, this.tokenHeight);
    return rulerOrigin(world, hit ?? undefined, tokens, this.sceneState.canDrag);
  }

  prepareRoute(id: string, from: Point, points: Point[]) {
    return this.glide.prepareRoute(id, from, points);
  }

  movementSurface() {
    return {
      grid: this.grid,
      walkableSurfaces: this.groundSurface?.getWalkableSurfaces() ?? [],
      blockingObstacles: this.groundSurface?.getBlockingObstacles?.() ?? [],
      propLightByCollider: new Map<string, string>(),
    };
  }

  /** Habilita ou pausa a seleção e o arrasto de tokens (ex.: durante o uso da régua). */
  setInteractionEnabled(enabled: boolean): void {
    this.interactionEnabled = enabled;
    if (!enabled && this.drag) {
      this.cancelDrag();
    }
  }

  /** Encerra o estado de arrasto e devolve a câmera. */
  private endDragMode(): void {
    this.drag = null;
    this.sceneMgr.orbit.enabled = true;
    this.sceneMgr.app.canvas.style.cursor = '';
  }

  private cancelDrag(): void {
    const activeDrag = this.drag;
    if (!activeDrag) return;
    this.endDragMode();
    for (const item of activeDrag.items) {
      this.revert(item.id);
    }
  }

  /** Sincroniza os tokens 3D e a HUD com o estado atual da mesa. */
  setScene(scene: Scene): void {
    if (this.destroyed) return;
    this.sceneState = scene;
    const mapId = scene.map?.id;
    const visible = scene.tokens.filter((t) => t.mapId === mapId);
    const ids = new Set(visible.map((t) => t.id));

    for (const [id, entry] of this.entries) {
      if (ids.has(id)) continue;
      if (this.drag?.items.some((item) => item.id === id)) {
        this.cancelDrag();
      }
      this.disposeEntry(entry);
      this.entries.delete(id);
      this.glide.stop(id);
    }

    const selectedSet = new Set(scene.selectedIds);
    const targetedSet = new Set(scene.targetedIds);
    this.scatterOffsets = calculateTokenScatterOffsets(visible, {
      isDead: scene.isDead,
    });

    // Noutro mapa, o mesmo token aparece direto na posição nova.
    const sameMap = this.glideMapId === mapId;
    this.glideMapId = mapId;
    if (!sameMap) this.glide.clear();
    const now = performance.now();

    for (const token of visible) {
      const dead = scene.isDead(token);
      const signature = [token.name, token.size, token.image ?? '', token.ownerIds.length > 0, token.hidden, dead, token.detectionLevel ?? 'precise', JSON.stringify([token.look, token.miniature])].join('|');
      let entry = this.entries.get(token.id);
      if (entry?.signature !== signature) {
        const shown = entry?.shown ?? null;
        if (entry) this.disposeEntry(entry);
        entry = this.createEntry(token, signature, dead);
        entry.shown = shown;
        this.entries.set(token.id, entry);
      } else {
        entry.token = token;
      }

      entry.selection.visible = selectedSet.has(token.id);
      entry.turnRing.visible = scene.activeId === token.id;
      entry.targetMarker.visible = targetedSet.has(token.id);
      entry.pips.update(tokenSide(token.size), scene.otherTargets?.[token.id] ?? [], scene.targeting ?? DEFAULT_TARGETING_SETTINGS);
      entry.facingGroup.rotation.y = (-token.rotation * Math.PI) / 180;

      const imprecise = token.detectionLevel === 'imprecise';
      entry.nameAllowed = !imprecise;
      const marks = imprecise ? [] : scene.marks(token);
      entry.title = imprecise ? '' : tokenTitle(token.name, marks);
      const marksSig = JSON.stringify(marks);
      if (entry.marksSig !== marksSig) {
        entry.marksSig = marksSig;
        entry.marks.removeChildren().forEach((child) => { child.destroy(); });
        const row = fitMarks(marks, 4);
        row.forEach((mark, i) => {
          const icon = new Sprite(this.markTextures.get(mark));
          icon.setSize(MARK_SIZE, MARK_SIZE);
          icon.position.set((i - row.length / 2) * (MARK_SIZE + 2), -MARK_SIZE);
          entry.marks.addChild(icon);
        });
      }
      entry.marks.visible = marks.length > 0;
      if (!imprecise && token.elevation !== 0) {
        entry.elevLabel.text = token.elevation > 0 ? `↑ ${formatLength(token.elevation)}` : `↓ ${formatLength(Math.abs(token.elevation))}`;
        entry.elevLabel.visible = true;
      } else {
        entry.elevLabel.visible = false;
      }
      drawScreenHealthBar(entry.hpBar, imprecise ? null : scene.health(token));

      const isDragged = this.drag?.started === true && this.drag.items.some((item) => item.id === token.id);
      if (!isDragged) {
        // An unrelated update may still carry the pre-drag position until the Host replies.
        if (sameMap && entry.pendingFrom?.x === token.position.x && entry.pendingFrom.y === token.position.y) continue;
        delete entry.pendingFrom;
        if (!sameMap || entry.shown?.x !== token.position.x || entry.shown.y !== token.position.y) entry.hand = null;
        this.showAt(entry, sameMap && entry.shown ? this.glide.moveTo(token.id, entry.shown, token.position, now) : token.position);
      } else {
        this.glide.stop(token.id);
      }
    }

    this.syncMiniatureShadows();
    this.syncLightMarkers();
    this.applyViewMode(this.sceneMgr.viewMode);
    this.syncKeyboardPanMode();
  }

  private syncLightMarkers(): void {
    this.lightMarkers.removeChildren().forEach((child) => { child.destroy({ children: true }); });
    this.lightEntries = [];
    const { map, viewer, bakedPropLights } = this.sceneState;
    if (!map || viewer.role !== 'gm' || viewer.previewTokenId || this.sceneState.showGmLightIcons === false) return;
    const add = (target: LightHudTarget, x: number, z: number, elevation: number, active: boolean, glyph: string, color: string, tokenId: string | null = null): void => {
      const badge = new Container();
      badge.eventMode = 'none';
      const accent = /^#[0-9a-fA-F]{6}$/.test(color) ? parseInt(color.slice(1), 16) : 0xffa94d;
      const bg = new Graphics().circle(0, 0, 12).fill({ color: 0x1e1b2e, alpha: 0.92 })
        .stroke({ width: 2, color: active ? accent : 0x64748b });
      const label = new Text({ text: glyph, style: { fontSize: 13, fill: 0xf8fafc } });
      label.anchor.set(0.5);
      label.alpha = active ? 1 : 0.55;
      badge.addChild(bg, label);
      badge.visible = false;
      this.lightMarkers.addChild(badge);
      this.lightEntries.push({ target, badge, x, z, elevation, tokenId });
    };
    for (const light of map.lights) {
      if (light.layer !== 'surface') continue;
      const target: LightHudTarget = { kind: 'runtime', id: light.id, mapId: map.id };
      const glyph = light.kind === 'darkness' ? '🌑' : '💡';
      const color = light.kind === 'darkness' ? '#a855f7' : light.color;
      if (light.attach.kind === 'point') {
        add(target, light.attach.x + (light.offset?.x ?? 0), light.attach.y + (light.offset?.y ?? 0), light.elevationFeet + (light.offset?.elevationFeet ?? 0), light.enabled, glyph, color);
      } else if (this.entries.has(light.attach.tokenId)) {
        add(target, light.offset?.x ?? 0, light.offset?.y ?? 0, light.elevationFeet + (light.offset?.elevationFeet ?? 0), light.enabled, glyph, color, light.attach.tokenId);
      }
    }
    for (const prop of bakedPropLights ?? []) {
      if (prop.layer !== 'surface') continue;
      const state = map.propLightOverrides[prop.id];
      const offset = map.propLightSettings?.[prop.id]?.offset;
      add({ kind: 'prop', id: prop.id, mapId: map.id }, prop.x + (offset?.x ?? 0), prop.y + (offset?.y ?? 0), prop.elevationFeet + (offset?.elevationFeet ?? 0),
        state === undefined, state === 'removed' ? '×' : '🔥', map.propLightSettings?.[prop.id]?.color ?? prop.color);
    }
  }

  private projectLightMarkers(): void {
    for (const entry of this.lightEntries) {
      const holder = entry.tokenId === null ? undefined : this.entries.get(entry.tokenId);
      const x = (holder?.worldX ?? 0) + entry.x * TILE_SIZE_METERS;
      const z = (holder?.worldZ ?? 0) + entry.z * TILE_SIZE_METERS;
      const ground = this.grid.sampleHeightAtTileCoord(x / TILE_SIZE_METERS, z / TILE_SIZE_METERS) * METERS_PER_HEIGHT_UNIT;
      const screen = this.sceneMgr.view.worldToScreen({ x, y: ground + entry.elevation * METERS_PER_FOOT, z });
      entry.badge.visible = Boolean(screen);
      if (screen) entry.badge.position.set(screen.x + (holder ? 20 : 0), screen.y - (holder ? 20 : 0));
    }
  }

  private selectLight(target: LightHudTarget): void {
    this.events.onSelectLight?.(target, () => {
      if (this.destroyed || this.sceneState.map?.id !== target.mapId || this.sceneState.showGmLightIcons === false) return null;
      const marker = this.lightEntries.find(entry => entry.target.kind === target.kind && entry.target.id === target.id);
      if (!marker?.badge.visible) return null;
      const holder = marker.tokenId ? this.entries.get(marker.tokenId) : undefined;
      const x = (holder?.worldX ?? 0) + marker.x * TILE_SIZE_METERS;
      const z = (holder?.worldZ ?? 0) + marker.z * TILE_SIZE_METERS;
      const y = this.grid.sampleHeightAtTileCoord(x / TILE_SIZE_METERS, z / TILE_SIZE_METERS) * METERS_PER_HEIGHT_UNIT + marker.elevation * METERS_PER_FOOT;
      const center = this.sceneMgr.view.worldToScreen({ x, y, z });
      if (!center) return null;
      const project = (point: { x: number; y: number; z: number }) => {
        const p = this.sceneMgr.view.worldToScreen(point);
        return p ? { x: p.x - center.x, y: p.y - center.y } : { x: 0, y: 0 };
      };
      return { x: center.x, y: center.y, world: { center: { x, y, z }, project: point => this.sceneMgr.view.worldToScreen(point) ?? null }, axes: {
        x: project({ x: x + TILE_SIZE_METERS, y, z }),
        y: project({ x, y, z: z + TILE_SIZE_METERS }),
        elevationFeet: project({ x, y: y + METERS_PER_FOOT, z }),
      } };
    });
  }

  private pickLightMarker(clientX: number, clientY: number): LightHudTarget | null {
    if (!this.interactionEnabled || this.sceneState.viewer.role !== 'gm' || this.sceneState.showGmLightIcons === false || this.sceneState.fogTool !== 'none') return null;
    const rect = this.sceneMgr.app.canvas.getBoundingClientRect();
    const markers = this.lightEntries.filter((entry) => entry.badge.visible)
      .map((entry) => ({ target: entry.target, x: entry.badge.x, y: entry.badge.y }));
    return pickLightHudMarker(markers, clientX - rect.left, clientY - rect.top);
  }

  setVisionMask(
    texture: Texture,
    worldWidthMeters: number,
    worldLengthMeters: number,
    enabled: boolean,
    isGmOverview: boolean,
  ): void {
    this.visionMask = [texture, worldWidthMeters, worldLengthMeters, enabled, isGmOverview];
    applyVisionMaskToMaterial(this.bases.socket, ...this.visionMask);
    this.fx3d.setVisionMask(texture, worldWidthMeters, worldLengthMeters, enabled, isGmOverview);
    for (const entry of this.entries.values()) this.applyEntryVisionMask(entry);
  }

  private applyEntryVisionMask(entry: Token3dEntry): void {
    const mask: readonly [Texture, number, number, boolean, boolean] =
      this.visionMask ?? [Texture.WHITE, 1, 1, false, false];
    for (const material of [entry.topDownMat, entry.baseMat, entry.standMat, entry.bodyMat, entry.plinth.material, ...(entry.mini?.materials ?? [])]) {
      applyVisionMaskToMaterial(material, ...mask);
    }
  }

  private selectedMovableTokens(): Token[] {
    if (this.teleportPicker) return [];
    const out: Token[] = [];
    for (const id of this.sceneState.selectedIds) {
      const entry = this.entries.get(id);
      if (entry && this.sceneState.canDrag(entry.token)) out.push(entry.token);
    }
    return out;
  }

  private syncKeyboardPanMode(): void {
    // Quando há ao menos um token selecionado que o usuário pode mover, WASD/Setas movem os tokens em vez do mapa.
    this.sceneMgr.setKeyboardPanEnabled(this.selectedMovableTokens().length === 0);
  }

  /** Re-calcula a altura de todos os tokens após carregar ou atualizar modelos de piso 3D. */
  refreshGroundHeights(): void {
    if (this.destroyed) return;
    this.groundHeights.clear();
    for (const entry of this.entries.values()) {
      const isDragged = this.drag?.started === true && this.drag.items.some((item) => item.id === entry.token.id);
      if (isDragged) continue;
      this.showAt(entry, entry.shown ?? entry.token.position);
    }
  }

  /** Desenha o token com o canto em `corner`, na altura do chão desse ponto. */
  private showAt(entry: Token3dEntry, corner: Point): void {
    const token = entry.token;
    const fp = tokenTo3dFootprint({ position: corner, size: token.size, elevation: token.elevation }, this.grid, this.groundSurface, this.scatterOffsets.get(token.id));
    entry.shown = corner;
    this.placeEntry(entry, fp.centerX, fp.groundY, fp.centerZ, fp.sideMeters);
  }

  /** Nome, condições e efeitos do token sob o mouse, como no mapa 2D. */
  private updateHoverTitle(e: PointerEvent): void {
    const canvas = this.sceneMgr.app.canvas;
    let title = '';
    if (e.target === canvas && e.buttons === 0 && this.interactionEnabled) {
      const ray = this.sceneMgr.clientPointToRay(e.clientX, e.clientY);
      const tokens = [...this.entries.values()].map((entry) => entry.token);
      const hit = pickToken3d(ray, tokens, this.grid, this.sceneMgr.viewMode, this.groundSurface, this.scatterOffsets, this.tokenHeight);
      title = hit ? (this.entries.get(hit.id)?.title ?? '') : '';
    }
    if (title === this.hoverTitle) return;
    this.hoverTitle = title;
    if (title) canvas.title = title;
    else canvas.removeAttribute('title');
  }

  private readonly tokenHeight = (tokenId: string): number | undefined => {
    const entry = this.entries.get(tokenId);
    return entry && this.heightOf(entry);
  };

  private tickGlide(now: number): void {
    for (const id of this.glide.ids()) {
      const at = this.glide.at(id, now);
      const entry = this.entries.get(id);
      if (at && entry) this.showAt(entry, at);
    }
  }

  /** O Host recusou o movimento: devolve o token para a posição autoritativa. */
  revert(tokenId: string): void {
    const entry = this.entries.get(tokenId);
    const token = this.sceneState.tokens.find((t) => t.id === tokenId);
    if (!entry || !token) return;
    this.glide.stop(tokenId);
    delete entry.pendingFrom;
    entry.hand = null;
    this.showAt(entry, token.position);
    entry.facingGroup.rotation.y = (-token.rotation * Math.PI) / 180;
  }

  /** Atualiza visibilidade por modo de câmera e projeta rótulos/barras de PV na HUD 2D. */
  tick(): void {
    if (this.destroyed) return;
    const now = performance.now();
    this.tickGlide(now);
    for (const [id, entry] of this.entries) entry.mini?.tick(this.sceneMgr.app.ticker, this.glide.targetOf(id) !== undefined);
    this.projectLightMarkers();
    if(this.teleportMist.graphics.parent===this.hudContainer&&this.hudContainer.children.at(-1)!==this.teleportMist.graphics)this.hudContainer.setChildIndex(this.teleportMist.graphics,this.hudContainer.children.length-1);
    this.tickTeleportMist();
    this.tickCombatFx();
    const mode = this.sceneMgr.viewMode;
    if (mode !== this.lastViewMode) {
      this.lastViewMode = mode;
      this.applyViewMode(mode);
    }

    const isTopDown = mode === 'top_down';
    const az = this.sceneMgr.orbit.azimuthAngle;
    const cosAz = Math.cos(az);
    const sinAz = Math.sin(az);
    const projectedLabels: { id: string; entry: Token3dEntry; body: Rect; label: Rect; cellScreenPx: number }[] = [];
    for (const entry of this.entries.values()) {
      const motion = this.glide.motion(entry.token.id, now);
      const pose = entry.hand ? handPose(entry.sideMeters, entry.hand, now)
        : motion && !isTopDown ? stepPose(entry.sideMeters, motion) : null;
      if (!pose) entry.hand = null;
      const piece = entry.piece;
      piece.position.set(pose?.x ?? 0, isTopDown ? 0 : pose?.y ?? 0, pose?.z ?? 0);
      piece.rotation.set(isTopDown ? 0 : pose?.pitch ?? 0, isTopDown ? 0 : pose?.yaw ?? 0, isTopDown ? 0 : pose?.roll ?? 0);
      const x = entry.worldX + piece.position.x, z = entry.worldZ + piece.position.z;
      const y = entry.groundY + piece.position.y;
      // Na ortográfica todos olham na mesma direção; na perspectiva, cada um para a câmera.
      const camera = this.sceneMgr.view.camera.position;
      const from = mode === 'orthographic' ? this.sceneMgr.orbit.target : { x, z };
      const dx = camera.x - from.x;
      const dz = camera.z - from.z;
      if (!isTopDown && !entry.flat && !entry.mini) {
        entry.stand.rotation.y = Math.atan2(dx, dz);
        entry.selection.rotation.y = entry.targetMarker.rotation.y = entry.stand.rotation.y;
        // As marcas ficam no plano do retrato, um pouco à frente para evitar z-fighting.
        const offset = (pieceThickness(entry.sideMeters) / 2 + 0.025) / (Math.hypot(dx, dz) || 1);
        const markerY = entry.stand.position.y;
        entry.selection.position.set(dx * offset, markerY, dz * offset);
        entry.targetMarker.position.set(dx * offset, markerY, dz * offset);
      }
      const radius = entry.token.look?.shape === 'square' ? 0.64 : 0.5;
      const edge = (entry.sideMeters * radius) / (Math.hypot(dx, dz) || 1);
      const topY = isTopDown ? y + 0.06 : y + this.heightOf(entry) + entry.sideMeters * 0.09;
      const baseScreen = this.sceneMgr.view.worldToScreen({
        // PV e nome na beirada mais próxima da câmera, sem cobrir a arte deitada nem a seta de frente.
        x: x + (isTopDown ? 0 : dx * edge),
        y: y + 0.04,
        z: z + (isTopDown ? entry.sideMeters * 0.54 : dz * edge),
      });
      const topScreen = this.sceneMgr.view.worldToScreen({
        x,
        y: topY,
        z: z - (isTopDown ? entry.sideMeters * 0.54 : 0),
      });

      if (!baseScreen || !topScreen) {
        entry.hud.visible = false;
        continue;
      }
      entry.hud.visible = true;
      entry.hpBar.position.set(baseScreen.x, baseScreen.y + 4);
      const labelY = baseScreen.y + (entry.hpBar.visible ? HEALTH_BAR_HEIGHT + 8 : 4);
      entry.nameLabel.position.set(baseScreen.x, labelY);
      entry.marks.position.set(topScreen.x, topScreen.y - 4);
      entry.elevLabel.position.set(topScreen.x, topScreen.y - (entry.marks.visible ? MARK_SIZE + 6 : 4));

      const centerScreen = this.sceneMgr.view.worldToScreen({ x: entry.worldX, y: entry.groundY + 0.04, z: entry.worldZ });
      const rightScreen = this.sceneMgr.view.worldToScreen({
        x: entry.worldX + cosAz * TILE_SIZE_METERS,
        y: entry.groundY + 0.04,
        z: entry.worldZ - sinAz * TILE_SIZE_METERS,
      });
      const cellScreenPx = centerScreen && rightScreen ? Math.hypot(rightScreen.x - centerScreen.x, rightScreen.y - centerScreen.y) : 0;
      const tokenScreenWidth = (entry.sideMeters / TILE_SIZE_METERS) * cellScreenPx;
      const bodyHeight = Math.max(tokenScreenWidth * 0.5, baseScreen.y - topScreen.y);
      // O quadrado do token na tela: de longe, as bolinhas param de encolher para continuarem visíveis.
      const pipScale = Math.max(0.5, tokenScreenWidth / tokenSide(entry.token.size));
      const pipSide = pipScale * tokenSide(entry.token.size);
      const atBottom = (this.sceneState.targeting ?? DEFAULT_TARGETING_SETTINGS).pipPosition.includes('bottom');
      entry.pips.view.scale.set(pipScale);
      entry.pips.view.position.set(baseScreen.x - pipSide / 2, atBottom ? baseScreen.y - pipSide : topScreen.y);
      const labelHeight = Math.max(TOKEN_MIN_NAME_PX, (TOKEN_NAME_FONT_SIZE * cellScreenPx) / WORLD_UNITS_PER_CELL);
      projectedLabels.push({
        id: entry.token.id,
        entry,
        cellScreenPx,
        body: { x: baseScreen.x - tokenScreenWidth / 2, y: baseScreen.y - bodyHeight, width: tokenScreenWidth, height: bodyHeight },
        label: { x: baseScreen.x - tokenScreenWidth / 2, y: labelY, width: tokenScreenWidth, height: labelHeight },
      });
    }

    const covered = coveredScreenLabels(projectedLabels);
    for (const item of projectedLabels) {
      const important = item.entry.selection.visible || item.entry.turnRing.visible;
      const state = resolveTokenNameLabel({
        allowed: item.entry.nameAllowed,
        important,
        covered: covered.has(item.id),
        cellScreenPx: item.cellScreenPx,
        baseScale: item.entry.nameScale,
      });
      item.entry.nameLabel.visible = state.visible;
      item.entry.nameLabel.scale.set(state.scale);
    }
  }

  /**
   * Converte um ponto de viewport (`clientX`, `clientY`) em coordenadas lógicas 2D
   * do mundo, usando raycast no terreno/superfícies (com fallback no plano `y = 0`).
   */
  /** Ground raycast for teleportation; never falls back to an empty plane. */
  pickTeleportGround(clientX: number, clientY: number): Point | null {
    const ray=this.sceneMgr.clientPointToRay(clientX,clientY);
    const hit=pickGroundSurface(this.grid,ray,this.groundSurface?.getWalkableSurfaces()??[]);
    return hit?cameraTargetToWorld2d(hit.worldX,hit.worldZ):null;
  }

  teleportGroundFeet(x:number,z:number):number{
    return sampleGroundSurfaceY(this.grid,x*TILE_SIZE_METERS,z*TILE_SIZE_METERS,this.groundSurface?.getWalkableSurfaces()??[])/METERS_PER_FOOT;
  }

  projectPin(position: Point): Point | null {
    if (this.destroyed) return null;
    const x = position.x / WORLD_UNITS_PER_CELL * TILE_SIZE_METERS;
    const z = position.y / WORLD_UNITS_PER_CELL * TILE_SIZE_METERS;
    const y = sampleGroundSurfaceY(this.grid, x, z, this.groundSurface?.getWalkableSurfaces() ?? []);
    return this.sceneMgr.view.worldToScreen({ x, y, z }) ?? null;
  }

  clientToWorld2d(clientX: number, clientY: number): Point | null {
    const ray = this.sceneMgr.clientPointToRay(clientX, clientY);
    const surfaces = this.groundSurface?.getWalkableSurfaces() ?? [];
    const hit = pickGroundSurface(this.grid, ray, surfaces);
    if (hit) return cameraTargetToWorld2d(hit.worldX, hit.worldZ);
    if (Math.abs(ray.dirY) > 1e-5) {
      const t = -ray.originY / ray.dirY;
      if (t > 0) {
        return cameraTargetToWorld2d(ray.originX + ray.dirX * t, ray.originZ + ray.dirZ * t);
      }
    }
    return null;
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.eventAbort.abort();
    if (this.drag) {
      this.drag = null;
      this.sceneMgr.orbit.enabled = true;
    }
    this.sceneMgr.setKeyboardPanEnabled(true);
    for (const entry of this.entries.values()) {
      this.disposeEntry(entry);
    }
    this.entries.clear();
    this.sceneMgr.worldRoot.removeChild(this.tokensRoot);
    this.tokensRoot.destroy({ children: true });
    this.combatFx.destroy();
    this.sceneMgr.hudLayer.removeChild(this.hudContainer);
    this.hudContainer.destroy({ children: true });
    this.planeGeo.destroy(true);
    this.plinthGeo.destroy(true);
    this.squarePlinthGeo.destroy(true);
    this.bases.destroy();
    this.coinGeo.destroy(true);
    this.squareGeo.destroy(true);
    this.selectionMat.destroy();
    this.selectionTex.destroy(true);
    this.turnRingMat.destroy();
    this.turnRingTex.destroy(true);
    this.targetMarkerMat.destroy();
    this.targetMarkerTex.destroy(true);
    for (const texture of this.pipTextures.values()) void texture.then((t) => { t?.destroy(true); });
    this.markTextures.destroy();
    this.miniatures.destroy();
  }

  private getImage(sha256: string): Promise<HTMLImageElement | null> {
    let p = this.imageCache.get(sha256);
    if (!p) {
      p = loadTokenImage(sha256);
      this.imageCache.set(sha256, p);
    }
    return p;
  }

  private pipTexture(sha256: string): Promise<Texture | null> {
    let texture = this.pipTextures.get(sha256);
    if (!texture) {
      texture = this.getImage(sha256).then((img) => (img && !this.destroyed ? new Texture({ source: new ImageSource({ resource: img, autoGenerateMipmaps: true }) }) : null));
      this.pipTextures.set(sha256, texture);
    }
    return texture;
  }

  private createEntry(token: Token, signature: string, dead: boolean): Token3dEntry {
    const imprecise = token.detectionLevel === 'imprecise';
    const look = (imprecise ? undefined : token.look) ?? DEFAULT_TOKEN_LOOK;
    const fillCss = imprecise ? '#334155' : look.color ?? defaultBaseAccent(token.ownerIds.length > 0);
    const flags = { hidden: token.hidden, dead: !imprecise && dead, imprecise };
    const { texture: medallionTex } = createMedallionTexture(imprecise ? '?' : token.name, fillCss, null, look, flags);
    const square = look.shape === 'square';
    const baseTex = createRingTexture(token.hidden ? '#a799ff' : fillCss, 10, !token.hidden, !imprecise, square);

    const root = new Container3D({ label: `token_${token.id}` });
    this.tokensRoot.addChild(root);

    const facingGroup = new Container3D({ label: `token_facing_${token.id}` });

    const topDownMat = createTokenArtworkMaterial(medallionTex);
    const topDownMesh = new Mesh3D({
      geometry: this.planeGeo,
      material: topDownMat,
      castShadow: false,
      receiveShadow: false,
      label: `token_topdown_${token.id}`,
    });
    topDownMesh.rotation.set(-Math.PI / 2, 0, 0);

    const baseMat = createTokenArtworkMaterial(baseTex);
    const baseMesh = new Mesh3D({
      geometry: this.planeGeo,
      material: baseMat,
      castShadow: false,
      receiveShadow: false,
      label: `token_base_${token.id}`,
    });
    baseMesh.rotation.set(-Math.PI / 2, 0, 0);

    facingGroup.addChild(baseMesh, topDownMesh);

    const bodyMat = new Material3D({ baseColor: fillCss, roughness: 0.6, metallic: 0.08, extraBits: [visionLighting3dBit] });
    const plinth = new Mesh3D({
      geometry: square ? this.squarePlinthGeo : this.plinthGeo,
      material: this.bases.get(look.baseFinish),
      castShadow: true,
      receiveShadow: true,
      label: `token_plinth_${token.id}`,
    });
    facingGroup.addChild(plinth);

    const stand = new Container3D({ label: `token_stand_${token.id}` });
    const socket = new Mesh3D({
      geometry: this.squarePlinthGeo, material: this.bases.socket, castShadow: false, receiveShadow: true,
      label: `token_socket_${token.id}`,
    });
    socket.visible = !token.hidden;
    const standMat = createTokenArtworkMaterial(medallionTex);
    const standArt = new Mesh3D({
      geometry: this.planeGeo,
      material: standMat,
      castShadow: false,
      receiveShadow: false,
      label: `token_portrait_${token.id}`,
    });
    // Sem sombra: ela giraria com a câmera e taparia a luz que o próprio token carrega.
    const standBody = new Mesh3D({
      geometry: square ? this.squareGeo : this.coinGeo,
      material: bodyMat,
      castShadow: false,
      receiveShadow: false,
      label: `token_coin_${token.id}`,
    });
    standBody.rotation.set(Math.PI / 2, 0, 0);
    // Um token oculto é uma imagem translúcida, sem corpo.
    plinth.visible = !token.hidden;
    standBody.visible = !token.hidden;
    stand.addChild(socket, standBody, standArt);

    const selection = new Mesh3D({
      geometry: this.planeGeo,
      material: this.selectionMat,
      castShadow: false,
      receiveShadow: false,
      label: `token_select_${token.id}`,
    });
    selection.visible = false;

    const turnRing = new Mesh3D({
      geometry: this.planeGeo,
      material: this.turnRingMat,
      castShadow: false,
      receiveShadow: false,
      label: `token_turn_${token.id}`,
    });
    turnRing.rotation.set(-Math.PI / 2, 0, 0);
    turnRing.visible = false;

    const targetMarker = new Mesh3D({
      geometry: this.planeGeo,
      material: this.targetMarkerMat,
      castShadow: false,
      receiveShadow: false,
      label: `token_target_${token.id}`,
    });
    targetMarker.visible = false;

    const piece = new Container3D({ label: `token_piece_${token.id}` });
    root.addChild(turnRing, piece);
    piece.addChild(targetMarker, facingGroup, selection, stand);

    const hud = new Container();
    if (token.hidden) hud.alpha = 0.65;
    const nameLabel = new Text({
      text: token.hidden ? `${token.name} (oculto)` : token.name,
      style: {
        fill: COLORS.label,
        fontSize: TOKEN_NAME_FONT_SIZE,
        fontFamily: TOKEN_NAME_FONT,
        stroke: { color: COLORS.background, width: 6 },
      },
      resolution: 2,
    });
    const nameScale = fitTokenNameLabel(nameLabel, token.name, token.hidden, tokenSide(token.size));
    nameLabel.anchor.set(0.5, 0);
    nameLabel.visible = false;

    const elevLabel = new Text({
      text: '',
      style: {
        fill: COLORS.elevation,
        fontSize: 11,
        fontWeight: '700',
        fontFamily: 'system-ui, sans-serif',
        stroke: { color: COLORS.background, width: 3 },
      },
      resolution: 2,
    });
    elevLabel.anchor.set(0.5, 1);
    elevLabel.visible = false;

    const hpBar = new Graphics();
    hpBar.visible = false;
    const marks = new Container();
    const pips = new TargetPips((sha) => this.pipTexture(sha), () => undefined);
    hud.addChild(hpBar, nameLabel, marks, elevLabel, pips.view);
    this.hudContainer.addChild(hud);

    const entry: Token3dEntry = {
      token,
      signature,
      root,
      piece,
      hand: null,
      facingGroup,
      topDownMesh,
      topDownMat,
      baseMesh,
      baseMat,
      plinth,
      stand,
      socket,
      standBody,
      standArt,
      standMat,
      bodyMat,
      flat: pieceLiesFlat('portrait', flags.dead),
      mini: null,
      selection,
      turnRing,
      targetMarker,
      medallionTex,
      artworkSpan: 1,
      baseTex,
      hud,
      nameLabel,
      nameScale,
      nameAllowed: !imprecise,
      pips,
      marks,
      marksSig: '',
      title: '',
      shown: null,
      elevLabel,
      hpBar,
      worldX: 0,
      worldZ: 0,
      groundY: 0,
      sideMeters: TILE_SIZE_METERS,
    };

    this.applyEntryVisionMask(entry);

    if (!imprecise && token.image !== null) {
      const sha = token.image;
      void this.getImage(sha).then((img) => {
        if (!img || this.destroyed || this.entries.get(token.id) !== entry) return;
        const { texture: nextTex, span, kind } = createMedallionTexture(token.name, fillCss, img, look, flags);
        const prevTex = entry.medallionTex;
        entry.medallionTex = nextTex;
        entry.topDownMat.textures.baseColor = nextTex;
        entry.standMat.textures.baseColor = nextTex;
        prevTex.destroy(true);
        entry.artworkSpan = span;
        entry.flat = pieceLiesFlat(kind, flags.dead);
        this.placeEntry(entry, entry.worldX, entry.groundY, entry.worldZ, entry.sideMeters);
        this.applyViewMode(this.sceneMgr.viewMode);
      });
    }

    if (!imprecise && token.miniature) {
      const { model } = token.miniature;
      void this.miniatures.get(model).then((source) => {
        if (!source || this.destroyed || this.entries.get(token.id) !== entry) return;
        try {
          entry.mini = new MiniatureModel(source, { ghost: token.hidden, still: flags.dead });
        } catch (err: unknown) {
          // Um modelo que a tela não consegue montar deixa a peça padrão no lugar.
          console.warn('Miniatura 3D não montada', err);
          return;
        }
        entry.facingGroup.addChild(entry.mini.root);
        this.applyEntryVisionMask(entry);
        this.placeEntry(entry, entry.worldX, entry.groundY, entry.worldZ, entry.sideMeters);
        this.syncMiniatureShadows();
        this.applyViewMode(this.sceneMgr.viewMode);
      });
    }

    return entry;
  }

  /** Quem carrega uma luz não faz sombra: a miniatura taparia a própria tocha. */
  private syncMiniatureShadows(): void {
    const carriers = new Set((this.sceneState.map?.lights ?? []).flatMap((light) => (light.attach.kind === 'token' ? [light.attach.tokenId] : [])));
    for (const entry of this.entries.values()) entry.mini?.setCastShadow(!entry.token.hidden && !carriers.has(entry.token.id));
  }

  /** Altura da peça acima do chão (metros). */
  private heightOf(entry: Token3dEntry): number {
    return entry.mini ? plinthHeight(entry.sideMeters) + entry.mini.height : pieceHeight(entry.sideMeters, entry.flat);
  }

  private placeEntry(entry: Token3dEntry, worldX: number, groundY: number, worldZ: number, sideMeters: number): void {
    entry.worldX = worldX;
    entry.groundY = groundY;
    entry.worldZ = worldZ;
    entry.sideMeters = sideMeters;

    entry.root.position.set(worldX, groundY, worldZ);

    const artSize = sideMeters * 0.94 * entry.artworkSpan;
    entry.topDownMesh.scale.set(artSize, artSize, 1);
    const thickness = plinthHeight(sideMeters);
    const depth = pieceThickness(sideMeters);
    const isTopDown = this.sceneMgr.viewMode === 'top_down';
    entry.topDownMesh.position.set(0, isTopDown ? 0.05 : thickness + 0.03, 0);

    entry.baseMesh.scale.set(sideMeters * 0.86, sideMeters * 0.86, 1);
    entry.baseMesh.position.set(0, thickness + 0.006, 0);
    entry.plinth.scale.set(sideMeters, thickness, sideMeters);

    // A borda de baixo encaixa um pouco no pedestal.
    entry.stand.position.set(0, thickness * 0.8 + artSize * 0.48, 0);
    entry.socket.position.set(0, thickness - entry.stand.position.y, 0);
    entry.socket.scale.set(sideMeters * 0.49, thickness * 0.48, depth * 2.3);
    entry.standBody.scale.set(artSize, depth, artSize);
    entry.standArt.scale.set(artSize, artSize, 1);
    entry.standArt.position.set(0, 0, depth / 2 + 0.008);
    if (entry.mini && entry.token.miniature) entry.mini.place(entry.token.miniature, sideMeters, thickness, this.sceneState.isDead(entry.token));

    entry.selection.scale.set(sideMeters * TOKEN_MARKER_PLANE_SCALE, sideMeters * TOKEN_MARKER_PLANE_SCALE, 1);

    entry.turnRing.scale.set(sideMeters * 1.31, sideMeters * 1.31, 1);
    entry.turnRing.position.set(0, 0.045, 0);

    entry.targetMarker.scale.set(sideMeters * TOKEN_MARKER_PLANE_SCALE, sideMeters * TOKEN_MARKER_PLANE_SCALE, 1);
  }

  private applyViewMode(mode: CameraViewMode): void {
    const isTopDown = mode === 'top_down';
    for (const entry of this.entries.values()) {
      // Com miniatura, as marcas ficam na base, como numa peça deitada.
      const lying = isTopDown || entry.flat || entry.mini !== null;
      const thickness = plinthHeight(entry.sideMeters);
      entry.topDownMesh.visible = isTopDown || (entry.flat && !entry.mini);
      if (entry.mini) entry.mini.root.visible = !isTopDown;
      entry.topDownMesh.position.set(0, isTopDown ? 0.05 : thickness + 0.03, 0);
      entry.baseMesh.visible = !isTopDown;
      entry.plinth.visible = !isTopDown && !entry.token.hidden;
      entry.stand.visible = !lying;
      for (const marker of [entry.selection, entry.targetMarker]) {
        marker.rotation.set(lying ? -Math.PI / 2 : 0, 0, 0);
      }
      if (lying) {
        const markerY = isTopDown ? 0.055 : thickness + 0.04;
        entry.selection.position.set(0, markerY + 0.005, 0);
        entry.targetMarker.position.set(0, markerY, 0);
      }
    }
  }

  private disposeEntry(entry: Token3dEntry): void {
    if (entry.mini) {
      entry.facingGroup.removeChild(entry.mini.root);
      entry.mini.destroy();
      entry.mini = null;
    }
    this.tokensRoot.removeChild(entry.root);
    entry.root.destroy({ children: true });
    entry.topDownMat.destroy();
    entry.baseMat.destroy();
    entry.standMat.destroy();
    entry.bodyMat.destroy();
    entry.medallionTex.destroy(true);
    entry.baseTex.destroy(true);
    this.hudContainer.removeChild(entry.hud);
    entry.hud.destroy({ children: true });
  }

  private attachPointerListeners(): void {
    const canvas = this.sceneMgr.app.canvas;
    const { signal } = this.eventAbort;

    canvas.addEventListener('contextmenu', (e) => { e.preventDefault(); }, { signal });

    // Roda do mouse com Ctrl/Cmd (devagar) ou Shift (rápido) gira tokens selecionados sem dar zoom.
    canvas.addEventListener(
      'wheel',
      (e) => {
        if (e.ctrlKey || e.metaKey || e.shiftKey) {
          const controllable = this.selectedMovableTokens();
          if (controllable.length > 0) {
            e.stopImmediatePropagation();
            e.preventDefault();
            const fast = e.shiftKey;
            for (const token of controllable) {
              const next = stepRotation(token.rotation, e.deltaY, fast);
              const entry = this.entries.get(token.id);
              if (entry) entry.facingGroup.rotation.y = (-next * Math.PI) / 180;
              if (next !== token.rotation) this.events.onRotate(token.id, next);
            }
            return;
          }
        }
        this.events.onCloseHud();
      },
      { capture: true, passive: false, signal },
    );

    // O EventSystem do PixiJS v8 registra `pointerdown` no canvas e `pointermove` no `document`
    // em fase de captura durante `app.init()`, antes do TokenRenderer3d existir. Escutar em
    // `window` na captura garante execução anterior ao PixiJS/OrbitCamera para que arrastar
    // um token nunca mova o mapa junto.
    window.addEventListener(
      'pointerdown',
      (e) => {
        if (e.target !== canvas || this.drag) return;

        if (this.teleportPicker && e.button === 0) {
          // No fallback to the horizontal plane: require an actual ground hit.
          e.preventDefault();
          e.stopImmediatePropagation();
          canvas.focus({preventScroll:true});
          this.events.onCloseHud();
          this.teleportPicker(this.pickTeleportGround(e.clientX,e.clientY));
          return;
        }

        if (e.button === 1) {
          this.events.onCloseHud();
          return;
        }

        if (e.button === 2) {
          if(this.teleportPicker){this.downClient=null;return;}
          const ray = this.sceneMgr.clientPointToRay(e.clientX, e.clientY);
          const visibleTokens = Array.from(this.entries.values(), (entry) => entry.token);
          const hit = pickToken3d(ray, visibleTokens, this.grid, this.sceneMgr.viewMode, this.groundSurface, this.scatterOffsets, this.tokenHeight);
          const light = this.pickLightMarker(e.clientX, e.clientY);
          this.downClient = { x: e.clientX, y: e.clientY, button: 2, tokenId: hit?.id ?? null, light };
          return;
        }

        if (!this.interactionEnabled || e.button !== 0) return;
        const light = this.pickLightMarker(e.clientX, e.clientY);
        if (light && this.events.onSelectLight && !e.altKey && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
          e.preventDefault();
          e.stopImmediatePropagation();
          this.downClient = null;
          this.selectLight(light);
          return;
        }

        const ray = this.sceneMgr.clientPointToRay(e.clientX, e.clientY);
        const visibleTokens = Array.from(this.entries.values(), (entry) => entry.token);
        const hit = pickToken3d(ray, visibleTokens, this.grid, this.sceneMgr.viewMode, this.groundSurface, this.scatterOffsets, this.tokenHeight);
        if (!hit && this.sceneState.onMapPing && (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey) {
          e.preventDefault();
          e.stopImmediatePropagation();
          this.downClient = null;
          const ground = pickGroundSurface(this.grid, ray, this.groundSurface?.getWalkableSurfaces() ?? []);
          if (ground) this.sceneState.onMapPing(cameraTargetToWorld2d(ground.worldX, ground.worldZ));
          return;
        }
        this.events.onCloseHud();
        this.downClient = { x: e.clientX, y: e.clientY, button: 0, tokenId: hit?.id ?? null };

        if (!hit) return;

        // Bloqueia o PixiJS/OrbitCamera de receber este clique: arrastar o token nunca arrasta o mapa junto.
        e.stopImmediatePropagation();
        e.stopPropagation();
        e.preventDefault();

        const targeting: TargetingSettings = this.sceneState.targeting ?? DEFAULT_TARGETING_SETTINGS;
        if (
          shouldTargetOnLeftClick({
            mode: targeting.mode,
            isGm: this.sceneState.viewer.role === 'gm',
            isOwner: this.sceneState.canDrag(hit),
            altHeld: e.altKey,
          })
        ) {
          this.lastLeftClick = null;
          if (this.events.onTargetToken) {
            this.events.onTargetToken(hit.id, e.shiftKey);
          } else {
            this.events.onToggleTarget(hit.id);
          }
          return;
        }

        // Duplo clique esquerdo abre a ficha referenciada pelo token.
        const now = performance.now();
        if (!e.shiftKey && this.lastLeftClick && this.lastLeftClick.tokenId === hit.id && now - this.lastLeftClick.time <= DOUBLE_CLICK_MS) {
          this.lastLeftClick = null;
          this.events.onSelect([hit.id]);
          this.events.onOpenSheet(hit.id);
          return;
        }
        this.lastLeftClick = { time: now, tokenId: hit.id };

        const alreadySelected = this.sceneState.selectedIds.includes(hit.id);
        if (!e.shiftKey && !alreadySelected) {
          this.events.onSelect([hit.id]);
        }

        if (this.sceneState.canDrag(hit)) {
          const surfaces = this.groundSurface?.getWalkableSurfaces() ?? [];
          const groundHit = pickGroundSurface(this.grid, ray, surfaces);
          const groupIds = !e.shiftKey && alreadySelected ? this.sceneState.selectedIds : [hit.id];
          const items: { id: string; offsetX: number; offsetZ: number }[] = [];
          // O arrasto parte da posição final, não do meio de um deslize.
          for (const id of [hit.id, ...this.sceneState.selectedIds]) {
            const target = this.glide.targetOf(id);
            const gliding = this.entries.get(id);
            this.glide.stop(id);
            if (target && gliding) this.showAt(gliding, target);
          }
          for (const gid of groupIds) {
            const entry = this.entries.get(gid);
            if (entry && this.sceneState.canDrag(entry.token)) {
              const offsetX = groundHit ? entry.worldX - groundHit.worldX : 0;
              const offsetZ = groundHit ? entry.worldZ - groundHit.worldZ : 0;
              items.push({ id: gid, offsetX, offsetZ });
            }
          }
          if (items.length > 0) {
            this.drag = {
              primaryId: hit.id,
              x: e.clientX, y: e.clientY, pointer: e.pointerId,
              started: false,
              shiftOnDown: e.shiftKey,
              items,
            };
            this.sceneMgr.orbit.enabled = false;
          }
        } else if (e.shiftKey) {
          this.events.onSelect(toggleSelection(this.sceneState.selectedIds, hit.id, true));
        } else if (alreadySelected && this.sceneState.selectedIds.length > 1) {
          this.events.onSelect([hit.id]);
        }
      },
      { capture: true, signal },
    );

    const trackDrag = (e: PointerEvent): void => {
      if (!this.drag) return;
      if (!this.drag.started) {
        if (Math.hypot(e.clientX - this.drag.x, e.clientY - this.drag.y) < DRAG_THRESHOLD_PX) {
          return;
        }
        this.drag.started = true;
        this.lastLeftClick = null;
        const now = performance.now();
        for (const item of this.drag.items) {
          this.glide.stop(item.id);
          const entry = this.entries.get(item.id);
          if (entry && !prefersReducedMistMotion()) entry.hand = grabHand(now);
        }
        canvas.style.cursor = 'grabbing';
      }
      const ray = this.sceneMgr.clientPointToRay(e.clientX, e.clientY);
      const surfaces = this.groundSurface?.getWalkableSurfaces() ?? [];
      const groundHit = pickGroundSurface(this.grid, ray, surfaces);
      if (!groundHit) return;
      for (const item of this.drag.items) {
        const entry = this.entries.get(item.id);
        if (!entry) continue;
        const worldX = groundHit.worldX + item.offsetX;
        const worldZ = groundHit.worldZ + item.offsetZ;
        const surfaceY = sampleGroundSurfaceY(this.grid, worldX, worldZ, surfaces);
        const groundY = surfaceY + entry.token.elevation * METERS_PER_FOOT;
        if (entry.hand?.kind === 'hold' && (worldX !== entry.worldX || worldZ !== entry.worldZ)) {
          moveHand(entry.hand, entry.sideMeters, worldX - entry.worldX, worldZ - entry.worldZ, performance.now());
        }
        this.placeEntry(entry, worldX, groundY, worldZ, entry.sideMeters);
      }
    };

    window.addEventListener(
      'pointermove',
      (e) => {
        if (this.downClient?.button === 2 && Math.hypot(e.clientX - this.downClient.x, e.clientY - this.downClient.y) >= DRAG_THRESHOLD_PX) {
          this.events.onCloseHud();
        }
        if (!this.drag) {
          this.updateHoverTitle(e);
          return;
        }
        if (this.drag.pointer !== e.pointerId) return;
        e.stopImmediatePropagation();
        e.stopPropagation();
        // Apertar o direito com o esquerdo já apertado não gera `pointerdown` (Pointer Events):
        // chega como `pointermove` com o botão em `buttons`. Cancela o arrasto.
        if ((e.buttons & 2) !== 0) {
          this.cancelDrag();
          return;
        }
        trackDrag(e);
      },
      { capture: true, signal },
    );

    const endDrag = (e: PointerEvent): void => {
      if (this.drag && this.drag.pointer !== e.pointerId) return;
      const down = this.downClient;
      if (e.button === 2) {
        this.downClient = null;
        if (down?.button === 2 && Math.hypot(e.clientX - down.x, e.clientY - down.y) < DRAG_THRESHOLD_PX) {
          if (down.light && this.sceneState.viewer.role === 'gm' && this.sceneState.map?.id === down.light.mapId) {
            this.lastRightClick = null;
            const light = down.light;
            this.selectLight(light);
            this.events.onOpenLightHud(light, () => {
              if (this.destroyed || this.sceneState.map?.id !== light.mapId) return null;
              const marker = this.lightEntries.find(({ target }) => target.id === light.id && target.kind === light.kind);
              if (!marker?.badge.visible) return null;
              return { x: marker.badge.x - 14, y: marker.badge.y, width: 28 };
            });
          } else if (down.tokenId !== null) {
            const now = performance.now();
            if (this.lastRightClick && this.lastRightClick.tokenId === down.tokenId && now - this.lastRightClick.time <= DOUBLE_CLICK_MS) {
              this.lastRightClick = null;
              this.events.onCloseHud();
              this.events.onToggleTarget(down.tokenId);
              return;
            }
            this.lastRightClick = { time: now, tokenId: down.tokenId };
            const tokenId = down.tokenId;
            this.events.onOpenHud(tokenId, () => {
              const entry = this.entries.get(tokenId);
              if (this.destroyed || !entry?.hud.visible) return null;
              const center = this.sceneMgr.view.worldToScreen({
                x: entry.worldX, z: entry.worldZ,
                y: entry.groundY + (this.sceneMgr.viewMode === 'top_down' ? 0.06 : entry.sideMeters / 2),
              });
              return center ? { x: center.x, y: center.y, width: 0 } : null;
            });
          } else {
            this.events.onCloseHud();
          }
        }
        return;
      }

      if (e.button !== 0) return;

      const activeDrag = this.drag;
      this.downClient = null;

      if (!activeDrag) {
        if (this.interactionEnabled && down?.button === 0 && down.tokenId === null && !e.shiftKey && Math.hypot(e.clientX - down.x, e.clientY - down.y) < DRAG_THRESHOLD_PX) {
          this.events.onSelect([]);
        }
        return;
      }

      trackDrag(e);
      this.endDragMode();

      if (!activeDrag.started) {
        if (activeDrag.shiftOnDown) {
          this.events.onSelect(toggleSelection(this.sceneState.selectedIds, activeDrag.primaryId, true));
        } else if (this.sceneState.selectedIds.length > 1) {
          this.events.onSelect([activeDrag.primaryId]);
        }
        return;
      }

      const map = this.sceneState.map;
      if (!map) return;
      const snapToGrid = !e.shiftKey;
      const now = performance.now();
      // Only GM can ignore height & collision when dragging a token; players can never ignore them.
      const canIgnoreCollision = this.sceneState.viewer.role === 'gm';
      const walkableSurfaces = this.groundSurface?.getWalkableSurfaces() ?? [];
      const blockingObstacles = this.groundSurface?.getBlockingObstacles?.() ?? [];

      for (const item of activeDrag.items) {
        const entry = this.entries.get(item.id);
        if (!entry) continue;
        const to = world3dToTokenCorner(entry.worldX, entry.worldZ, entry.token.size, map, snapToGrid);
        const moved = to.x !== entry.token.position.x || to.y !== entry.token.position.y;
        const scatterOffset = moved ? undefined : this.scatterOffsets.get(entry.token.id);
        const snappedFp = tokenTo3dFootprint(
          { position: to, size: entry.token.size, elevation: entry.token.elevation },
          this.grid,
          this.groundSurface,
          scatterOffset,
        );

        if (!canIgnoreCollision && moved) {
          const fromFp = tokenTo3dFootprint(entry.token, this.grid, this.groundSurface);
          const check = checkTokenMovement3d({
            grid: this.grid,
            fromX: fromFp.centerX,
            fromZ: fromFp.centerZ,
            toX: snappedFp.centerX,
            toZ: snappedFp.centerZ,
            sideMeters: fromFp.sideMeters,
            elevationFeet: entry.token.elevation,
            walkableSurfaces,
            blockingObstacles,
            walls: map.walls,
          });
          if (check.blocked) {
            this.revert(entry.token.id);
            continue;
          }
        }

        if (entry.hand?.kind === 'hold') {
          const held = handPose(entry.sideMeters, entry.hand, now)!;
          entry.hand = {
            ...held, kind: 'drop', start: now,
            x: held.x + entry.worldX - snappedFp.centerX, z: held.z + entry.worldZ - snappedFp.centerZ,
            y: entry.groundY + held.y - snappedFp.groundY,
          };
        }
        this.placeEntry(entry, snappedFp.centerX, snappedFp.groundY, snappedFp.centerZ, snappedFp.sideMeters);
        entry.shown = to;

        if (moved) {
          entry.pendingFrom = entry.token.position;
          this.events.onMove(entry.token.id, to, 'drag');
        }
      }
    };

    window.addEventListener('pointerup', endDrag, { signal });
    // O sistema interrompeu o ponteiro: volta os tokens sem aplicar o movimento.
    window.addEventListener(
      'pointercancel',
      (e) => {
        if (this.drag && this.drag.pointer !== e.pointerId) return;
        this.downClient = null;
        this.cancelDrag();
      },
      { signal },
    );

    window.addEventListener(
      'keydown',
      (e) => {
        if (!allowsMapShortcut(e)) return;
        if (this.teleportPicker || !this.interactionEnabled) return;
        if (this.drag) {
          if (e.code === 'Escape') this.cancelDrag();
          return;
        }
        if (e.code === 'Escape' && this.sceneState.selectedIds.length > 0) {
          this.events.onSelect([]);
          return;
        }
        const direction = mapMoveDirection(e.code);
        if (!direction || e.ctrlKey || e.metaKey || e.altKey) return;
        const tokens = this.selectedMovableTokens();
        const map = this.sceneState.map;
        if (tokens.length === 0 || !map) return;

        e.preventDefault();
        this.lastLeftClick = null;
        const walkableSurfaces = this.groundSurface?.getWalkableSurfaces() ?? [];
        const blockingObstacles = this.groundSurface?.getBlockingObstacles?.() ?? [];
        // Walking with WASD/arrows always respects walls, 3D obstacles, and height limits (even for GM).
        for (const token of tokens) {
          const to = stepTokenByCameraDirection(token, map, this.sceneMgr.orbit.azimuthAngle, direction.forward, direction.strafe);
          if (to.x === token.position.x && to.y === token.position.y) continue;
          const fromFp = tokenTo3dFootprint(token, this.grid, this.groundSurface);
          const toFp = tokenTo3dFootprint({ position: to, size: token.size, elevation: token.elevation }, this.grid, this.groundSurface);
          const check = checkTokenMovement3d({
            grid: this.grid,
            fromX: fromFp.centerX,
            fromZ: fromFp.centerZ,
            toX: toFp.centerX,
            toZ: toFp.centerZ,
            sideMeters: fromFp.sideMeters,
            elevationFeet: token.elevation,
            walkableSurfaces,
            blockingObstacles,
            walls: map.walls,
          });
          if (check.blocked) continue;
          this.events.onMove(token.id, to, 'walk');
        }
      },
      { signal },
    );
  }
}
