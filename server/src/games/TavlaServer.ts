import crypto from 'node:crypto';
import type { GameTableSummary, MiniGameType } from '@nilfcon/shared';
import { DISCONNECT_GRACE_MS, type IGameModule } from './OkeyServer.js';

export type TavlaColor = 'white' | 'black';

export interface TavlaMove {
  from: number | 'bar';
  to: number | 'off';
  die: number;
  hitsBlot: boolean;
}

export interface TavlaBoardState {
  // Positive = white checkers (moves 23 -> 0, home 0..5)
  // Negative = black checkers (moves 0 -> 23, home 18..23)
  points: number[];
  bar: { white: number; black: number };
  off: { white: number; black: number };
}

function createInitialBoard(): TavlaBoardState {
  const points = new Array<number>(24).fill(0);
  // White (moves 23 -> 0, home 0..5)
  points[23] = 2;
  points[12] = 5;
  points[7] = 3;
  points[5] = 5;
  // Black (moves 0 -> 23, home 18..23)
  points[0] = -2;
  points[11] = -5;
  points[16] = -3;
  points[18] = -5;
  return {
    points,
    bar: { white: 0, black: 0 },
    off: { white: 0, black: 0 },
  };
}

function isInHomeBoard(board: TavlaBoardState, color: TavlaColor): boolean {
  if (board.bar[color] > 0) return false;
  if (color === 'white') {
    for (let i = 6; i < 24; i++) {
      if (board.points[i] > 0) return false;
    }
    return true;
  } else {
    for (let i = 0; i < 18; i++) {
      if (board.points[i] < 0) return false;
    }
    return true;
  }
}

function hasHigherCheckerInHome(board: TavlaBoardState, color: TavlaColor, from: number): boolean {
  if (color === 'white') {
    for (let i = from + 1; i <= 5; i++) {
      if (board.points[i] > 0) return true;
    }
    return false;
  } else {
    for (let i = 18; i < from; i++) {
      if (board.points[i] < 0) return true;
    }
    return false;
  }
}

/**
 * Pure server helper returning all legal single-die moves for the current board & remaining dice.
 */
export function getTavlaLegalMoves(
  board: TavlaBoardState,
  color: TavlaColor,
  remainingMoves: number[]
): TavlaMove[] {
  const uniqueDice = Array.from(new Set(remainingMoves));
  const moves: TavlaMove[] = [];
  const sign = color === 'white' ? 1 : -1;

  for (const die of uniqueDice) {
    if (die < 1 || die > 6) continue;

    // Bar re-entry has strict priority
    if (board.bar[color] > 0) {
      const target = color === 'white' ? 24 - die : die - 1;
      const occupant = board.points[target];
      if (occupant * sign >= -1) {
        moves.push({
          from: 'bar',
          to: target,
          die,
          hitsBlot: occupant * sign === -1,
        });
      }
      continue;
    }

    const canBearOff = isInHomeBoard(board, color);

    for (let from = 0; from < 24; from++) {
      if (board.points[from] * sign <= 0) continue;

      const rawTo = color === 'white' ? from - die : from + die;

      if (rawTo >= 0 && rawTo <= 23) {
        const occupant = board.points[rawTo];
        if (occupant * sign >= -1) {
          moves.push({
            from,
            to: rawTo,
            die,
            hitsBlot: occupant * sign === -1,
          });
        }
      } else if (canBearOff) {
        const pipDistance = color === 'white' ? from + 1 : 24 - from;
        if (die === pipDistance || (die > pipDistance && !hasHigherCheckerInHome(board, color, from))) {
          moves.push({
            from,
            to: 'off',
            die,
            hitsBlot: false,
          });
        }
      }
    }
  }

  return moves;
}

function cloneBoard(board: TavlaBoardState): TavlaBoardState {
  return {
    points: [...board.points],
    bar: { ...board.bar },
    off: { ...board.off },
  };
}

/**
 * Enforces authentic Backgammon/Tavla rules:
 * 1) If both dice can be played in some order, moves that block the second die are illegal.
 * 2) If only one die can be played (two distinct dice), only the higher die is legal.
 */
export function getEnforcedTavlaLegalMoves(
  board: TavlaBoardState,
  color: TavlaColor,
  remainingMoves: number[]
): TavlaMove[] {
  const raw = getTavlaLegalMoves(board, color, remainingMoves);
  if (raw.length === 0 || remainingMoves.length <= 1) return raw;

  // Check which first moves allow playing at least one additional die
  const withFollowUp: TavlaMove[] = [];
  for (const m of raw) {
    const nextBoard = cloneBoard(board);
    applyTavlaMove(nextBoard, color, m);
    const nextRem = [...remainingMoves];
    const idx = nextRem.indexOf(m.die);
    if (idx !== -1) nextRem.splice(idx, 1);
    if (nextRem.length === 0 || getTavlaLegalMoves(nextBoard, color, nextRem).length > 0) {
      withFollowUp.push(m);
    }
  }
  if (withFollowUp.length > 0) return withFollowUp;

  // Only one die can be played — if two different dice exist, must play the higher one
  const maxDie = Math.max(...raw.map((m) => m.die));
  return raw.filter((m) => m.die === maxDie);
}

function applyTavlaMove(board: TavlaBoardState, color: TavlaColor, move: TavlaMove): void {
  const sign = color === 'white' ? 1 : -1;
  const opp: TavlaColor = color === 'white' ? 'black' : 'white';

  if (move.from === 'bar') {
    board.bar[color] -= 1;
  } else {
    board.points[move.from] -= sign;
  }

  if (move.to === 'off') {
    board.off[color] += 1;
  } else {
    if (board.points[move.to] * sign === -1) {
      // Hit opponent blot (kırma)
      board.points[move.to] = 0;
      board.bar[opp] += 1;
    }
    board.points[move.to] += sign;
  }
}

interface TavlaSeat {
  seatIndex: number;
  playerId: string;
  name: string;
  color: TavlaColor;
  connected: boolean;
  disconnectedAtMs: number | null;
}

interface TavlaTable {
  tableId: string;
  label: string;
  maxPlayers: number;
  status: 'waiting' | 'playing' | 'finished';
  mode: 'pvp' | 'local';
  phase: 'waiting' | 'roll' | 'move' | 'finished';
  seats: (TavlaSeat | null)[];
  board: TavlaBoardState;
  turnColor: TavlaColor;
  dice: [number, number] | null;
  remainingMoves: number[];
  winnerColor: TavlaColor | null;
  winnerName: string | null;
  mars: boolean;
  scores: { white: number; black: number };
  lastMove: { from: number | 'bar'; to: number | 'off'; color: TavlaColor; hitsBlot: boolean } | null;
  lastAction: string;
  rollCount: number;
}

export class TavlaServer implements IGameModule {
  public readonly gameTypes: MiniGameType[] = ['tavla'];
  private readonly tables = new Map<string, TavlaTable>();

  constructor() {
    this.createTable('tavla-1', 'Tavla Masası 1');
    this.createTable('tavla-2', 'Tavla Masası 2');
  }

  private createTable(tableId: string, label?: string): TavlaTable {
    const table: TavlaTable = {
      tableId,
      label: label ?? `Tavla Masası (${tableId})`,
      maxPlayers: 2,
      status: 'waiting',
      mode: 'pvp',
      phase: 'waiting',
      seats: [null, null],
      board: createInitialBoard(),
      turnColor: 'white',
      dice: null,
      remainingMoves: [],
      winnerColor: null,
      winnerName: null,
      mars: false,
      scores: { white: 0, black: 0 },
      lastMove: null,
      lastAction: 'Rakip bekleniyor...',
      rollCount: 0,
    };
    this.tables.set(tableId, table);
    return table;
  }

  private getOrCreateTable(tableId: string): TavlaTable {
    return this.tables.get(tableId) ?? this.createTable(tableId);
  }

  private occupiedSeats(table: TavlaTable): TavlaSeat[] {
    return table.seats.filter((s): s is TavlaSeat => s !== null);
  }

  private findSeatByPlayer(table: TavlaTable, playerId: string): TavlaSeat | null {
    return table.seats.find((s) => s?.playerId === playerId) ?? null;
  }

  private allPlayerIds(table: TavlaTable): string[] {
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

    if (table.status === 'playing' && table.mode === 'local') {
      return { ok: false, message: 'Bu masada aynı ekrandan 2 kişilik maç sürüyor.' };
    }

    let chosenSeat: number | null = null;
    if (
      typeof preferredSeat === 'number' &&
      (preferredSeat === 0 || preferredSeat === 1) &&
      table.seats[preferredSeat] === null
    ) {
      chosenSeat = preferredSeat;
    } else {
      chosenSeat = table.seats[0] === null ? 0 : table.seats[1] === null ? 1 : null;
    }

    if (chosenSeat === null) {
      return { ok: false, message: 'Bu tavla masası dolu.' };
    }

    const color: TavlaColor = chosenSeat === 0 ? 'white' : 'black';
    table.seats[chosenSeat] = {
      seatIndex: chosenSeat,
      playerId,
      name: playerName,
      color,
      connected: true,
      disconnectedAtMs: null,
    };
    table.lastAction = `${playerName} masaya oturdu (${color === 'white' ? 'Beyaz / Açık' : 'Siyah / Koyu'}).`;
    return { ok: true, seatIndex: chosenSeat };
  }

  leave(tableId: string, playerId: string): { ok: boolean } {
    const table = this.tables.get(tableId);
    if (!table) return { ok: false };
    const seat = this.findSeatByPlayer(table, playerId);
    if (!seat) return { ok: false };

    table.seats[seat.seatIndex] = null;
    if (table.status === 'playing') {
      table.status = 'waiting';
      table.phase = 'waiting';
      table.mode = 'pvp';
      table.dice = null;
      table.remainingMoves = [];
      table.lastAction = `${seat.name} masadan ayrıldı. Arkadaşını bekle.`;
    } else {
      table.lastAction = `${seat.name} masadan kalktı.`;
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

  private startMatch(table: TavlaTable, mode: 'pvp' | 'local'): void {
    table.board = createInitialBoard();
    table.mode = mode;
    table.status = 'playing';
    table.phase = 'roll';
    table.turnColor = 'white';
    table.dice = null;
    table.remainingMoves = [];
    table.winnerColor = null;
    table.winnerName = null;
    table.mars = false;
    table.lastMove = null;
    table.lastAction =
      mode === 'local'
        ? 'Aynı cihazdan 2 kişilik Tavla başladı! Beyaz zar atsın.'
        : 'Tavla başladı! İlk zarı Beyaz atıyor.';
  }

  private canControlTurn(table: TavlaTable, seat: TavlaSeat): boolean {
    if (table.mode === 'local') return true;
    return seat.color === table.turnColor;
  }

  private switchTurn(table: TavlaTable, reason?: string): void {
    table.turnColor = table.turnColor === 'white' ? 'black' : 'white';
    table.dice = null;
    table.remainingMoves = [];
    table.phase = 'roll';
    const nextLabel = table.turnColor === 'white' ? 'Beyaz' : 'Siyah';
    table.lastAction = reason ? `${reason} Sıra ${nextLabel} tarafında.` : `Sıra ${nextLabel} tarafında — zar at!`;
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

    if (act === 'start' || act === 'rematch' || act === 'start_local') {
      if (table.status === 'playing') {
        return { ok: false, error: 'Devam eden maç bitmeden sıfırlanamaz.' };
      }
      const wantLocal = act === 'start_local' || payload.mode === 'local';
      if (wantLocal) {
        this.startMatch(table, 'local');
        return { ok: true, notifyPlayers: this.allPlayerIds(table) };
      }
      if (!table.seats[0] || !table.seats[1]) {
        return {
          ok: false,
          error: 'Online maç için 2 gerçek oyuncu gerekli. İstersen aynı ekranda 2 kişilik açabilirsin.',
        };
      }
      this.startMatch(table, 'pvp');
      return { ok: true, notifyPlayers: this.allPlayerIds(table) };
    }

    if (table.status !== 'playing') {
      return { ok: false, error: 'Oyun henüz başlamadı.' };
    }

    if (!this.canControlTurn(table, seat)) {
      return { ok: false, error: 'Sıra rakipte.' };
    }

    if (act === 'roll') {
      if (table.phase !== 'roll') {
        return { ok: false, error: 'Önce mevcut hamlelerini oyna.' };
      }
      const d1 = crypto.randomInt(1, 7);
      const d2 = crypto.randomInt(1, 7);
      table.dice = [d1, d2];
      table.remainingMoves = d1 === d2 ? [d1, d1, d1, d1] : [d1, d2];
      table.rollCount += 1;
      table.phase = 'move';

      const legal = getEnforcedTavlaLegalMoves(table.board, table.turnColor, table.remainingMoves);
      const colorLabel = table.turnColor === 'white' ? 'Beyaz' : 'Siyah';
      if (legal.length === 0) {
        // Keep dice briefly visible or pass turn cleanly
        table.lastAction = `${colorLabel} ${d1}-${d2} attı ama oynayacak hamle yok! Sıra rakibe geçti.`;
        table.turnColor = table.turnColor === 'white' ? 'black' : 'white';
        table.remainingMoves = [];
        table.phase = 'roll';
      } else {
        table.lastAction =
          d1 === d2
            ? `${colorLabel} ÇİFT ${d1}-${d2} attı! (4 hamle)`
            : `${colorLabel} ${d1}-${d2} attı.`;
      }
      return { ok: true, notifyPlayers: this.allPlayerIds(table) };
    }

    if (act === 'move') {
      if (table.phase !== 'move') {
        return { ok: false, error: 'Önce zar atmalısın.' };
      }
      const fromRaw = payload.from;
      const toRaw = payload.to;
      const from: number | 'bar' = fromRaw === 'bar' ? 'bar' : Number(fromRaw);
      const to: number | 'off' = toRaw === 'off' ? 'off' : Number(toRaw);

      if (from !== 'bar' && (!Number.isInteger(from) || from < 0 || from > 23)) {
        return { ok: false, error: 'Geçersiz başlangıç hanesi.' };
      }
      if (to !== 'off' && (!Number.isInteger(to) || to < 0 || to > 23)) {
        return { ok: false, error: 'Geçersiz hedef hanesi.' };
      }

      const legal = getEnforcedTavlaLegalMoves(table.board, table.turnColor, table.remainingMoves);
      const matching = legal.filter((m) => m.from === from && m.to === to);
      const requestedDie = typeof payload.die === 'number' ? payload.die : null;
      let chosen: TavlaMove | undefined;
      if (requestedDie !== null) {
        chosen = matching.find((m) => m.die === requestedDie);
      }
      if (!chosen && to === 'off' && typeof from === 'number' && matching.length > 1) {
        const pipDistance = table.turnColor === 'white' ? from + 1 : 24 - from;
        chosen = matching.find((m) => m.die === pipDistance) ?? matching.sort((a, b) => a.die - b.die)[0];
      }
      if (!chosen) {
        chosen = matching[0];
      }
      if (!chosen) {
        return { ok: false, error: 'Bu hamle Tavla kurallarına göre geçersiz.' };
      }

      applyTavlaMove(table.board, table.turnColor, chosen);
      table.lastMove = { from: chosen.from, to: chosen.to, color: table.turnColor, hitsBlot: chosen.hitsBlot };

      const dieIdx = table.remainingMoves.indexOf(chosen.die);
      if (dieIdx !== -1) table.remainingMoves.splice(dieIdx, 1);

      const colorLabel = table.turnColor === 'white' ? 'Beyaz' : 'Siyah';

      // Check win & Mars
      if (table.board.off[table.turnColor] === 15) {
        const opp: TavlaColor = table.turnColor === 'white' ? 'black' : 'white';
        const isMars = table.board.off[opp] === 0;
        const winSeat = table.seats.find((s) => s?.color === table.turnColor);
        table.status = 'finished';
        table.phase = 'finished';
        table.winnerColor = table.turnColor;
        table.winnerName =
          table.mode === 'local' ? colorLabel : (winSeat?.name ?? colorLabel);
        table.mars = isMars;
        table.scores[table.turnColor] += isMars ? 2 : 1;
        table.remainingMoves = [];
        table.lastAction = isMars
          ? `MARS! ${table.winnerName} rakip hiç taş toplayamadan kazandı (+2)!`
          : `${table.winnerName} oyunu kazandı (+1)!`;
        return { ok: true, notifyPlayers: this.allPlayerIds(table) };
      }

      const hitText = chosen.hitsBlot ? ' Rakip pul kırıldı!' : '';
      if (table.remainingMoves.length === 0) {
        this.switchTurn(table, `${colorLabel} hamlelerini tamamladı.${hitText}`);
      } else {
        const nextLegal = getEnforcedTavlaLegalMoves(table.board, table.turnColor, table.remainingMoves);
        if (nextLegal.length === 0) {
          this.switchTurn(table, `${colorLabel} kalan zarla oynayamadı.${hitText}`);
        } else {
          table.lastAction = `${colorLabel} hamle yaptı.${hitText} Kalan zar: ${table.remainingMoves.join(', ')}`;
        }
      }

      return { ok: true, notifyPlayers: this.allPlayerIds(table) };
    }

    if (act === 'end_turn') {
      if (table.phase !== 'move') {
        return { ok: false, error: 'Sıra zaten sende değil veya zar atılmadı.' };
      }
      const legal = getTavlaLegalMoves(table.board, table.turnColor, table.remainingMoves);
      if (legal.length > 0) {
        return { ok: false, error: 'Oynanabilir hamlen varken sırayı pas geçemezsin.' };
      }
      this.switchTurn(table, 'Oynanabilir hamle kalmadı.');
      return { ok: true, notifyPlayers: this.allPlayerIds(table) };
    }

    return { ok: false, error: `Bilinmeyen tavla hamlesi: ${act}` };
  }

  getTableSummaries(): GameTableSummary[] {
    return Array.from(this.tables.values()).map((t) => ({
      tableId: t.tableId,
      gameType: 'tavla',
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

  getStateForPlayer(tableId: string, playerId: string): Record<string, unknown> | null {
    const table = this.tables.get(tableId);
    if (!table) return null;
    const mySeat = this.findSeatByPlayer(table, playerId);
    const canAct = Boolean(mySeat && table.status === 'playing' && this.canControlTurn(table, mySeat));
    const legalMoves =
      canAct && table.phase === 'move'
        ? getEnforcedTavlaLegalMoves(table.board, table.turnColor, table.remainingMoves)
        : [];

    return {
      tableId: table.tableId,
      gameType: 'tavla',
      label: table.label,
      status: table.status,
      mode: table.mode,
      phase: table.phase,
      seatIndex: mySeat ? mySeat.seatIndex : null,
      myColor: mySeat ? mySeat.color : null,
      turnColor: table.turnColor,
      isMyTurn: canAct,
      board: {
        points: [...table.board.points],
        bar: { ...table.board.bar },
        off: { ...table.board.off },
      },
      dice: table.dice ? [...table.dice] : null,
      remainingMoves: [...table.remainingMoves],
      legalMoves,
      rollCount: table.rollCount,
      scores: { ...table.scores },
      winnerColor: table.winnerColor,
      winnerName: table.winnerName,
      mars: table.mars,
      lastMove: table.lastMove,
      lastAction: table.lastAction,
      seats: table.seats.map((s, idx) =>
        s
          ? {
              seatIndex: idx,
              occupied: true,
              playerId: s.playerId,
              name: s.name,
              color: s.color,
              connected: s.connected,
              disconnectedAtMs: s.disconnectedAtMs,
            }
          : {
              seatIndex: idx,
              occupied: false,
              playerId: null,
              name: null,
              color: idx === 0 ? 'white' : 'black',
              connected: false,
              disconnectedAtMs: null,
            }
      ),
    };
  }
}
