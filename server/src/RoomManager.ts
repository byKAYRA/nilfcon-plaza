import crypto from 'node:crypto';
import {
  BELL_COOLDOWN_MS,
  CHAOS_DURATION_MS,
  DEFAULT_AVATAR_CONFIG,
  DEFAULT_DJ_STATE,
  extractYouTubeVideoId,
  NEW_YEAR_TARGET_MS,
  PLAZA_HALF,
  POND_POSITION,
  type AnimationState,
  type AvatarConfig,
  type ChaosMode,
  type ChaosState,
  type ChatMessage,
  type DanceType,
  type DJState,
  type GameTableSummary,
  type LeaderboardEntry,
  type LensFilter,
  type MemoryPhoto,
  type MiniGameType,
  type PlacedCamera,
  type PlayerSeatInfo,
  type PlayerState,
  type PlazaMiniEventState,
  type RaffleState,
  type SkyBannerState,
  type Vec3,
  type WishLantern,
} from '@nilfcon/shared';

export const DISCONNECT_GRACE_MS = 90_000;
export const MAX_CHAT_HISTORY = 80;
export const MAX_CAMERAS = 6;
export const MAX_NAME_LENGTH = 24;
export const MAX_CHAT_LENGTH = 300;
export const MAX_CAMERA_NAME_LENGTH = 32;

const ALLOWED_LENS_FILTERS: ReadonlySet<LensFilter> = new Set<LensFilter>([
  'natural',
  'cinema',
  'vhs',
  'night',
]);

const ALLOWED_TRACK_IDS: ReadonlySet<string> = new Set<string>([
  'nilfcon_synthwave',
  'winter_lofi',
  'bosphorus_disco',
  'midnight_techno',
]);

const GAME_TYPE_DEFAULTS: Record<MiniGameType, { maxPlayers: number; labelPrefix: string }> = {
  okey: { maxPlayers: 4, labelPrefix: 'Okey Masası' },
  tavla: { maxPlayers: 2, labelPrefix: 'Tavla Masası' },
  pisti: { maxPlayers: 4, labelPrefix: 'Pişti Masası' },
  batak: { maxPlayers: 4, labelPrefix: 'Batak Masası' },
  gokart: { maxPlayers: 6, labelPrefix: 'Karting GP' },
  iceskating: { maxPlayers: 8, labelPrefix: 'Buz Pisti' },
  boxing: { maxPlayers: 2, labelPrefix: 'Boks Ringi' },
  snowball: { maxPlayers: 8, labelPrefix: 'Kartopu Arenası' },
  airhockey: { maxPlayers: 2, labelPrefix: 'Hava Hokeyi' },
  foosball: { maxPlayers: 4, labelPrefix: 'Langırt Masası' },
};

export interface JoinParams {
  name: string;
  avatar: AvatarConfig;
  sessionToken?: string;
  nowMs?: number;
}

export interface JoinResult {
  player: PlayerState;
  sessionToken: string;
  reconnected: boolean;
  restoreSeat: PlayerSeatInfo | null;
  systemMessage: ChatMessage;
}

export interface DisconnectResult {
  player: PlayerState;
  graceExpiresAt: number;
  temporary: true;
}

export interface RoomSnapshot {
  serverNowMs: number;
  players: PlayerState[];
  cameras: PlacedCamera[];
  dj: DJState;
  chatHistory: ChatMessage[];
  tables: GameTableSummary[];
  isNewYearReached: boolean;
}

export interface FinalLeaveInfo {
  playerId: string;
  name: string;
  previousSeat: PlayerSeatInfo | null;
  systemMessage: ChatMessage;
  djReleased: boolean;
  tablesChanged: boolean;
}

export interface PlaceCameraInput {
  name: string;
  position: Vec3;
  yaw: number;
  pitch: number;
  fov: number;
  filter: LensFilter;
  isRecording: boolean;
}

export interface UpdateCameraPatch {
  yaw?: number;
  pitch?: number;
  fov?: number;
  filter?: LensFilter;
  isRecording?: boolean;
  name?: string;
}

export interface MovePlayerInput {
  position: Vec3;
  rotationY: number;
  velocity: Vec3;
  animState: AnimationState;
  equippedItemId: string | null;
  onScooter: boolean;
}

function hashSecret(value: string): Buffer {
  return crypto.createHash('sha256').update(value, 'utf8').digest();
}

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return Math.max(min, Math.min(max, v));
}

function sanitizeText(raw: unknown, maxLen: number, fallback = ''): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!cleaned) return fallback;
  return cleaned.slice(0, maxLen);
}

function sanitizeVec3(v: Partial<Vec3> | undefined, limit: number): Vec3 {
  return {
    x: clamp(v?.x ?? 0, -limit, limit),
    y: clamp(v?.y ?? 0, -5, 40),
    z: clamp(v?.z ?? 0, -limit, limit),
  };
}

function sanitizeAvatar(raw: Partial<AvatarConfig> | undefined): AvatarConfig {
  const base: AvatarConfig = { ...DEFAULT_AVATAR_CONFIG };
  if (!raw || typeof raw !== 'object') return base;
  return {
    skinTone: typeof raw.skinTone === 'string' ? raw.skinTone.slice(0, 16) : base.skinTone,
    hairStyle: Math.floor(clamp(raw.hairStyle ?? base.hairStyle, 0, 15)),
    hairColor: typeof raw.hairColor === 'string' ? raw.hairColor.slice(0, 16) : base.hairColor,
    eyeStyle: Math.floor(clamp(raw.eyeStyle ?? base.eyeStyle, 0, 7)),
    eyeColor: typeof raw.eyeColor === 'string' ? raw.eyeColor.slice(0, 16) : base.eyeColor,
    eyebrowStyle: Math.floor(clamp(raw.eyebrowStyle ?? base.eyebrowStyle, 0, 5)),
    beardStyle: Math.floor(clamp(raw.beardStyle ?? base.beardStyle, 0, 5)),
    glassesStyle: Math.floor(clamp(raw.glassesStyle ?? base.glassesStyle, 0, 6)),
    blush: typeof raw.blush === 'boolean' ? raw.blush : base.blush,
    hatStyle: Math.floor(clamp(raw.hatStyle ?? base.hatStyle, 0, 23)),
    hatColor: typeof raw.hatColor === 'string' ? raw.hatColor.slice(0, 16) : base.hatColor,
    topStyle: Math.floor(clamp(raw.topStyle ?? base.topStyle, 0, 13)),
    topColor: typeof raw.topColor === 'string' ? raw.topColor.slice(0, 16) : base.topColor,
    topAccent: typeof raw.topAccent === 'string' ? raw.topAccent.slice(0, 16) : base.topAccent,
    bottomStyle: Math.floor(clamp(raw.bottomStyle ?? base.bottomStyle, 0, 9)),
    bottomColor: typeof raw.bottomColor === 'string' ? raw.bottomColor.slice(0, 16) : base.bottomColor,
    shoeColor: typeof raw.shoeColor === 'string' ? raw.shoeColor.slice(0, 16) : base.shoeColor,
    scarfStyle: Math.floor(clamp(raw.scarfStyle ?? base.scarfStyle, 0, 6)),
    scarfColor: typeof raw.scarfColor === 'string' ? raw.scarfColor.slice(0, 16) : base.scarfColor,
    backAccessory: Math.floor(clamp(raw.backAccessory ?? base.backAccessory, 0, 8)),
    pet:
      raw.pet === 'none' ||
      raw.pet === 'tekir' ||
      raw.pet === 'sarman' ||
      raw.pet === 'golden' ||
      raw.pet === 'husky' ||
      raw.pet === 'fox' ||
      raw.pet === 'penguin'
        ? raw.pet
        : base.pet,
    petName: sanitizeText(raw.petName, 20, base.petName),
    nametagColor: typeof raw.nametagColor === 'string' ? raw.nametagColor.slice(0, 16) : base.nametagColor,
    title: sanitizeText(raw.title, 28, base.title),
    chibiScale: clamp(raw.chibiScale ?? base.chibiScale, 0.92, 1.08),
  };
}

interface DisconnectedEntry {
  playerId: string;
  sessionToken: string;
  expiresAt: number;
  onFinalLeave?: (info: FinalLeaveInfo) => void;
}

export class RoomManager {
  private readonly passwordHash: Buffer;
  private readonly playersById = new Map<string, PlayerState>();
  private readonly tokenToPlayerId = new Map<string, string>();
  private readonly playerIdToToken = new Map<string, string>();
  private readonly disconnected = new Map<string, DisconnectedEntry>();
  private readonly chatHistory: ChatMessage[] = [];
  private readonly cameras = new Map<string, PlacedCamera>();
  private readonly tables = new Map<string, GameTableSummary>();
  private djState: DJState;
  private readonly wishLanterns: WishLantern[] = [];
  private readonly memoryPhotos: MemoryPhoto[] = [];
  private readonly lastDanceTickByPlayer = new Map<string, number>();
  private raffleState: RaffleState = {
    status: 'idle',
    participants: [],
    winnerId: null,
    winnerName: null,
    prizeLabel: 'NilfCon Sürpriz Yılbaşı Sandığı (+50 Bilet)',
    updatedAt: 0,
  };
  private miniEventState: PlazaMiniEventState = {
    active: false,
    kind: null,
    title: '',
    startedAtMs: 0,
    endsAtMs: 0,
  };
  private readonly leaderboards: Record<string, LeaderboardEntry[]> = {};
  private readonly passportStamps = new Map<string, Set<string>>();
  private readonly lastBellRingByPlayer = new Map<string, number>();
  private readonly parkourWriteTokens = new Set<string>();
  private skyBanner: SkyBannerState | null = null;
  private chaosState: ChaosState = {
    active: false,
    mode: null,
    title: '',
    triggeredBy: null,
    startedAtMs: 0,
    endsAtMs: 0,
  };

  constructor(password?: string) {
    const resolved = password ?? (process.env.NILFCON_PASSWORD || 'nilfcon2027');
    this.passwordHash = hashSecret(resolved);
    this.djState = {
      ...DEFAULT_DJ_STATE,
      updatedAt: Date.now(),
    };
    this.seedDefaultTables();
    this.addSystemMessage('NilfCon Yılbaşı Meydanı açıldı. Hoş geldiniz!', Date.now());
  }

  private seedDefaultTables(): void {
    const defaults: Array<{ tableId: string; gameType: MiniGameType; label: string; maxPlayers: number }> = [
      { tableId: 'okey-1', gameType: 'okey', label: 'Okey Masası 1', maxPlayers: 4 },
      { tableId: 'okey-2', gameType: 'okey', label: 'Okey Masası 2', maxPlayers: 4 },
      { tableId: 'tavla-1', gameType: 'tavla', label: 'Tavla Masası 1', maxPlayers: 2 },
      { tableId: 'tavla-2', gameType: 'tavla', label: 'Tavla Masası 2', maxPlayers: 2 },
      { tableId: 'pisti-1', gameType: 'pisti', label: 'Pişti Masası', maxPlayers: 4 },
      { tableId: 'batak-1', gameType: 'batak', label: 'Batak Masası', maxPlayers: 4 },
      { tableId: 'gokart-1', gameType: 'gokart', label: 'NilfCon Karting GP', maxPlayers: 8 },
      { tableId: 'iceskating-1', gameType: 'iceskating', label: 'Buz Pisti Yarışı', maxPlayers: 8 },
      { tableId: 'boxing-1', gameType: 'boxing', label: 'Boks Ringi', maxPlayers: 2 },
      { tableId: 'snowball_main', gameType: 'snowball', label: 'Kartopu Arenası', maxPlayers: 8 },
      { tableId: 'airhockey-1', gameType: 'airhockey', label: 'Hava Hokeyi', maxPlayers: 2 },
      { tableId: 'foosball-1', gameType: 'foosball', label: 'Langırt Masası', maxPlayers: 4 },
    ];
    for (const def of defaults) {
      this.tables.set(def.tableId, {
        tableId: def.tableId,
        gameType: def.gameType,
        label: def.label,
        maxPlayers: def.maxPlayers,
        players: [],
        status: 'waiting',
      });
    }
  }

  private randomSpawn(): { position: Vec3; rotationY: number } {
    const angle = Math.random() * Math.PI * 2;
    const radius = 11.4 + Math.random() * 3.8;
    const x = POND_POSITION.x + Math.cos(angle) * radius;
    const z = POND_POSITION.z + Math.sin(angle) * radius;
    const rotationY = Math.atan2(POND_POSITION.x - x, POND_POSITION.z - z);
    return { position: { x, y: 0, z }, rotationY };
  }

  private addSystemMessage(text: string, timestamp: number): ChatMessage {
    const msg: ChatMessage = {
      id: crypto.randomUUID(),
      senderId: 'system',
      senderName: 'NilfCon',
      senderColor: '#D4A259',
      text,
      megaphone: false,
      isSystem: true,
      timestamp,
    };
    this.chatHistory.push(msg);
    if (this.chatHistory.length > MAX_CHAT_HISTORY) {
      this.chatHistory.splice(0, this.chatHistory.length - MAX_CHAT_HISTORY);
    }
    return msg;
  }

  verifyPassword(pw: unknown): boolean {
    if (typeof pw !== 'string') return false;
    const candidateHash = hashSecret(pw);
    return crypto.timingSafeEqual(this.passwordHash, candidateHash);
  }

  join(params: JoinParams): JoinResult {
    const nowMs = params.nowMs ?? Date.now();
    const playerId = crypto.randomUUID();
    const sessionToken = crypto.randomUUID();
    const name = sanitizeText(params.name, MAX_NAME_LENGTH, 'Misafir');
    const avatar = sanitizeAvatar(params.avatar);
    const spawn = this.randomSpawn();

    const player: PlayerState = {
      id: playerId,
      name,
      avatar,
      position: spawn.position,
      rotationY: spawn.rotationY,
      velocity: { x: 0, y: 0, z: 0 },
      animState: 'idle',
      equippedItemId: null,
      onScooter: false,
      isFrozen: false,
      seatInfo: null,
      lastActiveMs: nowMs,
      connected: true,
      prestige: 0,
      activeDance: null,
      halayLeaderId: null,
      crownCategory: null,
    };

    this.playersById.set(playerId, player);
    this.tokenToPlayerId.set(sessionToken, playerId);
    this.playerIdToToken.set(playerId, sessionToken);

    const systemMessage = this.addSystemMessage(`${name} meydana katıldı.`, nowMs);
    return {
      player: this.clonePlayer(player),
      sessionToken,
      reconnected: false,
      restoreSeat: null,
      systemMessage,
    };
  }

  reconnectOrJoin(params: JoinParams): JoinResult {
    const nowMs = params.nowMs ?? Date.now();
    this.expireDisconnected(nowMs);

    const token = typeof params.sessionToken === 'string' ? params.sessionToken.trim() : '';
    if (token) {
      const existingId = this.tokenToPlayerId.get(token);
      if (existingId) {
        const existing = this.playersById.get(existingId);
        if (existing) {
          this.disconnected.delete(existingId);
          existing.connected = true;
          existing.lastActiveMs = nowMs;
          if (params.name) {
            existing.name = sanitizeText(params.name, MAX_NAME_LENGTH, existing.name);
          }
          if (params.avatar) {
            existing.avatar = sanitizeAvatar(params.avatar);
          }
          this.syncPlayerInTables(existing);
          const systemMessage = this.addSystemMessage(`${existing.name} yeniden bağlandı.`, nowMs);
          return {
            player: this.clonePlayer(existing),
            sessionToken: token,
            reconnected: true,
            restoreSeat: existing.seatInfo ? { ...existing.seatInfo } : null,
            systemMessage,
          };
        }
      }
    }

    return this.join({ ...params, nowMs });
  }

  disconnect(
    playerId: string,
    onFinalLeave?: (info: FinalLeaveInfo) => void,
    nowMs: number = Date.now()
  ): DisconnectResult | null {
    const player = this.playersById.get(playerId);
    if (!player) return null;

    const sessionToken = this.playerIdToToken.get(playerId);
    if (!sessionToken) return null;

    player.connected = false;
    player.velocity = { x: 0, y: 0, z: 0 };
    player.lastActiveMs = nowMs;
    this.syncPlayerInTables(player);

    const graceExpiresAt = nowMs + DISCONNECT_GRACE_MS;
    this.disconnected.set(playerId, {
      playerId,
      sessionToken,
      expiresAt: graceExpiresAt,
      onFinalLeave,
    });

    return {
      player: this.clonePlayer(player),
      graceExpiresAt,
      temporary: true,
    };
  }

  expireDisconnected(
    nowMs: number = Date.now(),
    globalOnFinalLeave?: (info: FinalLeaveInfo) => void
  ): FinalLeaveInfo[] {
    const expired: FinalLeaveInfo[] = [];

    for (const [playerId, entry] of this.disconnected.entries()) {
      if (nowMs < entry.expiresAt) continue;
      this.disconnected.delete(playerId);

      const player = this.playersById.get(playerId);
      this.tokenToPlayerId.delete(entry.sessionToken);
      this.playerIdToToken.delete(playerId);
      this.playersById.delete(playerId);
      this.lastDanceTickByPlayer.delete(playerId);
      this.passportStamps.delete(playerId);
      this.lastBellRingByPlayer.delete(playerId);
      if (this.raffleState.status === 'open') {
        this.raffleState.participants = this.raffleState.participants.filter((p) => p.playerId !== playerId);
      }

      if (!player) continue;

      // Clear any halay followers that were tethered to this leaving player
      for (const other of this.playersById.values()) {
        if (other.halayLeaderId === playerId) {
          other.halayLeaderId = null;
          if (other.activeDance === 'halay') other.activeDance = null;
        }
      }

      const previousSeat = player.seatInfo ? { ...player.seatInfo } : null;
      const tablesChanged = this.removePlayerFromAllTables(playerId);

      let djReleased = false;
      if (this.djState.activeDjId === playerId) {
        // Preserve last song, YouTube URL, settings & playing state when DJ disconnects
        this.djState = {
          ...this.djState,
          activeDjId: null,
          activeDjName: null,
          activeDjPrestige: 0,
          updatedAt: nowMs,
        };
        djReleased = true;
      }

      const systemMessage = this.addSystemMessage(`${player.name} meydandan ayrıldı.`, nowMs);
      const info: FinalLeaveInfo = {
        playerId,
        name: player.name,
        previousSeat,
        systemMessage,
        djReleased,
        tablesChanged,
      };
      expired.push(info);
      entry.onFinalLeave?.(info);
      globalOnFinalLeave?.(info);
    }

    return expired;
  }

  movePlayer(playerId: string, input: MovePlayerInput, nowMs: number = Date.now()): PlayerState | null {
    const player = this.playersById.get(playerId);
    if (!player) return null;

    // Allow extended Z/Y bounds along the northern 3D Sky Parkour corridor (x: 0..64, z: -232..-70)
    const rawPos = input.position;
    const inParkourCorridor =
      Number.isFinite(rawPos?.x) &&
      Number.isFinite(rawPos?.z) &&
      rawPos.x >= -2 &&
      rawPos.x <= 68 &&
      rawPos.z < -70;
    const inGoKartZone =
      Number.isFinite(rawPos?.x) &&
      Number.isFinite(rawPos?.z) &&
      rawPos.x < -18 &&
      rawPos.z > 18;
    if (inParkourCorridor) {
      player.position = {
        x: clamp(rawPos.x, -2, 68),
        y: clamp(Number.isFinite(rawPos.y) ? rawPos.y : 0, -2, 85),
        z: clamp(rawPos.z, -315, PLAZA_HALF - 0.5),
      };
    } else if (inGoKartZone) {
      player.position = {
        x: clamp(rawPos.x, -168, -18),
        y: clamp(Number.isFinite(rawPos.y) ? rawPos.y : 0, -5, 40),
        z: clamp(rawPos.z, 18, 168),
      };
    } else {
      player.position = sanitizeVec3(rawPos, PLAZA_HALF + 2);
    }
    player.rotationY = Number.isFinite(input.rotationY) ? input.rotationY : player.rotationY;
    player.velocity = sanitizeVec3(input.velocity, 40);
    player.animState = input.animState;
    player.equippedItemId =
      typeof input.equippedItemId === 'string' && input.equippedItemId.length > 0
        ? input.equippedItemId.slice(0, 40)
        : null;
    player.onScooter = Boolean(input.onScooter);
    player.lastActiveMs = nowMs;

    return this.clonePlayer(player);
  }

  updateAvatar(
    playerId: string,
    avatar: AvatarConfig,
    name?: string,
    nowMs: number = Date.now()
  ): PlayerState | null {
    const player = this.playersById.get(playerId);
    if (!player) return null;

    player.avatar = sanitizeAvatar(avatar);
    if (name) {
      player.name = sanitizeText(name, MAX_NAME_LENGTH, player.name);
      this.syncPlayerInTables(player);
      if (this.djState.activeDjId === playerId) {
        this.djState = { ...this.djState, activeDjName: player.name, updatedAt: nowMs };
      }
    }
    player.lastActiveMs = nowMs;
    return this.clonePlayer(player);
  }

  setPlayerFrozen(playerId: string, isFrozen: boolean): PlayerState | null {
    const player = this.playersById.get(playerId);
    if (!player) return null;
    player.isFrozen = isFrozen;
    return this.clonePlayer(player);
  }

  addChat(
    playerId: string,
    text: string,
    megaphone = false,
    nowMs: number = Date.now()
  ): ChatMessage | null {
    const player = this.playersById.get(playerId);
    if (!player) return null;

    const clean = sanitizeText(text, MAX_CHAT_LENGTH, '');
    if (!clean) return null;

    const msg: ChatMessage = {
      id: crypto.randomUUID(),
      senderId: player.id,
      senderName: player.name,
      senderColor: player.avatar.nametagColor || '#D4A259',
      text: clean,
      megaphone: Boolean(megaphone),
      isSystem: false,
      timestamp: nowMs,
    };

    this.chatHistory.push(msg);
    if (this.chatHistory.length > MAX_CHAT_HISTORY) {
      this.chatHistory.splice(0, this.chatHistory.length - MAX_CHAT_HISTORY);
    }

    player.bubbleText = clean;
    player.bubbleMegaphone = Boolean(megaphone);
    player.bubbleExpiresAt = nowMs + (megaphone ? 9_000 : 6_000);
    player.lastActiveMs = nowMs;

    return { ...msg };
  }

  placeCamera(
    ownerId: string,
    data: PlaceCameraInput,
    nowMs: number = Date.now()
  ): { ok: true; camera: PlacedCamera; cameras: PlacedCamera[] } | { ok: false; error: string } {
    const owner = this.playersById.get(ownerId);
    if (!owner) return { ok: false, error: 'Oyuncu bulunamadı.' };

    if (this.cameras.size >= MAX_CAMERAS) {
      return { ok: false, error: `Meydanda en fazla ${MAX_CAMERAS} tripod kamera bulunabilir.` };
    }

    const filter: LensFilter = ALLOWED_LENS_FILTERS.has(data.filter) ? data.filter : 'natural';
    const camera: PlacedCamera = {
      id: crypto.randomUUID(),
      name: sanitizeText(data.name, MAX_CAMERA_NAME_LENGTH, `Tripod ${this.cameras.size + 1}`),
      ownerId: owner.id,
      ownerName: owner.name,
      position: sanitizeVec3(data.position, PLAZA_HALF - 1),
      yaw: Number.isFinite(data.yaw) ? data.yaw : 0,
      pitch: clamp(data.pitch ?? 0, -1.2, 1.2),
      fov: clamp(data.fov ?? 52, 20, 95),
      filter,
      isRecording: Boolean(data.isRecording),
      createdAt: nowMs,
    };

    this.cameras.set(camera.id, camera);
    return { ok: true, camera: this.cloneCamera(camera), cameras: this.getCameras() };
  }

  updateCamera(
    playerId: string,
    cameraId: string,
    patch: UpdateCameraPatch
  ): { ok: true; camera: PlacedCamera; cameras: PlacedCamera[] } | { ok: false; error: string } {
    if (!this.playersById.has(playerId)) return { ok: false, error: 'Oyuncu bulunamadı.' };
    const cam = this.cameras.get(cameraId);
    if (!cam) return { ok: false, error: 'Kamera bulunamadı.' };

    if (typeof patch.yaw === 'number' && Number.isFinite(patch.yaw)) {
      cam.yaw = patch.yaw;
    }
    if (typeof patch.pitch === 'number' && Number.isFinite(patch.pitch)) {
      cam.pitch = clamp(patch.pitch, -1.2, 1.2);
    }
    if (typeof patch.fov === 'number' && Number.isFinite(patch.fov)) {
      cam.fov = clamp(patch.fov, 20, 95);
    }
    if (patch.filter && ALLOWED_LENS_FILTERS.has(patch.filter)) {
      cam.filter = patch.filter;
    }
    if (typeof patch.isRecording === 'boolean') {
      cam.isRecording = patch.isRecording;
    }
    if (typeof patch.name === 'string') {
      cam.name = sanitizeText(patch.name, MAX_CAMERA_NAME_LENGTH, cam.name);
    }

    return { ok: true, camera: this.cloneCamera(cam), cameras: this.getCameras() };
  }

  removeCamera(
    playerId: string,
    cameraId: string
  ): { ok: true; cameras: PlacedCamera[] } | { ok: false; error: string } {
    const cam = this.cameras.get(cameraId);
    if (!cam) return { ok: false, error: 'Kamera bulunamadı.' };

    const owner = this.playersById.get(cam.ownerId);
    if (cam.ownerId !== playerId && owner && owner.connected) {
      return { ok: false, error: 'Bu tripod kamerayı sadece sahibi kaldırabilir.' };
    }

    this.cameras.delete(cameraId);
    return { ok: true, cameras: this.getCameras() };
  }

  claimDj(
    playerId: string,
    nowMs: number = Date.now()
  ): { ok: true; dj: DJState } | { ok: false; error: string; dj: DJState } {
    const player = this.playersById.get(playerId);
    if (!player) return { ok: false, error: 'Oyuncu bulunamadı.', dj: this.getDjState() };

    const currentDj = this.djState.activeDjId ? this.playersById.get(this.djState.activeDjId) : null;
    if (currentDj && currentDj.connected && currentDj.id !== playerId) {
      return {
        ok: false,
        error: `DJ kabini şu anda ${currentDj.name} tarafından kullanılıyor.`,
        dj: this.getDjState(),
      };
    }

    this.djState = {
      ...this.djState,
      activeDjId: player.id,
      activeDjName: player.name,
      activeDjPrestige: player.prestige,
      updatedAt: nowMs,
    };
    return { ok: true, dj: this.getDjState() };
  }

  forceTakeoverDj(
    playerId: string,
    nowMs: number = Date.now()
  ): { ok: true; dj: DJState; replacedName: string | null } | { ok: false; error: string; dj: DJState } {
    const challenger = this.playersById.get(playerId);
    if (!challenger) return { ok: false, error: 'Oyuncu bulunamadı.', dj: this.getDjState() };

    const currentDj = this.djState.activeDjId ? this.playersById.get(this.djState.activeDjId) : null;
    if (!currentDj || !currentDj.connected || currentDj.id === playerId) {
      const res = this.claimDj(playerId, nowMs);
      return res.ok ? { ok: true, dj: res.dj, replacedName: null } : res;
    }

    if (challenger.prestige <= currentDj.prestige) {
      return {
        ok: false,
        error: `Devralmak için ${currentDj.name}'den (${currentDj.prestige}) daha yüksek prestij gerekli. Dans ederek prestij kazan! (Senin: ${challenger.prestige})`,
        dj: this.getDjState(),
      };
    }

    const replacedName = currentDj.name;
    this.djState = {
      ...this.djState,
      activeDjId: challenger.id,
      activeDjName: challenger.name,
      activeDjPrestige: challenger.prestige,
      updatedAt: nowMs,
    };
    return { ok: true, dj: this.getDjState(), replacedName };
  }

  setDjYouTube(
    playerId: string,
    url: string,
    title?: string,
    nowMs: number = Date.now()
  ): { ok: true; dj: DJState } | { ok: false; error: string; dj: DJState } {
    if (this.djState.activeDjId !== playerId) {
      return {
        ok: false,
        error: 'YouTube şarkısı koymak için önce DJ masasını devralmalısın.',
        dj: this.getDjState(),
      };
    }
    const videoId = extractYouTubeVideoId(url);
    if (!videoId) {
      return { ok: false, error: 'Geçerli bir YouTube linki gir.', dj: this.getDjState() };
    }
    this.djState = {
      ...this.djState,
      mode: 'youtube',
      youtubeUrl: url.trim().slice(0, 240),
      youtubeVideoId: videoId,
      youtubeTitle: sanitizeText(title, 60, `YouTube • ${videoId}`),
      playbackStartedAtMs: nowMs,
      playbackOffsetSec: 0,
      isPlaying: true,
      updatedAt: nowMs,
    };
    return { ok: true, dj: this.getDjState() };
  }

  tickDancePrestige(
    playerId: string,
    dance: DanceType,
    nowMs: number = Date.now()
  ): { ok: boolean; player?: PlayerState; djUpdated?: boolean } {
    const player = this.playersById.get(playerId);
    if (!player) return { ok: false };
    const last = this.lastDanceTickByPlayer.get(playerId) ?? 0;
    if (nowMs - last < 1400) return { ok: false };
    this.lastDanceTickByPlayer.set(playerId, nowMs);
    player.prestige += 2;
    player.activeDance = dance;
    let djUpdated = false;
    if (this.djState.activeDjId === playerId) {
      this.djState = { ...this.djState, activeDjPrestige: player.prestige, updatedAt: nowMs };
      djUpdated = true;
    }
    return { ok: true, player: this.clonePlayer(player), djUpdated };
  }

  launchWishLantern(playerId: string, text: string, origin: Vec3, nowMs: number = Date.now()): WishLantern | null {
    const player = this.playersById.get(playerId);
    if (!player) return null;
    const clean = sanitizeText(text, 80, 'Mutlu yıllar 2027!');
    const colors = ['#FFCF70', '#FFA857', '#FFE5B4', '#F4A261'];
    const lantern: WishLantern = {
      id: crypto.randomUUID(),
      authorName: player.name,
      text: clean,
      origin: sanitizeVec3(origin, PLAZA_HALF - 4),
      createdAt: nowMs,
      color: colors[crypto.randomInt(0, colors.length)],
    };
    this.wishLanterns.push(lantern);
    if (this.wishLanterns.length > 40) this.wishLanterns.splice(0, this.wishLanterns.length - 40);
    return lantern;
  }

  getWishLanterns(): WishLantern[] {
    return [...this.wishLanterns];
  }

  pinMemoryPhoto(playerId: string, dataUrl: string, caption?: string, nowMs: number = Date.now()): MemoryPhoto | null {
    const player = this.playersById.get(playerId);
    if (!player) return null;
    if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/') || dataUrl.length > 420_000) return null;
    const photo: MemoryPhoto = {
      id: crypto.randomUUID(),
      authorName: player.name,
      dataUrl,
      caption: sanitizeText(caption, 48, 'NilfCon 2027 Hatırası'),
      createdAt: nowMs,
    };
    this.memoryPhotos.unshift(photo);
    if (this.memoryPhotos.length > 12) this.memoryPhotos.length = 12;
    return photo;
  }

  getMemoryPhotos(): MemoryPhoto[] {
    return [...this.memoryPhotos];
  }

  startHalay(playerId: string): PlayerState | null {
    const player = this.playersById.get(playerId);
    if (!player) return null;
    player.halayLeaderId = player.id;
    player.activeDance = 'halay';
    return this.clonePlayer(player);
  }

  joinHalay(playerId: string, leaderId: string): PlayerState | null {
    const player = this.playersById.get(playerId);
    const leader = this.playersById.get(leaderId);
    if (!player || !leader) return null;
    player.halayLeaderId = leader.halayLeaderId || leader.id;
    player.activeDance = 'halay';
    return this.clonePlayer(player);
  }

  leaveHalay(playerId: string): PlayerState | null {
    const player = this.playersById.get(playerId);
    if (!player) return null;
    player.halayLeaderId = null;
    if (player.activeDance === 'halay') player.activeDance = null;
    // Release any followers if this player was the halay leader
    for (const other of this.playersById.values()) {
      if (other.halayLeaderId === playerId) {
        other.halayLeaderId = null;
        if (other.activeDance === 'halay') other.activeDance = null;
      }
    }
    return this.clonePlayer(player);
  }

  joinRaffle(playerId: string, nowMs: number = Date.now()): RaffleState {
    const player = this.playersById.get(playerId);
    if (!player) return { ...this.raffleState };
    if (this.raffleState.status === 'idle' || this.raffleState.status === 'done') {
      this.raffleState = {
        status: 'open',
        participants: [],
        winnerId: null,
        winnerName: null,
        prizeLabel: 'NilfCon Sürpriz Yılbaşı Sandığı (+50 Bilet)',
        updatedAt: nowMs,
      };
    }
    if (!this.raffleState.participants.some((p) => p.playerId === playerId)) {
      this.raffleState.participants.push({ playerId, name: player.name });
      this.raffleState.updatedAt = nowMs;
    }
    return { ...this.raffleState, participants: [...this.raffleState.participants] };
  }

  drawRaffle(nowMs: number = Date.now()): RaffleState | null {
    if (this.raffleState.status !== 'open' || this.raffleState.participants.length === 0) return null;
    const idx = crypto.randomInt(0, this.raffleState.participants.length);
    const winner = this.raffleState.participants[idx];
    this.raffleState = {
      ...this.raffleState,
      status: 'done',
      winnerId: winner.playerId,
      winnerName: winner.name,
      updatedAt: nowMs,
    };
    return { ...this.raffleState, participants: [...this.raffleState.participants] };
  }

  getRaffleState(): RaffleState {
    return { ...this.raffleState, participants: [...this.raffleState.participants] };
  }

  startMiniEvent(kind: Exclude<PlazaMiniEventState['kind'], null>, nowMs: number = Date.now()): PlazaMiniEventState {
    const titles: Record<Exclude<PlazaMiniEventState['kind'], null>, string> = {
      gokart_gp: 'Karting GP Başlıyor!',
      snowball_clash: 'Kartopu Baskını!',
      ice_hunt: 'Buz Pisti Altın Avı!',
      dj_dance_off: 'DJ Sahnesi Dans Kapışması!',
    };
    this.miniEventState = {
      active: true,
      kind,
      title: titles[kind],
      startedAtMs: nowMs,
      endsAtMs: nowMs + 150_000,
    };
    return { ...this.miniEventState };
  }

  getMiniEventState(): PlazaMiniEventState {
    return { ...this.miniEventState };
  }

  expireMiniEvent(nowMs: number = Date.now()): PlazaMiniEventState | null {
    if (this.miniEventState.active && nowMs >= this.miniEventState.endsAtMs) {
      this.miniEventState = {
        active: false,
        kind: null,
        title: '',
        startedAtMs: 0,
        endsAtMs: 0,
      };
      return { ...this.miniEventState };
    }
    return null;
  }

  stampPassport(playerId: string, stampId: string): string[] {
    let set = this.passportStamps.get(playerId);
    if (!set) {
      set = new Set<string>();
      this.passportStamps.set(playerId, set);
    }
    set.add(stampId.slice(0, 32));
    return Array.from(set);
  }

  recordLeaderboardScore(category: string, playerId: string, score: number, label: string): void {
    const player = this.playersById.get(playerId);
    if (!player) return;
    const list = this.leaderboards[category] ?? [];
    const existing = list.find((e) => e.playerId === playerId);
    if (existing) {
      if (score > existing.score) {
        existing.score = score;
        existing.label = label;
      }
      existing.name = player.name;
    } else {
      list.push({ playerId, name: player.name, score, label });
    }
    list.sort((a, b) => b.score - a.score);
    this.leaderboards[category] = list.slice(0, 6);
    if (list[0]) {
      for (const p of this.playersById.values()) {
        if (p.crownCategory === category && p.id !== list[0].playerId) p.crownCategory = null;
      }
      const leader = this.playersById.get(list[0].playerId);
      if (leader) leader.crownCategory = category;
    }
  }

  getLeaderboards(): Record<string, LeaderboardEntry[]> {
    return this.leaderboards;
  }

  addCountryNewYearAnnouncement(flag: string, countryName: string, nowMs: number = Date.now()): ChatMessage {
    return this.addSystemMessage(`${flag} ${countryName} yeni yıla girdi! 🎉`, nowMs);
  }

  ringBell(
    playerId: string,
    nowMs: number = Date.now()
  ):
    | { ok: true; chaos: ChaosState; systemMessage: ChatMessage }
    | { ok: false; remainingMs: number; message: string } {
    const player = this.playersById.get(playerId);
    if (!player) return { ok: false, remainingMs: 0, message: 'Oyuncu bulunamadı.' };

    const lastRing = this.lastBellRingByPlayer.get(playerId) ?? 0;
    const elapsed = nowMs - lastRing;
    if (lastRing > 0 && elapsed < BELL_COOLDOWN_MS) {
      const remainingMs = BELL_COOLDOWN_MS - elapsed;
      const mins = Math.floor(remainingMs / 60_000);
      const secs = Math.ceil((remainingMs % 60_000) / 1000);
      const timeLabel = mins > 0 ? `${mins}dk ${secs}sn` : `${secs}sn`;
      return {
        ok: false,
        remainingMs,
        message: `Yılbaşı Çanını tekrar çalmak için ${timeLabel} beklemelisin.`,
      };
    }

    const modes: Array<{ mode: ChaosMode; title: string }> = [
      { mode: 'low_gravity', title: 'Düşük Yerçekimi!' },
      { mode: 'big_head', title: 'Dev Kafa Modu!' },
      { mode: 'super_speed', title: 'Turbo Hız!' },
      { mode: 'slippery_plaza', title: 'Buz Gibi Kaygan Meydan!' },
      { mode: 'confetti_storm', title: 'Konfeti & Fişek Fırtınası!' },
    ];
    const picked = modes[crypto.randomInt(0, modes.length)];
    this.lastBellRingByPlayer.set(playerId, nowMs);
    this.chaosState = {
      active: true,
      mode: picked.mode,
      title: picked.title,
      triggeredBy: player.name,
      startedAtMs: nowMs,
      endsAtMs: nowMs + CHAOS_DURATION_MS,
    };
    const systemMessage = this.addSystemMessage(
      `🔔 ${player.name} Yılbaşı Çanını çaldı: ${picked.title} (25 sn)`,
      nowMs
    );
    return { ok: true, chaos: { ...this.chaosState }, systemMessage };
  }

  expireChaos(nowMs: number = Date.now()): ChaosState | null {
    if (this.chaosState.active && nowMs >= this.chaosState.endsAtMs) {
      this.chaosState = {
        active: false,
        mode: null,
        title: '',
        triggeredBy: null,
        startedAtMs: 0,
        endsAtMs: 0,
      };
      return { ...this.chaosState };
    }
    return null;
  }

  getChaosState(): ChaosState {
    return { ...this.chaosState };
  }

  releaseDj(
    playerId: string,
    nowMs: number = Date.now()
  ): { ok: true; dj: DJState } | { ok: false; error: string; dj: DJState } {
    if (this.djState.activeDjId && this.djState.activeDjId !== playerId) {
      return { ok: false, error: 'DJ kabini sende değil.', dj: this.getDjState() };
    }

    // Preserve last song, YouTube URL, settings & playing state when DJ leaves!
    this.djState = {
      ...this.djState,
      activeDjId: null,
      activeDjName: null,
      activeDjPrestige: 0,
      updatedAt: nowMs,
    };
    return { ok: true, dj: this.getDjState() };
  }

  updateDj(
    playerId: string,
    patch: Partial<Omit<DJState, 'activeDjId' | 'activeDjName' | 'updatedAt'>>,
    nowMs: number = Date.now()
  ): { ok: true; dj: DJState } | { ok: false; error: string; dj: DJState } {
    if (this.djState.activeDjId !== playerId) {
      return {
        ok: false,
        error: 'Müzik kontrollerini değiştirmek için önce DJ kabinine geçmelisin.',
        dj: this.getDjState(),
      };
    }

    const next: DJState = { ...this.djState, updatedAt: nowMs };
    if (patch.mode === 'preset' || patch.mode === 'live' || patch.mode === 'youtube') {
      next.mode = patch.mode;
    }
    if (typeof patch.playbackRate === 'number' && Number.isFinite(patch.playbackRate)) {
      const nextRate = clamp(patch.playbackRate, 0.75, 1.5);
      // Commit elapsed playback time at the OLD rate before switching rate so YouTube never jumps!
      if (this.djState.isPlaying && this.djState.playbackStartedAtMs > 0 && Math.abs(nextRate - this.djState.playbackRate) > 0.001) {
        const elapsedSec = Math.max(0, (nowMs - this.djState.playbackStartedAtMs) / 1000) * this.djState.playbackRate;
        next.playbackOffsetSec = this.djState.playbackOffsetSec + elapsedSec;
        next.playbackStartedAtMs = nowMs;
      }
      next.playbackRate = nextRate;
    }
    if (typeof patch.playbackOffsetSec === 'number' && Number.isFinite(patch.playbackOffsetSec)) {
      next.playbackOffsetSec = Math.max(0, patch.playbackOffsetSec);
      next.playbackStartedAtMs = nowMs;
    }
    if (typeof patch.isPlaying === 'boolean' && patch.isPlaying !== this.djState.isPlaying) {
      if (patch.isPlaying) {
        next.playbackStartedAtMs = nowMs;
      } else {
        const elapsed = Math.max(0, (nowMs - this.djState.playbackStartedAtMs) / 1000) * this.djState.playbackRate;
        next.playbackOffsetSec = this.djState.playbackOffsetSec + elapsed;
      }
    }
    if (typeof patch.trackId === 'string' && ALLOWED_TRACK_IDS.has(patch.trackId)) {
      next.trackId = patch.trackId;
    }
    if (typeof patch.bpm === 'number' && Number.isFinite(patch.bpm)) {
      next.bpm = Math.round(clamp(patch.bpm, 60, 180));
    }
    if (typeof patch.crossfader === 'number' && Number.isFinite(patch.crossfader)) {
      next.crossfader = clamp(patch.crossfader, -1, 1);
    }
    if (typeof patch.lowPassHz === 'number' && Number.isFinite(patch.lowPassHz)) {
      next.lowPassHz = clamp(patch.lowPassHz, 250, 18000);
    }
    if (typeof patch.highPassHz === 'number' && Number.isFinite(patch.highPassHz)) {
      next.highPassHz = clamp(patch.highPassHz, 20, 2500);
    }
    if (typeof patch.volume === 'number' && Number.isFinite(patch.volume)) {
      next.volume = clamp(patch.volume, 0, 1);
    }
    if (typeof patch.isPlaying === 'boolean') {
      next.isPlaying = patch.isPlaying;
    }
    if (typeof patch.strobeActive === 'boolean') {
      next.strobeActive = patch.strobeActive;
    }
    if (typeof patch.fogActive === 'boolean') {
      next.fogActive = patch.fogActive;
    }

    this.djState = next;
    return { ok: true, dj: this.getDjState() };
  }

  triggerPad(
    playerId: string,
    padIndex: number
  ): { ok: true; padIndex: number } | { ok: false; error: string } {
    if (this.djState.activeDjId !== playerId) {
      return { ok: false, error: 'Ped çalmak için DJ kabininde olmalısın.' };
    }
    const idx = Math.floor(padIndex);
    if (!Number.isFinite(idx) || idx < 0 || idx > 15) {
      return { ok: false, error: 'Geçersiz DJ ped indeksi.' };
    }
    return { ok: true, padIndex: idx };
  }

  setPlayerSeat(playerId: string, seat: PlayerSeatInfo | null): GameTableSummary[] {
    const player = this.playersById.get(playerId);
    if (!player) return this.getTableSummaries();

    this.removePlayerFromAllTables(playerId);
    player.seatInfo = seat ? { ...seat } : null;

    if (seat) {
      let table = this.tables.get(seat.tableId);
      if (!table) {
        const meta = GAME_TYPE_DEFAULTS[seat.gameType];
        table = {
          tableId: seat.tableId,
          gameType: seat.gameType,
          label: `${meta.labelPrefix} (${seat.tableId})`,
          maxPlayers: meta.maxPlayers,
          players: [],
          status: 'waiting',
        };
        this.tables.set(seat.tableId, table);
      }

      const existingSlot = table.players.findIndex((p) => p.seatIndex === seat.seatIndex);
      if (existingSlot !== -1 && table.players[existingSlot].playerId !== playerId) {
        table.players.splice(existingSlot, 1);
      }

      table.players.push({
        playerId: player.id,
        name: player.name,
        seatIndex: seat.seatIndex,
        connected: player.connected,
      });
      table.players.sort((a, b) => a.seatIndex - b.seatIndex);
    }

    return this.getTableSummaries();
  }

  findAvailableSeat(gameType: MiniGameType, tableId: string, preferredSeat?: number): number | null {
    let table = this.tables.get(tableId);
    if (!table) {
      const meta = GAME_TYPE_DEFAULTS[gameType];
      table = {
        tableId,
        gameType,
        label: `${meta.labelPrefix} (${tableId})`,
        maxPlayers: meta.maxPlayers,
        players: [],
        status: 'waiting',
      };
      this.tables.set(tableId, table);
    }

    const occupied = new Set(table.players.map((p) => p.seatIndex));
    if (
      typeof preferredSeat === 'number' &&
      preferredSeat >= 0 &&
      preferredSeat < table.maxPlayers &&
      !occupied.has(preferredSeat)
    ) {
      return preferredSeat;
    }

    for (let i = 0; i < table.maxPlayers; i++) {
      if (!occupied.has(i)) return i;
    }
    return null;
  }

  setTableStatus(tableId: string, status: GameTableSummary['status']): GameTableSummary[] {
    const table = this.tables.get(tableId);
    if (table) {
      table.status = status;
    }
    return this.getTableSummaries();
  }

  getPlayer(playerId: string): PlayerState | null {
    const p = this.playersById.get(playerId);
    return p ? this.clonePlayer(p) : null;
  }

  getPlayers(nowMs: number = Date.now()): PlayerState[] {
    const result: PlayerState[] = [];
    for (const p of this.playersById.values()) {
      const clone = this.clonePlayer(p);
      if (clone.bubbleExpiresAt && nowMs > clone.bubbleExpiresAt) {
        clone.bubbleText = undefined;
        clone.bubbleMegaphone = undefined;
        clone.bubbleExpiresAt = undefined;
      }
      result.push(clone);
    }
    return result;
  }

  getOnlineCount(): number {
    let count = 0;
    for (const p of this.playersById.values()) {
      if (p.connected) count++;
    }
    return count;
  }

  getCameras(): PlacedCamera[] {
    return Array.from(this.cameras.values()).map((c) => this.cloneCamera(c));
  }

  grantParkourSkyWrite(playerId: string): boolean {
    if (!this.playersById.has(playerId)) return false;
    this.parkourWriteTokens.add(playerId);
    return true;
  }

  setParkourSkyText(
    playerId: string,
    rawText: string,
    nowMs: number = Date.now()
  ):
    | { ok: true; banner: SkyBannerState; systemMessage: ChatMessage }
    | { ok: false; error: string } {
    const player = this.playersById.get(playerId);
    if (!player) return { ok: false, error: 'Oyuncu bulunamadı.' };
    if (!this.parkourWriteTokens.has(playerId)) {
      return {
        ok: false,
        error: 'Gökyüzü yazısını değiştirmek için parkuru tekrar bitirmelisin!',
      };
    }
    const clean = sanitizeText(rawText, 48, '');
    if (!clean) {
      return { ok: false, error: 'Gökyüzü yazısı boş olamaz.' };
    }
    // Consume the one-time token — player must finish parkour again to edit it
    this.parkourWriteTokens.delete(playerId);
    this.skyBanner = {
      text: clean,
      authorName: player.name,
      updatedAt: nowMs,
    };
    const systemMessage = this.addSystemMessage(
      `🏔️ ${player.name} gökyüzü parkurunu bitirdi ve gökyüzüne yazdı: "${clean}"`,
      nowMs
    );
    return { ok: true, banner: { ...this.skyBanner }, systemMessage };
  }

  getSkyBanner(): SkyBannerState | null {
    return this.skyBanner ? { ...this.skyBanner } : null;
  }

  getDjState(): DJState {
    return { ...this.djState };
  }

  getChatHistory(): ChatMessage[] {
    return this.chatHistory.map((m) => ({ ...m }));
  }

  getTableSummaries(): GameTableSummary[] {
    return Array.from(this.tables.values()).map((t) => ({
      tableId: t.tableId,
      gameType: t.gameType,
      label: t.label,
      maxPlayers: t.maxPlayers,
      status: t.status,
      players: t.players.map((p) => ({ ...p })),
    }));
  }

  getSnapshot(nowMs: number = Date.now()): RoomSnapshot {
    return {
      serverNowMs: nowMs,
      players: this.getPlayers(nowMs),
      cameras: this.getCameras(),
      dj: this.getDjState(),
      chatHistory: this.getChatHistory(),
      tables: this.getTableSummaries(),
      isNewYearReached: nowMs >= NEW_YEAR_TARGET_MS,
    };
  }

  private removePlayerFromAllTables(playerId: string): boolean {
    let changed = false;
    for (const table of this.tables.values()) {
      const before = table.players.length;
      table.players = table.players.filter((p) => p.playerId !== playerId);
      if (table.players.length !== before) {
        changed = true;
        if (table.players.length === 0 && table.status !== 'waiting') {
          table.status = 'waiting';
        }
      }
    }
    return changed;
  }

  private syncPlayerInTables(player: PlayerState): void {
    for (const table of this.tables.values()) {
      for (const slot of table.players) {
        if (slot.playerId === player.id) {
          slot.name = player.name;
          slot.connected = player.connected;
        }
      }
    }
  }

  private clonePlayer(p: PlayerState): PlayerState {
    return {
      ...p,
      avatar: { ...p.avatar },
      position: { ...p.position },
      velocity: { ...p.velocity },
      seatInfo: p.seatInfo ? { ...p.seatInfo } : null,
    };
  }

  private cloneCamera(c: PlacedCamera): PlacedCamera {
    return {
      ...c,
      position: { ...c.position },
    };
  }
}
