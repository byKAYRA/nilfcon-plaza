import * as THREE from 'three';
import {
  VENUES,
  findBestPairsPlan101,
  findBestSeriesPlan101,
  type Okey101TableMeld,
} from '@nilfcon/shared';
import { PBRTextureFactory } from '@/engine/PBRTextureFactory';

export type KahvehaneGameType = 'okey' | 'tavla' | 'pisti' | 'batak';
export type KahvehaneQuickAction =
  | 'start'
  | 'practice'
  | 'sort_series'
  | 'sort_pairs'
  | 'open_series'
  | 'open_pairs'
  | 'layoff'
  | 'roll'
  | 'finish'
  | 'draw_deck';

export type OkeyTileColor = 'red' | 'black' | 'blue' | 'yellow' | 'fake';
export interface OkeyTileData {
  id: string;
  color: OkeyTileColor;
  number: number;
  isFake?: boolean;
}

export interface KahvehaneTableAnchor {
  id: string;
  gameType: KahvehaneGameType;
  tableId: string;
  label: string;
  subtitle: string;
  position: THREE.Vector3;
  seatPosition: THREE.Vector3;
  rotationY: number;
  radius: number;
}

export interface Kahvehane3DCallbacks {
  onGameAction?: (
    gameType: KahvehaneGameType,
    tableId: string,
    payload: Record<string, unknown>
  ) => void;
  onStatusChange?: (status: string) => void;
  onToast?: (message: string) => void;
}

interface OkeyStateSnapshot {
  status?: 'waiting' | 'playing' | 'finished';
  mode?: 'multi' | 'practice';
  phase?: 'waiting' | 'draw' | 'discard' | 'finished';
  turnSeat?: number;
  seatIndex?: number | null;
  isMyTurn?: boolean;
  canDrawDiscard?: boolean;
  prevDiscardTile?: OkeyTileData | null;
  indicator?: OkeyTileData | null;
  okeyDef?: { color: Exclude<OkeyTileColor, 'fake'>; number: number } | null;
  deckCount?: number;
  myHand?: OkeyTileData[];
  tableMelds?: Okey101TableMeld[];
  myOpenedMode?: 'none' | 'series' | 'pairs';
  myOpenedPoints?: number;
  myScore?: number;
  myRoundPenalties?: number;
  mySeriesPoints?: number;
  myCanOpen101?: boolean;
  myPairsCount?: number;
  myCanOpenPairs?: boolean;
  discardPiles?: Record<number, OkeyTileData | null>;
  lastAction?: string;
  winnerName?: string | null;
  seats?: Array<{
    seatIndex: number;
    occupied: boolean;
    name: string | null;
    tileCount?: number;
    isTurn?: boolean;
    score?: number;
    openedMode?: 'none' | 'series' | 'pairs';
    roundPenalties?: number;
    topDiscard?: OkeyTileData | null;
  }>;
}

interface TavlaMoveOption {
  from: number | 'bar';
  to: number | 'off';
  die: number;
  hitsBlot: boolean;
}

interface TavlaStateSnapshot {
  status?: 'waiting' | 'playing' | 'finished';
  mode?: 'pvp' | 'local';
  phase?: 'waiting' | 'roll' | 'move' | 'finished';
  turnColor?: 'white' | 'black';
  myColor?: 'white' | 'black' | null;
  isMyTurn?: boolean;
  board?: {
    points: number[];
    bar: { white: number; black: number };
    off: { white: number; black: number };
  };
  dice?: [number, number] | null;
  remainingMoves?: number[];
  legalMoves?: TavlaMoveOption[];
  rollCount?: number;
  winnerName?: string | null;
  lastAction?: string;
}

type CardSuit = 'spades' | 'hearts' | 'diamonds' | 'clubs';
interface PlayingCardData {
  id: string;
  suit: CardSuit;
  rank: number;
}

interface CardStateSnapshot {
  gameType?: 'pisti' | 'batak';
  status?: 'waiting' | 'playing' | 'finished';
  phase?: 'waiting' | 'bidding' | 'choose_trump' | 'playing' | 'round_end' | 'finished';
  isMyTurn?: boolean;
  seatIndex?: number | null;
  deckCount?: number;
  myHand?: PlayingCardData[];
  legalCardIds?: string[];
  centerCount?: number;
  centerTopCard?: PlayingCardData | null;
  trumpSuit?: CardSuit | null;
  highestBid?: number;
  currentTrick?: Array<{ seatIndex: number; playerName: string; card: PlayingCardData }>;
  lastAction?: string;
  winnerText?: string | null;
  seats?: Array<{
    seatIndex: number;
    occupied: boolean;
    name: string | null;
    cardCount?: number;
    isTurn?: boolean;
  }>;
}

// Editorial Craft Palette
const PALETTE = {
  charcoal: '#14171C',
  slate: '#1C2128',
  ivory: '#F4EFE6',
  brass: '#D4A259',
  pine: '#2D5447',
  crimson: '#C24136',
  walnut: '#4A2F20',
  walnutDark: '#2E1C13',
  blueTile: '#1F567D',
  yellowTile: '#C28B22',
} as const;

const OKEY_SLOT_COUNT = 30; // 2 rows x 15 slots (spacious 101 Okey ıstaka for 21-22 tiles + meld gaps!)
const OKEY_COLS = 15;
const OKEY_COLOR_ORDER: Record<OkeyTileColor, number> = {
  red: 0,
  black: 1,
  blue: 2,
  yellow: 3,
  fake: 4,
};

const SUIT_SYMBOL: Record<CardSuit, string> = {
  spades: '♠',
  hearts: '♥',
  diamonds: '♦',
  clubs: '♣',
};

const SUIT_COLOR: Record<CardSuit, string> = {
  spades: '#14171C',
  clubs: '#14171C',
  hearts: '#C24136',
  diamonds: '#C24136',
};

function rankText(rank: number): string {
  if (rank === 1) return 'A';
  if (rank === 11) return 'J';
  if (rank === 12) return 'Q';
  if (rank === 13) return 'K';
  return String(rank);
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function makeLabelTexture(text: string, bg: string, fg: string, border = PALETTE.brass): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 80;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = bg;
  drawRoundedRect(ctx, 4, 4, 248, 72, 14);
  ctx.fill();
  ctx.strokeStyle = border;
  ctx.lineWidth = 4;
  ctx.stroke();

  ctx.fillStyle = fg;
  ctx.font = 'bold 28px "Georgia", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 128, 42, 232);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeOkeyTileTexture(color: OkeyTileColor, num: number, isOkeyMark = false): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 176;
  const ctx = c.getContext('2d')!;

  // Warm ivory melamine tile face
  const grad = ctx.createLinearGradient(0, 0, 0, 176);
  grad.addColorStop(0, '#FAF6EE');
  grad.addColorStop(1, '#E6DECE');
  ctx.fillStyle = grad;
  drawRoundedRect(ctx, 4, 4, 120, 168, 18);
  ctx.fill();

  ctx.strokeStyle = isOkeyMark ? PALETTE.brass : '#C9BCA6';
  ctx.lineWidth = isOkeyMark ? 7 : 3;
  ctx.stroke();

  if (color === 'fake') {
    ctx.fillStyle = PALETTE.crimson;
    ctx.font = 'bold 54px "Georgia", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('★', 64, 72);
    ctx.fillStyle = PALETTE.charcoal;
    ctx.font = 'bold 20px "Segoe UI", sans-serif';
    ctx.fillText('SAHTE', 64, 124);
  } else {
    const colorMap: Record<Exclude<OkeyTileColor, 'fake'>, string> = {
      red: '#B82D24',
      black: '#181B20',
      blue: '#1E5885',
      yellow: '#C28A1A',
    };
    const ink = colorMap[color];
    ctx.fillStyle = ink;
    ctx.font = 'bold 78px "Georgia", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(num), 64, 74);

    // Classic bottom dot/heart mark
    ctx.beginPath();
    ctx.arc(64, 134, 11, 0, Math.PI * 2);
    ctx.fill();

    if (isOkeyMark) {
      ctx.fillStyle = PALETTE.brass;
      ctx.font = 'bold 18px "Segoe UI", sans-serif';
      ctx.fillText('OKEY', 64, 24);
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makePlayingCardTexture(suit: CardSuit, rank: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 160;
  c.height = 224;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#F7F3EA';
  drawRoundedRect(ctx, 4, 4, 152, 216, 16);
  ctx.fill();
  ctx.strokeStyle = '#B8AD99';
  ctx.lineWidth = 4;
  ctx.stroke();

  const ink = SUIT_COLOR[suit];
  const sym = SUIT_SYMBOL[suit];
  const rt = rankText(rank);

  ctx.fillStyle = ink;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.font = 'bold 34px "Georgia", serif';
  ctx.fillText(rt, 16, 14);
  ctx.font = '28px "Segoe UI", sans-serif';
  ctx.fillText(sym, 18, 50);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 88px "Georgia", serif';
  ctx.fillText(sym, 80, 116);

  ctx.save();
  ctx.translate(160, 224);
  ctx.rotate(Math.PI);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.font = 'bold 30px "Georgia", serif';
  ctx.fillText(rt, 16, 14);
  ctx.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeCardBackTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 160;
  c.height = 224;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = PALETTE.ivory;
  drawRoundedRect(ctx, 4, 4, 152, 216, 16);
  ctx.fill();

  ctx.fillStyle = PALETTE.crimson;
  drawRoundedRect(ctx, 14, 14, 132, 196, 10);
  ctx.fill();

  ctx.strokeStyle = PALETTE.brass;
  ctx.lineWidth = 4;
  drawRoundedRect(ctx, 22, 22, 116, 180, 8);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(244,239,230,0.45)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(80, 52);
  ctx.lineTo(116, 112);
  ctx.lineTo(80, 172);
  ctx.lineTo(44, 112);
  ctx.closePath();
  ctx.stroke();

  ctx.fillStyle = PALETTE.ivory;
  ctx.font = 'bold 26px "Georgia", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('NC', 80, 112);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeDieFaceTexture(value: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = PALETTE.ivory;
  drawRoundedRect(ctx, 4, 4, 120, 120, 22);
  ctx.fill();
  ctx.strokeStyle = '#C9BBA3';
  ctx.lineWidth = 5;
  ctx.stroke();

  const pipMap: Record<number, Array<[number, number]>> = {
    1: [[64, 64]],
    2: [[36, 36], [92, 92]],
    3: [[36, 36], [64, 64], [92, 92]],
    4: [[36, 36], [92, 36], [36, 92], [92, 92]],
    5: [[36, 36], [92, 36], [64, 64], [36, 92], [92, 92]],
    6: [[36, 32], [92, 32], [36, 64], [92, 64], [36, 96], [92, 96]],
  };

  ctx.fillStyle = value === 1 ? PALETTE.crimson : PALETTE.charcoal;
  for (const [px, py] of pipMap[value] ?? []) {
    ctx.beginPath();
    ctx.arc(px, py, 11, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeTavlaBoardTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 768;
  const ctx = c.getContext('2d')!;

  // Rich walnut base with subtle marquetry grain
  ctx.fillStyle = '#B89468';
  ctx.fillRect(0, 0, 1024, 768);

  // Subtle horizontal wood grain
  ctx.strokeStyle = 'rgba(74, 47, 32, 0.14)';
  ctx.lineWidth = 2;
  for (let y = 0; y < 768; y += 6) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(1024, y + Math.sin(y * 0.04) * 3);
    ctx.stroke();
  }

  // Outer brass border & dark center bar
  ctx.strokeStyle = PALETTE.walnutDark;
  ctx.lineWidth = 34;
  ctx.strokeRect(17, 17, 990, 734);
  ctx.strokeStyle = PALETTE.brass;
  ctx.lineWidth = 5;
  ctx.strokeRect(34, 34, 956, 700);

  // Inner playing halves
  const leftStart = 52;
  const rightStart = 540;
  const halfW = 432;
  const colW = halfW / 6;

  // Draw 24 Turkish marquetry triangles
  for (let i = 0; i < 6; i++) {
    // Left half top & bottom
    const lx = leftStart + i * colW;
    // Top triangles (points 12..17)
    ctx.fillStyle = i % 2 === 0 ? PALETTE.pine : PALETTE.crimson;
    ctx.beginPath();
    ctx.moveTo(lx, 36);
    ctx.lineTo(lx + colW, 36);
    ctx.lineTo(lx + colW * 0.5, 320);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = PALETTE.ivory;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Bottom triangles (points 11..6)
    ctx.fillStyle = i % 2 === 0 ? PALETTE.crimson : PALETTE.pine;
    ctx.beginPath();
    ctx.moveTo(lx, 732);
    ctx.lineTo(lx + colW, 732);
    ctx.lineTo(lx + colW * 0.5, 448);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Right half
    const rx = rightStart + i * colW;
    // Top triangles (points 18..23)
    ctx.fillStyle = i % 2 === 0 ? PALETTE.pine : PALETTE.crimson;
    ctx.beginPath();
    ctx.moveTo(rx, 36);
    ctx.lineTo(rx + colW, 36);
    ctx.lineTo(rx + colW * 0.5, 320);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Bottom triangles (points 5..0)
    ctx.fillStyle = i % 2 === 0 ? PALETTE.crimson : PALETTE.pine;
    ctx.beginPath();
    ctx.moveTo(rx, 732);
    ctx.lineTo(rx + colW, 732);
    ctx.lineTo(rx + colW * 0.5, 448);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  // Center folding spine bar with brass hinges
  ctx.fillStyle = PALETTE.walnutDark;
  ctx.fillRect(484, 0, 56, 768);
  ctx.fillStyle = PALETTE.brass;
  ctx.fillRect(510, 0, 4, 768);
  ctx.fillRect(496, 132, 32, 16);
  ctx.fillRect(496, 620, 32, 16);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function makeTeaGlass(geoGroup: THREE.Group, matGlass: THREE.Material, matTea: THREE.Material, matSaucer: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  const saucer = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.052, 0.012, 12), matSaucer);
  saucer.position.y = 0.006;
  g.add(saucer);
  const lower = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.031, 0.048, 10), matTea);
  lower.position.y = 0.036;
  g.add(lower);
  const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.024, 0.048, 10), matGlass);
  upper.position.y = 0.084;
  g.add(upper);
  geoGroup.add(g);
  return g;
}

function makeChair(woodMat: THREE.Material, cushionMat: THREE.Material): THREE.Group {
  const chair = new THREE.Group();
  const seat = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.055, 0.46), cushionMat);
  seat.position.y = 0.46;
  seat.castShadow = true;
  seat.receiveShadow = true;
  chair.add(seat);

  const frame = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.04, 0.5), woodMat);
  frame.position.y = 0.42;
  chair.add(frame);

  const legGeo = new THREE.CylinderGeometry(0.024, 0.02, 0.42, 6);
  for (const lx of [-0.2, 0.2]) {
    for (const lz of [-0.2, 0.2]) {
      const leg = new THREE.Mesh(legGeo, woodMat);
      leg.position.set(lx, 0.21, lz);
      leg.castShadow = true;
      chair.add(leg);
    }
  }
  const backPostGeo = new THREE.BoxGeometry(0.045, 0.52, 0.045);
  for (const bx of [-0.2, 0.2]) {
    const bp = new THREE.Mesh(backPostGeo, woodMat);
    bp.position.set(bx, 0.68, -0.22);
    bp.castShadow = true;
    chair.add(bp);
  }
  const backRail = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.22, 0.04), woodMat);
  backRail.position.set(0, 0.84, -0.22);
  backRail.castShadow = true;
  chair.add(backRail);
  return chair;
}

interface HitTarget {
  mesh: THREE.Object3D;
  kind:
    | 'okey_tile'
    | 'okey_slot'
    | 'okey_deck'
    | 'okey_prev_discard'
    | 'okey_discard_zone'
    | 'okey_btn'
    | 'okey_meld'
    | 'tavla_point'
    | 'tavla_bar'
    | 'tavla_off'
    | 'tavla_dice'
    | 'card_hand'
    | 'card_start_btn';
  index?: number;
  tileId?: string;
  meldId?: string;
  cardId?: string;
  action?: string;
}

export class Kahvehane3DManager {
  public readonly group = new THREE.Group();

  private readonly scene: THREE.Scene;
  private readonly callbacks: Kahvehane3DCallbacks;
  private readonly anchors: KahvehaneTableAnchor[] = [];
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointerVec = new THREE.Vector2();

  // Resource tracking for clean dispose()
  private readonly okeyTexCache = new Map<string, THREE.CanvasTexture>();
  private readonly cardTexCache = new Map<string, THREE.CanvasTexture>();
  private readonly diceFaceMats: THREE.MeshStandardMaterial[] = [];
  private readonly extraTextures: THREE.Texture[] = [];
  private readonly sharedGeos: THREE.BufferGeometry[] = [];
  private readonly sharedMats: THREE.Material[] = [];

  // Root table groups
  private readonly okeyGroup = new THREE.Group();
  private readonly tavlaGroup = new THREE.Group();
  private readonly cardGroup = new THREE.Group();

  // Dynamic gameplay groups
  private readonly okeyRackTilesGroup = new THREE.Group();
  private readonly okeyCenterGroup = new THREE.Group();
  private readonly okeySlotHighlights: THREE.Mesh[] = [];
  private readonly tavlaCheckersGroup = new THREE.Group();
  private readonly tavlaHighlightsGroup = new THREE.Group();
  private readonly tavlaDiceMeshes: [THREE.Mesh, THREE.Mesh] | null = null;
  private readonly cardHandGroup = new THREE.Group();
  private readonly cardCenterGroup = new THREE.Group();

  // Hit-testing registry per table
  private okeyHits: HitTarget[] = [];
  private tavlaHits: HitTarget[] = [];
  private cardHits: HitTarget[] = [];

  // Shared materials
  private readonly walnutMat: THREE.MeshStandardMaterial;
  private readonly walnutDarkMat: THREE.MeshStandardMaterial;
  private readonly feltMat: THREE.MeshStandardMaterial;
  private readonly brassMat: THREE.MeshStandardMaterial;
  private readonly ivoryMat: THREE.MeshStandardMaterial;
  private readonly crimsonMat: THREE.MeshStandardMaterial;
  private readonly charcoalMat: THREE.MeshStandardMaterial;
  private readonly cardBackMat: THREE.MeshStandardMaterial;
  private readonly tileSideMat: THREE.MeshStandardMaterial;
  private readonly highlightMat: THREE.MeshBasicMaterial;
  private readonly selectedMat: THREE.MeshBasicMaterial;
  private readonly invisibleHitMat: THREE.MeshBasicMaterial;
  private readonly padDimMat: THREE.MeshBasicMaterial;
  private readonly discardZoneMat: THREE.MeshStandardMaterial;
  private readonly discardRimMat: THREE.MeshStandardMaterial;
  private readonly deckRimMat: THREE.MeshStandardMaterial;
  private readonly prevRimMat: THREE.MeshStandardMaterial;
  private readonly cardStartMat: THREE.MeshStandardMaterial;

  // Dynamic interactive glow/ghost handles
  private okeyDragGhost: THREE.Mesh | null = null;
  private okeyDeckRimMesh: THREE.Mesh | null = null;
  private okeyPrevRimMesh: THREE.Mesh | null = null;
  private okeyDiscardRimMesh: THREE.Mesh | null = null;
  private okeyHoverKind: 'okey_deck' | 'okey_prev_discard' | 'okey_discard_zone' | null = null;
  private cardStartBtnGroup: THREE.Group | null = null;
  private cardStatusPlaneMat: THREE.MeshStandardMaterial | null = null;
  private cardStatusTex: THREE.CanvasTexture | null = null;
  private cardStatusKey = '';
  private cardHandMeshes = new Map<string, { mesh: THREE.Mesh; baseY: number }>();
  private okeyDeckLabelMat: THREE.MeshStandardMaterial | null = null;
  private okeyDeckLabelTex: THREE.CanvasTexture | null = null;
  private okeyDeckLabelKey = '';
  private okeyPrevLabelTex: THREE.CanvasTexture | null = null;
  private okeyDiscardLabelTex: THREE.CanvasTexture | null = null;
  private okeyIndLabelTex: THREE.CanvasTexture | null = null;
  private readonly okeyPrevLabelMat: THREE.MeshStandardMaterial;
  private readonly okeyDiscardLabelMat: THREE.MeshStandardMaterial;
  private readonly okeyIndLabelMat: THREE.MeshStandardMaterial;

  // Reusable geometries
  private readonly okeyTileGeo: THREE.BoxGeometry;
  private readonly okeyCenterTileGeo: THREE.BoxGeometry;
  private readonly checkerGeo: THREE.CylinderGeometry;
  private readonly cardGeo: THREE.BoxGeometry;
  private readonly cardHitGeo: THREE.BoxGeometry;
  private readonly okeyRackPlane = new THREE.Plane();
  private readonly dragHitPoint = new THREE.Vector3();

  // Session & state
  private activeGame: KahvehaneGameType | null = null;
  private activeTableId: string | null = null;
  private statusText = '';
  private okeyState: OkeyStateSnapshot | null = null;
  private tavlaState: TavlaStateSnapshot | null = null;
  private cardState: CardStateSnapshot | null = null;

  // Okey 28-slot rack arrangement (local client state preserving player's custom sort)
  private okeyRack: (OkeyTileData | null)[] = new Array<OkeyTileData | null>(OKEY_SLOT_COUNT).fill(null);
  private okeySelectedSlot: number | null = null;
  private okeyDragSlot: number | null = null;
  private okeyDragMoved = false;
  private okeyDragStartNdc = new THREE.Vector2();
  private okeyLastClickSlot: number | null = null;
  private okeyLastClickTimeMs = 0;

  // Tavla interaction & dice tumble animation
  private tavlaSelectedFrom: number | 'bar' | null = null;
  private tavlaDiceTumbleSec = 0;
  private tavlaLastRollCount = -1;

  // Card hover
  private hoveredCardId: string | null = null;

  // Camera transition state
  private camPos = new THREE.Vector3();
  private camLook = new THREE.Vector3();
  private camInitialized = false;
  private clockSec = 0;

  constructor(scene: THREE.Scene, callbacks: Kahvehane3DCallbacks = {}) {
    this.scene = scene;
    this.callbacks = callbacks;
    this.group.name = 'Kahvehane3DManager';

    const kc = VENUES.kahvehane.center; // {-64, 0, 0}

    // Shared PBR materials
    this.walnutMat = this.trackMat(
      PBRTextureFactory.createMaterial('wood_plank', 2, 2, { color: '#9D6E48', roughness: 0.62 })
    );
    this.walnutDarkMat = this.trackMat(
      PBRTextureFactory.createMaterial('wood_dark', 1.5, 1.5, { color: '#5A3A28', roughness: 0.58 })
    );
    this.feltMat = this.trackMat(
      PBRTextureFactory.createMaterial('felt_green', 2, 2, { color: '#2F6E57', roughness: 0.92 })
    );
    this.brassMat = this.trackMat(
      PBRTextureFactory.createMaterial('brass', 1, 1, { metalness: 0.85, roughness: 0.28 })
    );
    this.ivoryMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: PALETTE.ivory, roughness: 0.34, metalness: 0.05 })
    );
    this.crimsonMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: PALETTE.crimson, roughness: 0.48, metalness: 0.08 })
    );
    this.charcoalMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: PALETTE.charcoal, roughness: 0.46, metalness: 0.14 })
    );
    this.tileSideMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#EAE1D0', roughness: 0.32, metalness: 0.04 })
    );
    const backTex = this.trackTex(makeCardBackTexture());
    this.cardBackMat = this.trackMat(
      new THREE.MeshStandardMaterial({ map: backTex, roughness: 0.42, metalness: 0.04 })
    );
    this.highlightMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: PALETTE.brass,
        transparent: true,
        opacity: 0.72,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    this.selectedMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: '#F4EFE6',
        transparent: true,
        opacity: 0.88,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    this.invisibleHitMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        transparent: true,
        opacity: 0,
        depthWrite: false,
      })
    );
    this.padDimMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: PALETTE.slate,
        transparent: true,
        opacity: 0.34,
        side: THREE.DoubleSide,
      })
    );
    this.deckRimMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: PALETTE.brass,
        emissive: new THREE.Color('#D4A259'),
        emissiveIntensity: 0.65,
        roughness: 0.25,
        metalness: 0.8,
      })
    );
    this.prevRimMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: PALETTE.brass,
        emissive: new THREE.Color('#D4A259'),
        emissiveIntensity: 0.45,
        roughness: 0.25,
        metalness: 0.8,
      })
    );
    this.discardRimMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: PALETTE.crimson,
        emissive: new THREE.Color('#D4A259'),
        emissiveIntensity: 0.55,
        roughness: 0.25,
        metalness: 0.65,
      })
    );
    this.discardZoneMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#2A1B19',
        emissive: new THREE.Color('#C24136'),
        emissiveIntensity: 0.35,
        roughness: 0.42,
      })
    );
    this.cardStartMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: PALETTE.brass,
        emissive: new THREE.Color('#D4A259'),
        emissiveIntensity: 0.55,
        roughness: 0.28,
        metalness: 0.72,
      })
    );
    this.okeyPrevLabelTex = makeLabelTexture('YANDAN AL', PALETTE.charcoal, PALETTE.ivory, PALETTE.brass);
    this.okeyPrevLabelMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: this.okeyPrevLabelTex,
        emissiveMap: this.okeyPrevLabelTex,
        emissive: new THREE.Color('#D4A259'),
        emissiveIntensity: 0.42,
        roughness: 0.35,
      })
    );
    this.okeyDiscardLabelTex = makeLabelTexture('TAŞ AT', PALETTE.crimson, PALETTE.ivory, PALETTE.brass);
    this.okeyDiscardLabelMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: this.okeyDiscardLabelTex,
        emissiveMap: this.okeyDiscardLabelTex,
        emissive: new THREE.Color('#D4A259'),
        emissiveIntensity: 0.55,
        roughness: 0.32,
      })
    );
    this.okeyIndLabelTex = makeLabelTexture('GÖSTERGE', PALETTE.charcoal, PALETTE.ivory, PALETTE.brass);
    this.okeyIndLabelMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: this.okeyIndLabelTex,
        emissiveMap: this.okeyIndLabelTex,
        emissive: new THREE.Color('#D4A259'),
        emissiveIntensity: 0.22,
        roughness: 0.38,
      })
    );

    // Prebuild die face materials (index 0..5 -> face 1..6)
    for (let v = 1; v <= 6; v++) {
      const tex = this.trackTex(makeDieFaceTexture(v));
      this.diceFaceMats.push(
        this.trackMat(new THREE.MeshStandardMaterial({ map: tex, roughness: 0.35, metalness: 0.05 }))
      );
    }

    // Shared gameplay geometries
    this.okeyTileGeo = this.trackGeo(new THREE.BoxGeometry(0.082, 0.114, 0.022));
    this.okeyCenterTileGeo = this.trackGeo(new THREE.BoxGeometry(0.114, 0.158, 0.028));
    this.checkerGeo = this.trackGeo(new THREE.CylinderGeometry(0.044, 0.046, 0.02, 16));
    this.cardGeo = this.trackGeo(new THREE.BoxGeometry(0.155, 0.005, 0.22));
    this.cardHitGeo = this.trackGeo(new THREE.BoxGeometry(0.17, 0.032, 0.24));

    // Exact anchor positions inside Kahvehane (-64, 0, 0)
    const okeyPos = new THREE.Vector3(kc.x - 3.5, kc.y, kc.z - 2.5); // {-67.5, 0, -2.5}
    const tavlaPos = new THREE.Vector3(kc.x + 3.5, kc.y, kc.z - 2.5); // {-60.5, 0, -2.5}
    const cardPos = new THREE.Vector3(kc.x, kc.y, kc.z + 3.2); // {-64, 0, 3.2}

    this.anchors.push(
      {
        id: 'kahvehane_okey',
        gameType: 'okey',
        tableId: 'okey-1',
        label: '3D Okey Masası',
        subtitle: '2×14 Istaka · Seri & Çift',
        position: okeyPos.clone(),
        seatPosition: new THREE.Vector3(okeyPos.x, 0.34, okeyPos.z + 1.18),
        rotationY: Math.PI,
        radius: 2.3,
      },
      {
        id: 'kahvehane_tavla',
        gameType: 'tavla',
        tableId: 'tavla-1',
        label: '3D Tavla Masası',
        subtitle: 'Klasik Türk Tavlası',
        position: tavlaPos.clone(),
        seatPosition: new THREE.Vector3(tavlaPos.x, 0.34, tavlaPos.z + 1.04),
        rotationY: Math.PI,
        radius: 2.2,
      },
      {
        id: 'kahvehane_cards',
        gameType: 'pisti',
        tableId: 'pisti-1',
        label: '3D Pişti & Batak Masası',
        subtitle: 'Çuha Kart Masası',
        position: cardPos.clone(),
        seatPosition: new THREE.Vector3(cardPos.x, 0.34, cardPos.z + 1.24),
        rotationY: Math.PI,
        radius: 2.3,
      }
    );

    this.buildOkeyTable(okeyPos);
    const dice = this.buildTavlaTable(tavlaPos);
    this.tavlaDiceMeshes = dice;
    this.buildCardTable(cardPos);

    // Populate authentic idle preview visuals so the interior looks alive before sitting
    this.seedPreviewOkey();
    this.renderTavlaBoard();
    this.seedPreviewCards();

    this.scene.add(this.group);
  }

  private trackGeo<T extends THREE.BufferGeometry>(geo: T): T {
    this.sharedGeos.push(geo);
    return geo;
  }

  private trackMat<T extends THREE.Material>(mat: T): T {
    this.sharedMats.push(mat);
    return mat;
  }

  private trackTex<T extends THREE.Texture>(tex: T): T {
    this.extraTextures.push(tex);
    return tex;
  }

  private getOkeyTileMaterial(color: OkeyTileColor, num: number, isOkeyMark = false): THREE.MeshStandardMaterial[] {
    const key = `${color}_${num}_${isOkeyMark ? '1' : '0'}`;
    let tex = this.okeyTexCache.get(key);
    if (!tex) {
      tex = makeOkeyTileTexture(color, num, isOkeyMark);
      this.okeyTexCache.set(key, tex);
    }
    const faceMat = new THREE.MeshStandardMaterial({
      map: tex,
      roughness: 0.25,
      metalness: 0.04,
    });
    // Track per-call temporary materials? No, dispose cleanly when cleared
    return [
      this.tileSideMat,
      this.tileSideMat,
      this.tileSideMat,
      this.tileSideMat,
      faceMat, // +Z faces the seated player camera!
      this.tileSideMat,
    ];
  }

  private getCardFaceMaterial(suit: CardSuit, rank: number): THREE.MeshStandardMaterial {
    const key = `${suit}_${rank}`;
    let tex = this.cardTexCache.get(key);
    if (!tex) {
      tex = makePlayingCardTexture(suit, rank);
      this.cardTexCache.set(key, tex);
    }
    return new THREE.MeshStandardMaterial({
      map: tex,
      roughness: 0.32,
      metalness: 0.03,
    });
  }

  private clearDynamicGroup(g: THREE.Group): void {
    while (g.children.length > 0) {
      const child = g.children[0];
      g.remove(child);
      child.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          // Only dispose non-shared geometries and non-shared materials
          const geo = obj.geometry;
          if (geo && !this.sharedGeos.includes(geo)) {
            geo.dispose();
          }
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const m of mats) {
            if (m && !this.sharedMats.includes(m)) {
              m.dispose();
            }
          }
        }
      });
    }
  }

  // ─── 1. 3D OKEY MASASI (-67.5, 0, -2.5) ──────────────────────────────────
  private buildOkeyTable(pos: THREE.Vector3): void {
    this.okeyGroup.name = 'Table3D_Okey';
    this.okeyGroup.position.copy(pos);

    // Table pedestal & green felt square top (1.76m x 1.76m, top y = 0.78)
    const rim = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.88, 0.09, 1.88)), this.walnutDarkMat);
    rim.position.y = 0.735;
    rim.castShadow = true;
    rim.receiveShadow = true;
    this.okeyGroup.add(rim);

    const felt = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.68, 0.02, 1.68)), this.feltMat);
    felt.position.y = 0.78;
    felt.receiveShadow = true;
    this.okeyGroup.add(felt);

    // Brass corner caps
    const capGeo = this.trackGeo(new THREE.BoxGeometry(0.14, 0.102, 0.14));
    for (const cx of [-0.9, 0.9]) {
      for (const cz of [-0.9, 0.9]) {
        const cap = new THREE.Mesh(capGeo, this.brassMat);
        cap.position.set(cx, 0.735, cz);
        this.okeyGroup.add(cap);
      }
    }

    // 4 carved wooden legs
    const legGeo = this.trackGeo(new THREE.CylinderGeometry(0.055, 0.042, 0.72, 8));
    for (const lx of [-0.72, 0.72]) {
      for (const lz of [-0.72, 0.72]) {
        const leg = new THREE.Mesh(legGeo, this.walnutDarkMat);
        leg.position.set(lx, 0.36, lz);
        leg.castShadow = true;
        this.okeyGroup.add(leg);
      }
    }

    // 4 chairs around the table
    const chairOffsets: Array<[number, number, number]> = [
      [0, 1.18, Math.PI], // Player (South facing North)
      [1.18, 0, -Math.PI / 2],
      [0, -1.18, 0],
      [-1.18, 0, Math.PI / 2],
    ];
    for (const [cx, cz, ry] of chairOffsets) {
      const chair = makeChair(this.walnutDarkMat, this.crimsonMat);
      chair.position.set(cx, 0, cz);
      chair.rotation.y = ry;
      this.okeyGroup.add(chair);
    }

    // Authentic 2-row x 15-slot 3D Walnut 101 Okey Istaka facing the player camera (+Z side)
    const rack = new THREE.Group();
    rack.position.set(0, 0.79, 0.62);
    rack.rotation.x = -0.32; // tilted gently toward camera

    const rackBack = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.44, 0.31, 0.036)), this.walnutMat);
    rackBack.position.set(0, 0.145, -0.02);
    rackBack.castShadow = true;
    rack.add(rackBack);

    const railGeo = this.trackGeo(new THREE.BoxGeometry(1.46, 0.028, 0.068));
    const lowerRail = new THREE.Mesh(railGeo, this.walnutDarkMat);
    lowerRail.position.set(0, 0.014, 0.012);
    rack.add(lowerRail);
    const upperRail = new THREE.Mesh(railGeo, this.walnutDarkMat);
    upperRail.position.set(0, 0.145, 0.012);
    rack.add(upperRail);

    // Brass trim caps on ıstaka ends
    const rackCapGeo = this.trackGeo(new THREE.BoxGeometry(0.03, 0.32, 0.08));
    for (const rx of [-0.73, 0.73]) {
      const cap = new THREE.Mesh(rackCapGeo, this.brassMat);
      cap.position.set(rx, 0.145, 0.008);
      rack.add(cap);
    }

    // 30 clickable invisible slot planes + subtle highlight indicators
    const slotGeo = this.trackGeo(new THREE.PlaneGeometry(0.086, 0.12));
    const slotHitMat = this.trackMat(
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.0, depthWrite: false })
    );
    for (let slot = 0; slot < OKEY_SLOT_COUNT; slot++) {
      const posLocal = this.getOkeySlotLocalPos(slot);
      const pad = new THREE.Mesh(slotGeo, slotHitMat);
      pad.position.set(posLocal.x, posLocal.y, 0.014);
      pad.userData = { okeySlot: slot };
      rack.add(pad);

      const hl = new THREE.Mesh(
        this.trackGeo(new THREE.RingGeometry(0.038, 0.052, 4)),
        this.selectedMat
      );
      hl.rotation.z = Math.PI / 4;
      hl.position.set(posLocal.x, posLocal.y, 0.035);
      hl.visible = false;
      rack.add(hl);
      this.okeySlotHighlights.push(hl);
    }

    rack.add(this.okeyRackTilesGroup);
    this.okeyGroup.add(rack);
    this.okeyGroup.userData.rack = rack;

    // 3D Brass Button Pads along the right/left front table edge ("Sırala", "Çift", "101 Aç", "Bitir")
    const btnConfigs: Array<{ label: string; x: number; z: number; action: string }> = [
      { label: 'SERİ', x: -0.62, z: 0.86, action: 'sort_series' },
      { label: 'ÇİFT', x: -0.38, z: 0.86, action: 'sort_pairs' },
      { label: '101 AÇ', x: 0.34, z: 0.86, action: 'open_series' },
      { label: 'BİTİR', x: 0.58, z: 0.86, action: 'finish' },
    ];
    for (const cfg of btnConfigs) {
      const tex = this.trackTex(makeLabelTexture(cfg.label, PALETTE.charcoal, PALETTE.ivory, PALETTE.brass));
      const padBase = new THREE.Mesh(
        this.trackGeo(new THREE.BoxGeometry(0.21, 0.028, 0.088)),
        this.brassMat
      );
      padBase.position.set(cfg.x, 0.79, cfg.z);
      this.okeyGroup.add(padBase);

      const padTop = new THREE.Mesh(
        this.trackGeo(new THREE.PlaneGeometry(0.195, 0.072)),
        this.trackMat(new THREE.MeshStandardMaterial({ map: tex, roughness: 0.35 }))
      );
      padTop.rotation.x = -Math.PI / 2;
      padTop.position.set(cfg.x, 0.806, cfg.z);
      padTop.userData = { okeyBtn: cfg.action };
      this.okeyGroup.add(padTop);
    }

    // Subtle Turkish tea glass on corner
    const glassMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#FAF6EE', transparent: true, opacity: 0.45, roughness: 0.1 })
    );
    const teaMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#9E2A1E', roughness: 0.2 })
    );
    // Move decorative Turkish tea glass slightly inward-left so TAŞ AT zone right of ıstaka is unobstructed
    const tea = makeTeaGlass(this.okeyGroup, glassMat, teaMat, this.brassMat);
    tea.position.set(-0.79, 0.79, 0.68);

    // Dynamic center stacks, indicator & discards
    this.okeyGroup.add(this.okeyCenterGroup);
    this.group.add(this.okeyGroup);
  }

  private getOkeySlotLocalPos(slotIndex: number): THREE.Vector3 {
    const row = Math.floor(slotIndex / OKEY_COLS); // 0 = upper, 1 = lower
    const col = slotIndex % OKEY_COLS;
    const x = (col - (OKEY_COLS - 1) / 2) * 0.088;
    const y = row === 0 ? 0.218 : 0.086;
    return new THREE.Vector3(x, y, 0.015);
  }

  // ─── 2. 3D TAVLA MASASI (-60.5, 0, -2.5) ─────────────────────────────────
  private buildTavlaTable(pos: THREE.Vector3): [THREE.Mesh, THREE.Mesh] {
    this.tavlaGroup.name = 'Table3D_Tavla';
    this.tavlaGroup.position.copy(pos);

    // Base walnut table (1.6m x 1.3m, top y = 0.76)
    const tableTop = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.64, 0.08, 1.32)), this.walnutDarkMat);
    tableTop.position.y = 0.72;
    tableTop.castShadow = true;
    tableTop.receiveShadow = true;
    this.tavlaGroup.add(tableTop);

    const legGeo = this.trackGeo(new THREE.CylinderGeometry(0.05, 0.038, 0.7, 8));
    for (const lx of [-0.66, 0.66]) {
      for (const lz of [-0.52, 0.52]) {
        const leg = new THREE.Mesh(legGeo, this.walnutDarkMat);
        leg.position.set(lx, 0.35, lz);
        leg.castShadow = true;
        this.tavlaGroup.add(leg);
      }
    }

    // 2 opposing chairs
    for (const [cz, ry] of [
      [1.04, Math.PI],
      [-1.04, 0],
    ] as Array<[number, number]>) {
      const ch = makeChair(this.walnutDarkMat, this.pineMatRef());
      ch.position.set(0, 0, cz);
      ch.rotation.y = ry;
      this.tavlaGroup.add(ch);
    }

    // Ornate Marquetry Backgammon Board resting on table (1.28m x 0.96m)
    const boardTex = this.trackTex(makeTavlaBoardTexture());
    const boardFaceMat = this.trackMat(
      new THREE.MeshStandardMaterial({ map: boardTex, roughness: 0.38, metalness: 0.06 })
    );
    const boardBase = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(1.28, 0.036, 0.96)),
      [this.walnutDarkMat, this.walnutDarkMat, boardFaceMat, this.walnutDarkMat, this.walnutDarkMat, this.walnutDarkMat]
    );
    boardBase.position.y = 0.778;
    boardBase.receiveShadow = true;
    boardBase.castShadow = true;
    this.tavlaGroup.add(boardBase);

    // Raised wooden perimeter frame rails
    const sideRailGeo = this.trackGeo(new THREE.BoxGeometry(1.32, 0.056, 0.04));
    for (const sz of [-0.49, 0.49]) {
      const sr = new THREE.Mesh(sideRailGeo, this.walnutMat);
      sr.position.set(0, 0.788, sz);
      this.tavlaGroup.add(sr);
    }
    const endRailGeo = this.trackGeo(new THREE.BoxGeometry(0.04, 0.056, 0.98));
    for (const ex of [-0.65, 0.65]) {
      const er = new THREE.Mesh(endRailGeo, this.walnutMat);
      er.position.set(ex, 0.788, 0);
      this.tavlaGroup.add(er);
    }

    // Bear-off tray on the right edge
    const offTray = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.11, 0.025, 0.88)), this.walnutDarkMat);
    offTray.position.set(0.73, 0.772, 0);
    this.tavlaGroup.add(offTray);

    // 2 animated 3D dice
    const dieGeo = this.trackGeo(new THREE.BoxGeometry(0.056, 0.056, 0.056));
    const die1 = new THREE.Mesh(dieGeo, this.diceFaceMats);
    die1.position.set(-0.24, 0.824, 0);
    die1.castShadow = true;
    const die2 = new THREE.Mesh(dieGeo, this.diceFaceMats);
    die2.position.set(-0.14, 0.824, 0.06);
    die2.castShadow = true;
    this.tavlaGroup.add(die1, die2);

    this.tavlaGroup.add(this.tavlaCheckersGroup);
    this.tavlaGroup.add(this.tavlaHighlightsGroup);
    this.group.add(this.tavlaGroup);

    return [die1, die2];
  }

  private pineMatRef(): THREE.MeshStandardMaterial {
    return this.feltMat;
  }

  // Maps backgammon point 0..23 to board local (x, z) base and stacking direction toward center
  private getTavlaPointCoords(pointIdx: number): { x: number; zBase: number; dirZ: number } {
    const colW = 0.09; // 6 cols per half
    if (pointIdx >= 0 && pointIdx <= 5) {
      // Bottom-right (white home), right->left (0 is rightmost)
      const col = 5 - pointIdx;
      return { x: 0.078 + col * colW, zBase: 0.41, dirZ: -1 };
    }
    if (pointIdx >= 6 && pointIdx <= 11) {
      // Bottom-left, right->left (6 near bar, 11 leftmost)
      const col = 11 - pointIdx;
      return { x: -0.528 + col * colW, zBase: 0.41, dirZ: -1 };
    }
    if (pointIdx >= 12 && pointIdx <= 17) {
      // Top-left, left->right (12 leftmost, 17 near bar)
      const col = pointIdx - 12;
      return { x: -0.528 + col * colW, zBase: -0.41, dirZ: 1 };
    }
    // Top-right (18..23), left->right
    const col = pointIdx - 18;
    return { x: 0.078 + col * colW, zBase: -0.41, dirZ: 1 };
  }

  // ─── 3. 3D PİŞTİ & BATAK MASASI (-64, 0, 3.2) ───────────────────────────
  private buildCardTable(pos: THREE.Vector3): void {
    this.cardGroup.name = 'Table3D_Cards';
    this.cardGroup.position.copy(pos);

    // Classic round green-baize salon card table (radius 0.96m, top y = 0.77)
    const rim = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(1.02, 1.0, 0.08, 32)), this.walnutDarkMat);
    rim.position.y = 0.73;
    rim.castShadow = true;
    rim.receiveShadow = true;
    this.cardGroup.add(rim);

    const baize = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.92, 0.92, 0.02, 32)), this.feltMat);
    baize.position.y = 0.77;
    baize.receiveShadow = true;
    this.cardGroup.add(baize);

    const brassTrim = new THREE.Mesh(this.trackGeo(new THREE.TorusGeometry(0.96, 0.014, 8, 40)), this.brassMat);
    brassTrim.rotation.x = Math.PI / 2;
    brassTrim.position.y = 0.778;
    this.cardGroup.add(brassTrim);

    // Central carved pedestal base
    const stem = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.11, 0.16, 0.62, 12)), this.walnutDarkMat);
    stem.position.y = 0.38;
    stem.castShadow = true;
    this.cardGroup.add(stem);

    const foot = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.42, 0.48, 0.08, 12)), this.walnutDarkMat);
    foot.position.y = 0.04;
    this.cardGroup.add(foot);

    // 4 curved chairs around round table
    for (let i = 0; i < 4; i++) {
      const ang = (i / 4) * Math.PI * 2;
      const ch = makeChair(this.walnutDarkMat, this.crimsonMat);
      ch.position.set(Math.sin(ang) * 1.24, 0, Math.cos(ang) * 1.24);
      ch.rotation.y = ang + Math.PI;
      this.cardGroup.add(ch);
    }

    // 3D floating waiting/status plaque on far edge of card table
    this.cardStatusTex = makeLabelTexture('PİŞTİ · BEKLENİYOR', PALETTE.charcoal, PALETTE.ivory, PALETTE.brass);
    this.cardStatusPlaneMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: this.cardStatusTex,
        emissiveMap: this.cardStatusTex,
        emissive: new THREE.Color('#FFF2D4'),
        emissiveIntensity: 0.35,
        roughness: 0.35,
      })
    );
    const statusPlaque = new THREE.Mesh(
      this.trackGeo(new THREE.PlaneGeometry(0.68, 0.21)),
      this.cardStatusPlaneMat
    );
    statusPlaque.position.set(0, 0.94, -0.52);
    statusPlaque.rotation.x = -0.35;
    this.cardGroup.add(statusPlaque);

    // Clickable brass "BAŞLAT" pad on the front-right edge of the card table
    const startGroup = new THREE.Group();
    startGroup.position.set(0.46, 0.79, 0.56);
    const startBase = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(0.32, 0.04, 0.14)),
      this.cardStartMat
    );
    startBase.castShadow = true;
    startGroup.add(startBase);

    const startTex = this.trackTex(makeLabelTexture('BAŞLAT', PALETTE.pine, PALETTE.ivory, PALETTE.brass));
    const startTop = new THREE.Mesh(
      this.trackGeo(new THREE.PlaneGeometry(0.29, 0.11)),
      this.trackMat(
        new THREE.MeshStandardMaterial({
          map: startTex,
          emissiveMap: startTex,
          emissive: new THREE.Color('#D4A259'),
          emissiveIntensity: 0.32,
          roughness: 0.3,
        })
      )
    );
    startTop.rotation.x = -Math.PI / 2;
    startTop.position.y = 0.022;
    startGroup.add(startTop);

    const startHit = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(0.38, 0.14, 0.2)),
      this.invisibleHitMat
    );
    startHit.position.y = 0.05;
    startHit.userData = { cardStartBtn: true };
    startGroup.add(startHit);

    this.cardStartBtnGroup = startGroup;
    this.cardGroup.add(startGroup);

    this.cardGroup.add(this.cardCenterGroup);
    this.cardGroup.add(this.cardHandGroup);
    this.group.add(this.cardGroup);
  }

  // ─── PUBLIC API ──────────────────────────────────────────────────────────

  public getTableAnchors(): KahvehaneTableAnchor[] {
    return this.anchors.map((a) => ({
      ...a,
      position: a.position.clone(),
      seatPosition: a.seatPosition.clone(),
    }));
  }

  public enterTable(gameType: KahvehaneGameType, tableId: string, _myPlayerId: string): void {
    this.activeGame = gameType;
    this.activeTableId = tableId || (gameType === 'pisti' ? 'pisti-1' : `${gameType}-1`);
    this.okeySelectedSlot = null;
    this.okeyDragSlot = null;
    this.okeyDragMoved = false;
    this.okeyHoverKind = null;
    this.hideOkeyDragGhost();
    this.tavlaSelectedFrom = null;
    this.hoveredCardId = null;
    this.camInitialized = false;

    if (gameType === 'okey') {
      this.setStatus('101 Okey · 21/22 taş · ≥101 puanla Seri Aç veya ≥5 Çift Aç · İşlek taşları masaya işle!');
    } else if (gameType === 'tavla') {
      this.setStatus('Tavla Masası · Zar at ve yanan pirinç halkalara tıkla.');
    } else if (gameType === 'pisti') {
      this.setStatus('Pişti · En az 2 oyuncu olunca masadaki BAŞLAT butonuna tıkla.');
    } else {
      this.setStatus('Batak · 4 oyuncu tamamlanınca masadaki BAŞLAT butonuna tıkla.');
    }
  }

  public leaveTable(): void {
    this.activeGame = null;
    this.activeTableId = null;
    this.okeySelectedSlot = null;
    this.okeyDragSlot = null;
    this.okeyDragMoved = false;
    this.okeyHoverKind = null;
    this.hideOkeyDragGhost();
    this.tavlaSelectedFrom = null;
    this.hoveredCardId = null;
    this.camInitialized = false;
    this.setStatus('');
  }

  public isActive(): boolean {
    return this.activeGame !== null;
  }

  private readSeatIndex(state: unknown): number | null {
    if (!state || typeof state !== 'object') return null;
    const rec = state as Record<string, unknown>;
    if (typeof rec.seatIndex === 'number') return rec.seatIndex;
    if (typeof rec.mySeat === 'number') return rec.mySeat;
    if (typeof rec.mySeatIndex === 'number') return rec.mySeatIndex;
    return null;
  }

  public getSeatTransform(seatIndexOverride?: number): { position: THREE.Vector3; rotationY: number } | null {
    if (!this.activeGame) return null;
    let tablePos: THREE.Vector3;
    let dist: number;
    let seatIdx = seatIndexOverride ?? 0;

    if (this.activeGame === 'okey') {
      tablePos = this.okeyGroup.position;
      dist = 1.18;
      if (seatIndexOverride === undefined) {
        const s = this.readSeatIndex(this.okeyState);
        if (s !== null) seatIdx = s;
      }
    } else if (this.activeGame === 'tavla') {
      tablePos = this.tavlaGroup.position;
      dist = 1.04;
      if (seatIndexOverride === undefined) {
        const s = this.readSeatIndex(this.tavlaState);
        if (s !== null) seatIdx = s;
      }
      // 2-player Tavla sits opposite each other (south 0 vs north 1)
      const angle = (seatIdx % 2) * Math.PI;
      const seatPos = new THREE.Vector3(tablePos.x + Math.sin(angle) * dist, 0.34, tablePos.z + Math.cos(angle) * dist);
      const rotationY = Math.atan2(tablePos.x - seatPos.x, tablePos.z - seatPos.z);
      return { position: seatPos, rotationY };
    } else {
      tablePos = this.cardGroup.position;
      dist = 1.24;
      if (seatIndexOverride === undefined) {
        const s = this.readSeatIndex(this.cardState);
        if (s !== null) seatIdx = s;
      }
    }

    // 4 chairs spaced at 90-degree intervals around the table (0=South, 1=East, 2=North, 3=West)
    const angle = (((seatIdx % 4) + 4) % 4) * (Math.PI / 2);
    const seatPos = new THREE.Vector3(
      tablePos.x + Math.sin(angle) * dist,
      0.34,
      tablePos.z + Math.cos(angle) * dist
    );
    const rotationY = Math.atan2(tablePos.x - seatPos.x, tablePos.z - seatPos.z);
    return { position: seatPos, rotationY };
  }

  public getCardStateSummary(): {
    gameType: 'pisti' | 'batak';
    status: string;
    phase: string;
    isMyTurn: boolean;
    highestBid: number;
    trumpSuit: string | null;
  } | null {
    if (this.activeGame !== 'pisti' && this.activeGame !== 'batak') return null;
    const raw = this.cardState as Record<string, unknown> | null;
    return {
      gameType: this.activeGame,
      status: String(raw?.status ?? 'waiting'),
      phase: String(raw?.phase ?? ''),
      isMyTurn: Boolean(raw?.isMyTurn),
      highestBid: typeof raw?.highestBid === 'number' ? raw.highestBid : 0,
      trumpSuit: typeof raw?.trumpSuit === 'string' ? raw.trumpSuit : null,
    };
  }

  public sendCardAction(payload: Record<string, unknown>): void {
    if (this.activeGame !== 'pisti' && this.activeGame !== 'batak') return;
    const gt = this.activeGame;
    this.callbacks.onGameAction?.(gt, this.activeTableId ?? `${gt}-1`, payload);
  }

  public getStatusText(): string {
    return this.statusText;
  }

  private setStatus(text: string): void {
    this.statusText = text;
    this.callbacks.onStatusChange?.(text);
  }

  public handleGameState(
    gameType: KahvehaneGameType,
    tableId: string,
    state: Record<string, unknown>
  ): void {
    if (this.activeTableId && tableId !== this.activeTableId && this.activeGame === gameType) {
      this.activeTableId = tableId;
    }

    if (gameType === 'okey') {
      this.okeyState = state as unknown as OkeyStateSnapshot;
      this.syncOkeyRackWithHand(this.okeyState.myHand ?? []);
      this.renderOkeyScene();
      if (this.activeGame === 'okey') {
        const scoreTxt = typeof this.okeyState.myScore === 'number' ? `Skor: ${this.okeyState.myScore}` : '';
        const serPts = this.okeyState.mySeriesPoints ?? 0;
        const pairCnt = this.okeyState.myPairsCount ?? 0;
        const openTag =
          this.okeyState.myOpenedMode === 'series'
            ? 'El Açık (Seri)'
            : this.okeyState.myOpenedMode === 'pairs'
              ? 'El Açık (Çift 2×)'
              : `Per: ${serPts}/101 · Çift: ${pairCnt}/5`;
        const info = this.okeyState.lastAction ?? `Deste: ${this.okeyState.deckCount ?? 0}`;
        this.setStatus(`101 Okey · ${openTag}${scoreTxt ? ` · ${scoreTxt}` : ''} · ${info}`);
      }
      return;
    }

    if (gameType === 'tavla') {
      const next = state as unknown as TavlaStateSnapshot;
      if (typeof next.rollCount === 'number' && next.rollCount !== this.tavlaLastRollCount) {
        if (this.tavlaLastRollCount >= 0) {
          this.tavlaDiceTumbleSec = 0.62;
        }
        this.tavlaLastRollCount = next.rollCount;
      }
      this.tavlaState = next;
      if (next.phase !== 'move' || !next.isMyTurn) {
        this.tavlaSelectedFrom = null;
      }
      this.renderTavlaBoard();
      if (this.activeGame === 'tavla') {
        const rem = next.remainingMoves?.length ? ` · Kalan: ${next.remainingMoves.join('-')}` : '';
        this.setStatus(`Tavla · ${next.lastAction ?? 'Hamleni yap'}${rem}`);
      }
      return;
    }

    // Pişti or Batak
    this.cardState = { ...(state as unknown as CardStateSnapshot), gameType };
    this.renderCardTable();
    if (this.activeGame === 'pisti' || this.activeGame === 'batak') {
      const title = gameType === 'batak' ? 'Batak' : 'Pişti';
      const occupied = (this.cardState.seats ?? []).filter((s) => s.occupied).length;
      const needed = gameType === 'batak' ? 4 : 2;
      const trump = this.cardState.trumpSuit ? ` · Koz: ${SUIT_SYMBOL[this.cardState.trumpSuit]}` : '';
      if (this.cardState.status === 'waiting') {
        const waitInfo =
          occupied >= needed
            ? `${occupied} Oyuncu Hazır · BAŞLAT butonuna tıkla!`
            : `Arkadaş bekleniyor (${occupied}/${needed})`;
        this.setStatus(`${title} · ${waitInfo}`);
      } else if (this.cardState.status === 'finished') {
        this.setStatus(`${title} · ${this.cardState.winnerText ?? 'El bitti!'} · Tekrar BAŞLAT`);
      } else {
        const turnTag = this.cardState.isMyTurn ? ' · SIRA SENDE!' : '';
        this.setStatus(`${title}${trump}${turnTag} · ${this.cardState.lastAction ?? 'Oyun sürüyor'}`);
      }
    }
  }

  public triggerQuickAction(action: KahvehaneQuickAction): void {
    const tableId =
      this.activeTableId ??
      (this.activeGame === 'okey'
        ? 'okey-1'
        : this.activeGame === 'tavla'
          ? 'tavla-1'
          : this.activeGame === 'batak'
            ? 'batak-1'
            : 'pisti-1');

    if (action === 'sort_series') {
      this.sortOkeyRack('series');
      return;
    }
    if (action === 'sort_pairs') {
      this.sortOkeyRack('pairs');
      return;
    }
    if (!this.activeGame) return;

    if (action === 'start') {
      this.callbacks.onGameAction?.(this.activeGame, tableId, { type: 'start' });
    } else if (action === 'practice') {
      if (this.activeGame === 'okey') {
        this.callbacks.onGameAction?.('okey', tableId, { type: 'start_practice' });
      } else if (this.activeGame === 'tavla') {
        this.callbacks.onGameAction?.('tavla', tableId, { type: 'start_local' });
      } else {
        this.callbacks.onToast?.('Kart oyunları gerçek oyuncularla oynanır.');
      }
    } else if (action === 'roll' && this.activeGame === 'tavla') {
      this.callbacks.onGameAction?.('tavla', tableId, { type: 'roll' });
    } else if (action === 'draw_deck' && this.activeGame === 'okey') {
      this.callbacks.onGameAction?.('okey', tableId, { type: 'draw_deck' });
    } else if (action === 'open_series' && this.activeGame === 'okey') {
      this.callbacks.onGameAction?.('okey', tableId, { type: 'open_series' });
    } else if (action === 'open_pairs' && this.activeGame === 'okey') {
      this.callbacks.onGameAction?.('okey', tableId, { type: 'open_pairs' });
    } else if (action === 'layoff' && this.activeGame === 'okey') {
      const selectedTile = this.okeySelectedSlot !== null ? this.okeyRack[this.okeySelectedSlot] : null;
      if (!selectedTile) {
        this.callbacks.onToast?.('İşlemek için önce ıstakadan bir taş seç!');
        return;
      }
      this.callbacks.onGameAction?.('okey', tableId, {
        type: 'layoff',
        tileId: selectedTile.id,
      });
      this.okeySelectedSlot = null;
    } else if (action === 'finish' && this.activeGame === 'okey') {
      const selectedTile = this.okeySelectedSlot !== null ? this.okeyRack[this.okeySelectedSlot] : null;
      this.callbacks.onGameAction?.('okey', tableId, {
        type: 'finish',
        tileId: selectedTile?.id,
      });
    }
  }

  // ─── OKEY RACK LOGIC & RENDER ────────────────────────────────────────────

  private seedPreviewOkey(): void {
    const sample: OkeyTileData[] = [
      { id: 'pv1', color: 'red', number: 4 },
      { id: 'pv2', color: 'red', number: 5 },
      { id: 'pv3', color: 'red', number: 6 },
      { id: 'pv4', color: 'red', number: 7 },
      { id: 'pv5', color: 'blue', number: 11 },
      { id: 'pv6', color: 'black', number: 11 },
      { id: 'pv7', color: 'yellow', number: 11 },
      { id: 'pv8', color: 'blue', number: 1 },
      { id: 'pv9', color: 'blue', number: 2 },
      { id: 'pv10', color: 'blue', number: 3 },
      { id: 'pv11', color: 'black', number: 8 },
      { id: 'pv12', color: 'black', number: 9 },
      { id: 'pv13', color: 'yellow', number: 13 },
      { id: 'pv14', color: 'fake', number: 0, isFake: true },
    ];
    this.okeyRack.fill(null);
    sample.forEach((t, i) => {
      const slot = i < 7 ? i : i - 7 + OKEY_COLS;
      this.okeyRack[slot] = t;
    });
    this.renderOkeyScene();
  }

  private syncOkeyRackWithHand(hand: OkeyTileData[]): void {
    const handMap = new Map<string, OkeyTileData>();
    for (const t of hand) handMap.set(t.id, t);

    // Keep existing tiles in their user-chosen rack positions
    const placed = new Set<string>();
    for (let i = 0; i < OKEY_SLOT_COUNT; i++) {
      const cur = this.okeyRack[i];
      if (cur && handMap.has(cur.id)) {
        this.okeyRack[i] = handMap.get(cur.id)!;
        placed.add(cur.id);
      } else {
        this.okeyRack[i] = null;
      }
    }

    // Place newly drawn tiles into nearest open slots
    for (const t of hand) {
      if (placed.has(t.id)) continue;
      let idx = this.okeyRack.findIndex((s) => s === null);
      if (idx === -1) idx = 0;
      this.okeyRack[idx] = t;
    }
  }

  private placeGroupedTilesOnRack(groups: OkeyTileData[][], leftovers: OkeyTileData[]): void {
    this.okeyRack.fill(null);

    // Try placing each group intact on row 0 or row 1 with a 1-slot visual gap between groups.
    const tryLayout = (useGaps: boolean): boolean => {
      this.okeyRack.fill(null);
      let row = 0;
      let col = 0;

      const placeGroup = (grp: OkeyTileData[]): boolean => {
        if (grp.length === 0) return true;
        if (col > 0 && useGaps) col += 1;
        if (col + grp.length > OKEY_COLS) {
          if (row === 0 && grp.length <= OKEY_COLS) {
            row = 1;
            col = 0;
          } else {
            return false;
          }
        }
        for (const t of grp) {
          const slot = row * OKEY_COLS + col;
          if (slot >= OKEY_SLOT_COUNT) return false;
          this.okeyRack[slot] = t;
          col += 1;
        }
        return true;
      };

      for (const grp of groups) {
        if (!placeGroup(grp)) return false;
      }

      if (leftovers.length > 0) {
        if (col > 0 && useGaps) col += 1;
        for (const t of leftovers) {
          if (col >= OKEY_COLS) {
            row += 1;
            col = 0;
          }
          const slot = row * OKEY_COLS + col;
          if (slot >= OKEY_SLOT_COUNT) return false;
          this.okeyRack[slot] = t;
          col += 1;
        }
      }
      return true;
    };

    if (!tryLayout(true) && !tryLayout(false)) {
      // Guaranteed zero-drop fallback: pack every single tile linearly across all 30 slots
      this.okeyRack.fill(null);
      const flat = [...groups.flat(), ...leftovers];
      flat.forEach((t, idx) => {
        if (idx < OKEY_SLOT_COUNT) this.okeyRack[idx] = t;
      });
    }
  }

  private sortOkeyRack(mode: 'series' | 'pairs'): void {
    const tiles = this.okeyRack.filter((t): t is OkeyTileData => t !== null);
    const okeyDef = this.okeyState?.okeyDef ?? null;

    if (mode === 'series') {
      const plan = findBestSeriesPlan101(tiles, okeyDef);
      this.placeGroupedTilesOnRack(
        plan.melds.map((m) => m.tiles),
        plan.leftovers
      );
      this.callbacks.onToast?.(
        plan.canOpen101
          ? `101 Seri Dizildi · ${plan.melds.length} Per = ${plan.totalPoints} puan (101 Açılabilir!)`
          : `Seri Dizildi · ${plan.melds.length} Per = ${plan.totalPoints} / 101 puan`
      );
    } else {
      const plan = findBestPairsPlan101(tiles, okeyDef);
      this.placeGroupedTilesOnRack(
        plan.pairs.map((p) => [...p.tiles]),
        plan.leftovers
      );
      this.callbacks.onToast?.(
        plan.canOpenPairs
          ? `Çift Dizildi · ${plan.pairCount} / 5 Çift (Çift Açılabilir!)`
          : `Çift Dizildi · ${plan.pairCount} / 5 Çift`
      );
    }

    this.okeySelectedSlot = null;
    this.renderOkeyScene();
  }

  private hideOkeyDragGhost(): void {
    if (this.okeyDragGhost) {
      this.okeyGroup.remove(this.okeyDragGhost);
      const mats = Array.isArray(this.okeyDragGhost.material)
        ? this.okeyDragGhost.material
        : [this.okeyDragGhost.material];
      for (const m of mats) {
        if (m && !this.sharedMats.includes(m)) m.dispose();
      }
      this.okeyDragGhost = null;
    }
  }

  private showOkeyDragGhost(tile: OkeyTileData): void {
    this.hideOkeyDragGhost();
    const okeyDef = this.okeyState?.okeyDef ?? null;
    const isOkeyMark = Boolean(
      okeyDef && !tile.isFake && tile.color === okeyDef.color && tile.number === okeyDef.number
    );
    const mats = this.getOkeyTileMaterial(tile.color, tile.number, isOkeyMark);
    const ghost = new THREE.Mesh(this.okeyTileGeo, mats);
    ghost.rotation.x = -0.32;
    ghost.scale.setScalar(1.18);
    ghost.castShadow = true;
    ghost.visible = false;
    this.okeyDragGhost = ghost;
    this.okeyGroup.add(ghost);
  }

  private renderOkeyScene(): void {
    this.clearDynamicGroup(this.okeyRackTilesGroup);
    this.clearDynamicGroup(this.okeyCenterGroup);
    this.okeyHits = [];
    this.okeyDeckRimMesh = null;
    this.okeyPrevRimMesh = null;
    this.okeyDiscardRimMesh = null;

    const okeyDef = this.okeyState?.okeyDef ?? null;

    // 1) Rack tiles
    for (let slot = 0; slot < OKEY_SLOT_COUNT; slot++) {
      const tile = this.okeyRack[slot];
      const hl = this.okeySlotHighlights[slot];
      if (hl) hl.visible = this.okeySelectedSlot === slot;

      if (!tile) continue;
      const isOkeyMark = Boolean(
        okeyDef && !tile.isFake && tile.color === okeyDef.color && tile.number === okeyDef.number
      );
      const mats = this.getOkeyTileMaterial(tile.color, tile.number, isOkeyMark);
      const mesh = new THREE.Mesh(this.okeyTileGeo, mats);
      const local = this.getOkeySlotLocalPos(slot);
      const isSelected = this.okeySelectedSlot === slot;
      mesh.position.set(local.x, local.y + (isSelected ? 0.036 : 0), local.z + (isSelected ? 0.028 : 0));
      mesh.castShadow = true;
      mesh.userData = { okeyTileSlot: slot, tileId: tile.id };
      this.okeyRackTilesGroup.add(mesh);
      this.okeyHits.push({ mesh, kind: 'okey_tile', index: slot, tileId: tile.id });
    }

    // 2) Register empty rack slot pads & brass buttons
    const rack = this.okeyGroup.userData.rack as THREE.Group | undefined;
    if (rack) {
      for (const ch of rack.children) {
        if (typeof ch.userData.okeySlot === 'number') {
          this.okeyHits.push({ mesh: ch, kind: 'okey_slot', index: ch.userData.okeySlot as number });
        }
      }
    }
    for (const ch of this.okeyGroup.children) {
      if (typeof ch.userData.okeyBtn === 'string') {
        this.okeyHits.push({ mesh: ch, kind: 'okey_btn', action: ch.userData.okeyBtn as string });
      }
    }

    // 3) Enlarged & illuminated CENTER DRAW STACK ("DESTE — TAŞ ÇEK") + indicator tile
    const deckCount = this.okeyState?.deckCount ?? 42;
    const isDrawPhase = Boolean(this.okeyState?.isMyTurn && this.okeyState.phase === 'draw');
    const deckBaseX = -0.14;
    const deckBaseZ = -0.02;

    // Glowing brass pedestal rim under center draw stack
    const deckRim = new THREE.Mesh(
      new THREE.RingGeometry(0.105, 0.142, 28),
      this.deckRimMat
    );
    deckRim.rotation.x = -Math.PI / 2;
    deckRim.position.set(deckBaseX, 0.795, deckBaseZ);
    this.okeyDeckRimMesh = deckRim;
    this.okeyCenterGroup.add(deckRim);

    const stackLayers = Math.max(1, Math.min(8, Math.ceil(deckCount / 6)));
    for (let l = 0; l < stackLayers; l++) {
      const m = new THREE.Mesh(this.okeyCenterTileGeo, this.tileSideMat);
      m.rotation.x = -Math.PI / 2;
      m.position.set(deckBaseX, 0.808 + l * 0.025, deckBaseZ);
      m.castShadow = l === stackLayers - 1;
      this.okeyCenterGroup.add(m);
    }

    // Top deck face label plaque (reuses texture/material cleanly, no premature dispose)
    const deckKey = `${deckCount}_${isDrawPhase ? 1 : 0}`;
    if (!this.okeyDeckLabelMat) {
      this.okeyDeckLabelTex = makeLabelTexture(
        `DESTE · ${deckCount}`,
        isDrawPhase ? PALETTE.pine : PALETTE.charcoal,
        PALETTE.ivory,
        PALETTE.brass
      );
      this.okeyDeckLabelMat = this.trackMat(
        new THREE.MeshStandardMaterial({
          map: this.okeyDeckLabelTex,
          emissiveMap: this.okeyDeckLabelTex,
          emissive: new THREE.Color('#D4A259'),
          emissiveIntensity: isDrawPhase ? 0.6 : 0.28,
          roughness: 0.35,
        })
      );
      this.okeyDeckLabelKey = deckKey;
    } else if (deckKey !== this.okeyDeckLabelKey) {
      const next = makeLabelTexture(
        `DESTE · ${deckCount}`,
        isDrawPhase ? PALETTE.pine : PALETTE.charcoal,
        PALETTE.ivory,
        PALETTE.brass
      );
      this.okeyDeckLabelMat.map = next;
      this.okeyDeckLabelMat.emissiveMap = next;
      this.okeyDeckLabelMat.emissiveIntensity = isDrawPhase ? 0.6 : 0.28;
      this.okeyDeckLabelMat.needsUpdate = true;
      this.okeyDeckLabelTex?.dispose();
      this.okeyDeckLabelTex = next;
      this.okeyDeckLabelKey = deckKey;
    }
    const deckLabel = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.095), this.okeyDeckLabelMat);
    deckLabel.rotation.x = -Math.PI / 2;
    deckLabel.position.set(deckBaseX, 0.797, deckBaseZ + 0.145);
    this.okeyCenterGroup.add(deckLabel);

    // Generous invisible Raycaster hitbox for center draw stack
    const deckHit = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.3, 0.4), this.invisibleHitMat);
    deckHit.position.set(deckBaseX, 0.91, deckBaseZ + 0.04);
    this.okeyCenterGroup.add(deckHit);
    this.okeyHits.push({ mesh: deckHit, kind: 'okey_deck' });

    const indicator = this.okeyState?.indicator ?? { id: 'ind_pv', color: 'blue', number: 7 };
    const indMesh = new THREE.Mesh(
      this.okeyCenterTileGeo,
      this.getOkeyTileMaterial(indicator.color, indicator.number, false)
    );
    indMesh.rotation.x = -Math.PI / 2;
    indMesh.position.set(0.16, 0.822, deckBaseZ);
    indMesh.castShadow = true;
    this.okeyCenterGroup.add(indMesh);

    const indLabel = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.075), this.okeyIndLabelMat);
    indLabel.rotation.x = -Math.PI / 2;
    indLabel.position.set(0.16, 0.797, deckBaseZ + 0.145);
    this.okeyCenterGroup.add(indLabel);

    // 4) Enlarged & illuminated LEFT-PLAYER DISCARD PILE ("YANDAN AL")
    const prevTile = this.okeyState?.prevDiscardTile ?? null;
    const prevX = -0.56;
    const prevZ = 0.22;

    const prevRim = new THREE.Mesh(
      new THREE.RingGeometry(0.105, 0.142, 28),
      this.prevRimMat
    );
    prevRim.rotation.x = -Math.PI / 2;
    prevRim.position.set(prevX, 0.795, prevZ);
    this.okeyPrevRimMesh = prevRim;
    this.okeyCenterGroup.add(prevRim);

    const prevPad = new THREE.Mesh(
      new THREE.PlaneGeometry(0.21, 0.26),
      prevTile ? this.highlightMat : this.padDimMat
    );
    prevPad.rotation.x = -Math.PI / 2;
    prevPad.position.set(prevX, 0.793, prevZ);
    this.okeyCenterGroup.add(prevPad);

    if (prevTile) {
      const pm = new THREE.Mesh(
        this.okeyCenterTileGeo,
        this.getOkeyTileMaterial(prevTile.color, prevTile.number, false)
      );
      pm.rotation.x = -Math.PI / 2;
      pm.position.set(prevX, 0.818, prevZ);
      pm.castShadow = true;
      this.okeyCenterGroup.add(pm);
    }

    const prevLabel = new THREE.Mesh(new THREE.PlaneGeometry(0.26, 0.082), this.okeyPrevLabelMat);
    prevLabel.rotation.x = -Math.PI / 2;
    prevLabel.position.set(prevX, 0.797, prevZ + 0.17);
    this.okeyCenterGroup.add(prevLabel);

    const prevHit = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.24, 0.4), this.invisibleHitMat);
    prevHit.position.set(prevX, 0.88, prevZ + 0.02);
    this.okeyCenterGroup.add(prevHit);
    this.okeyHits.push({ mesh: prevHit, kind: 'okey_prev_discard' });

    // 5) Unmistakable glowing "TAŞ AT" drop zone directly RIGHT of the 2×14 3D ıstaka
    const discX = 0.85;
    const discZ = 0.52;
    const discardActive = this.okeySelectedSlot !== null || this.okeyDragSlot !== null;

    const discRim = new THREE.Mesh(
      new THREE.BoxGeometry(0.29, 0.036, 0.38),
      this.discardRimMat
    );
    discRim.position.set(discX, 0.796, discZ);
    this.okeyDiscardRimMesh = discRim;
    this.okeyCenterGroup.add(discRim);

    const discTray = new THREE.Mesh(
      new THREE.BoxGeometry(0.25, 0.042, 0.34),
      this.discardZoneMat
    );
    discTray.position.set(discX, 0.8, discZ);
    this.okeyCenterGroup.add(discTray);

    const discPad = new THREE.Mesh(
      new THREE.PlaneGeometry(0.23, 0.29),
      discardActive ? this.highlightMat : this.padDimMat
    );
    discPad.rotation.x = -Math.PI / 2;
    discPad.position.set(discX, 0.823, discZ);
    this.okeyCenterGroup.add(discPad);

    const discLabel = new THREE.Mesh(new THREE.PlaneGeometry(0.26, 0.088), this.okeyDiscardLabelMat);
    discLabel.rotation.x = -Math.PI / 2;
    discLabel.position.set(discX, 0.825, discZ + 0.195);
    this.okeyCenterGroup.add(discLabel);

    const mySeat = this.okeyState?.seatIndex ?? 0;
    const myDiscard = this.okeyState?.discardPiles?.[mySeat] ?? null;
    if (myDiscard) {
      const dm = new THREE.Mesh(
        this.okeyCenterTileGeo,
        this.getOkeyTileMaterial(myDiscard.color, myDiscard.number, false)
      );
      dm.rotation.x = -Math.PI / 2;
      dm.position.set(discX, 0.838, discZ);
      dm.castShadow = true;
      this.okeyCenterGroup.add(dm);
    }

    // Generous elevated hitbox covering the entire TAŞ AT tray and drop zone above it
    const discHit = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.32, 0.48), this.invisibleHitMat);
    discHit.position.set(discX, 0.92, discZ);
    this.okeyCenterGroup.add(discHit);
    this.okeyHits.push({ mesh: discHit, kind: 'okey_discard_zone' });

    // 6) Render opened 101 Okey Table Melds flat on the northern green baize (clickable for İşlek Taş lay-off!)
    const tableMelds = this.okeyState?.tableMelds ?? [];
    if (tableMelds.length > 0) {
      let curX = -0.56;
      let curZ = -0.52;
      const tileStep = 0.056;
      const rowStep = 0.105;
      const maxX = 0.56;

      for (const meld of tableMelds) {
        const meldW = meld.tiles.length * tileStep;
        if (curX + meldW > maxX && curX > -0.55) {
          curX = -0.56;
          curZ += rowStep;
        }
        const startX = curX;
        for (let ti = 0; ti < meld.tiles.length; ti++) {
          const mt = meld.tiles[ti];
          const isOkeyMark = Boolean(
            okeyDef && !mt.isFake && mt.color === okeyDef.color && mt.number === okeyDef.number
          );
          const mesh = new THREE.Mesh(
            this.okeyTileGeo,
            this.getOkeyTileMaterial(mt.color, mt.number, isOkeyMark)
          );
          mesh.rotation.x = -Math.PI / 2;
          mesh.scale.setScalar(0.64);
          mesh.position.set(curX + tileStep * 0.5, 0.798, curZ);
          mesh.castShadow = false;
          this.okeyCenterGroup.add(mesh);
          curX += tileStep;
        }

        // Clickable hitbox over the opened meld so players can click directly to lay off a selected tile!
        const meldHit = new THREE.Mesh(
          new THREE.BoxGeometry(Math.max(0.12, meldW + 0.02), 0.06, 0.095),
          this.invisibleHitMat
        );
        meldHit.position.set(startX + meldW * 0.5, 0.81, curZ);
        this.okeyCenterGroup.add(meldHit);
        this.okeyHits.push({ mesh: meldHit, kind: 'okey_meld', meldId: meld.id });

        curX += 0.055; // clean gap between separate opened melds
      }
    }

    // Tiny opponent dummy racks facing inward for table warmth
    const oppPositions: Array<[number, number, number]> = [
      [0.64, 0.84, -0.02],
      [0, 0.84, -0.64],
      [-0.64, 0.84, -0.02],
    ];
    oppPositions.forEach(([ox, oy, oz], idx) => {
      const dummyRack = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.11, 0.04), this.walnutDarkMat);
      dummyRack.position.set(ox, oy, oz);
      dummyRack.rotation.y = idx === 0 ? -Math.PI / 2 : idx === 1 ? 0 : Math.PI / 2;
      this.okeyCenterGroup.add(dummyRack);
    });
  }

  // ─── TAVLA RENDER ────────────────────────────────────────────────────────

  private renderTavlaBoard(): void {
    this.clearDynamicGroup(this.tavlaCheckersGroup);
    this.clearDynamicGroup(this.tavlaHighlightsGroup);
    this.tavlaHits = [];

    const board = this.tavlaState?.board ?? {
      points: (() => {
        const p = new Array<number>(24).fill(0);
        p[23] = 2; p[12] = 5; p[7] = 3; p[5] = 5;
        p[0] = -2; p[11] = -5; p[16] = -3; p[18] = -5;
        return p;
      })(),
      bar: { white: 0, black: 0 },
      off: { white: 0, black: 0 },
    };

    const legal = this.tavlaState?.legalMoves ?? [];
    const legalFroms = new Set(legal.map((m) => m.from));
    const legalTos =
      this.tavlaSelectedFrom !== null
        ? new Set(legal.filter((m) => m.from === this.tavlaSelectedFrom).map((m) => m.to))
        : new Set<number | 'off'>();

    // Render 24 points with checkers & invisible click targets
    const ptHitGeo = new THREE.PlaneGeometry(0.088, 0.36);
    const ptHitMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false });
    for (let i = 0; i < 24; i++) {
      const { x, zBase, dirZ } = this.getTavlaPointCoords(i);
      const countRaw = board.points[i] ?? 0;
      const absCount = Math.abs(countRaw);
      const isWhite = countRaw > 0;
      const mat = isWhite ? this.ivoryMat : this.charcoalMat;

      // Invisible triangle hit area
      const hitPlane = new THREE.Mesh(ptHitGeo, ptHitMat);
      hitPlane.rotation.x = -Math.PI / 2;
      hitPlane.position.set(x, 0.802, zBase + dirZ * 0.16);
      this.tavlaHighlightsGroup.add(hitPlane);
      this.tavlaHits.push({ mesh: hitPlane, kind: 'tavla_point', index: i });

      // Highlight legal source or destination point
      const isDest = legalTos.has(i);
      const isSel = this.tavlaSelectedFrom === i;
      const isSource = this.tavlaSelectedFrom === null && this.tavlaState?.isMyTurn && legalFroms.has(i);
      if (isDest || isSel || isSource) {
        const ring = new THREE.Mesh(
          new THREE.RingGeometry(0.038, 0.056, 20),
          isSel ? this.selectedMat : this.highlightMat
        );
        ring.rotation.x = -Math.PI / 2;
        ring.position.set(x, 0.804, zBase + dirZ * 0.02);
        this.tavlaHighlightsGroup.add(ring);
      }

      // 3D wooden checkers stacked cleanly (vertical layering if > 5)
      for (let c = 0; c < absCount; c++) {
        const slot = c % 5;
        const tier = Math.floor(c / 5);
        const checker = new THREE.Mesh(this.checkerGeo, mat);
        checker.position.set(x, 0.808 + tier * 0.021, zBase + dirZ * slot * 0.08);
        checker.castShadow = true;
        this.tavlaCheckersGroup.add(checker);
        this.tavlaHits.push({ mesh: checker, kind: 'tavla_point', index: i });
      }
    }

    // Bar checkers
    for (let w = 0; w < board.bar.white; w++) {
      const m = new THREE.Mesh(this.checkerGeo, this.ivoryMat);
      m.position.set(0, 0.818 + w * 0.021, 0.12);
      this.tavlaCheckersGroup.add(m);
      this.tavlaHits.push({ mesh: m, kind: 'tavla_bar' });
    }
    for (let b = 0; b < board.bar.black; b++) {
      const m = new THREE.Mesh(this.checkerGeo, this.charcoalMat);
      m.position.set(0, 0.818 + b * 0.021, -0.12);
      this.tavlaCheckersGroup.add(m);
      this.tavlaHits.push({ mesh: m, kind: 'tavla_bar' });
    }

    // Bear-off tray checkers & target ring
    for (let w = 0; w < board.off.white; w++) {
      const m = new THREE.Mesh(this.checkerGeo, this.ivoryMat);
      m.scale.set(0.85, 0.85, 0.85);
      m.position.set(0.73, 0.798 + Math.floor(w / 5) * 0.018, 0.36 - (w % 5) * 0.07);
      this.tavlaCheckersGroup.add(m);
    }
    for (let b = 0; b < board.off.black; b++) {
      const m = new THREE.Mesh(this.checkerGeo, this.charcoalMat);
      m.scale.set(0.85, 0.85, 0.85);
      m.position.set(0.73, 0.798 + Math.floor(b / 5) * 0.018, -0.36 + (b % 5) * 0.07);
      this.tavlaCheckersGroup.add(m);
    }

    if (legalTos.has('off')) {
      const offHit = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.03, 0.86), this.highlightMat);
      offHit.position.set(0.73, 0.79, 0);
      this.tavlaHighlightsGroup.add(offHit);
      this.tavlaHits.push({ mesh: offHit, kind: 'tavla_off' });
    }

    // Register dice clicks
    if (this.tavlaDiceMeshes) {
      this.tavlaHits.push({ mesh: this.tavlaDiceMeshes[0], kind: 'tavla_dice' });
      this.tavlaHits.push({ mesh: this.tavlaDiceMeshes[1], kind: 'tavla_dice' });
      const d = this.tavlaState?.dice ?? [6, 5];
      this.orientDieToValue(this.tavlaDiceMeshes[0], d[0]);
      this.orientDieToValue(this.tavlaDiceMeshes[1], d[1]);
    }
  }

  private orientDieToValue(die: THREE.Mesh, val: number): void {
    // BoxGeometry material indices: 0=+X(1), 1=-X(2), 2=+Y(3), 3=-Y(4), 4=+Z(5), 5=-Z(6)
    const rotMap: Record<number, [number, number, number]> = {
      1: [0, 0, Math.PI / 2],
      2: [0, 0, -Math.PI / 2],
      3: [0, 0, 0],
      4: [Math.PI, 0, 0],
      5: [-Math.PI / 2, 0, 0],
      6: [Math.PI / 2, 0, 0],
    };
    const r = rotMap[val] ?? [0, 0, 0];
    die.rotation.set(r[0], r[1], r[2]);
  }

  // ─── CARD TABLE RENDER (PİŞTİ & BATAK) ───────────────────────────────────

  private seedPreviewCards(): void {
    this.cardState = {
      gameType: 'pisti',
      status: 'waiting',
      centerCount: 4,
      centerTopCard: { id: 'pv_top', suit: 'diamonds', rank: 10 },
      myHand: [
        { id: 'pv_c1', suit: 'spades', rank: 1 },
        { id: 'pv_c2', suit: 'hearts', rank: 11 },
        { id: 'pv_c3', suit: 'clubs', rank: 2 },
        { id: 'pv_c4', suit: 'diamonds', rank: 10 },
      ],
      legalCardIds: ['pv_c1', 'pv_c2', 'pv_c3', 'pv_c4'],
      isMyTurn: false,
    };
    this.renderCardTable();
  }

  private renderCardTable(): void {
    this.clearDynamicGroup(this.cardHandGroup);
    this.clearDynamicGroup(this.cardCenterGroup);
    this.cardHandMeshes.clear();
    this.cardHits = [];

    const state = this.cardState;
    if (!state) return;

    const gt = state.gameType === 'batak' ? 'batak' : 'pisti';
    const occupied = (state.seats ?? []).filter((s) => s.occupied).length;
    const needed = gt === 'batak' ? 4 : 2;
    const canStart = state.status !== 'playing' && occupied >= needed;

    // Update 3D status plaque text only when changed
    const plaqueText =
      state.status === 'playing'
        ? state.isMyTurn
          ? 'SIRA SENDE!'
          : `${gt === 'batak' ? 'BATAK' : 'PİŞTİ'} · OYUN SÜRÜYOR`
        : state.status === 'finished'
          ? 'EL BİTTİ · TEKRAR BAŞLAT'
          : occupied >= needed
            ? `${occupied} OYUNCU · BAŞLAT!`
            : `BEKLENİYOR (${occupied}/${needed})`;
    if (this.cardStatusPlaneMat && plaqueText !== this.cardStatusKey) {
      this.cardStatusKey = plaqueText;
      const next = makeLabelTexture(
        plaqueText,
        state.isMyTurn || canStart ? PALETTE.pine : PALETTE.charcoal,
        PALETTE.ivory,
        PALETTE.brass
      );
      this.cardStatusPlaneMat.map = next;
      this.cardStatusPlaneMat.emissiveMap = next;
      this.cardStatusPlaneMat.needsUpdate = true;
      this.cardStatusTex?.dispose();
      this.cardStatusTex = next;
    }

    // Show clickable BAŞLAT brass pad when waiting or finished
    if (this.cardStartBtnGroup) {
      this.cardStartBtnGroup.visible = state.status !== 'playing';
      for (const ch of this.cardStartBtnGroup.children) {
        if (ch.userData.cardStartBtn) {
          this.cardHits.push({ mesh: ch, kind: 'card_start_btn' });
        }
      }
    }

    // 1) Deck stack (for Pişti)
    const deckCount = state.deckCount ?? 0;
    if (deckCount > 0) {
      const layers = Math.max(1, Math.min(8, Math.ceil(deckCount / 6)));
      for (let i = 0; i < layers; i++) {
        const dc = new THREE.Mesh(this.cardGeo, this.cardBackMat);
        dc.position.set(-0.36, 0.785 + i * 0.006, 0);
        dc.castShadow = i === layers - 1;
        this.cardCenterGroup.add(dc);
      }
    }

    // 2) Center pile (Pişti) or Current Trick (Batak)
    if (state.gameType === 'batak' && state.currentTrick && state.currentTrick.length > 0) {
      const offsets: Array<[number, number, number]> = [
        [0, 0.16, 0],
        [0.2, 0, Math.PI / 2],
        [0, -0.16, Math.PI],
        [-0.2, 0, -Math.PI / 2],
      ];
      state.currentTrick.forEach((tc, i) => {
        const [ox, oz, ry] = offsets[i % 4];
        const face = this.getCardFaceMaterial(tc.card.suit, tc.card.rank);
        const m = new THREE.Mesh(this.cardGeo, [
          this.tileSideMat, this.tileSideMat, face, this.cardBackMat, this.tileSideMat, this.tileSideMat,
        ]);
        m.position.set(ox, 0.79 + i * 0.006, oz);
        m.rotation.y = ry;
        m.castShadow = true;
        this.cardCenterGroup.add(m);
      });
    } else if (state.centerTopCard) {
      const stack = Math.max(1, Math.min(6, state.centerCount ?? 1));
      for (let i = 0; i < stack - 1; i++) {
        const b = new THREE.Mesh(this.cardGeo, this.cardBackMat);
        b.position.set((i % 2 - 0.5) * 0.016, 0.785 + i * 0.005, (i - 1) * 0.01);
        b.rotation.y = (i - 1.5) * 0.1;
        this.cardCenterGroup.add(b);
      }
      const face = this.getCardFaceMaterial(state.centerTopCard.suit, state.centerTopCard.rank);
      const topCard = new THREE.Mesh(this.cardGeo, [
        this.tileSideMat, this.tileSideMat, face, this.cardBackMat, this.tileSideMat, this.tileSideMat,
      ]);
      topCard.position.set(0, 0.792 + stack * 0.005, 0);
      topCard.castShadow = true;
      this.cardCenterGroup.add(topCard);
    }

    // 3) Player's fanned 3D hand cleanly facing camera at eye-level with readable suits/ranks & generous hitboxes
    const hand = state.myHand ?? [];
    const legalSet = new Set(state.legalCardIds ?? []);
    const n = hand.length;
    const fanSpread = n > 6 ? 1.24 : Math.min(0.76, Math.max(0.28, (n - 1) * 0.22));

    hand.forEach((card, i) => {
      const frac = n <= 1 ? 0 : i / (n - 1) - 0.5;
      const isLegal = Boolean(state.isMyTurn && legalSet.has(card.id));
      const isHovered = this.hoveredCardId === card.id;
      const face = this.getCardFaceMaterial(card.suit, card.rank);
      const mesh = new THREE.Mesh(this.cardGeo, [
        this.tileSideMat, this.tileSideMat, face, this.cardBackMat, this.tileSideMat, this.tileSideMat,
      ]);
      const baseX = frac * fanSpread;
      const baseZ = 0.68 + Math.abs(frac) * 0.09;
      const baseY = 1.0 + (isLegal ? 0.032 : 0) + i * 0.004;
      mesh.position.set(baseX, baseY + (isHovered ? 0.06 : 0), baseZ);
      // Angled cleanly straight toward eye-level camera (+Z)
      mesh.rotation.set(0.94, 0, -frac * 0.2);
      mesh.castShadow = true;
      mesh.userData = { cardId: card.id };
      this.cardHandGroup.add(mesh);
      this.cardHandMeshes.set(card.id, { mesh, baseY });

      // Generous invisible hitbox matching the fanned card
      const hitMesh = new THREE.Mesh(this.cardHitGeo, this.invisibleHitMat);
      hitMesh.position.copy(mesh.position);
      hitMesh.rotation.copy(mesh.rotation);
      hitMesh.userData = { cardId: card.id };
      this.cardHandGroup.add(hitMesh);
      this.cardHits.push({ mesh: hitMesh, kind: 'card_hand', cardId: card.id });

      if (isLegal) {
        const dot = new THREE.Mesh(new THREE.CircleGeometry(0.014, 12), this.highlightMat);
        dot.position.set(baseX, 0.87, baseZ + 0.1);
        dot.rotation.x = -Math.PI / 2;
        this.cardHandGroup.add(dot);
      }
    });
  }

  // ─── RAYCASTER INPUT ─────────────────────────────────────────────────────

  public handlePointerDown(ndcX: number, ndcY: number, camera: THREE.Camera): boolean {
    if (!this.activeGame) return false;
    this.pointerVec.set(ndcX, ndcY);
    this.raycaster.setFromCamera(this.pointerVec, camera);

    if (this.activeGame === 'okey') {
      return this.onOkeyPointerDown();
    }
    if (this.activeGame === 'tavla') {
      return this.onTavlaPointerDown();
    }
    return this.onCardPointerDown();
  }

  public handlePointerMove(ndcX: number, ndcY: number, camera: THREE.Camera): void {
    if (!this.activeGame) return;
    this.pointerVec.set(ndcX, ndcY);
    this.raycaster.setFromCamera(this.pointerVec, camera);

    if (this.activeGame === 'okey') {
      if (this.okeyDragSlot !== null) {
        const dist = Math.hypot(ndcX - this.okeyDragStartNdc.x, ndcY - this.okeyDragStartNdc.y);
        if (!this.okeyDragMoved && dist > 0.018) {
          this.okeyDragMoved = true;
          const draggedTile = this.okeyRack[this.okeyDragSlot];
          if (draggedTile) this.showOkeyDragGhost(draggedTile);
        }
        if (this.okeyDragMoved && this.okeyDragGhost) {
          // Project cursor smoothly onto horizontal plane above table/rack
          this.okeyRackPlane.set(new THREE.Vector3(0, 1, 0), -(this.okeyGroup.position.y + 0.98));
          if (this.raycaster.ray.intersectPlane(this.okeyRackPlane, this.dragHitPoint)) {
            this.okeyDragGhost.position.set(
              THREE.MathUtils.clamp(this.dragHitPoint.x - this.okeyGroup.position.x, -0.92, 1.05),
              0.98,
              THREE.MathUtils.clamp(this.dragHitPoint.z - this.okeyGroup.position.z, -0.5, 0.9)
            );
            this.okeyDragGhost.visible = true;
          }
        }
      }

      // Hover rim highlight update (zero scene rebuilds!)
      const meshes = this.okeyHits.map((h) => h.mesh);
      const hits = this.raycaster.intersectObjects(meshes, false);
      if (hits.length > 0) {
        const rec = this.okeyHits.find((h) => h.mesh === hits[0].object);
        if (
          rec &&
          (rec.kind === 'okey_deck' || rec.kind === 'okey_prev_discard' || rec.kind === 'okey_discard_zone')
        ) {
          this.okeyHoverKind = rec.kind;
        } else {
          this.okeyHoverKind = null;
        }
      } else {
        this.okeyHoverKind = null;
      }
      return;
    }

    if (this.activeGame === 'pisti' || this.activeGame === 'batak') {
      const meshes = this.cardHits.map((h) => h.mesh);
      const hits = this.raycaster.intersectObjects(meshes, false);
      const nextId = hits.length > 0 ? (hits[0].object.userData.cardId as string | undefined) ?? null : null;
      if (nextId !== this.hoveredCardId) {
        // Lightweight hover lift without rebuilding scene or dropping click targets
        if (this.hoveredCardId) {
          const prev = this.cardHandMeshes.get(this.hoveredCardId);
          if (prev) prev.mesh.position.y = prev.baseY;
        }
        this.hoveredCardId = nextId;
        if (nextId) {
          const cur = this.cardHandMeshes.get(nextId);
          if (cur) cur.mesh.position.y = cur.baseY + 0.062;
        }
      }
    }
  }

  public handlePointerUp(ndcX: number, ndcY: number, camera: THREE.Camera): void {
    if (this.activeGame !== 'okey' || this.okeyDragSlot === null) return;
    const fromSlot = this.okeyDragSlot;
    const moved = this.okeyDragMoved;
    this.okeyDragSlot = null;
    this.okeyDragMoved = false;
    this.hideOkeyDragGhost();

    if (!moved) {
      // Tap (no drag): toggle selection or swap with previously selected slot cleanly!
      if (this.okeySelectedSlot === null) {
        this.okeySelectedSlot = fromSlot;
        this.renderOkeyScene();
      } else if (this.okeySelectedSlot === fromSlot) {
        this.okeySelectedSlot = null;
        this.renderOkeyScene();
      } else {
        this.swapOkeySlots(this.okeySelectedSlot, fromSlot);
      }
      return;
    }

    this.pointerVec.set(ndcX, ndcY);
    this.raycaster.setFromCamera(this.pointerVec, camera);
    const meshes = this.okeyHits.map((h) => h.mesh);
    const hits = this.raycaster.intersectObjects(meshes, false);

    if (hits.length > 0) {
      const rec = this.okeyHits.find((h) => h.mesh === hits[0].object);
      if (rec) {
        if (rec.kind === 'okey_meld' && rec.meldId) {
          const tile = this.okeyRack[fromSlot];
          if (tile) {
            this.callbacks.onGameAction?.('okey', this.activeTableId ?? 'okey-1', {
              type: 'layoff',
              tileId: tile.id,
              meldId: rec.meldId,
            });
            this.okeySelectedSlot = null;
          }
          return;
        }
        if (rec.kind === 'okey_discard_zone') {
          this.throwOkeySlot(fromSlot);
          return;
        }
        if ((rec.kind === 'okey_slot' || rec.kind === 'okey_tile') && typeof rec.index === 'number') {
          if (rec.index !== fromSlot) {
            this.swapOkeySlots(fromSlot, rec.index);
          }
          return;
        }
      }
    }

    // Fallback plane check: releasing dragged tile anywhere in the right-hand TAŞ AT zone discards reliably
    this.okeyRackPlane.set(new THREE.Vector3(0, 1, 0), -(this.okeyGroup.position.y + 0.85));
    if (this.raycaster.ray.intersectPlane(this.okeyRackPlane, this.dragHitPoint)) {
      const lx = this.dragHitPoint.x - this.okeyGroup.position.x;
      const lz = this.dragHitPoint.z - this.okeyGroup.position.z;
      if (lx >= 0.66 && lz >= 0.12 && lz <= 0.92) {
        this.throwOkeySlot(fromSlot);
      }
    }
  }

  private onOkeyPointerDown(): boolean {
    const meshes = this.okeyHits.map((h) => h.mesh);
    const hits = this.raycaster.intersectObjects(meshes, false);
    if (hits.length === 0) return false;

    const rec = this.okeyHits.find((h) => h.mesh === hits[0].object);
    if (!rec) return false;

    if (rec.kind === 'okey_btn' && rec.action) {
      this.triggerQuickAction(rec.action as KahvehaneQuickAction);
      return true;
    }

    if (rec.kind === 'okey_deck') {
      this.callbacks.onGameAction?.('okey', this.activeTableId ?? 'okey-1', { type: 'draw_deck' });
      return true;
    }

    if (rec.kind === 'okey_prev_discard') {
      this.callbacks.onGameAction?.('okey', this.activeTableId ?? 'okey-1', { type: 'draw_discard' });
      return true;
    }

    if (rec.kind === 'okey_meld' && rec.meldId) {
      if (this.okeySelectedSlot !== null) {
        const tile = this.okeyRack[this.okeySelectedSlot];
        if (tile) {
          this.callbacks.onGameAction?.('okey', this.activeTableId ?? 'okey-1', {
            type: 'layoff',
            tileId: tile.id,
            meldId: rec.meldId,
          });
          this.okeySelectedSlot = null;
          return true;
        }
      }
      this.callbacks.onToast?.('İşlek taş eklemek için önce ıstakadan bir taş seç!');
      return true;
    }

    if (rec.kind === 'okey_discard_zone') {
      if (this.okeySelectedSlot !== null) {
        this.throwOkeySlot(this.okeySelectedSlot);
        return true;
      }
      this.callbacks.onToast?.('Atmak için önce ıstakadan bir taş seç veya sürükle!');
      return true;
    }

    if (rec.kind === 'okey_tile' && typeof rec.index === 'number') {
      const now = performance.now();
      if (this.okeyLastClickSlot === rec.index && now - this.okeyLastClickTimeMs < 360) {
        // Double-click throws tile cleanly to discard pile
        this.okeyLastClickSlot = null;
        this.okeyDragSlot = null;
        this.throwOkeySlot(rec.index);
        return true;
      }
      this.okeyLastClickSlot = rec.index;
      this.okeyLastClickTimeMs = now;

      // Defer tap select/swap to pointerUp so dragging another tile NEVER accidentally swaps & throws the wrong tile!
      this.okeyDragSlot = rec.index;
      this.okeyDragMoved = false;
      this.okeyDragStartNdc.copy(this.pointerVec);
      return true;
    }

    if (rec.kind === 'okey_slot' && typeof rec.index === 'number') {
      if (this.okeySelectedSlot !== null) {
        this.swapOkeySlots(this.okeySelectedSlot, rec.index);
        return true;
      }
    }

    return false;
  }

  private swapOkeySlots(a: number, b: number): void {
    const tmp = this.okeyRack[a];
    this.okeyRack[a] = this.okeyRack[b];
    this.okeyRack[b] = tmp;
    this.okeySelectedSlot = null;
    this.renderOkeyScene();
  }

  private throwOkeySlot(slotIdx: number): void {
    const tile = this.okeyRack[slotIdx];
    if (!tile) return;
    this.okeySelectedSlot = null;
    this.callbacks.onGameAction?.('okey', this.activeTableId ?? 'okey-1', {
      type: 'discard',
      tileId: tile.id,
    });
  }

  private onTavlaPointerDown(): boolean {
    const meshes = this.tavlaHits.map((h) => h.mesh);
    const hits = this.raycaster.intersectObjects(meshes, false);
    if (hits.length === 0) return false;

    const rec = this.tavlaHits.find((h) => h.mesh === hits[0].object);
    if (!rec) return false;

    if (rec.kind === 'tavla_dice') {
      this.callbacks.onGameAction?.('tavla', this.activeTableId ?? 'tavla-1', { type: 'roll' });
      return true;
    }

    const legal = this.tavlaState?.legalMoves ?? [];
    if (!this.tavlaState?.isMyTurn) return true;

    if (rec.kind === 'tavla_bar') {
      if (legal.some((m) => m.from === 'bar')) {
        this.tavlaSelectedFrom = 'bar';
        this.renderTavlaBoard();
      }
      return true;
    }

    if (rec.kind === 'tavla_off' && this.tavlaSelectedFrom !== null) {
      const move = legal.find((m) => m.from === this.tavlaSelectedFrom && m.to === 'off');
      if (move) {
        this.callbacks.onGameAction?.('tavla', this.activeTableId ?? 'tavla-1', {
          type: 'move',
          from: move.from,
          to: 'off',
          die: move.die,
        });
        this.tavlaSelectedFrom = null;
      }
      return true;
    }

    if (rec.kind === 'tavla_point' && typeof rec.index === 'number') {
      if (this.tavlaSelectedFrom !== null) {
        const move = legal.find((m) => m.from === this.tavlaSelectedFrom && m.to === rec.index);
        if (move) {
          this.callbacks.onGameAction?.('tavla', this.activeTableId ?? 'tavla-1', {
            type: 'move',
            from: move.from,
            to: move.to,
            die: move.die,
          });
          this.tavlaSelectedFrom = null;
          return true;
        }
      }
      if (legal.some((m) => m.from === rec.index)) {
        this.tavlaSelectedFrom = this.tavlaSelectedFrom === rec.index ? null : rec.index;
        this.renderTavlaBoard();
      } else {
        this.tavlaSelectedFrom = null;
        this.renderTavlaBoard();
      }
      return true;
    }

    return false;
  }

  private onCardPointerDown(): boolean {
    const meshes = this.cardHits.map((h) => h.mesh);
    const hits = this.raycaster.intersectObjects(meshes, false);
    if (hits.length === 0) return false;

    const rec = this.cardHits.find((h) => h.mesh === hits[0].object);
    if (!rec) return false;

    const gt = this.activeGame === 'batak' ? 'batak' : 'pisti';
    const tableId = this.activeTableId ?? `${gt}-1`;

    if (rec.kind === 'card_start_btn') {
      this.callbacks.onGameAction?.(gt, tableId, { type: 'start' });
      return true;
    }

    if (rec.kind === 'card_hand' && rec.cardId) {
      if (this.cardState?.status === 'waiting') {
        this.callbacks.onToast?.('Oyun henüz başlamadı. Masadaki BAŞLAT butonuna tıkla!');
        return true;
      }
      this.callbacks.onGameAction?.(gt, tableId, {
        type: 'play_card',
        cardId: rec.cardId,
      });
      return true;
    }
    return false;
  }

  // ─── UPDATE & SMOOTH FOCUSED 3D CAMERA ───────────────────────────────────

  public update(dtRaw: number, camera?: THREE.Camera): void {
    const dt = Math.min(0.05, Math.max(0.001, dtRaw));
    this.clockSec += dt;

    // Animate Tavla dice tumble cleanly when rolled
    if (this.tavlaDiceMeshes && this.tavlaDiceTumbleSec > 0) {
      this.tavlaDiceTumbleSec = Math.max(0, this.tavlaDiceTumbleSec - dt);
      const t = this.tavlaDiceTumbleSec;
      const bounceY = Math.abs(Math.sin(t * 22)) * 0.14 * (t / 0.62);
      this.tavlaDiceMeshes[0].position.y = 0.824 + bounceY;
      this.tavlaDiceMeshes[1].position.y = 0.824 + bounceY * 0.85;
      if (t > 0.02) {
        this.tavlaDiceMeshes[0].rotation.x += dt * 19;
        this.tavlaDiceMeshes[0].rotation.z += dt * 14;
        this.tavlaDiceMeshes[1].rotation.x += dt * 16;
        this.tavlaDiceMeshes[1].rotation.y += dt * 21;
      } else {
        const d = this.tavlaState?.dice ?? [6, 5];
        this.orientDieToValue(this.tavlaDiceMeshes[0], d[0]);
        this.orientDieToValue(this.tavlaDiceMeshes[1], d[1]);
        this.tavlaDiceMeshes[0].position.y = 0.824;
        this.tavlaDiceMeshes[1].position.y = 0.824;
      }
    }

    // Gentle highlight breathing & glowing brass hover rims
    const pulse = 0.5 + 0.5 * Math.sin(this.clockSec * 4.5);
    this.highlightMat.opacity = 0.56 + Math.sin(this.clockSec * 4.5) * 0.2;

    const isDrawTurn = Boolean(this.okeyState?.isMyTurn && this.okeyState.phase === 'draw');
    const hasTileReady = this.okeySelectedSlot !== null || this.okeyDragSlot !== null;
    this.deckRimMat.emissiveIntensity =
      this.okeyHoverKind === 'okey_deck' ? 1.85 : isDrawTurn ? 0.9 + pulse * 0.75 : 0.4;
    if (this.okeyDeckRimMesh) {
      this.okeyDeckRimMesh.scale.setScalar(this.okeyHoverKind === 'okey_deck' ? 1.12 : isDrawTurn ? 1 + pulse * 0.06 : 1);
    }
    const canSide = Boolean(this.okeyState?.prevDiscardTile);
    this.prevRimMat.emissiveIntensity =
      this.okeyHoverKind === 'okey_prev_discard' ? 1.85 : canSide && isDrawTurn ? 0.8 + pulse * 0.65 : 0.35;
    if (this.okeyPrevRimMesh) {
      this.okeyPrevRimMesh.scale.setScalar(this.okeyHoverKind === 'okey_prev_discard' ? 1.12 : 1);
    }
    this.discardRimMat.emissiveIntensity =
      this.okeyHoverKind === 'okey_discard_zone' ? 2.1 : hasTileReady ? 1.05 + pulse * 0.85 : 0.42;
    this.discardZoneMat.emissiveIntensity =
      this.okeyHoverKind === 'okey_discard_zone' ? 0.95 : hasTileReady ? 0.52 + pulse * 0.32 : 0.24;
    if (this.okeyDiscardRimMesh) {
      this.okeyDiscardRimMesh.scale.setScalar(this.okeyHoverKind === 'okey_discard_zone' ? 1.08 : 1);
    }

    // Pulse card table BAŞLAT brass pad when ready to start
    if (this.cardStartBtnGroup?.visible) {
      const occ = (this.cardState?.seats ?? []).filter((s) => s.occupied).length;
      const need = this.cardState?.gameType === 'batak' ? 4 : 2;
      this.cardStartMat.emissiveIntensity = occ >= need ? 0.85 + pulse * 0.7 : 0.28;
    }

    if (!this.activeGame || !camera) return;

    // Smooth cinematic over-the-shoulder table focus camera
    const targetPos = new THREE.Vector3();
    const targetLook = new THREE.Vector3();

    if (this.activeGame === 'okey') {
      const p = this.okeyGroup.position;
      targetPos.set(p.x + 0.08, p.y + 1.82, p.z + 1.72);
      targetLook.set(p.x + 0.08, p.y + 0.88, p.z + 0.24);
    } else if (this.activeGame === 'tavla') {
      const p = this.tavlaGroup.position;
      targetPos.set(p.x, p.y + 1.98, p.z + 0.92);
      targetLook.set(p.x + 0.04, p.y + 0.78, p.z);
    } else {
      const p = this.cardGroup.position;
      targetPos.set(p.x, p.y + 1.58, p.z + 1.48);
      targetLook.set(p.x, p.y + 0.92, p.z + 0.22);
    }

    if (!this.camInitialized) {
      this.camPos.copy(targetPos);
      this.camLook.copy(targetLook);
      this.camInitialized = true;
    } else {
      const alpha = Math.min(1, dt * 6.5);
      this.camPos.lerp(targetPos, alpha);
      this.camLook.lerp(targetLook, alpha);
    }

    camera.position.copy(this.camPos);
    camera.lookAt(this.camLook);
  }

  public dispose(): void {
    this.hideOkeyDragGhost();
    this.clearDynamicGroup(this.okeyRackTilesGroup);
    this.clearDynamicGroup(this.okeyCenterGroup);
    this.clearDynamicGroup(this.tavlaCheckersGroup);
    this.clearDynamicGroup(this.tavlaHighlightsGroup);
    this.clearDynamicGroup(this.cardHandGroup);
    this.clearDynamicGroup(this.cardCenterGroup);

    this.cardStatusTex?.dispose();
    this.okeyDeckLabelTex?.dispose();
    this.okeyPrevLabelTex?.dispose();
    this.okeyDiscardLabelTex?.dispose();
    this.okeyIndLabelTex?.dispose();
    for (const g of this.sharedGeos) g.dispose();
    for (const m of this.sharedMats) m.dispose();
    for (const t of this.extraTextures) t.dispose();
    for (const t of this.okeyTexCache.values()) t.dispose();
    for (const t of this.cardTexCache.values()) t.dispose();
    this.okeyTexCache.clear();
    this.cardTexCache.clear();

    this.group.parent?.remove(this.group);
  }
}
