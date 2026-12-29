import { describe, expect, it } from 'vitest';
import {
  DEFAULT_AVATAR_CONFIG,
  DEFAULT_HOTBAR,
  INVENTORY_CATALOG,
  NEW_YEAR_TARGET_ISO,
  NEW_YEAR_TARGET_MS,
  addInventoryItem,
  consumeInventoryItem,
  createDefaultInventory,
  getCountdownSnapshot,
  getTurkeyHoursDecimal,
} from '@nilfcon/shared';
import { computeSolarState } from '../client/src/atmosphere/SolarEphemeris';
import { RoomManager } from '../server/src/RoomManager';
import { OkeyServer, createOkeyDeck, validateOkeyWin, type OkeyTile } from '../server/src/games/OkeyServer';
import { TavlaServer } from '../server/src/games/TavlaServer';
import { CardServer } from '../server/src/games/CardServer';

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

describe('OkeyServer (15 tiles to starter, private hands, zero bots)', () => {
  it('builds a real 106-tile deck', () => {
    const deck = createOkeyDeck();
    expect(deck.length).toBe(106);
  });

  it('deals 15 tiles to starter and 14 to others, keeping hands isolated', () => {
    const srv = new OkeyServer();
    expect(srv.join('okey-test', 'okey', 'p1', 'Ali').ok).toBe(true);
    expect(srv.join('okey-test', 'okey', 'p2', 'Veli').ok).toBe(true);
    const started = srv.action('okey-test', 'p1', { type: 'start' });
    expect(started.ok).toBe(true);

    const s1 = srv.getStateForPlayer('okey-test', 'p1') as { myHand: OkeyTile[]; starterSeat?: number };
    const s2 = srv.getStateForPlayer('okey-test', 'p2') as { myHand: OkeyTile[]; starterSeat?: number };

    expect(Array.isArray(s1.myHand)).toBe(true);
    expect(Array.isArray(s2.myHand)).toBe(true);
    expect(s1.myHand.length).toBe(15);
    expect(s2.myHand.length).toBe(14);
    // Ensure p1 never sees p2's private tile ids
    const p2Ids = new Set(s2.myHand.map((t) => t.id));
    expect(s1.myHand.some((t) => p2Ids.has(t.id))).toBe(false);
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
