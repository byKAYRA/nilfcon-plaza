import type { GameTableSummary, MiniGameType, ServerMessage } from '@nilfcon/shared';
import { OkeyServer } from './OkeyServer.js';
import { TavlaServer } from './TavlaServer.js';
import { CardServer } from './CardServer.js';
import { GoKartServer } from './GoKartServer.js';
import { IceSkatingServer } from './IceSkatingServer.js';
import { BoxingServer } from './BoxingServer.js';
import { SnowballServer } from './SnowballServer.js';
import { ArcadeServer } from './ArcadeServer.js';

interface GenericGameModule {
  readonly gameTypes: MiniGameType[];
  join(
    tableId: string,
    gameType: MiniGameType,
    playerId: string,
    playerName: string,
    preferredSeat?: number
  ): { ok: boolean; seatIndex?: number; error?: string; message?: string };
  leave(tableId: string, playerId: string): unknown;
  disconnect(playerId: string): unknown;
  reconnect(playerId: string): unknown;
  action(
    tableId: string,
    playerId: string,
    payload: Record<string, unknown>
  ): { ok: boolean; error?: string; message?: string };
  getTableSummaries(): GameTableSummary[];
  getStateForPlayer(tableId: string, playerId: string): Record<string, unknown> | null;
  tick?(dtSec: number, nowMs: number): { tableId: string; playerIds: string[] }[];
}

export interface GameBroadcastCallbacks {
  sendToPlayer: (playerId: string, msg: ServerMessage) => void;
  broadcast: (msg: ServerMessage) => void;
  setPlayerSeat: (
    playerId: string,
    seat: { gameType: MiniGameType; tableId: string; seatIndex: number } | null
  ) => void;
}

export class GameRegistry {
  private readonly modules: GenericGameModule[];
  private readonly byType = new Map<MiniGameType, GenericGameModule>();

  constructor(onPlayerFrozen?: (playerId: string, untilMs: number) => void) {
    const okey = new OkeyServer();
    const tavla = new TavlaServer();
    const cards = new CardServer();
    const gokart = new GoKartServer();
    const iceskating = new IceSkatingServer();
    const boxing = new BoxingServer();
    const snowball = new SnowballServer({ onPlayerFrozen });
    const arcade = new ArcadeServer();

    this.modules = [okey, tavla, cards, gokart, iceskating, boxing, snowball, arcade];
    for (const mod of this.modules) {
      for (const t of mod.gameTypes) {
        this.byType.set(t, mod);
      }
    }
  }

  private getModule(gameType: MiniGameType): GenericGameModule | null {
    return this.byType.get(gameType) ?? null;
  }

  getAllTableSummaries(): GameTableSummary[] {
    const out: GameTableSummary[] = [];
    for (const mod of this.modules) {
      out.push(...mod.getTableSummaries());
    }
    return out;
  }

  private pushTableState(
    mod: GenericGameModule,
    gameType: MiniGameType,
    tableId: string,
    cb: GameBroadcastCallbacks
  ): void {
    const summaries = mod.getTableSummaries();
    const table = summaries.find((t) => t.tableId === tableId && t.gameType === gameType);
    if (!table) return;
    for (const p of table.players) {
      const state = mod.getStateForPlayer(tableId, p.playerId);
      if (state) {
        cb.sendToPlayer(p.playerId, {
          type: 'game_state',
          gameType,
          tableId,
          state,
        });
      }
    }
  }

  handleJoin(
    gameType: MiniGameType,
    tableId: string,
    playerId: string,
    playerName: string,
    preferredSeat: number | undefined,
    cb: GameBroadcastCallbacks
  ): void {
    const mod = this.getModule(gameType);
    if (!mod) {
      cb.sendToPlayer(playerId, {
        type: 'game_error',
        gameType,
        tableId,
        message: 'Bilinmeyen oyun türü.',
      });
      return;
    }

    const res = mod.join(tableId, gameType, playerId, playerName, preferredSeat);
    if (!res.ok) {
      cb.sendToPlayer(playerId, {
        type: 'game_error',
        gameType,
        tableId,
        message: res.error ?? res.message ?? 'Masaya oturulamadı.',
      });
      return;
    }

    cb.setPlayerSeat(playerId, {
      gameType,
      tableId,
      seatIndex: res.seatIndex ?? 0,
    });
    this.pushTableState(mod, gameType, tableId, cb);
    cb.broadcast({ type: 'tables_sync', tables: this.getAllTableSummaries() });
  }

  handleLeave(
    gameType: MiniGameType,
    tableId: string,
    playerId: string,
    cb: GameBroadcastCallbacks
  ): void {
    const mod = this.getModule(gameType);
    if (!mod) return;
    mod.leave(tableId, playerId);
    cb.setPlayerSeat(playerId, null);
    this.pushTableState(mod, gameType, tableId, cb);
    cb.broadcast({ type: 'tables_sync', tables: this.getAllTableSummaries() });
  }

  handleAction(
    gameType: MiniGameType,
    tableId: string,
    playerId: string,
    payload: Record<string, unknown>,
    cb: GameBroadcastCallbacks
  ): void {
    const mod = this.getModule(gameType);
    if (!mod) return;
    const res = mod.action(tableId, playerId, payload);
    if (!res.ok && (res.error || res.message)) {
      cb.sendToPlayer(playerId, {
        type: 'game_error',
        gameType,
        tableId,
        message: res.error ?? res.message ?? 'Geçersiz hamle.',
      });
    }
    this.pushTableState(mod, gameType, tableId, cb);
    cb.broadcast({ type: 'tables_sync', tables: this.getAllTableSummaries() });
  }

  handleDisconnect(playerId: string, cb: GameBroadcastCallbacks): void {
    for (const mod of this.modules) {
      mod.disconnect(playerId);
    }
    cb.broadcast({ type: 'tables_sync', tables: this.getAllTableSummaries() });
  }

  handleReconnect(
    playerId: string,
    restoreSeat: { gameType: MiniGameType; tableId: string; seatIndex: number } | null,
    cb: GameBroadcastCallbacks
  ): void {
    for (const mod of this.modules) {
      mod.reconnect(playerId);
    }
    if (restoreSeat) {
      const mod = this.getModule(restoreSeat.gameType);
      if (mod) {
        const state = mod.getStateForPlayer(restoreSeat.tableId, playerId);
        if (state) {
          cb.sendToPlayer(playerId, {
            type: 'game_state',
            gameType: restoreSeat.gameType,
            tableId: restoreSeat.tableId,
            state,
          });
        }
      }
    }
    cb.broadcast({ type: 'tables_sync', tables: this.getAllTableSummaries() });
  }

  tick(dtSec: number, nowMs: number, cb: GameBroadcastCallbacks): void {
    for (const mod of this.modules) {
      if (!mod.tick) continue;
      const updates = mod.tick(dtSec, nowMs);
      if (!updates || updates.length === 0) continue;
      const summaries = mod.getTableSummaries();
      for (const upd of updates) {
        const table = summaries.find((t) => t.tableId === upd.tableId);
        const gType = table?.gameType ?? mod.gameTypes[0];
        for (const pid of upd.playerIds) {
          const state = mod.getStateForPlayer(upd.tableId, pid);
          if (state) {
            cb.sendToPlayer(pid, {
              type: 'game_state',
              gameType: gType,
              tableId: upd.tableId,
              state,
            });
          }
        }
      }
    }
  }
}
