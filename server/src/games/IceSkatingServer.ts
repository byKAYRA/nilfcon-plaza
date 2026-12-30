import crypto from 'node:crypto';
import {
  VENUES,
  type GameTableSummary,
  type MiniGameType,
  type Vec3,
} from '@nilfcon/shared';

export interface IGameModule {
  gameTypes: MiniGameType[];
  join(
    tableId: string,
    gameType: MiniGameType,
    playerId: string,
    playerName: string,
    preferredSeat?: number
  ): { ok: boolean; seatIndex?: number; error?: string };
  leave(tableId: string, playerId: string): { ok: boolean; error?: string };
  disconnect(playerId: string): void;
  reconnect(playerId: string): { tableId: string; seatIndex: number } | null;
  action(
    tableId: string,
    playerId: string,
    payload: Record<string, unknown>
  ): { ok: boolean; error?: string };
  getTableSummaries(): GameTableSummary[];
  getStateForPlayer(tableId: string, playerId: string): Record<string, unknown> | null;
  tick?(dtSec: number, nowMs: number): { tableId: string; playerIds: string[] }[];
}

export type IceSkatingMode = 'free' | 'time_trial' | 'race';
export type IceSkatingPhase = 'waiting' | 'countdown' | 'racing' | 'finished';

export interface SlalomGate {
  index: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  width: number;
  side: 'left' | 'right' | 'center';
  isStartFinish: boolean;
}

export interface IceSkatingLeaderboardTimeEntry {
  playerId: string;
  playerName: string;
  timeMs: number;
  mode: 'time_trial' | 'race';
  achievedAt: number;
}

export interface IceSkatingLeaderboardComboEntry {
  playerId: string;
  playerName: string;
  score: number;
  maxMultiplier: number;
  trickName: string;
  achievedAt: number;
}

export interface IceSkatingRaceWinEntry {
  playerId: string;
  playerName: string;
  wins: number;
  bestTimeMs: number | null;
}

export interface IceSkatingPlayerSnapshot {
  playerId: string;
  playerName: string;
  seatIndex: number;
  connected: boolean;
  ready: boolean;
  mode: IceSkatingMode;
  position: Vec3;
  rotationY: number;
  speed: number;
  carving: boolean;
  trickActive: boolean;
  // Slalom race progress
  lap: number; // 1..totalLaps
  gatesPassed: number; // 0..(gatesPerLap * totalLaps)
  nextGateIndex: number; // 0..(gatesPerLap - 1)
  finished: boolean;
  finishTimeMs: number | null;
  finishRank: number | null;
  runActive: boolean;
  runStartedAtMs: number | null;
  bestTimeMs: number | null;
  // Style & Combo
  styleScore: number;
  currentCombo: number;
  comboPoints: number;
  comboTimerMs: number;
  bestComboScore: number;
  lastTrickName: string | null;
}

export interface IceSkatingEvent {
  id: string;
  kind: 'gate' | 'lap' | 'finish' | 'trick' | 'race_start' | 'race_end' | 'join' | 'leave';
  playerId: string;
  playerName: string;
  message: string;
  timestamp: number;
}

interface InternalSkater {
  playerId: string;
  playerName: string;
  seatIndex: number;
  connected: boolean;
  disconnectedAtMs: number | null;
  ready: boolean;
  mode: IceSkatingMode;
  position: Vec3;
  lastVerifiedX: number;
  lastVerifiedZ: number;
  rotationY: number;
  speed: number;
  carving: boolean;
  trickActive: boolean;
  lap: number;
  gatesPassed: number;
  nextGateIndex: number;
  finished: boolean;
  finishTimeMs: number | null;
  finishRank: number | null;
  runActive: boolean;
  runStartedAtMs: number | null;
  bestTimeMs: number | null;
  styleScore: number;
  currentCombo: number;
  comboPoints: number;
  comboExpiresAtMs: number;
  bestComboScore: number;
  lastTrickName: string | null;
  lastTrickAcceptedAtMs: number;
  lastTelemetryAtMs: number;
  lastGateCrossedAtMs: number;
}

interface InternalRinkTable {
  tableId: string;
  label: string;
  maxPlayers: number;
  mode: IceSkatingMode;
  phase: IceSkatingPhase;
  totalLaps: number;
  gates: SlalomGate[];
  skaters: Map<string, InternalSkater>;
  countdownStartedAtMs: number | null;
  countdownEndsAtMs: number | null;
  raceStartedAtMs: number | null;
  raceParticipantIds: Set<string>;
  finishedCount: number;
  lastCountdownSecond: number;
  lastEvent: IceSkatingEvent | null;
  lastBroadcastAtMs: number;
  dirty: boolean;
}

export const RINK_CENTER: Readonly<Vec3> = VENUES.iceskating.center; // { x: 35, y: 0, z: 2 }
export const RINK_ICE_Y = 0.12;
export const RINK_INNER_RX = 15.4;
export const RINK_INNER_RZ = 19.4;
export const RINK_MAX_PLAYERS = 8;
export const RINK_TOTAL_LAPS = 2;
export const RINK_GATES_PER_LAP = 8;
export const RINK_TOTAL_GATES = RINK_TOTAL_LAPS * RINK_GATES_PER_LAP;
export const RINK_COUNTDOWN_MS = 3_000;
export const RINK_DISCONNECT_GRACE_MS = 90_000;
export const RINK_COMBO_WINDOW_MS = 4_500;

const MAX_SPEED_MPS = 16.5;
const MAX_LEADERBOARD_ENTRIES = 10;
const MIN_TRICK_INTERVAL_MS = 350;
const MIN_GATE_INTERVAL_MS = 450;
const MAX_BASE_TRICK_POINTS = 600;
const MAX_MULTIPLIER = 8;
const PERIODIC_SYNC_MS = 250;

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return Math.max(min, Math.min(max, v));
}

function sanitizeName(raw: unknown, fallback = 'Patenci'): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim();
  return cleaned ? cleaned.slice(0, 24) : fallback;
}

function clampToRinkEllipse(x: number, z: number): { x: number; z: number } {
  const dx = x - RINK_CENTER.x;
  const dz = z - RINK_CENTER.z;
  const nx = dx / RINK_INNER_RX;
  const nz = dz / RINK_INNER_RZ;
  const norm = Math.hypot(nx, nz);
  if (norm <= 1) {
    return { x, z };
  }
  return {
    x: RINK_CENTER.x + (dx / norm),
    z: RINK_CENTER.z + (dz / norm),
  };
}

/**
 * Generates 8 slalom gate arches along the oval ice rink.
 * Uses crypto.randomInt for subtle deterministic-free slalom lateral variance per race.
 */
export function generateSlalomGates(randomizeShift = false): SlalomGate[] {
  const gates: SlalomGate[] = [];
  const baseRx = RINK_INNER_RX * 0.66;
  const baseRz = RINK_INNER_RZ * 0.68;

  for (let i = 0; i < RINK_GATES_PER_LAP; i++) {
    // Counter-clockwise starting at south side (angle = PI/2 -> z = +rz)
    const angle = Math.PI / 2 - (i / RINK_GATES_PER_LAP) * Math.PI * 2;
    const isStartFinish = i === 0;

    let side: 'left' | 'right' | 'center' = 'center';
    let radialScale = 1.0;

    if (!isStartFinish) {
      const jitterInt = randomizeShift ? crypto.randomInt(-6, 7) : 0; // -0.6..+0.6
      const jitter = jitterInt * 0.025;
      if (i % 2 === 1) {
        side = 'right';
        radialScale = clamp(1.16 + jitter, 1.0, 1.26);
      } else {
        side = 'left';
        radialScale = clamp(0.84 + jitter, 0.72, 0.96);
      }
    }

    const gx = RINK_CENTER.x + Math.cos(angle) * baseRx * radialScale;
    const gz = RINK_CENTER.z + Math.sin(angle) * baseRz * radialScale;

    // Tangent direction counter-clockwise around the oval
    const tx = Math.sin(angle) * baseRx;
    const tz = -Math.cos(angle) * baseRz;
    const yaw = Math.atan2(tx, tz);

    gates.push({
      index: i,
      x: Number(gx.toFixed(3)),
      y: RINK_ICE_Y,
      z: Number(gz.toFixed(3)),
      yaw: Number(yaw.toFixed(4)),
      width: isStartFinish ? 3.8 : 3.2,
      side,
      isStartFinish,
    });
  }

  return gates;
}

/**
 * Shortest distance squared from point P to segment AB in XZ plane.
 */
function distToSegmentSqXZ(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number
): number {
  const abx = bx - ax;
  const abz = bz - az;
  const apx = px - ax;
  const apz = pz - az;
  const abLenSq = abx * abx + abz * abz;
  if (abLenSq <= 1e-6) {
    return apx * apx + apz * apz;
  }
  const t = clamp((apx * abx + apz * abz) / abLenSq, 0, 1);
  const cx = ax + abx * t;
  const cz = az + abz * t;
  const dx = px - cx;
  const dz = pz - cz;
  return dx * dx + dz * dz;
}

function getSpawnForSeat(seatIndex: number): { position: Vec3; rotationY: number } {
  const gate0 = generateSlalomGates(false)[0];
  const row = Math.floor(seatIndex / 2);
  const col = seatIndex % 2 === 0 ? -1 : 1;
  // Line up clearly behind start/finish gate (facing +X along counter-clockwise tangent)
  const lateralOffset = col * 1.15;
  const backOffset = 2.6 + row * 1.15;
  const rawX = gate0.x - backOffset;
  const rawZ = gate0.z + lateralOffset;
  const clamped = clampToRinkEllipse(rawX, rawZ);
  return {
    position: { x: clamped.x, y: RINK_ICE_Y, z: clamped.z },
    rotationY: gate0.yaw,
  };
}

/**
 * Server-authoritative Ice Skating module for NilfCon Yılbaşı Meydanı.
 * - ZERO AI bots: multiplayer slalom race waits for real friends ("Arkadaşını Bekle").
 * - Solo Free Skate ("Serbest Süzül") & Time Trial ("Zamana Karşı") supported for 1+ real players.
 * - Authoritative 2-lap slalom gate checking, anti-cheat speed/bounds clamp, trick combo & leaderboards.
 * - 90-second disconnect seat preservation matching NilfCon server rules.
 */
export class IceSkatingServer implements IGameModule {
  public readonly gameTypes: MiniGameType[] = ['iceskating'];

  private readonly tables = new Map<string, InternalRinkTable>();
  private readonly playerToTable = new Map<string, string>();
  private bestTimes: IceSkatingLeaderboardTimeEntry[] = [];
  private bestCombos: IceSkatingLeaderboardComboEntry[] = [];
  private raceWins = new Map<string, IceSkatingRaceWinEntry>();

  constructor() {
    this.ensureTable('iceskating-1', 'NilfCon Buz Pisti');
  }

  private ensureTable(tableId: string, label?: string): InternalRinkTable {
    const existing = this.tables.get(tableId);
    if (existing) return existing;
    const table: InternalRinkTable = {
      tableId,
      label: label ?? 'NilfCon Buz Pisti',
      maxPlayers: RINK_MAX_PLAYERS,
      mode: 'free',
      phase: 'waiting',
      totalLaps: RINK_TOTAL_LAPS,
      gates: generateSlalomGates(false),
      skaters: new Map(),
      countdownStartedAtMs: null,
      countdownEndsAtMs: null,
      raceStartedAtMs: null,
      raceParticipantIds: new Set(),
      finishedCount: 0,
      lastCountdownSecond: -1,
      lastEvent: null,
      lastBroadcastAtMs: 0,
      dirty: false,
    };
    this.tables.set(tableId, table);
    return table;
  }

  private emitEvent(
    table: InternalRinkTable,
    kind: IceSkatingEvent['kind'],
    playerId: string,
    playerName: string,
    message: string,
    nowMs: number
  ): void {
    table.lastEvent = {
      id: crypto.randomUUID(),
      kind,
      playerId,
      playerName,
      message,
      timestamp: nowMs,
    };
    table.dirty = true;
  }

  private findFreeSeat(table: InternalRinkTable, preferredSeat?: number): number | null {
    const used = new Set<number>();
    for (const s of table.skaters.values()) {
      used.add(s.seatIndex);
    }
    if (
      typeof preferredSeat === 'number' &&
      Number.isInteger(preferredSeat) &&
      preferredSeat >= 0 &&
      preferredSeat < table.maxPlayers &&
      !used.has(preferredSeat)
    ) {
      return preferredSeat;
    }
    for (let i = 0; i < table.maxPlayers; i++) {
      if (!used.has(i)) return i;
    }
    return null;
  }

  private getConnectedCount(table: InternalRinkTable): number {
    let count = 0;
    for (const s of table.skaters.values()) {
      if (s.connected) count++;
    }
    return count;
  }

  private resetSkaterRun(skater: InternalSkater, mode: IceSkatingMode, runActive: boolean, nowMs: number): void {
    const spawn = getSpawnForSeat(skater.seatIndex);
    skater.mode = mode;
    skater.lap = 1;
    skater.gatesPassed = 0;
    skater.nextGateIndex = 0;
    skater.finished = false;
    skater.finishTimeMs = null;
    skater.finishRank = null;
    skater.runActive = runActive;
    skater.runStartedAtMs = runActive ? nowMs : null;
    skater.lastGateCrossedAtMs = 0;
    if (mode !== 'free') {
      skater.position = { ...spawn.position };
      skater.lastVerifiedX = spawn.position.x;
      skater.lastVerifiedZ = spawn.position.z;
      skater.rotationY = spawn.rotationY;
      skater.speed = 0;
    }
  }

  private recordBestTime(
    playerId: string,
    playerName: string,
    timeMs: number,
    mode: 'time_trial' | 'race',
    nowMs: number
  ): void {
    const rounded = Math.round(timeMs);
    if (!Number.isFinite(rounded) || rounded < 4_000 || rounded > 600_000) return;

    const existing = this.bestTimes.find((e) => e.playerId === playerId && e.mode === mode);
    if (existing) {
      if (rounded < existing.timeMs) {
        existing.timeMs = rounded;
        existing.playerName = playerName;
        existing.achievedAt = nowMs;
      }
    } else {
      this.bestTimes.push({
        playerId,
        playerName,
        timeMs: rounded,
        mode,
        achievedAt: nowMs,
      });
    }
    this.bestTimes.sort((a, b) => a.timeMs - b.timeMs);
    if (this.bestTimes.length > MAX_LEADERBOARD_ENTRIES) {
      this.bestTimes.length = MAX_LEADERBOARD_ENTRIES;
    }
  }

  private recordBestCombo(
    playerId: string,
    playerName: string,
    score: number,
    maxMultiplier: number,
    trickName: string,
    nowMs: number
  ): void {
    const rounded = Math.round(score);
    if (!Number.isFinite(rounded) || rounded <= 0) return;

    const existing = this.bestCombos.find((e) => e.playerId === playerId);
    if (existing) {
      if (rounded > existing.score) {
        existing.score = rounded;
        existing.maxMultiplier = maxMultiplier;
        existing.trickName = trickName;
        existing.playerName = playerName;
        existing.achievedAt = nowMs;
      }
    } else {
      this.bestCombos.push({
        playerId,
        playerName,
        score: rounded,
        maxMultiplier,
        trickName,
        achievedAt: nowMs,
      });
    }
    this.bestCombos.sort((a, b) => b.score - a.score);
    if (this.bestCombos.length > MAX_LEADERBOARD_ENTRIES) {
      this.bestCombos.length = MAX_LEADERBOARD_ENTRIES;
    }
  }

  private recordRaceWin(playerId: string, playerName: string, timeMs: number | null): void {
    const prev = this.raceWins.get(playerId);
    if (prev) {
      prev.wins += 1;
      prev.playerName = playerName;
      if (timeMs !== null && (prev.bestTimeMs === null || timeMs < prev.bestTimeMs)) {
        prev.bestTimeMs = Math.round(timeMs);
      }
    } else {
      this.raceWins.set(playerId, {
        playerId,
        playerName,
        wins: 1,
        bestTimeMs: timeMs !== null ? Math.round(timeMs) : null,
      });
    }
  }

  private commitActiveCombo(skater: InternalSkater, nowMs: number): void {
    if (skater.comboPoints > 0 && skater.currentCombo > 0) {
      if (skater.comboPoints > skater.bestComboScore) {
        skater.bestComboScore = skater.comboPoints;
      }
      this.recordBestCombo(
        skater.playerId,
        skater.playerName,
        skater.comboPoints,
        skater.currentCombo,
        skater.lastTrickName ?? 'Buz Kombosu',
        nowMs
      );
    }
    skater.currentCombo = 0;
    skater.comboPoints = 0;
    skater.comboExpiresAtMs = 0;
  }

  public join(
    tableId: string,
    gameType: MiniGameType,
    playerId: string,
    playerName: string,
    preferredSeat?: number
  ): { ok: boolean; seatIndex?: number; error?: string } {
    if (gameType !== 'iceskating') {
      return { ok: false, error: 'Geçersiz oyun türü.' };
    }

    const nowMs = Date.now();
    const safeName = sanitizeName(playerName);
    const prevTableId = this.playerToTable.get(playerId);
    if (prevTableId && prevTableId !== tableId) {
      this.leave(prevTableId, playerId);
    }

    const table = this.ensureTable(tableId);
    const existing = table.skaters.get(playerId);
    if (existing) {
      existing.playerName = safeName;
      existing.connected = true;
      existing.disconnectedAtMs = null;
      table.dirty = true;
      return { ok: true, seatIndex: existing.seatIndex };
    }

    const seatIndex = this.findFreeSeat(table, preferredSeat);
    if (seatIndex === null) {
      return { ok: false, error: 'Buz pisti şu anda dolu (en fazla 8 patenci).' };
    }

    const spawn = getSpawnForSeat(seatIndex);
    const skater: InternalSkater = {
      playerId,
      playerName: safeName,
      seatIndex,
      connected: true,
      disconnectedAtMs: null,
      ready: false,
      mode: 'free',
      position: { ...spawn.position },
      lastVerifiedX: spawn.position.x,
      lastVerifiedZ: spawn.position.z,
      rotationY: spawn.rotationY,
      speed: 0,
      carving: false,
      trickActive: false,
      lap: 1,
      gatesPassed: 0,
      nextGateIndex: 0,
      finished: false,
      finishTimeMs: null,
      finishRank: null,
      runActive: false,
      runStartedAtMs: null,
      bestTimeMs: null,
      styleScore: 0,
      currentCombo: 0,
      comboPoints: 0,
      comboExpiresAtMs: 0,
      bestComboScore: 0,
      lastTrickName: null,
      lastTrickAcceptedAtMs: 0,
      lastTelemetryAtMs: nowMs,
      lastGateCrossedAtMs: 0,
    };

    table.skaters.set(playerId, skater);
    this.playerToTable.set(playerId, tableId);
    this.emitEvent(table, 'join', playerId, safeName, `${safeName} piste çıktı!`, nowMs);
    return { ok: true, seatIndex };
  }

  public leave(tableId: string, playerId: string): { ok: boolean; error?: string } {
    const table = this.tables.get(tableId);
    if (!table) {
      return { ok: false, error: 'Pist bulunamadı.' };
    }
    const skater = table.skaters.get(playerId);
    if (!skater) {
      return { ok: false, error: 'Oyuncu bu pistte değil.' };
    }

    const nowMs = Date.now();
    this.commitActiveCombo(skater, nowMs);
    table.skaters.delete(playerId);
    table.raceParticipantIds.delete(playerId);
    this.playerToTable.delete(playerId);

    if (table.phase === 'countdown' && this.getConnectedCount(table) < 2) {
      table.phase = 'waiting';
      table.countdownStartedAtMs = null;
      table.countdownEndsAtMs = null;
      table.raceParticipantIds.clear();
    } else if (table.phase === 'racing') {
      this.checkRaceCompletion(table, nowMs);
    }

    if (table.skaters.size === 0) {
      table.phase = 'waiting';
      table.mode = 'free';
      table.countdownStartedAtMs = null;
      table.countdownEndsAtMs = null;
      table.raceStartedAtMs = null;
      table.raceParticipantIds.clear();
      table.finishedCount = 0;
    }

    this.emitEvent(table, 'leave', playerId, skater.playerName, `${skater.playerName} pistten ayrıldı.`, nowMs);
    return { ok: true };
  }

  /**
   * Preserves skater seat for 90 seconds so page reloads / transient drops restore seamlessly.
   */
  public disconnect(playerId: string): void {
    const tableId = this.playerToTable.get(playerId);
    if (!tableId) return;
    const table = this.tables.get(tableId);
    if (!table) return;
    const skater = table.skaters.get(playerId);
    if (!skater) return;
    skater.connected = false;
    skater.disconnectedAtMs = Date.now();
    skater.speed = 0;
    table.dirty = true;
  }

  public reconnect(playerId: string): { tableId: string; seatIndex: number } | null {
    const tableId = this.playerToTable.get(playerId);
    if (!tableId) return null;
    const table = this.tables.get(tableId);
    if (!table) return null;
    const skater = table.skaters.get(playerId);
    if (!skater) return null;
    skater.connected = true;
    skater.disconnectedAtMs = null;
    table.dirty = true;
    return { tableId, seatIndex: skater.seatIndex };
  }

  private checkRaceCompletion(table: InternalRinkTable, nowMs: number): void {
    if (table.phase !== 'racing') return;
    let activeUnfinished = 0;
    for (const pid of table.raceParticipantIds) {
      const s = table.skaters.get(pid);
      if (s && s.connected && !s.finished) {
        activeUnfinished++;
      }
    }
    if (activeUnfinished === 0 && table.raceParticipantIds.size > 0) {
      table.phase = 'finished';
      const winner = Array.from(table.skaters.values())
        .filter((s) => s.finished && s.finishRank === 1)
        .sort((a, b) => (a.finishTimeMs ?? Infinity) - (b.finishTimeMs ?? Infinity))[0];
      if (winner) {
        this.recordRaceWin(winner.playerId, winner.playerName, winner.finishTimeMs);
        this.emitEvent(
          table,
          'race_end',
          winner.playerId,
          winner.playerName,
          `${winner.playerName} slalom yarışını kazandı!`,
          nowMs
        );
      }
      table.dirty = true;
    }
  }

  private verifyGateCrossing(
    table: InternalRinkTable,
    skater: InternalSkater,
    prevX: number,
    prevZ: number,
    nextX: number,
    nextZ: number,
    nowMs: number
  ): void {
    const isRaceActive =
      (table.phase === 'racing' && table.raceParticipantIds.has(skater.playerId) && !skater.finished) ||
      (skater.mode === 'time_trial' && skater.runActive && !skater.finished);

    if (!isRaceActive) return;
    if (nowMs - skater.lastGateCrossedAtMs < MIN_GATE_INTERVAL_MS) return;

    const gate = table.gates[skater.nextGateIndex];
    if (!gate) return;

    const hitRadius = gate.width * 0.62;
    const distSq = distToSegmentSqXZ(gate.x, gate.z, prevX, prevZ, nextX, nextZ);
    if (distSq > hitRadius * hitRadius) return;

    skater.lastGateCrossedAtMs = nowMs;
    skater.gatesPassed += 1;
    skater.nextGateIndex = (skater.nextGateIndex + 1) % table.gates.length;

    const totalGatesNeeded = table.gates.length * table.totalLaps;

    if (skater.gatesPassed >= totalGatesNeeded) {
      const startMs =
        skater.mode === 'race' && table.raceStartedAtMs !== null
          ? table.raceStartedAtMs
          : skater.runStartedAtMs ?? nowMs;
      const elapsed = Math.max(0, nowMs - startMs);
      skater.finished = true;
      skater.runActive = false;
      skater.finishTimeMs = elapsed;

      if (skater.bestTimeMs === null || elapsed < skater.bestTimeMs) {
        skater.bestTimeMs = elapsed;
      }

      if (skater.mode === 'race' && table.phase === 'racing') {
        table.finishedCount += 1;
        skater.finishRank = table.finishedCount;
        this.recordBestTime(skater.playerId, skater.playerName, elapsed, 'race', nowMs);
        this.emitEvent(
          table,
          'finish',
          skater.playerId,
          skater.playerName,
          `${skater.playerName} ${skater.finishRank}. sırada bitirdi! (${(elapsed / 1000).toFixed(2)} sn)`,
          nowMs
        );
        this.checkRaceCompletion(table, nowMs);
      } else {
        skater.finishRank = 1;
        this.recordBestTime(skater.playerId, skater.playerName, elapsed, 'time_trial', nowMs);
        this.emitEvent(
          table,
          'finish',
          skater.playerId,
          skater.playerName,
          `${skater.playerName} zamana karşı turu tamamladı: ${(elapsed / 1000).toFixed(2)} sn!`,
          nowMs
        );
      }
      table.dirty = true;
      return;
    }

    const newLap = Math.floor(skater.gatesPassed / table.gates.length) + 1;
    if (newLap > skater.lap) {
      skater.lap = Math.min(newLap, table.totalLaps);
      this.emitEvent(
        table,
        'lap',
        skater.playerId,
        skater.playerName,
        `${skater.playerName} ${skater.lap}. tura girdi!`,
        nowMs
      );
    } else {
      this.emitEvent(
        table,
        'gate',
        skater.playerId,
        skater.playerName,
        `Kapı ${skater.gatesPassed}/${totalGatesNeeded}`,
        nowMs
      );
    }
    table.dirty = true;
  }

  public action(
    tableId: string,
    playerId: string,
    payload: Record<string, unknown>
  ): { ok: boolean; error?: string } {
    const table = this.tables.get(tableId);
    if (!table) return { ok: false, error: 'Pist bulunamadı.' };
    const skater = table.skaters.get(playerId);
    if (!skater) return { ok: false, error: 'Önce piste katılmalısın.' };

    const nowMs = Date.now();
    const actionType = String(payload.type ?? '');

    switch (actionType) {
      case 'set_mode': {
        const requested = String(payload.mode ?? 'free');
        if (requested !== 'free' && requested !== 'time_trial' && requested !== 'race') {
          return { ok: false, error: 'Geçersiz kayış modu.' };
        }
        if (requested === 'free') {
          if (table.phase !== 'racing' && table.phase !== 'countdown') {
            table.mode = 'free';
          }
          skater.ready = false;
          this.resetSkaterRun(skater, 'free', false, nowMs);
          table.dirty = true;
          return { ok: true };
        }
        if (requested === 'time_trial') {
          const otherActiveRun = Array.from(table.skaters.values()).some(
            (s) => s.playerId !== playerId && s.runActive && !s.finished
          );
          if (table.phase !== 'racing' && table.phase !== 'countdown' && !otherActiveRun) {
            table.gates = generateSlalomGates(true);
          }
          this.resetSkaterRun(skater, 'time_trial', true, nowMs);
          table.dirty = true;
          this.emitEvent(
            table,
            'race_start',
            playerId,
            skater.playerName,
            `${skater.playerName} zamana karşı slaloma başladı!`,
            nowMs
          );
          return { ok: true };
        }
        // Multiplayer PvP slalom race lobby (requires real friends — zero AI bots!)
        if (table.phase === 'racing' || table.phase === 'countdown') {
          return { ok: false, error: 'Pistte zaten aktif bir slalom yarışı var.' };
        }
        table.mode = 'race';
        table.phase = 'waiting';
        skater.mode = 'race';
        skater.ready = true;
        table.dirty = true;
        return { ok: true };
      }

      case 'ready': {
        const nextReady = typeof payload.ready === 'boolean' ? payload.ready : !skater.ready;
        skater.ready = nextReady;
        if (table.mode !== 'race' && table.phase === 'waiting') {
          table.mode = 'race';
        }
        table.dirty = true;
        return { ok: true };
      }

      case 'start_free': {
        skater.ready = false;
        this.resetSkaterRun(skater, 'free', false, nowMs);
        if (table.phase !== 'racing' && table.phase !== 'countdown') {
          table.mode = 'free';
          table.phase = 'waiting';
        }
        table.dirty = true;
        return { ok: true };
      }

      case 'start_time_trial': {
        const otherActiveRun = Array.from(table.skaters.values()).some(
          (s) => s.playerId !== playerId && s.runActive && !s.finished
        );
        if (table.phase !== 'racing' && table.phase !== 'countdown' && !otherActiveRun) {
          table.gates = generateSlalomGates(true);
        }
        this.resetSkaterRun(skater, 'time_trial', true, nowMs);
        this.emitEvent(
          table,
          'race_start',
          playerId,
          skater.playerName,
          `${skater.playerName} 2 turluk zamana karşı sürüşe başladı!`,
          nowMs
        );
        table.dirty = true;
        return { ok: true };
      }

      case 'start_race': {
        if (table.phase === 'countdown' || table.phase === 'racing') {
          return { ok: false, error: 'Yarış zaten başladı.' };
        }
        const connectedSkaters = Array.from(table.skaters.values()).filter((s) => s.connected);
        if (connectedSkaters.length < 2) {
          return {
            ok: false,
            error: 'Slalom yarışı için en az 2 gerçek oyuncu gerekiyor. Arkadaşını bekle!',
          };
        }
        table.mode = 'race';
        table.phase = 'countdown';
        table.gates = generateSlalomGates(true);
        table.countdownStartedAtMs = nowMs;
        table.countdownEndsAtMs = nowMs + RINK_COUNTDOWN_MS;
        table.raceStartedAtMs = null;
        table.finishedCount = 0;
        table.lastCountdownSecond = 3;
        table.raceParticipantIds.clear();

        for (const s of connectedSkaters) {
          s.ready = false;
          this.resetSkaterRun(s, 'race', false, nowMs);
          table.raceParticipantIds.add(s.playerId);
        }

        this.emitEvent(
          table,
          'race_start',
          playerId,
          skater.playerName,
          '2 turluk Slalom Yarışı başlıyor! 3...',
          nowMs
        );
        table.dirty = true;
        return { ok: true };
      }

      case 'reset_run': {
        if (skater.mode === 'time_trial') {
          this.resetSkaterRun(skater, 'time_trial', true, nowMs);
          table.dirty = true;
          return { ok: true };
        }
        if (table.phase === 'finished') {
          table.phase = 'waiting';
          table.raceStartedAtMs = null;
          table.countdownEndsAtMs = null;
          table.finishedCount = 0;
          table.raceParticipantIds.clear();
          for (const s of table.skaters.values()) {
            this.resetSkaterRun(s, 'race', false, nowMs);
            s.ready = false;
          }
          table.dirty = true;
        }
        return { ok: true };
      }

      case 'telemetry': {
        const dtMs = Math.max(16, nowMs - skater.lastTelemetryAtMs);
        const rawX = Number(payload.x);
        const rawY = Number(payload.y);
        const rawZ = Number(payload.z);
        if (!Number.isFinite(rawX) || !Number.isFinite(rawZ)) {
          return { ok: false, error: 'Geçersiz konum verisi.' };
        }

        // Anti-cheat: clamp within rink ellipse & limit step delta
        const clamped = clampToRinkEllipse(rawX, rawZ);
        const prevX = skater.lastVerifiedX;
        const prevZ = skater.lastVerifiedZ;
        const maxAllowedDist = (MAX_SPEED_MPS * dtMs) / 1000 + 2.5;
        const moveDx = clamped.x - prevX;
        const moveDz = clamped.z - prevZ;
        const moveDist = Math.hypot(moveDx, moveDz);

        let nextX = clamped.x;
        let nextZ = clamped.z;
        if (moveDist > maxAllowedDist && moveDist > 0.001) {
          const scale = maxAllowedDist / moveDist;
          nextX = prevX + moveDx * scale;
          nextZ = prevZ + moveDz * scale;
        }

        const safeY = Number.isFinite(rawY) ? clamp(rawY, RINK_ICE_Y, 4.5) : RINK_ICE_Y;
        const safeRotY = Number.isFinite(Number(payload.rotY)) ? Number(payload.rotY) : skater.rotationY;
        const safeSpeed = clamp(Number(payload.speed ?? 0), 0, MAX_SPEED_MPS);

        skater.position = {
          x: Number(nextX.toFixed(3)),
          y: Number(safeY.toFixed(3)),
          z: Number(nextZ.toFixed(3)),
        };
        skater.rotationY = Number(safeRotY.toFixed(4));
        skater.speed = Number(safeSpeed.toFixed(2));
        skater.carving = Boolean(payload.carving);
        skater.trickActive = Boolean(payload.trickActive);
        skater.lastTelemetryAtMs = nowMs;

        this.verifyGateCrossing(table, skater, prevX, prevZ, nextX, nextZ, nowMs);

        skater.lastVerifiedX = nextX;
        skater.lastVerifiedZ = nextZ;
        table.dirty = true;
        return { ok: true };
      }

      case 'gate_check': {
        const rawX = Number(payload.x);
        const rawZ = Number(payload.z);
        if (!Number.isFinite(rawX) || !Number.isFinite(rawZ)) {
          return { ok: false, error: 'Geçersiz kapı kontrolü.' };
        }
        const dtMs = Math.max(16, nowMs - skater.lastTelemetryAtMs);
        const clamped = clampToRinkEllipse(rawX, rawZ);
        const prevX = skater.lastVerifiedX;
        const prevZ = skater.lastVerifiedZ;
        const maxAllowedDist = (MAX_SPEED_MPS * dtMs) / 1000 + 2.5;
        const moveDx = clamped.x - prevX;
        const moveDz = clamped.z - prevZ;
        const moveDist = Math.hypot(moveDx, moveDz);
        let nextX = clamped.x;
        let nextZ = clamped.z;
        if (moveDist > maxAllowedDist && moveDist > 0.001) {
          const scale = maxAllowedDist / moveDist;
          nextX = prevX + moveDx * scale;
          nextZ = prevZ + moveDz * scale;
        }
        this.verifyGateCrossing(table, skater, prevX, prevZ, nextX, nextZ, nowMs);
        skater.lastVerifiedX = nextX;
        skater.lastVerifiedZ = nextZ;
        skater.lastTelemetryAtMs = nowMs;
        return { ok: true };
      }

      case 'trick_landed': {
        if (nowMs - skater.lastTrickAcceptedAtMs < MIN_TRICK_INTERVAL_MS) {
          return { ok: true };
        }
        const spins = Math.floor(clamp(Number(payload.spins ?? 1), 0, 5));
        const basePoints = Math.round(clamp(Number(payload.basePoints ?? 120), 20, MAX_BASE_TRICK_POINTS));
        const trickName = sanitizeName(payload.trickName, spins >= 2 ? '720° İkili Tur' : '360° Piruet');

        skater.lastTrickAcceptedAtMs = nowMs;
        skater.currentCombo = Math.min(MAX_MULTIPLIER, skater.currentCombo + 1);
        const gained = basePoints * skater.currentCombo;
        skater.comboPoints += gained;
        skater.styleScore += gained;
        skater.comboExpiresAtMs = nowMs + RINK_COMBO_WINDOW_MS;
        skater.lastTrickName = trickName;

        if (skater.comboPoints > skater.bestComboScore) {
          skater.bestComboScore = skater.comboPoints;
        }
        this.recordBestCombo(
          skater.playerId,
          skater.playerName,
          skater.comboPoints,
          skater.currentCombo,
          trickName,
          nowMs
        );

        this.emitEvent(
          table,
          'trick',
          playerId,
          skater.playerName,
          `${skater.playerName}: ${trickName} (×${skater.currentCombo})`,
          nowMs
        );
        table.dirty = true;
        return { ok: true };
      }

      case 'trick_bail': {
        this.commitActiveCombo(skater, nowMs);
        table.dirty = true;
        return { ok: true };
      }

      case 'rename': {
        skater.playerName = sanitizeName(payload.name, skater.playerName);
        table.dirty = true;
        return { ok: true };
      }

      default:
        return { ok: false, error: 'Bilinmeyen buz pisti komutu.' };
    }
  }

  public getTableSummaries(): GameTableSummary[] {
    const list: GameTableSummary[] = [];
    for (const table of this.tables.values()) {
      const status: GameTableSummary['status'] =
        table.phase === 'countdown' || table.phase === 'racing'
          ? 'playing'
          : table.phase === 'finished'
            ? 'finished'
            : 'waiting';
      list.push({
        tableId: table.tableId,
        gameType: 'iceskating',
        label: table.label,
        maxPlayers: table.maxPlayers,
        players: Array.from(table.skaters.values())
          .sort((a, b) => a.seatIndex - b.seatIndex)
          .map((s) => ({
            playerId: s.playerId,
            name: s.playerName,
            seatIndex: s.seatIndex,
            connected: s.connected,
          })),
        status,
      });
    }
    return list;
  }

  private toPlayerSnapshot(skater: InternalSkater, nowMs: number): IceSkatingPlayerSnapshot {
    const comboTimerMs =
      skater.comboExpiresAtMs > nowMs ? skater.comboExpiresAtMs - nowMs : 0;
    return {
      playerId: skater.playerId,
      playerName: skater.playerName,
      seatIndex: skater.seatIndex,
      connected: skater.connected,
      ready: skater.ready,
      mode: skater.mode,
      position: { ...skater.position },
      rotationY: skater.rotationY,
      speed: skater.speed,
      carving: skater.carving,
      trickActive: skater.trickActive,
      lap: skater.lap,
      gatesPassed: skater.gatesPassed,
      nextGateIndex: skater.nextGateIndex,
      finished: skater.finished,
      finishTimeMs: skater.finishTimeMs,
      finishRank: skater.finishRank,
      runActive: skater.runActive,
      runStartedAtMs: skater.runStartedAtMs,
      bestTimeMs: skater.bestTimeMs,
      styleScore: skater.styleScore,
      currentCombo: comboTimerMs > 0 ? skater.currentCombo : 0,
      comboPoints: comboTimerMs > 0 ? skater.comboPoints : 0,
      comboTimerMs,
      bestComboScore: skater.bestComboScore,
      lastTrickName: skater.lastTrickName,
    };
  }

  public getStateForPlayer(tableId: string, playerId: string): Record<string, unknown> | null {
    const table = this.tables.get(tableId);
    if (!table) return null;
    const selfSkater = table.skaters.get(playerId);
    if (!selfSkater) return null;

    const nowMs = Date.now();
    const players = Array.from(table.skaters.values())
      .map((s) => this.toPlayerSnapshot(s, nowMs))
      .sort((a, b) => {
        // Race standings: finished first by time, then gatesPassed descending
        if (a.finished && !b.finished) return -1;
        if (!a.finished && b.finished) return 1;
        if (a.finished && b.finished) {
          return (a.finishTimeMs ?? Infinity) - (b.finishTimeMs ?? Infinity);
        }
        if (b.gatesPassed !== a.gatesPassed) return b.gatesPassed - a.gatesPassed;
        return a.seatIndex - b.seatIndex;
      });

    const connectedCount = this.getConnectedCount(table);
    const countdownMs =
      table.phase === 'countdown' && table.countdownEndsAtMs !== null
        ? Math.max(0, table.countdownEndsAtMs - nowMs)
        : 0;

    let elapsedMs = 0;
    if (selfSkater.finished && selfSkater.finishTimeMs !== null) {
      elapsedMs = selfSkater.finishTimeMs;
    } else if (selfSkater.mode === 'race' && table.phase === 'racing' && table.raceStartedAtMs !== null) {
      elapsedMs = Math.max(0, nowMs - table.raceStartedAtMs);
    } else if (selfSkater.mode === 'time_trial' && selfSkater.runActive && selfSkater.runStartedAtMs !== null) {
      elapsedMs = Math.max(0, nowMs - selfSkater.runStartedAtMs);
    }

    const winsLeaderboard = Array.from(this.raceWins.values())
      .sort((a, b) => b.wins - a.wins || (a.bestTimeMs ?? Infinity) - (b.bestTimeMs ?? Infinity))
      .slice(0, MAX_LEADERBOARD_ENTRIES);

    return {
      tableId: table.tableId,
      label: table.label,
      mode: selfSkater.mode,
      tableMode: table.mode,
      phase: table.phase,
      maxPlayers: table.maxPlayers,
      connectedCount,
      canStartRace: connectedCount >= 2 && table.phase !== 'countdown' && table.phase !== 'racing',
      waitingForFriends: table.mode === 'race' && connectedCount < 2,
      totalLaps: table.totalLaps,
      totalGates: table.gates.length * table.totalLaps,
      gatesPerLap: table.gates.length,
      gates: table.gates,
      countdownMs,
      elapsedMs,
      self: this.toPlayerSnapshot(selfSkater, nowMs),
      players,
      leaderboards: {
        bestTimes: this.bestTimes,
        bestCombos: this.bestCombos,
        raceWins: winsLeaderboard,
      },
      lastEvent: table.lastEvent,
      serverNowMs: nowMs,
    };
  }

  public tick(_dtSec: number, nowMs: number): { tableId: string; playerIds: string[] }[] {
    const notifications: { tableId: string; playerIds: string[] }[] = [];

    for (const table of this.tables.values()) {
      let changed = table.dirty;

      // 1. Expire seats disconnected longer than 90s
      for (const [pid, skater] of table.skaters.entries()) {
        if (
          !skater.connected &&
          skater.disconnectedAtMs !== null &&
          nowMs - skater.disconnectedAtMs >= RINK_DISCONNECT_GRACE_MS
        ) {
          this.commitActiveCombo(skater, nowMs);
          table.skaters.delete(pid);
          table.raceParticipantIds.delete(pid);
          this.playerToTable.delete(pid);
          changed = true;
          this.emitEvent(
            table,
            'leave',
            pid,
            skater.playerName,
            `${skater.playerName} süre dolduğu için pistten çıkarıldı.`,
            nowMs
          );
          if (table.phase === 'racing') {
            this.checkRaceCompletion(table, nowMs);
          }
        }
      }

      // 2. Decay style combos when timer expires
      for (const skater of table.skaters.values()) {
        if (skater.comboExpiresAtMs > 0 && nowMs >= skater.comboExpiresAtMs) {
          this.commitActiveCombo(skater, nowMs);
          changed = true;
        }
      }

      // 3. Countdown transitions for multiplayer slalom race
      if (table.phase === 'countdown' && table.countdownEndsAtMs !== null) {
        const remaining = table.countdownEndsAtMs - nowMs;
        if (remaining <= 0) {
          table.phase = 'racing';
          table.raceStartedAtMs = nowMs;
          table.countdownEndsAtMs = null;
          table.countdownStartedAtMs = null;
          table.lastCountdownSecond = 0;
          for (const pid of table.raceParticipantIds) {
            const s = table.skaters.get(pid);
            if (s) {
              s.runActive = true;
              s.runStartedAtMs = nowMs;
            }
          }
          this.emitEvent(
            table,
            'race_start',
            'system',
            'NilfCon',
            'BAŞLA! İlk slalom kapısına süzül!',
            nowMs
          );
          changed = true;
        } else {
          const sec = Math.ceil(remaining / 1000);
          if (sec !== table.lastCountdownSecond) {
            table.lastCountdownSecond = sec;
            this.emitEvent(
              table,
              'race_start',
              'system',
              'NilfCon',
              `${sec}...`,
              nowMs
            );
            changed = true;
          }
        }
      }

      const shouldPeriodicSync =
        table.skaters.size > 0 &&
        (table.phase === 'countdown' || table.phase === 'racing' || changed) &&
        nowMs - table.lastBroadcastAtMs >= PERIODIC_SYNC_MS;

      if (changed || shouldPeriodicSync) {
        const activeIds = Array.from(table.skaters.values())
          .filter((s) => s.connected)
          .map((s) => s.playerId);
        if (activeIds.length > 0) {
          notifications.push({ tableId: table.tableId, playerIds: activeIds });
        }
        table.lastBroadcastAtMs = nowMs;
        table.dirty = false;
      }
    }

    return notifications;
  }
}

export default IceSkatingServer;
