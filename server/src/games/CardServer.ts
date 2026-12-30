import crypto from 'node:crypto';
import type { GameTableSummary, MiniGameType } from '@nilfcon/shared';
import { DISCONNECT_GRACE_MS, type IGameModule } from './OkeyServer.js';

export type CardSuit = 'spades' | 'hearts' | 'diamonds' | 'clubs';

export interface PlayingCard {
  id: string;
  suit: CardSuit;
  rank: number; // 1=A, 2..10, 11=J, 12=Q, 13=K
}

const SUITS: readonly CardSuit[] = ['spades', 'hearts', 'diamonds', 'clubs'];
const SUIT_LABEL_TR: Record<CardSuit, string> = {
  spades: 'Maça',
  hearts: 'Kupa',
  diamonds: 'Karo',
  clubs: 'Sinek',
};
const SUIT_SYMBOL: Record<CardSuit, string> = {
  spades: '♠',
  hearts: '♥',
  diamonds: '♦',
  clubs: '♣',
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

export function createCardDeck(): PlayingCard[] {
  const deck: PlayingCard[] = [];
  let seq = 1;
  for (const suit of SUITS) {
    for (let rank = 1; rank <= 13; rank++) {
      deck.push({
        id: `c_${suit}_${rank}_${seq++}`,
        suit,
        rank,
      });
    }
  }
  return deck;
}

function rankLabel(rank: number): string {
  if (rank === 1) return 'A';
  if (rank === 11) return 'J';
  if (rank === 12) return 'Q';
  if (rank === 13) return 'K';
  return String(rank);
}

function cardLabel(card: PlayingCard): string {
  return `${SUIT_SYMBOL[card.suit]}${rankLabel(card.rank)}`;
}

// Batak rank power: A (1) is highest (14)
function batakPower(rank: number): number {
  return rank === 1 ? 14 : rank;
}

function scorePistiCaptured(cards: PlayingCard[]): number {
  let pts = 0;
  for (const c of cards) {
    if (c.rank === 2 && c.suit === 'clubs') pts += 2;
    else if (c.rank === 10 && c.suit === 'diamonds') pts += 3;
    else if (c.rank === 1 || c.rank === 11) pts += 1;
  }
  return pts;
}

interface CardSeat {
  seatIndex: number;
  playerId: string;
  name: string;
  connected: boolean;
  disconnectedAtMs: number | null;
  hand: PlayingCard[];
  // Pişti stats
  captured: PlayingCard[];
  pistiCount: number;
  jackPistiCount: number;
  // Batak stats
  tricksWon: number;
  bid: number | null; // null = not yet bid, 0 = pass, 5..13 = bid
  // Match score
  score: number;
  lastRoundDelta: number;
}

interface TrickCard {
  seatIndex: number;
  playerName: string;
  card: PlayingCard;
}

interface CardTable {
  tableId: string;
  gameType: 'pisti' | 'batak';
  label: string;
  maxPlayers: number;
  status: 'waiting' | 'playing' | 'finished';
  phase: 'waiting' | 'bidding' | 'choose_trump' | 'playing' | 'round_end' | 'finished';
  seats: (CardSeat | null)[];
  hostPlayerId: string | null;
  deck: PlayingCard[];
  dealerSeat: number;
  turnSeat: number;
  roundNumber: number;
  lastAction: string;
  // Pişti-specific
  centerPile: PlayingCard[];
  lastCapturerSeat: number | null;
  lastPistiEvent: { seatIndex: number; playerName: string; isJack: boolean; points: number; ts: number } | null;
  lastSweepEvent: { seatIndex: number; playerName: string; count: number; ts: number } | null;
  // Batak-specific
  highestBid: number;
  bidderSeat: number | null;
  trumpSuit: CardSuit | null;
  trumpBroken: boolean;
  currentTrick: TrickCard[];
  lastTrick: TrickCard[];
  lastTrickWinnerSeat: number | null;
  winnerText: string | null;
}

export class CardServer implements IGameModule {
  public readonly gameTypes: MiniGameType[] = ['pisti', 'batak'];
  private readonly tables = new Map<string, CardTable>();

  constructor() {
    this.createTable('pisti-1', 'pisti', 'Pişti Masası', 4);
    this.createTable('batak-1', 'batak', 'Batak Masası', 4);
  }

  private createTable(tableId: string, gameType: 'pisti' | 'batak', label?: string, maxPlayers = 4): CardTable {
    const table: CardTable = {
      tableId,
      gameType,
      label: label ?? (gameType === 'pisti' ? `Pişti Masası (${tableId})` : `Batak Masası (${tableId})`),
      maxPlayers,
      status: 'waiting',
      phase: 'waiting',
      seats: new Array<CardSeat | null>(maxPlayers).fill(null),
      hostPlayerId: null,
      deck: [],
      dealerSeat: 0,
      turnSeat: 0,
      roundNumber: 0,
      lastAction: 'Arkadaşların bekleniyor...',
      centerPile: [],
      lastCapturerSeat: null,
      lastPistiEvent: null,
      lastSweepEvent: null,
      highestBid: 0,
      bidderSeat: null,
      trumpSuit: null,
      trumpBroken: false,
      currentTrick: [],
      lastTrick: [],
      lastTrickWinnerSeat: null,
      winnerText: null,
    };
    this.tables.set(tableId, table);
    return table;
  }

  private getOrCreateTable(tableId: string, gameType: MiniGameType): CardTable {
    const existing = this.tables.get(tableId);
    if (existing) return existing;
    const type: 'pisti' | 'batak' = gameType === 'batak' ? 'batak' : 'pisti';
    return this.createTable(tableId, type);
  }

  private occupiedSeats(table: CardTable): CardSeat[] {
    return table.seats.filter((s): s is CardSeat => s !== null).sort((a, b) => a.seatIndex - b.seatIndex);
  }

  private findSeatByPlayer(table: CardTable, playerId: string): CardSeat | null {
    return table.seats.find((s) => s?.playerId === playerId) ?? null;
  }

  private nextOccupiedSeat(table: CardTable, fromSeat: number): number {
    for (let offset = 1; offset <= table.maxPlayers; offset++) {
      const idx = (fromSeat + offset) % table.maxPlayers;
      if (table.seats[idx] !== null) return idx;
    }
    return fromSeat;
  }

  private allPlayerIds(table: CardTable): string[] {
    return this.occupiedSeats(table).map((s) => s.playerId);
  }

  join(
    tableId: string,
    gameType: MiniGameType,
    playerId: string,
    playerName: string,
    preferredSeat?: number
  ): { ok: true; seatIndex: number } | { ok: false; message: string } {
    const table = this.getOrCreateTable(tableId, gameType);
    const existing = this.findSeatByPlayer(table, playerId);
    if (existing) {
      existing.name = playerName;
      existing.connected = true;
      existing.disconnectedAtMs = null;
      return { ok: true, seatIndex: existing.seatIndex };
    }

    if (table.status === 'playing') {
      return { ok: false, message: 'Bu masada oyun sürüyor. Yeni eli bekle.' };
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
      return { ok: false, message: 'Bu masa dolu.' };
    }

    table.seats[chosenSeat] = {
      seatIndex: chosenSeat,
      playerId,
      name: playerName,
      connected: true,
      disconnectedAtMs: null,
      hand: [],
      captured: [],
      pistiCount: 0,
      jackPistiCount: 0,
      tricksWon: 0,
      bid: null,
      score: 0,
      lastRoundDelta: 0,
    };
    if (!table.hostPlayerId) table.hostPlayerId = playerId;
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

    if (table.status === 'playing') {
      table.status = 'waiting';
      table.phase = 'waiting';
      table.deck = [];
      table.centerPile = [];
      table.currentTrick = [];
      table.lastAction = `${seat.name} masadan ayrıldı. Arkadaşını bekle.`;
      for (const s of remaining) {
        s.hand = [];
        s.bid = null;
      }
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

  // ==================== PİŞTİ ====================

  private startPistiRound(table: CardTable, resetScores: boolean): void {
    const players = this.occupiedSeats(table);
    const shuffled = cryptoShuffle(createCardDeck());

    for (const s of players) {
      s.hand = [];
      s.captured = [];
      s.pistiCount = 0;
      s.jackPistiCount = 0;
      s.lastRoundDelta = 0;
      if (resetScores) s.score = 0;
    }

    // 4 cards to center (bottom 3 face-down, top 1 face-up)
    table.centerPile = shuffled.splice(0, 4);
    for (const s of players) {
      s.hand = shuffled.splice(0, 4);
    }

    table.deck = shuffled;
    table.status = 'playing';
    table.phase = 'playing';
    table.lastCapturerSeat = null;
    table.lastPistiEvent = null;
    table.lastSweepEvent = null;
    table.winnerText = null;
    table.roundNumber = resetScores ? 1 : table.roundNumber + 1;
    table.dealerSeat = this.nextOccupiedSeat(table, table.dealerSeat);
    table.turnSeat = this.nextOccupiedSeat(table, table.dealerSeat);

    const top = table.centerPile[table.centerPile.length - 1];
    table.lastAction = `Pişti başladı! Yerdeki açık kart ${cardLabel(top)}. Sıra ${table.seats[table.turnSeat]?.name}.`;
  }

  private handlePistiPlay(table: CardTable, seat: CardSeat, cardId: string): { ok: boolean; error?: string } {
    const idx = seat.hand.findIndex((c) => c.id === cardId);
    if (idx === -1) return { ok: false, error: 'Kart elinde bulunamadı.' };

    const [played] = seat.hand.splice(idx, 1);
    const top = table.centerPile.length > 0 ? table.centerPile[table.centerPile.length - 1] : null;
    let captured = false;

    if (top) {
      const isMatch = top.rank === played.rank;
      const isJackSweep = played.rank === 11;

      if (isMatch || isJackSweep) {
        captured = true;
        const isPisti = isMatch && table.centerPile.length === 1;
        const isJackPisti = isPisti && played.rank === 11;
        const sweepCount = table.centerPile.length + 1;

        seat.captured.push(...table.centerPile, played);
        table.centerPile = [];
        table.lastCapturerSeat = seat.seatIndex;
        table.lastSweepEvent = {
          seatIndex: seat.seatIndex,
          playerName: seat.name,
          count: sweepCount,
          ts: Date.now(),
        };

        if (isPisti) {
          if (isJackPisti) seat.jackPistiCount += 1;
          else seat.pistiCount += 1;
          const pts = isJackPisti ? 20 : 10;
          table.lastPistiEvent = {
            seatIndex: seat.seatIndex,
            playerName: seat.name,
            isJack: isJackPisti,
            points: pts,
            ts: Date.now(),
          };
          table.lastAction = isJackPisti
            ? `VALE PİŞTİSİ! ${seat.name} +20 puan kaptı!`
            : `PİŞTİ! ${seat.name} ${cardLabel(played)} ile +10 puan kaptı!`;
        } else {
          table.lastAction = isJackSweep
            ? `${seat.name} Vale (${cardLabel(played)}) ile yerdeki ${sweepCount} kartı süpürdü!`
            : `${seat.name} ${cardLabel(played)} ile yerdeki ${sweepCount} kartı topladı.`;
        }
      }
    }

    if (!captured) {
      table.centerPile.push(played);
      table.lastAction = `${seat.name} yere ${cardLabel(played)} attı.`;
    }

    // Advance turn or deal next 4 cards or end round
    const players = this.occupiedSeats(table);
    const allEmpty = players.every((s) => s.hand.length === 0);

    if (allEmpty) {
      if (table.deck.length >= players.length * 4) {
        for (const s of players) {
          s.hand = table.deck.splice(0, 4);
        }
        table.turnSeat = this.nextOccupiedSeat(table, table.dealerSeat);
        table.lastAction += ' Yeni 4\'er kart dağıtıldı!';
      } else {
        this.finishPistiRound(table);
      }
    } else {
      table.turnSeat = this.nextOccupiedSeat(table, seat.seatIndex);
    }

    return { ok: true };
  }

  private finishPistiRound(table: CardTable): void {
    const players = this.occupiedSeats(table);
    if (table.centerPile.length > 0 && table.lastCapturerSeat !== null) {
      const lastCap = table.seats[table.lastCapturerSeat];
      if (lastCap) {
        lastCap.captured.push(...table.centerPile);
        table.centerPile = [];
      }
    }

    // Calculate card majority bonus (+3)
    let maxCards = -1;
    let maxCount = 0;
    let majoritySeat: CardSeat | null = null;
    for (const s of players) {
      if (s.captured.length > maxCards) {
        maxCards = s.captured.length;
        maxCount = 1;
        majoritySeat = s;
      } else if (s.captured.length === maxCards) {
        maxCount += 1;
      }
    }

    for (const s of players) {
      let delta = scorePistiCaptured(s.captured);
      delta += s.pistiCount * 10 + s.jackPistiCount * 20;
      if (maxCount === 1 && majoritySeat?.playerId === s.playerId) {
        delta += 3;
      }
      s.lastRoundDelta = delta;
      s.score += delta;
    }

    table.status = 'finished';
    table.phase = 'finished';

    if (players.length === 4) {
      const t02 = (table.seats[0]?.score ?? 0) + (table.seats[2]?.score ?? 0);
      const t13 = (table.seats[1]?.score ?? 0) + (table.seats[3]?.score ?? 0);
      if (t02 > t13) {
        table.winnerText = `${table.seats[0]?.name} & ${table.seats[2]?.name} önde (${t02} - ${t13})`;
      } else if (t13 > t02) {
        table.winnerText = `${table.seats[1]?.name} & ${table.seats[3]?.name} önde (${t13} - ${t02})`;
      } else {
        table.winnerText = `Takımlar berabere! (${t02} - ${t13})`;
      }
    } else {
      const sorted = [...players].sort((a, b) => b.score - a.score);
      table.winnerText =
        sorted.length >= 2 && sorted[0].score === sorted[1].score
          ? `Berabere! (${sorted[0].score} puan)`
          : `${sorted[0]?.name} kazandı! (${sorted[0]?.score} puan)`;
    }

    table.lastAction = `El bitti! ${table.winnerText}`;
  }

  // ==================== BATAK (İHALELİ) ====================

  private startBatakRound(table: CardTable, resetScores: boolean): void {
    const players = this.occupiedSeats(table);
    const shuffled = cryptoShuffle(createCardDeck());

    for (const s of players) {
      s.hand = shuffled
        .splice(0, 13)
        .sort((a, b) => {
          const suitDiff = SUITS.indexOf(a.suit) - SUITS.indexOf(b.suit);
          if (suitDiff !== 0) return suitDiff;
          return batakPower(b.rank) - batakPower(a.rank);
        });
      s.tricksWon = 0;
      s.bid = null;
      s.lastRoundDelta = 0;
      if (resetScores) s.score = 0;
    }

    table.deck = [];
    table.status = 'playing';
    table.phase = 'bidding';
    table.highestBid = 0;
    table.bidderSeat = null;
    table.trumpSuit = null;
    table.trumpBroken = false;
    table.currentTrick = [];
    table.lastTrick = [];
    table.lastTrickWinnerSeat = null;
    table.winnerText = null;
    table.roundNumber = resetScores ? 1 : table.roundNumber + 1;
    table.dealerSeat = this.nextOccupiedSeat(table, table.dealerSeat);
    table.turnSeat = this.nextOccupiedSeat(table, table.dealerSeat);
    table.lastAction = `Batak ihalesi başladı! İlk teklif ${table.seats[table.turnSeat]?.name} oyuncusunda (5-13 veya Pas).`;
  }

  private getBatakLegalCardIds(table: CardTable, seat: CardSeat): string[] {
    if (table.phase !== 'playing' || !table.trumpSuit) return [];
    const trump = table.trumpSuit;
    const hand = seat.hand;
    if (hand.length === 0) return [];

    // Leading the trick
    if (table.currentTrick.length === 0) {
      if (table.trumpBroken) {
        return hand.map((c) => c.id);
      }
      const nonTrumps = hand.filter((c) => c.suit !== trump);
      return (nonTrumps.length > 0 ? nonTrumps : hand).map((c) => c.id);
    }

    const leadSuit = table.currentTrick[0].card.suit;
    const sameSuit = hand.filter((c) => c.suit === leadSuit);
    const trumpsPlayed = table.currentTrick.filter((t) => t.card.suit === trump);
    const highestTrumpInTrick =
      trumpsPlayed.length > 0 ? Math.max(...trumpsPlayed.map((t) => batakPower(t.card.rank))) : -1;

    // Must follow suit
    if (sameSuit.length > 0) {
      if (leadSuit === trump || highestTrumpInTrick === -1) {
        const currentHigh = Math.max(
          ...table.currentTrick.filter((t) => t.card.suit === leadSuit).map((t) => batakPower(t.card.rank))
        );
        const higher = sameSuit.filter((c) => batakPower(c.rank) > currentHigh);
        return (higher.length > 0 ? higher : sameSuit).map((c) => c.id);
      }
      // Opponent already trumped a non-trump lead — any card of leadSuit is legal
      return sameSuit.map((c) => c.id);
    }

    // Void in leadSuit -> must play trump if possible
    const myTrumps = hand.filter((c) => c.suit === trump);
    if (myTrumps.length > 0) {
      if (highestTrumpInTrick !== -1) {
        const higherTrumps = myTrumps.filter((c) => batakPower(c.rank) > highestTrumpInTrick);
        return (higherTrumps.length > 0 ? higherTrumps : myTrumps).map((c) => c.id);
      }
      return myTrumps.map((c) => c.id);
    }

    // Void in both leadSuit and trump -> any card
    return hand.map((c) => c.id);
  }

  private handleBatakBid(table: CardTable, seat: CardSeat, bidRaw: unknown): { ok: boolean; error?: string } {
    if (table.phase !== 'bidding') return { ok: false, error: 'İhale aşaması bitti.' };

    const isPass = bidRaw === 'pass' || bidRaw === 0;
    if (isPass) {
      seat.bid = 0;
      table.lastAction = `${seat.name} pas geçti.`;
    } else {
      const bid = Number(bidRaw);
      if (!Number.isInteger(bid) || bid < 5 || bid > 13) {
        return { ok: false, error: 'Teklif 5 ile 13 arasında olmalı.' };
      }
      if (bid <= table.highestBid) {
        return { ok: false, error: `Teklif en az ${table.highestBid + 1} olmalı.` };
      }
      seat.bid = bid;
      table.highestBid = bid;
      table.bidderSeat = seat.seatIndex;
      table.lastAction = `${seat.name} ${bid} teklif verdi!`;
    }

    const players = this.occupiedSeats(table);
    const remainingBidders = players.filter((s) => s.bid === null);

    // If everyone has spoken:
    if (remainingBidders.length === 0) {
      if (table.bidderSeat === null) {
        this.startBatakRound(table, false);
        table.lastAction = 'Herkes pas geçti! Eller yeniden dağıtıldı.';
        return { ok: true };
      }
      table.phase = 'choose_trump';
      table.turnSeat = table.bidderSeat;
      table.lastAction = `${table.seats[table.bidderSeat]?.name} ihaleyi ${table.highestBid} ile aldı! Koz rengini seçsin.`;
      return { ok: true };
    }

    table.turnSeat = this.nextOccupiedSeat(table, seat.seatIndex);
    return { ok: true };
  }

  private handleBatakChooseTrump(table: CardTable, seat: CardSeat, suitRaw: unknown): { ok: boolean; error?: string } {
    if (table.phase !== 'choose_trump') return { ok: false, error: 'Şu anda koz seçimi yok.' };
    if (table.bidderSeat !== seat.seatIndex) return { ok: false, error: 'Koz rengini ihaleyi alan oyuncu seçer.' };
    const suit = String(suitRaw) as CardSuit;
    if (!SUITS.includes(suit)) return { ok: false, error: 'Geçersiz koz rengi.' };

    table.trumpSuit = suit;
    table.phase = 'playing';
    table.turnSeat = seat.seatIndex;
    table.lastAction = `${seat.name} kozu ${SUIT_SYMBOL[suit]} ${SUIT_LABEL_TR[suit]} seçti! İlk kartı atıyor.`;
    return { ok: true };
  }

  private handleBatakPlay(table: CardTable, seat: CardSeat, cardId: string): { ok: boolean; error?: string } {
    if (table.phase !== 'playing' || !table.trumpSuit) {
      return { ok: false, error: 'Oyun kart atma aşamasında değil.' };
    }
    const legalIds = this.getBatakLegalCardIds(table, seat);
    if (!legalIds.includes(cardId)) {
      return { ok: false, error: 'Batak kuralı gereği uygun (renk takip / büyütme / koz) kartı oynamalısın.' };
    }
    const idx = seat.hand.findIndex((c) => c.id === cardId);
    if (idx === -1) return { ok: false, error: 'Kart elinde bulunamadı.' };

    const [card] = seat.hand.splice(idx, 1);
    if (card.suit === table.trumpSuit) {
      table.trumpBroken = true;
    }

    table.currentTrick.push({
      seatIndex: seat.seatIndex,
      playerName: seat.name,
      card,
    });

    if (table.currentTrick.length < 4) {
      table.turnSeat = this.nextOccupiedSeat(table, seat.seatIndex);
      table.lastAction = `${seat.name} ${cardLabel(card)} oynadı.`;
      return { ok: true };
    }

    // Resolve trick
    const leadSuit = table.currentTrick[0].card.suit;
    const trump = table.trumpSuit;
    let winning = table.currentTrick[0];
    for (let i = 1; i < table.currentTrick.length; i++) {
      const challenger = table.currentTrick[i];
      const wTrump = winning.card.suit === trump;
      const cTrump = challenger.card.suit === trump;
      if (cTrump && !wTrump) {
        winning = challenger;
      } else if (cTrump === wTrump && challenger.card.suit === winning.card.suit) {
        if (batakPower(challenger.card.rank) > batakPower(winning.card.rank)) {
          winning = challenger;
        }
      } else if (!wTrump && challenger.card.suit === leadSuit && winning.card.suit !== leadSuit) {
        winning = challenger;
      }
    }

    const winSeat = table.seats[winning.seatIndex];
    if (winSeat) winSeat.tricksWon += 1;

    table.lastTrick = [...table.currentTrick];
    table.lastTrickWinnerSeat = winning.seatIndex;
    table.currentTrick = [];
    table.turnSeat = winning.seatIndex;
    table.lastAction = `Eli ${winning.playerName} (${cardLabel(winning.card)}) aldı!`;

    const allDone = this.occupiedSeats(table).every((s) => s.hand.length === 0);
    if (allDone) {
      this.finishBatakRound(table);
    }

    return { ok: true };
  }

  private finishBatakRound(table: CardTable): void {
    const contract = table.highestBid;
    const players = this.occupiedSeats(table);

    for (const s of players) {
      let delta = 0;
      if (s.seatIndex === table.bidderSeat) {
        delta = s.tricksWon >= contract ? s.tricksWon : -contract;
      } else {
        delta = s.tricksWon === 0 ? -contract : s.tricksWon;
      }
      s.lastRoundDelta = delta;
      s.score += delta;
    }

    const sorted = [...players].sort((a, b) => b.score - a.score);
    table.status = 'finished';
    table.phase = 'finished';
    table.winnerText = `${sorted[0]?.name} lider! (${sorted[0]?.score} puan)`;
    const bidder = table.bidderSeat !== null ? table.seats[table.bidderSeat] : null;
    const bidStatus =
      bidder && bidder.tricksWon >= contract
        ? `${bidder.name} ihaleyi (${contract}) tutturdu (+${bidder.tricksWon})!`
        : `${bidder?.name ?? 'İhaleci'} BATTI (-${contract})!`;
    table.lastAction = `El bitti! ${bidStatus}`;
  }

  // ==================== DISPATCH ====================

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

    if (act === 'start' || act === 'rematch' || act === 'next_round') {
      if (table.status === 'playing') {
        return { ok: false, error: 'Devam eden el bitmeden yeni el başlatılamaz.' };
      }
      const players = this.occupiedSeats(table);
      const resetScores = act === 'start' && table.status === 'waiting';

      if (table.gameType === 'pisti') {
        if (players.length !== 2 && players.length !== 4) {
          return {
            ok: false,
            error: `Pişti 2 veya 4 gerçek oyuncuyla oynanır (şu an ${players.length} kişi). Arkadaşını bekle!`,
          };
        }
        this.startPistiRound(table, resetScores || act === 'rematch');
        return { ok: true, notifyPlayers: this.allPlayerIds(table) };
      }

      // Batak strictly requires 4 real players
      if (players.length !== 4) {
        return {
          ok: false,
          error: `İhaleli Batak 4 gerçek oyuncuyla oynanır (şu an ${players.length}/4). Arkadaşlarını bekle!`,
        };
      }
      this.startBatakRound(table, resetScores || act === 'rematch');
      return { ok: true, notifyPlayers: this.allPlayerIds(table) };
    }

    if (table.status !== 'playing') {
      return { ok: false, error: 'Oyun henüz başlamadı.' };
    }

    if (table.turnSeat !== seat.seatIndex) {
      return { ok: false, error: 'Sıra sende değil.' };
    }

    if (table.gameType === 'pisti') {
      if (act === 'play_card') {
        const res = this.handlePistiPlay(table, seat, String(payload.cardId ?? ''));
        return res.ok ? { ok: true, notifyPlayers: this.allPlayerIds(table) } : res;
      }
      return { ok: false, error: `Bilinmeyen Pişti hamlesi: ${act}` };
    }

    // Batak
    if (act === 'bid') {
      const res = this.handleBatakBid(table, seat, payload.bid);
      return res.ok ? { ok: true, notifyPlayers: this.allPlayerIds(table) } : res;
    }
    if (act === 'choose_trump') {
      const res = this.handleBatakChooseTrump(table, seat, payload.suit);
      return res.ok ? { ok: true, notifyPlayers: this.allPlayerIds(table) } : res;
    }
    if (act === 'play_card') {
      const res = this.handleBatakPlay(table, seat, String(payload.cardId ?? ''));
      return res.ok ? { ok: true, notifyPlayers: this.allPlayerIds(table) } : res;
    }

    return { ok: false, error: `Bilinmeyen Batak hamlesi: ${act}` };
  }

  getTableSummaries(): GameTableSummary[] {
    return Array.from(this.tables.values()).map((t) => ({
      tableId: t.tableId,
      gameType: t.gameType,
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
   * Strictly player-scoped state. NEVER sends another player's private hand.
   */
  getStateForPlayer(tableId: string, playerId: string): Record<string, unknown> | null {
    const table = this.tables.get(tableId);
    if (!table) return null;

    const mySeat = this.findSeatByPlayer(table, playerId);
    const legalCardIds =
      mySeat && table.status === 'playing' && table.turnSeat === mySeat.seatIndex
        ? table.gameType === 'batak'
          ? this.getBatakLegalCardIds(table, mySeat)
          : mySeat.hand.map((c) => c.id)
        : [];

    const seats = table.seats.map((s, idx) => {
      if (!s) {
        return {
          seatIndex: idx,
          occupied: false,
          playerId: null,
          name: null,
          connected: false,
          disconnectedAtMs: null,
          cardCount: 0,
          isTurn: false,
          score: 0,
          lastRoundDelta: 0,
          capturedCount: 0,
          pistiCount: 0,
          jackPistiCount: 0,
          tricksWon: 0,
          bid: null,
          isBidder: false,
        };
      }
      return {
        seatIndex: idx,
        occupied: true,
        playerId: s.playerId,
        name: s.name,
        connected: s.connected,
        disconnectedAtMs: s.disconnectedAtMs,
        // ONLY card count — NEVER hand array!
        cardCount: s.hand.length,
        isTurn: table.status === 'playing' && table.turnSeat === idx,
        score: s.score,
        lastRoundDelta: s.lastRoundDelta,
        capturedCount: s.captured.length,
        pistiCount: s.pistiCount,
        jackPistiCount: s.jackPistiCount,
        tricksWon: s.tricksWon,
        bid: s.bid,
        isBidder: table.bidderSeat === idx,
      };
    });

    return {
      tableId: table.tableId,
      gameType: table.gameType,
      label: table.label,
      status: table.status,
      phase: table.phase,
      roundNumber: table.roundNumber,
      seatIndex: mySeat ? mySeat.seatIndex : null,
      turnSeat: table.turnSeat,
      isMyTurn: Boolean(mySeat && table.status === 'playing' && table.turnSeat === mySeat.seatIndex),
      deckCount: table.deck.length,
      myHand: mySeat ? mySeat.hand.map((c) => ({ ...c })) : [],
      legalCardIds,
      seats,
      lastAction: table.lastAction,
      winnerText: table.winnerText,
      // Pişti fields
      centerCount: table.centerPile.length,
      centerTopCard: table.centerPile.length > 0 ? table.centerPile[table.centerPile.length - 1] : null,
      lastPistiEvent: table.lastPistiEvent,
      lastSweepEvent: table.lastSweepEvent,
      // Batak fields
      highestBid: table.highestBid,
      bidderSeat: table.bidderSeat,
      trumpSuit: table.trumpSuit,
      trumpBroken: table.trumpBroken,
      currentTrick: table.currentTrick,
      lastTrick: table.lastTrick,
      lastTrickWinnerSeat: table.lastTrickWinnerSeat,
    };
  }
}
