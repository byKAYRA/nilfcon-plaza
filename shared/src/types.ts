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

export type CameraMode = 'third_person' | 'handheld_pov' | 'handheld_vlog' | 'tripod_fixed';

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
  title: 'NilfCon Müdavimi',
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
  mode: 'preset' | 'live';
  trackId: string;
  bpm: number;
  crossfader: number; // -1..1
  lowPassHz: number; // 250..18000
  highPassHz: number; // 20..2500
  isPlaying: boolean;
  strobeActive: boolean;
  fogActive: boolean;
  volume: number; // 0..1
  updatedAt: number;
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

export const PLAZA_SIZE = 180;
export const PLAZA_HALF = PLAZA_SIZE / 2;

export const VENUES: Record<VenueId, VenueMeta> = {
  plaza: {
    id: 'plaza',
    name: 'NilfCon Meydanı',
    shortName: 'Meydan',
    center: { x: 0, y: 0, z: 4 },
    radius: 22,
    interactionLabel: 'Meydan',
    color: '#D4A259',
  },
  dj_stage: {
    id: 'dj_stage',
    name: 'NilfCon DJ Sahnesi',
    shortName: 'DJ Sahnesi',
    center: { x: 0, y: 0, z: -40 },
    radius: 11,
    interactionLabel: 'DJ Kabinine Geç',
    color: '#E07A5F',
  },
  kahvehane: {
    id: 'kahvehane',
    name: 'NilfCon Kahvehanesi',
    shortName: 'Kahvehane',
    center: { x: -34, y: 0, z: 0 },
    radius: 11,
    interactionLabel: 'Kahvehaneye Gir (Okey / Tavla / Kağıt)',
    color: '#C24136',
  },
  boxing: {
    id: 'boxing',
    name: 'NilfCon Boks Ringi',
    shortName: 'Boks Ringi',
    center: { x: -32, y: 0, z: -32 },
    radius: 9.5,
    interactionLabel: 'Boks Ringine Çık',
    color: '#B83227',
  },
  gokart: {
    id: 'gokart',
    name: 'NilfCon Karting GP',
    shortName: 'Karting',
    center: { x: -46, y: 0, z: 38 },
    radius: 13,
    interactionLabel: 'Karting Pistine Gir',
    color: '#D4A259',
  },
  iceskating: {
    id: 'iceskating',
    name: 'NilfCon Buz Pateni Pisti',
    shortName: 'Buz Pisti',
    center: { x: 35, y: 0, z: 2 },
    radius: 15,
    interactionLabel: 'Buz Patenlerini Giy',
    color: '#7FB7BE',
  },
  snowball: {
    id: 'snowball',
    name: 'NilfCon Kartopu Arenası',
    shortName: 'Kartopu',
    center: { x: 34, y: 0, z: -32 },
    radius: 12,
    interactionLabel: 'Kartopu Arenasına Gir',
    color: '#8DA9C4',
  },
  fairground: {
    id: 'fairground',
    name: 'NilfCon Kış Panayırı',
    shortName: 'Panayır',
    center: { x: 34, y: 0, z: 34 },
    radius: 11,
    interactionLabel: 'Panayır Oyunlarını Aç',
    color: '#C95A3A',
  },
  arcade: {
    id: 'arcade',
    name: 'NilfCon Arcade Salonu',
    shortName: 'Arcade',
    center: { x: 0, y: 0, z: 40 },
    radius: 11,
    interactionLabel: 'Langırt & Hava Hokeyi',
    color: '#2D5447',
  },
};

export const TOWER_POSITION: Vec3 = { x: 0, y: 0, z: -18 };
export const POND_POSITION: Vec3 = { x: 0, y: 0, z: 4 };
export const POND_RADIUS = 7.2;

export const LENS_LABELS: Record<LensFilter, string> = {
  natural: 'Doğal (Temiz)',
  cinema: 'Sinema 21:9',
  vhs: 'Retro VHS',
  night: 'Gece Görüşü',
};

export const DEFAULT_DJ_STATE: DJState = {
  activeDjId: null,
  activeDjName: null,
  mode: 'preset',
  trackId: 'nilfcon_synthwave',
  bpm: 118,
  crossfader: 0,
  lowPassHz: 18000,
  highPassHz: 20,
  isPlaying: true,
  strobeActive: false,
  fogActive: false,
  volume: 0.65,
  updatedAt: 0,
};
