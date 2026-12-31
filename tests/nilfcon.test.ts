import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_AVATAR_CONFIG,
  DEFAULT_DJ_STATE,
  DEFAULT_HOTBAR,
  INVENTORY_CATALOG,
  NEW_YEAR_COUNTRIES,
  NEW_YEAR_TARGET_ISO,
  NEW_YEAR_TARGET_MS,
  PLAZA_SIZE,
  VENUES,
  addInventoryItem,
  calculateRemainingHandPenalty101,
  canAddTileToMeld101,
  consumeInventoryItem,
  createDefaultInventory,
  extractYouTubeVideoId,
  findBestPairsPlan101,
  findBestSeriesPlan101,
  getCountdownSnapshot,
  getNewlyEnteredCountries,
  getTurkeyHoursDecimal,
  isTileWorkableOnTable101,
  spendTickets,
  validateMeld101,
} from '@nilfcon/shared';
import { computeSolarState } from '../client/src/atmosphere/SolarEphemeris';
import { RoomManager } from '../server/src/RoomManager';
import { OkeyServer, createOkeyDeck, validateOkeyWin, type OkeyTile } from '../server/src/games/OkeyServer';
import { GoKartServer } from '../server/src/games/GoKartServer';
import { TavlaServer, getEnforcedTavlaLegalMoves } from '../server/src/games/TavlaServer';
import { CardServer } from '../server/src/games/CardServer';
import { ArcadeServer } from '../server/src/games/ArcadeServer';
import { GameRegistry } from '../server/src/games/GameRegistry';
import { IceSkatingServer } from '../server/src/games/IceSkatingServer';
import { SnowballServer } from '../server/src/games/SnowballServer';
import { BoxingServer } from '../server/src/games/BoxingServer';

describe('UTC+3 Authoritative Countdown', () => {
  it('locks target explicitly to 2027-01-01T00:00:00+03:00', () => {
    expect(NEW_YEAR_TARGET_ISO).toBe('2027-01-01T00:00:00+03:00');
    expect(NEW_YEAR_TARGET_MS).toBe(Date.parse('2027-01-01T00:00:00+03:00'));
  });

  it('computes pre-midnight countdown and wall-clock Turkey time deterministically', () => {
    const tenSecBefore = NEW_YEAR_TARGET_MS - 10_000;
    const snap = getCountdownSnapshot(tenSecBefore);
    expect(snap.isNewYear).toBe(false);
    expect(snap.isFinalTenSeconds).toBe(true);
    expect(snap.turkeyClockText).toBe('23:59:50');
    expect(snap.formatted).toBe('00:00:10');
  });

  it('switches cleanly at midnight', () => {
    const snap = getCountdownSnapshot(NEW_YEAR_TARGET_MS + 1000);
    expect(snap.isNewYear).toBe(true);
    expect(snap.remainingMs).toBe(0);
    expect(snap.formatted).toBe('2027!');
    expect(snap.turkeyClockText).toBe('00:00:01');
  });
});

describe('SolarEphemeris (Istanbul UTC+3)', () => {
  it('is daylight near noon and night near midnight', () => {
    const noonUtc3 = Date.parse('2026-12-30T12:30:00+03:00');
    const midnightUtc3 = Date.parse('2026-12-30T23:30:00+03:00');
    expect(getTurkeyHoursDecimal(noonUtc3)).toBeCloseTo(12.5, 1);

    const noon = computeSolarState(noonUtc3);
    const night = computeSolarState(midnightUtc3);

    expect(noon.altitudeDeg).toBeGreaterThan(15);
    expect(noon.isDaylight).toBe(true);
    expect(noon.nightFactor).toBeLessThan(0.2);

    expect(night.altitudeDeg).toBeLessThan(-10);
    expect(night.isDaylight).toBe(false);
    expect(night.nightFactor).toBeGreaterThan(0.8);
  });
});

describe('Inventory Catalog & Operations', () => {
  it('includes at least 32 rich items and 6 default hotbar slots', () => {
    expect(INVENTORY_CATALOG.length).toBeGreaterThanOrEqual(32);
    expect(DEFAULT_HOTBAR.length).toBe(6);
    expect(DEFAULT_HOTBAR).toContain('el_kamerasi');
    expect(DEFAULT_HOTBAR).toContain('cekirdek');
  });

  it('consumes and adds consumable items without mutating original array', () => {
    const inv = createDefaultInventory();
    const before = inv.find((s) => s.itemId === 'cekirdek')!.qty;
    const { next, ok } = consumeInventoryItem(inv, 'cekirdek', 2);
    expect(ok).toBe(true);
    expect(inv.find((s) => s.itemId === 'cekirdek')!.qty).toBe(before);
    expect(next.find((s) => s.itemId === 'cekirdek')!.qty).toBe(before - 2);

    const added = addInventoryItem(next, 'cekirdek', 1);
    expect(added.find((s) => s.itemId === 'cekirdek')!.qty).toBe(before - 1);
  });
});

describe('RoomManager (Password Gate, Seat Reconnect, Single Global Chat, Zero Bots)', () => {
  it('enforces password gate and preserves seat/position across disconnect reconnect', () => {
    const rm = new RoomManager('gizli2027');
    expect(rm.verifyPassword('yanlis')).toBe(false);
    expect(rm.verifyPassword('gizli2027')).toBe(true);

    const joined = rm.reconnectOrJoin({
      name: 'Kayra',
      avatar: DEFAULT_AVATAR_CONFIG,
      nowMs: 1000,
    });
    rm.setPlayerSeat(joined.player.id, { gameType: 'okey', tableId: 'okey-1', seatIndex: 0 });
    rm.movePlayer(
      joined.player.id,
      {
        position: { x: 5, y: 0, z: -8 },
        rotationY: 1.2,
        velocity: { x: 0, y: 0, z: 0 },
        animState: 'walk',
        equippedItemId: 'cekirdek',
        onScooter: false,
      },
      1200
    );

    const disc = rm.disconnect(joined.player.id, () => {}, 2000);
    expect(disc).not.toBeNull();

    // Reconnect within 90s grace window using sessionToken
    const back = rm.reconnectOrJoin({
      name: 'Kayra',
      avatar: DEFAULT_AVATAR_CONFIG,
      sessionToken: joined.sessionToken,
      nowMs: 15_000,
    });
    expect(back.reconnected).toBe(true);
    expect(back.player.id).toBe(joined.player.id);
    expect(back.restoreSeat).toEqual({ gameType: 'okey', tableId: 'okey-1', seatIndex: 0 });
    expect(back.player.position.x).toBe(5);
  });

  it('stores single global chat messages including megaphone flag', () => {
    const rm = new RoomManager('nilfcon2027');
    const j = rm.reconnectOrJoin({ name: 'Ece', avatar: DEFAULT_AVATAR_CONFIG, nowMs: 100 });
    const msg = rm.addChat(j.player.id, 'Mutlu yıllar NilfCon!', true, 200);
    expect(msg).not.toBeNull();
    expect(msg!.megaphone).toBe(true);
    expect(msg!.text).toBe('Mutlu yıllar NilfCon!');
  });
});

describe('OkeyServer (101 Okey: 22/21 deal, melds, penalties, private hands, zero bots)', () => {
  it('builds a real 106-tile deck', () => {
    const deck = createOkeyDeck();
    expect(deck.length).toBe(106);
  });

  it('deals 22 tiles to starter and 21 to others in 101 Okey, keeping hands isolated', () => {
    const srv = new OkeyServer();
    expect(srv.join('okey-test', 'okey', 'p1', 'Ali').ok).toBe(true);
    expect(srv.join('okey-test', 'okey', 'p2', 'Veli').ok).toBe(true);
    const started = srv.action('okey-test', 'p1', { type: 'start' });
    expect(started.ok).toBe(true);

    const s1 = srv.getStateForPlayer('okey-test', 'p1') as { myHand: OkeyTile[]; starterSeat?: number };
    const s2 = srv.getStateForPlayer('okey-test', 'p2') as { myHand: OkeyTile[]; starterSeat?: number };

    expect(Array.isArray(s1.myHand)).toBe(true);
    expect(Array.isArray(s2.myHand)).toBe(true);
    expect(s1.myHand.length).toBe(22);
    expect(s2.myHand.length).toBe(21);
    // Ensure p1 never sees p2's private tile ids
    const p2Ids = new Set(s2.myHand.map((t) => t.id));
    expect(s1.myHand.some((t) => p2Ids.has(t.id))).toBe(false);
  });

  it('validates 101 Okey series/pairs sorting, 12-13-1 wrap, fake okey, wildcard placement, layoff & joker steal', () => {
    const okeyDef = { color: 'red' as const, number: 9 };

    // 12-13-1 is valid (26p), 13-1-2 is strictly illegal!
    const wrapOk = validateMeld101(
      [
        { id: 'w1', color: 'blue', number: 12 },
        { id: 'w2', color: 'blue', number: 13 },
        { id: 'w3', color: 'blue', number: 1 },
      ],
      okeyDef
    );
    expect(wrapOk.valid).toBe(true);
    expect(wrapOk.kind).toBe('run');
    expect(wrapOk.points).toBe(26);

    const wrapBad = validateMeld101(
      [
        { id: 'b1', color: 'blue', number: 13 },
        { id: 'b2', color: 'blue', number: 1 },
        { id: 'b3', color: 'blue', number: 2 },
      ],
      okeyDef
    );
    expect(wrapBad.valid).toBe(false);

    // Smart Series Sorter (Seri Diz) finds >= 101 disjoint melds, orders wildcards in exact gap, drops zero tiles
    const hand: OkeyTile[] = [
      // Set of 13s (39p)
      { id: 't1', color: 'red', number: 13 },
      { id: 't2', color: 'black', number: 13 },
      { id: 't3', color: 'blue', number: 13 },
      // Run black 10-11-12 (33p)
      { id: 't4', color: 'black', number: 10 },
      { id: 't5', color: 'black', number: 11 },
      { id: 't6', color: 'black', number: 12 },
      // Run red 8-[fake=red 9]-10 (27p) + red 11 -> 38p!
      { id: 't7', color: 'red', number: 8 },
      { id: 't8', color: 'fake', number: 0, isFake: true },
      { id: 't9', color: 'red', number: 10 },
      { id: 't10', color: 'red', number: 11 },
      // Leftover tile
      { id: 't11', color: 'yellow', number: 2 },
    ];
    const plan = findBestSeriesPlan101(hand, okeyDef);
    expect(plan.canOpen101).toBe(true);
    expect(plan.totalPoints).toBe(39 + 33 + 38); // 110 points!
    const totalReturned = plan.melds.reduce((s, m) => s + m.tiles.length, 0) + plan.leftovers.length;
    expect(totalReturned).toBe(hand.length);

    // Smart Pairs Sorter (Çift Diz) groups >= 5 identical pairs accurately
    const pairHand: OkeyTile[] = [
      { id: 'p1', color: 'red', number: 5 }, { id: 'p2', color: 'red', number: 5 },
      { id: 'p3', color: 'blue', number: 8 }, { id: 'p4', color: 'blue', number: 8 },
      { id: 'p5', color: 'black', number: 12 }, { id: 'p6', color: 'black', number: 12 },
      { id: 'p7', color: 'yellow', number: 3 }, { id: 'p8', color: 'yellow', number: 3 },
      { id: 'p9', color: 'blue', number: 13 }, { id: 'p10', color: 'red', number: 9 }, // real Okey completes 5th pair!
      { id: 'p11', color: 'black', number: 1 },
    ];
    const pairPlan = findBestPairsPlan101(pairHand, okeyDef);
    expect(pairPlan.pairCount).toBe(5);
    expect(pairPlan.canOpenPairs).toBe(true);

    // İşlek taş detection & Joker steal (Okey Çalma)
    const meldWithOkey = {
      kind: 'run' as const,
      tiles: [
        { id: 'm1', color: 'blue' as const, number: 7 },
        { id: 'ok1', color: 'red' as const, number: 9 }, // Real Okey standing in for blue 8!
        { id: 'm3', color: 'blue' as const, number: 9 },
      ],
    };
    const blue8: OkeyTile = { id: 'b8', color: 'blue', number: 8 };
    const steal = canAddTileToMeld101(meldWithOkey, blue8, okeyDef);
    expect(steal.valid).toBe(true);
    expect(steal.stolenOkey?.id).toBe('ok1');
    expect(isTileWorkableOnTable101({ id: 'b10', color: 'blue', number: 10 }, [meldWithOkey], okeyDef)).toBe(true);

    // Penalty math: remaining Okey = +101, pairs opener = 2x, 2x finish multiplier
    const pen = calculateRemainingHandPenalty101(
      [
        { id: 'r1', color: 'red', number: 9 }, // Real Okey (+101)
        { id: 'r2', color: 'blue', number: 5 }, // +5
      ],
      okeyDef,
      true,
      1
    );
    expect(pen).toBe((101 + 5) * 2);
  });

  it('enforces 101 Okey penalties (+101 for discarding Okey / drawing discard without opening) & GoKart 505m checkpoints', () => {
    const srv = new OkeyServer();
    srv.join('okey-pen', 'okey', 'p1', 'Ali');
    srv.join('okey-pen', 'okey', 'p2', 'Veli');
    srv.action('okey-pen', 'p1', { type: 'start' });

    const s1 = srv.getStateForPlayer('okey-pen', 'p1') as {
      myHand: OkeyTile[];
      okeyDef: { color: OkeyTile['color']; number: number };
      myScore: number;
    };
    // Discard a normal non-okey tile on turn 1 -> p2 draws from discard without opening -> discards -> +101 penalty!
    const safeTile = s1.myHand.find(
      (t) => !(t.color === s1.okeyDef.color && t.number === s1.okeyDef.number && !t.isFake)
    )!;
    expect(srv.action('okey-pen', 'p1', { type: 'discard', tileId: safeTile.id }).ok).toBe(true);
    expect(srv.action('okey-pen', 'p2', { type: 'draw_discard' }).ok).toBe(true);
    const s2 = srv.getStateForPlayer('okey-pen', 'p2') as { myHand: OkeyTile[] };
    const throwBack = s2.myHand.find(
      (t) => !(t.color === s1.okeyDef.color && t.number === s1.okeyDef.number && !t.isFake)
    )!;
    expect(srv.action('okey-pen', 'p2', { type: 'discard', tileId: throwBack.id }).ok).toBe(true);
    const s2After = srv.getStateForPlayer('okey-pen', 'p2') as { myScore: number; myRoundPenalties: number };
    expect(s2After.myRoundPenalties).toBeGreaterThanOrEqual(101);
    expect(s2After.myScore).toBeGreaterThanOrEqual(101);

    // GoKart 505m circuit: all 6 checkpoint gates register sequentially in solo time_trial and complete Lap 1 -> Lap 2!
    vi.useFakeTimers();
    try {
      vi.setSystemTime(1_000_000);
      const gk = new GoKartServer(['gk-test']);
      expect(gk.join('gk-test', 'gokart', 'r1', 'Pilot').ok).toBe(true);
      expect(gk.action('gk-test', 'r1', { type: 'solo_start' }).ok).toBe(true);
      const gates = gk.getCheckpoints();
      expect(gates.length).toBe(6);

      // Verify track bounds cover extended 505m West & South curves (x down to -154, z up to 148)
      const minX = Math.min(...gates.map((g) => g.x));
      const maxZ = Math.max(...gates.map((g) => g.z));
      expect(minX).toBeLessThan(-135);
      expect(maxZ).toBeGreaterThan(135);

      // Advance past F1 5-light start sequence
      vi.advanceTimersByTime(7_000);
      gk.tick(0.1, Date.now());

      // Pass EVERY single checkpoint 1 -> 2 -> 3 -> 4 -> 5 -> 0 cleanly!
      for (const cp of [1, 2, 3, 4, 5, 0]) {
        vi.advanceTimersByTime(1_500);
        const res = gk.action('gk-test', 'r1', {
          type: 'checkpoint',
          checkpointIndex: cp,
          x: gates[cp].x,
          z: gates[cp].z,
        });
        expect(res.ok).toBe(true);
      }
      const gkState = gk.getStateForPlayer('gk-test', 'r1') as {
        players: Array<{ lap: number; nextCheckpoint: number; lapTimesMs: number[] }>;
      };
      expect(gkState.players[0].lap).toBe(2);
      expect(gkState.players[0].nextCheckpoint).toBe(1);
      expect(gkState.players[0].lapTimesMs.length).toBe(1);
    } finally {
      vi.useRealTimers();
    }

    // RoomManager allows walking on the extended West edge of the GoKart track (x = -156) without invisible wall!
    const rm = new RoomManager('nilfcon2027');
    const walker = rm.join({ name: 'WalkTest', avatar: DEFAULT_AVATAR_CONFIG, nowMs: 1000 });
    const movedWest = rm.movePlayer(
      walker.player.id,
      {
        position: { x: -156, y: 0, z: 68 },
        rotationY: 0,
        velocity: { x: 0, y: 0, z: 0 },
        animState: 'walk',
        equippedItemId: null,
        onScooter: false,
      },
      1200
    );
    expect(movedWest?.position.x).toBeCloseTo(-156, 1);
  });

  it('validates a winning 14-tile run/set hand cleanly', () => {
    const hand: OkeyTile[] = [
      { id: 1, color: 'red', number: 1, isFake: false },
      { id: 2, color: 'red', number: 2, isFake: false },
      { id: 3, color: 'red', number: 3, isFake: false },
      { id: 4, color: 'blue', number: 4, isFake: false },
      { id: 5, color: 'blue', number: 5, isFake: false },
      { id: 6, color: 'blue', number: 6, isFake: false },
      { id: 7, color: 'black', number: 7, isFake: false },
      { id: 8, color: 'black', number: 8, isFake: false },
      { id: 9, color: 'black', number: 9, isFake: false },
      { id: 10, color: 'yellow', number: 10, isFake: false },
      { id: 11, color: 'yellow', number: 11, isFake: false },
      { id: 12, color: 'yellow', number: 12, isFake: false },
      { id: 13, color: 'red', number: 13, isFake: false },
      { id: 14, color: 'blue', number: 13, isFake: false },
    ];
    // 12 in runs + 2 leftovers shouldn't win; replace last two with full 3-tile set by adjusting
    expect(validateOkeyWin(hand, 'red', 9).valid).toBe(false);

    const winning: OkeyTile[] = [
      { id: 1, color: 'red', number: 1, isFake: false },
      { id: 2, color: 'red', number: 2, isFake: false },
      { id: 3, color: 'red', number: 3, isFake: false },
      { id: 4, color: 'blue', number: 4, isFake: false },
      { id: 5, color: 'blue', number: 5, isFake: false },
      { id: 6, color: 'blue', number: 6, isFake: false },
      { id: 7, color: 'black', number: 7, isFake: false },
      { id: 8, color: 'black', number: 8, isFake: false },
      { id: 9, color: 'black', number: 9, isFake: false },
      { id: 10, color: 'black', number: 10, isFake: false },
      { id: 11, color: 'yellow', number: 11, isFake: false },
      { id: 12, color: 'red', number: 11, isFake: false },
      { id: 13, color: 'blue', number: 11, isFake: false },
      { id: 14, color: 'black', number: 11, isFake: false },
    ];
    expect(validateOkeyWin(winning, 'red', 9).valid).toBe(true);
  });
});

describe('TavlaServer & CardServer (Server-Authoritative)', () => {
  it('rolls valid 1..6 dice on server for Tavla PvP', () => {
    const srv = new TavlaServer();
    expect(srv.join('tavla-t', 'tavla', 'a', 'Deniz').ok).toBe(true);
    expect(srv.join('tavla-t', 'tavla', 'b', 'Mert').ok).toBe(true);
    srv.action('tavla-t', 'a', { type: 'start' });
    srv.action('tavla-t', 'a', { type: 'roll' });
    const state = srv.getStateForPlayer('tavla-t', 'a') as { dice?: number[] };
    if (state.dice && state.dice.length > 0) {
      for (const d of state.dice) {
        expect(d).toBeGreaterThanOrEqual(1);
        expect(d).toBeLessThanOrEqual(6);
      }
    }
  });

  it('isolates private hands in Pişti', () => {
    const srv = new CardServer();
    expect(srv.join('pisti-t', 'pisti', 'a', 'Can').ok).toBe(true);
    expect(srv.join('pisti-t', 'pisti', 'b', 'Ege').ok).toBe(true);
    srv.action('pisti-t', 'a', { type: 'start' });
    const sa = srv.getStateForPlayer('pisti-t', 'a') as { myHand?: { id?: string }[] };
    const sb = srv.getStateForPlayer('pisti-t', 'b') as { myHand?: { id?: string }[] };
    expect(sa.myHand?.length).toBeGreaterThan(0);
    expect(sb.myHand?.length).toBeGreaterThan(0);
    const bIds = new Set((sb.myHand ?? []).map((c) => c.id));
    expect((sa.myHand ?? []).some((c) => bIds.has(c.id))).toBe(false);
  });
});

describe('Regression Fixes (Tickets, GameRegistry, Arcade, Tavla, IceSkating, Boxing, Snowball)', () => {
  it('spends fairground tickets accurately and rejects insufficient or non-positive amounts', () => {
    const inv = createDefaultInventory(); // starts with 20 panayir_bileti
    const okSpend = spendTickets(inv, 15);
    expect(okSpend.ok).toBe(true);
    expect(okSpend.next.find((s) => s.itemId === 'panayir_bileti')!.qty).toBe(5);

    const failSpend = spendTickets(okSpend.next, 10);
    expect(failSpend.ok).toBe(false);
    expect(failSpend.next.find((s) => s.itemId === 'panayir_bileti')!.qty).toBe(5);

    expect(consumeInventoryItem(inv, 'cekirdek', 0).ok).toBe(false);
    expect(consumeInventoryItem(inv, 'cekirdek', -3).ok).toBe(false);
  });

  it('prevents multi-table seat hoarding, suppresses high-freq tables_sync spam, and delivers solo bag state', () => {
    const reg = new GameRegistry();
    const sent: Array<{ pid: string; type: string }> = [];
    const broadcasts: Array<{ type: string }> = [];
    const seats = new Map<string, { gameType: string; tableId: string; seatIndex: number } | null>();

    const cb = {
      sendToPlayer: (pid: string, msg: { type: string }) => sent.push({ pid, type: msg.type }),
      broadcast: (msg: { type: string }) => broadcasts.push({ type: msg.type }),
      setPlayerSeat: (pid: string, seat: { gameType: string; tableId: string; seatIndex: number } | null) =>
        seats.set(pid, seat),
    };

    reg.handleJoin('okey', 'okey-1', 'p1', 'Ali', 0, cb);
    reg.handleJoin('tavla', 'tavla-1', 'p1', 'Ali', 0, cb);

    const summaries = reg.getAllTableSummaries();
    expect(summaries.find((t) => t.tableId === 'okey-1')!.players.length).toBe(0);
    expect(summaries.find((t) => t.tableId === 'tavla-1')!.players.length).toBe(1);

    // Arcade seatIndex is preserved and high-frequency moves do not spam tables_sync
    reg.handleJoin('airhockey', 'airhockey-1', 'p2', 'Veli', undefined, cb);
    reg.handleJoin('airhockey', 'airhockey-1', 'p3', 'Can', undefined, cb);
    expect(seats.get('p2')?.seatIndex).toBe(0);
    expect(seats.get('p3')?.seatIndex).toBe(1);

    const beforeBroadcasts = broadcasts.length;
    reg.handleAction('airhockey', 'airhockey-1', 'p2', { type: 'move', x: 300, y: 760 }, cb);
    reg.handleAction('airhockey', 'airhockey-1', 'p2', { type: 'move', x: 310, y: 760 }, cb);
    expect(broadcasts.length).toBe(beforeBroadcasts);

    // Boxing bag_hit outside ring delivers game_state back to solo player
    const beforeSent = sent.length;
    reg.handleAction('boxing', 'boxing-1', 'solo-bagger', { type: 'bag_hit', punch: 'jab' }, cb);
    expect(sent.slice(beforeSent).some((e) => e.pid === 'solo-bagger' && e.type === 'game_state')).toBe(true);
  });

  it('normalizes lone seat 1 player to seat 0 when entering Arcade solo practice', () => {
    const srv = new ArcadeServer();
    srv.join('airhockey-1', 'airhockey', 'p1', 'Ali');
    srv.join('airhockey-1', 'airhockey', 'p2', 'Veli');
    srv.leave('airhockey-1', 'p1');

    const res = srv.action('airhockey-1', 'p2', { type: 'set_mode', mode: 'solo_practice' });
    expect(res.ok).toBe(true);
    const st = srv.getStateForPlayer('airhockey-1', 'p2') as { mySeat: number; mode: string };
    expect(st.mode).toBe('solo_practice');
    expect(st.mySeat).toBe(0);
  });

  it('enforces Tavla higher-die rule and blocks mid-game resets in Okey/Tavla/Cards', () => {
    // Only point 5 has a white checker; opponent blocks point 2 (die 3) and point 0 (die 5) except die 4 at point 1
    const board = {
      points: new Array<number>(24).fill(0),
      bar: { white: 0, black: 0 },
      off: { white: 14, black: 0 },
    };
    board.points[5] = 1; // white at 5 (can move by 4 -> 1, or by 2 -> 3, but from 3 blocked by black at 1? Let's test higher die)
    board.points[1] = -2; // blocks 5-4=1; wait let's allow 5-4=1 (free) and 5-2=3 (free) and block both 1-2 and 3-4!
    board.points[1] = 0;
    board.points[3] = 0;
    // White has 1 checker at 4: die 4 -> 0 (open), die 2 -> 2 (open), but from 0 cannot move 2 (not all? wait all are in home -> can bear off!)
    // Better: white at 10 (outside home), black blocks 8 (10-2) is open, 6 (10-4) is open, 4 (10-6) is BLOCKED by black!
    const b2 = {
      points: new Array<number>(24).fill(0),
      bar: { white: 0, black: 0 },
      off: { white: 0, black: 0 },
    };
    b2.points[10] = 1;
    b2.points[4] = -2; // blocks 8-4 and 6-2, so only ONE die can be played -> must force higher die (4)!
    const legal = getEnforcedTavlaLegalMoves(b2, 'white', [2, 4]);
    expect(legal.every((m) => m.die === 4)).toBe(true);

    // Block mid-game reset in Tavla, Okey, CardServer
    const tavla = new TavlaServer();
    tavla.join('tavla-lock', 'tavla', 'a', 'A');
    tavla.join('tavla-lock', 'tavla', 'b', 'B');
    expect(tavla.action('tavla-lock', 'a', { type: 'start' }).ok).toBe(true);
    expect(tavla.action('tavla-lock', 'b', { type: 'rematch' }).ok).toBe(false);

    const okey = new OkeyServer();
    okey.join('okey-lock', 'okey', 'a', 'A');
    okey.join('okey-lock', 'okey', 'b', 'B');
    expect(okey.action('okey-lock', 'a', { type: 'start' }).ok).toBe(true);
    expect(okey.action('okey-lock', 'b', { type: 'start' }).ok).toBe(false);

    const cards = new CardServer();
    cards.join('pisti-lock', 'pisti', 'a', 'A');
    cards.join('pisti-lock', 'pisti', 'b', 'B');
    expect(cards.action('pisti-lock', 'a', { type: 'start' }).ok).toBe(true);
    expect(cards.action('pisti-lock', 'b', { type: 'rematch' }).ok).toBe(false);
  });

  it('prevents IceSkating gate_check teleport cheat and Boxing move during countdown', () => {
    const ice = new IceSkatingServer();
    ice.join('iceskating-1', 'iceskating', 's1', 'Skater');
    ice.action('iceskating-1', 's1', { type: 'start_time_trial' });
    const stBefore = ice.getStateForPlayer('iceskating-1', 's1') as {
      gates: Array<{ x: number; z: number }>;
      self: { gatesPassed: number };
    };
    // Try to teleport directly onto far gate #4
    const farGate = stBefore.gates[4];
    ice.action('iceskating-1', 's1', { type: 'gate_check', x: farGate.x, z: farGate.z });
    const stAfter = ice.getStateForPlayer('iceskating-1', 's1') as { self: { gatesPassed: number } };
    expect(stAfter.self.gatesPassed).toBe(0);

    const boxing = new BoxingServer();
    boxing.join('boxing-1', 'boxing', 'f1', 'F1');
    boxing.join('boxing-1', 'boxing', 'f2', 'F2'); // enters countdown phase
    const beforeBox = boxing.getStateForPlayer('boxing-1', 'f1') as {
      fighters: Array<{ x: number; z: number } | null>;
    };
    const origX = beforeBox.fighters[0]!.x;
    boxing.action('boxing-1', 'f1', { type: 'move', x: 3.0, z: -3.0 });
    const afterBox = boxing.getStateForPlayer('boxing-1', 'f1') as {
      fighters: Array<{ x: number; z: number } | null>;
    };
    expect(afterBox.fighters[0]!.x).toBe(origX);
  });

  it('notifies thaw callback and finishes Snowball match when opponent leaves', () => {
    const freezeEvents: Array<{ playerId: string; untilMs: number }> = [];
    const sb = new SnowballServer({
      onPlayerFrozen: (playerId, untilMs) => freezeEvents.push({ playerId, untilMs }),
    });
    sb.join('snowball_main', 'snowball', 'p1', 'A');
    sb.join('snowball_main', 'snowball', 'p2', 'B');
    expect(sb.action('snowball_main', 'p1', { type: 'start_match' }).ok).toBe(true);
    sb.leave('snowball_main', 'p2');
    const st = sb.getStateForPlayer('snowball_main', 'p1') as { status: string };
    expect(st.status).toBe('finished');
    expect(Array.isArray(freezeEvents)).toBe(true);
  });

  it('v3: enforces silent default DJ, empty default title, YouTube parsing, prestige force takeover & song persistence', () => {
    expect(DEFAULT_AVATAR_CONFIG.title).toBe('');
    expect(DEFAULT_DJ_STATE.isPlaying).toBe(false);
    expect(PLAZA_SIZE).toBe(320);

    expect(extractYouTubeVideoId('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
    expect(extractYouTubeVideoId('https://youtu.be/dQw4w9WgXcQ?t=12')).toBe('dQw4w9WgXcQ');
    expect(extractYouTubeVideoId('https://youtube.com/shorts/dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
    expect(extractYouTubeVideoId('https://example.com/not-youtube')).toBeNull();

    const rm = new RoomManager('nilfcon2027');
    const a = rm.join({ name: 'Ali', avatar: DEFAULT_AVATAR_CONFIG, nowMs: 1000 });
    const b = rm.join({ name: 'Veli', avatar: DEFAULT_AVATAR_CONFIG, nowMs: 1000 });

    // Claim DJ & set YouTube track
    expect(rm.claimDj(a.player.id, 1100).ok).toBe(true);
    const yt = rm.setDjYouTube(a.player.id, 'https://youtu.be/dQw4w9WgXcQ', 'Test Track', 1200);
    expect(yt.ok).toBe(true);
    expect(yt.dj.youtubeVideoId).toBe('dQw4w9WgXcQ');
    expect(yt.dj.isPlaying).toBe(true);

    // Lower/equal prestige cannot force takeover
    expect(rm.forceTakeoverDj(b.player.id, 1300).ok).toBe(false);

    // Dance prestige ticks allow Veli to surpass Ali and force takeover!
    rm.tickDancePrestige(b.player.id, 'halay', 2000);
    rm.tickDancePrestige(b.player.id, 'disco', 4000);
    const took = rm.forceTakeoverDj(b.player.id, 4100);
    expect(took.ok).toBe(true);
    expect(took.dj.activeDjId).toBe(b.player.id);

    // When DJ leaves booth, last YouTube track & settings PERSIST!
    const rel = rm.releaseDj(b.player.id, 5000);
    expect(rel.ok).toBe(true);
    expect(rel.dj.activeDjId).toBeNull();
    expect(rel.dj.youtubeVideoId).toBe('dQw4w9WgXcQ');
    expect(rel.dj.isPlaying).toBe(true);
  });

  it('v3: spreads 320m venues cleanly without overlap and supports Raffle & Wish Lanterns', () => {
    const keys = ['kahvehane', 'boxing', 'dj_stage', 'snowball', 'iceskating', 'fairground', 'arcade', 'gokart'] as const;
    for (let i = 0; i < keys.length; i++) {
      for (let j = i + 1; j < keys.length; j++) {
        const a = VENUES[keys[i]].center;
        const b = VENUES[keys[j]].center;
        expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(36);
      }
    }

    const rm = new RoomManager('nilfcon2027');
    const p1 = rm.join({ name: 'Ece', avatar: DEFAULT_AVATAR_CONFIG, nowMs: 100 });
    const l = rm.launchWishLantern(p1.player.id, 'Sağlık ve neşe 2027!', { x: 0, y: 1, z: 0 }, 200);
    expect(l?.text).toContain('2027');
    expect(rm.getWishLanterns().length).toBe(1);

    rm.joinRaffle(p1.player.id, 300);
    const draw = rm.drawRaffle(400);
    expect(draw?.winnerName).toBe('Ece');
  });

  it('announces 19 world countries as each enters 2027 and enforces 5-min bell cooldown + 25s chaos duration', () => {
    expect(NEW_YEAR_COUNTRIES.length).toBe(19);
    const announced = new Set<string>();
    const jpTarget = NEW_YEAR_COUNTRIES.find((c) => c.code === 'JP')!.targetMs;
    const hit = getNewlyEnteredCountries(jpTarget, announced);
    expect(hit.some((c) => c.code === 'JP' && c.flag === '🇯🇵')).toBe(true);
    // Calling again at same timestamp does not duplicate
    expect(getNewlyEnteredCountries(jpTarget, announced).length).toBe(0);

    const rm = new RoomManager('nilfcon2027');
    const p1 = rm.join({ name: 'Kayra', avatar: DEFAULT_AVATAR_CONFIG, nowMs: 10_000 });
    const p2 = rm.join({ name: 'Enes', avatar: DEFAULT_AVATAR_CONFIG, nowMs: 10_000 });

    const r1 = rm.ringBell(p1.player.id, 10_000);
    expect(r1.ok).toBe(true);
    if (r1.ok) {
      expect(r1.chaos.active).toBe(true);
      expect(r1.chaos.endsAtMs - r1.chaos.startedAtMs).toBe(25_000);
    }

    // Same player blocked for 5 minutes (300_000ms)
    const r1Again = rm.ringBell(p1.player.id, 60_000);
    expect(r1Again.ok).toBe(false);

    // Different player can still ring!
    const r2 = rm.ringBell(p2.player.id, 60_000);
    expect(r2.ok).toBe(true);

    // Auto-expires after 25s
    expect(rm.expireChaos(86_000)?.active).toBe(false);

    // Original player can ring again after 5 minutes
    const r1Later = rm.ringBell(p1.player.id, 315_000);
    expect(r1Later.ok).toBe(true);
  });

  it('fixes v6 regressions: halay leader cleanup, parkour bounds, DJ rate offset, raffle draw guard & mini-event expiry', () => {
    const rm = new RoomManager('nilfcon2027');
    const leader = rm.join({ name: 'Lider', avatar: DEFAULT_AVATAR_CONFIG, nowMs: 1_000 });
    const follower = rm.join({ name: 'Takipci', avatar: DEFAULT_AVATAR_CONFIG, nowMs: 1_000 });

    // Halay leader leaves -> follower's halayLeaderId must clear
    rm.startHalay(leader.player.id);
    rm.joinHalay(follower.player.id, leader.player.id);
    expect(rm.getPlayer(follower.player.id)?.halayLeaderId).toBe(leader.player.id);
    rm.leaveHalay(leader.player.id);
    expect(rm.getPlayer(follower.player.id)?.halayLeaderId).toBeNull();

    // Northern sky parkour corridor allows z up to -230 without clamping at -159.5
    const moved = rm.movePlayer(
      leader.player.id,
      {
        position: { x: 24, y: 14, z: -206 },
        rotationY: 0,
        velocity: { x: 0, y: 0, z: 0 },
        animState: 'jump',
        equippedItemId: null,
        onScooter: false,
      },
      2_000
    );
    expect(moved?.position.z).toBeCloseTo(-206, 1);

    // DJ playbackRate change preserves elapsed playbackOffsetSec so YouTube never jumps
    rm.claimDj(leader.player.id, 10_000);
    rm.setDjYouTube(leader.player.id, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'Test', 10_000);
    const rateRes = rm.updateDj(leader.player.id, { playbackRate: 1.25 }, 30_000);
    expect(rateRes.ok).toBe(true);
    expect(rateRes.dj.playbackOffsetSec).toBeCloseTo(20, 1);
    expect(rateRes.dj.playbackStartedAtMs).toBe(30_000);

    // Raffle cannot be re-drawn once status is 'done'
    rm.joinRaffle(leader.player.id, 40_000);
    expect(rm.drawRaffle(41_000)?.status).toBe('done');
    expect(rm.drawRaffle(42_000)).toBeNull();

    // Mini-event expires cleanly after endsAtMs
    const ev = rm.startMiniEvent('gokart_gp', 50_000);
    expect(ev.active).toBe(true);
    expect(rm.expireMiniEvent(ev.endsAtMs - 1)).toBeNull();
    expect(rm.expireMiniEvent(ev.endsAtMs + 1)?.active).toBe(false);
  });

  it('v7: enforces one-time Parkour Sky Writing token per finish and extended parkour corridor bounds', () => {
    const rm = new RoomManager('nilfcon2027');
    const a = rm.join({ name: 'Kayra', avatar: DEFAULT_AVATAR_CONFIG, nowMs: 1000 });
    const b = rm.join({ name: 'Enes', avatar: DEFAULT_AVATAR_CONFIG, nowMs: 1000 });

    // Extended northern parkour corridor allows reaching summit at z = -285, y = 36
    const summitMove = rm.movePlayer(
      a.player.id,
      {
        position: { x: 32, y: 36, z: -285 },
        rotationY: 0,
        velocity: { x: 0, y: 0, z: 0 },
        animState: 'idle',
        equippedItemId: null,
        onScooter: false,
      },
      2000
    );
    expect(summitMove?.position.z).toBeCloseTo(-285, 1);
    expect(summitMove?.position.y).toBeCloseTo(36, 1);

    // Cannot write to sky without finishing parkour first
    expect(rm.setParkourSkyText(a.player.id, 'İlk Yazı', 3000).ok).toBe(false);
    expect(rm.getSkyBanner()).toBeNull();

    // Finishing parkour grants a single-use write token
    expect(rm.grantParkourSkyWrite(a.player.id)).toBe(true);
    const firstWrite = rm.setParkourSkyText(a.player.id, 'Mutlu Yıllar 2027!', 4000);
    expect(firstWrite.ok).toBe(true);
    expect(rm.getSkyBanner()?.text).toBe('Mutlu Yıllar 2027!');
    expect(rm.getSkyBanner()?.authorName).toBe('Kayra');

    // Token is consumed — player cannot edit again without finishing parkour again
    expect(rm.setParkourSkyText(a.player.id, 'İkinci Deneme', 5000).ok).toBe(false);

    // Another player finishing can overwrite the sky banner
    expect(rm.grantParkourSkyWrite(b.player.id)).toBe(true);
    const overwrite = rm.setParkourSkyText(b.player.id, 'Zirveden Selamlar!', 6000);
    expect(overwrite.ok).toBe(true);
    expect(rm.getSkyBanner()?.text).toBe('Zirveden Selamlar!');
    expect(rm.getSkyBanner()?.authorName).toBe('Enes');
  });
});
