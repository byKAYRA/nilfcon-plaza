import type {
  AnimationState,
  AvatarConfig,
  ChaosState,
  ChatMessage,
  DanceType,
  DJState,
  LeaderboardEntry,
  LensFilter,
  MemoryPhoto,
  MiniGameType,
  PlacedCamera,
  PlayerSeatInfo,
  PlayerState,
  PlazaMiniEventState,
  RaffleState,
  SkyBannerState,
  Vec3,
  WishLantern,
} from './types.js';

export interface AuthJoinRequest {
  password: string;
  name: string;
  avatar: AvatarConfig;
  sessionToken?: string;
}

export interface WorldItemEvent {
  id: string;
  playerId: string;
  itemId: string;
  action: string;
  position: Vec3;
  direction?: Vec3;
  timestamp: number;
}

export interface GameTableSummary {
  tableId: string;
  gameType: MiniGameType;
  label: string;
  maxPlayers: number;
  players: { playerId: string; name: string; seatIndex: number; connected: boolean }[];
  status: 'waiting' | 'playing' | 'finished';
}

export type ClientMessage =
  | {
      type: 'auth_join';
      password: string;
      name: string;
      avatar: AvatarConfig;
      sessionToken?: string;
    }
  | { type: 'clock_ping'; clientSendMs: number }
  | {
      type: 'player_move';
      position: Vec3;
      rotationY: number;
      velocity: Vec3;
      animState: AnimationState;
      equippedItemId: string | null;
      onScooter: boolean;
    }
  | { type: 'avatar_update'; avatar: AvatarConfig; name: string }
  | { type: 'chat_send'; text: string; megaphone?: boolean }
  | { type: 'emote'; animState: AnimationState }
  | { type: 'item_effect'; itemId: string; action: string; position: Vec3; direction?: Vec3 }
  | { type: 'camera_place'; camera: Omit<PlacedCamera, 'id' | 'ownerId' | 'ownerName' | 'createdAt'> }
  | { type: 'camera_update'; cameraId: string; yaw?: number; pitch?: number; fov?: number; filter?: LensFilter; isRecording?: boolean; name?: string }
  | { type: 'camera_remove'; cameraId: string }
  | { type: 'dj_claim' }
  | { type: 'dj_release' }
  | { type: 'dj_force_takeover' }
  | { type: 'dj_set_youtube'; url: string; title?: string }
  | { type: 'dj_update'; patch: Partial<Omit<DJState, 'activeDjId' | 'activeDjName' | 'activeDjPrestige' | 'updatedAt'>> }
  | { type: 'dj_pad'; padIndex: number }
  | { type: 'dance_prestige_tick'; dance: DanceType }
  | { type: 'wish_lantern_launch'; text: string; origin: Vec3 }
  | { type: 'halay_start' }
  | { type: 'halay_join'; leaderId: string }
  | { type: 'halay_leave' }
  | { type: 'raffle_join' }
  | { type: 'raffle_draw' }
  | { type: 'memory_photo_pin'; dataUrl: string; caption?: string }
  | { type: 'mini_event_start'; kind: Exclude<PlazaMiniEventState['kind'], null> }
  | { type: 'bell_ring' }
  | { type: 'parkour_finish' }
  | { type: 'parkour_sky_write'; text: string }
  | { type: 'passport_stamp'; stampId: string }
  | { type: 'midnight_rehearsal' }
  | { type: 'game_join'; gameType: MiniGameType; tableId: string; preferredSeat?: number }
  | { type: 'game_leave'; gameType: MiniGameType; tableId: string }
  | { type: 'game_action'; gameType: MiniGameType; tableId: string; payload: Record<string, unknown> };

export type ServerMessage =
  | {
      type: 'auth_ok';
      playerId: string;
      sessionToken: string;
      serverNowMs: number;
      players: PlayerState[];
      cameras: PlacedCamera[];
      dj: DJState;
      chatHistory: ChatMessage[];
      tables: GameTableSummary[];
      restoreSeat: PlayerSeatInfo | null;
      isNewYearReached: boolean;
    }
  | { type: 'auth_error'; reason: string }
  | { type: 'clock_pong'; clientSendMs: number; serverNowMs: number }
  | { type: 'players_snapshot'; players: PlayerState[]; serverNowMs: number }
  | { type: 'player_joined'; player: PlayerState }
  | { type: 'player_left'; playerId: string; temporary: boolean }
  | { type: 'chat_message'; message: ChatMessage }
  | { type: 'item_effect'; event: WorldItemEvent }
  | { type: 'cameras_sync'; cameras: PlacedCamera[] }
  | { type: 'dj_sync'; dj: DJState }
  | { type: 'dj_pad'; padIndex: number; playerId: string }
  | { type: 'dj_takeover_denied'; reason: string }
  | { type: 'wish_lanterns_sync'; lanterns: WishLantern[] }
  | { type: 'memory_photos_sync'; photos: MemoryPhoto[] }
  | { type: 'raffle_sync'; raffle: RaffleState }
  | { type: 'mini_event_sync'; event: PlazaMiniEventState }
  | { type: 'chaos_sync'; chaos: ChaosState }
  | { type: 'bell_cooldown'; remainingMs: number; message: string }
  | { type: 'sky_text_sync'; banner: SkyBannerState | null }
  | { type: 'sky_write_ready' }
  | { type: 'leaderboard_sync'; entries: Record<string, LeaderboardEntry[]> }
  | { type: 'midnight_trigger'; serverNowMs: number; isRehearsal: boolean }
  | { type: 'tables_sync'; tables: GameTableSummary[] }
  | { type: 'game_state'; gameType: MiniGameType; tableId: string; state: Record<string, unknown> }
  | { type: 'game_error'; gameType: MiniGameType; tableId: string; message: string }
  | { type: 'player_frozen'; playerId: string; untilMs: number };
