import { create } from 'zustand';
import {
  addInventoryItem,
  consumeInventoryItem,
  createDefaultInventory,
  DEFAULT_AVATAR_CONFIG,
  DEFAULT_DJ_STATE,
  DEFAULT_HOTBAR,
  getItemDef,
  HOTBAR_SIZE,
  spendTickets,
  type AvatarConfig,
  type CameraMode,
  type ChatMessage,
  type DJState,
  type GameTableSummary,
  type InventorySlot,
  type LensFilter,
  type PlacedCamera,
  type PlayerState,
  type QualityPreset,
  type VenueId,
} from '@nilfcon/shared';

export type ActiveGameModal = null | 'kahvehane' | 'fairground' | 'arcade' | 'dj' | 'avatar';
export type Active3DGame = null | 'gokart' | 'iceskating' | 'boxing' | 'snowball';
export type TouchControlsMode = 'auto' | 'on' | 'off';

export interface NearbyPrompt {
  label: string;
  actionKey: string;
}

export interface RecordedClip {
  id: string;
  url: string;
  mimeType: string;
  extension: string;
  formatLabel: string;
  durationSec: number;
  createdAt: number;
  sizeBytes?: number;
  lensFilter: LensFilter;
  name: string;
}

export interface SolarUIState {
  phaseLabel: string;
  isDaylight: boolean;
  turkeyClockText: string;
  hourOverride: number | null;
}

export interface PersistedProfile {
  nickname: string;
  avatar: AvatarConfig;
  sessionToken?: string | null;
  qualityPreset?: QualityPreset;
  masterVolume?: number;
  soundMuted?: boolean;
  musicMuted?: boolean;
  themeMusicMuted?: boolean;
  touchControlsMode?: TouchControlsMode;
}

export interface MobileMoveInput {
  x: number;
  y: number;
  sprint: boolean;
}

export interface GameActionCallbacks {
  onJoinPlaza?: (payload: { password: string; nickname: string; avatar: AvatarConfig }) => void;
  onLeavePlaza?: () => void;
  onSendChat?: (text: string, megaphone: boolean) => void;
  onUseItem?: (itemId: string) => void;
  onUnequipItem?: () => void;
  onUpdateAvatar?: (avatar: AvatarConfig, nickname: string) => void;
  onSetCameraMode?: (mode: CameraMode) => void;
  onSelectTripod?: (tripodId: string | null) => void;
  onPlaceTripod?: () => void;
  onRemoveTripod?: (tripodId: string) => void;
  onToggleRecording?: () => void;
  onSetLensFilter?: (filter: LensFilter) => void;
  onSetZoomFov?: (fov: number) => void;
  onDeleteClip?: (clipId: string) => void;
  onTriggerGroupPhoto?: () => void;
  onTriggerMidnightRehearsal?: () => void;
  onSetHourOverride?: (hour: number | null) => void;
  onInteract?: () => void;
  onSetQualityPreset?: (preset: QualityPreset) => void;
  onSetMasterVolume?: (volume: number) => void;
  onSetSoundMuted?: (muted: boolean) => void;
  onSetMusicMuted?: (muted: boolean) => void;
  onOpen3DDjDeck?: () => void;
  onOpenDjPanel?: () => void;
  onCloseDjPanel?: () => void;
  onLeaveDjBooth?: () => void;
  onDjClaim?: () => void;
  onDjRelease?: () => void;
  onDjTakeover?: () => void;
  onDjUpdate?: (patch: Partial<DJState>) => void;
  onDjSetYouTube?: (url: string) => void;
  onDjPad?: (padIndex: number) => void;
  onDjScratch?: () => void;
  onMobileMove?: (input: MobileMoveInput) => void;
  onMobileLook?: (dx: number, dy: number) => void;
  onMobileJump?: () => void;
  onOpenVenueModal?: (venue: VenueId) => void;
  onRedeemItem?: (itemId: string, ticketCost: number) => void;
  getLocalPlayerPose?: () => { x: number; z: number; rotationY: number; lookYaw: number };
}

const STORAGE_KEY = 'nilfcon_plaza_profile_v1';

function detectInitialMobile(): boolean {
  if (typeof window === 'undefined') return false;
  const hasCoarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  const narrow = window.innerWidth <= 900;
  return hasCoarse || narrow;
}

function loadPersistedProfile(): Partial<PersistedProfile> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Partial<PersistedProfile>;
    return {
      nickname: typeof parsed.nickname === 'string' ? parsed.nickname.slice(0, 20) : undefined,
      avatar: parsed.avatar
        ? { ...DEFAULT_AVATAR_CONFIG, ...parsed.avatar }
        : undefined,
      sessionToken: typeof parsed.sessionToken === 'string' ? parsed.sessionToken : null,
      qualityPreset: parsed.qualityPreset,
      masterVolume:
        typeof parsed.masterVolume === 'number'
          ? Math.max(0, Math.min(1, parsed.masterVolume))
          : undefined,
      soundMuted: typeof parsed.soundMuted === 'boolean' ? parsed.soundMuted : undefined,
      musicMuted: typeof parsed.musicMuted === 'boolean' ? parsed.musicMuted : undefined,
      themeMusicMuted: typeof parsed.themeMusicMuted === 'boolean' ? parsed.themeMusicMuted : undefined,
      touchControlsMode: parsed.touchControlsMode,
    };
  } catch {
    return {};
  }
}

function savePersistedProfile(profile: PersistedProfile): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // Storage quota or private mode — fail silently.
  }
}

let toastTimer: number | null = null;
let flashTimer: number | null = null;
let actionCallbacks: GameActionCallbacks = {};

export function registerGameActions(callbacks: Partial<GameActionCallbacks>): void {
  actionCallbacks = { ...actionCallbacks, ...callbacks };
}

export function getGameActions(): GameActionCallbacks {
  return actionCallbacks;
}

const initialProfile = loadPersistedProfile();
const initialMobile = detectInitialMobile();

export interface GameStoreState {
  // Auth & Profile
  isAuthenticated: boolean;
  authError: string | null;
  isConnecting: boolean;
  playerId: string | null;
  sessionToken: string | null;
  nickname: string;
  avatar: AvatarConfig;

  // Authoritative Time & New Year
  serverOffsetMs: number;
  isNewYear: boolean;
  rehearsalActive: boolean;

  // World & Players
  players: Record<string, PlayerState>;
  activeVenue: VenueId;
  nearbyPrompt: NearbyPrompt | null;
  activeGameModal: ActiveGameModal;
  active3DGame: Active3DGame;
  gameTables: GameTableSummary[];

  // Chat (single global stream only)
  chatMessages: ChatMessage[];
  unreadChatCount: number;
  chatOpen: boolean;
  megaphoneArmed: boolean;

  // Inventory & Hotbar
  inventory: InventorySlot[];
  hotbar: (string | null)[];
  activeHotbarSlot: number | null;
  inventoryOpen: boolean;

  // Modals / Panels
  avatarModalOpen: boolean;
  settingsOpen: boolean;
  directorOpen: boolean;
  isDjPanelOpen: boolean;
  mapOpen: boolean;
  in3DTableMode: boolean;
  uiPopupOpen: boolean;

  // Camera & Recording
  cameraMode: CameraMode;
  activeTripodId: string | null;
  placedCameras: PlacedCamera[];
  lensFilter: LensFilter;
  zoomFov: number;
  isRecording: boolean;
  recordingSec: number;
  recordingFormatLabel: string;
  recordedClips: RecordedClip[];

  // DJ
  djState: DJState;
  nearDjDeck: boolean;

  // Atmosphere / Solar
  solarState: SolarUIState;

  // Quality, Device, Audio
  qualityPreset: QualityPreset;
  isMobile: boolean;
  touchControlsMode: TouchControlsMode;
  soundMuted: boolean;
  musicMuted: boolean;
  themeMusicMuted: boolean;
  masterVolume: number;
  fps: number;

  // Group Photo
  groupPhotoFlash: boolean;
  groupPhotoCountdown: number | null;
  lastGroupPhotoUrl: string | null;

  // Toast
  toast: string | null;

  // Setters & Actions
  setAuthenticated: (auth: boolean, playerId?: string | null, sessionToken?: string | null) => void;
  setAuthError: (error: string | null) => void;
  setIsConnecting: (connecting: boolean) => void;
  setNickname: (nickname: string) => void;
  setAvatar: (avatar: AvatarConfig) => void;
  updateAvatarPatch: (patch: Partial<AvatarConfig>) => void;
  persistProfile: () => void;

  setServerOffsetMs: (offsetMs: number) => void;
  setIsNewYear: (isNewYear: boolean) => void;
  setRehearsalActive: (active: boolean) => void;

  setPlayers: (players: PlayerState[] | Record<string, PlayerState>) => void;
  upsertPlayer: (player: PlayerState) => void;
  removePlayer: (playerId: string) => void;
  setActiveVenue: (venue: VenueId) => void;
  setNearbyPrompt: (prompt: NearbyPrompt | null) => void;
  setActiveGameModal: (modal: ActiveGameModal) => void;
  setActive3DGame: (game: Active3DGame) => void;
  setGameTables: (tables: GameTableSummary[]) => void;

  setChatMessages: (messages: ChatMessage[]) => void;
  addChatMessage: (message: ChatMessage) => void;
  setChatOpen: (open: boolean) => void;
  toggleChatOpen: () => void;
  setMegaphoneArmed: (armed: boolean) => void;

  setInventory: (inventory: InventorySlot[]) => void;
  addItem: (itemId: string, amount?: number) => void;
  consumeItem: (itemId: string, amount?: number) => boolean;
  redeemTicketItem: (itemId: string) => boolean;
  setHotbar: (hotbar: (string | null)[]) => void;
  assignToHotbar: (slotIndex: number, itemId: string | null) => void;
  setActiveHotbarSlot: (slotIndex: number | null) => void;
  setInventoryOpen: (open: boolean) => void;

  setAvatarModalOpen: (open: boolean) => void;
  setSettingsOpen: (open: boolean) => void;
  setDirectorOpen: (open: boolean) => void;
  setIsDjPanelOpen: (open: boolean) => void;
  setMapOpen: (open: boolean) => void;
  setIn3DTableMode: (inMode: boolean) => void;
  setUiPopupOpen: (open: boolean) => void;
  closeAllOverlays: () => void;

  setCameraMode: (mode: CameraMode) => void;
  setActiveTripodId: (tripodId: string | null) => void;
  setPlacedCameras: (cameras: PlacedCamera[]) => void;
  setLensFilter: (filter: LensFilter) => void;
  setZoomFov: (fov: number) => void;
  setIsRecording: (recording: boolean) => void;
  setRecordingSec: (sec: number) => void;
  setRecordingFormatLabel: (label: string) => void;
  addRecordedClip: (clip: RecordedClip) => void;
  removeRecordedClip: (clipId: string) => void;
  setRecordedClips: (clips: RecordedClip[]) => void;

  setDjState: (dj: DJState) => void;
  setNearDjDeck: (near: boolean) => void;
  setSolarState: (patch: Partial<SolarUIState>) => void;

  setQualityPreset: (preset: QualityPreset) => void;
  setIsMobile: (isMobile: boolean) => void;
  setTouchControlsMode: (mode: TouchControlsMode) => void;
  setSoundMuted: (muted: boolean) => void;
  toggleSoundMuted: () => void;
  setMusicMuted: (muted: boolean) => void;
  toggleMusicMuted: () => void;
  setThemeMusicMuted: (muted: boolean) => void;
  toggleThemeMusicMuted: () => void;
  setMasterVolume: (volume: number) => void;
  setFps: (fps: number) => void;

  setGroupPhotoFlash: (flash: boolean, autoClearMs?: number) => void;
  setGroupPhotoCountdown: (countdown: number | null) => void;
  setLastGroupPhotoUrl: (url: string | null) => void;

  showToast: (message: string, durationMs?: number) => void;
  clearToast: () => void;
  resetSession: () => void;
}

export const useGameStore = create<GameStoreState>((set, get) => ({
  isAuthenticated: false,
  authError: null,
  isConnecting: false,
  playerId: null,
  sessionToken: initialProfile.sessionToken ?? null,
  nickname: initialProfile.nickname ?? '',
  avatar: initialProfile.avatar ?? { ...DEFAULT_AVATAR_CONFIG },

  serverOffsetMs: 0,
  isNewYear: false,
  rehearsalActive: false,

  players: {},
  activeVenue: 'plaza',
  nearbyPrompt: null,
  activeGameModal: null,
  active3DGame: null,
  gameTables: [],

  chatMessages: [],
  unreadChatCount: 0,
  chatOpen: !initialMobile,
  megaphoneArmed: false,

  inventory: createDefaultInventory(),
  hotbar: [...DEFAULT_HOTBAR],
  activeHotbarSlot: null,
  inventoryOpen: false,

  avatarModalOpen: false,
  settingsOpen: false,
  directorOpen: false,
  isDjPanelOpen: false,
  mapOpen: false,
  in3DTableMode: false,
  uiPopupOpen: false,

  cameraMode: 'third_person',
  activeTripodId: null,
  placedCameras: [],
  lensFilter: 'natural',
  zoomFov: 52,
  isRecording: false,
  recordingSec: 0,
  recordingFormatLabel: 'MP4',
  recordedClips: [],

  djState: { ...DEFAULT_DJ_STATE },
  nearDjDeck: false,

  solarState: {
    phaseLabel: 'Kış Gecesi',
    isDaylight: false,
    turkeyClockText: '--:--:--',
    hourOverride: null,
  },

  qualityPreset: initialProfile.qualityPreset ?? (initialMobile ? 'balanced' : 'high'),
  isMobile: initialMobile,
  touchControlsMode: initialProfile.touchControlsMode ?? 'auto',
  soundMuted: initialProfile.soundMuted ?? false,
  musicMuted: initialProfile.musicMuted ?? false,
  themeMusicMuted: initialProfile.themeMusicMuted ?? false,
  masterVolume: initialProfile.masterVolume ?? 0.72,
  fps: 60,

  groupPhotoFlash: false,
  groupPhotoCountdown: null,
  lastGroupPhotoUrl: null,

  toast: null,

  setAuthenticated: (auth, playerId, sessionToken) => {
    set((s) => ({
      isAuthenticated: auth,
      isConnecting: false,
      authError: auth ? null : s.authError,
      playerId: playerId !== undefined ? playerId : s.playerId,
      sessionToken: sessionToken !== undefined ? sessionToken : s.sessionToken,
    }));
    if (auth) {
      get().persistProfile();
    }
  },
  setAuthError: (authError) => set({ authError, isConnecting: false }),
  setIsConnecting: (isConnecting) => set({ isConnecting, ...(isConnecting ? { authError: null } : {}) }),
  setNickname: (nickname) => {
    const clean = nickname.slice(0, 20);
    set({ nickname: clean });
    get().persistProfile();
  },
  setAvatar: (avatar) => {
    set({ avatar: { ...avatar } });
    get().persistProfile();
  },
  updateAvatarPatch: (patch) => {
    set((s) => ({ avatar: { ...s.avatar, ...patch } }));
    get().persistProfile();
  },
  persistProfile: () => {
    const s = get();
    savePersistedProfile({
      nickname: s.nickname,
      avatar: s.avatar,
      sessionToken: s.sessionToken,
      qualityPreset: s.qualityPreset,
      masterVolume: s.masterVolume,
      soundMuted: s.soundMuted,
      musicMuted: s.musicMuted,
      themeMusicMuted: s.themeMusicMuted,
      touchControlsMode: s.touchControlsMode,
    });
  },

  setServerOffsetMs: (serverOffsetMs) => set({ serverOffsetMs }),
  setIsNewYear: (isNewYear) => set({ isNewYear }),
  setRehearsalActive: (rehearsalActive) => set({ rehearsalActive }),

  setPlayers: (playersInput) => {
    if (Array.isArray(playersInput)) {
      const next: Record<string, PlayerState> = {};
      for (const p of playersInput) next[p.id] = p;
      set({ players: next });
    } else {
      set({ players: { ...playersInput } });
    }
  },
  upsertPlayer: (player) =>
    set((s) => ({
      players: { ...s.players, [player.id]: player },
    })),
  removePlayer: (playerId) =>
    set((s) => {
      if (!(playerId in s.players)) return s;
      const next = { ...s.players };
      delete next[playerId];
      return { players: next };
    }),
  setActiveVenue: (activeVenue) => set({ activeVenue }),
  setNearbyPrompt: (nearbyPrompt) => set({ nearbyPrompt }),
  setActiveGameModal: (activeGameModal) => set({ activeGameModal }),
  setActive3DGame: (active3DGame) => set({ active3DGame }),
  setGameTables: (gameTables) => set({ gameTables }),

  setChatMessages: (chatMessages) => {
    const seen = new Set<string>();
    const deduped: ChatMessage[] = [];
    for (const m of chatMessages) {
      if (seen.has(m.id)) continue;
      seen.add(m.id);
      deduped.push(m);
    }
    set({ chatMessages: deduped.slice(-120) });
  },
  addChatMessage: (message) =>
    set((s) => {
      if (s.chatMessages.some((m) => m.id === message.id)) return s;
      return {
        chatMessages: [...s.chatMessages.slice(-119), message],
        unreadChatCount: s.chatOpen ? 0 : s.unreadChatCount + 1,
      };
    }),
  setChatOpen: (chatOpen) =>
    set((s) => ({
      chatOpen,
      unreadChatCount: chatOpen ? 0 : s.unreadChatCount,
    })),
  toggleChatOpen: () =>
    set((s) => {
      const next = !s.chatOpen;
      return { chatOpen: next, unreadChatCount: next ? 0 : s.unreadChatCount };
    }),
  setMegaphoneArmed: (megaphoneArmed) => set({ megaphoneArmed }),

  setInventory: (inventory) => set({ inventory }),
  addItem: (itemId, amount = 1) =>
    set((s) => ({
      inventory: addInventoryItem(s.inventory, itemId, amount),
    })),
  consumeItem: (itemId, amount = 1) => {
    const result = consumeInventoryItem(get().inventory, itemId, amount);
    if (result.ok) {
      set({ inventory: result.next });
    }
    return result.ok;
  },
  redeemTicketItem: (itemId) => {
    const s = get();
    const def = getItemDef(itemId);
    if (!def || !def.ticketCost) return false;
    const currentQty = s.inventory.find((slot) => slot.itemId === itemId)?.qty ?? 0;
    if (!def.consumable && currentQty >= def.maxQty) {
      get().showToast(`${def.shortName} zaten envanterinde!`);
      return false;
    }
    if (currentQty >= def.maxQty) {
      get().showToast(`${def.shortName} için çantanda yer kalmadı.`);
      return false;
    }
    const spent = spendTickets(s.inventory, def.ticketCost);
    if (!spent.ok) {
      get().showToast(`Yetersiz bilet! (${def.ticketCost} bilet gerekiyor)`);
      return false;
    }
    const nextInventory = addInventoryItem(spent.next, itemId, 1);
    set({ inventory: nextInventory });
    get().showToast(`${def.icon} ${def.shortName} alındı! (-${def.ticketCost} bilet)`);
    return true;
  },
  setHotbar: (hotbar) => {
    const padded = Array.from({ length: HOTBAR_SIZE }, (_, i) => hotbar[i] ?? null);
    set({ hotbar: padded });
  },
  assignToHotbar: (slotIndex, itemId) => {
    if (slotIndex < 0 || slotIndex >= HOTBAR_SIZE) return;
    set((s) => {
      const next = [...s.hotbar];
      if (itemId) {
        for (let i = 0; i < next.length; i++) {
          if (next[i] === itemId) next[i] = null;
        }
      }
      next[slotIndex] = itemId;
      return { hotbar: next, activeHotbarSlot: slotIndex };
    });
  },
  setActiveHotbarSlot: (slotIndex) => {
    if (slotIndex === null) {
      set({ activeHotbarSlot: null });
      return;
    }
    if (slotIndex < 0 || slotIndex >= HOTBAR_SIZE) return;
    set({ activeHotbarSlot: slotIndex });
  },
  setInventoryOpen: (inventoryOpen) => set({ inventoryOpen }),

  setAvatarModalOpen: (avatarModalOpen) => set({ avatarModalOpen }),
  setSettingsOpen: (settingsOpen) => set({ settingsOpen }),
  setDirectorOpen: (directorOpen) => set({ directorOpen }),
  setIsDjPanelOpen: (isDjPanelOpen) => set({ isDjPanelOpen }),
  setMapOpen: (mapOpen) => set({ mapOpen }),
  setIn3DTableMode: (in3DTableMode) => set({ in3DTableMode }),
  setUiPopupOpen: (uiPopupOpen) => set({ uiPopupOpen }),
  closeAllOverlays: () =>
    set({
      inventoryOpen: false,
      avatarModalOpen: false,
      settingsOpen: false,
      directorOpen: false,
      isDjPanelOpen: false,
      mapOpen: false,
      activeGameModal: null,
    }),

  setCameraMode: (cameraMode) => set({ cameraMode }),
  setActiveTripodId: (activeTripodId) => set({ activeTripodId }),
  setPlacedCameras: (placedCameras) => set({ placedCameras }),
  setLensFilter: (lensFilter) => set({ lensFilter }),
  setZoomFov: (zoomFov) => set({ zoomFov: Math.max(20, Math.min(85, zoomFov)) }),
  setIsRecording: (isRecording) => set({ isRecording }),
  setRecordingSec: (recordingSec) => set({ recordingSec }),
  setRecordingFormatLabel: (recordingFormatLabel) => set({ recordingFormatLabel }),
  addRecordedClip: (clip) =>
    set((s) => ({
      recordedClips: [clip, ...s.recordedClips],
    })),
  removeRecordedClip: (clipId) =>
    set((s) => {
      const target = s.recordedClips.find((c) => c.id === clipId);
      if (target) {
        try {
          URL.revokeObjectURL(target.url);
        } catch {
          // Ignore revoke errors.
        }
      }
      return { recordedClips: s.recordedClips.filter((c) => c.id !== clipId) };
    }),
  setRecordedClips: (recordedClips) => set({ recordedClips }),

  setDjState: (djState) => set({ djState }),
  setNearDjDeck: (nearDjDeck) => set({ nearDjDeck }),
  setSolarState: (patch) =>
    set((s) => ({ solarState: { ...s.solarState, ...patch } })),

  setQualityPreset: (qualityPreset) => {
    set({ qualityPreset });
    get().persistProfile();
  },
  setIsMobile: (isMobile) => set({ isMobile }),
  setTouchControlsMode: (touchControlsMode) => {
    set({ touchControlsMode });
    get().persistProfile();
  },
  setSoundMuted: (soundMuted) => {
    set({ soundMuted });
    get().persistProfile();
  },
  toggleSoundMuted: () => {
    const next = !get().soundMuted;
    set({ soundMuted: next });
    actionCallbacks.onSetSoundMuted?.(next);
    get().persistProfile();
  },
  setMusicMuted: (musicMuted) => {
    set({ musicMuted });
    get().persistProfile();
  },
  toggleMusicMuted: () => {
    const next = !get().musicMuted;
    set({ musicMuted: next });
    actionCallbacks.onSetMusicMuted?.(next);
    get().persistProfile();
  },
  setThemeMusicMuted: (themeMusicMuted) => {
    set({ themeMusicMuted });
    get().persistProfile();
  },
  toggleThemeMusicMuted: () => {
    set((s) => ({ themeMusicMuted: !s.themeMusicMuted }));
    get().persistProfile();
  },
  setMasterVolume: (masterVolume) => {
    const clamped = Math.max(0, Math.min(1, masterVolume));
    set({ masterVolume: clamped });
    get().persistProfile();
  },
  setFps: (fps) => set({ fps }),

  setGroupPhotoFlash: (groupPhotoFlash, autoClearMs = 420) => {
    if (flashTimer !== null) {
      window.clearTimeout(flashTimer);
      flashTimer = null;
    }
    set({ groupPhotoFlash });
    if (groupPhotoFlash && autoClearMs > 0 && typeof window !== 'undefined') {
      flashTimer = window.setTimeout(() => {
        set({ groupPhotoFlash: false });
        flashTimer = null;
      }, autoClearMs);
    }
  },
  setGroupPhotoCountdown: (groupPhotoCountdown) => set({ groupPhotoCountdown }),
  setLastGroupPhotoUrl: (lastGroupPhotoUrl) => set({ lastGroupPhotoUrl }),

  showToast: (message, durationMs = 3000) => {
    if (toastTimer !== null) {
      window.clearTimeout(toastTimer);
      toastTimer = null;
    }
    set({ toast: message });
    if (typeof window !== 'undefined') {
      toastTimer = window.setTimeout(() => {
        set({ toast: null });
        toastTimer = null;
      }, durationMs);
    }
  },
  clearToast: () => {
    if (toastTimer !== null) {
      window.clearTimeout(toastTimer);
      toastTimer = null;
    }
    set({ toast: null });
  },
  resetSession: () => {
    set({
      isAuthenticated: false,
      isConnecting: false,
      authError: null,
      playerId: null,
      players: {},
      activeVenue: 'plaza',
      nearbyPrompt: null,
      activeGameModal: null,
      active3DGame: null,
      inventoryOpen: false,
      avatarModalOpen: false,
      settingsOpen: false,
      directorOpen: false,
      isDjPanelOpen: false,
      isRecording: false,
      recordingSec: 0,
      cameraMode: 'third_person',
      activeTripodId: null,
      groupPhotoCountdown: null,
      groupPhotoFlash: false,
    });
  },
}));

export function getTicketBalance(inventory: InventorySlot[]): number {
  return inventory.find((s) => s.itemId === 'panayir_bileti')?.qty ?? 0;
}
