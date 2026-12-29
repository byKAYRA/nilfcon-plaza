import crypto from 'node:crypto';
import type { GameTableSummary, MiniGameType } from '@nilfcon/shared';

export const DISCONNECT_GRACE_MS = 90_000;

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

export type OkeyColor = 'red' | 'black' | 'blue' | 'yellow' | 'fake';
export type OkeyRegularColor = Exclude<OkeyColor, 'fake'>;

export interface OkeyTile {
  id: string;
  color: OkeyColor;
  number: number; // 1..13 for regular, 0 for fake okey
  isFake?: boolean;
}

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
 * Generates the authentic 106-tile Turkish Okey deck:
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
 * Pure validator for a 14-tile winning Turkish Okey hand.
 * Supports:
 *  - 7 pairs ('pairs')
 *  - Valid partition into sets (same number, 3-4 distinct colors) and runs
 *    (same color, >=3 consecutive numbers, allowing 12-13-1 wrap-around).
 * Real okey tiles `(okeyColor, okeyNumber)` act as wildcards.
 * Fake okey tiles (`color === 'fake'` or `isFake`) represent the literal `(okeyColor, okeyNumber)` tile.
 */
export function validateOkeyWin(
  tiles: Array<{ color: OkeyColor; number: number; isFake?: boolean }>,
  okeyColor: OkeyRegularColor,
  okeyNumber: number
): OkeyWinResult {
  if (!Array.isArray(tiles) || tiles.length !== 14) {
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

  // 1) Check 7 pairs (Çift Bitirme)
  let singles = 0;
  for (let c = 0; c < 4; c++) {
    for (let n = 1; n <= 13; n++) {
      if (counts[c][n] % 2 === 1) singles += 1;
    }
  }
  if (wildCount >= singles) {
    return { valid: true, mode: 'pairs' };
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

    // Try wrap-around Runs ending with 1 (e.g., 12-13-1, 11-12-13-1) when n === 1 or n >= 2
    if (n === 1 || n >= 2) {
      for (let start = 2; start <= 12; start++) {
        // Contains n iff n === 1 or n >= start
        if (n !== 1 && n < start) continue;
        // Sequence: [start, start+1, ..., 13, 1]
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
  turnSeat: number;
  starterSeat: number;
  lastAction: string;
  winnerId: string | null;
  winnerName: string | null;
  winMode: 'series' | 'pairs' | null;
  okeyFinish: boolean;
  finishTile: OkeyTile | null;
  winningHand: OkeyTile[] | null;
  roundNumber: number;
  scores: Record<string, number>;
}

export class OkeyServer implements IGameModule {
  public readonly gameTypes: MiniGameType[] = ['okey'];
  private readonly tables = new Map<string, OkeyTable>();

  constructor() {
    this.createTable('okey-1', 'Okey Masası 1', 4);
    this.createTable('okey-2', 'Okey Masası 2', 4);
  }

  private createTable(tableId: string, label?: string, maxPlayers = 4): OkeyTable {
    const table: OkeyTable = {
      tableId,
      label: label ?? (tableId.startsWith('okey-practice') ? 'Taş Dizme Pratiği' : `Okey Masası (${tableId})`),
      maxPlayers,
      status: 'waiting',
      mode: 'multi',
      phase: 'waiting',
      seats: new Array<OkeySeat | null>(maxPlayers).fill(null),
      hostPlayerId: null,
      deck: [],
      indicator: null,
      okeyDef: null,
      turnSeat: 0,
      starterSeat: 0,
      lastAction: 'Oyuncular bekleniyor...',
      winnerId: null,
      winnerName: null,
      winMode: null,
      okeyFinish: false,
      finishTile: null,
      winningHand: null,
      roundNumber: 0,
      scores: {},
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
      return { ok: false, message: 'Bu masada oyun devam ediyor. Yeni eli bekleyin.' };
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
      return { ok: false, message: 'Bu okey masası tamamen dolu.' };
    }

    table.seats[chosenSeat] = {
      seatIndex: chosenSeat,
      playerId,
      name: playerName,
      connected: true,
      disconnectedAtMs: null,
      hand: [],
      discardPile: [],
    };
    if (!table.hostPlayerId) {
      table.hostPlayerId = playerId;
    }
    if (!(playerId in table.scores)) {
      table.scores[playerId] = 0;
    }
    table.lastAction = `${playerName} masaya oturdu (Koltuk ${chosenSeat + 1}).`;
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
        table.phase = table.seats[table.turnSeat]?.hand.length === 15 ? 'discard' : 'draw';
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
      // Keep seat reserved for 90s!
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
    table.winnerId = null;
    table.winnerName = null;
    table.winMode = null;
    table.okeyFinish = false;
    table.finishTile = null;
    table.winningHand = null;
    table.lastAction = message;
    for (const seat of this.occupiedSeats(table)) {
      seat.hand = [];
      seat.discardPile = [];
    }
  }

  private dealRound(table: OkeyTable, mode: 'multi' | 'practice'): void {
    const players = this.occupiedSeats(table);
    const shuffled = cryptoShuffle(createOkeyDeck());

    // Pick first non-fake tile as indicator (gösterge)
    const indIdx = shuffled.findIndex((t) => !t.isFake && t.color !== 'fake');
    const indicator = shuffled.splice(indIdx >= 0 ? indIdx : 0, 1)[0];
    const okeyColor = indicator.color as OkeyRegularColor;
    const okeyNumber = (indicator.number % 13) + 1;

    // Reset hands and discard piles
    for (const seat of players) {
      seat.hand = [];
      seat.discardPile = [];
    }

    // Determine starter seat: seat 0 if occupied, otherwise first occupied seat
    const starterSeat = table.seats[0] !== null ? 0 : players[0].seatIndex;

    // Starter gets 15 tiles, all other players get 14 tiles
    for (const seat of players) {
      const count = seat.seatIndex === starterSeat ? 15 : 14;
      seat.hand = shuffled.splice(0, count);
    }

    table.deck = shuffled;
    table.indicator = indicator;
    table.okeyDef = { color: okeyColor, number: okeyNumber };
    table.starterSeat = starterSeat;
    table.turnSeat = starterSeat;
    table.mode = mode;
    table.status = 'playing';
    table.phase = 'discard';
    table.winnerId = null;
    table.winnerName = null;
    table.winMode = null;
    table.okeyFinish = false;
    table.finishTile = null;
    table.winningHand = null;
    table.roundNumber += 1;

    const starter = table.seats[starterSeat];
    table.lastAction =
      mode === 'practice'
        ? `Taş dizme pratiği başladı! Gösterge ${this.formatTileLabel(indicator)}.`
        : `${table.roundNumber}. el başladı! ${starter?.name ?? 'İlk oyuncu'} 15 taşla başlıyor.`;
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
          error: 'Oyun için en az 2 gerçek oyuncu gerekli. Tek başına taş dizmek için pratiği seç.',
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

    if (table.status !== 'playing') {
      return { ok: false, error: 'Oyun henüz başlamadı.' };
    }

    if (table.turnSeat !== seat.seatIndex) {
      return { ok: false, error: 'Sıra sende değil.' };
    }

    if (act === 'draw_deck') {
      if (seat.hand.length >= 15) {
        return { ok: false, error: 'Elinde zaten 15 taş var, önce bir taş at.' };
      }
      if (table.deck.length === 0) {
        table.status = 'finished';
        table.phase = 'finished';
        table.lastAction = 'Ortada taş kalmadı — el berabere bitti!';
        return { ok: true, notifyPlayers: this.allPlayerIds(table) };
      }
      const tile = table.deck.pop()!;
      seat.hand.push(tile);
      table.phase = 'discard';
      table.lastAction = `${seat.name} ortadan taş çekti.`;
      return { ok: true, notifyPlayers: this.allPlayerIds(table) };
    }

    if (act === 'draw_discard') {
      if (seat.hand.length >= 15) {
        return { ok: false, error: 'Elinde zaten 15 taş var, önce bir taş at.' };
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
      table.phase = 'discard';
      table.lastAction = `${seat.name} yandan ${this.formatTileLabel(tile)} taşını aldı.`;
      return { ok: true, notifyPlayers: this.allPlayerIds(table) };
    }

    if (act === 'discard') {
      if (seat.hand.length !== 15) {
        return { ok: false, error: 'Taş atmak için elinde 15 taş olmalı.' };
      }
      const tileId = String(payload.tileId ?? '');
      const idx = seat.hand.findIndex((t) => t.id === tileId);
      if (idx === -1) {
        return { ok: false, error: 'Seçilen taş elinde bulunamadı.' };
      }
      const [thrown] = seat.hand.splice(idx, 1);
      seat.discardPile.push(thrown);
      if (table.mode === 'practice') {
        table.phase = 'draw';
        table.lastAction = `Taş atıldı: ${this.formatTileLabel(thrown)}. Ortadan veya desteden çekebilirsin.`;
      } else {
        table.turnSeat = this.nextOccupiedSeat(table, seat.seatIndex);
        table.phase = 'draw';
        const nextName = table.seats[table.turnSeat]?.name ?? 'Sıradaki oyuncu';
        table.lastAction = `${seat.name}, ${this.formatTileLabel(thrown)} attı. Sıra ${nextName} oyuncusunda.`;
      }
      return { ok: true, notifyPlayers: this.allPlayerIds(table) };
    }

    if (act === 'finish') {
      if (!table.okeyDef) return { ok: false, error: 'Okey tanımı bulunamadı.' };
      const discardTileId = payload.tileId ? String(payload.tileId) : null;
      let finishTile: OkeyTile | null = null;
      let checkTiles: OkeyTile[];

      if (seat.hand.length === 15) {
        if (!discardTileId) {
          return { ok: false, error: 'Bitirmek için masaya atacağın 15. taşı seç.' };
        }
        const idx = seat.hand.findIndex((t) => t.id === discardTileId);
        if (idx === -1) {
          return { ok: false, error: 'Bitirme taşı elinde bulunamadı.' };
        }
        finishTile = seat.hand[idx];
        checkTiles = seat.hand.filter((_, i) => i !== idx);
      } else if (seat.hand.length === 14) {
        checkTiles = [...seat.hand];
      } else {
        return { ok: false, error: 'Bitirmek için elinde 14 (veya atılacak taşla 15) taş olmalı.' };
      }

      const result = validateOkeyWin(checkTiles, table.okeyDef.color, table.okeyDef.number);
      if (!result.valid) {
        return {
          ok: false,
          error: 'Bu el henüz geçerli seri veya 7 çift oluşturmuyor. Taşları kontrol et!',
        };
      }

      const isOkeyFinish = Boolean(
        finishTile &&
          !finishTile.isFake &&
          finishTile.color === table.okeyDef.color &&
          finishTile.number === table.okeyDef.number
      );

      if (finishTile) {
        seat.hand = checkTiles;
      }

      table.status = 'finished';
      table.phase = 'finished';
      table.winnerId = seat.playerId;
      table.winnerName = seat.name;
      table.winMode = result.mode;
      table.okeyFinish = isOkeyFinish;
      table.finishTile = finishTile;
      table.winningHand = checkTiles;

      if (table.mode === 'multi') {
        const pts = (result.mode === 'pairs' ? 4 : 2) * (isOkeyFinish ? 2 : 1);
        table.scores[seat.playerId] = (table.scores[seat.playerId] ?? 0) + pts;
      }

      const modeLabel = result.mode === 'pairs' ? '7 Çift' : 'Seri';
      table.lastAction = isOkeyFinish
        ? `${seat.name} OKEY ATARAK ${modeLabel} ile elini bitirdi!`
        : `${seat.name} ${modeLabel} ile elini bitirdi!`;

      return { ok: true, notifyPlayers: this.allPlayerIds(table) };
    }

    return { ok: false, error: `Bilinmeyen okey hamlesi: ${act}` };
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
   * Returns player-scoped state. NEVER leaks any other player's private hand.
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
        // Only public tile count — NEVER send opponent hand tiles!
        tileCount: seat.hand.length,
        isTurn: table.status === 'playing' && table.turnSeat === idx,
        isHost: table.hostPlayerId === seat.playerId,
        score: table.scores[seat.playerId] ?? 0,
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
      label: table.label,
      status: table.status,
      mode: table.mode,
      phase: table.phase,
      roundNumber: table.roundNumber,
      seatIndex: mySeat ? mySeat.seatIndex : null,
      turnSeat: table.turnSeat,
      starterSeat: table.starterSeat,
      isMyTurn: Boolean(mySeat && table.status === 'playing' && table.turnSeat === mySeat.seatIndex),
      canDrawDiscard: Boolean(
        mySeat &&
          table.status === 'playing' &&
          table.turnSeat === mySeat.seatIndex &&
          mySeat.hand.length === 14 &&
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
      seats,
      discardPiles,
      lastAction: table.lastAction,
      winnerId: table.winnerId,
      winnerName: table.winnerName,
      winMode: table.winMode,
      okeyFinish: table.okeyFinish,
      finishTile: table.finishTile,
      winningHand: table.status === 'finished' ? table.winningHand : null,
    };
  }
}
