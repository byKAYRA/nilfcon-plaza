import crypto from 'node:crypto';
import {
  VENUES,
  type GameTableSummary,
  type MiniGameType,
  type Vec3,
} from '@nilfcon/shared';

/**
 * Uniform game module contract used by `server/src/index.ts`.
 * Strictly zero AI bots — multiplayer matches wait for real friends.
 */
export interface IGameModule {
  gameTypes: MiniGameType[];
  join(
    tableId: string,
    gameType: MiniGameType,
    playerId: string,
    playerName: string,
    preferredSeat?: number
  ): { ok: boolean; error?: string; seatIndex?: number };
  leave(tableId: string, playerId: string): { ok: boolean };
  disconnect(playerId: string): { tableId: string; playerIds: string[] }[];
  reconnect(playerId: string): { tableId: string; playerIds: string[] }[];
  action(
    tableId: string,
    playerId: string,
    payload: Record<string, unknown>
  ): { ok: boolean; error?: string; notifyPlayers?: string[] };
  getTableSummaries(): GameTableSummary[];
  getStateForPlayer(tableId: string, playerId: string): Record<string, unknown> | null;
  tick?(dtSec: number, nowMs: number): { tableId: string; playerIds: string[] }[];
}

export type SnowballMode = 'ffa' | 'teams';
export type SnowballTeam = 'red' | 'pine';
export type SnowballMatchStatus = 'waiting' | 'playing' | 'finished';

export const SNOWBALL_DEFAULT_TABLE_ID = 'snowball_main';
export const SNOWBALL_MAX_PLAYERS = 8;
export const SNOWBALL_MATCH_DURATION_SEC = 120;
export const SNOWBALL_MATCH_DURATION_MS = SNOWBALL_MATCH_DURATION_SEC * 1000;
export const SNOWBALL_FREEZE_DURATION_MS = 3000;
export const SNOWBALL_THROW_COOLDOWN_MS = 650;
export const SNOWBALL_TARGET_HIT_COOLDOWN_MS = 320;
export const SNOWBALL_DISCONNECT_GRACE_MS = 90_000;
export const SNOWBALL_GRAVITY = 16.5;
export const SNOWBALL_MIN_SPEED = 11;
export const SNOWBALL_MAX_SPEED = 27;
export const SNOWBALL_UPWARD_ARC = 0.24;
export const SNOWBALL_ARENA_RADIUS = 15.5;
export const SNOWBALL_PLAYER_HIT_RADIUS = 0.88;
export const SNOWBALL_PLAYER_MIN_Y = 0;
export const SNOWBALL_PLAYER_MAX_Y = 2.05;
export const SNOWBALL_PROJECTILE_TTL_MS = 4500;

export const SNOWBALL_POINTS_PLAYER_HIT = 10;
export const SNOWBALL_POINTS_LONG_SHOT = 15;
export const SNOWBALL_LONG_SHOT_DIST = 12;
export const SNOWBALL_POINTS_TARGET = 5;
export const SNOWBALL_POINTS_GOLDEN_TARGET = 15;

export interface SnowballPlayerState {
  playerId: string;
  name: string;
  seatIndex: number;
  connected: boolean;
  disconnectedAtMs: number | null;
  team: SnowballTeam;
  position: Vec3;
  rotationY: number;
  score: number;
  hits: number;
  timesFrozen: number;
  practiceScore: number;
  practiceHits: number;
  frozenUntilMs: number;
  cooldownUntilMs: number;
  lastMoveAtMs: number;
  lastTargetHitAtMs: number;
}

export interface SnowballProjectile {
  id: string;
  ownerId: string;
  ownerName: string;
  ownerTeam: SnowballTeam;
  origin: Vec3;
  position: Vec3;
  velocity: Vec3;
  charge: number;
  spawnedAtMs: number;
  expiresAtMs: number;
}

export interface SnowballTargetSpec {
  id: string;
  baseOffset: Vec3;
  axis: 'x' | 'z';
  amplitude: number;
  speed: number;
  phase: number;
  isGolden: boolean;
  points: number;
  radius: number;
}

export interface SnowballTargetState {
  id: string;
  position: Vec3;
  isGolden: boolean;
  points: number;
  radius: number;
  knockedUntilMs: number;
}

export interface SnowballArenaEvent {
  id: string;
  type: 'throw' | 'player_hit' | 'target_hit' | 'splat' | 'thaw' | 'match_start' | 'match_end';
  position: Vec3;
  actorId?: string;
  actorName?: string;
  targetId?: string;
  targetName?: string;
  points?: number;
  isGolden?: boolean;
  isLongShot?: boolean;
  timestamp: number;
}

interface SnowballArenaTable {
  tableId: string;
  label: string;
  mode: SnowballMode;
  status: SnowballMatchStatus;
  matchStartedAtMs: number | null;
  matchEndsAtMs: number | null;
  hostPlayerId: string | null;
  players: Map<string, SnowballPlayerState>;
  projectiles: Map<string, SnowballProjectile>;
  targets: SnowballTargetSpec[];
  targetKnockedUntil: Map<string, number>;
  teamScores: Record<SnowballTeam, number>;
  winnerId: string | null;
  winnerName: string | null;
  winnerTeam: SnowballTeam | 'tie' | null;
  events: SnowballArenaEvent[];
  dirty: boolean;
}

const MAX_EVENT_LOG = 24;

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return Math.max(min, Math.min(max, v));
}

function isFiniteVec3(v: unknown): v is Vec3 {
  if (!v || typeof v !== 'object') return false;
  const o = v as Record<string, unknown>;
  return (
    typeof o.x === 'number' &&
    Number.isFinite(o.x) &&
    typeof o.y === 'number' &&
    Number.isFinite(o.y) &&
    typeof o.z === 'number' &&
    Number.isFinite(o.z)
  );
}

function normalizeDirection(d: Vec3): Vec3 {
  const len = Math.hypot(d.x, d.y, d.z);
  if (len < 1e-5) {
    return { x: 0, y: 0.15, z: -1 };
  }
  return { x: d.x / len, y: d.y / len, z: d.z / len };
}

function randomHex(bytes = 6): string {
  const buf = Buffer.alloc(bytes);
  for (let i = 0; i < bytes; i++) {
    buf[i] = crypto.randomInt(0, 256);
  }
  return buf.toString('hex');
}

/**
 * Computes deterministic moving wooden snowman target position inside the arena.
 * Mirrors client-side `SnowballController.computeTargetPosition`.
 */
export function computeSnowballTargetPosition(
  spec: SnowballTargetSpec,
  nowMs: number,
  center: Vec3 = VENUES.snowball.center
): Vec3 {
  const t = nowMs * 0.001;
  const delta = Math.sin(t * spec.speed + spec.phase) * spec.amplitude;
  return {
    x: center.x + spec.baseOffset.x + (spec.axis === 'x' ? delta : 0),
    y: center.y + spec.baseOffset.y,
    z: center.z + spec.baseOffset.z + (spec.axis === 'z' ? delta : 0),
  };
}

export function createSnowballTargets(): SnowballTargetSpec[] {
  return [
    {
      id: 'snowman_target_1',
      baseOffset: { x: -5.2, y: 1.05, z: -4.6 },
      axis: 'x',
      amplitude: 3.0,
      speed: 1.15,
      phase: 0.0,
      isGolden: false,
      points: SNOWBALL_POINTS_TARGET,
      radius: 0.85,
    },
    {
      id: 'snowman_target_2',
      baseOffset: { x: 5.0, y: 1.05, z: -3.2 },
      axis: 'z',
      amplitude: 3.2,
      speed: 1.32,
      phase: 1.7,
      isGolden: false,
      points: SNOWBALL_POINTS_TARGET,
      radius: 0.85,
    },
    {
      id: 'snowman_target_3',
      baseOffset: { x: 0.2, y: 1.05, z: 4.8 },
      axis: 'x',
      amplitude: 4.4,
      speed: 1.02,
      phase: 3.1,
      isGolden: false,
      points: SNOWBALL_POINTS_TARGET,
      radius: 0.85,
    },
    {
      id: 'snowman_target_gold',
      baseOffset: { x: 0.0, y: 1.18, z: -8.6 },
      axis: 'x',
      amplitude: 5.6,
      speed: 1.75,
      phase: 0.85,
      isGolden: true,
      points: SNOWBALL_POINTS_GOLDEN_TARGET,
      radius: 0.78,
    },
  ];
}

export function computeSnowballLaunchVelocity(direction: Vec3, charge: number): Vec3 {
  const c = clamp(charge, 0, 1);
  const dir = normalizeDirection(direction);
  const speed = SNOWBALL_MIN_SPEED + (SNOWBALL_MAX_SPEED - SNOWBALL_MIN_SPEED) * c;
  // Slightly elevate throw so short/charged shots follow a satisfying parabola.
  const vx = dir.x * speed;
  const vy = dir.y * speed + SNOWBALL_UPWARD_ARC * speed * (0.65 + 0.35 * c);
  const vz = dir.z * speed;
  return { x: vx, y: vy, z: vz };
}

export interface SnowballFrozenCallback {
  (playerId: string, untilMs: number, tableId: string): void;
}

export class SnowballServer implements IGameModule {
  public readonly gameTypes: MiniGameType[] = ['snowball'];

  private readonly tables = new Map<string, SnowballArenaTable>();
  private readonly playerToTable = new Map<string, string>();
  private readonly onPlayerFrozen?: SnowballFrozenCallback;

  constructor(options?: { onPlayerFrozen?: SnowballFrozenCallback }) {
    this.onPlayerFrozen = options?.onPlayerFrozen;
    this.ensureTable(SNOWBALL_DEFAULT_TABLE_ID, 'Kartopu Arenası');
  }

  private ensureTable(tableId: string, label?: string): SnowballArenaTable {
    const existing = this.tables.get(tableId);
    if (existing) return existing;
    const table: SnowballArenaTable = {
      tableId,
      label: label || (tableId === SNOWBALL_DEFAULT_TABLE_ID ? 'Kartopu Arenası' : `Kartopu Arenası (${tableId})`),
      mode: 'teams',
      status: 'waiting',
      matchStartedAtMs: null,
      matchEndsAtMs: null,
      hostPlayerId: null,
      players: new Map(),
      projectiles: new Map(),
      targets: createSnowballTargets(),
      targetKnockedUntil: new Map(),
      teamScores: { red: 0, pine: 0 },
      winnerId: null,
      winnerName: null,
      winnerTeam: null,
      events: [],
      dirty: false,
    };
    this.tables.set(tableId, table);
    return table;
  }

  private pushEvent(table: SnowballArenaTable, event: Omit<SnowballArenaEvent, 'id'>): void {
    table.events.push({
      ...event,
      id: `sb_ev_${randomHex(5)}`,
    });
    if (table.events.length > MAX_EVENT_LOG) {
      table.events.splice(0, table.events.length - MAX_EVENT_LOG);
    }
    table.dirty = true;
  }

  private chooseBalancedTeam(table: SnowballArenaTable): SnowballTeam {
    let red = 0;
    let pine = 0;
    for (const p of table.players.values()) {
      if (p.team === 'red') red++;
      else pine++;
    }
    if (red < pine) return 'red';
    if (pine < red) return 'pine';
    return crypto.randomInt(0, 2) === 0 ? 'red' : 'pine';
  }

  private pickSpawnPosition(team: SnowballTeam): Vec3 {
    const center = VENUES.snowball.center;
    const angleDeg = team === 'red'
      ? crypto.randomInt(135, 226)
      : crypto.randomInt(-45, 46);
    const angle = (angleDeg * Math.PI) / 180;
    const radius = 5.5 + crypto.randomInt(0, 45) * 0.1;
    return {
      x: center.x + Math.cos(angle) * radius,
      y: center.y,
      z: center.z + Math.sin(angle) * radius,
    };
  }

  private clampToArena(pos: Vec3): Vec3 {
    const center = VENUES.snowball.center;
    const dx = pos.x - center.x;
    const dz = pos.z - center.z;
    const dist = Math.hypot(dx, dz);
    if (dist > SNOWBALL_ARENA_RADIUS) {
      const scale = SNOWBALL_ARENA_RADIUS / dist;
      return {
        x: center.x + dx * scale,
        y: clamp(pos.y, 0, 5),
        z: center.z + dz * scale,
      };
    }
    return {
      x: pos.x,
      y: clamp(pos.y, 0, 5),
      z: pos.z,
    };
  }

  private assignSeat(table: SnowballArenaTable, preferredSeat?: number): number | null {
    const taken = new Set<number>();
    for (const p of table.players.values()) {
      taken.add(p.seatIndex);
    }
    if (
      typeof preferredSeat === 'number' &&
      Number.isInteger(preferredSeat) &&
      preferredSeat >= 0 &&
      preferredSeat < SNOWBALL_MAX_PLAYERS &&
      !taken.has(preferredSeat)
    ) {
      return preferredSeat;
    }
    for (let i = 0; i < SNOWBALL_MAX_PLAYERS; i++) {
      if (!taken.has(i)) return i;
    }
    return null;
  }

  private getTablePlayerIds(table: SnowballArenaTable): string[] {
    return Array.from(table.players.keys());
  }

  private resetScoresForMatch(table: SnowballArenaTable, nowMs: number): void {
    table.teamScores = { red: 0, pine: 0 };
    table.winnerId = null;
    table.winnerName = null;
    table.winnerTeam = null;
    table.projectiles.clear();
    table.targetKnockedUntil.clear();
    for (const p of table.players.values()) {
      p.score = 0;
      p.hits = 0;
      p.timesFrozen = 0;
      p.frozenUntilMs = 0;
      p.cooldownUntilMs = 0;
      p.position = this.pickSpawnPosition(p.team);
      p.lastMoveAtMs = nowMs;
    }
  }

  private finishMatch(table: SnowballArenaTable, nowMs: number): void {
    table.status = 'finished';
    table.matchEndsAtMs = nowMs;
    table.projectiles.clear();

    const playersList = Array.from(table.players.values());
    if (table.mode === 'teams') {
      const redScore = table.teamScores.red;
      const pineScore = table.teamScores.pine;
      if (redScore > pineScore) {
        table.winnerTeam = 'red';
      } else if (pineScore > redScore) {
        table.winnerTeam = 'pine';
      } else {
        table.winnerTeam = 'tie';
      }
    } else {
      table.winnerTeam = null;
    }

    const sorted = [...playersList].sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (b.hits !== a.hits) return b.hits - a.hits;
      return a.timesFrozen - b.timesFrozen;
    });
    const top = sorted[0];
    if (top && top.score > 0) {
      table.winnerId = top.playerId;
      table.winnerName = top.name;
    } else {
      table.winnerId = null;
      table.winnerName = null;
    }

    this.pushEvent(table, {
      type: 'match_end',
      position: { ...VENUES.snowball.center },
      actorId: table.winnerId ?? undefined,
      actorName: table.winnerName ?? undefined,
      timestamp: nowMs,
    });
  }

  public join(
    tableId: string,
    gameType: MiniGameType,
    playerId: string,
    playerName: string,
    preferredSeat?: number
  ): { ok: boolean; error?: string; seatIndex?: number } {
    if (gameType !== 'snowball') {
      return { ok: false, error: 'Geçersiz oyun tipi.' };
    }

    const prevTableId = this.playerToTable.get(playerId);
    if (prevTableId && prevTableId !== tableId) {
      this.leave(prevTableId, playerId);
    }

    const table = this.ensureTable(tableId);
    const existing = table.players.get(playerId);
    if (existing) {
      existing.connected = true;
      existing.disconnectedAtMs = null;
      existing.name = String(playerName || existing.name).slice(0, 24);
      table.dirty = true;
      return { ok: true, seatIndex: existing.seatIndex };
    }

    const seatIndex = this.assignSeat(table, preferredSeat);
    if (seatIndex === null) {
      return { ok: false, error: 'Kartopu Arenası dolu (en fazla 8 oyuncu).' };
    }

    const nowMs = Date.now();
    const team = this.chooseBalancedTeam(table);
    const spawn = this.pickSpawnPosition(team);

    const player: SnowballPlayerState = {
      playerId,
      name: String(playerName || 'Oyuncu').slice(0, 24),
      seatIndex,
      connected: true,
      disconnectedAtMs: null,
      team,
      position: spawn,
      rotationY: 0,
      score: 0,
      hits: 0,
      timesFrozen: 0,
      practiceScore: 0,
      practiceHits: 0,
      frozenUntilMs: 0,
      cooldownUntilMs: 0,
      lastMoveAtMs: nowMs,
      lastTargetHitAtMs: 0,
    };

    table.players.set(playerId, player);
    this.playerToTable.set(playerId, tableId);
    if (!table.hostPlayerId) {
      table.hostPlayerId = playerId;
    }
    table.dirty = true;
    return { ok: true, seatIndex };
  }

  public leave(tableId: string, playerId: string): { ok: boolean } {
    const table = this.tables.get(tableId);
    if (!table) return { ok: false };
    const existed = table.players.delete(playerId);
    if (this.playerToTable.get(playerId) === tableId) {
      this.playerToTable.delete(playerId);
    }

    if (table.hostPlayerId === playerId) {
      const nextHost = Array.from(table.players.values()).find((p) => p.connected);
      table.hostPlayerId = nextHost?.playerId ?? table.players.keys().next().value ?? null;
    }

    if (table.players.size === 0) {
      table.status = 'waiting';
      table.matchStartedAtMs = null;
      table.matchEndsAtMs = null;
      table.projectiles.clear();
      table.teamScores = { red: 0, pine: 0 };
      table.winnerId = null;
      table.winnerName = null;
      table.winnerTeam = null;
    } else if (table.status === 'playing') {
      const connectedCount = Array.from(table.players.values()).filter((p) => p.connected).length;
      if (connectedCount < 2) {
        this.finishMatch(table, Date.now());
      }
    }

    if (existed) table.dirty = true;
    return { ok: existed };
  }

  public disconnect(playerId: string): { tableId: string; playerIds: string[] }[] {
    const tableId = this.playerToTable.get(playerId);
    if (!tableId) return [];
    const table = this.tables.get(tableId);
    if (!table) return [];
    const player = table.players.get(playerId);
    if (!player) return [];

    // Keep seat reserved for 90s — NEVER wipe seat on temporary disconnect!
    player.connected = false;
    player.disconnectedAtMs = Date.now();
    table.dirty = true;

    return [{ tableId, playerIds: this.getTablePlayerIds(table) }];
  }

  public reconnect(playerId: string): { tableId: string; playerIds: string[] }[] {
    const tableId = this.playerToTable.get(playerId);
    if (!tableId) return [];
    const table = this.tables.get(tableId);
    if (!table) return [];
    const player = table.players.get(playerId);
    if (!player) return [];

    player.connected = true;
    player.disconnectedAtMs = null;
    table.dirty = true;

    return [{ tableId, playerIds: this.getTablePlayerIds(table) }];
  }

  public action(
    tableId: string,
    playerId: string,
    payload: Record<string, unknown>
  ): { ok: boolean; error?: string; notifyPlayers?: string[] } {
    const table = this.tables.get(tableId);
    if (!table) {
      return { ok: false, error: 'Kartopu Arenası bulunamadı.' };
    }
    const player = table.players.get(playerId);
    if (!player) {
      return { ok: false, error: 'Önce Kartopu Arenasına katılmalısın.' };
    }

    const nowMs = Date.now();
    const actionType = typeof payload.type === 'string' ? payload.type : '';
    const notify = this.getTablePlayerIds(table);

    switch (actionType) {
      case 'move':
      case 'player_sync': {
        if (nowMs < player.frozenUntilMs) {
          return { ok: false, error: 'Donmuş durumdasın, hareket edemezsin!' };
        }
        if (isFiniteVec3(payload.position)) {
          player.position = this.clampToArena(payload.position);
        }
        if (typeof payload.rotationY === 'number' && Number.isFinite(payload.rotationY)) {
          player.rotationY = payload.rotationY;
        }
        player.lastMoveAtMs = nowMs;
        return { ok: true };
      }

      case 'set_mode': {
        if (table.status === 'playing') {
          return { ok: false, error: 'Maç sürerken oyun modu değiştirilemez.' };
        }
        const nextMode = payload.mode === 'ffa' ? 'ffa' : payload.mode === 'teams' ? 'teams' : null;
        if (!nextMode) return { ok: false, error: 'Geçersiz oyun modu.' };
        table.mode = nextMode;
        table.dirty = true;
        return { ok: true, notifyPlayers: notify };
      }

      case 'set_team': {
        if (table.status === 'playing') {
          return { ok: false, error: 'Maç sürerken takım değiştirilemez.' };
        }
        const nextTeam = payload.team === 'red' ? 'red' : payload.team === 'pine' ? 'pine' : null;
        if (!nextTeam) return { ok: false, error: 'Geçersiz takım.' };
        player.team = nextTeam;
        table.dirty = true;
        return { ok: true, notifyPlayers: notify };
      }

      case 'start_match':
      case 'restart_match': {
        const connectedPlayers = Array.from(table.players.values()).filter((p) => p.connected);
        if (connectedPlayers.length < 2) {
          return {
            ok: false,
            error: 'Karşılaşma başlatmak için en az 2 gerçek oyuncu gerekli. Beklerken kardan adam hedeflerinde antrenman yapabilirsin!',
          };
        }
        this.resetScoresForMatch(table, nowMs);
        table.status = 'playing';
        table.matchStartedAtMs = nowMs;
        table.matchEndsAtMs = nowMs + SNOWBALL_MATCH_DURATION_MS;
        this.pushEvent(table, {
          type: 'match_start',
          position: { ...VENUES.snowball.center },
          actorId: playerId,
          actorName: player.name,
          timestamp: nowMs,
        });
        return { ok: true, notifyPlayers: notify };
      }

      case 'throw': {
        if (nowMs < player.frozenUntilMs) {
          return { ok: false, error: 'Donmuş durumdasın! Eriyene kadar kartopu atamazsın.' };
        }
        if (nowMs < player.cooldownUntilMs) {
          return { ok: false, error: 'Yeni kartopu hazırlanıyor...' };
        }

        const charge = clamp(
          typeof payload.charge === 'number' ? payload.charge : 0.6,
          0,
          1
        );

        let origin: Vec3;
        if (isFiniteVec3(payload.origin)) {
          const clampedOrigin = this.clampToArena(payload.origin);
          // Prevent spoofing throws from far away from own tracked position
          const dx = clampedOrigin.x - player.position.x;
          const dz = clampedOrigin.z - player.position.z;
          if (Math.hypot(dx, dz) <= 6) {
            origin = {
              x: clampedOrigin.x,
              y: clamp(payload.origin.y, 0.5, 3.2),
              z: clampedOrigin.z,
            };
          } else {
            origin = { x: player.position.x, y: player.position.y + 1.35, z: player.position.z };
          }
        } else {
          origin = { x: player.position.x, y: player.position.y + 1.35, z: player.position.z };
        }

        const direction: Vec3 = isFiniteVec3(payload.direction)
          ? payload.direction
          : { x: Math.sin(player.rotationY), y: 0.14, z: Math.cos(player.rotationY) };

        const velocity = computeSnowballLaunchVelocity(direction, charge);
        const projectile: SnowballProjectile = {
          id: `sb_${randomHex(6)}`,
          ownerId: playerId,
          ownerName: player.name,
          ownerTeam: player.team,
          origin: { ...origin },
          position: { ...origin },
          velocity,
          charge,
          spawnedAtMs: nowMs,
          expiresAtMs: nowMs + SNOWBALL_PROJECTILE_TTL_MS,
        };

        player.cooldownUntilMs = nowMs + SNOWBALL_THROW_COOLDOWN_MS;
        table.projectiles.set(projectile.id, projectile);
        this.pushEvent(table, {
          type: 'throw',
          position: { ...origin },
          actorId: playerId,
          actorName: player.name,
          timestamp: nowMs,
        });

        return { ok: true, notifyPlayers: notify };
      }

      case 'target_hit': {
        // Solo moving-target practice scoring (validated cooldown, freeze state, range & target spec)
        if (nowMs < player.frozenUntilMs) {
          return { ok: false, error: 'Donmuş durumdasın!' };
        }
        if (nowMs - player.lastTargetHitAtMs < SNOWBALL_TARGET_HIT_COOLDOWN_MS) {
          return { ok: false, error: 'Çok hızlı hedef vuruşu.' };
        }
        const targetId = typeof payload.targetId === 'string' ? payload.targetId : '';
        const spec = table.targets.find((t) => t.id === targetId);
        if (!spec) {
          return { ok: false, error: 'Hedef bulunamadı.' };
        }
        const knockedUntil = table.targetKnockedUntil.get(spec.id) ?? 0;
        if (nowMs < knockedUntil) {
          return { ok: false, error: 'Hedef yeniden kuruluyor.' };
        }
        const targetPos = computeSnowballTargetPosition(spec, nowMs);
        const distFromPlayer = Math.hypot(
          player.position.x - targetPos.x,
          player.position.z - targetPos.z
        );
        if (distFromPlayer > SNOWBALL_ARENA_RADIUS * 2.4) {
          return { ok: false, error: 'Hedef menzil dışında.' };
        }

        player.lastTargetHitAtMs = nowMs;
        player.practiceHits += 1;
        player.practiceScore += spec.points;
        table.targetKnockedUntil.set(spec.id, nowMs + 1400);

        this.pushEvent(table, {
          type: 'target_hit',
          position: targetPos,
          actorId: playerId,
          actorName: player.name,
          targetId: spec.id,
          points: spec.points,
          isGolden: spec.isGolden,
          timestamp: nowMs,
        });

        return { ok: true, notifyPlayers: notify };
      }

      case 'thaw': {
        // Optional instant thaw (e.g. player used Cep El Isıtıcısı item from inventory)
        if (player.frozenUntilMs > nowMs) {
          player.frozenUntilMs = 0;
          this.onPlayerFrozen?.(playerId, 0, table.tableId);
          this.pushEvent(table, {
            type: 'thaw',
            position: { ...player.position },
            actorId: playerId,
            actorName: player.name,
            timestamp: nowMs,
          });
          return { ok: true, notifyPlayers: notify };
        }
        return { ok: true };
      }

      default:
        return { ok: false, error: `Bilinmeyen kartopu komutu: ${actionType || 'boş'}` };
    }
  }

  public tick(dtSec: number, nowMs: number): { tableId: string; playerIds: string[] }[] {
    const dt = clamp(dtSec, 0.001, 0.1);
    const updates: { tableId: string; playerIds: string[] }[] = [];

    for (const table of this.tables.values()) {
      let changed = table.dirty;

      // 1. Expire disconnected seats only after 90 seconds grace period
      for (const p of Array.from(table.players.values())) {
        if (
          !p.connected &&
          p.disconnectedAtMs !== null &&
          nowMs - p.disconnectedAtMs >= SNOWBALL_DISCONNECT_GRACE_MS
        ) {
          this.leave(table.tableId, p.playerId);
          changed = true;
        }
      }

      // 2. Clear expired freeze states
      for (const p of table.players.values()) {
        if (p.frozenUntilMs > 0 && nowMs >= p.frozenUntilMs) {
          p.frozenUntilMs = 0;
          this.onPlayerFrozen?.(p.playerId, 0, table.tableId);
          this.pushEvent(table, {
            type: 'thaw',
            position: { ...p.position },
            actorId: p.playerId,
            actorName: p.name,
            timestamp: nowMs,
          });
          changed = true;
        }
      }

      // 3. Authoritative match timer
      if (table.status === 'playing' && table.matchEndsAtMs !== null) {
        if (nowMs >= table.matchEndsAtMs) {
          this.finishMatch(table, nowMs);
          changed = true;
        }
      }

      // 4. Advance projectiles with sub-stepping for accurate hit detection
      if (table.projectiles.size > 0) {
        changed = true;
        const subSteps = 3;
        const subDt = dt / subSteps;

        for (const [projId, proj] of Array.from(table.projectiles.entries())) {
          if (nowMs >= proj.expiresAtMs) {
            table.projectiles.delete(projId);
            continue;
          }

          let removed = false;
          for (let s = 0; s < subSteps && !removed; s++) {
            proj.position.x += proj.velocity.x * subDt;
            proj.position.y += proj.velocity.y * subDt;
            proj.position.z += proj.velocity.z * subDt;
            proj.velocity.y -= SNOWBALL_GRAVITY * subDt;

            // Ground impact
            if (proj.position.y <= 0.14) {
              this.pushEvent(table, {
                type: 'splat',
                position: { x: proj.position.x, y: 0.14, z: proj.position.z },
                actorId: proj.ownerId,
                timestamp: nowMs,
              });
              table.projectiles.delete(projId);
              removed = true;
              break;
            }

            // Player hit check (strictly real players only, no friendly fire in teams mode)
            for (const target of table.players.values()) {
              if (!target.connected) continue;
              if (target.playerId === proj.ownerId) continue;
              if (table.mode === 'teams' && target.team === proj.ownerTeam) continue;
              if (nowMs < target.frozenUntilMs) continue;

              const dx = proj.position.x - target.position.x;
              const dz = proj.position.z - target.position.z;
              const horizDist = Math.hypot(dx, dz);
              if (
                horizDist <= SNOWBALL_PLAYER_HIT_RADIUS &&
                proj.position.y >= SNOWBALL_PLAYER_MIN_Y &&
                proj.position.y <= SNOWBALL_PLAYER_MAX_Y
              ) {
                const thrower = table.players.get(proj.ownerId);
                const flightDist = Math.hypot(
                  target.position.x - proj.origin.x,
                  target.position.z - proj.origin.z
                );
                const isLongShot = flightDist >= SNOWBALL_LONG_SHOT_DIST;
                const points = isLongShot
                  ? SNOWBALL_POINTS_LONG_SHOT
                  : SNOWBALL_POINTS_PLAYER_HIT;

                target.frozenUntilMs = nowMs + SNOWBALL_FREEZE_DURATION_MS;
                target.timesFrozen += 1;

                if (thrower && table.status === 'playing') {
                  thrower.hits += 1;
                  thrower.score += points;
                  table.teamScores[thrower.team] += points;
                } else if (thrower) {
                  // Friendly warmup hit also increments practice info without altering match winner
                  thrower.hits += 1;
                }

                this.onPlayerFrozen?.(target.playerId, target.frozenUntilMs, table.tableId);

                this.pushEvent(table, {
                  type: 'player_hit',
                  position: { x: target.position.x, y: 1.2, z: target.position.z },
                  actorId: proj.ownerId,
                  actorName: proj.ownerName,
                  targetId: target.playerId,
                  targetName: target.name,
                  points: table.status === 'playing' ? points : 0,
                  isLongShot,
                  timestamp: nowMs,
                });

                table.projectiles.delete(projId);
                removed = true;
                break;
              }
            }

            if (removed) break;

            // Moving wooden snowman target hit check (authoritative server check)
            for (const spec of table.targets) {
              const knockedUntil = table.targetKnockedUntil.get(spec.id) ?? 0;
              if (nowMs < knockedUntil) continue;
              const tPos = computeSnowballTargetPosition(spec, nowMs);
              const dist = Math.hypot(
                proj.position.x - tPos.x,
                proj.position.y - tPos.y,
                proj.position.z - tPos.z
              );
              if (dist <= spec.radius + 0.28) {
                const thrower = table.players.get(proj.ownerId);
                if (thrower) {
                  thrower.practiceHits += 1;
                  thrower.practiceScore += spec.points;
                }
                table.targetKnockedUntil.set(spec.id, nowMs + 1400);
                this.pushEvent(table, {
                  type: 'target_hit',
                  position: tPos,
                  actorId: proj.ownerId,
                  actorName: proj.ownerName,
                  targetId: spec.id,
                  points: spec.points,
                  isGolden: spec.isGolden,
                  timestamp: nowMs,
                });
                table.projectiles.delete(projId);
                removed = true;
                break;
              }
            }
          }
        }
      }

      if (changed) {
        table.dirty = false;
        const playerIds = this.getTablePlayerIds(table);
        if (playerIds.length > 0) {
          updates.push({ tableId: table.tableId, playerIds });
        }
      }
    }

    return updates;
  }

  public getTableSummaries(): GameTableSummary[] {
    const summaries: GameTableSummary[] = [];
    for (const table of this.tables.values()) {
      summaries.push({
        tableId: table.tableId,
        gameType: 'snowball',
        label: table.label,
        maxPlayers: SNOWBALL_MAX_PLAYERS,
        players: Array.from(table.players.values())
          .sort((a, b) => a.seatIndex - b.seatIndex)
          .map((p) => ({
            playerId: p.playerId,
            name: p.name,
            seatIndex: p.seatIndex,
            connected: p.connected,
          })),
        status: table.status,
      });
    }
    return summaries;
  }

  public getStateForPlayer(
    tableId: string,
    playerId: string
  ): Record<string, unknown> | null {
    const table = this.tables.get(tableId);
    if (!table) return null;
    const nowMs = Date.now();
    const me = table.players.get(playerId) ?? null;

    const remainingSec =
      table.status === 'playing' && table.matchEndsAtMs !== null
        ? Math.max(0, Math.ceil((table.matchEndsAtMs - nowMs) / 1000))
        : table.status === 'finished'
        ? 0
        : SNOWBALL_MATCH_DURATION_SEC;

    const playersList = Array.from(table.players.values())
      .sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        return a.seatIndex - b.seatIndex;
      })
      .map((p) => ({
        playerId: p.playerId,
        name: p.name,
        seatIndex: p.seatIndex,
        connected: p.connected,
        team: p.team,
        position: { ...p.position },
        rotationY: p.rotationY,
        score: p.score,
        hits: p.hits,
        timesFrozen: p.timesFrozen,
        practiceScore: p.practiceScore,
        practiceHits: p.practiceHits,
        isFrozen: nowMs < p.frozenUntilMs,
        frozenUntilMs: nowMs < p.frozenUntilMs ? p.frozenUntilMs : 0,
      }));

    const projectiles = Array.from(table.projectiles.values()).map((pr) => ({
      id: pr.id,
      ownerId: pr.ownerId,
      ownerTeam: pr.ownerTeam,
      position: { ...pr.position },
      velocity: { ...pr.velocity },
      charge: pr.charge,
    }));

    const targets: SnowballTargetState[] = table.targets.map((spec) => ({
      id: spec.id,
      position: computeSnowballTargetPosition(spec, nowMs),
      isGolden: spec.isGolden,
      points: spec.points,
      radius: spec.radius,
      knockedUntilMs: table.targetKnockedUntil.get(spec.id) ?? 0,
    }));

    return {
      tableId: table.tableId,
      gameType: 'snowball',
      mode: table.mode,
      status: table.status,
      hostPlayerId: table.hostPlayerId,
      matchDurationSec: SNOWBALL_MATCH_DURATION_SEC,
      remainingSec,
      players: playersList,
      myPlayerId: playerId,
      myTeam: me?.team ?? null,
      myFrozenUntilMs: me && nowMs < me.frozenUntilMs ? me.frozenUntilMs : 0,
      myCooldownUntilMs: me && nowMs < me.cooldownUntilMs ? me.cooldownUntilMs : 0,
      teamScores: { ...table.teamScores },
      projectiles,
      targets,
      events: table.events.slice(-10),
      winnerId: table.winnerId,
      winnerName: table.winnerName,
      winnerTeam: table.winnerTeam,
      serverNowMs: nowMs,
      arenaCenter: { ...VENUES.snowball.center },
      arenaRadius: SNOWBALL_ARENA_RADIUS,
    };
  }
}

export function createSnowballServer(options?: {
  onPlayerFrozen?: SnowballFrozenCallback;
}): SnowballServer {
  return new SnowballServer(options);
}
