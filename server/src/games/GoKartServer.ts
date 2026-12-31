import crypto from 'node:crypto';
import type { GameTableSummary, MiniGameType } from '@nilfcon/shared';

export interface IGameModule {
  readonly gameTypes: MiniGameType[];
  join(
    tableId: string,
    gameType: MiniGameType,
    playerId: string,
    playerName: string,
    preferredSeat?: number
  ): { ok: boolean; error?: string; seatIndex?: number };
  leave(tableId: string, playerId: string): { ok: boolean; error?: string };
  disconnect(playerId: string): { tableId: string; playerIds: string[] }[];
  reconnect(playerId: string): { tableId: string; playerIds: string[] }[];
  action(
    tableId: string,
    playerId: string,
    payload: Record<string, unknown>
  ): { ok: boolean; error?: string; playerIds?: string[] };
  getTableSummaries(): GameTableSummary[];
  getStateForPlayer(tableId: string, playerId: string): Record<string, unknown> | null;
  tick?(dtSec: number, nowMs: number): { tableId: string; playerIds: string[] }[];
}

export const GOKART_MAX_PLAYERS = 8;
export const GOKART_TOTAL_LAPS = 3;
export const GOKART_CHECKPOINT_COUNT = 6;
export const GOKART_SEAT_GRACE_MS = 90_000;
export const GOKART_LIGHTS_INTERVAL_MS = 900;
export const GOKART_MIN_CHECKPOINT_MS = 450;
export const GOKART_MIN_LAP_MS = 6_000;
export const GOKART_CHECKPOINT_TOLERANCE_M = 30.0;
export const GOKART_TRACK_CENTER = { x: -88, y: 0, z: 72 } as const;
export const GOKART_TRACK_HALF_WIDTH = 5.1;
export const GOKART_MAX_LEADERBOARD = 12;

export const GOKART_LIVERY_COLORS: readonly string[] = [
  '#C24136', // NilfCon Kırmızısı
  '#2D5447', // Çam Yeşili
  '#D4A259', // Antik Pirinç
  '#3A5A78', // Boğaz Çeliği
  '#9C4A2F', // Bakır Kestane
  '#F4EFE6', // Kış Fildişi
  '#6B3FA0', // Gece Moru
  '#2A9D8F', // Kış Turkuazı
];

export type GoKartPhase = 'waiting' | 'countdown' | 'racing' | 'finished';
export type GoKartMode = 'pvp' | 'time_trial';

export interface GoKartCheckpointGate {
  index: number;
  x: number;
  z: number;
  yaw: number;
}

export interface GoKartLeaderboardEntry {
  playerId: string;
  playerName: string;
  lapTimeMs: number;
  totalTimeMs: number | null;
  mode: GoKartMode;
  achievedAtMs: number;
}

export interface GoKartRacerState {
  playerId: string;
  playerName: string;
  seatIndex: number;
  liveryColor: string;
  connected: boolean;
  disconnectedAtMs: number | null;
  ready: boolean;
  // Race progress
  lap: number; // 1..GOKART_TOTAL_LAPS
  nextCheckpoint: number; // 0..GOKART_CHECKPOINT_COUNT-1 (0 finishes lap once passed all)
  checkpointsPassedInLap: number; // 0..GOKART_CHECKPOINT_COUNT
  totalCheckpointsPassed: number;
  lastCheckpointAtMs: number;
  lapStartMs: number;
  lapTimesMs: number[];
  bestLapMs: number | null;
  finished: boolean;
  finishMs: number | null;
  totalTimeMs: number | null;
  finishPosition: number | null;
  // Live telemetry (only real players)
  x: number;
  y: number;
  z: number;
  yaw: number;
  speedKmh: number;
  drifting: boolean;
  boosting: boolean;
  steering: number;
  progress: number; // 0..1 within current lap
}

interface GoKartTable {
  tableId: string;
  label: string;
  maxPlayers: number;
  phase: GoKartPhase;
  mode: GoKartMode;
  players: Map<string, GoKartRacerState>;
  countdownStartMs: number | null;
  lightsScheduleMs: number[]; // 5 ascending timestamps (ms) when each red light turns on
  lightsLit: number; // 0..5
  raceStartMs: number | null; // exact server timestamp when all lights go out
  finishedAtMs: number | null;
  winnerId: string | null;
  winnerName: string | null;
}

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return Math.max(min, Math.min(max, v));
}

interface TrackPt {
  x: number;
  z: number;
}

/**
 * Pure-TS centripetal Catmull-Rom closed loop + 6 Laplacian smoothing passes,
 * matching client/src/world/VenueArchitectures.ts getGoKartTrackPoints(224) identically.
 */
function buildTrackSamples(sampleCount = 224): {
  pts: TrackPt[];
  cumArc: number[];
  totalLen: number;
} {
  const cx = GOKART_TRACK_CENTER.x;
  const cz = GOKART_TRACK_CENTER.z;
  const ctrl: TrackPt[] = [
    [0, -34],      // Start/Finish straight center (z = 38, heading +X East)
    [24, -34],     // Main straight east
    [48, -34],     // T1 braking zone
    [58, -22],     // T1 hairpin entry
    [54, -4],      // T1 hairpin exit
    [34, 4],       // T2 Esses entry
    [24, 19],      // T3 Esses left apex
    [46, 33],      // T4 Esses right apex
    [60, 50],      // T5 fast sweeper
    [52, 69],      // T6 onto fast back straight
    [26, 76],      // Back straight east
    [-4, 76],      // Back straight mid
    [-34, 76],     // Back straight west
    [-58, 67],     // T7 braking into west chicane
    [-66, 47],     // T8 chicane outer left
    [-40, 31],     // T9 technical chicane inner apex
    [-63, 13],     // T10 chicane exit left
    [-66, -12],    // T11 fast sweeping left
    [-54, -28],    // T12 final corner onto main straight
    [-36, -34],    // Main straight entry
    [-18, -34],    // Main straight west half
  ].map(([dx, dz]) => ({ x: cx + dx, z: cz + dz }));

  const nCtrl = ctrl.length;
  const knotEps = 1e-4;
  const evalSegment = (i: number, u: number): TrackPt => {
    const p0 = ctrl[(i - 1 + nCtrl) % nCtrl];
    const p1 = ctrl[i % nCtrl];
    const p2 = ctrl[(i + 1) % nCtrl];
    const p3 = ctrl[(i + 2) % nCtrl];

    const dt0 = Math.max(knotEps, Math.sqrt(Math.hypot(p1.x - p0.x, p1.z - p0.z)));
    const dt1 = Math.max(knotEps, Math.sqrt(Math.hypot(p2.x - p1.x, p2.z - p1.z)));
    const dt2 = Math.max(knotEps, Math.sqrt(Math.hypot(p3.x - p2.x, p3.z - p2.z)));

    const t0 = 0;
    const t1 = t0 + dt0;
    const t2 = t1 + dt1;
    const t3 = t2 + dt2;
    const t = t1 + u * (t2 - t1);

    const lerp = (a: TrackPt, b: TrackPt, ta: number, tb: number): TrackPt => {
      const denom = tb - ta || 1;
      const w1 = (tb - t) / denom;
      const w2 = (t - ta) / denom;
      return { x: a.x * w1 + b.x * w2, z: a.z * w1 + b.z * w2 };
    };

    const a1 = lerp(p0, p1, t0, t1);
    const a2 = lerp(p1, p2, t1, t2);
    const a3 = lerp(p2, p3, t2, t3);
    const b1 = lerp(a1, a2, t0, t2);
    const b2 = lerp(a2, a3, t1, t3);
    return lerp(b1, b2, t1, t2);
  };

  // Oversample then arc-length resample identically to THREE.CatmullRomCurve3.getSpacedPoints
  const oversample = nCtrl * 32;
  const raw: TrackPt[] = [];
  const rawArc: number[] = [0];
  let rawLen = 0;
  for (let s = 0; s < oversample; s++) {
    const f = (s / oversample) * nCtrl;
    const seg = Math.floor(f);
    const p = evalSegment(seg, f - seg);
    if (s > 0) {
      rawLen += Math.hypot(p.x - raw[s - 1].x, p.z - raw[s - 1].z);
      rawArc.push(rawLen);
    }
    raw.push(p);
  }
  const closeLen = Math.hypot(raw[0].x - raw[oversample - 1].x, raw[0].z - raw[oversample - 1].z);
  rawLen += closeLen;

  let dense: TrackPt[] = [];
  let ri = 0;
  for (let i = 0; i < sampleCount; i++) {
    const target = (i / sampleCount) * rawLen;
    while (ri < oversample - 1 && rawArc[ri + 1] < target) ri++;
    const a = raw[ri];
    const b = raw[(ri + 1) % oversample];
    const ta = rawArc[ri];
    const tb = ri < oversample - 1 ? rawArc[ri + 1] : rawLen;
    const frac = tb - ta > 1e-6 ? (target - ta) / (tb - ta) : 0;
    dense.push({ x: a.x + (b.x - a.x) * frac, z: a.z + (b.z - a.z) * frac });
  }

  for (let pass = 0; pass < 6; pass++) {
    dense = dense.map((p, i) => {
      const prev = dense[(i - 1 + sampleCount) % sampleCount];
      const next = dense[(i + 1) % sampleCount];
      return {
        x: prev.x * 0.25 + p.x * 0.5 + next.x * 0.25,
        z: prev.z * 0.25 + p.z * 0.5 + next.z * 0.25,
      };
    });
  }

  const cumArc: number[] = [0];
  let totalLen = 0;
  for (let i = 1; i < sampleCount; i++) {
    totalLen += Math.hypot(dense[i].x - dense[i - 1].x, dense[i].z - dense[i - 1].z);
    cumArc.push(totalLen);
  }
  totalLen += Math.hypot(dense[0].x - dense[sampleCount - 1].x, dense[0].z - dense[sampleCount - 1].z);
  return { pts: dense, cumArc, totalLen };
}

const F1_TRACK = buildTrackSamples(224);

function buildCheckpointGates(): GoKartCheckpointGate[] {
  const { pts, cumArc, totalLen } = F1_TRACK;
  const n = pts.length;
  const gates: GoKartCheckpointGate[] = [];
  for (let i = 0; i < GOKART_CHECKPOINT_COUNT; i++) {
    const targetArc = (i / GOKART_CHECKPOINT_COUNT) * totalLen;
    let si = 0;
    for (let j = 0; j < n; j++) {
      if (cumArc[j] >= targetArc) {
        si = j;
        break;
      }
    }
    const p = pts[si];
    const prev = pts[(si - 1 + n) % n];
    const next = pts[(si + 1) % n];
    const yaw = Math.atan2(next.x - prev.x, next.z - prev.z);
    gates.push({ index: i, x: p.x, z: p.z, yaw });
  }
  return gates;
}

function getGridSpawn(seatIndex: number): { x: number; y: number; z: number; yaw: number } {
  const { pts, cumArc, totalLen } = F1_TRACK;
  const n = pts.length;
  // Two-by-two staggered F1 grid behind start/finish gantry by arc length
  const row = Math.floor(seatIndex / 2);
  const col = seatIndex % 2 === 0 ? -1 : 1;
  const metersBehindStart = 3.6 + row * 3.8;
  const targetArc = ((totalLen - metersBehindStart) % totalLen + totalLen) % totalLen;

  let si = 0;
  let bestDiff = Infinity;
  for (let i = 0; i < n; i++) {
    const d = Math.abs(cumArc[i] - targetArc);
    if (d < bestDiff) {
      bestDiff = d;
      si = i;
    }
  }
  const p = pts[si];
  const prev = pts[(si - 1 + n) % n];
  const next = pts[(si + 1) % n];
  const tx = next.x - prev.x;
  const tz = next.z - prev.z;
  const len = Math.hypot(tx, tz) || 1;
  const nx = tx / len;
  const nz = tz / len;
  const perpX = -nz;
  const perpZ = nx;
  const lateral = col * 1.9;
  return {
    x: p.x + perpX * lateral,
    y: 0.09,
    z: p.z + perpZ * lateral,
    yaw: Math.atan2(nx, nz),
  };
}

export class GoKartServer implements IGameModule {
  public readonly gameTypes: MiniGameType[] = ['gokart'];

  private readonly tables = new Map<string, GoKartTable>();
  private readonly playerToTable = new Map<string, string>();
  private readonly checkpoints: GoKartCheckpointGate[] = buildCheckpointGates();
  private readonly leaderboardByPlayer = new Map<string, GoKartLeaderboardEntry>();
  private leaderboard: GoKartLeaderboardEntry[] = [];

  constructor(defaultTableIds: string[] = ['gokart-1']) {
    for (const id of defaultTableIds) {
      this.getOrCreateTable(id);
    }
  }

  public getCheckpoints(): readonly GoKartCheckpointGate[] {
    return this.checkpoints;
  }

  private getOrCreateTable(tableId: string): GoKartTable {
    let table = this.tables.get(tableId);
    if (!table) {
      table = {
        tableId,
        label: tableId === 'gokart-1' ? 'NilfCon Karting GP' : `Karting Pisti (${tableId})`,
        maxPlayers: GOKART_MAX_PLAYERS,
        phase: 'waiting',
        mode: 'pvp',
        players: new Map(),
        countdownStartMs: null,
        lightsScheduleMs: [],
        lightsLit: 0,
        raceStartMs: null,
        finishedAtMs: null,
        winnerId: null,
        winnerName: null,
      };
      this.tables.set(tableId, table);
    }
    return table;
  }

  private findFreeSeat(table: GoKartTable, preferredSeat?: number): number | null {
    const taken = new Set<number>();
    for (const p of table.players.values()) taken.add(p.seatIndex);
    if (
      typeof preferredSeat === 'number' &&
      Number.isInteger(preferredSeat) &&
      preferredSeat >= 0 &&
      preferredSeat < table.maxPlayers &&
      !taken.has(preferredSeat)
    ) {
      return preferredSeat;
    }
    for (let i = 0; i < table.maxPlayers; i++) {
      if (!taken.has(i)) return i;
    }
    return null;
  }

  private resetRacerForGrid(racer: GoKartRacerState): void {
    const spawn = getGridSpawn(racer.seatIndex);
    racer.lap = 1;
    racer.nextCheckpoint = 1; // Starts at gate 0 line; first required checkpoint is gate 1
    racer.checkpointsPassedInLap = 1; // Gate 0 counts as crossed at launch
    racer.totalCheckpointsPassed = 0;
    racer.lastCheckpointAtMs = 0;
    racer.lapStartMs = 0;
    racer.lapTimesMs = [];
    racer.bestLapMs = null;
    racer.finished = false;
    racer.finishMs = null;
    racer.totalTimeMs = null;
    racer.finishPosition = null;
    racer.x = spawn.x;
    racer.y = spawn.y;
    racer.z = spawn.z;
    racer.yaw = spawn.yaw;
    racer.speedKmh = 0;
    racer.drifting = false;
    racer.boosting = false;
    racer.steering = 0;
    racer.progress = 0;
  }

  private startRaceSequence(table: GoKartTable, mode: GoKartMode, nowMs: number): void {
    table.phase = 'countdown';
    table.mode = mode;
    table.countdownStartMs = nowMs;
    table.lightsLit = 0;
    table.finishedAtMs = null;
    table.winnerId = null;
    table.winnerName = null;

    // 5 F1 red lights spaced at GOKART_LIGHTS_INTERVAL_MS, then CSPRNG lights-out hold
    const schedule: number[] = [];
    for (let i = 0; i < 5; i++) {
      schedule.push(nowMs + (i + 1) * GOKART_LIGHTS_INTERVAL_MS);
    }
    const lightsOutHoldMs = crypto.randomInt(420, 1180);
    table.lightsScheduleMs = schedule;
    table.raceStartMs = schedule[4] + lightsOutHoldMs;

    for (const racer of table.players.values()) {
      this.resetRacerForGrid(racer);
      racer.ready = true;
    }
  }

  private resetTableToLobby(table: GoKartTable): void {
    table.phase = 'waiting';
    table.mode = 'pvp';
    table.countdownStartMs = null;
    table.lightsScheduleMs = [];
    table.lightsLit = 0;
    table.raceStartMs = null;
    table.finishedAtMs = null;
    table.winnerId = null;
    table.winnerName = null;
    for (const racer of table.players.values()) {
      this.resetRacerForGrid(racer);
      racer.ready = false;
    }
  }

  private getSortedStandings(table: GoKartTable): GoKartRacerState[] {
    return Array.from(table.players.values()).sort((a, b) => {
      if (a.finished && b.finished) {
        return (a.finishMs ?? Number.MAX_SAFE_INTEGER) - (b.finishMs ?? Number.MAX_SAFE_INTEGER);
      }
      if (a.finished !== b.finished) return a.finished ? -1 : 1;
      if (a.lap !== b.lap) return b.lap - a.lap;
      if (a.totalCheckpointsPassed !== b.totalCheckpointsPassed) {
        return b.totalCheckpointsPassed - a.totalCheckpointsPassed;
      }
      if (a.progress !== b.progress) return b.progress - a.progress;
      return a.seatIndex - b.seatIndex;
    });
  }

  private recordLeaderboard(
    racer: GoKartRacerState,
    lapTimeMs: number,
    totalTimeMs: number | null,
    mode: GoKartMode,
    nowMs: number
  ): void {
    const existing = this.leaderboardByPlayer.get(racer.playerId);
    if (!existing || lapTimeMs < existing.lapTimeMs) {
      this.leaderboardByPlayer.set(racer.playerId, {
        playerId: racer.playerId,
        playerName: racer.playerName,
        lapTimeMs,
        totalTimeMs,
        mode,
        achievedAtMs: nowMs,
      });
    } else if (totalTimeMs !== null && existing.totalTimeMs === null) {
      existing.totalTimeMs = totalTimeMs;
    }

    this.leaderboard = Array.from(this.leaderboardByPlayer.values())
      .sort((a, b) => a.lapTimeMs - b.lapTimeMs)
      .slice(0, GOKART_MAX_LEADERBOARD);
  }

  public join(
    tableId: string,
    gameType: MiniGameType,
    playerId: string,
    playerName: string,
    preferredSeat?: number
  ): { ok: boolean; error?: string; seatIndex?: number } {
    if (gameType !== 'gokart') {
      return { ok: false, error: 'Geçersiz oyun türü.' };
    }

    const prevTableId = this.playerToTable.get(playerId);
    if (prevTableId && prevTableId !== tableId) {
      this.leave(prevTableId, playerId);
    }

    const table = this.getOrCreateTable(tableId);
    const existing = table.players.get(playerId);
    if (existing) {
      existing.connected = true;
      existing.disconnectedAtMs = null;
      existing.playerName = playerName.slice(0, 24) || existing.playerName;
      return { ok: true, seatIndex: existing.seatIndex };
    }

    if (table.phase === 'racing' || table.phase === 'countdown') {
      return {
        ok: false,
        error: 'Yarış şu anda devam ediyor. Bitmesini bekle ve sonraki tura katıl.',
      };
    }

    const seatIndex = this.findFreeSeat(table, preferredSeat);
    if (seatIndex === null) {
      return { ok: false, error: 'Karting pisti şu anda dolu (maksimum 6 oyuncu).' };
    }

    const spawn = getGridSpawn(seatIndex);
    const racer: GoKartRacerState = {
      playerId,
      playerName: playerName.slice(0, 24) || `Sürücü ${seatIndex + 1}`,
      seatIndex,
      liveryColor: GOKART_LIVERY_COLORS[seatIndex % GOKART_LIVERY_COLORS.length],
      connected: true,
      disconnectedAtMs: null,
      ready: false,
      lap: 1,
      nextCheckpoint: 1,
      checkpointsPassedInLap: 1,
      totalCheckpointsPassed: 0,
      lastCheckpointAtMs: 0,
      lapStartMs: 0,
      lapTimesMs: [],
      bestLapMs: null,
      finished: false,
      finishMs: null,
      totalTimeMs: null,
      finishPosition: null,
      x: spawn.x,
      y: spawn.y,
      z: spawn.z,
      yaw: spawn.yaw,
      speedKmh: 0,
      drifting: false,
      boosting: false,
      steering: 0,
      progress: 0,
    };

    table.players.set(playerId, racer);
    this.playerToTable.set(playerId, tableId);
    return { ok: true, seatIndex };
  }

  public leave(tableId: string, playerId: string): { ok: boolean; error?: string } {
    const table = this.tables.get(tableId);
    if (!table) return { ok: false, error: 'Masa bulunamadı.' };
    if (!table.players.has(playerId)) return { ok: true };

    table.players.delete(playerId);
    if (this.playerToTable.get(playerId) === tableId) {
      this.playerToTable.delete(playerId);
    }

    this.checkTablePostLeave(table);
    return { ok: true };
  }

  private checkTablePostLeave(table: GoKartTable): void {
    const connectedCount = Array.from(table.players.values()).filter((p) => p.connected).length;
    if (table.players.size === 0 || connectedCount === 0) {
      this.resetTableToLobby(table);
      return;
    }

    if (table.phase === 'racing') {
      const activeConnected = Array.from(table.players.values()).filter((p) => p.connected);
      if (activeConnected.length > 0 && activeConnected.every((p) => p.finished)) {
        table.phase = 'finished';
        table.finishedAtMs = Date.now();
      }
    }
  }

  public disconnect(playerId: string): { tableId: string; playerIds: string[] }[] {
    const tableId = this.playerToTable.get(playerId);
    if (!tableId) return [];
    const table = this.tables.get(tableId);
    if (!table) return [];
    const racer = table.players.get(playerId);
    if (!racer) return [];

    // Keep seat reserved for 90s — NEVER wipe seat immediately!
    racer.connected = false;
    racer.disconnectedAtMs = Date.now();
    return [{ tableId, playerIds: Array.from(table.players.keys()) }];
  }

  public reconnect(playerId: string): { tableId: string; playerIds: string[] }[] {
    const tableId = this.playerToTable.get(playerId);
    if (!tableId) return [];
    const table = this.tables.get(tableId);
    if (!table) return [];
    const racer = table.players.get(playerId);
    if (!racer) return [];

    racer.connected = true;
    racer.disconnectedAtMs = null;
    return [{ tableId, playerIds: Array.from(table.players.keys()) }];
  }

  public action(
    tableId: string,
    playerId: string,
    payload: Record<string, unknown>
  ): { ok: boolean; error?: string; playerIds?: string[] } {
    const table = this.tables.get(tableId);
    if (!table) return { ok: false, error: 'Karting pisti bulunamadı.' };
    const racer = table.players.get(playerId);
    if (!racer) return { ok: false, error: 'Önce karting pistine katılmalısın.' };

    const actionType = String(payload.type ?? '');
    const nowMs = Date.now();
    const allIds = Array.from(table.players.keys());

    switch (actionType) {
      case 'ready': {
        if (table.phase !== 'waiting') {
          return { ok: false, error: 'Hazır durumu yalnızca lobide değiştirilebilir.' };
        }
        racer.ready = typeof payload.ready === 'boolean' ? payload.ready : !racer.ready;
        return { ok: true, playerIds: allIds };
      }

      case 'solo_start': {
        if (table.phase === 'countdown' || table.phase === 'racing') {
          return { ok: false, error: 'Yarış zaten başladı.' };
        }
        const connectedCount = Array.from(table.players.values()).filter((p) => p.connected).length;
        if (connectedCount > 1 && table.phase === 'waiting') {
          return {
            ok: false,
            error:
              'Lobide başka gerçek oyuncular var. Birlikte yarışmak için "Yarışı Başlat" butonunu kullan.',
          };
        }
        this.startRaceSequence(table, 'time_trial', nowMs);
        return { ok: true, playerIds: allIds };
      }

      case 'start_race': {
        if (table.phase !== 'waiting') {
          return { ok: false, error: 'Yarış yalnızca bekleme lobisinden başlatılabilir.' };
        }
        const connected = Array.from(table.players.values()).filter((p) => p.connected);
        if (connected.length < 2) {
          return {
            ok: false,
            error:
              'Çok oyunculu yarış için en az 2 gerçek arkadaş gerekli. Tek başına sürmek için "Tek Başına Zamana Karşı" seçeneğini kullan.',
          };
        }
        this.startRaceSequence(table, 'pvp', nowMs);
        return { ok: true, playerIds: allIds };
      }

      case 'reset_lobby': {
        if (table.phase === 'waiting') return { ok: true, playerIds: allIds };
        this.resetTableToLobby(table);
        return { ok: true, playerIds: allIds };
      }

      case 'telemetry': {
        const x = Number(payload.x);
        const y = Number(payload.y);
        const z = Number(payload.z);
        if (Number.isFinite(x) && Number.isFinite(z)) {
          racer.x = clamp(x, GOKART_TRACK_CENTER.x - 84, GOKART_TRACK_CENTER.x + 84);
          racer.z = clamp(z, GOKART_TRACK_CENTER.z - 84, GOKART_TRACK_CENTER.z + 92);
        }
        if (Number.isFinite(y)) racer.y = clamp(y, -1, 4);
        if (Number.isFinite(Number(payload.yaw))) racer.yaw = Number(payload.yaw);
        if (Number.isFinite(Number(payload.speedKmh))) {
          racer.speedKmh = clamp(Number(payload.speedKmh), 0, 140);
        }
        racer.drifting = Boolean(payload.drifting);
        racer.boosting = Boolean(payload.boosting);
        if (Number.isFinite(Number(payload.steering))) {
          racer.steering = clamp(Number(payload.steering), -1, 1);
        }
        if (Number.isFinite(Number(payload.progress))) {
          racer.progress = clamp(Number(payload.progress), 0, 1);
        }
        return { ok: true, playerIds: allIds };
      }

      case 'checkpoint': {
        if (table.phase !== 'racing' || table.raceStartMs === null || nowMs < table.raceStartMs) {
          return { ok: false, error: 'Yarış henüz başlamadı.' };
        }
        if (racer.finished) {
          return { ok: false, error: 'Yarışı zaten tamamladın.' };
        }

        const cpIndex = Number(payload.checkpointIndex);
        if (!Number.isInteger(cpIndex) || cpIndex < 0 || cpIndex >= GOKART_CHECKPOINT_COUNT) {
          return { ok: false, error: 'Geçersiz kontrol noktası.' };
        }

        // Generous ordering validation: exact expected checkpoint OR adjacent catch-up within valid lap progress
        // (prevents false rejections due to latency/packet drop while still blocking reverse/lap-skip exploits!)
        const expected = racer.nextCheckpoint;
        const isExpected = cpIndex === expected;
        const isNextAdjacent =
          expected !== 0 && cpIndex === (expected + 1) % GOKART_CHECKPOINT_COUNT;
        const isFinishCatchup =
          cpIndex === 0 &&
          racer.checkpointsPassedInLap >= GOKART_CHECKPOINT_COUNT - 1;
        if (!isExpected && !isNextAdjacent && !isFinishCatchup) {
          return {
            ok: false,
            error: `Sıra dışı kontrol noktası. Beklenen: ${expected}, Gelen: ${cpIndex}`,
          };
        }

        // Anti-cheat elapsed time validation
        const lastRef = racer.lastCheckpointAtMs || table.raceStartMs;
        if (nowMs - lastRef < GOKART_MIN_CHECKPOINT_MS) {
          return { ok: false, error: 'Kontrol noktası çok hızlı geçildi.' };
        }

        // Generous spatial proximity check (if position provided)
        const px = typeof payload.x === 'number' ? payload.x : racer.x;
        const pz = typeof payload.z === 'number' ? payload.z : racer.z;
        const gate = this.checkpoints[cpIndex];
        const dist = Math.hypot(px - gate.x, pz - gate.z);
        if (dist > GOKART_CHECKPOINT_TOLERANCE_M) {
          return {
            ok: false,
            error: 'Kontrol noktası kapısından yeterince yakından geçilmedi.',
          };
        }

        const advanceCount = isNextAdjacent ? 2 : 1;
        racer.lastCheckpointAtMs = nowMs;
        racer.totalCheckpointsPassed += advanceCount;

        if (cpIndex === 0) {
          // Crossed start/finish line after completing the lap checkpoints!
          const lapStart = racer.lapStartMs || table.raceStartMs;
          const lapTimeMs = nowMs - lapStart;
          if (lapTimeMs < GOKART_MIN_LAP_MS) {
            return { ok: false, error: 'Tur süresi gerçekçi değil.' };
          }

          racer.lapTimesMs.push(lapTimeMs);
          if (racer.bestLapMs === null || lapTimeMs < racer.bestLapMs) {
            racer.bestLapMs = lapTimeMs;
          }

          if (racer.lap >= GOKART_TOTAL_LAPS) {
            // Finished 3 laps!
            racer.finished = true;
            racer.finishMs = nowMs;
            racer.totalTimeMs = nowMs - table.raceStartMs;
            const finishedCount = Array.from(table.players.values()).filter((p) => p.finished).length;
            racer.finishPosition = finishedCount;
            racer.progress = 1;

            if (!table.winnerId) {
              table.winnerId = racer.playerId;
              table.winnerName = racer.playerName;
            }

            this.recordLeaderboard(
              racer,
              racer.bestLapMs ?? lapTimeMs,
              racer.totalTimeMs,
              table.mode,
              nowMs
            );

            // End race when all connected real players have finished
            const connected = Array.from(table.players.values()).filter((p) => p.connected);
            if (connected.every((p) => p.finished)) {
              table.phase = 'finished';
              table.finishedAtMs = nowMs;
            }
          } else {
            this.recordLeaderboard(
              racer,
              lapTimeMs,
              null,
              table.mode,
              nowMs
            );
            racer.lap += 1;
            racer.lapStartMs = nowMs;
            racer.checkpointsPassedInLap = 1;
            racer.nextCheckpoint = 1;
            racer.progress = 0;
          }
        } else {
          racer.checkpointsPassedInLap += advanceCount;
          racer.nextCheckpoint = (cpIndex + 1) % GOKART_CHECKPOINT_COUNT;
          racer.progress = cpIndex / GOKART_CHECKPOINT_COUNT;
        }

        return { ok: true, playerIds: allIds };
      }

      case 'leave': {
        this.leave(tableId, playerId);
        return { ok: true, playerIds: Array.from(table.players.keys()) };
      }

      default:
        return { ok: false, error: `Bilinmeyen karting komutu: ${actionType}` };
    }
  }

  public tick(_dtSec: number, nowMs: number): { tableId: string; playerIds: string[] }[] {
    const dirty: { tableId: string; playerIds: string[] }[] = [];

    for (const table of this.tables.values()) {
      let changed = false;

      // Expire seats held longer than 90s grace period
      for (const [pid, racer] of table.players.entries()) {
        if (!racer.connected && racer.disconnectedAtMs !== null) {
          if (nowMs - racer.disconnectedAtMs >= GOKART_SEAT_GRACE_MS) {
            table.players.delete(pid);
            if (this.playerToTable.get(pid) === table.tableId) {
              this.playerToTable.delete(pid);
            }
            changed = true;
          }
        }
      }
      if (changed) {
        this.checkTablePostLeave(table);
      }

      // Advance F1 5-light start sequence
      if (table.phase === 'countdown' && table.raceStartMs !== null) {
        let lit = 0;
        for (const t of table.lightsScheduleMs) {
          if (nowMs >= t) lit += 1;
        }
        if (lit !== table.lightsLit) {
          table.lightsLit = lit;
          changed = true;
        }
        if (nowMs >= table.raceStartMs) {
          table.phase = 'racing';
          table.lightsLit = 0; // All lights out — GO!
          for (const racer of table.players.values()) {
            racer.lapStartMs = table.raceStartMs;
            racer.lastCheckpointAtMs = table.raceStartMs;
          }
          changed = true;
        }
      }

      if (changed) {
        dirty.push({ tableId: table.tableId, playerIds: Array.from(table.players.keys()) });
      }
    }

    return dirty;
  }

  public getTableSummaries(): GameTableSummary[] {
    const out: GameTableSummary[] = [];
    for (const table of this.tables.values()) {
      out.push({
        tableId: table.tableId,
        gameType: 'gokart',
        label: table.label,
        maxPlayers: table.maxPlayers,
        players: Array.from(table.players.values())
          .sort((a, b) => a.seatIndex - b.seatIndex)
          .map((p) => ({
            playerId: p.playerId,
            name: p.playerName,
            seatIndex: p.seatIndex,
            connected: p.connected,
          })),
        status:
          table.phase === 'waiting'
            ? 'waiting'
            : table.phase === 'finished'
              ? 'finished'
              : 'playing',
      });
    }
    return out;
  }

  public getStateForPlayer(tableId: string, playerId: string): Record<string, unknown> | null {
    const table = this.tables.get(tableId);
    if (!table) return null;
    const me = table.players.get(playerId);
    if (!me) return null;

    const nowMs = Date.now();
    const standings = this.getSortedStandings(table);
    const connectedCount = Array.from(table.players.values()).filter((p) => p.connected).length;
    const myBoardEntry = this.leaderboardByPlayer.get(playerId) ?? null;

    return {
      tableId: table.tableId,
      gameType: 'gokart',
      label: table.label,
      maxPlayers: table.maxPlayers,
      status:
        table.phase === 'waiting'
          ? 'waiting'
          : table.phase === 'finished'
            ? 'finished'
            : 'playing',
      phase: table.phase,
      mode: table.mode,
      totalLaps: GOKART_TOTAL_LAPS,
      checkpointCount: GOKART_CHECKPOINT_COUNT,
      checkpoints: this.checkpoints,
      serverNowMs: nowMs,
      countdownStartMs: table.countdownStartMs,
      lightsScheduleMs: table.lightsScheduleMs,
      lightsLit: table.lightsLit,
      raceStartMs: table.raceStartMs,
      finishedAtMs: table.finishedAtMs,
      winnerId: table.winnerId,
      winnerName: table.winnerName,
      myPlayerId: playerId,
      mySeatIndex: me.seatIndex,
      personalBestMs: myBoardEntry?.lapTimeMs ?? null,
      waitingMessage:
        table.phase === 'waiting' && connectedCount < 2
          ? 'Arkadaşını Bekle — ya da hemen Tek Başına Zamana Karşı sür!'
          : null,
      players: standings.map((r, idx) => ({
        playerId: r.playerId,
        playerName: r.playerName,
        seatIndex: r.seatIndex,
        liveryColor: r.liveryColor,
        connected: r.connected,
        ready: r.ready,
        lap: r.lap,
        nextCheckpoint: r.nextCheckpoint,
        checkpointsPassedInLap: r.checkpointsPassedInLap,
        totalCheckpointsPassed: r.totalCheckpointsPassed,
        lapTimesMs: r.lapTimesMs,
        bestLapMs: r.bestLapMs,
        lapStartMs: r.lapStartMs,
        finished: r.finished,
        finishMs: r.finishMs,
        totalTimeMs: r.totalTimeMs,
        finishPosition: r.finishPosition ?? idx + 1,
        x: r.x,
        y: r.y,
        z: r.z,
        yaw: r.yaw,
        speedKmh: r.speedKmh,
        drifting: r.drifting,
        boosting: r.boosting,
        steering: r.steering,
        progress: r.progress,
      })),
      leaderboard: this.leaderboard,
    };
  }
}
