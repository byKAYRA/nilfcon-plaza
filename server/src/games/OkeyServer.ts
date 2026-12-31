import crypto from 'node:crypto';
import {
  OKEY101_OPEN_THRESHOLD,
  OKEY101_PAIRS_THRESHOLD,
  OKEY101_PENALTY_POINTS,
  OKEY101_UNOPENED_PENALTY,
  calculateRemainingHandPenalty101,
  canAddTileToMeld101,
  findBestPairsPlan101,
  findBestSeriesPlan101,
  isRealOkeyTile,
  isTileWorkableOnTable101,
  validateMeld101,
  validatePair101,
  type GameTableSummary,
  type MiniGameType,
  type Okey101Color,
  type Okey101RegularColor,
  type Okey101TableMeld,
  type Okey101Tile,
} from '@nilfcon/shared';

export const DISCONNECT_GRACE_MS = 90_000;
export const OKEY101_STARTER_TILES = 22;
export const OKEY101_REGULAR_TILES = 21;

export interface IGameModule {
  gameTypes: MiniGameType[];
  join(
    tableId: string,
    gameType: MiniGameType,
    playerId: string,
    playerName: string,
    preferredSeat?: number
  ): { ok: true; seatIndex: number } | { ok: false; message: string };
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

export type OkeyColor = Okey101Color;
export type OkeyRegularColor = Okey101RegularColor;
export type OkeyTile = Okey101Tile;

export interface OkeyWinResult {
  valid: boolean;
  mode: 'series' | 'pairs' | null;
}

const REGULAR_COLORS: readonly OkeyRegularColor[] = ['red', 'black', 'blue', 'yellow'];
const COLOR_INDEX: Record<OkeyRegularColor, number> = {
  red: 0,
  black: 1,
  blue: 2,
  yellow: 3,
};

function cryptoShuffle<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

/**
 * Generates the authentic 106-tile Turkish 101 Okey deck:
 * 2 x 52 colored tiles (1..13 in red, black, blue, yellow) + 2 fake okeys.
 */
export function createOkeyDeck(): OkeyTile[] {
  const deck: OkeyTile[] = [];
  let seq = 1;
  for (let copy = 0; copy < 2; copy++) {
    for (const color of REGULAR_COLORS) {
      for (let num = 1; num <= 13; num++) {
        deck.push({
          id: `ok_${color}_${num}_${copy}_${seq++}`,
          color,
          number: num,
          isFake: false,
        });
      }
    }
  }
  for (let f = 0; f < 2; f++) {
    deck.push({
      id: `ok_fake_${f}_${seq++}`,
      color: 'fake',
      number: 0,
      isFake: true,
    });
  }
  return deck;
}

/**
 * Pure validator for a complete partition of any valid Turkish Okey hand (14-tile classic or 21-tile 101 Elden finish).
 * Supports pairs (all tiles paired) and exact sets/runs partition (allowing 12-13-1 wrap, disallowing 13-1-2).
 */
export function validateOkeyWin(
  tiles: Array<{ color: OkeyColor; number: number; isFake?: boolean }>,
  okeyColor: OkeyRegularColor,
  okeyNumber: number
): OkeyWinResult {
  if (!Array.isArray(tiles) || tiles.length < 3) {
    return { valid: false, mode: null };
  }

  const counts: number[][] = [
    new Array<number>(14).fill(0),
    new Array<number>(14).fill(0),
    new Array<number>(14).fill(0),
    new Array<number>(14).fill(0),
  ];
  let wildCount = 0;

  for (const tile of tiles) {
    if (tile.isFake || tile.color === 'fake') {
      counts[COLOR_INDEX[okeyColor]][okeyNumber] += 1;
      continue;
    }
    if (tile.number < 1 || tile.number > 13 || !(tile.color in COLOR_INDEX)) {
      return { valid: false, mode: null };
    }
    if (tile.color === okeyColor && tile.number === okeyNumber) {
      wildCount += 1;
    } else {
      counts[COLOR_INDEX[tile.color]][tile.number] += 1;
    }
  }

  // 1) Check full pairs (for even hand sizes, e.g. 14-tile 7 pairs)
  if (tiles.length % 2 === 0) {
    let singles = 0;
    for (let c = 0; c < 4; c++) {
      for (let n = 1; n <= 13; n++) {
        if (counts[c][n] % 2 === 1) singles += 1;
      }
    }
    if (wildCount >= singles) {
      return { valid: true, mode: 'pairs' };
    }
  }

  // 2) Check Sets & Runs partition (Seri Bitirme) with exact memoized DFS
  const memo = new Map<string, boolean>();

  function buildKey(wilds: number): string {
    const parts: string[] = [];
    for (let c = 0; c < 4; c++) {
      for (let n = 1; n <= 13; n++) {
        const v = counts[c][n];
        if (v > 0) parts.push(`${c}:${n}:${v}`);
      }
    }
    return `${parts.join(',')}|${wilds}`;
  }

  function findFirst(): [number, number] | null {
    for (let c = 0; c < 4; c++) {
      for (let n = 1; n <= 13; n++) {
        if (counts[c][n] > 0) return [c, n];
      }
    }
    return null;
  }

  function solve(wilds: number): boolean {
    const first = findFirst();
    if (!first) {
      return wilds === 0 || wilds >= 3;
    }

    const key = buildKey(wilds);
    const cached = memo.get(key);
    if (cached !== undefined) return cached;

    const [c, n] = first;

    // Try all valid Sets (same number `n`, 3 or 4 distinct colors including `c`)
    const otherColors = [0, 1, 2, 3].filter((oc) => oc !== c);
    const colorMasks = [
      [otherColors[0], otherColors[1]],
      [otherColors[0], otherColors[2]],
      [otherColors[1], otherColors[2]],
      [otherColors[0], otherColors[1], otherColors[2]],
    ];

    for (const subset of colorMasks) {
      let neededWilds = 0;
      const usedReal: number[] = [];
      for (const oc of subset) {
        if (counts[oc][n] > 0) {
          usedReal.push(oc);
        } else {
          neededWilds += 1;
        }
      }
      if (neededWilds <= wilds) {
        counts[c][n] -= 1;
        for (const oc of usedReal) counts[oc][n] -= 1;
        const ok = solve(wilds - neededWilds);
        counts[c][n] += 1;
        for (const oc of usedReal) counts[oc][n] += 1;
        if (ok) {
          memo.set(key, true);
          return true;
        }
      }
    }

    // Try all valid straight Runs in color `c` containing `n` (length >= 3, 1..13)
    const minStart = Math.max(1, n - 12);
    const maxStart = Math.min(n, 11);
    for (let start = minStart; start <= maxStart; start++) {
      const minEnd = Math.max(n, start + 2);
      for (let end = minEnd; end <= 13; end++) {
        let neededWilds = 0;
        const usedNums: number[] = [];
        let possible = true;
        for (let k = start; k <= end; k++) {
          if (counts[c][k] > 0) {
            usedNums.push(k);
          } else {
            neededWilds += 1;
            if (neededWilds > wilds) {
              possible = false;
              break;
            }
          }
        }
        if (!possible) break;

        for (const k of usedNums) counts[c][k] -= 1;
        const ok = solve(wilds - neededWilds);
        for (const k of usedNums) counts[c][k] += 1;
        if (ok) {
          memo.set(key, true);
          return true;
        }
      }
    }

    // Try wrap-around Runs ending with 1 (e.g., 12-13-1, 11-12-13-1; 13-1-2 strictly disallowed)
    if (n === 1 || n >= 2) {
      for (let start = 2; start <= 12; start++) {
        if (n !== 1 && n < start) continue;
        let neededWilds = 0;
        const usedNums: number[] = [];
        let possible = true;
        for (let k = start; k <= 13; k++) {
          if (counts[c][k] > 0) {
            usedNums.push(k);
          } else {
            neededWilds += 1;
            if (neededWilds > wilds) {
              possible = false;
              break;
            }
          }
        }
        if (possible) {
          if (counts[c][1] > 0) {
            usedNums.push(1);
          } else {
            neededWilds += 1;
            if (neededWilds > wilds) possible = false;
          }
        }
        if (!possible) continue;

        for (const k of usedNums) counts[c][k] -= 1;
        const ok = solve(wilds - neededWilds);
        for (const k of usedNums) counts[c][k] += 1;
        if (ok) {
          memo.set(key, true);
          return true;
        }
      }
    }

    memo.set(key, false);
    return false;
  }

  if (solve(wildCount)) {
    return { valid: true, mode: 'series' };
  }

  return { valid: false, mode: null };
}

interface OkeySeat {
  seatIndex: number;
  playerId: string;
  name: string;
  connected: boolean;
  disconnectedAtMs: number | null;
  hand: OkeyTile[];
  discardPile: OkeyTile[];
  openedMode: 'none' | 'series' | 'pairs';
  openedPoints: number;
  openedPairsCount: number;
  openedThisTurn: boolean;
  drewDiscardThisTurn: boolean;
  drewDiscardTileId: string | null;
  roundPenalties: number;
  penaltyReasons: string[];
}

interface OkeyTable {
  tableId: string;
  label: string;
  maxPlayers: number;
  status: 'waiting' | 'playing' | 'finished';
  mode: 'multi' | 'practice';
  phase: 'waiting' | 'draw' | 'discard' | 'finished';
  seats: (OkeySeat | null)[];
  hostPlayerId: string | null;
  deck: OkeyTile[];
  indicator: OkeyTile | null;
  okeyDef: { color: OkeyRegularColor; number: number } | null;
  tableMelds: Okey101TableMeld[];
  meldSeq: number;
  turnSeat: number;
  starterSeat: number;
  lastAction: string;
  winnerId: string | null;
  winnerName: string | null;
  winMode: 'series' | 'pairs' | null;
  okeyFinish: boolean;
  eldenFinish: boolean;
  finishTile: OkeyTile | null;
  winningHand: OkeyTile[] | null;
  roundNumber: number;
  // Authentic 101 Okey scoring: lower score wins! Penalties add +101/+202, finishing gives -101/-202/-404.
  scores: Record<string, number>;
  lastRoundDelta: Record<string, number>;
}

export class OkeyServer implements IGameModule {
  public readonly gameTypes: MiniGameType[] = ['okey'];
  private readonly tables = new Map<string, OkeyTable>();

  constructor() {
    this.createTable('okey-1', '101 Okey Masası 1', 4);
    this.createTable('okey-2', '101 Okey Masası 2', 4);
  }

  private createTable(tableId: string, label?: string, maxPlayers = 4): OkeyTable {
    const table: OkeyTable = {
      tableId,
      label: label ?? (tableId.startsWith('okey-practice') ? '101 Okey Pratiği' : `101 Okey Masası (${tableId})`),
      maxPlayers,
      status: 'waiting',
      mode: 'multi',
      phase: 'waiting',
      seats: new Array<OkeySeat | null>(maxPlayers).fill(null),
      hostPlayerId: null,
      deck: [],
      indicator: null,
      okeyDef: null,
      tableMelds: [],
      meldSeq: 1,
      turnSeat: 0,
      starterSeat: 0,
      lastAction: '101 Okey — Oyuncular bekleniyor...',
      winnerId: null,
      winnerName: null,
      winMode: null,
      okeyFinish: false,
      eldenFinish: false,
      finishTile: null,
      winningHand: null,
      roundNumber: 0,
      scores: {},
      lastRoundDelta: {},
    };
    this.tables.set(tableId, table);
    return table;
  }

  private getOrCreateTable(tableId: string): OkeyTable {
    return this.tables.get(tableId) ?? this.createTable(tableId);
  }

  private occupiedSeats(table: OkeyTable): OkeySeat[] {
    return table.seats.filter((s): s is OkeySeat => s !== null).sort((a, b) => a.seatIndex - b.seatIndex);
  }

  private findSeatByPlayer(table: OkeyTable, playerId: string): OkeySeat | null {
    return table.seats.find((s) => s?.playerId === playerId) ?? null;
  }

  private nextOccupiedSeat(table: OkeyTable, fromSeat: number): number {
    for (let offset = 1; offset <= table.maxPlayers; offset++) {
      const idx = (fromSeat + offset) % table.maxPlayers;
      if (table.seats[idx] !== null) return idx;
    }
    return fromSeat;
  }

  private prevOccupiedSeat(table: OkeyTable, fromSeat: number): number {
    for (let offset = 1; offset <= table.maxPlayers; offset++) {
      const idx = (fromSeat - offset + table.maxPlayers) % table.maxPlayers;
      if (table.seats[idx] !== null) return idx;
    }
    return fromSeat;
  }

  private allPlayerIds(table: OkeyTable): string[] {
    return this.occupiedSeats(table).map((s) => s.playerId);
  }

  private applyPenalty(table: OkeyTable, seat: OkeySeat, amount: number, reason: string): void {
    seat.roundPenalties += amount;
    seat.penaltyReasons.push(`${reason} (+${amount})`);
    table.scores[seat.playerId] = (table.scores[seat.playerId] ?? 0) + amount;
  }

  join(
    tableId: string,
    _gameType: MiniGameType,
    playerId: string,
    playerName: string,
    preferredSeat?: number
  ): { ok: true; seatIndex: number } | { ok: false; message: string } {
    const table = this.getOrCreateTable(tableId);

    const existing = this.findSeatByPlayer(table, playerId);
    if (existing) {
      existing.name = playerName;
      existing.connected = true;
      existing.disconnectedAtMs = null;
      return { ok: true, seatIndex: existing.seatIndex };
    }

    if (table.status === 'playing') {
      return { ok: false, message: 'Bu masada 101 Okey devam ediyor. Yeni eli bekleyin.' };
    }

    let chosenSeat: number | null = null;
    if (
      typeof preferredSeat === 'number' &&
      preferredSeat >= 0 &&
      preferredSeat < table.maxPlayers &&
      table.seats[preferredSeat] === null
    ) {
      chosenSeat = preferredSeat;
    } else {
      const idx = table.seats.findIndex((s) => s === null);
      if (idx !== -1) chosenSeat = idx;
    }

    if (chosenSeat === null) {
      return { ok: false, message: 'Bu 101 okey masası tamamen dolu.' };
    }

    table.seats[chosenSeat] = {
      seatIndex: chosenSeat,
      playerId,
      name: playerName,
      connected: true,
      disconnectedAtMs: null,
      hand: [],
      discardPile: [],
      openedMode: 'none',
      openedPoints: 0,
      openedPairsCount: 0,
      openedThisTurn: false,
      drewDiscardThisTurn: false,
      drewDiscardTileId: null,
      roundPenalties: 0,
      penaltyReasons: [],
    };
    if (!table.hostPlayerId) {
      table.hostPlayerId = playerId;
    }
    if (!(playerId in table.scores)) {
      table.scores[playerId] = 0;
    }
    table.lastAction = `${playerName} 101 Okey masasına oturdu (Koltuk ${chosenSeat + 1}).`;
    return { ok: true, seatIndex: chosenSeat };
  }

  leave(tableId: string, playerId: string): { ok: boolean } {
    const table = this.tables.get(tableId);
    if (!table) return { ok: false };
    const seat = this.findSeatByPlayer(table, playerId);
    if (!seat) return { ok: false };

    table.seats[seat.seatIndex] = null;
    const remaining = this.occupiedSeats(table);

    if (table.hostPlayerId === playerId) {
      table.hostPlayerId = remaining[0]?.playerId ?? null;
    }

    if (remaining.length === 0) {
      this.resetTableToWaiting(table, 'Masa boş, oyuncular bekleniyor.');
      return { ok: true };
    }

    if (table.status === 'playing' && remaining.length < 2 && table.mode === 'multi') {
      this.resetTableToWaiting(table, `${seat.name} masadan ayrıldı. Arkadaşını bekle.`);
    } else {
      table.lastAction = `${seat.name} masadan kalktı.`;
      if (table.turnSeat === seat.seatIndex && table.status === 'playing') {
        table.turnSeat = this.nextOccupiedSeat(table, seat.seatIndex);
        table.phase = 'draw';
      }
    }
    return { ok: true };
  }

  disconnect(playerId: string): { tableId: string; playerIds: string[] }[] {
    const now = Date.now();
    const affected: { tableId: string; playerIds: string[] }[] = [];
    for (const table of this.tables.values()) {
      const seat = this.findSeatByPlayer(table, playerId);
      if (!seat) continue;
      seat.connected = false;
      seat.disconnectedAtMs = now;
      table.lastAction = `${seat.name} bağlantısı koptu — koltuğu 90 sn rezerve.`;
      affected.push({ tableId: table.tableId, playerIds: this.allPlayerIds(table) });
    }
    return affected;
  }

  reconnect(playerId: string): { tableId: string; playerIds: string[] }[] {
    const affected: { tableId: string; playerIds: string[] }[] = [];
    for (const table of this.tables.values()) {
      const seat = this.findSeatByPlayer(table, playerId);
      if (!seat) continue;
      seat.connected = true;
      seat.disconnectedAtMs = null;
      table.lastAction = `${seat.name} masaya geri döndü!`;
      affected.push({ tableId: table.tableId, playerIds: this.allPlayerIds(table) });
    }
    return affected;
  }

  tick(_dtSec: number, nowMs: number): { tableId: string; playerIds: string[] }[] {
    const affected: { tableId: string; playerIds: string[] }[] = [];
    for (const table of this.tables.values()) {
      let changed = false;
      for (const seat of this.occupiedSeats(table)) {
        if (!seat.connected && seat.disconnectedAtMs !== null && nowMs - seat.disconnectedAtMs >= DISCONNECT_GRACE_MS) {
          this.leave(table.tableId, seat.playerId);
          changed = true;
        }
      }
      if (changed) {
        affected.push({ tableId: table.tableId, playerIds: this.allPlayerIds(table) });
      }
    }
    return affected;
  }

  private resetTableToWaiting(table: OkeyTable, message: string): void {
    table.status = 'waiting';
    table.phase = 'waiting';
    table.mode = 'multi';
    table.deck = [];
    table.indicator = null;
    table.okeyDef = null;
    table.tableMelds = [];
    table.winnerId = null;
    table.winnerName = null;
    table.winMode = null;
    table.okeyFinish = false;
    table.eldenFinish = false;
    table.finishTile = null;
    table.winningHand = null;
    table.lastAction = message;
    for (const seat of this.occupiedSeats(table)) {
      seat.hand = [];
      seat.discardPile = [];
      seat.openedMode = 'none';
      seat.openedPoints = 0;
      seat.openedPairsCount = 0;
      seat.openedThisTurn = false;
      seat.drewDiscardThisTurn = false;
      seat.drewDiscardTileId = null;
      seat.roundPenalties = 0;
      seat.penaltyReasons = [];
    }
  }

  private dealRound(table: OkeyTable, mode: 'multi' | 'practice'): void {
    const players = this.occupiedSeats(table);
    const shuffled = cryptoShuffle(createOkeyDeck());

    // Pick first non-fake tile as indicator (Gösterge)
    const indIdx = shuffled.findIndex((t) => !t.isFake && t.color !== 'fake');
    const indicator = shuffled.splice(indIdx >= 0 ? indIdx : 0, 1)[0];
    const okeyColor = indicator.color as OkeyRegularColor;
    const okeyNumber = (indicator.number % 13) + 1;

    for (const seat of players) {
      seat.hand = [];
      seat.discardPile = [];
      seat.openedMode = 'none';
      seat.openedPoints = 0;
      seat.openedPairsCount = 0;
      seat.openedThisTurn = false;
      seat.drewDiscardThisTurn = false;
      seat.drewDiscardTileId = null;
      seat.roundPenalties = 0;
      seat.penaltyReasons = [];
    }

    const starterSeat = table.seats[0] !== null ? 0 : players[0].seatIndex;

    // Authentic 101 Okey dealing: 22 tiles to starter, 21 tiles to all other players!
    for (const seat of players) {
      const count = seat.seatIndex === starterSeat ? OKEY101_STARTER_TILES : OKEY101_REGULAR_TILES;
      seat.hand = shuffled.splice(0, count);
    }

    table.deck = shuffled;
    table.indicator = indicator;
    table.okeyDef = { color: okeyColor, number: okeyNumber };
    table.tableMelds = [];
    table.meldSeq = 1;
    table.starterSeat = starterSeat;
    table.turnSeat = starterSeat;
    table.mode = mode;
    table.status = 'playing';
    table.phase = 'discard';
    table.winnerId = null;
    table.winnerName = null;
    table.winMode = null;
    table.okeyFinish = false;
    table.eldenFinish = false;
    table.finishTile = null;
    table.winningHand = null;
    table.lastRoundDelta = {};
    table.roundNumber += 1;

    const starter = table.seats[starterSeat];
    table.lastAction =
      mode === 'practice'
        ? `101 Okey Pratiği (22 taş)! Gösterge ${this.formatTileLabel(indicator)} · Okey: ${this.formatOkeyDef(okeyColor, okeyNumber)}.`
        : `101 Okey ${table.roundNumber}. el başladı! ${starter?.name ?? 'İlk oyuncu'} 22 taşla başlıyor (Okey: ${this.formatOkeyDef(okeyColor, okeyNumber)}).`;
  }

  private formatOkeyDef(color: OkeyRegularColor, number: number): string {
    const colors: Record<OkeyRegularColor, string> = {
      red: 'Kırmızı',
      black: 'Siyah',
      blue: 'Mavi',
      yellow: 'Sarı',
    };
    return `${colors[color]} ${number}`;
  }

  private formatTileLabel(tile: OkeyTile): string {
    if (tile.isFake || tile.color === 'fake') return 'Sahte Okey';
    const colors: Record<OkeyRegularColor, string> = {
      red: 'Kırmızı',
      black: 'Siyah',
      blue: 'Mavi',
      yellow: 'Sarı',
    };
    return `${colors[tile.color]} ${tile.number}`;
  }

  private finishRoundWithWinner(
    table: OkeyTable,
    winner: OkeySeat,
    winMode: 'series' | 'pairs',
    finishTile: OkeyTile | null,
    isOkeyFinish: boolean,
    isEldenFinish: boolean
  ): void {
    const okeyDef = table.okeyDef;
    table.status = 'finished';
    table.phase = 'finished';
    table.winnerId = winner.playerId;
    table.winnerName = winner.name;
    table.winMode = winMode;
    table.okeyFinish = isOkeyFinish;
    table.eldenFinish = isEldenFinish;
    table.finishTile = finishTile;
    table.winningHand = [];

    const delta: Record<string, number> = {};

    // Authentic 101 Okey End-of-Round Scoring & Penalties:
    // Normal finish: -101 | Okey / Pairs / Elden finish: -202 | Elden + Okey finish: -404
    let winnerBonus = -OKEY101_PENALTY_POINTS;
    if (isEldenFinish && isOkeyFinish) {
      winnerBonus = -404;
    } else if (isOkeyFinish || isEldenFinish || winMode === 'pairs') {
      winnerBonus = -202;
    }
    const opponentMultiplier = isOkeyFinish || isEldenFinish || winMode === 'pairs' ? 2 : 1;

    table.scores[winner.playerId] = (table.scores[winner.playerId] ?? 0) + winnerBonus;
    delta[winner.playerId] = winnerBonus + winner.roundPenalties;

    for (const seat of this.occupiedSeats(table)) {
      if (seat.playerId === winner.playerId) continue;
      let endPenalty: number;
      if (seat.openedMode === 'none') {
        // Did not open hand -> +202 (or +404 on 2x finish!)
        endPenalty = OKEY101_UNOPENED_PENALTY * opponentMultiplier;
      } else {
        // Opened hand -> sum of remaining tiles (+101 per unplayed real Okey!), x2 if opened with pairs, x2 on 2x finish
        endPenalty = calculateRemainingHandPenalty101(
          seat.hand,
          okeyDef,
          seat.openedMode === 'pairs',
          opponentMultiplier
        );
      }
      table.scores[seat.playerId] = (table.scores[seat.playerId] ?? 0) + endPenalty;
      delta[seat.playerId] = endPenalty + seat.roundPenalties;
    }

    table.lastRoundDelta = delta;

    const tags: string[] = [];
    if (isEldenFinish) tags.push('ELDEN');
    if (isOkeyFinish) tags.push('OKEYLE');
    if (winMode === 'pairs') tags.push('ÇİFT');
    const tagText = tags.length > 0 ? `${tags.join(' + ')} ` : '';
    table.lastAction = `${winner.name} ${tagText}BİTİRDİ! (${winnerBonus} puan${opponentMultiplier === 2 ? ' · Rakipler 2× Ceza' : ''})`;
  }

  private finishRoundDeckExhausted(table: OkeyTable): void {
    const okeyDef = table.okeyDef;
    table.status = 'finished';
    table.phase = 'finished';
    table.winnerId = null;
    table.winnerName = null;
    table.winMode = null;
    table.okeyFinish = false;
    table.eldenFinish = false;
    const delta: Record<string, number> = {};

    for (const seat of this.occupiedSeats(table)) {
      const pen =
        seat.openedMode === 'none'
          ? OKEY101_UNOPENED_PENALTY
          : calculateRemainingHandPenalty101(seat.hand, okeyDef, seat.openedMode === 'pairs', 1);
      table.scores[seat.playerId] = (table.scores[seat.playerId] ?? 0) + pen;
      delta[seat.playerId] = pen + seat.roundPenalties;
    }
    table.lastRoundDelta = delta;
    table.lastAction = 'Ortada taş kalmadı — elde kalan taşlar ceza puanı olarak yazıldı!';
  }

  action(
    tableId: string,
    playerId: string,
    payload: Record<string, unknown>
  ): { ok: boolean; error?: string; notifyPlayers?: string[] } {
    const table = this.tables.get(tableId);
    if (!table) return { ok: false, error: 'Masa bulunamadı.' };

    const seat = this.findSeatByPlayer(table, playerId);
    if (!seat) return { ok: false, error: 'Bu masada oturmuyorsun.' };

    const act = String(payload.type ?? payload.action ?? '');

    if (act === 'start' || act === 'start_practice' || act === 'rematch') {
      const players = this.occupiedSeats(table);
      const requestedPractice = act === 'start_practice' || payload.mode === 'practice';

      if (table.status === 'playing') {
        return { ok: false, error: 'Devam eden el bitmeden yeni el başlatılamaz.' };
      }

      if (requestedPractice) {
        this.dealRound(table, 'practice');
        return { ok: true, notifyPlayers: this.allPlayerIds(table) };
      }

      if (players.length < 2) {
        return {
          ok: false,
          error: '101 Okey için en az 2 gerçek oyuncu gerekli. Tek başına denemek için Pratik seç.',
        };
      }
      this.dealRound(table, 'multi');
      return { ok: true, notifyPlayers: this.allPlayerIds(table) };
    }

    if (act === 'reset') {
      if (table.status === 'playing' && table.hostPlayerId !== playerId) {
        return { ok: false, error: 'Devam eden masayı yalnızca masa kurucusu sıfırlayabilir.' };
      }
      this.resetTableToWaiting(table, 'Masa sıfırlandı.');
      return { ok: true, notifyPlayers: this.allPlayerIds(table) };
    }

    if (table.status !== 'playing' || !table.okeyDef) {
      return { ok: false, error: 'Oyun henüz başlamadı.' };
    }

    if (table.turnSeat !== seat.seatIndex) {
      return { ok: false, error: 'Sıra sende değil.' };
    }

    // ─── DRAW FROM CENTER DECK ─────────────────────────────────────────────
    if (act === 'draw_deck') {
      if (table.phase !== 'draw') {
        return { ok: false, error: 'Önce elinden bir taş atmalısın.' };
      }
      if (table.deck.length === 0) {
        this.finishRoundDeckExhausted(table);
        return { ok: true, notifyPlayers: this.allPlayerIds(table) };
      }
      const tile = table.deck.pop()!;
      seat.hand.push(tile);
      seat.drewDiscardThisTurn = false;
      seat.drewDiscardTileId = null;
      seat.openedThisTurn = false;
      table.phase = 'discard';
      table.lastAction = `${seat.name} ortadan taş çekti.`;
      return { ok: true, notifyPlayers: this.allPlayerIds(table) };
    }

    // ─── DRAW FROM PREVIOUS PLAYER'S DISCARD (101 OKEY RULE) ───────────────
    if (act === 'draw_discard') {
      if (table.phase !== 'draw') {
        return { ok: false, error: 'Önce elinden bir taş atmalısın.' };
      }
      const prevIdx =
        table.mode === 'practice'
          ? seat.seatIndex
          : this.prevOccupiedSeat(table, seat.seatIndex);
      const prevSeat = table.seats[prevIdx];
      if (!prevSeat || prevSeat.discardPile.length === 0) {
        return { ok: false, error: 'Soldan alınabilecek atılmış taş yok.' };
      }
      const tile = prevSeat.discardPile.pop()!;
      seat.hand.push(tile);
      seat.drewDiscardThisTurn = true;
      seat.drewDiscardTileId = tile.id;
      seat.openedThisTurn = false;
      table.phase = 'discard';
      table.lastAction = `${seat.name} yandan ${this.formatTileLabel(tile)} aldı${seat.openedMode === 'none' ? ' (bu tur 101 açmalı!)' : ''}.`;
      return { ok: true, notifyPlayers: this.allPlayerIds(table) };
    }

    // ─── OPEN / LAY SERIES MELDS (>= 101 POINTS FIRST TIME) ────────────────
    if (act === 'open_series') {
      if (table.phase !== 'discard') {
        return { ok: false, error: 'Per açmak için önce taş çekmelisin.' };
      }
      if (seat.openedMode === 'pairs') {
        return { ok: false, error: 'Çift açtığın için bu elde seri per indiremezsin.' };
      }

      const requestedMeldIds = Array.isArray(payload.melds)
        ? (payload.melds as string[][])
        : null;

      let meldsToLay: Array<{ kind: 'run' | 'set'; tiles: OkeyTile[]; points: number }> = [];
      let totalPoints = 0;

      if (requestedMeldIds && requestedMeldIds.length > 0) {
        const handMap = new Map(seat.hand.map((t) => [t.id, t]));
        const usedIds = new Set<string>();
        for (const group of requestedMeldIds) {
          if (!Array.isArray(group) || group.length < 3) {
            return { ok: false, error: 'Her per en az 3 taştan oluşmalıdır.' };
          }
          const tiles: OkeyTile[] = [];
          for (const id of group) {
            const sid = String(id);
            if (usedIds.has(sid)) {
              return { ok: false, error: 'Aynı taş birden fazla perde kullanılamaz.' };
            }
            const found = handMap.get(sid);
            if (!found) {
              return { ok: false, error: 'Seçilen taş elinde bulunamadı.' };
            }
            usedIds.add(sid);
            tiles.push(found);
          }
          const v = validateMeld101(tiles, table.okeyDef);
          if (!v.valid || !v.kind) {
            return { ok: false, error: 'Geçersiz seri veya set per seçildi.' };
          }
          meldsToLay.push({ kind: v.kind, tiles: v.orderedTiles, points: v.points });
          totalPoints += v.points;
        }
      } else {
        // Auto-select optimal valid disjoint melds (leaving at least 1 tile to discard!)
        const bestPlan = findBestSeriesPlan101(seat.hand, table.okeyDef);
        if (bestPlan.melds.length === 0) {
          return { ok: false, error: 'Elinde masaya indirilebilecek geçerli bir seri/set per yok.' };
        }
        // If melds would consume ALL tiles in hand, keep the lowest-scoring tile aside OR check discardable spare
        if (bestPlan.leftovers.length === 0) {
          // Try excluding each tile once to find highest-scoring melds leaving 1 tile to discard
          let bestWithDiscard = { melds: [] as typeof bestPlan.melds, totalPoints: 0 };
          for (let skip = 0; skip < seat.hand.length; skip++) {
            const sub = seat.hand.filter((_, idx) => idx !== skip);
            const plan = findBestSeriesPlan101(sub, table.okeyDef);
            if (plan.totalPoints > bestWithDiscard.totalPoints) {
              bestWithDiscard = { melds: plan.melds, totalPoints: plan.totalPoints };
            }
          }
          meldsToLay = bestWithDiscard.melds;
          totalPoints = bestWithDiscard.totalPoints;
        } else {
          meldsToLay = bestPlan.melds;
          totalPoints = bestPlan.totalPoints;
        }
      }

      const tilesUsedCount = meldsToLay.reduce((acc, m) => acc + m.tiles.length, 0);
      if (tilesUsedCount === 0) {
        return { ok: false, error: 'Açılacak geçerli per bulunamadı.' };
      }
      if (seat.hand.length - tilesUsedCount < 1) {
        return { ok: false, error: 'Yere atmak için elinde en az 1 taş kalmalıdır.' };
      }

      if (seat.openedMode === 'none' && totalPoints < OKEY101_OPEN_THRESHOLD) {
        return {
          ok: false,
          error: `101 açmak için en az ${OKEY101_OPEN_THRESHOLD} puanlık per gerekli! (Elindeki geçerli toplam: ${totalPoints} puan)`,
        };
      }

      const removeIds = new Set<string>();
      for (const m of meldsToLay) {
        for (const t of m.tiles) removeIds.add(t.id);
        table.tableMelds.push({
          id: `meld_${table.meldSeq++}`,
          ownerSeat: seat.seatIndex,
          ownerName: seat.name,
          kind: m.kind,
          tiles: m.tiles,
          points: m.points,
        });
      }
      seat.hand = seat.hand.filter((t) => !removeIds.has(t.id));

      const wasUnopened = seat.openedMode === 'none';
      if (wasUnopened) {
        seat.openedMode = 'series';
        seat.openedThisTurn = true;
      }
      seat.openedPoints += totalPoints;

      table.lastAction = wasUnopened
        ? `${seat.name} ${totalPoints} puanla 101 AÇTI! (${meldsToLay.length} per)`
        : `${seat.name} masaya +${totalPoints} puanlık yeni per indirdi!`;
      return { ok: true, notifyPlayers: this.allPlayerIds(table) };
    }

    // ─── OPEN / LAY PAIRS (>= 5 PAIRS FIRST TIME) ──────────────────────────
    if (act === 'open_pairs') {
      if (table.phase !== 'discard') {
        return { ok: false, error: 'Çift açmak için önce taş çekmelisin.' };
      }
      if (seat.openedMode === 'series') {
        return { ok: false, error: 'Seri açtığın için çift açamazsın.' };
      }

      const requestedPairs = Array.isArray(payload.pairs)
        ? (payload.pairs as string[][])
        : null;

      let pairsToLay: Array<{ tiles: [OkeyTile, OkeyTile]; points: number }> = [];

      if (requestedPairs && requestedPairs.length > 0) {
        const handMap = new Map(seat.hand.map((t) => [t.id, t]));
        const usedIds = new Set<string>();
        for (const pair of requestedPairs) {
          if (!Array.isArray(pair) || pair.length !== 2) {
            return { ok: false, error: 'Her çift 2 taştan oluşmalıdır.' };
          }
          const t0 = handMap.get(String(pair[0]));
          const t1 = handMap.get(String(pair[1]));
          if (!t0 || !t1 || usedIds.has(t0.id) || usedIds.has(t1.id)) {
            return { ok: false, error: 'Geçersiz çift taşı seçildi.' };
          }
          const v = validatePair101([t0, t1], table.okeyDef);
          if (!v.valid) {
            return { ok: false, error: 'Seçilen taşlar geçerli çift oluşturmuyor.' };
          }
          usedIds.add(t0.id);
          usedIds.add(t1.id);
          pairsToLay.push({ tiles: [t0, t1], points: v.points });
        }
      } else {
        const plan = findBestPairsPlan101(seat.hand, table.okeyDef);
        pairsToLay = [...plan.pairs];
        if (seat.hand.length - pairsToLay.length * 2 < 1 && pairsToLay.length > 0) {
          pairsToLay.pop();
        }
      }

      if (pairsToLay.length === 0) {
        return { ok: false, error: 'Elinde indirilebilecek çift bulunamadı.' };
      }
      if (seat.hand.length - pairsToLay.length * 2 < 1) {
        return { ok: false, error: 'Yere atmak için elinde en az 1 taş kalmalıdır.' };
      }
      if (seat.openedMode === 'none' && pairsToLay.length < OKEY101_PAIRS_THRESHOLD) {
        return {
          ok: false,
          error: `Çift açmak için en az ${OKEY101_PAIRS_THRESHOLD} çift gerekli! (Mevcut: ${pairsToLay.length} çift)`,
        };
      }

      const removeIds = new Set<string>();
      for (const p of pairsToLay) {
        removeIds.add(p.tiles[0].id);
        removeIds.add(p.tiles[1].id);
        table.tableMelds.push({
          id: `meld_${table.meldSeq++}`,
          ownerSeat: seat.seatIndex,
          ownerName: seat.name,
          kind: 'pair',
          tiles: [...p.tiles],
          points: p.points,
        });
      }
      seat.hand = seat.hand.filter((t) => !removeIds.has(t.id));
      const wasUnopened = seat.openedMode === 'none';
      if (wasUnopened) {
        seat.openedMode = 'pairs';
        seat.openedThisTurn = true;
      }
      seat.openedPairsCount += pairsToLay.length;

      table.lastAction = wasUnopened
        ? `${seat.name} ${pairsToLay.length} ÇİFTLE EL AÇTI! (Kalan taş cezası 2×)`
        : `${seat.name} masaya +${pairsToLay.length} çift daha ekledi!`;
      return { ok: true, notifyPlayers: this.allPlayerIds(table) };
    }

    // ─── LAY OFF WORKABLE TILE ONTO OPENED TABLE MELD (İŞLEK TAŞ / OKEY ÇALMA) ─
    if (act === 'layoff') {
      if (table.phase !== 'discard') {
        return { ok: false, error: 'İşlek taş işlemek için önce taş çekmelisin.' };
      }
      if (seat.openedMode === 'none') {
        return { ok: false, error: 'Masaya taş işlemek için önce 101 açmalısın!' };
      }
      if (seat.openedMode === 'pairs') {
        return { ok: false, error: 'Çift açan oyuncu seri perlere işlek taş ekleyemez.' };
      }
      const tileId = String(payload.tileId ?? '');
      const tileIdx = seat.hand.findIndex((t) => t.id === tileId);
      if (tileIdx === -1) {
        return { ok: false, error: 'İşlemek istediğin taş elinde bulunamadı.' };
      }
      if (seat.hand.length <= 1) {
        return { ok: false, error: 'Son taşını işleyemezsin, yere atarak bitirmelisin!' };
      }
      const tile = seat.hand[tileIdx];
      const targetMeldId = payload.meldId ? String(payload.meldId) : null;

      let chosenMeld: Okey101TableMeld | null = null;
      let layoffRes: ReturnType<typeof canAddTileToMeld101> | null = null;

      if (targetMeldId) {
        const m = table.tableMelds.find((x) => x.id === targetMeldId);
        if (!m) return { ok: false, error: 'Hedef per masada bulunamadı.' };
        const res = canAddTileToMeld101(m, tile, table.okeyDef);
        if (!res.valid) {
          return { ok: false, error: `${this.formatTileLabel(tile)} bu pere işlenemez.` };
        }
        chosenMeld = m;
        layoffRes = res;
      } else {
        for (const m of table.tableMelds) {
          const res = canAddTileToMeld101(m, tile, table.okeyDef);
          if (res.valid) {
            chosenMeld = m;
            layoffRes = res;
            break;
          }
        }
      }

      if (!chosenMeld || !layoffRes || !layoffRes.valid) {
        return {
          ok: false,
          error: `${this.formatTileLabel(tile)} masadaki açık perlerden hiçbirine işlenemiyor.`,
        };
      }

      seat.hand.splice(tileIdx, 1);
      chosenMeld.tiles = layoffRes.updatedTiles;
      chosenMeld.points = layoffRes.points;

      if (layoffRes.stolenOkey) {
        seat.hand.push(layoffRes.stolenOkey);
        table.lastAction = `${seat.name}, ${this.formatTileLabel(tile)} işleyerek masadan OKEY ÇALDI!`;
      } else {
        table.lastAction = `${seat.name}, ${this.formatTileLabel(tile)} taşını masaya işledi.`;
      }
      return { ok: true, notifyPlayers: this.allPlayerIds(table) };
    }

    // ─── DISCARD TILE (WITH FULL 101 OKEY PENALTIES & AUTO-FINISH!) ────────
    if (act === 'discard') {
      if (table.phase !== 'discard') {
        return { ok: false, error: 'Önce ortadan veya yandan bir taş çekmelisin.' };
      }
      const tileId = String(payload.tileId ?? '');
      const idx = seat.hand.findIndex((t) => t.id === tileId);
      if (idx === -1) {
        return { ok: false, error: 'Seçilen taş elinde bulunamadı.' };
      }

      const [thrown] = seat.hand.splice(idx, 1);
      seat.discardPile.push(thrown);

      const isOkeyThrown = isRealOkeyTile(thrown, table.okeyDef);

      // 1) If player emptied their hand (0 tiles left) and has opened -> Official 101 Okey Finish!
      if (seat.hand.length === 0 && seat.openedMode !== 'none') {
        this.finishRoundWithWinner(
          table,
          seat,
          seat.openedMode === 'pairs' ? 'pairs' : 'series',
          thrown,
          isOkeyThrown,
          seat.openedThisTurn
        );
        return { ok: true, notifyPlayers: this.allPlayerIds(table) };
      }

      // 2) Authentic 101 Okey Penalties on Discard!
      const turnPenalties: string[] = [];

      // 2a) Drew from left discard pile while unopened and failed to open this turn (+101 penalty!)
      if (seat.drewDiscardThisTurn && seat.openedMode === 'none') {
        this.applyPenalty(table, seat, OKEY101_PENALTY_POINTS, 'Yandan alıp el açmama');
        turnPenalties.push('Yandan alıp açmadı (+101 CEZA!)');
      } else if (
        seat.drewDiscardThisTurn &&
        seat.drewDiscardTileId === thrown.id &&
        !seat.openedThisTurn
      ) {
        this.applyPenalty(table, seat, OKEY101_PENALTY_POINTS, 'Yandan aldığı taşı kullanmadan attı');
        turnPenalties.push('Aldığı taşı kullanmadan attı (+101 CEZA!)');
      }

      // 2b) Discarded real Okey without finishing (+101 penalty!)
      if (isOkeyThrown) {
        this.applyPenalty(table, seat, OKEY101_PENALTY_POINTS, 'Yere Okey atma');
        turnPenalties.push('Yere OKEY attı (+101 CEZA!)');
      } else if (isTileWorkableOnTable101(thrown, table.tableMelds, table.okeyDef)) {
        // 2c) Discarded an işlek (workable) tile that fits an opened meld on the table (+101 penalty!)
        this.applyPenalty(table, seat, OKEY101_PENALTY_POINTS, `İşlek taş (${this.formatTileLabel(thrown)}) atma`);
        turnPenalties.push(`İşlek taş attı (+101 CEZA!)`);
      }

      seat.drewDiscardThisTurn = false;
      seat.drewDiscardTileId = null;
      seat.openedThisTurn = false;

      const penaltySuffix = turnPenalties.length > 0 ? ` · ⚠️ ${turnPenalties.join(' ')}` : '';
      if (table.mode === 'practice') {
        table.phase = 'draw';
        table.lastAction = `Atıldı: ${this.formatTileLabel(thrown)}${penaltySuffix}`;
      } else {
        table.turnSeat = this.nextOccupiedSeat(table, seat.seatIndex);
        table.phase = 'draw';
        const nextName = table.seats[table.turnSeat]?.name ?? 'Sıradaki oyuncu';
        table.lastAction = `${seat.name}, ${this.formatTileLabel(thrown)} attı${penaltySuffix}. Sıra ${nextName}.`;
      }
      return { ok: true, notifyPlayers: this.allPlayerIds(table) };
    }

    // ─── SMART 1-CLICK FINISH (SUPPORTS ELDEN BİTİRME & ALREADY-OPENED FINISH) ─
    if (act === 'finish') {
      if (table.phase !== 'discard') {
        return { ok: false, error: 'Bitirmek için önce taş çekmelisin.' };
      }

      const discardTileId = payload.tileId ? String(payload.tileId) : null;
      let finishTileIdx = -1;
      if (discardTileId) {
        finishTileIdx = seat.hand.findIndex((t) => t.id === discardTileId);
        if (finishTileIdx === -1) {
          return { ok: false, error: 'Bitirme taşı elinde bulunamadı.' };
        }
      } else if (seat.hand.length === 1) {
        finishTileIdx = 0;
      } else {
        return { ok: false, error: 'Bitirmek için yere atacağın son taşı seç.' };
      }

      const finishTile = seat.hand[finishTileIdx];
      const remaining = seat.hand.filter((_, i) => i !== finishTileIdx);
      const isOkeyFinish = isRealOkeyTile(finishTile, table.okeyDef);

      // Case A: Already opened and throwing the final single tile!
      if (remaining.length === 0) {
        if (seat.openedMode === 'none') {
          return { ok: false, error: 'Önce elini açmalısın!' };
        }
        seat.hand = [];
        seat.discardPile.push(finishTile);
        this.finishRoundWithWinner(
          table,
          seat,
          seat.openedMode === 'pairs' ? 'pairs' : 'series',
          finishTile,
          isOkeyFinish,
          seat.openedThisTurn
        );
        return { ok: true, notifyPlayers: this.allPlayerIds(table) };
      }

      // Case B: Try partitioning all remaining tiles into valid melds (or pairs if pairs/unopened)
      if (seat.openedMode !== 'pairs') {
        const seriesPlan = findBestSeriesPlan101(remaining, table.okeyDef);
        if (seriesPlan.leftovers.length === 0 && seriesPlan.melds.length > 0) {
          if (seat.openedMode === 'none' && seriesPlan.totalPoints < OKEY101_OPEN_THRESHOLD) {
            return {
              ok: false,
              error: `Elden bitirmek için de per toplamı en az 101 puan olmalı (Mevcut: ${seriesPlan.totalPoints}p).`,
            };
          }
          const isElden = seat.openedMode === 'none' || seat.openedThisTurn;
          for (const m of seriesPlan.melds) {
            table.tableMelds.push({
              id: `meld_${table.meldSeq++}`,
              ownerSeat: seat.seatIndex,
              ownerName: seat.name,
              kind: m.kind,
              tiles: m.tiles,
              points: m.points,
            });
          }
          seat.openedMode = 'series';
          seat.openedPoints += seriesPlan.totalPoints;
          seat.hand = [];
          seat.discardPile.push(finishTile);
          this.finishRoundWithWinner(table, seat, 'series', finishTile, isOkeyFinish, isElden);
          return { ok: true, notifyPlayers: this.allPlayerIds(table) };
        }
      }

      if (seat.openedMode !== 'series') {
        const pairsPlan = findBestPairsPlan101(remaining, table.okeyDef);
        if (pairsPlan.leftovers.length === 0 && pairsPlan.pairCount > 0) {
          if (seat.openedMode === 'none' && pairsPlan.pairCount < OKEY101_PAIRS_THRESHOLD) {
            return {
              ok: false,
              error: `Çift bitirmek için en az ${OKEY101_PAIRS_THRESHOLD} çift gerekli.`,
            };
          }
          const isElden = seat.openedMode === 'none' || seat.openedThisTurn;
          for (const p of pairsPlan.pairs) {
            table.tableMelds.push({
              id: `meld_${table.meldSeq++}`,
              ownerSeat: seat.seatIndex,
              ownerName: seat.name,
              kind: 'pair',
              tiles: [...p.tiles],
              points: p.points,
            });
          }
          seat.openedMode = 'pairs';
          seat.openedPairsCount += pairsPlan.pairCount;
          seat.hand = [];
          seat.discardPile.push(finishTile);
          this.finishRoundWithWinner(table, seat, 'pairs', finishTile, isOkeyFinish, isElden);
          return { ok: true, notifyPlayers: this.allPlayerIds(table) };
        }
      }

      return {
        ok: false,
        error:
          seat.openedMode === 'none'
            ? 'El henüz bitmiyor! Önce ≥101 puanla "101 Aç" veya ≥5 çiftle "Çift Aç" yap.'
            : 'Elinde işlenmemiş taşlar var! Önce kalan taşları per olarak aç veya masaya işle.',
      };
    }

    return { ok: false, error: `Bilinmeyen 101 okey hamlesi: ${act}` };
  }

  getTableSummaries(): GameTableSummary[] {
    return Array.from(this.tables.values()).map((t) => ({
      tableId: t.tableId,
      gameType: 'okey',
      label: t.label,
      maxPlayers: t.maxPlayers,
      status: t.status,
      players: this.occupiedSeats(t).map((s) => ({
        playerId: s.playerId,
        name: s.name,
        seatIndex: s.seatIndex,
        connected: s.connected,
      })),
    }));
  }

  /**
   * Returns player-scoped 101 Okey state. NEVER leaks any opponent's private hand.
   */
  getStateForPlayer(tableId: string, playerId: string): Record<string, unknown> | null {
    const table = this.tables.get(tableId);
    if (!table) return null;

    const mySeat = this.findSeatByPlayer(table, playerId);
    const prevSeatIdx = mySeat
      ? table.mode === 'practice'
        ? mySeat.seatIndex
        : this.prevOccupiedSeat(table, mySeat.seatIndex)
      : null;

    const mySeriesPlan =
      mySeat && table.okeyDef ? findBestSeriesPlan101(mySeat.hand, table.okeyDef) : null;
    const myPairsPlan =
      mySeat && table.okeyDef ? findBestPairsPlan101(mySeat.hand, table.okeyDef) : null;

    const seats = table.seats.map((seat, idx) => {
      if (!seat) {
        return {
          seatIndex: idx,
          occupied: false,
          playerId: null,
          name: null,
          connected: false,
          disconnectedAtMs: null,
          tileCount: 0,
          isTurn: false,
          isHost: false,
          score: 0,
          roundDelta: 0,
          openedMode: 'none' as const,
          openedPoints: 0,
          roundPenalties: 0,
          topDiscard: null,
          discardCount: 0,
        };
      }
      return {
        seatIndex: idx,
        occupied: true,
        playerId: seat.playerId,
        name: seat.name,
        connected: seat.connected,
        disconnectedAtMs: seat.disconnectedAtMs,
        tileCount: seat.hand.length,
        isTurn: table.status === 'playing' && table.turnSeat === idx,
        isHost: table.hostPlayerId === seat.playerId,
        score: table.scores[seat.playerId] ?? 0,
        roundDelta: table.lastRoundDelta[seat.playerId] ?? 0,
        openedMode: seat.openedMode,
        openedPoints: seat.openedPoints,
        roundPenalties: seat.roundPenalties,
        topDiscard: seat.discardPile.length > 0 ? seat.discardPile[seat.discardPile.length - 1] : null,
        discardCount: seat.discardPile.length,
      };
    });

    const discardPiles: Record<number, OkeyTile | null> = {};
    for (let i = 0; i < table.maxPlayers; i++) {
      const s = table.seats[i];
      discardPiles[i] = s && s.discardPile.length > 0 ? s.discardPile[s.discardPile.length - 1] : null;
    }

    return {
      tableId: table.tableId,
      gameType: 'okey',
      variant: '101',
      label: table.label,
      status: table.status,
      mode: table.mode,
      phase: table.phase,
      roundNumber: table.roundNumber,
      seatIndex: mySeat ? mySeat.seatIndex : null,
      turnSeat: table.turnSeat,
      starterSeat: table.starterSeat,
      isMyTurn: Boolean(mySeat && table.status === 'playing' && table.turnSeat === mySeat.seatIndex),
      myOpenedMode: mySeat?.openedMode ?? 'none',
      myOpenedPoints: mySeat?.openedPoints ?? 0,
      myScore: mySeat ? (table.scores[mySeat.playerId] ?? 0) : 0,
      myRoundPenalties: mySeat?.roundPenalties ?? 0,
      mySeriesPoints: mySeriesPlan?.totalPoints ?? 0,
      myCanOpen101: mySeriesPlan?.canOpen101 ?? false,
      myPairsCount: myPairsPlan?.pairCount ?? 0,
      myCanOpenPairs: myPairsPlan?.canOpenPairs ?? false,
      canDrawDiscard: Boolean(
        mySeat &&
          table.status === 'playing' &&
          table.phase === 'draw' &&
          table.turnSeat === mySeat.seatIndex &&
          prevSeatIdx !== null &&
          (table.seats[prevSeatIdx]?.discardPile.length ?? 0) > 0
      ),
      prevDiscardTile:
        prevSeatIdx !== null && (table.seats[prevSeatIdx]?.discardPile.length ?? 0) > 0
          ? table.seats[prevSeatIdx]!.discardPile[table.seats[prevSeatIdx]!.discardPile.length - 1]
          : null,
      indicator: table.indicator,
      okeyDef: table.okeyDef,
      deckCount: table.deck.length,
      myHand: mySeat ? mySeat.hand.map((t) => ({ ...t })) : [],
      tableMelds: table.tableMelds.map((m) => ({
        ...m,
        tiles: m.tiles.map((t) => ({ ...t })),
      })),
      seats,
      discardPiles,
      lastAction: table.lastAction,
      winnerId: table.winnerId,
      winnerName: table.winnerName,
      winMode: table.winMode,
      okeyFinish: table.okeyFinish,
      eldenFinish: table.eldenFinish,
      finishTile: table.finishTile,
      winningHand: table.status === 'finished' ? table.winningHand : null,
      lastRoundDelta: table.lastRoundDelta,
    };
  }
}
