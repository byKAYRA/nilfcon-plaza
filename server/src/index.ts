import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type Request, type Response } from 'express';
import { WebSocket, WebSocketServer } from 'ws';
import {
  getNewlyEnteredCountries,
  NEW_YEAR_COUNTRIES,
  NEW_YEAR_TARGET_MS,
  type ClientMessage,
  type ServerMessage,
  type WorldItemEvent,
} from '@nilfcon/shared';
import { RoomManager, type FinalLeaveInfo } from './RoomManager.js';
import { GameRegistry, type GameBroadcastCallbacks } from './games/GameRegistry.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function loadEnvFile(): void {
  const candidates = [
    path.resolve(process.cwd(), '.env'),
    path.resolve(__dirname, '../../.env'),
    path.resolve(__dirname, '../../../.env'),
  ];
  for (const envPath of candidates) {
    if (!fs.existsSync(envPath)) continue;
    const raw = fs.readFileSync(envPath, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx === -1) continue;
      const key = trimmed.slice(0, eqIdx).trim();
      let val = trimmed.slice(eqIdx + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (key && process.env[key] === undefined) {
        process.env[key] = val;
      }
    }
    break;
  }
}

loadEnvFile();

export type GameClientMessage = Extract<
  ClientMessage,
  { type: 'game_join' | 'game_leave' | 'game_action' }
>;

export interface GameRouterContext {
  room: RoomManager;
  sendToPlayer: (playerId: string, msg: ServerMessage) => void;
  broadcast: (msg: ServerMessage, excludePlayerId?: string) => void;
  broadcastTables: () => void;
}

export type GameMessageHandler = (
  playerId: string,
  msg: GameClientMessage,
  ctx: GameRouterContext
) => void;

let customGameHandler: GameMessageHandler | null = null;

export function setGameHandler(handler: GameMessageHandler | null): void {
  customGameHandler = handler;
}

export const room = new RoomManager(process.env.NILFCON_PASSWORD || 'nilfcon2027');

const gameCallbacks: GameBroadcastCallbacks = {
  sendToPlayer,
  broadcast,
  setPlayerSeat: (playerId, seat) => room.setPlayerSeat(playerId, seat),
};

export const gameRegistry = new GameRegistry((playerId, untilMs) => {
  const isFrozen = untilMs > Date.now();
  room.setPlayerFrozen(playerId, isFrozen);
  broadcast({ type: 'player_frozen', playerId, untilMs });
});

const PORT = Number(process.env.PORT || 3001);
const ALLOWED_ORIGIN = process.env.ALLOWED_ORIGIN;
const SNAPSHOT_INTERVAL_MS = 75; // ~13.3 Hz (smooth client interpolation with ~33% less WS bandwidth)
const CLOCK_CHECK_INTERVAL_MS = 250;
const HEARTBEAT_INTERVAL_MS = 30_000;
const REHEARSAL_COOLDOWN_MS = 8_000;

interface SocketMeta {
  playerId: string | null;
  isAlive: boolean;
}

const clients = new Map<WebSocket, SocketMeta>();
const playerSockets = new Map<string, WebSocket>();

function send(ws: WebSocket, msg: ServerMessage): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

function sendToPlayer(playerId: string, msg: ServerMessage): void {
  const ws = playerSockets.get(playerId);
  if (ws) send(ws, msg);
}

function broadcast(msg: ServerMessage, excludePlayerId?: string): void {
  const encoded = JSON.stringify(msg);
  for (const [ws, meta] of clients.entries()) {
    if (!meta.playerId) continue;
    if (excludePlayerId && meta.playerId === excludePlayerId) continue;
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(encoded);
    }
  }
}

function broadcastTables(): void {
  broadcast({ type: 'tables_sync', tables: gameRegistry.getAllTableSummaries() });
}

const gameContext: GameRouterContext = {
  room,
  sendToPlayer,
  broadcast,
  broadcastTables,
};

function handleDefaultGameMessage(playerId: string, msg: GameClientMessage): void {
  const player = room.getPlayer(playerId);
  if (!player) return;
  if (msg.type === 'game_join') {
    gameRegistry.handleJoin(
      msg.gameType,
      msg.tableId,
      playerId,
      player.name,
      msg.preferredSeat,
      gameCallbacks
    );
    return;
  }

  if (msg.type === 'game_leave') {
    gameRegistry.handleLeave(msg.gameType, msg.tableId, playerId, gameCallbacks);
    return;
  }

  if (msg.type === 'game_action') {
    gameRegistry.handleAction(
      msg.gameType,
      msg.tableId,
      playerId,
      msg.payload,
      gameCallbacks
    );
  }
}

function handleFinalLeave(info: FinalLeaveInfo): void {
  gameRegistry.handleFinalLeave(info.playerId, gameCallbacks);
  broadcast({ type: 'player_left', playerId: info.playerId, temporary: false });
  broadcast({ type: 'chat_message', message: info.systemMessage });
  if (info.djReleased) {
    broadcast({ type: 'dj_sync', dj: room.getDjState() });
  }
  if (info.tablesChanged) {
    broadcastTables();
  }
}

const app = express();
app.use(express.json({ limit: '256kb' }));

app.use((req: Request, res: Response, next) => {
  const origin = req.headers.origin;
  if (ALLOWED_ORIGIN) {
    res.setHeader('Access-Control-Allow-Origin', ALLOWED_ORIGIN);
  } else if (origin) {
    res.setHeader('Access-Control-Allow-Origin', origin);
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
});

app.get('/api/health', (_req: Request, res: Response) => {
  const nowMs = Date.now();
  res.json({
    ok: true,
    serverNowMs: nowMs,
    targetMs: NEW_YEAR_TARGET_MS,
    playersOnline: room.getOnlineCount(),
  });
});

app.post('/api/auth', (req: Request, res: Response) => {
  const password = (req.body as { password?: unknown } | undefined)?.password;
  if (!room.verifyPassword(password)) {
    res.status(401).json({
      ok: false,
      error: 'Şifre hatalı. NilfCon giriş şifresini kontrol et.',
    });
    return;
  }
  const nowMs = Date.now();
  res.json({
    ok: true,
    serverNowMs: nowMs,
    targetMs: NEW_YEAR_TARGET_MS,
  });
});

const clientDistCandidates = [
  path.resolve(__dirname, '../../client/dist'),
  path.resolve(__dirname, '../../../client/dist'),
  path.resolve(__dirname, '../../../../client/dist'),
  path.resolve(process.cwd(), 'client/dist'),
  path.resolve(process.cwd(), '../client/dist'),
];
const clientDist = clientDistCandidates.find((p) => fs.existsSync(path.join(p, 'index.html')));

if (clientDist) {
  app.use(express.static(clientDist));
  app.get('*', (req: Request, res: Response, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/ws')) {
      next();
      return;
    }
    res.sendFile(path.join(clientDist, 'index.html'));
  });
}

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 512 * 1024 });

const RATE_LIMIT_MS: Partial<Record<ClientMessage['type'], number>> = {
  chat_send: 250,
  item_effect: 60,
  wish_lantern_launch: 2000,
  memory_photo_pin: 3000,
  mini_event_start: 5000,
  raffle_draw: 1500,
  dj_pad: 55,
};
const socketRateLimits = new WeakMap<WebSocket, Map<string, number>>();

function allowRateLimited(ws: WebSocket, type: ClientMessage['type'], nowMs: number): boolean {
  const minMs = RATE_LIMIT_MS[type];
  if (!minMs) return true;
  let map = socketRateLimits.get(ws);
  if (!map) {
    map = new Map<string, number>();
    socketRateLimits.set(ws, map);
  }
  const last = map.get(type) ?? 0;
  if (nowMs - last < minMs) return false;
  map.set(type, nowMs);
  return true;
}

let midnightBroadcasted = Date.now() >= NEW_YEAR_TARGET_MS;
let lastRehearsalMs = 0;
// Seed countries already past 00:00 before server boot so restart never spams old announcements
const announcedCountryCodes = new Set<string>(
  NEW_YEAR_COUNTRIES.filter((c) => Date.now() >= c.targetMs).map((c) => c.code)
);

function parseClientMessage(raw: WebSocket.RawData): ClientMessage | null {
  try {
    const str = typeof raw === 'string' ? raw : raw.toString('utf8');
    const parsed: unknown = JSON.parse(str);
    if (!parsed || typeof parsed !== 'object' || !('type' in parsed)) return null;
    return parsed as ClientMessage;
  } catch {
    return null;
  }
}

wss.on('connection', (ws: WebSocket) => {
  const meta: SocketMeta = { playerId: null, isAlive: true };
  clients.set(ws, meta);

  ws.on('pong', () => {
    meta.isAlive = true;
  });

  ws.on('message', (raw) => {
    const msg = parseClientMessage(raw);
    if (!msg) return;

    if (msg.type === 'clock_ping') {
      send(ws, {
        type: 'clock_pong',
        clientSendMs: Number.isFinite(msg.clientSendMs) ? msg.clientSendMs : Date.now(),
        serverNowMs: Date.now(),
      });
      return;
    }

    if (msg.type === 'auth_join') {
      if (!room.verifyPassword(msg.password)) {
        send(ws, {
          type: 'auth_error',
          reason: 'Şifre hatalı. NilfCon giriş şifresini kontrol et.',
        });
        ws.close(4001, 'Invalid password');
        return;
      }

      const nowMs = Date.now();
      const joined = room.reconnectOrJoin({
        name: msg.name,
        avatar: msg.avatar,
        sessionToken: msg.sessionToken,
        nowMs,
      });

      const oldSocket = playerSockets.get(joined.player.id);
      if (oldSocket && oldSocket !== ws && oldSocket.readyState === WebSocket.OPEN) {
        const oldMeta = clients.get(oldSocket);
        if (oldMeta) oldMeta.playerId = null;
        oldSocket.close(4002, 'Replaced by newer connection');
      }

      meta.playerId = joined.player.id;
      playerSockets.set(joined.player.id, ws);

      const snapshot = room.getSnapshot(nowMs);
      send(ws, {
        type: 'auth_ok',
        playerId: joined.player.id,
        sessionToken: joined.sessionToken,
        serverNowMs: snapshot.serverNowMs,
        players: snapshot.players,
        cameras: snapshot.cameras,
        dj: snapshot.dj,
        chatHistory: snapshot.chatHistory,
        tables: gameRegistry.getAllTableSummaries(),
        restoreSeat: joined.restoreSeat,
        isNewYearReached: snapshot.isNewYearReached,
      });

      // Hydrate active festive & plaza states for newly connected / refreshed players
      send(ws, { type: 'wish_lanterns_sync', lanterns: room.getWishLanterns() });
      send(ws, { type: 'memory_photos_sync', photos: room.getMemoryPhotos() });
      send(ws, { type: 'raffle_sync', raffle: room.getRaffleState() });
      send(ws, { type: 'mini_event_sync', event: room.getMiniEventState() });
      send(ws, { type: 'chaos_sync', chaos: room.getChaosState() });
      send(ws, { type: 'sky_text_sync', banner: room.getSkyBanner() });
      send(ws, { type: 'leaderboard_sync', entries: room.getLeaderboards() });

      broadcast({ type: 'player_joined', player: joined.player }, joined.player.id);
      // Exclude joining player since auth_ok.chatHistory already contains joined.systemMessage
      broadcast({ type: 'chat_message', message: joined.systemMessage }, joined.player.id);
      if (joined.reconnected) {
        gameRegistry.handleReconnect(joined.player.id, joined.restoreSeat, gameCallbacks);
      }
      return;
    }

    const playerId = meta.playerId;
    if (!playerId) {
      send(ws, { type: 'auth_error', reason: 'Önce giriş yapmalısın.' });
      ws.close(4001, 'Not authenticated');
      return;
    }

    const nowMs = Date.now();
    if (!allowRateLimited(ws, msg.type, nowMs)) return;

    switch (msg.type) {
      case 'player_move': {
        room.movePlayer(
          playerId,
          {
            position: msg.position,
            rotationY: msg.rotationY,
            velocity: msg.velocity,
            animState: msg.animState,
            equippedItemId: msg.equippedItemId,
            onScooter: msg.onScooter,
          },
          nowMs
        );
        break;
      }

      case 'avatar_update': {
        const updated = room.updateAvatar(playerId, msg.avatar, msg.name, nowMs);
        if (updated) {
          broadcast({ type: 'player_joined', player: updated });
          gameRegistry.handleRename(playerId, updated.name, gameCallbacks);
          broadcastTables();
          if (room.getDjState().activeDjId === playerId) {
            broadcast({ type: 'dj_sync', dj: room.getDjState() });
          }
        }
        break;
      }

      case 'chat_send': {
        const chat = room.addChat(playerId, msg.text, Boolean(msg.megaphone), nowMs);
        if (chat) {
          broadcast({ type: 'chat_message', message: chat });
        }
        break;
      }

      case 'emote': {
        const p = room.getPlayer(playerId);
        if (p) {
          room.movePlayer(
            playerId,
            {
              position: p.position,
              rotationY: p.rotationY,
              velocity: p.velocity,
              animState: msg.animState,
              equippedItemId: p.equippedItemId,
              onScooter: p.onScooter,
            },
            nowMs
          );
        }
        break;
      }

      case 'item_effect': {
        const event: WorldItemEvent = {
          id: crypto.randomUUID(),
          playerId,
          itemId: String(msg.itemId || '').slice(0, 40),
          action: String(msg.action || '').slice(0, 40),
          position: msg.position,
          direction: msg.direction,
          timestamp: nowMs,
        };
        broadcast({ type: 'item_effect', event });
        break;
      }

      case 'camera_place': {
        const res = room.placeCamera(playerId, msg.camera, nowMs);
        if (res.ok) {
          broadcast({ type: 'cameras_sync', cameras: res.cameras });
        }
        break;
      }

      case 'camera_update': {
        const res = room.updateCamera(playerId, msg.cameraId, {
          yaw: msg.yaw,
          pitch: msg.pitch,
          fov: msg.fov,
          filter: msg.filter,
          isRecording: msg.isRecording,
          name: msg.name,
        });
        if (res.ok) {
          broadcast({ type: 'cameras_sync', cameras: res.cameras });
        }
        break;
      }

      case 'camera_remove': {
        const res = room.removeCamera(playerId, msg.cameraId);
        if (res.ok) {
          broadcast({ type: 'cameras_sync', cameras: res.cameras });
        }
        break;
      }

      case 'dj_claim': {
        const res = room.claimDj(playerId, nowMs);
        if (res.ok) {
          broadcast({ type: 'dj_sync', dj: res.dj });
        } else {
          send(ws, { type: 'dj_sync', dj: res.dj });
        }
        break;
      }

      case 'dj_release': {
        const res = room.releaseDj(playerId, nowMs);
        if (res.ok) {
          broadcast({ type: 'dj_sync', dj: res.dj });
        }
        break;
      }

      case 'dj_update': {
        const res = room.updateDj(playerId, msg.patch, nowMs);
        if (res.ok) {
          broadcast({ type: 'dj_sync', dj: res.dj });
        }
        break;
      }

      case 'dj_pad': {
        const res = room.triggerPad(playerId, msg.padIndex);
        if (res.ok) {
          broadcast({ type: 'dj_pad', padIndex: res.padIndex, playerId });
        }
        break;
      }

      case 'dj_force_takeover': {
        const res = room.forceTakeoverDj(playerId, nowMs);
        if (res.ok) {
          broadcast({ type: 'dj_sync', dj: res.dj });
          if (res.replacedName) {
            const p = room.getPlayer(playerId);
            const sys = room.addChat(playerId, `🔥 ${p?.name ?? 'DJ'} yüksek prestijiyle DJ masasını ${res.replacedName}'den devraldı!`, true, nowMs);
            if (sys) broadcast({ type: 'chat_message', message: sys });
          }
        } else {
          send(ws, { type: 'dj_takeover_denied', reason: res.error });
        }
        break;
      }

      case 'dj_set_youtube': {
        const res = room.setDjYouTube(playerId, msg.url, msg.title, nowMs);
        if (res.ok) {
          broadcast({ type: 'dj_sync', dj: res.dj });
        } else {
          send(ws, { type: 'dj_takeover_denied', reason: res.error });
        }
        break;
      }

      case 'dance_prestige_tick': {
        const res = room.tickDancePrestige(playerId, msg.dance, nowMs);
        if (res.ok && res.player) {
          room.recordLeaderboardScore('dance', playerId, res.player.prestige, `${res.player.prestige} Prestij`);
          if (res.djUpdated) {
            broadcast({ type: 'dj_sync', dj: room.getDjState() });
          }
          broadcast({ type: 'leaderboard_sync', entries: room.getLeaderboards() });
        }
        break;
      }

      case 'wish_lantern_launch': {
        const lantern = room.launchWishLantern(playerId, msg.text, msg.origin, nowMs);
        if (lantern) {
          broadcast({ type: 'wish_lanterns_sync', lanterns: room.getWishLanterns() });
        }
        break;
      }

      case 'halay_start': {
        const p = room.startHalay(playerId);
        if (p) broadcast({ type: 'player_joined', player: p });
        break;
      }

      case 'halay_join': {
        const p = room.joinHalay(playerId, msg.leaderId);
        if (p) broadcast({ type: 'player_joined', player: p });
        break;
      }

      case 'halay_leave': {
        const p = room.leaveHalay(playerId);
        if (p) broadcast({ type: 'player_joined', player: p });
        break;
      }

      case 'raffle_join': {
        broadcast({ type: 'raffle_sync', raffle: room.joinRaffle(playerId, nowMs) });
        break;
      }

      case 'raffle_draw': {
        const result = room.drawRaffle(nowMs);
        if (result) {
          broadcast({ type: 'raffle_sync', raffle: result });
        }
        break;
      }

      case 'memory_photo_pin': {
        const photo = room.pinMemoryPhoto(playerId, msg.dataUrl, msg.caption, nowMs);
        if (photo) {
          broadcast({ type: 'memory_photos_sync', photos: room.getMemoryPhotos() });
        }
        break;
      }

      case 'mini_event_start': {
        broadcast({ type: 'mini_event_sync', event: room.startMiniEvent(msg.kind, nowMs) });
        break;
      }

      case 'bell_ring': {
        const res = room.ringBell(playerId, nowMs);
        if (res.ok) {
          broadcast({ type: 'chaos_sync', chaos: res.chaos });
          broadcast({ type: 'chat_message', message: res.systemMessage });
        } else {
          send(ws, {
            type: 'bell_cooldown',
            remainingMs: res.remainingMs,
            message: res.message,
          });
        }
        break;
      }

      case 'parkour_finish': {
        if (room.grantParkourSkyWrite(playerId)) {
          send(ws, { type: 'sky_write_ready' });
        }
        break;
      }

      case 'parkour_sky_write': {
        const res = room.setParkourSkyText(playerId, msg.text, nowMs);
        if (res.ok) {
          broadcast({ type: 'sky_text_sync', banner: res.banner });
          broadcast({ type: 'chat_message', message: res.systemMessage });
        } else {
          send(ws, { type: 'bell_cooldown', remainingMs: 0, message: res.error });
        }
        break;
      }

      case 'passport_stamp': {
        room.stampPassport(playerId, msg.stampId);
        break;
      }

      case 'midnight_rehearsal': {
        if (nowMs - lastRehearsalMs >= REHEARSAL_COOLDOWN_MS) {
          lastRehearsalMs = nowMs;
          broadcast({
            type: 'midnight_trigger',
            serverNowMs: nowMs,
            isRehearsal: true,
          });
        }
        break;
      }

      case 'game_join':
      case 'game_leave':
      case 'game_action': {
        if (customGameHandler) {
          customGameHandler(playerId, msg, gameContext);
        } else {
          handleDefaultGameMessage(playerId, msg);
        }
        break;
      }
    }
  });

  ws.on('close', () => {
    clients.delete(ws);
    if (!meta.playerId) return;

    const currentSocket = playerSockets.get(meta.playerId);
    if (currentSocket === ws) {
      playerSockets.delete(meta.playerId);
      const disc = room.disconnect(meta.playerId, handleFinalLeave, Date.now());
      if (disc) {
        gameRegistry.handleDisconnect(disc.player.id, gameCallbacks);
        broadcast({ type: 'player_left', playerId: disc.player.id, temporary: true });
      }
    }
  });
});

// 20 Hz world player snapshot broadcast
const snapshotTimer = setInterval(() => {
  if (playerSockets.size === 0) return;
  const nowMs = Date.now();
  broadcast({
    type: 'players_snapshot',
    players: room.getPlayers(nowMs),
    serverNowMs: nowMs,
  });
}, SNAPSHOT_INTERVAL_MS);

// 60 Hz authoritative real-time game physics & rules tick (silky-smooth Air Hockey / Foosball / Snowball)
let lastGameTickMs = Date.now();
const gameTickTimer = setInterval(() => {
  const nowMs = Date.now();
  const dtSec = Math.min(0.1, Math.max(0.001, (nowMs - lastGameTickMs) / 1000));
  lastGameTickMs = nowMs;
  gameRegistry.tick(dtSec, nowMs, gameCallbacks);
}, 16);

// 250ms authoritative clock check: midnight broadcast ONCE + 90s disconnect expiry
const clockCheckTimer = setInterval(() => {
  const nowMs = Date.now();
  room.expireDisconnected(nowMs);

  if (!midnightBroadcasted && nowMs >= NEW_YEAR_TARGET_MS) {
    midnightBroadcasted = true;
    broadcast({
      type: 'midnight_trigger',
      serverNowMs: nowMs,
      isRehearsal: false,
    });
  }

  // Announce each of the 19 specific countries the exact moment it enters 2027 (UTC)
  const newlyEntered = getNewlyEnteredCountries(nowMs, announcedCountryCodes);
  for (const c of newlyEntered) {
    const msg = room.addCountryNewYearAnnouncement(c.flag, c.name, nowMs);
    broadcast({ type: 'chat_message', message: msg });
  }

  // Auto-expire 25-second New Year Bell chaos mode
  const expiredChaos = room.expireChaos(nowMs);
  if (expiredChaos) {
    broadcast({ type: 'chaos_sync', chaos: expiredChaos });
  }

  // Auto-expire timed Plaza mini-events
  const expiredMiniEvent = room.expireMiniEvent(nowMs);
  if (expiredMiniEvent) {
    broadcast({ type: 'mini_event_sync', event: expiredMiniEvent });
  }
}, CLOCK_CHECK_INTERVAL_MS);

// 30s WebSocket ping heartbeat
const heartbeatTimer = setInterval(() => {
  for (const [ws, meta] of clients.entries()) {
    if (!meta.isAlive) {
      ws.terminate();
      continue;
    }
    meta.isAlive = false;
    ws.ping();
  }
}, HEARTBEAT_INTERVAL_MS);

server.listen(PORT, () => {
  console.log(`[NilfCon] Sunucu hazır: http://localhost:${PORT} (WS: /ws)`);
  if (clientDist) {
    console.log(`[NilfCon] Üretim istemcisi servis ediliyor: ${clientDist}`);
  }
});

function shutdown(): void {
  clearInterval(snapshotTimer);
  clearInterval(gameTickTimer);
  clearInterval(clockCheckTimer);
  clearInterval(heartbeatTimer);
  for (const ws of clients.keys()) {
    ws.close(1001, 'Server shutting down');
  }
  wss.close();
  server.close(() => {
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
