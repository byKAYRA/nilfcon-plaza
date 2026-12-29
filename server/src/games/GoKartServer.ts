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

export const GOKART_MAX_PLAYERS = 6;
export const GOKART_TOTAL_LAPS = 3;
export const GOKART_CHECKPOINT_COUNT = 6;
export const GOKART_SEAT_GRACE_MS = 90_000;
export const GOKART_LIGHTS_INTERVAL_MS = 900;
export const GOKART_MIN_CHECKPOINT_MS = 1_200;
export const GOKART_MIN_LAP_MS = 7_500;
export const GOKART_CHECKPOINT_TOLERANCE_M = 15.0;
export const GOKART_TRACK_CENTER = { x: -46, y: 0, z: 38 } as const;
export const GOKART_TRACK_HALF_WIDTH = 3.55;
export const GOKART_MAX_LEADERBOARD = 12;

export const GOKART_LIVERY_COLORS: readonly string[] = [
  '#C24136', // NilfCon Kırmızısı
  '#2D5447', // Çam Yeşili
  '#D4A259', // Antik Pirinç
  '#3A5A78', // Boğaz Çeliği
  '#9C4A2F', // Bakır Kestane
  '#F4EFE6', // Kış Fildişi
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

/**
 * Parametric centerline point matching client/src/world/VenueArchitectures.ts exactly.
 */
function sampleTrackPoint(t: number): { x: number; z: number } {
  const rx = 19.6 + Math.sin(t * 2) * 1.4;
  const rz = 13.6 + Math.cos(t * 2) * 1.1;
  const chicane = Math.sin(t * 4) * 0.95;
  return {
    x: GOKART_TRACK_CENTER.x + Math.cos(t) * rx,
    z: GOKART_TRACK_CENTER.z + Math.sin(t) * (rz + chicane * 0.45),
  };
}

function buildCheckpointGates(): GoKartCheckpointGate[] {
  const gates: GoKartCheckpointGate[] = [];
  const eps = 0.01;
  for (let i = 0; i < GOKART_CHECKPOINT_COUNT; i++) {
    const t = (i / GOKART_CHECKPOINT_COUNT) * Math.PI * 2;
    const p = sampleTrackPoint(t);
    const prev = sampleTrackPoint(t - eps);
    const next = sampleTrackPoint(t + eps);
    const tx = next.x - prev.x;
    const tz = next.z - prev.z;
    const yaw = Math.atan2(tx, tz);
    gates.push({ index: i, x: p.x, z: p.z, yaw });
  }
  return gates;
}

function getGridSpawn(seatIndex: number): { x: number; y: number; z: number; yaw: number } {
  // Two-by-two staggered F1 grid slightly behind start line (t = 0).
  const row = Math.floor(seatIndex / 2);
  const col = seatIndex % 2 === 0 ? -1 : 1;
  const tBehind = -0.045 - row * 0.055;
  const p = sampleTrackPoint(tBehind);
  const prev = sampleTrackPoint(tBehind - 0.01);
  const next = sampleTrackPoint(tBehind + 0.01);
  const tx = next.x - prev.x;
  const tz = next.z - prev.z;
  const len = Math.hypot(tx, tz) || 1;
  const nx = tx / len;
  const nz = tz / len;
  const perpX = -nz;
  const perpZ = nx;
  const lateral = col * 1.45;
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
          racer.x = clamp(x, GOKART_TRACK_CENTER.x - 32, GOKART_TRACK_CENTER.x + 32);
          racer.z = clamp(z, GOKART_TRACK_CENTER.z - 26, GOKART_TRACK_CENTER.z + 26);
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

        // Strict ordering validation prevents skipping or reversing laps
        if (cpIndex !== racer.nextCheckpoint) {
          return {
            ok: false,
            error: `Sıra dışı kontrol noktası. Beklenen: ${racer.nextCheckpoint}, Gelen: ${cpIndex}`,
          };
        }

        // Anti-cheat elapsed time validation
        const lastRef = racer.lastCheckpointAtMs || table.raceStartMs;
        if (nowMs - lastRef < GOKART_MIN_CHECKPOINT_MS) {
          return { ok: false, error: 'Kontrol noktası çok hızlı geçildi.' };
        }

        // Spatial proximity check (if position provided)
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

        racer.lastCheckpointAtMs = nowMs;
        racer.totalCheckpointsPassed += 1;

        if (cpIndex === 0) {
          // Crossed start/finish line after hitting all 5 intermediate checkpoints!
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
          racer.checkpointsPassedInLap += 1;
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
