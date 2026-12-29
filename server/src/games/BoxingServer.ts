import crypto from 'node:crypto';
import type { GameTableSummary, MiniGameType } from '@nilfcon/shared';

export interface IGameModule {
  gameTypes: MiniGameType[];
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
  ): { ok: boolean; error?: string; affectedPlayerIds?: string[] };
  getTableSummaries(): GameTableSummary[];
  getStateForPlayer(tableId: string, playerId: string): Record<string, unknown> | null;
  tick?(dtSec: number, nowMs: number): { tableId: string; playerIds: string[] }[];
}

export type BoxingPunchType = 'jab' | 'cross' | 'uppercut';
export type BoxingCorner = 'red' | 'blue';
export type BoxingPhase =
  | 'waiting'
  | 'countdown'
  | 'fighting'
  | 'knockdown'
  | 'round_end'
  | 'finished';

export type BoxingWinReason = 'ko' | 'tko' | 'decision' | 'draw' | 'forfeit' | null;

export interface BoxingMoveSpec {
  id: BoxingPunchType;
  labelTr: string;
  keyHint: string;
  damage: number;
  guardChipDamage: number;
  guardStaminaDrain: number;
  staminaCost: number;
  cooldownSec: number;
  range: number;
  coneDot: number;
  hitStunSec: number;
  knockback: number;
  hitStopSec: number;
  bagScore: number;
  bagImpulse: number;
}

export const BOXING_MOVES: Record<BoxingPunchType, BoxingMoveSpec> = {
  jab: {
    id: 'jab',
    labelTr: 'Direkt',
    keyHint: 'J',
    damage: 9,
    guardChipDamage: 2.5,
    guardStaminaDrain: 9,
    staminaCost: 10,
    cooldownSec: 0.36,
    range: 2.05,
    coneDot: 0.32,
    hitStunSec: 0.18,
    knockback: 0.42,
    hitStopSec: 0.045,
    bagScore: 10,
    bagImpulse: 4.4,
  },
  cross: {
    id: 'cross',
    labelTr: 'Kroşe',
    keyHint: 'K',
    damage: 18,
    guardChipDamage: 6,
    guardStaminaDrain: 18,
    staminaCost: 20,
    cooldownSec: 0.68,
    range: 2.25,
    coneDot: 0.25,
    hitStunSec: 0.3,
    knockback: 0.88,
    hitStopSec: 0.08,
    bagScore: 22,
    bagImpulse: 7.4,
  },
  uppercut: {
    id: 'uppercut',
    labelTr: 'Aparkat',
    keyHint: 'L',
    damage: 27,
    guardChipDamage: 9.5,
    guardStaminaDrain: 27,
    staminaCost: 30,
    cooldownSec: 1.08,
    range: 1.92,
    coneDot: 0.38,
    hitStunSec: 0.45,
    knockback: 1.32,
    hitStopSec: 0.12,
    bagScore: 36,
    bagImpulse: 10.2,
  },
};

export const BOXING_ROUNDS = 3;
export const BOXING_ROUND_DURATION_SEC = 60;
export const BOXING_COUNTDOWN_SEC = 3;
export const BOXING_REST_DURATION_SEC = 8;
export const BOXING_MAX_HP = 100;
export const BOXING_MAX_STAMINA = 100;
export const BOXING_STAMINA_REGEN_PER_SEC = 19;
export const BOXING_GUARD_STAMINA_REGEN_PER_SEC = 5;
export const BOXING_GUARD_MITIGATION = 0.68;
export const BOXING_GUARD_BREAK_STUN_SEC = 0.85;
export const BOXING_DODGE_DURATION_SEC = 0.34;
export const BOXING_DODGE_IFRAME_SEC = 0.25;
export const BOXING_DODGE_COOLDOWN_SEC = 0.72;
export const BOXING_DODGE_STAMINA_COST = 18;
export const BOXING_DODGE_DISTANCE = 1.15;
export const BOXING_MOVE_SPEED = 4.2;
export const BOXING_RING_HALF_BOUND = 3.1;
export const BOXING_MIN_SEPARATION = 0.86;
export const BOXING_KNOCKDOWN_MAX_COUNT = 10;
export const BOXING_MAX_KNOCKDOWNS_PER_ROUND = 3;
export const BOXING_BAG_COMBO_WINDOW_MS = 2600;
export const BOXING_DISCONNECT_GRACE_MS = 90_000;
export const BOXING_DEFAULT_TABLE_ID = 'boxing-1';

export type BoxingEventKind =
  | 'match_ready'
  | 'round_start'
  | 'punch_hit'
  | 'punch_blocked'
  | 'punch_dodged'
  | 'punch_whiff'
  | 'guard_break'
  | 'knockdown'
  | 'count_tick'
  | 'recovered'
  | 'round_end'
  | 'ko'
  | 'tko'
  | 'decision'
  | 'draw'
  | 'bag_hit'
  | 'player_disconnected'
  | 'player_reconnected';

export interface BoxingEvent {
  eventId: number;
  kind: BoxingEventKind;
  timestampMs: number;
  actorId?: string;
  targetId?: string;
  punch?: BoxingPunchType;
  damage?: number;
  critical?: boolean;
  count?: number;
  hitStopSec?: number;
  impactLocal?: { x: number; y: number; z: number };
  messageTr: string;
}

export interface BoxingRoundScore {
  round: number;
  red: number;
  blue: number;
}

export interface BoxingFighterState {
  playerId: string;
  name: string;
  seatIndex: 0 | 1;
  corner: BoxingCorner;
  connected: boolean;
  disconnectedAtMs: number | null;
  readyForRematch: boolean;

  hp: number;
  maxHp: number;
  stamina: number;
  maxStamina: number;

  /** Ring-local coordinates relative to VENUES.boxing.center (y = mat surface). */
  x: number;
  z: number;
  rotationY: number;

  guarding: boolean;
  guardBreakSec: number;
  dodgingSec: number;
  dodgeIframeSec: number;
  dodgeCooldownSec: number;
  hitStunSec: number;
  attackCooldownSec: number;
  lastPunch: BoxingPunchType | null;
  lastPunchAtMs: number;
  invulnerableSec: number;

  knockedDown: boolean;
  recoverProgress: number; // 0..100
  knockdownsThisRound: number;
  totalKnockdowns: number;

  comboCount: number;
  lastHitLandedAtMs: number;
  hitsLanded: number;
  punchesThrown: number;
  damageDealt: number;
  dodgesSuccessful: number;
  blocksSuccessful: number;
  roundDamageDealt: number;
  roundHitsLanded: number;
}

export interface BoxingBagSession {
  playerId: string;
  name: string;
  hits: number;
  score: number;
  combo: number;
  maxCombo: number;
  bestScore: number;
  lastPunch: BoxingPunchType | null;
  lastPower: number;
  lastHitAtMs: number;
  lastActionAtMs: number;
}

interface BoxingTable {
  tableId: string;
  label: string;
  maxPlayers: 2;
  phase: BoxingPhase;
  round: number;
  roundTimeLeftSec: number;
  countdownLeftSec: number;
  restTimeLeftSec: number;
  pausedByDisconnect: boolean;

  fighters: (BoxingFighterState | null)[];
  knockdownTargetId: string | null;
  knockdownCount: number;
  knockdownTickAccumSec: number;

  scorecards: BoxingRoundScore[];
  winnerId: string | null;
  winnerName: string | null;
  winnerCorner: BoxingCorner | null;
  winReason: BoxingWinReason;

  nextEventId: number;
  lastEvent: BoxingEvent | null;
}

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return Math.max(min, Math.min(max, v));
}

function normalizeAngle(rad: number): number {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function isPunchType(value: unknown): value is BoxingPunchType {
  return value === 'jab' || value === 'cross' || value === 'uppercut';
}

function cornerSpawn(seatIndex: 0 | 1): { x: number; z: number; rotationY: number } {
  if (seatIndex === 0) {
    // Red corner (-3.7, +3.7) spawns inside toward center facing Blue (+X, -Z)
    return { x: -1.85, z: 1.85, rotationY: Math.atan2(1, -1) };
  }
  // Blue corner (+3.7, -3.7) spawns inside toward center facing Red (-X, +Z)
  return { x: 1.85, z: -1.85, rotationY: Math.atan2(-1, 1) };
}

function createFighter(
  playerId: string,
  name: string,
  seatIndex: 0 | 1
): BoxingFighterState {
  const spawn = cornerSpawn(seatIndex);
  return {
    playerId,
    name: name.trim().slice(0, 24) || 'Boksör',
    seatIndex,
    corner: seatIndex === 0 ? 'red' : 'blue',
    connected: true,
    disconnectedAtMs: null,
    readyForRematch: false,
    hp: BOXING_MAX_HP,
    maxHp: BOXING_MAX_HP,
    stamina: BOXING_MAX_STAMINA,
    maxStamina: BOXING_MAX_STAMINA,
    x: spawn.x,
    z: spawn.z,
    rotationY: spawn.rotationY,
    guarding: false,
    guardBreakSec: 0,
    dodgingSec: 0,
    dodgeIframeSec: 0,
    dodgeCooldownSec: 0,
    hitStunSec: 0,
    attackCooldownSec: 0,
    lastPunch: null,
    lastPunchAtMs: 0,
    invulnerableSec: 0,
    knockedDown: false,
    recoverProgress: 0,
    knockdownsThisRound: 0,
    totalKnockdowns: 0,
    comboCount: 0,
    lastHitLandedAtMs: 0,
    hitsLanded: 0,
    punchesThrown: 0,
    damageDealt: 0,
    dodgesSuccessful: 0,
    blocksSuccessful: 0,
    roundDamageDealt: 0,
    roundHitsLanded: 0,
  };
}

function createEmptyTable(tableId: string, label?: string): BoxingTable {
  return {
    tableId,
    label: label ?? (tableId === BOXING_DEFAULT_TABLE_ID ? 'Boks Ringi' : `Boks Ringi (${tableId})`),
    maxPlayers: 2,
    phase: 'waiting',
    round: 1,
    roundTimeLeftSec: BOXING_ROUND_DURATION_SEC,
    countdownLeftSec: BOXING_COUNTDOWN_SEC,
    restTimeLeftSec: BOXING_REST_DURATION_SEC,
    pausedByDisconnect: false,
    fighters: [null, null],
    knockdownTargetId: null,
    knockdownCount: 0,
    knockdownTickAccumSec: 0,
    scorecards: [],
    winnerId: null,
    winnerName: null,
    winnerCorner: null,
    winReason: null,
    nextEventId: 1,
    lastEvent: null,
  };
}

/**
 * Server-authoritative 1v1 Boxing Ring + Solo Punching Bag adjudicator.
 * Strictly ZERO AI bots — matches always wait for 2 real players ("Arkadaşını Bekle").
 */
export class BoxingServer implements IGameModule {
  public readonly gameTypes: MiniGameType[] = ['boxing'];

  private readonly tables = new Map<string, BoxingTable>();
  private readonly bagSessions = new Map<string, BoxingBagSession>();
  private readonly playerNames = new Map<string, string>();
  private readonly hitComboWindowMs = 2400;

  constructor() {
    this.tables.set(BOXING_DEFAULT_TABLE_ID, createEmptyTable(BOXING_DEFAULT_TABLE_ID, 'Boks Ringi'));
  }

  private getOrCreateTable(tableId: string): BoxingTable {
    let table = this.tables.get(tableId);
    if (!table) {
      table = createEmptyTable(tableId);
      this.tables.set(tableId, table);
    }
    return table;
  }

  private emitEvent(
    table: BoxingTable,
    event: Omit<BoxingEvent, 'eventId' | 'timestampMs'>,
    nowMs = Date.now()
  ): BoxingEvent {
    const full: BoxingEvent = {
      ...event,
      eventId: table.nextEventId++,
      timestampMs: nowMs,
    };
    table.lastEvent = full;
    return full;
  }

  private activePlayerIds(table: BoxingTable): string[] {
    const ids: string[] = [];
    for (const f of table.fighters) {
      if (f) ids.push(f.playerId);
    }
    return ids;
  }

  private findFighter(table: BoxingTable, playerId: string): BoxingFighterState | null {
    for (const f of table.fighters) {
      if (f && f.playerId === playerId) return f;
    }
    return null;
  }

  private findOpponent(table: BoxingTable, playerId: string): BoxingFighterState | null {
    for (const f of table.fighters) {
      if (f && f.playerId !== playerId) return f;
    }
    return null;
  }

  private resetFighterForRound(fighter: BoxingFighterState, fullReset: boolean): void {
    const spawn = cornerSpawn(fighter.seatIndex);
    fighter.x = spawn.x;
    fighter.z = spawn.z;
    fighter.rotationY = spawn.rotationY;
    fighter.guarding = false;
    fighter.guardBreakSec = 0;
    fighter.dodgingSec = 0;
    fighter.dodgeIframeSec = 0;
    fighter.dodgeCooldownSec = 0;
    fighter.hitStunSec = 0;
    fighter.attackCooldownSec = 0;
    fighter.lastPunch = null;
    fighter.invulnerableSec = 0.6;
    fighter.knockedDown = false;
    fighter.recoverProgress = 0;
    fighter.knockdownsThisRound = 0;
    fighter.comboCount = 0;
    fighter.roundDamageDealt = 0;
    fighter.roundHitsLanded = 0;
    fighter.stamina = BOXING_MAX_STAMINA;

    if (fullReset) {
      fighter.hp = BOXING_MAX_HP;
      fighter.readyForRematch = false;
      fighter.totalKnockdowns = 0;
      fighter.hitsLanded = 0;
      fighter.punchesThrown = 0;
      fighter.damageDealt = 0;
      fighter.dodgesSuccessful = 0;
      fighter.blocksSuccessful = 0;
      fighter.lastHitLandedAtMs = 0;
    } else {
      // Recover modest corner vitality between rounds without full heal
      fighter.hp = Math.min(BOXING_MAX_HP, fighter.hp + 22);
    }
  }

  private startMatchCountdown(table: BoxingTable, nowMs: number): void {
    table.phase = 'countdown';
    table.round = 1;
    table.roundTimeLeftSec = BOXING_ROUND_DURATION_SEC;
    table.countdownLeftSec = BOXING_COUNTDOWN_SEC;
    table.restTimeLeftSec = BOXING_REST_DURATION_SEC;
    table.pausedByDisconnect = false;
    table.knockdownTargetId = null;
    table.knockdownCount = 0;
    table.knockdownTickAccumSec = 0;
    table.scorecards = [];
    table.winnerId = null;
    table.winnerName = null;
    table.winnerCorner = null;
    table.winReason = null;

    for (const f of table.fighters) {
      if (f) this.resetFighterForRound(f, true);
    }

    this.emitEvent(
      table,
      {
        kind: 'match_ready',
        messageTr: 'İki köşe hazır! Maç başlıyor...',
      },
      nowMs
    );
  }

  private resolveFighterSeparation(table: BoxingTable): void {
    const a = table.fighters[0];
    const b = table.fighters[1];
    if (!a || !b || a.knockedDown || b.knockedDown) return;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const dist = Math.hypot(dx, dz);
    if (dist < BOXING_MIN_SEPARATION) {
      const nx = dist > 0.001 ? dx / dist : 1;
      const nz = dist > 0.001 ? dz / dist : 0;
      const overlap = (BOXING_MIN_SEPARATION - dist) * 0.5;
      a.x = clamp(a.x - nx * overlap, -BOXING_RING_HALF_BOUND, BOXING_RING_HALF_BOUND);
      a.z = clamp(a.z - nz * overlap, -BOXING_RING_HALF_BOUND, BOXING_RING_HALF_BOUND);
      b.x = clamp(b.x + nx * overlap, -BOXING_RING_HALF_BOUND, BOXING_RING_HALF_BOUND);
      b.z = clamp(b.z + nz * overlap, -BOXING_RING_HALF_BOUND, BOXING_RING_HALF_BOUND);
    }
  }

  private finishMatch(
    table: BoxingTable,
    winner: BoxingFighterState | null,
    reason: Exclude<BoxingWinReason, null>,
    nowMs: number
  ): void {
    table.phase = 'finished';
    table.pausedByDisconnect = false;
    table.knockdownTargetId = null;
    table.winReason = reason;
    table.winnerId = winner?.playerId ?? null;
    table.winnerName = winner?.name ?? null;
    table.winnerCorner = winner?.corner ?? null;

    if (winner) {
      const labelMap: Record<Exclude<BoxingWinReason, null>, string> = {
        ko: 'NAKAVT (KO)',
        tko: 'TEKNİK NAKAVT (TKO)',
        decision: 'HAKEM KARARI',
        forfeit: 'HÜKMEN GALİBİYET',
        draw: 'BERABERE',
      };
      this.emitEvent(
        table,
        {
          kind: reason === 'ko' ? 'ko' : reason === 'tko' ? 'tko' : 'decision',
          actorId: winner.playerId,
          messageTr: `${labelMap[reason]}! Kazanan: ${winner.name}`,
        },
        nowMs
      );
    } else {
      this.emitEvent(
        table,
        {
          kind: 'draw',
          messageTr: 'Maç berabere sonuçlandı!',
        },
        nowMs
      );
    }
  }

  private scoreCurrentRound(table: BoxingTable): void {
    const red = table.fighters[0];
    const blue = table.fighters[1];
    if (!red || !blue) return;

    const redPerf = red.roundDamageDealt + red.roundHitsLanded * 1.5 - red.knockdownsThisRound * 28;
    const bluePerf = blue.roundDamageDealt + blue.roundHitsLanded * 1.5 - blue.knockdownsThisRound * 28;

    let redPts = 10;
    let bluePts = 10;
    if (redPerf > bluePerf + 1) {
      bluePts = Math.max(7, 9 - blue.knockdownsThisRound);
    } else if (bluePerf > redPerf + 1) {
      redPts = Math.max(7, 9 - red.knockdownsThisRound);
    }

    table.scorecards.push({
      round: table.round,
      red: redPts,
      blue: bluePts,
    });
  }

  private adjudicateDecision(table: BoxingTable, nowMs: number): void {
    const red = table.fighters[0];
    const blue = table.fighters[1];
    if (!red || !blue) {
      this.finishMatch(table, red ?? blue, 'draw', nowMs);
      return;
    }

    const totalRed = table.scorecards.reduce((sum, s) => sum + s.red, 0);
    const totalBlue = table.scorecards.reduce((sum, s) => sum + s.blue, 0);

    if (totalRed > totalBlue) {
      this.finishMatch(table, red, 'decision', nowMs);
    } else if (totalBlue > totalRed) {
      this.finishMatch(table, blue, 'decision', nowMs);
    } else if (red.damageDealt > blue.damageDealt + 0.5) {
      this.finishMatch(table, red, 'decision', nowMs);
    } else if (blue.damageDealt > red.damageDealt + 0.5) {
      this.finishMatch(table, blue, 'decision', nowMs);
    } else {
      this.finishMatch(table, null, 'draw', nowMs);
    }
  }

  public join(
    tableId: string,
    gameType: MiniGameType,
    playerId: string,
    playerName: string,
    preferredSeat?: number
  ): { ok: boolean; error?: string; seatIndex?: number } {
    if (gameType !== 'boxing') {
      return { ok: false, error: 'Geçersiz oyun türü.' };
    }

    const cleanName = playerName.trim().slice(0, 24) || 'Boksör';
    this.playerNames.set(playerId, cleanName);

    const table = this.getOrCreateTable(tableId);

    // Existing player re-entering same table keeps exact corner seat
    const existing = this.findFighter(table, playerId);
    if (existing) {
      existing.connected = true;
      existing.disconnectedAtMs = null;
      existing.name = cleanName;
      if (table.pausedByDisconnect && table.fighters[0]?.connected && table.fighters[1]?.connected) {
        table.pausedByDisconnect = false;
      }
      return { ok: true, seatIndex: existing.seatIndex };
    }

    // Leave any other boxing table first
    for (const [otherId, otherTable] of this.tables.entries()) {
      if (otherId !== tableId && this.findFighter(otherTable, playerId)) {
        this.leave(otherId, playerId);
      }
    }

    let chosenSeat: 0 | 1 | null = null;
    if ((preferredSeat === 0 || preferredSeat === 1) && table.fighters[preferredSeat] === null) {
      chosenSeat = preferredSeat;
    } else if (table.fighters[0] === null) {
      chosenSeat = 0;
    } else if (table.fighters[1] === null) {
      chosenSeat = 1;
    }

    if (chosenSeat === null) {
      return { ok: false, error: 'Boks ringi şu anda dolu (2/2). Başka bir maçı bekle.' };
    }

    const fighter = createFighter(playerId, cleanName, chosenSeat);
    table.fighters[chosenSeat] = fighter;

    const nowMs = Date.now();
    if (table.fighters[0] && table.fighters[1] && table.fighters[0].connected && table.fighters[1].connected) {
      this.startMatchCountdown(table, nowMs);
    } else {
      table.phase = 'waiting';
      table.winnerId = null;
      table.winnerName = null;
      table.winnerCorner = null;
      table.winReason = null;
      this.emitEvent(
        table,
        {
          kind: 'match_ready',
          actorId: playerId,
          messageTr: `${cleanName} ${chosenSeat === 0 ? 'Kırmızı' : 'Mavi'} köşeye çıktı. Arkadaşını bekle!`,
        },
        nowMs
      );
    }

    return { ok: true, seatIndex: chosenSeat };
  }

  public leave(tableId: string, playerId: string): { ok: boolean; error?: string } {
    const table = this.tables.get(tableId);
    if (!table) return { ok: false, error: 'Ring bulunamadı.' };

    const idx = table.fighters.findIndex((f) => f?.playerId === playerId);
    if (idx === -1) return { ok: false, error: 'Bu ringte değilsin.' };

    table.fighters[idx] = null;
    const remaining = table.fighters.find((f) => f !== null) ?? null;

    table.phase = 'waiting';
    table.pausedByDisconnect = false;
    table.knockdownTargetId = null;
    table.knockdownCount = 0;
    table.round = 1;
    table.roundTimeLeftSec = BOXING_ROUND_DURATION_SEC;
    table.countdownLeftSec = BOXING_COUNTDOWN_SEC;
    table.scorecards = [];
    table.winnerId = null;
    table.winnerName = null;
    table.winnerCorner = null;
    table.winReason = null;

    if (remaining) {
      this.resetFighterForRound(remaining, true);
      this.emitEvent(table, {
        kind: 'player_disconnected',
        actorId: playerId,
        messageTr: 'Rakip ringten ayrıldı. Yeni arkadaşını bekleyebilirsin.',
      });
    } else {
      table.lastEvent = null;
    }

    return { ok: true };
  }

  public disconnect(playerId: string): { tableId: string; playerIds: string[] }[] {
    const affected: { tableId: string; playerIds: string[] }[] = [];
    const nowMs = Date.now();

    for (const table of this.tables.values()) {
      const fighter = this.findFighter(table, playerId);
      if (!fighter) continue;

      // Seat stays RESERVED for 90s — NEVER wipe seat on disconnect!
      fighter.connected = false;
      fighter.disconnectedAtMs = nowMs;
      fighter.guarding = false;

      if (table.phase === 'countdown' || table.phase === 'fighting' || table.phase === 'knockdown' || table.phase === 'round_end') {
        table.pausedByDisconnect = true;
      }

      this.emitEvent(
        table,
        {
          kind: 'player_disconnected',
          actorId: playerId,
          messageTr: `${fighter.name} bağlantısı koptu. Koltuk 90 sn ayrıldı.`,
        },
        nowMs
      );

      affected.push({
        tableId: table.tableId,
        playerIds: this.activePlayerIds(table),
      });
    }

    return affected;
  }

  public reconnect(playerId: string): { tableId: string; playerIds: string[] }[] {
    const affected: { tableId: string; playerIds: string[] }[] = [];
    const nowMs = Date.now();

    for (const table of this.tables.values()) {
      const fighter = this.findFighter(table, playerId);
      if (!fighter) continue;

      fighter.connected = true;
      fighter.disconnectedAtMs = null;

      const bothPresentAndConnected =
        Boolean(table.fighters[0]?.connected) && Boolean(table.fighters[1]?.connected);
      if (bothPresentAndConnected) {
        table.pausedByDisconnect = false;
      }

      this.emitEvent(
        table,
        {
          kind: 'player_reconnected',
          actorId: playerId,
          messageTr: `${fighter.name} ringe geri döndü!`,
        },
        nowMs
      );

      affected.push({
        tableId: table.tableId,
        playerIds: this.activePlayerIds(table),
      });
    }

    return affected;
  }

  public action(
    tableId: string,
    playerId: string,
    payload: Record<string, unknown>
  ): { ok: boolean; error?: string; affectedPlayerIds?: string[] } {
    const type = typeof payload.type === 'string' ? payload.type : '';
    const nowMs = Date.now();

    // Solo Punching Bag Training works both in & outside a PvP match (zero AI bots!)
    if (type === 'bag_hit') {
      return this.handleBagHit(tableId, playerId, payload, nowMs);
    }
    if (type === 'bag_reset') {
      return this.handleBagReset(tableId, playerId);
    }

    const table = this.tables.get(tableId);
    if (!table) return { ok: false, error: 'Boks ringi bulunamadı.' };

    const fighter = this.findFighter(table, playerId);
    if (!fighter) return { ok: false, error: 'Önce ringte bir köşeye geçmelisin.' };

    if (type === 'move') {
      if (
        table.phase !== 'fighting' ||
        fighter.knockedDown ||
        fighter.hitStunSec > 0 ||
        fighter.guardBreakSec > 0 ||
        table.pausedByDisconnect
      ) {
        return { ok: true, affectedPlayerIds: [] };
      }
      if (typeof payload.x === 'number' && typeof payload.z === 'number') {
        const targetX = clamp(payload.x, -BOXING_RING_HALF_BOUND, BOXING_RING_HALF_BOUND);
        const targetZ = clamp(payload.z, -BOXING_RING_HALF_BOUND, BOXING_RING_HALF_BOUND);
        const dx = targetX - fighter.x;
        const dz = targetZ - fighter.z;
        const dist = Math.hypot(dx, dz);
        const maxStep = BOXING_MOVE_SPEED * (fighter.guarding ? 0.65 : 1.15) * 0.16;
        if (dist > maxStep && dist > 0.001) {
          fighter.x = clamp(fighter.x + (dx / dist) * maxStep, -BOXING_RING_HALF_BOUND, BOXING_RING_HALF_BOUND);
          fighter.z = clamp(fighter.z + (dz / dist) * maxStep, -BOXING_RING_HALF_BOUND, BOXING_RING_HALF_BOUND);
        } else {
          fighter.x = targetX;
          fighter.z = targetZ;
        }
      } else if (typeof payload.moveX === 'number' || typeof payload.moveZ === 'number') {
        const mx = clamp(Number(payload.moveX) || 0, -1, 1);
        const mz = clamp(Number(payload.moveZ) || 0, -1, 1);
        const len = Math.hypot(mx, mz);
        const nx = len > 1 ? mx / len : mx;
        const nz = len > 1 ? mz / len : mz;
        const step = BOXING_MOVE_SPEED * (fighter.guarding ? 0.58 : 1) * 0.06;
        fighter.x = clamp(fighter.x + nx * step, -BOXING_RING_HALF_BOUND, BOXING_RING_HALF_BOUND);
        fighter.z = clamp(fighter.z + nz * step, -BOXING_RING_HALF_BOUND, BOXING_RING_HALF_BOUND);
      }
      if (typeof payload.rotationY === 'number' && Number.isFinite(payload.rotationY)) {
        fighter.rotationY = normalizeAngle(payload.rotationY);
      }
      this.resolveFighterSeparation(table);
      return { ok: true, affectedPlayerIds: this.activePlayerIds(table) };
    }

    if (type === 'guard') {
      if (table.phase !== 'fighting' || fighter.knockedDown || fighter.guardBreakSec > 0) {
        fighter.guarding = false;
        return { ok: true, affectedPlayerIds: this.activePlayerIds(table) };
      }
      fighter.guarding = Boolean(payload.active);
      return { ok: true, affectedPlayerIds: this.activePlayerIds(table) };
    }

    if (type === 'dodge') {
      return this.handleDodge(table, fighter, payload, nowMs);
    }

    if (type === 'punch') {
      const punch = payload.punch;
      if (!isPunchType(punch)) {
        return { ok: false, error: 'Geçersiz yumruk türü.' };
      }
      return this.handlePunch(table, fighter, punch, nowMs);
    }

    if (type === 'recover') {
      return this.handleRecover(table, fighter, nowMs);
    }

    if (type === 'rematch') {
      if (table.phase !== 'finished') {
        return { ok: false, error: 'Rövanş sadece maç bitince başlatılabilir.' };
      }
      if (!table.fighters[0] || !table.fighters[1]) {
        // Opponent left after forfeit — return survivor cleanly to waiting lobby
        table.phase = 'waiting';
        table.winnerId = null;
        table.winnerName = null;
        table.winnerCorner = null;
        table.winReason = null;
        table.scorecards = [];
        this.resetFighterForRound(fighter, true);
        this.emitEvent(
          table,
          {
            kind: 'match_ready',
            actorId: playerId,
            messageTr: `${fighter.name} yeni rakip bekliyor...`,
          },
          nowMs
        );
        return { ok: true, affectedPlayerIds: this.activePlayerIds(table) };
      }
      fighter.readyForRematch = true;
      const bothReady =
        Boolean(table.fighters[0]?.connected && table.fighters[0]?.readyForRematch) &&
        Boolean(table.fighters[1]?.connected && table.fighters[1]?.readyForRematch);
      if (bothReady) {
        this.startMatchCountdown(table, nowMs);
      } else {
        this.emitEvent(
          table,
          {
            kind: 'match_ready',
            actorId: playerId,
            messageTr: `${fighter.name} rövanşa hazır! Rakibin onayı bekleniyor.`,
          },
          nowMs
        );
      }
      return { ok: true, affectedPlayerIds: this.activePlayerIds(table) };
    }

    return { ok: false, error: `Bilinmeyen boks komutu: ${type}` };
  }

  private handleDodge(
    table: BoxingTable,
    fighter: BoxingFighterState,
    payload: Record<string, unknown>,
    nowMs: number
  ): { ok: boolean; error?: string; affectedPlayerIds?: string[] } {
    if (table.phase !== 'fighting' || table.pausedByDisconnect) {
      return { ok: false, error: 'Şu anda kaçınma yapılamaz.' };
    }
    if (fighter.knockedDown || fighter.hitStunSec > 0 || fighter.dodgeCooldownSec > 0) {
      return { ok: false, error: 'Kaçınma hazır değil.' };
    }
    if (fighter.stamina < BOXING_DODGE_STAMINA_COST) {
      return { ok: false, error: 'Yetersiz dayanıklılık!' };
    }

    fighter.stamina = Math.max(0, fighter.stamina - BOXING_DODGE_STAMINA_COST);
    fighter.guarding = false;
    fighter.dodgingSec = BOXING_DODGE_DURATION_SEC;
    fighter.dodgeIframeSec = BOXING_DODGE_IFRAME_SEC;
    fighter.dodgeCooldownSec = BOXING_DODGE_COOLDOWN_SEC;

    let dx = typeof payload.dirX === 'number' ? payload.dirX : 0;
    let dz = typeof payload.dirZ === 'number' ? payload.dirZ : 0;
    const len = Math.hypot(dx, dz);
    if (len > 0.01) {
      dx /= len;
      dz /= len;
    } else {
      // Sidestep right relative to current facing angle
      dx = Math.cos(fighter.rotationY);
      dz = -Math.sin(fighter.rotationY);
    }

    fighter.x = clamp(fighter.x + dx * BOXING_DODGE_DISTANCE, -BOXING_RING_HALF_BOUND, BOXING_RING_HALF_BOUND);
    fighter.z = clamp(fighter.z + dz * BOXING_DODGE_DISTANCE, -BOXING_RING_HALF_BOUND, BOXING_RING_HALF_BOUND);
    this.resolveFighterSeparation(table);

    this.emitEvent(
      table,
      {
        kind: 'punch_dodged',
        actorId: fighter.playerId,
        messageTr: `${fighter.name} sıyrıldı!`,
      },
      nowMs
    );

    return { ok: true, affectedPlayerIds: this.activePlayerIds(table) };
  }

  private handlePunch(
    table: BoxingTable,
    attacker: BoxingFighterState,
    punch: BoxingPunchType,
    nowMs: number
  ): { ok: boolean; error?: string; affectedPlayerIds?: string[] } {
    if (table.phase !== 'fighting' || table.pausedByDisconnect) {
      return { ok: false, error: 'Raund aktif değil.' };
    }
    if (attacker.knockedDown || attacker.hitStunSec > 0 || attacker.guardBreakSec > 0) {
      return { ok: false, error: 'Şu anda yumruk atamazsın.' };
    }
    if (attacker.attackCooldownSec > 0) {
      return { ok: false, error: 'Yumruk bekleme süresinde.' };
    }

    const spec = BOXING_MOVES[punch];
    if (attacker.stamina < spec.staminaCost) {
      return { ok: false, error: 'Yetersiz dayanıklılık!' };
    }

    attacker.guarding = false;
    attacker.stamina = Math.max(0, attacker.stamina - spec.staminaCost);
    attacker.attackCooldownSec = spec.cooldownSec;
    attacker.lastPunch = punch;
    attacker.lastPunchAtMs = nowMs;
    attacker.punchesThrown += 1;

    const defender = this.findOpponent(table, attacker.playerId);
    if (!defender || defender.knockedDown) {
      this.emitEvent(
        table,
        {
          kind: 'punch_whiff',
          actorId: attacker.playerId,
          punch,
          messageTr: `${attacker.name} boşa salladı.`,
        },
        nowMs
      );
      return { ok: true, affectedPlayerIds: this.activePlayerIds(table) };
    }

    const dx = defender.x - attacker.x;
    const dz = defender.z - attacker.z;
    const dist = Math.hypot(dx, dz);

    // Facing vector from rotationY matching Three.js (sinY, cosY)
    const fx = Math.sin(attacker.rotationY);
    const fz = Math.cos(attacker.rotationY);
    const dirDot = dist > 0.001 ? (dx * fx + dz * fz) / dist : 1;

    if (dist > spec.range || dirDot < spec.coneDot) {
      this.emitEvent(
        table,
        {
          kind: 'punch_whiff',
          actorId: attacker.playerId,
          punch,
          messageTr: `${attacker.name} menzil dışında kaldı.`,
        },
        nowMs
      );
      return { ok: true, affectedPlayerIds: this.activePlayerIds(table) };
    }

    // Invulnerability frames (dodge or fresh recovery)
    if (defender.dodgeIframeSec > 0 || defender.invulnerableSec > 0) {
      defender.dodgesSuccessful += 1;
      this.emitEvent(
        table,
        {
          kind: 'punch_dodged',
          actorId: defender.playerId,
          targetId: attacker.playerId,
          punch,
          messageTr: `${defender.name} ${spec.labelTr} darbesinden kaçtı!`,
        },
        nowMs
      );
      return { ok: true, affectedPlayerIds: this.activePlayerIds(table) };
    }

    const impactLocal = {
      x: (attacker.x + defender.x) * 0.5,
      y: punch === 'uppercut' ? 1.95 : 1.75,
      z: (attacker.z + defender.z) * 0.5,
    };
    const nx = dist > 0.001 ? dx / dist : fx;
    const nz = dist > 0.001 ? dz / dist : fz;

    // Guard check
    if (defender.guarding) {
      defender.blocksSuccessful += 1;
      defender.stamina = Math.max(0, defender.stamina - spec.guardStaminaDrain);
      const chip = Math.round(spec.guardChipDamage * 10) / 10;
      defender.hp = Math.max(1, defender.hp - chip);
      defender.x = clamp(defender.x + nx * (spec.knockback * 0.45), -BOXING_RING_HALF_BOUND, BOXING_RING_HALF_BOUND);
      defender.z = clamp(defender.z + nz * (spec.knockback * 0.45), -BOXING_RING_HALF_BOUND, BOXING_RING_HALF_BOUND);

      if (defender.stamina <= 0.5) {
        defender.guarding = false;
        defender.guardBreakSec = BOXING_GUARD_BREAK_STUN_SEC;
        defender.hitStunSec = BOXING_GUARD_BREAK_STUN_SEC;
        this.emitEvent(
          table,
          {
            kind: 'guard_break',
            actorId: attacker.playerId,
            targetId: defender.playerId,
            punch,
            damage: chip,
            hitStopSec: 0.11,
            impactLocal,
            messageTr: `${attacker.name}, ${defender.name}'in gardını kırdı!`,
          },
          nowMs
        );
      } else {
        this.emitEvent(
          table,
          {
            kind: 'punch_blocked',
            actorId: attacker.playerId,
            targetId: defender.playerId,
            punch,
            damage: chip,
            hitStopSec: 0.035,
            impactLocal,
            messageTr: `${defender.name} blokladı!`,
          },
          nowMs
        );
      }
      return { ok: true, affectedPlayerIds: this.activePlayerIds(table) };
    }

    // Clean hit with server-authoritative crypto.randomInt variance & critical roll
    const comboFresh = nowMs - attacker.lastHitLandedAtMs <= this.hitComboWindowMs;
    attacker.comboCount = comboFresh ? attacker.comboCount + 1 : 1;
    attacker.lastHitLandedAtMs = nowMs;

    const critRoll = crypto.randomInt(0, 100);
    const isCrit = critRoll < (punch === 'uppercut' ? 18 : punch === 'cross' ? 12 : 6);
    const variance = crypto.randomInt(-2, 3); // [-2..+2]
    const comboBonus = Math.min(4, Math.floor((attacker.comboCount - 1) * 0.8));
    const rawDamage = Math.max(4, spec.damage + variance + comboBonus);
    const finalDamage = isCrit ? Math.round(rawDamage * 1.25) : rawDamage;

    defender.hp = Math.max(0, defender.hp - finalDamage);
    defender.hitStunSec = Math.max(defender.hitStunSec, spec.hitStunSec * (isCrit ? 1.25 : 1));
    defender.x = clamp(defender.x + nx * spec.knockback, -BOXING_RING_HALF_BOUND, BOXING_RING_HALF_BOUND);
    defender.z = clamp(defender.z + nz * spec.knockback, -BOXING_RING_HALF_BOUND, BOXING_RING_HALF_BOUND);

    attacker.hitsLanded += 1;
    attacker.damageDealt += finalDamage;
    attacker.roundHitsLanded += 1;
    attacker.roundDamageDealt += finalDamage;

    // Knockdown check
    if (defender.hp <= 0) {
      defender.knockedDown = true;
      defender.guarding = false;
      defender.recoverProgress = 0;
      defender.knockdownsThisRound += 1;
      defender.totalKnockdowns += 1;

      if (defender.knockdownsThisRound >= BOXING_MAX_KNOCKDOWNS_PER_ROUND) {
        this.emitEvent(
          table,
          {
            kind: 'knockdown',
            actorId: attacker.playerId,
            targetId: defender.playerId,
            punch,
            damage: finalDamage,
            critical: isCrit,
            hitStopSec: 0.18,
            impactLocal,
            messageTr: `3. kez yere düştü! Teknik nakavt!`,
          },
          nowMs
        );
        this.finishMatch(table, attacker, 'tko', nowMs);
      } else {
        table.phase = 'knockdown';
        table.knockdownTargetId = defender.playerId;
        table.knockdownCount = 0;
        table.knockdownTickAccumSec = 0;
        this.emitEvent(
          table,
          {
            kind: 'knockdown',
            actorId: attacker.playerId,
            targetId: defender.playerId,
            punch,
            damage: finalDamage,
            critical: isCrit,
            count: 0,
            hitStopSec: 0.18,
            impactLocal,
            messageTr: `${defender.name} yere düştü! Sayım başlıyor...`,
          },
          nowMs
        );
      }
      return { ok: true, affectedPlayerIds: this.activePlayerIds(table) };
    }

    this.emitEvent(
      table,
      {
        kind: 'punch_hit',
        actorId: attacker.playerId,
        targetId: defender.playerId,
        punch,
        damage: finalDamage,
        critical: isCrit,
        hitStopSec: isCrit ? spec.hitStopSec * 1.35 : spec.hitStopSec,
        impactLocal,
        messageTr: isCrit
          ? `Ağır ${spec.labelTr}! -${finalDamage}`
          : `${attacker.name} ${spec.labelTr} vurdu! -${finalDamage}`,
      },
      nowMs
    );

    return { ok: true, affectedPlayerIds: this.activePlayerIds(table) };
  }

  private handleRecover(
    table: BoxingTable,
    fighter: BoxingFighterState,
    nowMs: number
  ): { ok: boolean; error?: string; affectedPlayerIds?: string[] } {
    if (table.phase !== 'knockdown' || table.knockdownTargetId !== fighter.playerId) {
      return { ok: false, error: 'Şu anda kalkma sayımında değilsin.' };
    }
    if (!fighter.knockedDown) return { ok: true, affectedPlayerIds: [] };

    // Harder recovery on repeated knockdowns + slight crypto randomness
    const baseGain = fighter.totalKnockdowns <= 1 ? 19 : fighter.totalKnockdowns === 2 ? 14 : 11;
    const bonus = crypto.randomInt(0, 5);
    fighter.recoverProgress = Math.min(100, fighter.recoverProgress + baseGain + bonus);

    if (fighter.recoverProgress >= 100) {
      const riseHp = fighter.totalKnockdowns <= 1 ? 52 : fighter.totalKnockdowns === 2 ? 42 : 34;
      fighter.hp = riseHp;
      fighter.stamina = Math.max(45, fighter.stamina);
      fighter.knockedDown = false;
      fighter.recoverProgress = 0;
      fighter.invulnerableSec = 1.05;
      fighter.hitStunSec = 0;
      table.phase = 'fighting';
      table.knockdownTargetId = null;
      table.knockdownCount = 0;
      table.knockdownTickAccumSec = 0;

      // Reset corner spacing slightly
      const opp = this.findOpponent(table, fighter.playerId);
      if (opp) {
        const dx = opp.x - fighter.x;
        const dz = opp.z - fighter.z;
        const dist = Math.hypot(dx, dz);
        if (dist < 1.8) {
          const nx = dist > 0.001 ? dx / dist : 1;
          const nz = dist > 0.001 ? dz / dist : 0;
          opp.x = clamp(opp.x + nx * 0.9, -BOXING_RING_HALF_BOUND, BOXING_RING_HALF_BOUND);
          opp.z = clamp(opp.z + nz * 0.9, -BOXING_RING_HALF_BOUND, BOXING_RING_HALF_BOUND);
        }
      }

      this.emitEvent(
        table,
        {
          kind: 'recovered',
          actorId: fighter.playerId,
          messageTr: `${fighter.name} yeniden ayağa kalktı! Dövüş devam ediyor!`,
        },
        nowMs
      );
    }

    return { ok: true, affectedPlayerIds: this.activePlayerIds(table) };
  }

  private getOrCreateBagSession(playerId: string, name?: string): BoxingBagSession {
    let session = this.bagSessions.get(playerId);
    if (!session) {
      session = {
        playerId,
        name: name ?? this.playerNames.get(playerId) ?? 'Misafir',
        hits: 0,
        score: 0,
        combo: 0,
        maxCombo: 0,
        bestScore: 0,
        lastPunch: null,
        lastPower: 0,
        lastHitAtMs: 0,
        lastActionAtMs: 0,
      };
      this.bagSessions.set(playerId, session);
    } else if (name) {
      session.name = name;
    }
    return session;
  }

  private handleBagHit(
    tableId: string,
    playerId: string,
    payload: Record<string, unknown>,
    nowMs: number
  ): { ok: boolean; error?: string; affectedPlayerIds?: string[] } {
    const table = this.getOrCreateTable(tableId);
    const fighter = this.findFighter(table, playerId);
    const session = this.getOrCreateBagSession(playerId, fighter?.name);

    const punch: BoxingPunchType = isPunchType(payload.punch) ? payload.punch : 'jab';
    const spec = BOXING_MOVES[punch];
    const minIntervalMs = Math.max(180, Math.round(spec.cooldownSec * 650));

    if (nowMs - session.lastActionAtMs < minIntervalMs) {
      return { ok: true, affectedPlayerIds: [playerId] };
    }
    session.lastActionAtMs = nowMs;

    const withinCombo = nowMs - session.lastHitAtMs <= BOXING_BAG_COMBO_WINDOW_MS;
    session.combo = withinCombo ? session.combo + 1 : 1;
    session.maxCombo = Math.max(session.maxCombo, session.combo);
    session.hits += 1;

    const multiplier = 1 + Math.min(3, Math.floor((session.combo - 1) / 4) * 0.5);
    const powerRoll = crypto.randomInt(90, 115) / 100;
    const gained = Math.round(spec.bagScore * multiplier * powerRoll);

    session.score = withinCombo ? session.score + gained : gained;
    if (!withinCombo) {
      session.hits = 1;
    }
    session.bestScore = Math.max(session.bestScore, session.score);
    session.lastPunch = punch;
    session.lastPower = Math.round(spec.bagImpulse * powerRoll * 10) / 10;
    session.lastHitAtMs = nowMs;

    const affected = new Set<string>(this.activePlayerIds(table));
    affected.add(playerId);

    this.emitEvent(
      table,
      {
        kind: 'bag_hit',
        actorId: playerId,
        punch,
        damage: gained,
        hitStopSec: spec.hitStopSec * 0.75,
        messageTr: `Kum Torbası: ${spec.labelTr} (+${gained}) ×${session.combo}`,
      },
      nowMs
    );

    return { ok: true, affectedPlayerIds: Array.from(affected) };
  }

  private handleBagReset(
    tableId: string,
    playerId: string
  ): { ok: boolean; error?: string; affectedPlayerIds?: string[] } {
    const session = this.bagSessions.get(playerId);
    if (session) {
      session.hits = 0;
      session.score = 0;
      session.combo = 0;
      session.lastPunch = null;
      session.lastPower = 0;
    }
    const table = this.tables.get(tableId);
    const affected = new Set<string>(table ? this.activePlayerIds(table) : []);
    affected.add(playerId);
    return { ok: true, affectedPlayerIds: Array.from(affected) };
  }

  public tick(dtSec: number, nowMs: number = Date.now()): { tableId: string; playerIds: string[] }[] {
    const dt = clamp(dtSec, 0, 0.25);
    const dirty: { tableId: string; playerIds: string[] }[] = [];

    for (const table of this.tables.values()) {
      let changed = false;

      // Expire disconnected seat after 90s grace period
      for (let i = 0; i < 2; i++) {
        const f = table.fighters[i];
        if (f && !f.connected && f.disconnectedAtMs !== null) {
          if (nowMs - f.disconnectedAtMs >= BOXING_DISCONNECT_GRACE_MS) {
            const name = f.name;
            table.fighters[i] = null;
            const survivor = table.fighters[1 - i];
            if (survivor && (table.phase === 'fighting' || table.phase === 'countdown' || table.phase === 'knockdown' || table.phase === 'round_end')) {
              this.finishMatch(table, survivor, 'forfeit', nowMs);
            } else {
              table.phase = 'waiting';
              table.pausedByDisconnect = false;
              this.emitEvent(
                table,
                {
                  kind: 'player_disconnected',
                  messageTr: `${name} 90 sn içinde dönmediği için koltuk açıldı.`,
                },
                nowMs
              );
            }
            changed = true;
          }
        }
      }

      if (table.pausedByDisconnect) {
        if (changed) dirty.push({ tableId: table.tableId, playerIds: this.activePlayerIds(table) });
        continue;
      }

      // Tick fighter timers & stamina
      for (const f of table.fighters) {
        if (!f) continue;
        if (f.guardBreakSec > 0) f.guardBreakSec = Math.max(0, f.guardBreakSec - dt);
        if (f.dodgingSec > 0) f.dodgingSec = Math.max(0, f.dodgingSec - dt);
        if (f.dodgeIframeSec > 0) f.dodgeIframeSec = Math.max(0, f.dodgeIframeSec - dt);
        if (f.dodgeCooldownSec > 0) f.dodgeCooldownSec = Math.max(0, f.dodgeCooldownSec - dt);
        if (f.hitStunSec > 0) f.hitStunSec = Math.max(0, f.hitStunSec - dt);
        if (f.attackCooldownSec > 0) f.attackCooldownSec = Math.max(0, f.attackCooldownSec - dt);
        if (f.invulnerableSec > 0) f.invulnerableSec = Math.max(0, f.invulnerableSec - dt);

        if (table.phase === 'fighting' && !f.knockedDown) {
          const regen = f.guarding ? BOXING_GUARD_STAMINA_REGEN_PER_SEC : BOXING_STAMINA_REGEN_PER_SEC;
          f.stamina = Math.min(BOXING_MAX_STAMINA, f.stamina + regen * dt);
        }

        if (f.comboCount > 0 && nowMs - f.lastHitLandedAtMs > this.hitComboWindowMs) {
          f.comboCount = 0;
        }
      }

      if (table.phase === 'countdown') {
        const prevWhole = Math.ceil(table.countdownLeftSec);
        table.countdownLeftSec = Math.max(0, table.countdownLeftSec - dt);
        const nextWhole = Math.ceil(table.countdownLeftSec);
        if (nextWhole !== prevWhole) changed = true;

        if (table.countdownLeftSec <= 0) {
          table.phase = 'fighting';
          table.roundTimeLeftSec = BOXING_ROUND_DURATION_SEC;
          this.emitEvent(
            table,
            {
              kind: 'round_start',
              messageTr: `RAUND ${table.round} BAŞLADI!`,
            },
            nowMs
          );
          changed = true;
        }
      } else if (table.phase === 'fighting') {
        const prevWhole = Math.ceil(table.roundTimeLeftSec);
        table.roundTimeLeftSec = Math.max(0, table.roundTimeLeftSec - dt);
        if (Math.ceil(table.roundTimeLeftSec) !== prevWhole) changed = true;

        if (table.roundTimeLeftSec <= 0) {
          this.scoreCurrentRound(table);
          if (table.round >= BOXING_ROUNDS) {
            this.adjudicateDecision(table, nowMs);
          } else {
            table.phase = 'round_end';
            table.restTimeLeftSec = BOXING_REST_DURATION_SEC;
            this.emitEvent(
              table,
              {
                kind: 'round_end',
                messageTr: `Raund ${table.round} sona erdi! Köşelere dönün.`,
              },
              nowMs
            );
          }
          changed = true;
        }
      } else if (table.phase === 'knockdown') {
        table.knockdownTickAccumSec += dt;
        if (table.knockdownTickAccumSec >= 1.0) {
          table.knockdownTickAccumSec -= 1.0;
          table.knockdownCount = Math.min(BOXING_KNOCKDOWN_MAX_COUNT, table.knockdownCount + 1);
          changed = true;

          const target = table.knockdownTargetId
            ? this.findFighter(table, table.knockdownTargetId)
            : null;
          const attacker = target ? this.findOpponent(table, target.playerId) : null;

          if (table.knockdownCount >= BOXING_KNOCKDOWN_MAX_COUNT) {
            this.finishMatch(table, attacker, 'ko', nowMs);
          } else {
            this.emitEvent(
              table,
              {
                kind: 'count_tick',
                targetId: target?.playerId,
                count: table.knockdownCount,
                messageTr: `SAYIM: ${table.knockdownCount}!`,
              },
              nowMs
            );
          }
        }
      } else if (table.phase === 'round_end') {
        const prevWhole = Math.ceil(table.restTimeLeftSec);
        table.restTimeLeftSec = Math.max(0, table.restTimeLeftSec - dt);
        if (Math.ceil(table.restTimeLeftSec) !== prevWhole) changed = true;

        if (table.restTimeLeftSec <= 0) {
          table.round += 1;
          table.roundTimeLeftSec = BOXING_ROUND_DURATION_SEC;
          table.phase = 'fighting';
          for (const f of table.fighters) {
            if (f) this.resetFighterForRound(f, false);
          }
          this.emitEvent(
            table,
            {
              kind: 'round_start',
              messageTr: `RAUND ${table.round} BAŞLADI!`,
            },
            nowMs
          );
          changed = true;
        }
      }

      if (changed) {
        dirty.push({
          tableId: table.tableId,
          playerIds: this.activePlayerIds(table),
        });
      }
    }

    // Decay solo punching bag combos softly when idle
    for (const session of this.bagSessions.values()) {
      if (session.combo > 0 && nowMs - session.lastHitAtMs > BOXING_BAG_COMBO_WINDOW_MS) {
        session.combo = 0;
        session.score = 0;
        session.hits = 0;
        dirty.push({
          tableId: BOXING_DEFAULT_TABLE_ID,
          playerIds: [session.playerId],
        });
      }
    }

    return dirty;
  }

  public getTableSummaries(): GameTableSummary[] {
    const out: GameTableSummary[] = [];
    for (const table of this.tables.values()) {
      const players = table.fighters
        .filter((f): f is BoxingFighterState => f !== null)
        .map((f) => ({
          playerId: f.playerId,
          name: f.name,
          seatIndex: f.seatIndex,
          connected: f.connected,
        }));

      let status: GameTableSummary['status'] = 'waiting';
      if (table.phase === 'finished') status = 'finished';
      else if (table.phase !== 'waiting') status = 'playing';

      out.push({
        tableId: table.tableId,
        gameType: 'boxing',
        label: table.label,
        maxPlayers: table.maxPlayers,
        players,
        status,
      });
    }
    return out;
  }

  public getStateForPlayer(tableId: string, playerId: string): Record<string, unknown> | null {
    const table = this.tables.get(tableId);
    if (!table) return null;

    const myFighter = this.findFighter(table, playerId);
    const bag = this.bagSessions.get(playerId) ?? null;

    const bagLeaderboard = Array.from(this.bagSessions.values())
      .filter((s) => s.bestScore > 0)
      .sort((a, b) => b.bestScore - a.bestScore)
      .slice(0, 5)
      .map((s) => ({
        playerId: s.playerId,
        name: s.name,
        bestScore: s.bestScore,
        maxCombo: s.maxCombo,
      }));

    return {
      tableId: table.tableId,
      label: table.label,
      phase: table.phase,
      round: table.round,
      totalRounds: BOXING_ROUNDS,
      roundTimeLeftSec: Math.ceil(table.roundTimeLeftSec),
      countdownLeftSec: Math.ceil(table.countdownLeftSec),
      restTimeLeftSec: Math.ceil(table.restTimeLeftSec),
      pausedByDisconnect: table.pausedByDisconnect,
      mySeatIndex: myFighter?.seatIndex ?? null,
      myCorner: myFighter?.corner ?? null,
      fighters: table.fighters.map((f) => (f ? { ...f } : null)),
      knockdownTargetId: table.knockdownTargetId,
      knockdownCount: table.knockdownCount,
      scorecards: table.scorecards.map((s) => ({ ...s })),
      winnerId: table.winnerId,
      winnerName: table.winnerName,
      winnerCorner: table.winnerCorner,
      winReason: table.winReason,
      lastEvent: table.lastEvent ? { ...table.lastEvent } : null,
      bagSession: bag ? { ...bag } : null,
      bagLeaderboard,
      serverNowMs: Date.now(),
    };
  }
}

export default BoxingServer;
