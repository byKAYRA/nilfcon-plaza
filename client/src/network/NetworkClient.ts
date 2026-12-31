import type { AvatarConfig, ClientMessage, PlayerState, ServerMessage } from '@nilfcon/shared';

const SESSION_TOKEN_KEY = 'nilfcon_session_token';
const CLOCK_SYNC_INTERVAL_MS = 15_000;
const CLOCK_SAMPLE_WINDOW = 8;
const MAX_RECONNECT_DELAY_MS = 8_000;

export type ConnectionStatus = 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'disconnected' | 'auth_error';

export interface AuthCredentials {
  password: string;
  name: string;
  avatar: AvatarConfig;
}

export interface ClockSyncStats {
  offsetMs: number;
  rttMs: number;
  synced: boolean;
}

type ServerMessageByType<K extends ServerMessage['type']> = Extract<ServerMessage, { type: K }>;
type ListenerMap = {
  [K in ServerMessage['type']]?: Set<(msg: ServerMessageByType<K>) => void>;
};

interface ClockSample {
  rttMs: number;
  offsetMs: number;
  receivedAt: number;
}

function readStoredToken(): string | undefined {
  try {
    return window.sessionStorage.getItem(SESSION_TOKEN_KEY) || undefined;
  } catch {
    return undefined;
  }
}

function writeStoredToken(token: string): void {
  try {
    window.sessionStorage.setItem(SESSION_TOKEN_KEY, token);
  } catch {
    // Ignore storage errors (private mode / quota)
  }
}

function clearStoredToken(): void {
  try {
    window.sessionStorage.removeItem(SESSION_TOKEN_KEY);
  } catch {
    // Ignore
  }
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpAngle(a: number, b: number, t: number): number {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

export class NetworkClient {
  private readonly wsUrl: string;
  private ws: WebSocket | null = null;
  private status: ConnectionStatus = 'idle';
  private credentials: AuthCredentials | null = null;
  private sessionToken: string | undefined = readStoredToken();
  private playerId: string | null = null;
  private intentionalClose = false;

  private reconnectAttempt = 0;
  private reconnectTimer: number | null = null;
  private clockTimer: number | null = null;
  private burstTimers: number[] = [];

  private serverOffsetMs = 0;
  private bestRttMs = Infinity;
  private clockSynced = false;
  private clockSamples: ClockSample[] = [];

  private listeners: ListenerMap = {};
  private statusListeners = new Set<(status: ConnectionStatus) => void>();

  // Smooth remote player interpolation state
  private remoteTargets = new Map<string, PlayerState>();
  private remoteRendered = new Map<string, PlayerState>();

  constructor(wsUrl?: string) {
    if (wsUrl) {
      this.wsUrl = wsUrl;
    } else if (typeof window !== 'undefined') {
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      this.wsUrl = `${proto}//${window.location.host}/ws`;
    } else {
      this.wsUrl = 'ws://localhost:3001/ws';
    }
  }

  on<K extends ServerMessage['type']>(
    type: K,
    cb: (msg: ServerMessageByType<K>) => void
  ): () => void {
    let set = this.listeners[type] as Set<(msg: ServerMessageByType<K>) => void> | undefined;
    if (!set) {
      set = new Set();
      (this.listeners as Record<string, Set<(msg: ServerMessage) => void>>)[type] = set as Set<
        (msg: ServerMessage) => void
      >;
    }
    set.add(cb);
    return () => {
      set?.delete(cb);
    };
  }

  onStatusChange(cb: (status: ConnectionStatus) => void): () => void {
    this.statusListeners.add(cb);
    cb(this.status);
    return () => {
      this.statusListeners.delete(cb);
    };
  }

  connect(credentials: AuthCredentials): void {
    this.credentials = credentials;
    this.intentionalClose = false;
    this.clearTimers();
    this.openSocket(false);
  }

  disconnect(): void {
    this.intentionalClose = true;
    this.clearTimers();
    if (this.ws) {
      const s = this.ws;
      this.ws = null;
      if (s.readyState === WebSocket.OPEN || s.readyState === WebSocket.CONNECTING) {
        s.close(1000, 'Client disconnect');
      }
    }
    this.setStatus('disconnected');
  }

  clearSession(): void {
    this.sessionToken = undefined;
    this.playerId = null;
    clearStoredToken();
  }

  send(msg: ClientMessage): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return false;
    }
    this.ws.send(JSON.stringify(msg));
    return true;
  }

  getServerNowMs(): number {
    return Date.now() + this.serverOffsetMs;
  }

  getClockStats(): ClockSyncStats {
    return {
      offsetMs: this.serverOffsetMs,
      rttMs: Number.isFinite(this.bestRttMs) ? this.bestRttMs : 0,
      synced: this.clockSynced,
    };
  }

  getPlayerId(): string | null {
    return this.playerId;
  }

  getSessionToken(): string | undefined {
    return this.sessionToken;
  }

  getStatus(): ConnectionStatus {
    return this.status;
  }

  isConnected(): boolean {
    return this.status === 'connected' && this.ws?.readyState === WebSocket.OPEN;
  }

  /**
   * Feeds latest authoritative player snapshot into the interpolator.
   */
  updateRemoteSnapshots(players: PlayerState[]): void {
    const aliveIds = new Set<string>();
    for (const p of players) {
      if (p.id === this.playerId || p.connected === false) continue;
      aliveIds.add(p.id);
      this.remoteTargets.set(p.id, p);
      if (!this.remoteRendered.has(p.id)) {
        this.remoteRendered.set(p.id, {
          ...p,
          position: { ...p.position },
          velocity: { ...p.velocity },
        });
      }
    }
    for (const id of this.remoteTargets.keys()) {
      if (!aliveIds.has(id)) {
        this.remoteTargets.delete(id);
        this.remoteRendered.delete(id);
      }
    }
  }

  /**
   * Advances smooth exponential interpolation for remote players and returns cloned list.
   */
  getInterpolatedPlayers(dt: number, smoothing = 12): PlayerState[] {
    const clampedDt = Math.min(Math.max(dt, 0), 0.1);
    const alpha = 1 - Math.exp(-smoothing * clampedDt);
    const result: PlayerState[] = [];

    for (const [id, target] of this.remoteTargets.entries()) {
      const current = this.remoteRendered.get(id);
      if (!current) {
        this.remoteRendered.set(id, {
          ...target,
          position: { ...target.position },
          velocity: { ...target.velocity },
        });
        result.push(target);
        continue;
      }

      const dx = target.position.x - current.position.x;
      const dy = target.position.y - current.position.y;
      const dz = target.position.z - current.position.z;
      const distSq = dx * dx + dy * dy + dz * dz;

      // Snap on teleport (> 8m) so players don't streak across the plaza
      if (distSq > 64) {
        current.position.x = target.position.x;
        current.position.y = target.position.y;
        current.position.z = target.position.z;
        current.rotationY = target.rotationY;
      } else {
        current.position.x = lerp(current.position.x, target.position.x, alpha);
        current.position.y = lerp(current.position.y, target.position.y, alpha);
        current.position.z = lerp(current.position.z, target.position.z, alpha);
        current.rotationY = lerpAngle(current.rotationY, target.rotationY, alpha);
      }

      current.name = target.name;
      current.avatar = target.avatar;
      current.velocity = { ...target.velocity };
      current.animState = target.animState;
      current.equippedItemId = target.equippedItemId;
      current.onScooter = target.onScooter;
      current.isFrozen = target.isFrozen;
      current.seatInfo = target.seatInfo;
      current.prestige = target.prestige;
      current.activeDance = target.activeDance;
      current.halayLeaderId = target.halayLeaderId;
      current.crownCategory = target.crownCategory;
      current.lastActiveMs = target.lastActiveMs;
      current.connected = target.connected;
      current.bubbleText = target.bubbleText;
      current.bubbleMegaphone = target.bubbleMegaphone;
      current.bubbleExpiresAt = target.bubbleExpiresAt;

      result.push(current);
    }

    return result;
  }

  interpolatePlayerState(current: PlayerState, target: PlayerState, dt: number, smoothing = 12): PlayerState {
    const clampedDt = Math.min(Math.max(dt, 0), 0.1);
    const alpha = 1 - Math.exp(-smoothing * clampedDt);
    return {
      ...target,
      position: {
        x: lerp(current.position.x, target.position.x, alpha),
        y: lerp(current.position.y, target.position.y, alpha),
        z: lerp(current.position.z, target.position.z, alpha),
      },
      rotationY: lerpAngle(current.rotationY, target.rotationY, alpha),
      velocity: { ...target.velocity },
    };
  }

  private openSocket(isReconnect: boolean): void {
    if (this.ws) {
      const old = this.ws;
      this.ws = null;
      old.onclose = null;
      old.onerror = null;
      old.onmessage = null;
      if (old.readyState === WebSocket.OPEN || old.readyState === WebSocket.CONNECTING) {
        old.close();
      }
    }

    this.setStatus(isReconnect ? 'reconnecting' : 'connecting');
    const ws = new WebSocket(this.wsUrl);
    this.ws = ws;

    ws.onopen = () => {
      if (this.ws !== ws) return;
      this.reconnectAttempt = 0;

      // Kick off RTT-compensated clock sync immediately + 2 quick follow-ups for tight initial lock
      this.sendClockPing();
      this.burstTimers.push(
        window.setTimeout(() => this.sendClockPing(), 400),
        window.setTimeout(() => this.sendClockPing(), 900)
      );
      this.clockTimer = window.setInterval(() => this.sendClockPing(), CLOCK_SYNC_INTERVAL_MS);

      if (this.credentials) {
        this.send({
          type: 'auth_join',
          password: this.credentials.password,
          name: this.credentials.name,
          avatar: this.credentials.avatar,
          sessionToken: this.sessionToken,
        });
      }
    };

    ws.onmessage = (event) => {
      if (this.ws !== ws) return;
      let msg: ServerMessage;
      try {
        msg = JSON.parse(String(event.data)) as ServerMessage;
      } catch {
        return;
      }
      this.handleServerMessage(msg);
    };

    ws.onerror = () => {
      // Close event handles reconnect
    };

    ws.onclose = (ev) => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.clearClockTimers();

      if (this.intentionalClose || ev.code === 4001) {
        this.setStatus(ev.code === 4001 ? 'auth_error' : 'disconnected');
        return;
      }

      this.scheduleReconnect();
    };
  }

  private handleServerMessage(msg: ServerMessage): void {
    if (msg.type === 'clock_pong') {
      const now = Date.now();
      const rttMs = Math.max(0, now - msg.clientSendMs);
      const offsetMs = msg.serverNowMs + rttMs / 2 - now;

      this.clockSamples.push({ rttMs, offsetMs, receivedAt: now });
      if (this.clockSamples.length > CLOCK_SAMPLE_WINDOW) {
        this.clockSamples.shift();
      }

      // Select lowest-RTT sample (NTP best-sample filtering)
      let best = this.clockSamples[0];
      for (let i = 1; i < this.clockSamples.length; i++) {
        if (this.clockSamples[i].rttMs < best.rttMs) {
          best = this.clockSamples[i];
        }
      }
      this.serverOffsetMs = best.offsetMs;
      this.bestRttMs = best.rttMs;
      this.clockSynced = true;
    } else if (msg.type === 'auth_ok') {
      this.playerId = msg.playerId;
      this.sessionToken = msg.sessionToken;
      writeStoredToken(msg.sessionToken);
      if (!this.clockSynced) {
        this.serverOffsetMs = msg.serverNowMs - Date.now();
      }
      this.updateRemoteSnapshots(msg.players);
      this.setStatus('connected');
    } else if (msg.type === 'auth_error') {
      this.intentionalClose = true;
      this.setStatus('auth_error');
    } else if (msg.type === 'players_snapshot') {
      this.updateRemoteSnapshots(msg.players);
    } else if (msg.type === 'player_left') {
      this.remoteTargets.delete(msg.playerId);
      this.remoteRendered.delete(msg.playerId);
    }

    this.emit(msg);
  }

  private sendClockPing(): void {
    this.send({ type: 'clock_ping', clientSendMs: Date.now() });
  }

  private scheduleReconnect(): void {
    this.setStatus('reconnecting');
    const exp = Math.min(this.reconnectAttempt, 4);
    const baseDelay = Math.min(MAX_RECONNECT_DELAY_MS, 1000 * Math.pow(2, exp));
    const jitter = Math.random() * 350;
    this.reconnectAttempt++;

    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
    }
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.intentionalClose && this.credentials) {
        this.openSocket(true);
      }
    }, baseDelay + jitter);
  }

  private emit<K extends ServerMessage['type']>(msg: ServerMessageByType<K>): void {
    const set = this.listeners[msg.type] as Set<(m: ServerMessageByType<K>) => void> | undefined;
    if (!set) return;
    for (const cb of set) {
      cb(msg);
    }
  }

  private setStatus(status: ConnectionStatus): void {
    if (this.status === status) return;
    this.status = status;
    for (const cb of this.statusListeners) {
      cb(status);
    }
  }

  private clearClockTimers(): void {
    if (this.clockTimer !== null) {
      window.clearInterval(this.clockTimer);
      this.clockTimer = null;
    }
    for (const t of this.burstTimers) {
      window.clearTimeout(t);
    }
    this.burstTimers = [];
  }

  private clearTimers(): void {
    this.clearClockTimers();
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }
}
