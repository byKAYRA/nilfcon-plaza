export type VenueId =
  | 'plaza'
  | 'kahvehane'
  | 'gokart'
  | 'iceskating'
  | 'boxing'
  | 'snowball'
  | 'fairground'
  | 'arcade'
  | 'dj_stage';

export type AnimationState =
  | 'idle'
  | 'walk'
  | 'run'
  | 'jump'
  | 'sit'
  | 'scooter'
  | 'skate'
  | 'eat_seeds'
  | 'drink'
  | 'emote_wave'
  | 'emote_dance'
  | 'emote_clap'
  | 'emote_halay'
  | 'emote_salute'
  | 'emote_cheer'
  | 'dj'
  | 'boxing'
  | 'kart'
  | 'hold_camera';

export type QualityPreset = 'ultra' | 'high' | 'balanced' | 'performance';

export type LensFilter = 'natural' | 'cinema' | 'vhs' | 'night';

export type CameraMode = 'third_person' | 'first_person' | 'handheld_pov' | 'handheld_vlog' | 'tripod_fixed';

export type PetType = 'none' | 'tekir' | 'sarman' | 'golden' | 'husky' | 'fox' | 'penguin';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface AvatarConfig {
  skinTone: string;
  hairStyle: number; // 0..15
  hairColor: string;
  eyeStyle: number; // 0..7
  eyeColor: string;
  eyebrowStyle: number; // 0..5
  beardStyle: number; // 0..5
  glassesStyle: number; // 0..6
  blush: boolean;
  hatStyle: number; // 0..15
  hatColor: string;
  topStyle: number; // 0..13
  topColor: string;
  topAccent: string;
  bottomStyle: number; // 0..9
  bottomColor: string;
  shoeColor: string;
  scarfStyle: number; // 0..6
  scarfColor: string;
  backAccessory: number; // 0..8
  pet: PetType;
  petName: string;
  nametagColor: string;
  title: string;
  chibiScale: number; // 0.92..1.08
}

export const DEFAULT_AVATAR_CONFIG: AvatarConfig = {
  skinTone: '#F1C7A3',
  hairStyle: 1,
  hairColor: '#2B1F1A',
  eyeStyle: 0,
  eyeColor: '#3B2820',
  eyebrowStyle: 0,
  beardStyle: 0,
  glassesStyle: 0,
  blush: true,
  hatStyle: 1,
  hatColor: '#C24136',
  topStyle: 1,
  topColor: '#2D5447',
  topAccent: '#D4A259',
  bottomStyle: 0,
  bottomColor: '#252B34',
  shoeColor: '#4A3121',
  scarfStyle: 1,
  scarfColor: '#D4A259',
  backAccessory: 0,
  pet: 'tekir',
  petName: 'Pamuk',
  nametagColor: '#D4A259',
  title: '',
  chibiScale: 1,
};

export interface PlayerState {
  id: string;
  name: string;
  avatar: AvatarConfig;
  position: Vec3;
  rotationY: number;
  velocity: Vec3;
  animState: AnimationState;
  equippedItemId: string | null;
  onScooter: boolean;
  isFrozen: boolean;
  seatInfo: PlayerSeatInfo | null;
  lastActiveMs: number;
  connected: boolean;
  prestige: number;
  activeDance: string | null;
  halayLeaderId: string | null;
  crownCategory: string | null;
  bubbleText?: string;
  bubbleMegaphone?: boolean;
  bubbleExpiresAt?: number;
}

export interface PlayerSeatInfo {
  gameType: MiniGameType;
  tableId: string;
  seatIndex: number;
}

export type MiniGameType =
  | 'okey'
  | 'tavla'
  | 'pisti'
  | 'batak'
  | 'gokart'
  | 'iceskating'
  | 'boxing'
  | 'snowball'
  | 'airhockey'
  | 'foosball';

export interface PlacedCamera {
  id: string;
  name: string;
  ownerId: string;
  ownerName: string;
  position: Vec3;
  yaw: number;
  pitch: number;
  fov: number;
  filter: LensFilter;
  isRecording: boolean;
  createdAt: number;
}

export interface ChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  senderColor: string;
  text: string;
  megaphone: boolean;
  isSystem: boolean;
  timestamp: number;
}

export interface DJState {
  activeDjId: string | null;
  activeDjName: string | null;
  activeDjPrestige: number;
  mode: 'preset' | 'live' | 'youtube';
  trackId: string;
  bpm: number;
  crossfader: number; // -1..1
  lowPassHz: number; // 250..18000
  highPassHz: number; // 20..2500
  isPlaying: boolean;
  strobeActive: boolean;
  fogActive: boolean;
  volume: number; // 0..1
  youtubeUrl: string | null;
  youtubeVideoId: string | null;
  youtubeTitle: string | null;
  playbackStartedAtMs: number;
  playbackOffsetSec: number;
  playbackRate: number; // 0.75..1.5
  updatedAt: number;
}

export interface WishLantern {
  id: string;
  authorName: string;
  text: string;
  origin: Vec3;
  createdAt: number;
  color: string;
}

export interface MemoryPhoto {
  id: string;
  authorName: string;
  dataUrl: string;
  caption: string;
  createdAt: number;
}

export interface RaffleState {
  status: 'idle' | 'open' | 'drawing' | 'done';
  participants: { playerId: string; name: string }[];
  winnerId: string | null;
  winnerName: string | null;
  prizeLabel: string;
  updatedAt: number;
}

export interface LeaderboardEntry {
  playerId: string;
  name: string;
  score: number;
  label: string;
}

export interface PlazaMiniEventState {
  active: boolean;
  kind: 'gokart_gp' | 'snowball_clash' | 'ice_hunt' | 'dj_dance_off' | null;
  title: string;
  startedAtMs: number;
  endsAtMs: number;
}

export type ChaosMode =
  | 'low_gravity'
  | 'big_head'
  | 'super_speed'
  | 'slippery_plaza'
  | 'confetti_storm';

export interface ChaosState {
  active: boolean;
  mode: ChaosMode | null;
  title: string;
  triggeredBy: string | null;
  startedAtMs: number;
  endsAtMs: number;
}

export interface SkyBannerState {
  text: string;
  authorName: string;
  updatedAt: number;
}

export const BELL_COOLDOWN_MS = 5 * 60 * 1000; // 5 minutes per player
export const CHAOS_DURATION_MS = 25 * 1000; // 25 seconds

export type DanceType = 'halay' | 'breakdance' | 'robot' | 'disco' | 'kolbasti' | 'clap';

export function extractYouTubeVideoId(url: string): string | null {
  const trimmed = url.trim();
  if (!trimmed) return null;
  // Plain 11-char ID
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) return trimmed;
  try {
    const parsed = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
    const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
    if (host === 'youtu.be') {
      const id = parsed.pathname.split('/').filter(Boolean)[0];
      return id && /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
    }
    if (host.endsWith('youtube.com') || host.endsWith('youtube-nocookie.com')) {
      const v = parsed.searchParams.get('v');
      if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
      const parts = parsed.pathname.split('/').filter(Boolean);
      const embedIdx = parts.findIndex((p) => p === 'embed' || p === 'shorts' || p === 'live');
      if (embedIdx !== -1 && parts[embedIdx + 1] && /^[a-zA-Z0-9_-]{11}$/.test(parts[embedIdx + 1])) {
        return parts[embedIdx + 1];
      }
    }
  } catch {
    return null;
  }
  return null;
}

export interface VenueMeta {
  id: VenueId;
  name: string;
  shortName: string;
  center: Vec3;
  radius: number;
  interactionLabel: string;
  color: string;
}

export const PLAZA_SIZE = 320;
export const PLAZA_HALF = PLAZA_SIZE / 2;

export const VENUES: Record<VenueId, VenueMeta> = {
  plaza: {
    id: 'plaza',
    name: 'NilfCon Meydanı',
    shortName: 'Meydan',
    center: { x: 0, y: 0, z: 12 },
    radius: 36,
    interactionLabel: 'Meydan',
    color: '#D4A259',
  },
  dj_stage: {
    id: 'dj_stage',
    name: 'NilfCon DJ Sahnesi',
    shortName: 'DJ Sahnesi',
    center: { x: 0, y: 0, z: -68 },
    radius: 16,
    interactionLabel: 'DJ Masasını Kullan',
    color: '#E07A5F',
  },
  kahvehane: {
    id: 'kahvehane',
    name: 'NilfCon Kahvehanesi',
    shortName: 'Kahvehane',
    center: { x: -64, y: 0, z: 0 },
    radius: 18,
    interactionLabel: 'Kahvehane (3D Masalar)',
    color: '#C24136',
  },
  boxing: {
    id: 'boxing',
    name: 'NilfCon Boks Ringi',
    shortName: 'Boks Ringi',
    center: { x: -60, y: 0, z: -56 },
    radius: 13,
    interactionLabel: 'Boks Ringine Çık',
    color: '#B83227',
  },
  gokart: {
    id: 'gokart',
    name: 'NilfCon Karting GP',
    shortName: 'Karting',
    center: { x: -88, y: 0, z: 72 },
    radius: 46,
    interactionLabel: 'Karta Bin & Yarış',
    color: '#D4A259',
  },
  iceskating: {
    id: 'iceskating',
    name: 'NilfCon Buz Pateni Pisti',
    shortName: 'Buz Pisti',
    center: { x: 68, y: 0, z: 4 },
    radius: 21,
    interactionLabel: 'Buz Patenlerini Giy',
    color: '#7FB7BE',
  },
  snowball: {
    id: 'snowball',
    name: 'NilfCon Kartopu Arenası',
    shortName: 'Kartopu',
    center: { x: 64, y: 0, z: -56 },
    radius: 24,
    interactionLabel: 'Kartopu Arenasına Gir',
    color: '#8DA9C4',
  },
  fairground: {
    id: 'fairground',
    name: 'NilfCon Kış Panayırı',
    shortName: 'Panayır',
    center: { x: 62, y: 0, z: 60 },
    radius: 18,
    interactionLabel: 'Panayır Tezgahları',
    color: '#C95A3A',
  },
  arcade: {
    id: 'arcade',
    name: 'NilfCon Arcade Salonu',
    shortName: 'Arcade',
    center: { x: 0, y: 0, z: 68 },
    radius: 18,
    interactionLabel: 'Arcade (3D Masalar)',
    color: '#2D5447',
  },
};

export const TOWER_POSITION: Vec3 = { x: 0, y: 0, z: -24 };
export const POND_POSITION: Vec3 = { x: 0, y: 0, z: 12 };
export const POND_RADIUS = 8.4;

export const LENS_LABELS: Record<LensFilter, string> = {
  natural: 'Doğal (Temiz)',
  cinema: 'Sinema 21:9',
  vhs: 'Retro VHS',
  night: 'Gece Görüşü',
};

export const DEFAULT_DJ_STATE: DJState = {
  activeDjId: null,
  activeDjName: null,
  activeDjPrestige: 0,
  mode: 'preset',
  trackId: 'nilfcon_synthwave',
  bpm: 118,
  crossfader: 0,
  lowPassHz: 18000,
  highPassHz: 20,
  isPlaying: false,
  strobeActive: false,
  fogActive: false,
  volume: 0.65,
  youtubeUrl: null,
  youtubeVideoId: null,
  youtubeTitle: null,
  playbackStartedAtMs: 0,
  playbackOffsetSec: 0,
  playbackRate: 1,
  updatedAt: 0,
};
