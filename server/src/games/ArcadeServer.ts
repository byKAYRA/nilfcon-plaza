import crypto from 'node:crypto';
import type { GameTableSummary, MiniGameType } from '@nilfcon/shared';

export const DISCONNECT_GRACE_MS = 90_000;

export interface GameModuleActionResult {
  ok: boolean;
  seatIndex?: number;
  error?: string;
  changedTableIds?: string[];
}

export interface IGameModule {
  gameTypes: MiniGameType[];
  join(
    tableId: string,
    gameType: MiniGameType,
    playerId: string,
    playerName: string,
    preferredSeat?: number
  ): GameModuleActionResult;
  leave(tableId: string, playerId: string): GameModuleActionResult;
  disconnect(playerId: string): { tableId: string; playerIds: string[] }[];
  reconnect(playerId: string): { tableId: string; playerIds: string[] }[];
  action(
    tableId: string,
    playerId: string,
    payload: Record<string, unknown>
  ): GameModuleActionResult;
  getTableSummaries(): GameTableSummary[];
  getStateForPlayer(tableId: string, playerId: string): Record<string, unknown> | null;
  tick?(dtSec: number, nowMs: number): { tableId: string; playerIds: string[] }[];
}

export type ArcadeMode = 'pvp' | 'solo_practice';
export type ArcadeEventKind =
  | 'none'
  | 'start'
  | 'hit'
  | 'wall'
  | 'goal'
  | 'practice_target'
  | 'match_end';

export interface ArcadeSeat {
  playerId: string;
  name: string;
  seatIndex: number;
  connected: boolean;
  disconnectedAtMs: number | null;
}

// ─── AIR HOCKEY CONSTANTS ──────────────────────────────────────────────────

export const AH_WIDTH = 600;
export const AH_HEIGHT = 960;
export const AH_GOAL_WIDTH = 216;
export const AH_PUCK_RADIUS = 20;
export const AH_MALLET_RADIUS = 34;
export const AH_WIN_SCORE = 7;
export const AH_PRACTICE_WALL_Y = 128;
export const AH_TARGET_HALF_W = 86;

const AH_MAX_PUCK_SPEED = 1420;
const AH_MAX_MALLET_SPEED = 2100;
const AH_SUBSTEPS = 4; // 4×240Hz continuous swept sub-steps -> zero puck-through-mallet tunneling!
const AH_FRICTION_PER_SEC = 0.22; // gentle air-cushion drag (exp decay)
const AH_WALL_RESTITUTION = 0.9;
const AH_PADDLE_RESTITUTION = 0.96;
const AH_GOAL_PAUSE_SEC = 1.25;

export interface AirHockeyPaddleState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  targetX: number;
  targetY: number;
}

export interface AirHockeyState {
  gameType: 'airhockey';
  tableId: string;
  label: string;
  mode: ArcadeMode;
  status: 'waiting' | 'playing' | 'finished';
  width: number;
  height: number;
  goalWidth: number;
  puckRadius: number;
  malletRadius: number;
  winScore: number;
  practiceWallY: number;
  targetHalfW: number;
  puck: { x: number; y: number; vx: number; vy: number };
  paddles: [AirHockeyPaddleState, AirHockeyPaddleState]; // seat 0 bottom, seat 1 top
  scores: [number, number];
  winnerSeat: number | null;
  goalPauseSec: number;
  lastScorerSeat: number | null;
  practiceHits: number;
  practiceBestStreak: number;
  practiceStreak: number;
  seats: ArcadeSeat[];
  eventSeq: number;
  lastEvent: {
    kind: ArcadeEventKind;
    intensity: number;
    seat?: number;
    x?: number;
    y?: number;
  };
  mySeat: number | null;
}

// ─── FOOSBALL CONSTANTS ────────────────────────────────────────────────────

export const FB_WIDTH = 920;
export const FB_HEIGHT = 560;
export const FB_GOAL_HEIGHT = 236;
export const FB_BALL_RADIUS = 13;
export const FB_WIN_SCORE = 5;
export const FB_PRACTICE_WALL_X = FB_WIDTH - 34;
export const FB_TARGET_HALF_H = 74;

const FB_MAX_BALL_SPEED = 1420;
const FB_FRICTION_PER_SEC = 0.32;
const FB_WALL_RESTITUTION = 0.80;
const FB_GOAL_PAUSE_SEC = 1.25;
const FB_FIGURE_HALF_W = 9;
const FB_FIGURE_HALF_H = 19;
const FB_SLIDE_SPEED = 1640; // snappy, zero-lag rod response
const FB_ROD_DEADZONE = 0.8; // dampens micro pointer jitter
const FB_SPIN_DURATION = 0.18;

export type FoosballRodRole = 'gk' | 'def' | 'mid' | 'fwd';

export interface FoosballRodDef {
  rodIndex: number;
  team: 0 | 1; // 0 = pine (left -> right), 1 = crimson (right -> left)
  role: FoosballRodRole;
  x: number;
  playerCount: number;
  spacing: number;
  maxOffset: number;
}

export interface FoosballRodState extends FoosballRodDef {
  active: boolean;
  offsetY: number;
  targetOffsetY: number;
  vy: number;
  spinAngle: number;
  spinVel: number;
  kickTimer: number;
  kickDir: number; // +1 attacks right (team 0), -1 attacks left (team 1)
}

const FOOSBALL_ROD_DEFS: readonly FoosballRodDef[] = [
  // Team 0 (Pine, defends left x=0, attacks right +X) — evenly spaced, zero unreachable center dead zone!
  { rodIndex: 0, team: 0, role: 'gk', x: 70, playerCount: 1, spacing: 0, maxOffset: 94 },
  { rodIndex: 1, team: 0, role: 'def', x: 185, playerCount: 2, spacing: 186, maxOffset: 112 },
  { rodIndex: 2, team: 0, role: 'mid', x: 415, playerCount: 5, spacing: 92, maxOffset: 56 },
  { rodIndex: 3, team: 0, role: 'fwd', x: 620, playerCount: 3, spacing: 142, maxOffset: 96 },
  // Team 1 (Crimson, defends right x=FB_WIDTH, attacks left -X)
  { rodIndex: 4, team: 1, role: 'gk', x: FB_WIDTH - 70, playerCount: 1, spacing: 0, maxOffset: 94 },
  { rodIndex: 5, team: 1, role: 'def', x: FB_WIDTH - 185, playerCount: 2, spacing: 186, maxOffset: 112 },
  { rodIndex: 6, team: 1, role: 'mid', x: FB_WIDTH - 415, playerCount: 5, spacing: 92, maxOffset: 56 },
  { rodIndex: 7, team: 1, role: 'fwd', x: FB_WIDTH - 620, playerCount: 3, spacing: 142, maxOffset: 96 },
];

export interface FoosballState {
  gameType: 'foosball';
  tableId: string;
  label: string;
  mode: ArcadeMode;
  status: 'waiting' | 'playing' | 'finished';
  width: number;
  height: number;
  goalHeight: number;
  ballRadius: number;
  winScore: number;
  practiceWallX: number;
  targetHalfH: number;
  ball: { x: number; y: number; vx: number; vy: number };
  rods: FoosballRodState[];
  scores: [number, number];
  winnerSeat: number | null;
  goalPauseSec: number;
  lastScorerTeam: number | null;
  practiceHits: number;
  practiceStreak: number;
  practiceBestStreak: number;
  seats: ArcadeSeat[];
  eventSeq: number;
  lastEvent: {
    kind: ArcadeEventKind;
    intensity: number;
    team?: number;
    x?: number;
    y?: number;
  };
  mySeat: number | null;
  myTeam: 0 | 1 | null;
}

// ─── INTERNAL TABLE TYPES ──────────────────────────────────────────────────

interface AirHockeyTable {
  gameType: 'airhockey';
  tableId: string;
  label: string;
  maxPlayers: 2;
  mode: ArcadeMode;
  status: 'waiting' | 'playing' | 'finished';
  seats: ArcadeSeat[];
  puck: { x: number; y: number; vx: number; vy: number };
  paddles: [AirHockeyPaddleState, AirHockeyPaddleState];
  scores: [number, number];
  winnerSeat: number | null;
  goalPauseSec: number;
  lastScorerSeat: number | null;
  stuckTimerSec: number;
  practiceHits: number;
  practiceStreak: number;
  practiceBestStreak: number;
  eventSeq: number;
  lastEvent: AirHockeyState['lastEvent'];
}

interface FoosballTable {
  gameType: 'foosball';
  tableId: string;
  label: string;
  maxPlayers: 4;
  mode: ArcadeMode;
  status: 'waiting' | 'playing' | 'finished';
  seats: ArcadeSeat[];
  ball: { x: number; y: number; vx: number; vy: number };
  rods: FoosballRodState[];
  scores: [number, number];
  winnerSeat: number | null;
  goalPauseSec: number;
  lastScorerTeam: number | null;
  stuckTimerSec: number;
  practiceHits: number;
  practiceStreak: number;
  practiceBestStreak: number;
  eventSeq: number;
  lastEvent: FoosballState['lastEvent'];
}

type ArcadeTable = AirHockeyTable | FoosballTable;

// ─── HELPERS ───────────────────────────────────────────────────────────────

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return Math.max(min, Math.min(max, v));
}

function randomSignedFloat(minAbs: number, maxAbs: number): number {
  const scaledMin = Math.round(minAbs * 1000);
  const scaledMax = Math.round(maxAbs * 1000);
  const mag = crypto.randomInt(scaledMin, scaledMax + 1) / 1000;
  return crypto.randomInt(0, 2) === 0 ? -mag : mag;
}

function getRodPlayerYs(rod: FoosballRodState): number[] {
  const ys: number[] = [];
  const centerY = FB_HEIGHT / 2 + rod.offsetY;
  const startOffset = -((rod.playerCount - 1) * rod.spacing) / 2;
  for (let i = 0; i < rod.playerCount; i++) {
    ys.push(centerY + startOffset + i * rod.spacing);
  }
  return ys;
}

function createInitialRods(): FoosballRodState[] {
  return FOOSBALL_ROD_DEFS.map((def) => ({
    ...def,
    active: true,
    offsetY: 0,
    targetOffsetY: 0,
    vy: 0,
    spinAngle: 0,
    spinVel: 0,
    kickTimer: 0,
    kickDir: def.team === 0 ? 1 : -1,
  }));
}

function seatToTeam(seatIndex: number): 0 | 1 {
  return seatIndex % 2 === 0 ? 0 : 1;
}

// ─── SERVER MODULE ─────────────────────────────────────────────────────────

export class ArcadeServer implements IGameModule {
  public readonly gameTypes: MiniGameType[] = ['airhockey', 'foosball'];

  private readonly tables = new Map<string, ArcadeTable>();
  private readonly playerToTables = new Map<string, Set<string>>();
  private physicsAccumSec = 0;
  private readonly fixedDt = 1 / 60;

  constructor() {
    this.getOrCreateTable('airhockey-1', 'airhockey');
    this.getOrCreateTable('foosball-1', 'foosball');
  }

  private getOrCreateTable(tableId: string, gameType: MiniGameType): ArcadeTable {
    const existing = this.tables.get(tableId);
    if (existing) return existing;

    if (gameType === 'airhockey') {
      const table: AirHockeyTable = {
        gameType: 'airhockey',
        tableId,
        label: tableId === 'airhockey-1' ? 'Hava Hokeyi' : `Hava Hokeyi (${tableId})`,
        maxPlayers: 2,
        mode: 'pvp',
        status: 'waiting',
        seats: [],
        puck: { x: AH_WIDTH / 2, y: AH_HEIGHT / 2, vx: 0, vy: 0 },
        paddles: [
          { x: AH_WIDTH / 2, y: AH_HEIGHT - 120, vx: 0, vy: 0, targetX: AH_WIDTH / 2, targetY: AH_HEIGHT - 120 },
          { x: AH_WIDTH / 2, y: 120, vx: 0, vy: 0, targetX: AH_WIDTH / 2, targetY: 120 },
        ],
        scores: [0, 0],
        winnerSeat: null,
        goalPauseSec: 0,
        lastScorerSeat: null,
        stuckTimerSec: 0,
        practiceHits: 0,
        practiceStreak: 0,
        practiceBestStreak: 0,
        eventSeq: 0,
        lastEvent: { kind: 'none', intensity: 0 },
      };
      this.tables.set(tableId, table);
      return table;
    }

    const table: FoosballTable = {
      gameType: 'foosball',
      tableId,
      label: tableId === 'foosball-1' ? 'Langırt Masası' : `Langırt Masası (${tableId})`,
      maxPlayers: 4,
      mode: 'pvp',
      status: 'waiting',
      seats: [],
      ball: { x: FB_WIDTH / 2, y: FB_HEIGHT / 2, vx: 0, vy: 0 },
      rods: createInitialRods(),
      scores: [0, 0],
      winnerSeat: null,
      goalPauseSec: 0,
      lastScorerTeam: null,
      stuckTimerSec: 0,
      practiceHits: 0,
      practiceStreak: 0,
      practiceBestStreak: 0,
      eventSeq: 0,
      lastEvent: { kind: 'none', intensity: 0 },
    };
    this.tables.set(tableId, table);
    return table;
  }

  private trackPlayer(tableId: string, playerId: string): void {
    let set = this.playerToTables.get(playerId);
    if (!set) {
      set = new Set();
      this.playerToTables.set(playerId, set);
    }
    set.add(tableId);
  }

  private untrackPlayer(tableId: string, playerId: string): void {
    const set = this.playerToTables.get(playerId);
    if (!set) return;
    set.delete(tableId);
    if (set.size === 0) {
      this.playerToTables.delete(playerId);
    }
  }

  private emitEvent(
    table: ArcadeTable,
    kind: ArcadeEventKind,
    intensity: number,
    extra: { seat?: number; team?: number; x?: number; y?: number } = {}
  ): void {
    table.eventSeq += 1;
    if (table.gameType === 'airhockey') {
      table.lastEvent = {
        kind,
        intensity: clamp(intensity, 0, 1),
        seat: extra.seat,
        x: extra.x,
        y: extra.y,
      };
    } else {
      table.lastEvent = {
        kind,
        intensity: clamp(intensity, 0, 1),
        team: extra.team,
        x: extra.x,
        y: extra.y,
      };
    }
  }

  // ─── MATCH LIFECYCLE ─────────────────────────────────────────────────────

  private startAirHockeyMatch(table: AirHockeyTable, mode: ArcadeMode): void {
    table.mode = mode;
    if (mode === 'solo_practice' && table.seats.length === 1) {
      table.seats[0].seatIndex = 0;
    }
    table.status = 'playing';
    table.scores = [0, 0];
    table.winnerSeat = null;
    table.lastScorerSeat = null;
    table.goalPauseSec = 0;
    table.stuckTimerSec = 0;
    table.practiceHits = 0;
    table.practiceStreak = 0;
    table.paddles[0] = {
      x: AH_WIDTH / 2,
      y: AH_HEIGHT - 120,
      vx: 0,
      vy: 0,
      targetX: AH_WIDTH / 2,
      targetY: AH_HEIGHT - 120,
    };
    table.paddles[1] = {
      x: AH_WIDTH / 2,
      y: 120,
      vx: 0,
      vy: 0,
      targetX: AH_WIDTH / 2,
      targetY: 120,
    };
    this.serveAirHockeyPuck(table, mode === 'solo_practice' ? 0 : crypto.randomInt(0, 2));
    this.emitEvent(table, 'start', 1);
  }

  private serveAirHockeyPuck(table: AirHockeyTable, towardSeat: number): void {
    if (table.mode === 'solo_practice') {
      table.puck.x = AH_WIDTH / 2 + randomSignedFloat(12, 70);
      table.puck.y = AH_HEIGHT * 0.48;
      table.puck.vx = randomSignedFloat(120, 240);
      table.puck.vy = crypto.randomInt(240, 340);
      return;
    }
    table.puck.x = AH_WIDTH / 2;
    table.puck.y = towardSeat === 0 ? AH_HEIGHT * 0.56 : AH_HEIGHT * 0.44;
    table.puck.vx = randomSignedFloat(60, 140);
    table.puck.vy = (towardSeat === 0 ? 1 : -1) * crypto.randomInt(120, 210);
  }

  private startFoosballMatch(table: FoosballTable, mode: ArcadeMode): void {
    table.mode = mode;
    if (mode === 'solo_practice' && table.seats.length === 1) {
      table.seats[0].seatIndex = 0;
    }
    table.status = 'playing';
    table.scores = [0, 0];
    table.winnerSeat = null;
    table.lastScorerTeam = null;
    table.goalPauseSec = 0;
    table.stuckTimerSec = 0;
    table.practiceHits = 0;
    table.practiceStreak = 0;
    table.rods = createInitialRods();
    if (mode === 'solo_practice') {
      for (const rod of table.rods) {
        if (rod.team === 1) {
          rod.active = false;
        }
      }
    }
    this.serveFoosballBall(table, mode === 'solo_practice' ? 0 : crypto.randomInt(0, 2));
    this.emitEvent(table, 'start', 1);
  }

  private serveFoosballBall(table: FoosballTable, towardTeam: number): void {
    table.ball.y = FB_HEIGHT / 2 + randomSignedFloat(10, 42);
    if (table.mode === 'solo_practice') {
      // Feed ball straight toward player's midfield/forward line without AI
      table.ball.x = FB_WIDTH * 0.58;
      table.ball.vx = -260;
      table.ball.vy = randomSignedFloat(100, 180);
    } else {
      // PvP kickoff: roll immediately into the kickoff team's midfield rod reach (zero unreachable center!)
      const dirX = towardTeam === 0 ? -1 : 1;
      table.ball.x = FB_WIDTH / 2 + dirX * 18;
      table.ball.vx = dirX * 280;
      table.ball.vy = randomSignedFloat(110, 210);
    }
    table.stuckTimerSec = 0;
  }

  private syncTableReadiness(table: ArcadeTable): void {
    if (table.seats.length === 0) {
      table.mode = 'pvp';
      table.status = 'waiting';
      table.winnerSeat = null;
      if (table.gameType === 'airhockey') {
        table.scores = [0, 0];
        table.puck = { x: AH_WIDTH / 2, y: AH_HEIGHT / 2, vx: 0, vy: 0 };
      } else {
        table.scores = [0, 0];
        table.ball = { x: FB_WIDTH / 2, y: FB_HEIGHT / 2, vx: 0, vy: 0 };
        table.rods = createInitialRods();
      }
      return;
    }

    if (table.gameType === 'airhockey') {
      if (table.seats.length >= 2) {
        if (table.mode === 'solo_practice' || table.status === 'waiting') {
          this.startAirHockeyMatch(table, 'pvp');
        }
      } else if (table.seats.length === 1) {
        // Automatically launch solo_practice for a lone player so the puck & mallet work immediately!
        if (table.status === 'waiting' || table.mode === 'pvp') {
          this.startAirHockeyMatch(table, 'solo_practice');
        }
      }
      return;
    }

    // Foosball: check real teams represented
    const hasTeam0 = table.seats.some((s) => seatToTeam(s.seatIndex) === 0);
    const hasTeam1 = table.seats.some((s) => seatToTeam(s.seatIndex) === 1);
    if (hasTeam0 && hasTeam1) {
      if (table.mode === 'solo_practice' || table.status === 'waiting') {
        this.startFoosballMatch(table, 'pvp');
      }
    } else if (table.seats.length === 1) {
      // Automatically launch solo_practice for a lone player so the ball & rods work immediately!
      if (table.status === 'waiting' || table.mode === 'pvp') {
        this.startFoosballMatch(table, 'solo_practice');
      }
    } else if (table.mode === 'pvp' && table.status === 'playing') {
      table.status = 'waiting';
      table.ball = { x: FB_WIDTH / 2, y: FB_HEIGHT / 2, vx: 0, vy: 0 };
    }
  }

  // ─── IGameModule IMPLEMENTATION ──────────────────────────────────────────

  join(
    tableId: string,
    gameType: MiniGameType,
    playerId: string,
    playerName: string,
    preferredSeat?: number
  ): GameModuleActionResult {
    if (!this.gameTypes.includes(gameType)) {
      return { ok: false, error: 'Desteklenmeyen arcade oyun türü.' };
    }

    const table = this.getOrCreateTable(tableId, gameType);
    if (table.gameType !== gameType) {
      return { ok: false, error: 'Masa türü uyuşmuyor.' };
    }

    const cleanName = String(playerName || 'Misafir').trim().slice(0, 24) || 'Misafir';

    const existing = table.seats.find((s) => s.playerId === playerId);
    if (existing) {
      existing.connected = true;
      existing.disconnectedAtMs = null;
      existing.name = cleanName;
      this.trackPlayer(tableId, playerId);
      return { ok: true, seatIndex: existing.seatIndex, changedTableIds: [tableId] };
    }

    const occupied = new Set(table.seats.map((s) => s.seatIndex));
    let seatIndex: number | null = null;
    if (
      typeof preferredSeat === 'number' &&
      Number.isInteger(preferredSeat) &&
      preferredSeat >= 0 &&
      preferredSeat < table.maxPlayers &&
      !occupied.has(preferredSeat)
    ) {
      seatIndex = preferredSeat;
    } else {
      for (let i = 0; i < table.maxPlayers; i++) {
        if (!occupied.has(i)) {
          seatIndex = i;
          break;
        }
      }
    }

    if (seatIndex === null) {
      return { ok: false, error: 'Bu masa şu anda dolu. Başka bir arkadaşın çıkmasını bekle.' };
    }

    table.seats.push({
      playerId,
      name: cleanName,
      seatIndex,
      connected: true,
      disconnectedAtMs: null,
    });
    table.seats.sort((a, b) => a.seatIndex - b.seatIndex);
    this.trackPlayer(tableId, playerId);

    this.syncTableReadiness(table);
    return { ok: true, seatIndex, changedTableIds: [tableId] };
  }

  leave(tableId: string, playerId: string): GameModuleActionResult {
    const table = this.tables.get(tableId);
    if (!table) return { ok: true, changedTableIds: [] };

    const idx = table.seats.findIndex((s) => s.playerId === playerId);
    if (idx === -1) return { ok: true, changedTableIds: [] };

    table.seats.splice(idx, 1);
    this.untrackPlayer(tableId, playerId);
    this.syncTableReadiness(table);
    return { ok: true, changedTableIds: [tableId] };
  }

  disconnect(playerId: string): { tableId: string; playerIds: string[] }[] {
    const tableIds = this.playerToTables.get(playerId);
    if (!tableIds || tableIds.size === 0) return [];

    const nowMs = Date.now();
    const updates: { tableId: string; playerIds: string[] }[] = [];

    for (const tableId of tableIds) {
      const table = this.tables.get(tableId);
      if (!table) continue;
      const seat = table.seats.find((s) => s.playerId === playerId);
      if (!seat) continue;
      // Reserve seat for 90s — NEVER wipe seat on temporary disconnect!
      seat.connected = false;
      seat.disconnectedAtMs = nowMs;
      updates.push({
        tableId,
        playerIds: table.seats.map((s) => s.playerId),
      });
    }
    return updates;
  }

  reconnect(playerId: string): { tableId: string; playerIds: string[] }[] {
    const tableIds = this.playerToTables.get(playerId);
    if (!tableIds || tableIds.size === 0) return [];

    const updates: { tableId: string; playerIds: string[] }[] = [];
    for (const tableId of tableIds) {
      const table = this.tables.get(tableId);
      if (!table) continue;
      const seat = table.seats.find((s) => s.playerId === playerId);
      if (!seat) continue;
      seat.connected = true;
      seat.disconnectedAtMs = null;
      updates.push({
        tableId,
        playerIds: table.seats.map((s) => s.playerId),
      });
    }
    return updates;
  }

  action(
    tableId: string,
    playerId: string,
    payload: Record<string, unknown>
  ): GameModuleActionResult {
    const table = this.tables.get(tableId);
    if (!table) {
      return { ok: false, error: 'Masa bulunamadı.' };
    }

    const seat = table.seats.find((s) => s.playerId === playerId);
    if (!seat) {
      return { ok: false, error: 'Önce masaya oturmalısın.' };
    }

    const actionType = typeof payload.type === 'string' ? payload.type : '';

    if (actionType === 'set_mode') {
      const desired: ArcadeMode = payload.mode === 'solo_practice' ? 'solo_practice' : 'pvp';
      if (desired === 'solo_practice') {
        if (table.seats.length > 1) {
          return {
            ok: false,
            error: 'Masada başka bir arkadaşın varken tek başına antrenman başlatılamaz.',
          };
        }
        if (table.gameType === 'airhockey') {
          this.startAirHockeyMatch(table, 'solo_practice');
        } else {
          this.startFoosballMatch(table, 'solo_practice');
        }
      } else {
        table.mode = 'pvp';
        if (table.gameType === 'airhockey') {
          if (table.seats.length >= 2) {
            this.startAirHockeyMatch(table, 'pvp');
          } else {
            table.status = 'waiting';
            table.scores = [0, 0];
            table.puck = { x: AH_WIDTH / 2, y: AH_HEIGHT / 2, vx: 0, vy: 0 };
          }
        } else {
          const hasT0 = table.seats.some((s) => seatToTeam(s.seatIndex) === 0);
          const hasT1 = table.seats.some((s) => seatToTeam(s.seatIndex) === 1);
          if (hasT0 && hasT1) {
            this.startFoosballMatch(table, 'pvp');
          } else {
            table.status = 'waiting';
            table.scores = [0, 0];
            table.ball = { x: FB_WIDTH / 2, y: FB_HEIGHT / 2, vx: 0, vy: 0 };
            table.rods = createInitialRods();
          }
        }
      }
      return { ok: true, changedTableIds: [tableId] };
    }

    if (actionType === 'rematch' || actionType === 'ready') {
      if (table.gameType === 'airhockey') {
        if (table.mode === 'solo_practice' && table.seats.length === 1) {
          this.startAirHockeyMatch(table, 'solo_practice');
          return { ok: true, changedTableIds: [tableId] };
        }
        if (table.seats.length >= 2) {
          this.startAirHockeyMatch(table, 'pvp');
          return { ok: true, changedTableIds: [tableId] };
        }
      } else {
        if (table.mode === 'solo_practice' && table.seats.length === 1) {
          this.startFoosballMatch(table, 'solo_practice');
          return { ok: true, changedTableIds: [tableId] };
        }
        const hasT0 = table.seats.some((s) => seatToTeam(s.seatIndex) === 0);
        const hasT1 = table.seats.some((s) => seatToTeam(s.seatIndex) === 1);
        if (hasT0 && hasT1) {
          this.startFoosballMatch(table, 'pvp');
          return { ok: true, changedTableIds: [tableId] };
        }
      }
      return { ok: false, error: 'Karşılaşma için bir arkadaşının daha katılması gerekiyor.' };
    }

    if (table.gameType === 'airhockey') {
      if (actionType === 'move') {
        const rawX = Number(payload.x);
        const rawY = Number(payload.y);
        if (!Number.isFinite(rawX) || !Number.isFinite(rawY)) {
          return { ok: false, error: 'Geçersiz raket konumu.' };
        }
        const idx = seat.seatIndex === 0 ? 0 : 1;
        const paddle = table.paddles[idx];
        const minX = AH_MALLET_RADIUS + 4;
        const maxX = AH_WIDTH - AH_MALLET_RADIUS - 4;
        const minY = idx === 0 ? AH_HEIGHT / 2 + AH_MALLET_RADIUS : AH_MALLET_RADIUS + 4;
        const maxY = idx === 0 ? AH_HEIGHT - AH_MALLET_RADIUS - 4 : AH_HEIGHT / 2 - AH_MALLET_RADIUS;

        paddle.targetX = clamp(rawX, minX, maxX);
        paddle.targetY = clamp(rawY, minY, maxY);
        return { ok: true };
      }
      return { ok: false, error: 'Bilinmeyen hava hokeyi hareketi.' };
    }

    // Foosball actions
    const myTeam = seatToTeam(seat.seatIndex);
    const hasTeammate = table.seats.some(
      (s) => s.playerId !== playerId && seatToTeam(s.seatIndex) === myTeam
    );

    const resolveOwnedRods = (rodGroupOrIdx?: unknown): FoosballRodState[] => {
      const teamRods = table.rods.filter((r) => {
        if (!r.active || r.team !== myTeam) return false;
        if (!hasTeammate) return true;
        // 2v2 real-friends split: lower seat index plays GK+DEF, higher seat index plays MID+FWD
        const isDefPlayer = seat.seatIndex < 2;
        return isDefPlayer
          ? r.role === 'gk' || r.role === 'def'
          : r.role === 'mid' || r.role === 'fwd';
      });

      if (typeof rodGroupOrIdx === 'number' && Number.isInteger(rodGroupOrIdx)) {
        return teamRods.filter((r) => r.rodIndex === rodGroupOrIdx);
      }
      if (
        rodGroupOrIdx === 'gk' ||
        rodGroupOrIdx === 'def' ||
        rodGroupOrIdx === 'mid' ||
        rodGroupOrIdx === 'fwd'
      ) {
        return teamRods.filter((r) => r.role === rodGroupOrIdx);
      }
      return teamRods;
    };

    if (actionType === 'slide') {
      const rawOffset = Number(payload.offsetY);
      const normalized = payload.normalized === true;
      if (!Number.isFinite(rawOffset)) {
        return { ok: false, error: 'Geçersiz çubuk kaydırma değeri.' };
      }
      const targetRods = resolveOwnedRods(payload.rodIndex ?? payload.rodGroup);
      for (const rod of targetRods) {
        const val = normalized ? clamp(rawOffset, -1, 1) * rod.maxOffset : rawOffset;
        const clampedVal = clamp(val, -rod.maxOffset, rod.maxOffset);
        if (Math.abs(clampedVal - rod.targetOffsetY) >= FB_ROD_DEADZONE) {
          rod.targetOffsetY = clampedVal;
        }
      }
      return { ok: true };
    }

    if (actionType === 'kick') {
      const targetRods = resolveOwnedRods(payload.rodIndex ?? payload.rodGroup);
      const power = clamp(Number(payload.power ?? 1), 0.5, 1.25);
      for (const rod of targetRods) {
        rod.kickTimer = FB_SPIN_DURATION;
        rod.spinVel = rod.kickDir * 24 * power;
      }
      return { ok: true, changedTableIds: [tableId] };
    }

    return { ok: false, error: 'Bilinmeyen langırt hareketi.' };
  }

  getTableSummaries(): GameTableSummary[] {
    const out: GameTableSummary[] = [];
    for (const table of this.tables.values()) {
      out.push({
        tableId: table.tableId,
        gameType: table.gameType,
        label: table.label,
        maxPlayers: table.maxPlayers,
        players: table.seats.map((s) => ({
          playerId: s.playerId,
          name: s.name,
          seatIndex: s.seatIndex,
          connected: s.connected,
        })),
        status: table.status,
      });
    }
    return out;
  }

  getStateForPlayer(tableId: string, playerId: string): Record<string, unknown> | null {
    const table = this.tables.get(tableId);
    if (!table) return null;

    const mySeatObj = table.seats.find((s) => s.playerId === playerId) ?? null;
    const mySeat = mySeatObj ? mySeatObj.seatIndex : null;

    if (table.gameType === 'airhockey') {
      const state: AirHockeyState = {
        gameType: 'airhockey',
        tableId: table.tableId,
        label: table.label,
        mode: table.mode,
        status: table.status,
        width: AH_WIDTH,
        height: AH_HEIGHT,
        goalWidth: AH_GOAL_WIDTH,
        puckRadius: AH_PUCK_RADIUS,
        malletRadius: AH_MALLET_RADIUS,
        winScore: AH_WIN_SCORE,
        practiceWallY: AH_PRACTICE_WALL_Y,
        targetHalfW: AH_TARGET_HALF_W,
        puck: {
          x: Math.round(table.puck.x * 10) / 10,
          y: Math.round(table.puck.y * 10) / 10,
          vx: Math.round(table.puck.vx),
          vy: Math.round(table.puck.vy),
        },
        paddles: [
          {
            x: Math.round(table.paddles[0].x * 10) / 10,
            y: Math.round(table.paddles[0].y * 10) / 10,
            vx: Math.round(table.paddles[0].vx),
            vy: Math.round(table.paddles[0].vy),
            targetX: Math.round(table.paddles[0].targetX),
            targetY: Math.round(table.paddles[0].targetY),
          },
          {
            x: Math.round(table.paddles[1].x * 10) / 10,
            y: Math.round(table.paddles[1].y * 10) / 10,
            vx: Math.round(table.paddles[1].vx),
            vy: Math.round(table.paddles[1].vy),
            targetX: Math.round(table.paddles[1].targetX),
            targetY: Math.round(table.paddles[1].targetY),
          },
        ],
        scores: [table.scores[0], table.scores[1]],
        winnerSeat: table.winnerSeat,
        goalPauseSec: Math.round(table.goalPauseSec * 100) / 100,
        lastScorerSeat: table.lastScorerSeat,
        practiceHits: table.practiceHits,
        practiceStreak: table.practiceStreak,
        practiceBestStreak: table.practiceBestStreak,
        seats: table.seats.map((s) => ({ ...s })),
        eventSeq: table.eventSeq,
        lastEvent: { ...table.lastEvent },
        mySeat,
      };
      return state as unknown as Record<string, unknown>;
    }

    const state: FoosballState = {
      gameType: 'foosball',
      tableId: table.tableId,
      label: table.label,
      mode: table.mode,
      status: table.status,
      width: FB_WIDTH,
      height: FB_HEIGHT,
      goalHeight: FB_GOAL_HEIGHT,
      ballRadius: FB_BALL_RADIUS,
      winScore: FB_WIN_SCORE,
      practiceWallX: FB_PRACTICE_WALL_X,
      targetHalfH: FB_TARGET_HALF_H,
      ball: {
        x: Math.round(table.ball.x * 10) / 10,
        y: Math.round(table.ball.y * 10) / 10,
        vx: Math.round(table.ball.vx),
        vy: Math.round(table.ball.vy),
      },
      rods: table.rods.map((r) => ({
        ...r,
        offsetY: Math.round(r.offsetY * 10) / 10,
        targetOffsetY: Math.round(r.targetOffsetY * 10) / 10,
        spinAngle: Math.round(r.spinAngle * 100) / 100,
        spinVel: Math.round(r.spinVel * 10) / 10,
      })),
      scores: [table.scores[0], table.scores[1]],
      winnerSeat: table.winnerSeat,
      goalPauseSec: Math.round(table.goalPauseSec * 100) / 100,
      lastScorerTeam: table.lastScorerTeam,
      practiceHits: table.practiceHits,
      practiceStreak: table.practiceStreak,
      practiceBestStreak: table.practiceBestStreak,
      seats: table.seats.map((s) => ({ ...s })),
      eventSeq: table.eventSeq,
      lastEvent: { ...table.lastEvent },
      mySeat,
      myTeam: mySeat !== null ? seatToTeam(mySeat) : null,
    };
    return state as unknown as Record<string, unknown>;
  }

  // ─── 60 Hz FIXED-TIMESTEP PHYSICS TICK ───────────────────────────────────

  tick(dtSec: number, nowMs: number = Date.now()): { tableId: string; playerIds: string[] }[] {
    const safeDt = clamp(dtSec, 0, 0.1);
    this.physicsAccumSec += safeDt;
    const dirtyTables = new Set<string>();

    // Expire disconnected players past 90s grace window
    for (const table of this.tables.values()) {
      let expiredAny = false;
      for (let i = table.seats.length - 1; i >= 0; i--) {
        const s = table.seats[i];
        if (!s.connected && s.disconnectedAtMs !== null && nowMs - s.disconnectedAtMs >= DISCONNECT_GRACE_MS) {
          this.untrackPlayer(table.tableId, s.playerId);
          table.seats.splice(i, 1);
          expiredAny = true;
        }
      }
      if (expiredAny) {
        this.syncTableReadiness(table);
        dirtyTables.add(table.tableId);
      }
    }

    // Step fixed 60 Hz physics
    let steps = 0;
    while (this.physicsAccumSec >= this.fixedDt && steps < 6) {
      this.physicsAccumSec -= this.fixedDt;
      steps++;

      for (const table of this.tables.values()) {
        if (table.status !== 'playing' || table.seats.length === 0) continue;
        if (table.gameType === 'airhockey') {
          this.stepAirHockey(table, this.fixedDt);
        } else {
          this.stepFoosball(table, this.fixedDt);
        }
        dirtyTables.add(table.tableId);
      }
    }

    const out: { tableId: string; playerIds: string[] }[] = [];
    for (const tableId of dirtyTables) {
      const table = this.tables.get(tableId);
      if (!table || table.seats.length === 0) continue;
      out.push({
        tableId,
        playerIds: table.seats.map((s) => s.playerId),
      });
    }
    return out;
  }

  // ─── AIR HOCKEY PHYSICS ──────────────────────────────────────────────────

  private stepAirHockey(table: AirHockeyTable, dt: number): void {
    // Sanitize puck against any NaN/Infinity velocity or position
    const r = AH_PUCK_RADIUS;
    if (
      !Number.isFinite(table.puck.x) ||
      !Number.isFinite(table.puck.y) ||
      !Number.isFinite(table.puck.vx) ||
      !Number.isFinite(table.puck.vy)
    ) {
      table.puck.x = AH_WIDTH / 2;
      table.puck.y = AH_HEIGHT / 2;
      table.puck.vx = 0;
      table.puck.vy = 0;
    }

    const activePaddleCount = table.mode === 'solo_practice' ? 1 : 2;
    const minPX = AH_MALLET_RADIUS + 4;
    const maxPX = AH_WIDTH - AH_MALLET_RADIUS - 4;
    const goalMinX = (AH_WIDTH - AH_GOAL_WIDTH) / 2;
    const goalMaxX = (AH_WIDTH + AH_GOAL_WIDTH) / 2;
    const minDist = r + AH_MALLET_RADIUS;

    if (table.goalPauseSec > 0) {
      // Still track paddles smoothly during goal pause
      for (let i = 0; i < activePaddleCount; i++) {
        const p = table.paddles[i];
        const minPY = i === 0 ? AH_HEIGHT / 2 + AH_MALLET_RADIUS : AH_MALLET_RADIUS + 4;
        const maxPY = i === 0 ? AH_HEIGHT - AH_MALLET_RADIUS - 4 : AH_HEIGHT / 2 - AH_MALLET_RADIUS;
        p.targetX = clamp(p.targetX, minPX, maxPX);
        p.targetY = clamp(p.targetY, minPY, maxPY);
        const dx = p.targetX - p.x;
        const dy = p.targetY - p.y;
        const dist = Math.hypot(dx, dy);
        const maxStep = AH_MAX_MALLET_SPEED * dt;
        if (dist > 0.5) {
          const move = Math.min(dist, maxStep);
          p.x = clamp(p.x + (dx / dist) * move, minPX, maxPX);
          p.y = clamp(p.y + (dy / dist) * move, minPY, maxPY);
        } else {
          p.x = p.targetX;
          p.y = p.targetY;
        }
        p.vx = 0;
        p.vy = 0;
      }
      table.goalPauseSec = Math.max(0, table.goalPauseSec - dt);
      if (table.goalPauseSec === 0) {
        const concedeSeat =
          table.lastScorerSeat === null ? 0 : table.lastScorerSeat === 0 ? 1 : 0;
        this.serveAirHockeyPuck(table, concedeSeat);
      }
      return;
    }

    const puck = table.puck;
    const subDt = dt / AH_SUBSTEPS;
    const subDrag = Math.exp(-AH_FRICTION_PER_SEC * subDt);

    // 4 sub-steps (240 Hz effective continuous collision) so fast mallets & pucks NEVER tunnel!
    for (let step = 0; step < AH_SUBSTEPS; step++) {
      // Advance mallets toward target
      for (let i = 0; i < activePaddleCount; i++) {
        const p = table.paddles[i];
        const minPY = i === 0 ? AH_HEIGHT / 2 + AH_MALLET_RADIUS : AH_MALLET_RADIUS + 4;
        const maxPY = i === 0 ? AH_HEIGHT - AH_MALLET_RADIUS - 4 : AH_HEIGHT / 2 - AH_MALLET_RADIUS;

        if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) {
          p.x = AH_WIDTH / 2;
          p.y = i === 0 ? AH_HEIGHT - 120 : 120;
          p.vx = 0;
          p.vy = 0;
        }
        p.targetX = clamp(p.targetX, minPX, maxPX);
        p.targetY = clamp(p.targetY, minPY, maxPY);

        const dx = p.targetX - p.x;
        const dy = p.targetY - p.y;
        const dist = Math.hypot(dx, dy);
        const maxStep = AH_MAX_MALLET_SPEED * subDt;
        if (dist > 0.35) {
          const move = Math.min(dist, maxStep);
          const nx = (dx / dist) * move;
          const ny = (dy / dist) * move;
          p.vx = clamp(nx / subDt, -AH_MAX_MALLET_SPEED, AH_MAX_MALLET_SPEED);
          p.vy = clamp(ny / subDt, -AH_MAX_MALLET_SPEED, AH_MAX_MALLET_SPEED);
          p.x = clamp(p.x + nx, minPX, maxPX);
          p.y = clamp(p.y + ny, minPY, maxPY);
        } else {
          p.x = p.targetX;
          p.y = p.targetY;
          p.vx *= 0.5;
          p.vy *= 0.5;
        }
      }

      // Advance puck
      puck.x += puck.vx * subDt;
      puck.y += puck.vy * subDt;
      puck.vx *= subDrag;
      puck.vy *= subDrag;

      // Paddle collisions with solid separation & momentum transfer
      for (let i = 0; i < activePaddleCount; i++) {
        const p = table.paddles[i];
        const dx = puck.x - p.x;
        const dy = puck.y - p.y;
        const dist = Math.hypot(dx, dy);

        if (dist < minDist) {
          const nx = dist > 0.0001 ? dx / dist : 0;
          const ny = dist > 0.0001 ? dy / dist : i === 0 ? -1 : 1;

          // Push puck cleanly outside mallet radius
          const overlap = minDist - dist;
          puck.x += nx * (overlap + 0.75);
          puck.y += ny * (overlap + 0.75);

          // Relative velocity along contact normal
          const rvx = puck.vx - p.vx;
          const rvy = puck.vy - p.vy;
          const relNormal = rvx * nx + rvy * ny;

          if (relNormal < 0) {
            const impulse = -(1 + AH_PADDLE_RESTITUTION) * relNormal;
            puck.vx += impulse * nx + p.vx * 0.22;
            puck.vy += impulse * ny + p.vy * 0.22;
          } else {
            const pushSpeed = Math.max(240, Math.hypot(p.vx, p.vy) * 0.85);
            puck.vx += nx * pushSpeed * 0.35;
            puck.vy += ny * pushSpeed * 0.35;
          }

          // Ensure crisp minimum separation velocity away from mallet
          const outNormal = (puck.vx - p.vx) * nx + (puck.vy - p.vy) * ny;
          if (outNormal < 120) {
            puck.vx += nx * (120 - outNormal);
            puck.vy += ny * (120 - outNormal);
          }

          const hitSpeed = Math.hypot(puck.vx, puck.vy);
          this.emitEvent(table, 'hit', hitSpeed / AH_MAX_PUCK_SPEED, { seat: i, x: puck.x, y: puck.y });
        }
      }

      // Rounded corner kick-out bumpers so the puck never sticks in corners
      const ahCorner = 48;
      const minCornerY = table.mode === 'solo_practice' ? AH_PRACTICE_WALL_Y : 0;
      if (puck.x < ahCorner && puck.y < minCornerY + ahCorner && puck.x + (puck.y - minCornerY) < ahCorner) {
        puck.vx = Math.max(puck.vx, 120);
        puck.vy = Math.max(puck.vy, 120);
      } else if (puck.x > AH_WIDTH - ahCorner && puck.y < minCornerY + ahCorner && (AH_WIDTH - puck.x) + (puck.y - minCornerY) < ahCorner) {
        puck.vx = Math.min(puck.vx, -120);
        puck.vy = Math.max(puck.vy, 120);
      } else if (puck.x < ahCorner && puck.y > AH_HEIGHT - ahCorner && puck.x + (AH_HEIGHT - puck.y) < ahCorner) {
        puck.vx = Math.max(puck.vx, 120);
        puck.vy = Math.min(puck.vy, -120);
      } else if (puck.x > AH_WIDTH - ahCorner && puck.y > AH_HEIGHT - ahCorner && (AH_WIDTH - puck.x) + (AH_HEIGHT - puck.y) < ahCorner) {
        puck.vx = Math.min(puck.vx, -120);
        puck.vy = Math.min(puck.vy, -120);
      }

      // Side walls
      if (puck.x - r < 0) {
        puck.x = r;
        puck.vx = Math.abs(puck.vx) * AH_WALL_RESTITUTION;
        this.emitEvent(table, 'wall', Math.hypot(puck.vx, puck.vy) / AH_MAX_PUCK_SPEED, { x: puck.x, y: puck.y });
      } else if (puck.x + r > AH_WIDTH) {
        puck.x = AH_WIDTH - r;
        puck.vx = -Math.abs(puck.vx) * AH_WALL_RESTITUTION;
        this.emitEvent(table, 'wall', Math.hypot(puck.vx, puck.vy) / AH_MAX_PUCK_SPEED, { x: puck.x, y: puck.y });
      }

      // Top boundary: Rebound Practice Wall in solo mode, or Goal 0 scoring wall in PvP
      if (table.mode === 'solo_practice') {
        if (puck.y - r < AH_PRACTICE_WALL_Y) {
          puck.y = AH_PRACTICE_WALL_Y + r;
          const incomingSpeed = Math.abs(puck.vy);
          puck.vy = Math.max(260, incomingSpeed * 0.96);
          const isTargetHit = Math.abs(puck.x - AH_WIDTH / 2) <= AH_TARGET_HALF_W;
          if (isTargetHit) {
            table.scores[0] += 1;
            table.practiceHits += 1;
            table.practiceStreak += 1;
            if (table.practiceStreak > table.practiceBestStreak) {
              table.practiceBestStreak = table.practiceStreak;
            }
            puck.vx += randomSignedFloat(20, 75);
            this.emitEvent(table, 'practice_target', 0.95, { seat: 0, x: puck.x, y: AH_PRACTICE_WALL_Y });
          } else {
            table.practiceHits += 1;
            this.emitEvent(table, 'wall', incomingSpeed / AH_MAX_PUCK_SPEED, { x: puck.x, y: puck.y });
          }
        }
      } else if (puck.y - r < 0) {
        if (puck.x > goalMinX + r * 0.25 && puck.x < goalMaxX - r * 0.25) {
          this.scoreAirHockeyGoal(table, 0);
          return;
        }
        puck.y = r;
        puck.vy = Math.abs(puck.vy) * AH_WALL_RESTITUTION;
        this.emitEvent(table, 'wall', Math.hypot(puck.vx, puck.vy) / AH_MAX_PUCK_SPEED, { x: puck.x, y: puck.y });
      }

      // Bottom boundary: Seat 0 goal
      if (puck.y + r > AH_HEIGHT) {
        if (puck.x > goalMinX + r * 0.25 && puck.x < goalMaxX - r * 0.25) {
          if (table.mode === 'solo_practice') {
            table.practiceStreak = 0;
            table.lastScorerSeat = 1;
            table.goalPauseSec = 0.85;
            puck.x = AH_WIDTH / 2;
            puck.y = AH_HEIGHT * 0.5;
            puck.vx = 0;
            puck.vy = 0;
            this.emitEvent(table, 'wall', 0.5, { x: AH_WIDTH / 2, y: AH_HEIGHT });
          } else {
            this.scoreAirHockeyGoal(table, 1);
          }
          return;
        }
        puck.y = AH_HEIGHT - r;
        puck.vy = -Math.abs(puck.vy) * AH_WALL_RESTITUTION;
        this.emitEvent(table, 'wall', Math.hypot(puck.vx, puck.vy) / AH_MAX_PUCK_SPEED, { x: puck.x, y: puck.y });
      }

      // Re-clamp puck strictly inside walls and resolve any wall-mallet pinch cleanly
      if (puck.x < r) {
        puck.x = r;
        if (puck.vx < 0) puck.vx = Math.abs(puck.vx) * 0.7;
      } else if (puck.x > AH_WIDTH - r) {
        puck.x = AH_WIDTH - r;
        if (puck.vx > 0) puck.vx = -Math.abs(puck.vx) * 0.7;
      }
      const minYBound = table.mode === 'solo_practice' ? AH_PRACTICE_WALL_Y + r : r;
      const inGoalX = puck.x > goalMinX + r * 0.25 && puck.x < goalMaxX - r * 0.25;
      if (!inGoalX) {
        puck.y = clamp(puck.y, minYBound, AH_HEIGHT - r);
      }

      // Clamp max puck speed per sub-step
      const stepSpeed = Math.hypot(puck.vx, puck.vy);
      if (stepSpeed > AH_MAX_PUCK_SPEED) {
        const scale = AH_MAX_PUCK_SPEED / stepSpeed;
        puck.vx *= scale;
        puck.vy *= scale;
      }
    }

    // Guard NaN & anti-stuck gentle nudge
    if (!Number.isFinite(puck.vx) || !Number.isFinite(puck.vy)) {
      puck.vx = 0;
      puck.vy = 0;
    }
    const speed = Math.hypot(puck.vx, puck.vy);
    if (speed < 18) {
      table.stuckTimerSec += dt;
      if (table.stuckTimerSec > 2.4) {
        table.stuckTimerSec = 0;
        puck.vx = randomSignedFloat(90, 150);
        puck.vy = randomSignedFloat(110, 190);
      }
    } else {
      table.stuckTimerSec = 0;
    }
  }

  private scoreAirHockeyGoal(table: AirHockeyTable, scorerSeat: 0 | 1): void {
    table.scores[scorerSeat] += 1;
    table.lastScorerSeat = scorerSeat;
    table.puck.x = AH_WIDTH / 2;
    table.puck.y = AH_HEIGHT / 2;
    table.puck.vx = 0;
    table.puck.vy = 0;

    if (table.scores[scorerSeat] >= AH_WIN_SCORE) {
      table.status = 'finished';
      table.winnerSeat = scorerSeat;
      this.emitEvent(table, 'match_end', 1, { seat: scorerSeat, x: AH_WIDTH / 2, y: scorerSeat === 0 ? 0 : AH_HEIGHT });
    } else {
      table.goalPauseSec = AH_GOAL_PAUSE_SEC;
      this.emitEvent(table, 'goal', 1, { seat: scorerSeat, x: AH_WIDTH / 2, y: scorerSeat === 0 ? 0 : AH_HEIGHT });
    }
  }

  // ─── FOOSBALL PHYSICS ────────────────────────────────────────────────────

  private stepFoosball(table: FoosballTable, dt: number): void {
    // Advance rods with direct 1:1 clamped mapping & deadzone dampening (zero jitter/flipping)
    for (const rod of table.rods) {
      if (!rod.active) continue;

      rod.targetOffsetY = clamp(rod.targetOffsetY, -rod.maxOffset, rod.maxOffset);
      const diff = rod.targetOffsetY - rod.offsetY;
      const maxStep = FB_SLIDE_SPEED * dt;
      if (Math.abs(diff) > FB_ROD_DEADZONE) {
        const move = clamp(diff, -maxStep, maxStep);
        rod.vy = clamp(move / dt, -FB_SLIDE_SPEED, FB_SLIDE_SPEED);
        rod.offsetY = clamp(rod.offsetY + move, -rod.maxOffset, rod.maxOffset);
      } else {
        rod.offsetY = rod.targetOffsetY;
        rod.vy = 0;
      }

      if (rod.kickTimer > 0) {
        rod.kickTimer = Math.max(0, rod.kickTimer - dt);
        rod.spinAngle = clamp(rod.spinAngle + rod.spinVel * dt, -Math.PI * 1.15, Math.PI * 1.15);
        if (rod.kickTimer === 0) {
          rod.spinVel = 0;
          rod.spinAngle = 0;
        }
      } else {
        rod.spinAngle = Math.abs(rod.spinAngle) < 0.01 ? 0 : rod.spinAngle * 0.8;
      }
    }

    // Guard ball against NaN/Infinity
    if (
      !Number.isFinite(table.ball.x) ||
      !Number.isFinite(table.ball.y) ||
      !Number.isFinite(table.ball.vx) ||
      !Number.isFinite(table.ball.vy)
    ) {
      table.ball.x = FB_WIDTH / 2;
      table.ball.y = FB_HEIGHT / 2;
      table.ball.vx = 0;
      table.ball.vy = 0;
    }

    if (table.goalPauseSec > 0) {
      table.goalPauseSec = Math.max(0, table.goalPauseSec - dt);
      if (table.goalPauseSec === 0) {
        const concedeTeam =
          table.lastScorerTeam === null ? 0 : table.lastScorerTeam === 0 ? 1 : 0;
        this.serveFoosballBall(table, concedeTeam);
      }
      return;
    }

    const ball = table.ball;
    ball.x += ball.vx * dt;
    ball.y += ball.vy * dt;

    const drag = Math.exp(-FB_FRICTION_PER_SEC * dt);
    ball.vx *= drag;
    ball.vy *= drag;

    const r = FB_BALL_RADIUS;
    const goalMinY = (FB_HEIGHT - FB_GOAL_HEIGHT) / 2;
    const goalMaxY = (FB_HEIGHT + FB_GOAL_HEIGHT) / 2;

    // Top & bottom sideboards
    if (ball.y - r < 14) {
      ball.y = 14 + r;
      ball.vy = Math.abs(ball.vy) * FB_WALL_RESTITUTION;
      this.emitEvent(table, 'wall', Math.hypot(ball.vx, ball.vy) / FB_MAX_BALL_SPEED, { x: ball.x, y: ball.y });
    } else if (ball.y + r > FB_HEIGHT - 14) {
      ball.y = FB_HEIGHT - 14 - r;
      ball.vy = -Math.abs(ball.vy) * FB_WALL_RESTITUTION;
      this.emitEvent(table, 'wall', Math.hypot(ball.vx, ball.vy) / FB_MAX_BALL_SPEED, { x: ball.x, y: ball.y });
    }

    // Sloped corner ramps so the ball never dies in corners
    const cornerSize = 54;
    if (ball.x < cornerSize && ball.y < cornerSize && ball.x + ball.y < cornerSize) {
      ball.vx = Math.max(ball.vx, 140);
      ball.vy = Math.max(ball.vy, 140);
    } else if (ball.x < cornerSize && ball.y > FB_HEIGHT - cornerSize && ball.x + (FB_HEIGHT - ball.y) < cornerSize) {
      ball.vx = Math.max(ball.vx, 140);
      ball.vy = Math.min(ball.vy, -140);
    } else if (
      table.mode === 'pvp' &&
      ball.x > FB_WIDTH - cornerSize &&
      ball.y < cornerSize &&
      FB_WIDTH - ball.x + ball.y < cornerSize
    ) {
      ball.vx = Math.min(ball.vx, -140);
      ball.vy = Math.max(ball.vy, 140);
    } else if (
      table.mode === 'pvp' &&
      ball.x > FB_WIDTH - cornerSize &&
      ball.y > FB_HEIGHT - cornerSize &&
      FB_WIDTH - ball.x + (FB_HEIGHT - ball.y) < cornerSize
    ) {
      ball.vx = Math.min(ball.vx, -140);
      ball.vy = Math.min(ball.vy, -140);
    }

    // Left boundary (Team 0 goal)
    if (ball.x - r < 14) {
      if (ball.y > goalMinY && ball.y < goalMaxY) {
        if (table.mode === 'solo_practice') {
          table.practiceStreak = 0;
          table.lastScorerTeam = 1;
          table.goalPauseSec = 0.8;
          ball.x = FB_WIDTH * 0.58;
          ball.y = FB_HEIGHT / 2;
          ball.vx = 0;
          ball.vy = 0;
          this.emitEvent(table, 'wall', 0.5, { x: 14, y: FB_HEIGHT / 2 });
        } else {
          this.scoreFoosballGoal(table, 1);
        }
        return;
      }
      ball.x = 14 + r;
      ball.vx = Math.abs(ball.vx) * FB_WALL_RESTITUTION;
      this.emitEvent(table, 'wall', Math.hypot(ball.vx, ball.vy) / FB_MAX_BALL_SPEED, { x: ball.x, y: ball.y });
    }

    // Right boundary: Wooden Rebound Practice Wall in solo mode, or Team 1 goal in PvP
    if (table.mode === 'solo_practice') {
      if (ball.x + r > FB_PRACTICE_WALL_X) {
        ball.x = FB_PRACTICE_WALL_X - r;
        const hitTarget = Math.abs(ball.y - FB_HEIGHT / 2) <= FB_TARGET_HALF_H;
        ball.vx = -Math.max(240, Math.abs(ball.vx) * 0.92);
        ball.vy += randomSignedFloat(20, 95);
        if (hitTarget) {
          table.scores[0] += 1;
          table.practiceHits += 1;
          table.practiceStreak += 1;
          if (table.practiceStreak > table.practiceBestStreak) {
            table.practiceBestStreak = table.practiceStreak;
          }
          this.emitEvent(table, 'practice_target', 0.95, { team: 0, x: FB_PRACTICE_WALL_X, y: ball.y });
        } else {
          table.practiceHits += 1;
          this.emitEvent(table, 'wall', Math.abs(ball.vx) / FB_MAX_BALL_SPEED, { x: ball.x, y: ball.y });
        }
      }
    } else if (ball.x + r > FB_WIDTH - 14) {
      if (ball.y > goalMinY && ball.y < goalMaxY) {
        this.scoreFoosballGoal(table, 0);
        return;
      }
      ball.x = FB_WIDTH - 14 - r;
      ball.vx = -Math.abs(ball.vx) * FB_WALL_RESTITUTION;
      this.emitEvent(table, 'wall', Math.hypot(ball.vx, ball.vy) / FB_MAX_BALL_SPEED, { x: ball.x, y: ball.y });
    }

    // Rod figure collisions (generous kick reach so center & adjacent zones are always playable)
    for (const rod of table.rods) {
      if (!rod.active) continue;
      const kicking = rod.kickTimer > 0;
      const reachX = kicking ? FB_FIGURE_HALF_W + 32 : FB_FIGURE_HALF_W + 5;
      if (Math.abs(ball.x - rod.x) > reachX + r) continue;

      const ys = getRodPlayerYs(rod);
      for (const fy of ys) {
        const dy = ball.y - fy;
        if (Math.abs(dy) > FB_FIGURE_HALF_H + r + (kicking ? 8 : 0)) continue;

        const dx = ball.x - rod.x;
        const clampedX = clamp(dx, -FB_FIGURE_HALF_W, FB_FIGURE_HALF_W);
        const clampedY = clamp(dy, -FB_FIGURE_HALF_H, FB_FIGURE_HALF_H);
        const cx = dx - clampedX;
        const cy = dy - clampedY;
        const dist = Math.hypot(cx, cy);

        const effectiveReach = kicking ? r + 28 : r + 2;
        if (dist > effectiveReach) continue;

        if (kicking) {
          // Crisp spin kick forward toward opponent goal!
          const power = 760 + Math.abs(rod.vy) * 0.45;
          const lateralRatio = clamp(dy / (FB_FIGURE_HALF_H + r), -1, 1);
          ball.vx = rod.kickDir * power;
          ball.vy = lateralRatio * 340 + rod.vy * 0.55;
          ball.x = rod.x + rod.kickDir * (reachX + r + 1);
          this.emitEvent(table, 'hit', 1, { team: rod.team, x: ball.x, y: ball.y });
        } else {
          // Block & deflect based on contact normal
          const nx = dist > 0.001 ? cx / dist : dx >= 0 ? 1 : -1;
          const ny = dist > 0.001 ? cy / dist : 0;
          ball.x = rod.x + clampedX + nx * (r + 1);
          ball.y = fy + clampedY + ny * (r + 1);

          const dot = ball.vx * nx + ball.vy * ny;
          if (dot < 0) {
            ball.vx -= 1.82 * dot * nx;
            ball.vy -= 1.82 * dot * ny;
          }
          ball.vy += rod.vy * 0.48;
          this.emitEvent(table, 'hit', 0.5, { team: rod.team, x: ball.x, y: ball.y });
        }
        break;
      }
    }

    // Speed clamp & NaN safety
    if (!Number.isFinite(ball.vx) || !Number.isFinite(ball.vy)) {
      ball.vx = 0;
      ball.vy = 0;
    }
    const speed = Math.hypot(ball.vx, ball.vy);
    if (speed > FB_MAX_BALL_SPEED) {
      const s = FB_MAX_BALL_SPEED / speed;
      ball.vx *= s;
      ball.vy *= s;
    }

    // Anti-deadlock gentle roll if ball ever slows down between rods
    if (speed < 60) {
      table.stuckTimerSec += dt;
      if (table.stuckTimerSec > 0.6) {
        table.stuckTimerSec = 0;
        // Nudge toward the nearest team's midfield rod so players can immediately strike it
        const nudgeDir = ball.x <= FB_WIDTH / 2 ? -1 : 1;
        ball.vx = nudgeDir * 220;
        ball.vy = randomSignedFloat(110, 190);
      }
    } else {
      table.stuckTimerSec = 0;
    }
  }

  private scoreFoosballGoal(table: FoosballTable, scorerTeam: 0 | 1): void {
    table.scores[scorerTeam] += 1;
    table.lastScorerTeam = scorerTeam;
    table.ball.x = FB_WIDTH / 2;
    table.ball.y = FB_HEIGHT / 2;
    table.ball.vx = 0;
    table.ball.vy = 0;

    if (table.scores[scorerTeam] >= FB_WIN_SCORE) {
      table.status = 'finished';
      table.winnerSeat = scorerTeam;
      this.emitEvent(table, 'match_end', 1, {
        team: scorerTeam,
        x: scorerTeam === 0 ? FB_WIDTH : 0,
        y: FB_HEIGHT / 2,
      });
    } else {
      table.goalPauseSec = FB_GOAL_PAUSE_SEC;
      this.emitEvent(table, 'goal', 1, {
        team: scorerTeam,
        x: scorerTeam === 0 ? FB_WIDTH : 0,
        y: FB_HEIGHT / 2,
      });
    }
  }
}
