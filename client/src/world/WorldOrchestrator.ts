import * as THREE from 'three';
import {
  getCountdownSnapshot,
  getItemDef,
  VENUES,
  type AnimationState,
  type AvatarConfig,
  type CameraMode,
  type ChaosState,
  type DanceType,
  type LensFilter,
  type MiniGameType,
  type PlacedCamera,
  type PlayerState,
  type PlazaMiniEventState,
  type QualityPreset,
  type RaffleState,
  type Vec3,
  type VenueId,
} from '@nilfcon/shared';
import { EngineCore, detectIsMobile } from '@/engine/EngineCore';
import { PlazaTerrain, getTerrainHeight } from '@/world/PlazaTerrain';
import { CountdownTower } from '@/world/CountdownTower';
import { VenueArchitectures } from '@/world/VenueArchitectures';
import { ParkourCourse } from '@/world/ParkourCourse';
import { WorldLabelSystem, type WorldLabelAnchor } from '@/world/WorldLabelSystem';
import { DynamicSkySystem } from '@/atmosphere/DynamicSkySystem';
import { WeatherAndFireworks } from '@/atmosphere/WeatherAndFireworks';
import { OrnamentalPond } from '@/living/OrnamentalPond';
import { FlockingBirds } from '@/living/FlockingBirds';
import { PetsAndCats } from '@/living/PetsAndCats';
import { ChibiAvatarMesh } from '@/avatar/ChibiAvatarMesh';
import { NametagSystem } from '@/avatar/NametagSystem';
import { ItemEffects } from '@/inventory/ItemEffects';
import { PlazaInteractiveProps } from '@/props/PlazaInteractiveProps';
import { NetworkClient } from '@/network/NetworkClient';
import { SoundEngine } from '@/audio/SoundEngine';
import { CameraStudioSystem, type GroupPhotoPlayerInfo } from '@/camera/CameraStudioSystem';
import { DJStageController } from '@/games/dj/DJStageController';
import { DJ3DDeckManager } from '@/games/dj/DJ3DDeckManager';
import { YouTubeAudioSync } from '@/games/dj/YouTubeAudioSync';
import { Kahvehane3DManager } from '@/games/3d/Kahvehane3DManager';
import { Arcade3DManager } from '@/games/3d/Arcade3DManager';
import { Fairground3DManager } from '@/games/3d/Fairground3DManager';
import { WishLanterns } from '@/festive/WishLanterns';
import { ChainHalay } from '@/festive/ChainHalay';
import { NewYearRaffle } from '@/festive/NewYearRaffle';
import { MemoryPhotoBoard } from '@/festive/MemoryPhotoBoard';
import { AcousticFireJam } from '@/festive/AcousticFireJam';
import { VenuePropInteractions } from '@/festive/VenuePropInteractions';
import { NewYearBellChaos } from '@/festive/NewYearBellChaos';
import { PeeStreamEffect } from '@/festive/PeeStreamEffect';
import {
  LiveScoreboardsAndPassport,
  grantPassportStamp,
} from '@/festive/LiveScoreboardsAndPassport';
import {
  GoKartController,
  type GoKartHudSnapshot,
  type GoKartRemoteRacer,
  type GoKartTouchInput,
} from '@/games/gokart/GoKartController';
import type { GoKartServerStateView } from '@/games/gokart/GoKartHUD';
import {
  IceSkatingController,
  type SkatingHudSnapshot,
  type SlalomGateDef,
} from '@/games/iceskating/IceSkatingController';
import type { IceSkatingMode, IceSkatingServerView } from '@/games/iceskating/IceSkatingHUD';
import { BoxingController } from '@/games/boxing/BoxingController';
import {
  SnowballController,
  type SnowballHudSnapshot,
  type SnowballServerState,
} from '@/games/snowball/SnowballController';
import {
  useGameStore,
  type Active3DGame,
  type MobileMoveInput,
  type RecordedClip as StoreRecordedClip,
} from '@/store/useGameStore';

export type InputOwner =
  | 'world'
  | 'table_game'
  | 'fairground'
  | 'gokart'
  | 'iceskating'
  | 'boxing'
  | 'snowball'
  | 'dj_deck'
  | 'ui';

interface RemoteAvatarEntry {
  mesh: ChibiAvatarMesh;
  nametag: NametagSystem;
  lastConfigKey: string;
}

export interface MinigameHudListener {
  onGoKartHud?: (snap: GoKartHudSnapshot) => void;
  onIceHud?: (snap: SkatingHudSnapshot) => void;
  onSnowballHud?: (snap: SnowballHudSnapshot) => void;
  onBoxingController?: (ctrl: BoxingController | null) => void;
  onGameState?: (gameType: MiniGameType, state: Record<string, unknown>) => void;
  onTableBarChange?: (bar: { kind: 'kahvehane' | 'arcade' | 'fairground' | 'dj_deck'; title: string; gameType?: string } | null) => void;
  onYouTubeInputRequest?: () => void;
  onWishLanternRequest?: () => void;
  onParkourSkyWriteReady?: () => void;
  onRaffleUpdate?: (state: RaffleState) => void;
  onMiniEventUpdate?: (ev: PlazaMiniEventState) => void;
}

export class WorldOrchestrator {
  public readonly engine: EngineCore;
  public readonly network: NetworkClient;
  public readonly sound: SoundEngine;
  public readonly cameraStudio: CameraStudioSystem;
  public readonly djStage: DJStageController;
  public readonly djDeck: DJ3DDeckManager;
  public readonly ytSync: YouTubeAudioSync;
  public readonly fireworks: WeatherAndFireworks;

  // 3D in-building game managers (NO 2D modals!)
  public readonly kahvehane3D: Kahvehane3DManager;
  public readonly arcade3D: Arcade3DManager;
  public readonly fairground3D: Fairground3DManager;

  // All 9 Festive Social Features
  public readonly wishLanterns: WishLanterns;
  public readonly chainHalay: ChainHalay;
  public readonly raffle: NewYearRaffle;
  public readonly memoryBoard: MemoryPhotoBoard;
  public readonly fireJam: AcousticFireJam;
  public readonly venueProps: VenuePropInteractions;
  public readonly scoreboards: LiveScoreboardsAndPassport;
  public readonly newYearBell: NewYearBellChaos;
  public readonly peeStream: PeeStreamEffect;

  private readonly terrain: PlazaTerrain;
  private readonly tower: CountdownTower;
  private readonly venues: VenueArchitectures;
  private readonly parkour: ParkourCourse;
  private readonly labels: WorldLabelSystem;
  private readonly sky: DynamicSkySystem;
  private readonly pond: OrnamentalPond;
  private readonly birds: FlockingBirds;
  private readonly pets: PetsAndCats;
  private readonly itemEffects: ItemEffects;
  private readonly props: PlazaInteractiveProps;

  private readonly localAvatar: ChibiAvatarMesh;
  private readonly localNametag: NametagSystem;
  private readonly remoteAvatars = new Map<string, RemoteAvatarEntry>();

  // Local player physics state
  private playerPos = new THREE.Vector3(0, 0, 26);
  private playerVel = new THREE.Vector3();
  private playerRotY = Math.PI;
  private lookYaw = Math.PI;
  private lookPitch = 0.24;
  private orbitDistance = 7.8;
  private grounded = true;
  private animState: AnimationState = 'idle';
  private activeDance: DanceType | null = null;
  private dancePrestigeTimer = 0;
  private emoteTimer = 0;
  private sittingBenchId: string | null = null;
  private activeScooterId: string | null = null;
  private flashlightOn = false;
  private frozenUntilMs = 0;
  private isCelebrating = false;
  private celebrationEndsAtMs = 0;
  private localBubblePending = false;
  private isDjActiveLocal = false;
  private activeTableKind: 'kahvehane' | 'arcade' | 'fairground' | 'dj_deck' | null = null;
  private activeTableGameType: MiniGameType | null = null;
  private activeTableId: string | null = null;
  private modeExitCooldownUntilMs = 0;
  private snowballEnteredAtMs = 0;

  // 3D minigame controllers
  private goKart: GoKartController | null = null;
  private goKartGridPlaced = false;
  private iceSkating: IceSkatingController | null = null;
  private boxing: BoxingController | null = null;
  private snowball: SnowballController | null = null;
  private minigameHudTimer = 0;

  // Input state
  private keys = new Set<string>();
  private mobileMove: MobileMoveInput = { x: 0, y: 0, sprint: false };
  private isPointerDragging = false;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private pointerLocked = false;
  private isPeeing = false;
  private peeEmitTimer = 0;
  private peeNetTimer = 0;
  private chaosState: ChaosState = {
    active: false,
    mode: null,
    title: '',
    triggeredBy: null,
    startedAtMs: 0,
    endsAtMs: 0,
  };
  private chaosConfettiTimer = 0;
  private currentAnchors: WorldLabelAnchor[] = [];
  private closestAnchorId: string | null = null;

  // Loop & timers
  private rafId = 0;
  private lastFrameMs = 0;
  private elapsedTime = 0;
  private netSendTimer = 0;
  private lastNetIdleSendTime = 0;
  private lastSentPos = new THREE.Vector3(999, 999, 999);
  private lastSentRotY = 999;
  private lastSentAnim: AnimationState = 'idle';
  private uiSyncTimer = 0;
  private stepSoundTimer = 0;
  private lightCullTimer = 0;
  private lastPlayersUiSyncMs = 0;
  private lastPlayersUiKey = '';
  private latestPlayersList: PlayerState[] = [];
  private viewportW = typeof window !== 'undefined' ? window.innerWidth : 1280;
  private viewportH = typeof window !== 'undefined' ? window.innerHeight : 720;
  private lobbyBackdropRendered = false;
  private lastUiFps = -1;
  private lastUiPhase = '';
  private lastUiClock = '';
  private lastUiVenue = '';
  private remoteConfigCheckTimer = 0;
  private groupPhotoTimer: number | null = null;
  private disposed = false;

  // Performance: fixed-size 8-light PointLight pool (ZERO GLSL shader recompilation!) & reusable scratch buffers
  private readonly staticLightSources: {
    worldPos: THREE.Vector3;
    color: THREE.Color;
    intensity: number;
    distance: number;
    decay: number;
    maxRangeSq: number;
  }[] = [];
  private readonly pooledPointLights: THREE.PointLight[] = [];
  private readonly tmpCamPos = new THREE.Vector3();
  private readonly tmpLookAt = new THREE.Vector3();
  private readonly djStagePos = new THREE.Vector3(VENUES.dj_stage.center.x, 0, VENUES.dj_stage.center.z);
  private readonly eqBandsBuf = new Array<number>(16).fill(0);

  private hudListeners = new Set<MinigameHudListener>();

  // Bound handlers
  private readonly onKeyDownBound: (e: KeyboardEvent) => void;
  private readonly onKeyUpBound: (e: KeyboardEvent) => void;
  private readonly onResizeBound: () => void;
  private readonly onPointerDownBound: (e: PointerEvent) => void;
  private readonly onPointerMoveBound: (e: PointerEvent) => void;
  private readonly onPointerUpBound: () => void;
  private readonly onWheelBound: (e: WheelEvent) => void;
  private readonly onContextMenuBound: (e: MouseEvent) => void;
  private readonly onPointerLockChangeBound: () => void;
  private readonly onDanceEventBound: (e: Event) => void;
  private readonly onTakeoverEventBound: () => void;
  private readonly onPeeEventBound: (e: Event) => void;
  private readonly onBlurBound: () => void;
  private readonly onVisibilityChangeBound: () => void;
  private raffleJoinedLocal = false;
  private activeFairgroundBooth: 'shooting' | 'ringtoss' | null = null;

  constructor(
    container: HTMLElement,
    onProgress?: (progress: number, status: string) => void
  ) {
    const store = useGameStore.getState();
    onProgress?.(12, '3B motor ve ışıklandırma başlatılıyor...');

    this.engine = new EngineCore(container, store.qualityPreset);
    this.sound = new SoundEngine();
    this.sound.setMasterVolume(store.masterVolume);
    this.sound.setMuted(store.soundMuted);
    this.sound.setMusicMuted(store.musicMuted);
    this.ytSync = new YouTubeAudioSync();
    this.ytSync.setMasterVolume(store.masterVolume, store.soundMuted || store.musicMuted);

    // Build expanded 320m 3D world
    onProgress?.(30, 'Karlı meydan, koruluk ve gökyüzü inşa ediliyor...');
    this.sky = new DynamicSkySystem(this.engine.scene);
    this.terrain = new PlazaTerrain(this.engine.collision);
    this.engine.scene.add(this.terrain.group);

    this.tower = new CountdownTower(this.engine.collision);
    this.engine.scene.add(this.tower.group);

    onProgress?.(55, 'Mekanlar, F1 karting pisti ve parkur kuruluyor...');
    this.venues = new VenueArchitectures(this.engine.collision);
    this.engine.scene.add(this.venues.group);

    this.parkour = new ParkourCourse(this.engine.scene);

    onProgress?.(72, 'Süs havuzu, kuşlar, evcil hayvanlar ve etkileşimler ekleniyor...');
    this.fireworks = new WeatherAndFireworks(this.engine.scene);
    this.pond = new OrnamentalPond(this.engine.scene, this.engine.collision);
    this.birds = new FlockingBirds(this.engine.scene);
    this.pets = new PetsAndCats(this.engine.scene);
    this.itemEffects = new ItemEffects(this.engine.scene);
    this.props = new PlazaInteractiveProps(this.engine.scene, this.engine.collision);

    // DJ Stage + Clickable 3D Deck (NO 2D menu!)
    this.djStage = new DJStageController(
      {
        eqBars: this.venues.eqBars,
        spotLights: this.venues.spotLights,
        spotBeams: this.venues.spotBeams,
        group: this.venues.group,
      },
      this.sound,
      this.engine.scene
    );
    this.djDeck = new DJ3DDeckManager(
      {
        onTogglePlay: () => {
          const dj = useGameStore.getState().djState;
          this.ensureDjOrWarn(() => {
            this.network.send({ type: 'dj_update', patch: { isPlaying: !dj.isPlaying } });
          });
        },
        onScratch: (deck) => {
          this.ensureDjOrWarn(() => {
            this.ytSync.triggerScratch(deck === 'left' ? 'wikki' : 'back');
            this.djStage.triggerPadPulse(15);
            this.network.send({ type: 'dj_pad', padIndex: 15 });
          });
        },
        onCrossfaderChange: (value) => {
          this.ensureDjOrWarn(() => {
            this.network.send({ type: 'dj_update', patch: { crossfader: value } });
          });
        },
        onTempoCycle: (nextRate, nextBpm) => {
          this.ensureDjOrWarn(() => {
            this.network.send({
              type: 'dj_update',
              patch: { playbackRate: nextRate, bpm: nextBpm },
            });
          });
        },
        onPadPress: (padIndex) => {
          // SoundEngine already fired inside DJ3DDeckManager; claim booth if empty, duck YouTube & broadcast
          this.ensureDjOrWarn(() => {
            this.ytSync.duckTemporarily(padIndex === 14 ? 900 : padIndex === 6 || padIndex === 12 ? 680 : 320, 0.28);
            this.djStage.triggerPadPulse(padIndex);
            this.network.send({ type: 'dj_pad', padIndex });
          });
        },
        onToggleStrobe: () => {
          const dj = useGameStore.getState().djState;
          this.ensureDjOrWarn(() => {
            this.network.send({ type: 'dj_update', patch: { strobeActive: !dj.strobeActive } });
          });
        },
        onToggleFog: () => {
          const dj = useGameStore.getState().djState;
          this.ensureDjOrWarn(() => {
            this.network.send({ type: 'dj_update', patch: { fogActive: !dj.fogActive } });
          });
        },
        onOpenYouTubeInput: () => {
          this.ensureDjOrWarn(() => {
            for (const l of this.hudListeners) l.onYouTubeInputRequest?.();
          });
        },
        onVolumeChange: (volume) => {
          this.ensureDjOrWarn(() => {
            this.network.send({ type: 'dj_update', patch: { volume } });
          });
        },
        onTakeoverRequest: () => this.requestDjTakeover(),
        onCycleTrack: () => {
          const tracks = ['nilfcon_synthwave', 'winter_lofi', 'bosphorus_disco', 'midnight_techno'];
          const dj = useGameStore.getState().djState;
          const idx = (tracks.indexOf(dj.trackId) + 1) % tracks.length;
          this.ensureDjOrWarn(() => {
            this.network.send({ type: 'dj_update', patch: { mode: 'preset', trackId: tracks[idx], isPlaying: true } });
          });
        },
        onLowPassCycle: (hz) => {
          this.ensureDjOrWarn(() => {
            this.network.send({ type: 'dj_update', patch: { lowPassHz: hz } });
          });
        },
        onHighPassCycle: (hz) => {
          this.ensureDjOrWarn(() => {
            this.network.send({ type: 'dj_update', patch: { highPassHz: hz } });
          });
        },
        onReleaseBooth: () => this.leaveActiveMode(),
      },
      this.sound,
      {
        canControl: () => this.canUseDjBooth().ok,
        onUnauthorizedClick: () => {
          const check = this.canUseDjBooth();
          if (!check.ok && check.reason) {
            useGameStore.getState().showToast(check.reason, 3600);
          }
        },
      }
    );
    this.engine.scene.add(this.djDeck.group);

    // 3D In-Building Game Managers (walk inside and play directly in 3D!)
    this.kahvehane3D = new Kahvehane3DManager(this.engine.scene, {
      onGameAction: (gameType, tableId, payload) => {
        this.sendGameAction(gameType, tableId, payload);
      },
      onStatusChange: (status) => {
        if (this.activeTableKind === 'kahvehane') {
          for (const l of this.hudListeners) {
            l.onTableBarChange?.({
              kind: 'kahvehane',
              title: status,
              gameType: this.activeTableGameType ?? undefined,
            });
          }
        }
      },
      onToast: (msg) => useGameStore.getState().showToast(msg),
    });

    this.arcade3D = new Arcade3DManager(this.engine.scene, {
      onGameAction: (gameType, tableId, payload) => {
        this.sendGameAction(gameType, tableId, payload);
      },
      onStatusChange: (status) => {
        if (this.activeTableKind === 'arcade') {
          for (const l of this.hudListeners) {
            l.onTableBarChange?.({
              kind: 'arcade',
              title: status,
              gameType: this.activeTableGameType ?? undefined,
            });
          }
        }
      },
    });

    this.fairground3D = new Fairground3DManager(this.engine.scene, {
      onTicketsEarned: (amount) => {
        const s = useGameStore.getState();
        s.addItem('panayir_bileti', amount);
        this.sound.playTargetDing();
        s.showToast(`+${amount} NilfCon Panayır Bileti kazandın!`);
        this.recordPassport('fairground');
      },
      onStatusChange: (status) => {
        if (this.activeTableKind === 'fairground') {
          for (const l of this.hudListeners) {
            l.onTableBarChange?.({
              kind: 'fairground',
              title: status,
              gameType: this.activeFairgroundBooth === 'shooting' ? 'shooting_gallery' : 'ring_toss',
            });
          }
        }
      },
    });

    // All 9 Festive Social Features
    this.wishLanterns = new WishLanterns(this.engine.scene, this.engine.collision);
    this.chainHalay = new ChainHalay(this.engine.scene);
    this.raffle = new NewYearRaffle(this.engine.scene, this.engine.collision);
    this.memoryBoard = new MemoryPhotoBoard(this.engine.scene, this.engine.collision);
    this.fireJam = new AcousticFireJam();
    this.venueProps = new VenuePropInteractions(this.engine.scene, this.engine.collision);
    this.scoreboards = new LiveScoreboardsAndPassport(this.engine.scene, this.engine.collision);
    this.newYearBell = new NewYearBellChaos(this.engine.scene, this.engine.collision);
    this.peeStream = new PeeStreamEffect(this.engine.scene);

    // Local Chibi Avatar + Nametag
    this.localAvatar = new ChibiAvatarMesh(store.avatar);
    this.localAvatar.group.position.copy(this.playerPos);
    this.localAvatar.group.rotation.y = this.playerRotY;
    this.engine.scene.add(this.localAvatar.group);

    this.localNametag = new NametagSystem();
    this.localNametag.attach(
      this.localAvatar.group,
      store.nickname || 'Misafir',
      store.avatar.nametagColor,
      store.avatar.title
    );

    const initialItemId =
      store.activeHotbarSlot !== null ? (store.hotbar[store.activeHotbarSlot] ?? null) : null;
    this.localAvatar.setEquippedItem(initialItemId);

    // Camera Studio (with renderer for live 256x144 first-person camcorder LCD viewfinder)
    onProgress?.(90, 'Kamera stüdyosu ve ağ bağlantısı hazırlanıyor...');
    this.cameraStudio = new CameraStudioSystem(
      this.engine.scene,
      this.engine.camera,
      () => this.engine.getCanvas(),
      () => this.sound.getRecordAudioStream(),
      this.engine.renderer
    );
    this.cameraStudio.setCamcorderEquipped(initialItemId === 'el_kamerasi');
    const mimeInfo = this.cameraStudio.getSupportedMimeInfo();
    store.setRecordingFormatLabel(
      mimeInfo.supported ? mimeInfo.extension.replace('.', '').toUpperCase() : 'Desteklenmiyor'
    );

    // Floating 3D-projected world labels (shown on BOTH desktop and mobile!)
    this.labels = new WorldLabelSystem();
    this.labels.mount(container);
    this.labels.onTap((id) => this.interactByAnchorId(id));
    this.rebuildWorldAnchors();

    // Network
    this.network = new NetworkClient();
    this.bindNetworkEvents();

    // Event listeners
    this.onKeyDownBound = this.handleKeyDown.bind(this);
    this.onKeyUpBound = this.handleKeyUp.bind(this);
    this.onResizeBound = this.handleResize.bind(this);
    this.onPointerDownBound = this.handlePointerDown.bind(this);
    this.onPointerMoveBound = this.handlePointerMove.bind(this);
    this.onPointerUpBound = this.handlePointerUp.bind(this);
    this.onWheelBound = this.handleWheel.bind(this);
    this.onContextMenuBound = (e: MouseEvent) => e.preventDefault();
    this.onPointerLockChangeBound = () => {
      this.pointerLocked = document.pointerLockElement === this.engine.getCanvas();
      if (!this.pointerLocked) {
        this.keys.clear();
        this.isPeeing = false;
        this.isPointerDragging = false;
      }
    };
    this.onDanceEventBound = (e: Event) => {
      const detail = (e as CustomEvent<{ dance?: DanceType | null }>).detail;
      this.startDance(detail?.dance ?? null);
    };
    this.onTakeoverEventBound = () => this.requestDjTakeover();
    this.onPeeEventBound = (e: Event) => {
      const active = Boolean((e as CustomEvent<{ active?: boolean }>).detail?.active);
      this.isPeeing = active;
    };
    this.onBlurBound = () => {
      this.keys.clear();
      this.isPeeing = false;
      this.isPointerDragging = false;
      this.cameraStudio.setFirstPersonZoom(false);
    };
    this.onVisibilityChangeBound = () => {
      if (document.hidden) {
        this.keys.clear();
        this.isPeeing = false;
        this.isPointerDragging = false;
        this.cameraStudio.setFirstPersonZoom(false);
      }
    };

    window.addEventListener('keydown', this.onKeyDownBound);
    window.addEventListener('keyup', this.onKeyUpBound);
    window.addEventListener('resize', this.onResizeBound);
    window.addEventListener('pointermove', this.onPointerMoveBound);
    window.addEventListener('pointerup', this.onPointerUpBound);
    window.addEventListener('blur', this.onBlurBound);
    window.addEventListener('focus', this.onBlurBound);
    document.addEventListener('visibilitychange', this.onVisibilityChangeBound);
    document.addEventListener('pointerlockchange', this.onPointerLockChangeBound);
    window.addEventListener('nilfcon:dance', this.onDanceEventBound);
    window.addEventListener('nilfcon:dj-takeover', this.onTakeoverEventBound);
    window.addEventListener('nilfcon:pee', this.onPeeEventBound);

    const canvas = this.engine.getCanvas();
    canvas.addEventListener('pointerdown', this.onPointerDownBound);
    canvas.addEventListener('wheel', this.onWheelBound, { passive: true });
    canvas.addEventListener('contextmenu', this.onContextMenuBound);

    // Harvest static world PointLights into a fixed-size 8-light pool so NUM_POINT_LIGHTS never changes
    // (eliminates WebGL GLSL shader recompilation stutters while walking around the 320m map!)
    this.engine.scene.updateMatrixWorld(true);
    const isDescendantOf = (obj: THREE.Object3D, ancestor: THREE.Object3D): boolean => {
      let cur: THREE.Object3D | null = obj;
      while (cur) {
        if (cur === ancestor) return true;
        cur = cur.parent;
      }
      return false;
    };
    const toRemove: THREE.PointLight[] = [];
    this.engine.scene.traverse((obj) => {
      if (
        obj instanceof THREE.PointLight &&
        obj.distance > 0 &&
        obj.distance <= 50 &&
        !isDescendantOf(obj, this.localAvatar.group)
      ) {
        const wp = new THREE.Vector3();
        obj.getWorldPosition(wp);
        const effRange = Math.max(28, (obj.distance || 20) + 18);
        this.staticLightSources.push({
          worldPos: wp,
          color: obj.color.clone(),
          intensity: obj.intensity,
          distance: obj.distance,
          decay: obj.decay,
          maxRangeSq: effRange * effRange,
        });
        toRemove.push(obj);
      }
    });
    for (const light of toRemove) {
      light.parent?.remove(light);
    }
    const POOL_SIZE = 4;
    for (let i = 0; i < POOL_SIZE; i++) {
      const pl = new THREE.PointLight('#FFE4B0', 0, 24, 1.8);
      pl.visible = true;
      this.engine.scene.add(pl);
      this.pooledPointLights.push(pl);
    }

    // Disable dynamic shadow casting on tiny decorative meshes (< 0.55m radius) so per-frame shadow pass is ultra-fast & hitch-free
    this.engine.scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh && obj.castShadow && !isDescendantOf(obj, this.localAvatar.group)) {
        if (!obj.geometry.boundingSphere) obj.geometry.computeBoundingSphere();
        const r = obj.geometry.boundingSphere?.radius ?? 1;
        const maxScale = Math.max(obj.scale.x, obj.scale.y, obj.scale.z);
        if (r * maxScale < 0.55) {
          obj.castShadow = false;
        }
      }
    });

    const initRect = canvas.getBoundingClientRect();
    this.viewportW = initRect.width || window.innerWidth;
    this.viewportH = initRect.height || window.innerHeight;

    this.lastFrameMs = performance.now();
    this.tick(this.lastFrameMs);
  }

  public getInputOwner(): InputOwner {
    const store = useGameStore.getState();
    if (
      store.inventoryOpen ||
      store.avatarModalOpen ||
      store.settingsOpen ||
      store.directorOpen ||
      store.isDjPanelOpen ||
      store.mapOpen ||
      store.uiPopupOpen ||
      store.activeGameModal !== null
    ) {
      return 'ui';
    }
    if (this.activeTableKind === 'kahvehane' || this.activeTableKind === 'arcade') return 'table_game';
    if (this.activeTableKind === 'fairground') return 'fairground';
    if (this.activeTableKind === 'dj_deck') return 'dj_deck';
    if (store.active3DGame) return store.active3DGame;
    return 'world';
  }

  private isVeryNearDjDeck(maxDist = 6.5): boolean {
    const anchor = this.djDeck.getDeckAnchor();
    return Math.hypot(this.playerPos.x - anchor.x, this.playerPos.z - anchor.z) <= maxDist;
  }

  private canUseDjBooth(maxDist = 6.5): { ok: boolean; reason?: string } {
    const store = useGameStore.getState();
    const dj = store.djState;
    if (dj.activeDjId && dj.activeDjId !== store.playerId) {
      return {
        ok: false,
        reason: `DJ masası şu an ${dj.activeDjName ?? 'başka bir oyuncu'} tarafından kullanılıyor! Başkası varken açılamaz.`,
      };
    }
    if (!this.isVeryNearDjDeck(maxDist)) {
      return {
        ok: false,
        reason: 'DJ masası ve kontrol paneli yalnızca masanın hemen yanındayken açılabilir!',
      };
    }
    return { ok: true };
  }

  private ensureDjOrWarn(fn: () => void): void {
    const check = this.canUseDjBooth(7.2);
    if (!check.ok) {
      if (check.reason) useGameStore.getState().showToast(check.reason, 3600);
      return;
    }
    const store = useGameStore.getState();
    if (!store.djState.activeDjId) {
      this.network.send({ type: 'dj_claim' });
    }
    fn();
  }

  private rebuildWorldAnchors(): void {
    const anchors: WorldLabelAnchor[] = [];
    // Interactive plaza props (benches, scooters, firepits, stalls)
    for (const a of this.props.getWorldAnchors()) {
      anchors.push({
        id: a.id,
        label: a.label,
        keyHint: 'E',
        position: a.position,
        accent: a.kind === 'firepit' ? '#E07A5F' : a.kind === 'scooter' ? '#2D5447' : '#D4A259',
      });
    }
    // Parked 3D Karting cars
    this.venues.parkedKartPositions.forEach((p, idx) => {
      anchors.push({
        id: `kart_car_${idx}`,
        label: `Kart #${idx + 1}'e Bin`,
        keyHint: 'E',
        position: new THREE.Vector3(p.x, 1.5, p.z),
        accent: '#D4A259',
      });
    });
    // Karting GP spectator grandstand seats
    for (const s of this.venues.grandstandSeats) {
      anchors.push({
        id: s.id,
        label: `${s.label} · Otur`,
        keyHint: 'E',
        position: new THREE.Vector3(s.position.x, s.position.y + 0.9, s.position.z),
        accent: '#D4A259',
        maxDist: 14,
      });
    }
    // 3D Kahvehane tables
    for (const a of this.kahvehane3D.getTableAnchors()) {
      anchors.push({
        id: `kahve_${a.gameType}_${a.tableId}`,
        label: a.label,
        keyHint: 'E',
        position: new THREE.Vector3(a.position.x, a.position.y + 1.5, a.position.z),
        accent: '#C24136',
      });
    }
    // 3D Arcade tables
    for (const a of this.arcade3D.getTableAnchors()) {
      anchors.push({
        id: `arcade_${a.gameType}_${a.tableId}`,
        label: a.label,
        keyHint: 'E',
        position: new THREE.Vector3(a.position.x, a.position.y + 1.5, a.position.z),
        accent: '#2D5447',
      });
    }
    // 3D Fairground booths
    for (const a of this.fairground3D.getBoothAnchors()) {
      anchors.push({
        id: `fair_${a.boothType}`,
        label: a.label,
        keyHint: 'E',
        position: new THREE.Vector3(a.position.x, a.position.y + 2.0, a.position.z),
        accent: '#C95A3A',
      });
    }
    // 3D DJ Deck
    const deckPos = this.djDeck.getDeckAnchor();
    anchors.push({
      id: 'dj_deck',
      label: '3D DJ Masası',
      keyHint: 'E',
      position: new THREE.Vector3(deckPos.x, deckPos.y + 0.5, deckPos.z),
      accent: '#E07A5F',
    });
    // Venue gates (ice skating, boxing, snowball)
    for (const v of this.venues.getVenueTriggers()) {
      if (v.id === 'iceskating' || v.id === 'boxing' || v.id === 'snowball') {
        anchors.push({
          id: `venue_${v.id}`,
          label: v.label,
          keyHint: 'E',
          position: new THREE.Vector3(v.position.x, 2.2, v.position.z),
          accent: v.color,
        });
      }
    }
    // Festive features
    const wA = this.wishLanterns.getStandAnchor();
    anchors.push({ id: 'wish_lantern', label: wA.label, keyHint: 'E', position: new THREE.Vector3(wA.position.x, 2.1, wA.position.z), accent: '#F4A261' });
    const rA = this.raffle.getAnchor();
    anchors.push({ id: 'raffle', label: rA.label, keyHint: 'E', position: new THREE.Vector3(rA.position.x, 2.2, rA.position.z), accent: '#D4A259' });
    const mA = this.memoryBoard.getAnchor();
    anchors.push({ id: 'memory_board', label: mA.label, keyHint: 'E', position: new THREE.Vector3(mA.position.x, 2.3, mA.position.z), accent: '#D4A259' });
    for (const vp of this.venueProps.getAnchors()) {
      anchors.push({ id: vp.id, label: vp.label, keyHint: 'E', position: new THREE.Vector3(vp.position.x, vp.position.y + 1.5, vp.position.z), accent: '#B83227' });
    }
    const sbA = this.scoreboards.getAnchor();
    anchors.push({ id: 'scoreboard', label: sbA.label, keyHint: 'E', position: new THREE.Vector3(sbA.position.x, 2.6, sbA.position.z), accent: '#D4A259' });
    const bellA = this.newYearBell.getAnchor();
    anchors.push({ id: 'new_year_bell', label: bellA.label, keyHint: 'E', position: bellA.position, accent: '#E07A5F' });

    this.currentAnchors = anchors;
    this.labels.setAnchors(anchors);
  }

  public addMinigameHudListener(listener: MinigameHudListener): () => void {
    this.hudListeners.add(listener);
    if (this.boxing) listener.onBoxingController?.(this.boxing);
    return () => this.hudListeners.delete(listener);
  }

  private recordPassport(stampId: string): void {
    const res = grantPassportStamp(stampId);
    if (res.granted) {
      this.network.send({ type: 'passport_stamp', stampId });
      useGameStore.getState().addItem('panayir_bileti', res.rewardTickets || 10);
      useGameStore.getState().showToast(`Pasaport Damgası: +${res.rewardTickets || 10} Bilet! (${res.stamps.length}/8)`);
    }
  }

  private bindNetworkEvents(): void {
    this.network.on('auth_ok', (msg) => {
      const store = useGameStore.getState();
      store.setAuthenticated(true, msg.playerId, msg.sessionToken);
      store.setServerOffsetMs(this.network.getClockStats().offsetMs);
      store.setIsNewYear(msg.isNewYearReached);
      store.setPlayers(msg.players);
      store.setPlacedCameras(msg.cameras);
      store.setDjState(msg.dj);
      store.setChatMessages(msg.chatHistory);
      store.setGameTables(msg.tables);
      this.cameraStudio.syncCameras(msg.cameras);
      this.sound.applyDjState(msg.dj);
      this.venues.setDjSignName(msg.dj.activeDjName);

      const selfState = msg.players.find((p) => p.id === msg.playerId);
      if (selfState) {
        this.playerPos.set(selfState.position.x, selfState.position.y, selfState.position.z);
        this.playerRotY = selfState.rotationY;
        this.lookYaw = selfState.rotationY;
        this.localAvatar.group.position.copy(this.playerPos);
        this.localAvatar.group.rotation.y = this.playerRotY;
        this.localAvatar.setFrozen(Boolean(selfState.isFrozen));
      }

      if (msg.restoreSeat) {
        store.showToast('Önceki masandaki koltuğuna geri döndün!');
        const g = msg.restoreSeat.gameType;
        if (g === 'okey' || g === 'tavla' || g === 'pisti' || g === 'batak') {
          this.enterKahvehaneTable(g, msg.restoreSeat.tableId);
        } else if (g === 'airhockey' || g === 'foosball') {
          this.enterArcadeTable(g, msg.restoreSeat.tableId);
        } else if (g === 'gokart' || g === 'iceskating' || g === 'boxing' || g === 'snowball') {
          this.enter3DGame(g, false);
        }
      }
    });

    this.network.on('auth_error', (msg) => {
      useGameStore.getState().setAuthError(msg.reason);
    });

    this.network.on('clock_pong', () => {
      useGameStore.getState().setServerOffsetMs(this.network.getClockStats().offsetMs);
    });

    this.network.on('players_snapshot', (msg) => {
      this.latestPlayersList = msg.players;
      // Throttle Zustand/React UI updates from 20Hz down to ~3Hz unless roster/dance/prestige changed
      // (remote 3D avatars still interpolate smoothly at full 120Hz via NetworkClient!)
      const now = performance.now();
      let metaKey = String(msg.players.length);
      for (let i = 0; i < msg.players.length; i++) {
        const p = msg.players[i];
        metaKey += `|${p.id}:${p.connected ? 1 : 0}:${p.prestige}:${p.activeDance ?? ''}`;
      }
      if (metaKey !== this.lastPlayersUiKey || now - this.lastPlayersUiSyncMs >= 320) {
        this.lastPlayersUiKey = metaKey;
        this.lastPlayersUiSyncMs = now;
        useGameStore.getState().setPlayers(msg.players);
      }
    });

    this.network.on('player_joined', (msg) => {
      useGameStore.getState().upsertPlayer(msg.player);
    });

    this.network.on('player_left', (msg) => {
      useGameStore.getState().removePlayer(msg.playerId);
      // Immediately hide disconnected players so stale/disconnected ghosts never linger like bots in the plaza!
      this.disposeRemoteAvatar(msg.playerId);
      this.pets.removeOwnerPet(msg.playerId);
    });

    this.network.on('chat_message', (msg) => {
      const store = useGameStore.getState();
      store.addChatMessage(msg.message);
      this.sound.playChatPing();
      if (msg.message.senderId === store.playerId) {
        this.localNametag.showBubble(msg.message.text, msg.message.megaphone);
        this.localBubblePending = true;
        this.localAvatar.setSpeaking(true);
        window.setTimeout(() => {
          this.localBubblePending = false;
          this.localAvatar.setSpeaking(false);
        }, 3200);
      } else {
        const remote = this.remoteAvatars.get(msg.message.senderId);
        if (remote) remote.nametag.showBubble(msg.message.text, msg.message.megaphone);
      }
    });

    this.network.on('item_effect', (msg) => {
      if (msg.event.playerId === useGameStore.getState().playerId) return;
      if (msg.event.action === 'pee_stream') {
        this.peeStream.emit(msg.event.position, msg.event.direction ?? { x: 0, y: 0, z: 1 });
        return;
      }
      this.itemEffects.trigger(
        msg.event.action as Parameters<ItemEffects['trigger']>[0],
        msg.event.position,
        msg.event.direction
      );
      if (msg.event.action === 'firework_hand') {
        this.fireworks.launchFirework(msg.event.position, 'mixed');
      } else if (msg.event.action === 'confetti') {
        this.fireworks.spawnConfetti(msg.event.position);
      }
    });

    this.network.on('cameras_sync', (msg) => {
      useGameStore.getState().setPlacedCameras(msg.cameras);
      this.cameraStudio.syncCameras(msg.cameras);
    });

    this.network.on('dj_sync', (msg) => {
      const store = useGameStore.getState();
      store.setDjState(msg.dj);
      this.sound.applyDjState(msg.dj);
      this.venues.setDjSignName(msg.dj.activeDjName);
      this.ytSync.sync(msg.dj, this.network.getServerNowMs());
      const amDj = msg.dj.activeDjId === store.playerId;
      if (amDj !== this.isDjActiveLocal) {
        this.isDjActiveLocal = amDj;
        this.localAvatar.setDjMode(amDj);
      }
      // If another player now owns the booth, immediately lock out & close DJ UI / 3D desk mode
      if (msg.dj.activeDjId && msg.dj.activeDjId !== store.playerId) {
        if (store.isDjPanelOpen) store.setIsDjPanelOpen(false);
        if (this.activeTableKind === 'dj_deck') this.leaveActiveMode();
      }
    });

    this.network.on('dj_pad', (msg) => {
      if (msg.playerId !== useGameStore.getState().playerId) {
        if (msg.padIndex === 15) {
          this.ytSync.triggerScratch('wikki');
          this.djDeck.triggerScratchVisual('left');
          this.djDeck.triggerScratchVisual('right');
        } else {
          this.ytSync.duckTemporarily(msg.padIndex === 14 ? 900 : 350, 0.28);
        }
        this.sound.triggerDjPad(msg.padIndex);
        this.djStage.triggerPadPulse(msg.padIndex);
        this.djDeck.triggerPadVisual(msg.padIndex);
      }
    });

    this.network.on('dj_takeover_denied', (msg) => {
      useGameStore.getState().showToast(msg.reason, 4500);
    });

    this.network.on('wish_lanterns_sync', (msg) => {
      this.wishLanterns.syncLanterns(msg.lanterns);
    });

    this.network.on('memory_photos_sync', (msg) => {
      this.memoryBoard.syncPhotos(msg.photos);
    });

    this.network.on('raffle_sync', (msg) => {
      const store = useGameStore.getState();
      this.raffle.syncState(msg.raffle);
      const isParticipating =
        msg.raffle.status === 'open' &&
        Boolean(store.playerId && msg.raffle.participants.some((p) => p.playerId === store.playerId));
      this.raffleJoinedLocal = isParticipating;
      for (const l of this.hudListeners) l.onRaffleUpdate?.(msg.raffle);
      if (msg.raffle.status === 'done' && msg.raffle.winnerName) {
        store.showToast(`🎁 Çekiliş Kazananı: ${msg.raffle.winnerName}!`, 5000);
      }
    });

    this.network.on('mini_event_sync', (msg) => {
      this.scoreboards.setMiniEvent(msg.event);
      for (const l of this.hudListeners) l.onMiniEventUpdate?.(msg.event);
      if (msg.event.active) {
        this.fireworks.launchFirework({ x: 0, y: 2, z: -24 }, 'gold');
        this.recordPassport('mini_event_star');
        useGameStore.getState().showToast(`📣 ${msg.event.title}`, 5000);
      }
    });

    this.network.on('chaos_sync', (msg) => {
      const wasActive = this.chaosState.active;
      this.chaosState = msg.chaos;
      this.newYearBell.syncChaos(msg.chaos);
      const isBigHead = msg.chaos.active && msg.chaos.mode === 'big_head';
      this.localAvatar.setBigHead(isBigHead);
      for (const entry of this.remoteAvatars.values()) {
        entry.mesh.setBigHead(isBigHead);
      }
      if (msg.chaos.active) {
        this.sound.playBoxingBell();
        useGameStore.getState().showToast(`🔔 KAOS (25 sn): ${msg.chaos.title}`, 5000);
      } else if (wasActive) {
        useGameStore.getState().showToast('Kaos modu sona erdi!', 2500);
      }
    });

    this.network.on('bell_cooldown', (msg) => {
      useGameStore.getState().showToast(msg.message, 4000);
    });

    this.network.on('sky_text_sync', (msg) => {
      if (msg.banner) {
        this.parkour.setSkyBanner(msg.banner.text, msg.banner.authorName);
      } else {
        this.parkour.setSkyBanner('', '');
      }
    });

    this.network.on('sky_write_ready', () => {
      for (const l of this.hudListeners) l.onParkourSkyWriteReady?.();
    });

    this.network.on('leaderboard_sync', (msg) => {
      const danceList = msg.entries['dance'] ?? Object.values(msg.entries)[0] ?? [];
      this.scoreboards.setLeaderboard('Dans & Prestij Liderleri', danceList);
    });

    this.network.on('midnight_trigger', (msg) => {
      const store = useGameStore.getState();
      this.isCelebrating = true;
      this.celebrationEndsAtMs = performance.now() + (msg.isRehearsal ? 18_000 : 45_000);
      this.fireworks.triggerMidnightShow(msg.isRehearsal ? 15 : 35);
      this.sound.playPartyHorn();
      if (!msg.isRehearsal) {
        store.setIsNewYear(true);
        store.showToast('MUTLU YILLAR NİLFCON 2027!', 6000);
        this.recordPassport('midnight');
      } else {
        store.setRehearsalActive(true);
        store.showToast('10 saniyelik gece yarısı provası başladı!', 4000);
        window.setTimeout(() => useGameStore.getState().setRehearsalActive(false), 16_000);
      }
    });

    this.network.on('tables_sync', (msg) => {
      useGameStore.getState().setGameTables(msg.tables);
    });

    this.network.on('game_state', (msg) => {
      if (
        msg.gameType === 'okey' ||
        msg.gameType === 'tavla' ||
        msg.gameType === 'pisti' ||
        msg.gameType === 'batak'
      ) {
        this.kahvehane3D.handleGameState(msg.gameType, msg.tableId, msg.state);
        if (this.activeTableKind === 'kahvehane' && this.activeTableGameType === msg.gameType) {
          const seat = this.kahvehane3D.getSeatTransform();
          if (seat) {
            this.playerPos.copy(seat.position);
            this.playerRotY = seat.rotationY;
            this.localAvatar.group.position.copy(this.playerPos);
            this.localAvatar.group.rotation.y = this.playerRotY;
          }
        }
      } else if (msg.gameType === 'airhockey' || msg.gameType === 'foosball') {
        this.arcade3D.handleGameState(msg.gameType, msg.tableId, msg.state);
      } else {
        this.handleIncoming3DGameState(msg.gameType, msg.state);
      }
      for (const l of this.hudListeners) l.onGameState?.(msg.gameType, msg.state);
    });

    this.network.on('game_error', (msg) => {
      useGameStore.getState().showToast(msg.message);
    });

    // Server-time comparison (fixes device clock drift bug!)
    this.network.on('player_frozen', (msg) => {
      const store = useGameStore.getState();
      if (msg.playerId === store.playerId) {
        const nowServer = this.network.getServerNowMs();
        const isFrozenNow = msg.untilMs > nowServer;
        this.frozenUntilMs = isFrozenNow ? msg.untilMs : 0;
        this.localAvatar.setFrozen(isFrozenNow);
        if (isFrozenNow) {
          store.showToast('Kartopu isabet etti! Kısa süre dondun.');
        }
      }
    });
  }

  // ===== Actions invoked from UI =====

  public joinPlaza(password: string, nickname: string, avatar: AvatarConfig): void {
    this.sound.unlock();
    const store = useGameStore.getState();
    store.setIsConnecting(true);
    store.setAuthError(null);
    store.setNickname(nickname);
    store.setAvatar(avatar);
    this.localAvatar.updateConfig(avatar);
    this.localNametag.updateTag(nickname, avatar.nametagColor, avatar.title);
    this.network.connect({ password, name: nickname, avatar });
  }

  public leavePlaza(): void {
    this.leaveActiveMode();
    this.network.clearSession();
    this.network.disconnect();
    useGameStore.getState().resetSession();
  }

  public sendChat(text: string, megaphone: boolean): void {
    const clean = text.trim();
    if (!clean) return;
    this.sound.unlock();
    this.network.send({ type: 'chat_send', text: clean, megaphone });
  }

  public updateAvatar(avatar: AvatarConfig, nickname: string): void {
    const store = useGameStore.getState();
    store.setAvatar(avatar);
    store.setNickname(nickname);
    store.persistProfile();
    this.localAvatar.updateConfig(avatar);
    this.localNametag.updateTag(nickname, avatar.nametagColor, avatar.title);
    this.network.send({ type: 'avatar_update', avatar, name: nickname });
  }

  public playEmoteAnim(anim: AnimationState): void {
    this.sound.unlock();
    this.activeDance = null;
    this.localAvatar.setDanceStyle(null);
    this.triggerTimedAnim(anim, 2.4);
    this.network.send({ type: 'emote', animState: anim });
  }

  public startDance(dance: DanceType | null): void {
    this.sound.unlock();
    this.activeDance = dance;
    this.localAvatar.setDanceStyle(dance);
    if (dance === 'halay') {
      this.network.send({ type: 'halay_start' });
      this.recordPassport('chain_halay');
    } else if (dance) {
      this.animState = dance === 'clap' ? 'emote_clap' : 'emote_dance';
      this.network.send({ type: 'emote', animState: this.animState });
    } else {
      this.animState = 'idle';
      this.network.send({ type: 'halay_leave' });
    }
  }

  public requestDjTakeover(): void {
    this.sound.unlock();
    this.network.send({ type: 'dj_force_takeover' });
  }

  public setDjYouTubeUrl(url: string): void {
    this.sound.unlock();
    this.network.send({ type: 'dj_set_youtube', url });
  }

  public launchWishLantern(text: string): void {
    this.network.send({
      type: 'wish_lantern_launch',
      text,
      origin: { x: this.playerPos.x, y: this.playerPos.y + 1.4, z: this.playerPos.z },
    });
    this.recordPassport('wish_lantern');
    useGameStore.getState().showToast('Dilek fenerin gökyüzüne yükseliyor!');
  }

  public unequipItem(): void {
    const store = useGameStore.getState();
    store.setActiveHotbarSlot(null);
    store.setMegaphoneArmed(false);
    this.localAvatar.setEquippedItem(null);
    this.cameraStudio.setCamcorderEquipped(false);
    if (this.flashlightOn) {
      this.flashlightOn = false;
      this.localAvatar.setFlashlightOn(false);
    }
    if (store.cameraMode === 'handheld_pov' || store.cameraMode === 'handheld_vlog') {
      this.setCameraMode('third_person');
    }
  }

  public useItem(itemId: string): void {
    this.sound.unlock();
    const def = getItemDef(itemId);
    if (!def) return;
    const store = useGameStore.getState();

    if (def.consumable) {
      const qty = store.inventory.find((s) => s.itemId === itemId)?.qty ?? 0;
      if (qty <= 0) {
        store.showToast(`${def.shortName} kalmadı!`);
        return;
      }
    }

    // Zero-stutter cached mesh toggle + sync camcorder viewmodel & auto-exit Vlog/Selfie when switching off camera!
    this.localAvatar.setEquippedItem(itemId);
    this.cameraStudio.setCamcorderEquipped(
      itemId === 'el_kamerasi' && store.active3DGame !== 'snowball'
    );
    if (
      def.action !== 'handheld_camera' &&
      (store.cameraMode === 'handheld_pov' || store.cameraMode === 'handheld_vlog')
    ) {
      this.setCameraMode('third_person');
    }
    if (def.action !== 'megaphone' && store.megaphoneArmed) {
      store.setMegaphoneArmed(false);
    }

    const handPos = this.localAvatar.getWorldHandPosition('right');
    const origin: Vec3 = { x: handPos.x, y: handPos.y, z: handPos.z };
    const forward: Vec3 = {
      x: Math.sin(this.playerRotY),
      y: 0.15,
      z: Math.cos(this.playerRotY),
    };

    switch (def.action) {
      case 'handheld_camera': {
        const nextMode: CameraMode =
          store.cameraMode === 'handheld_pov' ? 'handheld_vlog' : 'handheld_pov';
        this.setCameraMode(nextMode);
        store.showToast(
          nextMode === 'handheld_pov'
            ? 'El Kamerası: POV Modu (Tekrar bas: Vlog/Selfie)'
            : 'El Kamerası: Vlog / Selfie Modu'
        );
        return;
      }
      case 'place_tripod': {
        this.placeTripodCamera();
        return;
      }
      case 'flashlight': {
        this.flashlightOn = !this.flashlightOn;
        this.localAvatar.setFlashlightOn(this.flashlightOn);
        return;
      }
      case 'scooter': {
        if (this.activeScooterId) {
          this.props.releaseScooter(this.activeScooterId, this.playerPos.clone(), this.playerRotY);
          this.activeScooterId = null;
          this.localAvatar.setOnScooter(false);
          this.localAvatar.setScooterLed(false);
          this.sound.updateScooterHum(0, false);
          this.rebuildWorldAnchors();
        } else {
          this.activeScooterId = 'inventory_scooter';
          this.sittingBenchId = null;
          this.localAvatar.setOnScooter(true);
          this.localAvatar.setScooterLed(true);
          this.sound.playScooterBell();
        }
        return;
      }
      case 'binoculars': {
        const nextFov = store.zoomFov < 35 ? 58 : 24;
        this.setZoomFov(nextFov);
        return;
      }
      case 'eat_seeds':
        this.sound.playSeedCrack();
        this.triggerTimedAnim('eat_seeds', 1.8);
        break;
      case 'drink_warm':
        this.sound.playSip();
        this.triggerTimedAnim('drink', 2.0);
        break;
      case 'eat_food':
        this.sound.playCrunch();
        this.triggerTimedAnim('drink', 1.8);
        break;
      case 'sparkler':
        this.sound.playSparkler();
        this.fireworks.spawnSparkle(origin);
        break;
      case 'confetti':
        this.sound.playConfetti();
        this.fireworks.spawnConfetti(origin);
        break;
      case 'firework_hand':
        this.sound.playFireworkWhistle();
        this.fireworks.launchFirework(origin, 'mixed');
        break;
      case 'party_horn':
        this.sound.playPartyHorn();
        this.triggerTimedAnim('emote_cheer', 1.8);
        break;
      case 'play_guitar':
        this.sound.playGuitarChord();
        this.triggerTimedAnim('emote_dance', 2.4);
        break;
      case 'play_darbuka':
        this.sound.playDarbukaHit();
        this.triggerTimedAnim('emote_halay', 2.2);
        break;
      case 'feed_pet':
        if (store.playerId) this.pets.triggerLoveBurst(store.playerId);
        store.showToast(`${store.avatar.petName || 'Dostun'} mamayı çok sevdi!`);
        break;
      case 'hand_warmer':
        this.frozenUntilMs = 0;
        this.localAvatar.setFrozen(false);
        if (store.active3DGame === 'snowball') {
          this.sendGameAction('snowball', 'snowball_main', { type: 'thaw' });
        }
        store.showToast('İçin ısındı, donma kalktı!');
        break;
      case 'megaphone':
        store.setMegaphoneArmed(true);
        store.setChatOpen(true);
        store.showToast('Megafon hazır: Bir sonraki chat mesajın duyuru olarak gidecek!');
        return;
      case 'snowball_throw':
        this.sound.playSnowballSplat();
        break;
      default:
        break;
    }

    if (def.consumable && !store.consumeItem(itemId, 1)) return;
    this.itemEffects.trigger(def.action, origin, forward);
    this.network.send({
      type: 'item_effect',
      itemId,
      action: def.action,
      position: origin,
      direction: forward,
    });
  }

  private triggerTimedAnim(state: AnimationState, sec: number): void {
    this.animState = state;
    this.emoteTimer = sec;
  }

  public setCameraMode(mode: CameraMode, tripodId?: string | null): void {
    const store = useGameStore.getState();
    store.setCameraMode(mode);
    if (mode === 'tripod_fixed' && tripodId !== undefined) {
      store.setActiveTripodId(tripodId);
      this.cameraStudio.setMode(mode, tripodId ?? undefined);
    } else {
      this.cameraStudio.setMode(mode, tripodId ?? store.activeTripodId ?? undefined);
    }
    this.localAvatar.group.visible =
      mode !== 'handheld_pov' && mode !== 'first_person' && store.active3DGame !== 'gokart';
    if (mode === 'handheld_pov' || mode === 'handheld_vlog') {
      this.localAvatar.setEquippedItem('el_kamerasi');
      this.cameraStudio.setCamcorderEquipped(true);
    } else {
      const equipped =
        store.activeHotbarSlot !== null ? (store.hotbar[store.activeHotbarSlot] ?? null) : null;
      this.cameraStudio.setCamcorderEquipped(equipped === 'el_kamerasi');
    }
  }

  public selectTripod(tripodId: string | null): void {
    if (!tripodId) {
      this.setCameraMode('third_person', null);
      return;
    }
    this.setCameraMode('tripod_fixed', tripodId);
  }

  public placeTripodCamera(): void {
    const store = useGameStore.getState();
    if (store.placedCameras.length >= 6) {
      store.showToast('En fazla 6 tripod kamera yerleştirilebilir.');
      return;
    }
    this.network.send({
      type: 'camera_place',
      camera: {
        name: `Tripod #${store.placedCameras.length + 1}`,
        position: {
          x: this.playerPos.x + Math.sin(this.playerRotY) * 1.4,
          y: this.playerPos.y,
          z: this.playerPos.z + Math.cos(this.playerRotY) * 1.4,
        },
        yaw: this.playerRotY + Math.PI,
        pitch: -0.05,
        fov: 54,
        filter: store.lensFilter,
        isRecording: false,
      },
    });
    this.sound.playCameraShutter();
  }

  public removeTripodCamera(cameraId: string): void {
    this.network.send({ type: 'camera_remove', cameraId });
  }

  public setLensFilter(filter: LensFilter): void {
    useGameStore.getState().setLensFilter(filter);
    this.cameraStudio.setLens(filter);
  }

  public setZoomFov(fov: number): void {
    useGameStore.getState().setZoomFov(fov);
    this.cameraStudio.setZoomFov(fov);
  }

  public toggleRecording(): void {
    this.sound.unlock();
    const store = useGameStore.getState();
    if (this.cameraStudio.isRecording()) {
      void this.cameraStudio.stopRecording().then((clip) => {
        store.setIsRecording(false);
        store.setRecordingSec(0);
        if (clip) {
          const uiClip: StoreRecordedClip = {
            id: clip.id,
            url: clip.url,
            mimeType: clip.mimeType,
            extension: clip.extension,
            formatLabel: clip.extension.replace('.', '').toUpperCase(),
            durationSec: clip.durationSec,
            createdAt: clip.createdAt,
            sizeBytes: clip.sizeBytes,
            lensFilter: store.lensFilter,
            name: clip.name,
          };
          store.addRecordedClip(uiClip);
          store.showToast(`Kayıt kaydedildi (${uiClip.formatLabel}).`);
        }
      });
    } else {
      const started = this.cameraStudio.startRecording();
      if (started.ok) {
        store.setIsRecording(true);
        store.setRecordingSec(0);
        store.showToast('Kayıt başladı!');
      } else {
        store.showToast(started.error || 'Video kaydı başlatılamadı.');
      }
    }
  }

  public deleteClip(clipId: string): void {
    this.cameraStudio.deleteClip(clipId);
    useGameStore.getState().removeRecordedClip(clipId);
  }

  public triggerGroupPhoto(): void {
    this.sound.unlock();
    const store = useGameStore.getState();
    if (this.groupPhotoTimer !== null) return;
    let count = 3;
    store.setGroupPhotoCountdown(count);
    this.sound.playCountdownTick();

    this.groupPhotoTimer = window.setInterval(() => {
      count -= 1;
      if (count > 0) {
        store.setGroupPhotoCountdown(count);
        this.sound.playCountdownTick();
      } else {
        if (this.groupPhotoTimer !== null) {
          window.clearInterval(this.groupPhotoTimer);
          this.groupPhotoTimer = null;
        }
        store.setGroupPhotoCountdown(null);
        store.setGroupPhotoFlash(true, 450);
        this.sound.playCameraShutter();

        const snap = getCountdownSnapshot(this.network.getServerNowMs());
        const photoPlayers: GroupPhotoPlayerInfo[] = Object.values(store.players)
          .filter((p) => p.connected)
          .map((p) => ({ id: p.id, name: p.name, position: p.position }));
        // Render freshly right before toDataURL since preserveDrawingBuffer is false for smooth frame pacing
        this.engine.render(0);
        const dataUrl = this.cameraStudio.captureGroupPhoto(photoPlayers, snap.turkeyClockText);
        if (dataUrl) {
          store.setLastGroupPhotoUrl(dataUrl);
          // Re-encode clean 320x200 JPEG thumbnail (never slice raw PNG base64!)
          const img = new Image();
          img.onload = () => {
            const c = document.createElement('canvas');
            c.width = 320;
            c.height = 200;
            const ctx = c.getContext('2d');
            if (ctx) {
              ctx.drawImage(img, 0, 0, c.width, c.height);
              const thumb = c.toDataURL('image/jpeg', 0.82);
              this.network.send({
                type: 'memory_photo_pin',
                dataUrl: thumb,
                caption: `NilfCon • ${snap.turkeyClockText}`,
              });
            }
          };
          img.src = dataUrl;
          this.recordPassport('memory_photo');
          store.showToast('Toplu Fotoğraf indirildi ve 3D Anı Panosuna asıldı!', 4000);
        }
      }
    }, 850);
  }

  public triggerMidnightRehearsal(): void {
    this.sound.unlock();
    if (this.network.isConnected()) {
      this.network.send({ type: 'midnight_rehearsal' });
    } else {
      this.isCelebrating = true;
      this.celebrationEndsAtMs = performance.now() + 18_000;
      this.fireworks.triggerMidnightShow(15);
      this.sound.playPartyHorn();
    }
  }

  public setHourOverride(hour: number | null): void {
    useGameStore.getState().setSolarState({ hourOverride: hour });
  }

  public setQualityPreset(preset: QualityPreset): void {
    this.engine.applyQuality(preset);
    useGameStore.getState().setQualityPreset(preset);
  }

  public setMasterVolume(vol: number): void {
    const s = useGameStore.getState();
    this.sound.setMasterVolume(vol);
    this.ytSync.setMasterVolume(vol, s.soundMuted || s.musicMuted);
    s.setMasterVolume(vol);
  }

  public setSoundMuted(muted: boolean): void {
    const s = useGameStore.getState();
    this.sound.setMuted(muted);
    this.ytSync.setMasterVolume(s.masterVolume, muted || s.musicMuted);
    s.setSoundMuted(muted);
  }

  public setMusicMuted(muted: boolean): void {
    const s = useGameStore.getState();
    this.sound.setMusicMuted(muted);
    this.ytSync.setMasterVolume(s.masterVolume, s.soundMuted || muted);
    s.setMusicMuted(muted);
  }

  private positionBehindDjDesk(): void {
    const anchor = this.djDeck.getDeckAnchor();
    // Stand cleanly BEHIND the DJ desk (-Z side) on the elevated stage deck (y = 1.1) facing +Z toward the crowd!
    this.playerPos.set(anchor.x, 1.1, anchor.z - 0.98);
    this.playerVel.set(0, 0, 0);
    this.playerRotY = 0;
    this.lookYaw = 0;
    this.sittingBenchId = null;
    this.isDjActiveLocal = true;
    this.animState = 'dj';
    this.localAvatar.setDjMode(true);
    this.localAvatar.setAnimation('dj');
    this.localAvatar.group.visible = true;
    this.localAvatar.group.position.copy(this.playerPos);
    this.localAvatar.group.rotation.y = this.playerRotY;
  }

  public open3DDjDeck(): void {
    this.sound.unlock();
    const store = useGameStore.getState();
    const alreadyMine = store.djState.activeDjId === store.playerId;
    if (!alreadyMine && this.activeTableKind !== 'dj_deck') {
      const check = this.canUseDjBooth(6.5);
      if (!check.ok) {
        if (check.reason) store.showToast(check.reason, 3600);
        return;
      }
    }
    store.setIsDjPanelOpen(false);
    if (this.activeTableKind && this.activeTableKind !== 'dj_deck') {
      this.leaveActiveMode();
    }
    if (document.pointerLockElement) document.exitPointerLock();
    this.positionBehindDjDesk();
    this.activeTableKind = 'dj_deck';
    store.setIn3DTableMode(true);
    if (!alreadyMine) {
      this.network.send({ type: 'dj_claim' });
    }
    for (const l of this.hudListeners) {
      l.onTableBarChange?.({
        kind: 'dj_deck',
        title: '3D DJ Masası — Plakları sürükle (Scratch), pad ve sliderlara tıkla!',
      });
    }
  }

  public openDjPanelUI(): void {
    this.sound.unlock();
    const store = useGameStore.getState();
    const alreadyMine = store.djState.activeDjId === store.playerId;
    if (!alreadyMine && this.activeTableKind !== 'dj_deck') {
      const check = this.canUseDjBooth(6.5);
      if (!check.ok) {
        if (check.reason) store.showToast(check.reason, 3600);
        return;
      }
    }
    if (document.pointerLockElement) document.exitPointerLock();
    // Stay behind the DJ desk & keep active DJ session — never kick the player off the desk!
    this.positionBehindDjDesk();
    this.activeTableKind = 'dj_deck';
    store.setIn3DTableMode(true);
    if (!alreadyMine) {
      this.network.send({ type: 'dj_claim' });
    }
    store.setIsDjPanelOpen(true);
  }

  public closeDjPanelKeepBooth(): void {
    const store = useGameStore.getState();
    store.setIsDjPanelOpen(false);
    if (this.activeTableKind === 'dj_deck') {
      for (const l of this.hudListeners) {
        l.onTableBarChange?.({
          kind: 'dj_deck',
          title: '3D DJ Masası — Plakları sürükle (Scratch), pad ve sliderlara tıkla!',
        });
      }
    }
  }

  public leaveDjBooth(): void {
    useGameStore.getState().setIsDjPanelOpen(false);
    if (this.activeTableKind === 'dj_deck') {
      this.leaveActiveMode();
    } else if (this.isDjActiveLocal) {
      this.network.send({ type: 'dj_release' });
      this.isDjActiveLocal = false;
      this.activeDance = null;
      this.animState = 'idle';
      this.localAvatar.setDjMode(false);
      this.localAvatar.setDanceStyle(null);
    }
  }

  public djClaim(): void {
    this.sound.unlock();
    const check = this.canUseDjBooth(6.5);
    if (!check.ok) {
      if (check.reason) useGameStore.getState().showToast(check.reason, 3600);
      return;
    }
    this.network.send({ type: 'dj_claim' });
  }

  public djRelease(): void {
    this.network.send({ type: 'dj_release' });
  }

  public djUpdate(patch: Partial<import('@nilfcon/shared').DJState>): void {
    this.sound.unlock();
    this.ensureDjOrWarn(() => {
      this.network.send({ type: 'dj_update', patch });
    });
  }

  public djTriggerPad(padIndex: number): void {
    this.sound.unlock();
    this.ensureDjOrWarn(() => {
      this.ytSync.duckTemporarily(padIndex === 14 ? 900 : padIndex === 6 || padIndex === 12 ? 680 : 320, 0.28);
      this.sound.triggerDjPad(padIndex);
      this.djStage.triggerPadPulse(padIndex);
      this.djDeck.triggerPadVisual(padIndex);
      this.network.send({ type: 'dj_pad', padIndex });
    });
  }

  public djTriggerScratch(): void {
    this.sound.unlock();
    this.ensureDjOrWarn(() => {
      this.ytSync.triggerScratch('wikki');
      this.sound.playVinylScratch('wikki', 1.25);
      this.djDeck.triggerScratchVisual('left');
      this.djDeck.triggerScratchVisual('right');
      this.djStage.triggerPadPulse(15);
      this.network.send({ type: 'dj_pad', padIndex: 15 });
    });
  }

  public getLocalPlayerPose(): { x: number; z: number; rotationY: number; lookYaw: number } {
    return {
      x: this.playerPos.x,
      z: this.playerPos.z,
      rotationY: this.playerRotY,
      lookYaw: this.lookYaw,
    };
  }

  public setMobileMove(input: MobileMoveInput): void {
    this.mobileMove = input;
  }

  public applyMobileLook(dx: number, dy: number): void {
    const owner = this.getInputOwner();
    if (owner !== 'world' && owner !== 'snowball') return;
    this.lookYaw -= dx * 0.0055;
    this.lookPitch = Math.max(-1.32, Math.min(1.12, this.lookPitch + dy * 0.0045));
  }

  private standUpFromSeat(): void {
    if (!this.sittingBenchId) return;
    const wasTribune = this.sittingBenchId.startsWith('gp_tribune_');
    this.sittingBenchId = null;
    if (wasTribune) {
      // Step cleanly onto the walkway right in front of the covered GP grandstand
      this.playerPos.set(this.playerPos.x, 0, 28.15);
      this.playerVel.set(0, 0, 0);
      this.grounded = true;
    }
  }

  public triggerJump(): void {
    const owner = this.getInputOwner();
    if (owner !== 'world' && owner !== 'snowball') return;
    if (this.sittingBenchId) {
      this.standUpFromSeat();
      return;
    }
    if (this.activeScooterId) {
      this.sound.playScooterBell();
      return;
    }
    if (this.grounded) {
      this.playerVel.y = 8.4;
      this.grounded = false;
    }
  }

  public sendGameAction(gameType: MiniGameType, tableId: string, payload: Record<string, unknown>): void {
    this.network.send({ type: 'game_action', gameType, tableId, payload });
  }

  private findBest3DAnchor(): string | null {
    this.engine.camera.getWorldDirection(this.tmpLookAt);
    const camDir = this.tmpLookAt;
    let bestId: string | null = null;
    let bestScore = Infinity;

    const currentRoom = this.getIndoorRoom(this.playerPos.x, this.playerPos.z);
    for (const a of this.currentAnchors) {
      if (this.sittingBenchId && a.id === this.sittingBenchId) continue;
      const isKahve = a.id.startsWith('kahve_') || a.id.startsWith('kahvehane_');
      const isArcade = a.id.startsWith('arcade_');
      if (currentRoom === 'kahvehane' && !isKahve) continue;
      if (currentRoom === 'arcade' && !isArcade) continue;
      if (currentRoom === null && (isKahve || isArcade)) continue;
      const dx = a.position.x - this.playerPos.x;
      const dz = a.position.z - this.playerPos.z;
      const dist = Math.hypot(dx, dz);
      const maxR = a.id.startsWith('kart_car_')
        ? 5.8
        : a.id.startsWith('gp_tribune_')
          ? 7.5
          : 4.8;
      if (dist > maxR) continue;
      // Favor anchor player is actually looking at
      const toX = dx / Math.max(0.01, dist);
      const toZ = dz / Math.max(0.01, dist);
      const dot = camDir.x * toX + camDir.z * toZ;
      const score = dist - dot * 1.4;
      if (score < bestScore) {
        bestScore = score;
        bestId = a.id;
      }
    }
    return bestId;
  }

  private dismountScooter(): void {
    if (!this.activeScooterId) return;
    if (this.activeScooterId !== 'inventory_scooter') {
      this.props.releaseScooter(this.activeScooterId, this.playerPos.clone(), this.playerRotY);
      this.rebuildWorldAnchors();
    }
    this.activeScooterId = null;
    this.localAvatar.setOnScooter(false);
    this.localAvatar.setScooterLed(false);
    this.sound.updateScooterHum(0, false);
    useGameStore.getState().showToast('Elektrikli scooterdan indin.');
  }

  public interact(): void {
    this.sound.unlock();
    if (this.activeTableKind) {
      this.leaveActiveMode();
      return;
    }
    if (this.sittingBenchId) {
      this.standUpFromSeat();
      return;
    }
    if (this.activeScooterId) {
      this.dismountScooter();
      return;
    }
    // Check nearby joinable Chain Halay leader first!
    const store = useGameStore.getState();
    const joinableHalay = this.chainHalay.getNearbyJoinableLeader(
      { x: this.playerPos.x, y: this.playerPos.y, z: this.playerPos.z },
      store.playerId ?? 'local',
      this.latestPlayersList
    );
    if (joinableHalay) {
      this.activeDance = 'halay';
      this.localAvatar.setDanceStyle('halay');
      this.network.send({ type: 'halay_join', leaderId: joinableHalay.leaderId });
      this.recordPassport('chain_halay');
      store.showToast(`${joinableHalay.leaderName} halay zincirine katıldın! 💃`, 2600);
      return;
    }
    const targetId = this.closestAnchorId ?? this.findBest3DAnchor();
    if (targetId) {
      this.interactByAnchorId(targetId);
      return;
    }
    if (this.activeScooterId) {
      this.props.releaseScooter(this.activeScooterId, this.playerPos.clone(), this.playerRotY);
      this.activeScooterId = null;
      this.localAvatar.setOnScooter(false);
      this.localAvatar.setScooterLed(false);
      this.sound.updateScooterHum(0, false);
      this.rebuildWorldAnchors();
    }
  }

  private interactByAnchorId(id: string): void {
    const store = useGameStore.getState();
    this.sound.unlock();

    // Prevent accidental instant re-entry right after exiting a Fairground booth, 3D table, or DJ desk!
    if (
      performance.now() < this.modeExitCooldownUntilMs &&
      (id.startsWith('fair_') || id.startsWith('kahve_') || id.startsWith('arcade_') || id === 'dj_deck')
    ) {
      return;
    }

    // Only exit Pointer Lock when entering a cursor-based 3D table/booth/DJ desk or modal!
    const needsCursor =
      id.startsWith('kahve_') ||
      id.startsWith('arcade_') ||
      id.startsWith('fair_') ||
      id === 'dj_deck' ||
      id === 'wish_lantern' ||
      id === 'scoreboard';
    if (needsCursor && document.pointerLockElement) {
      document.exitPointerLock();
    }

    if (id.startsWith('kart_car_')) {
      this.enter3DGame('gokart', true);
      return;
    }
    if (id.startsWith('kahve_')) {
      const rest = id.slice(6);
      const sep = rest.indexOf('_');
      const gType = rest.slice(0, sep) as 'okey' | 'tavla' | 'pisti' | 'batak';
      const tableId = rest.slice(sep + 1);
      this.enterKahvehaneTable(gType, tableId);
      return;
    }
    if (id.startsWith('arcade_')) {
      // Prevent entering Arcade tables through the exterior walls
      const ac = VENUES.arcade.center;
      if (Math.hypot(this.playerPos.x - ac.x, this.playerPos.z - ac.z) > 10.5) {
        store.showToast('Masayı kullanmak için Arcade salonunun içine gir!', 2600);
        return;
      }
      const rest = id.slice(7);
      const sep = rest.indexOf('_');
      const gType = rest.slice(0, sep) as 'airhockey' | 'foosball';
      const tableId = rest.slice(sep + 1);
      this.enterArcadeTable(gType, tableId);
      return;
    }
    if (id.startsWith('fair_')) {
      const booth = id.slice(5) as 'shooting' | 'ringtoss';
      this.enterFairgroundBooth(booth);
      return;
    }
    if (id === 'dj_deck') {
      this.open3DDjDeck();
      return;
    }
    if (id === 'venue_iceskating') {
      this.enter3DGame('iceskating', true);
      return;
    }
    if (id === 'venue_boxing') {
      this.enter3DGame('boxing', true);
      return;
    }
    if (id === 'venue_snowball') {
      this.enter3DGame('snowball', true);
      return;
    }
    if (id === 'wish_lantern') {
      for (const l of this.hudListeners) l.onWishLanternRequest?.();
      return;
    }
    if (id === 'raffle') {
      if (this.raffleJoinedLocal) {
        this.network.send({ type: 'raffle_draw' });
        this.raffleJoinedLocal = false;
        store.showToast('Yılbaşı çekilişi çekiliyor!');
      } else {
        this.network.send({ type: 'raffle_join' });
        this.raffleJoinedLocal = true;
        this.recordPassport('raffle_entry');
        store.showToast('Çekilişe katıldın! Tekrar basarsan çekilişi başlatır.');
      }
      return;
    }
    if (id === 'grand_tree') {
      this.fireworks.spawnSparkle({ x: this.playerPos.x, y: this.playerPos.y + 1.5, z: this.playerPos.z });
      this.sound.playSparkler();
      this.triggerTimedAnim('emote_cheer', 2.0);
      store.showToast('NilfCon 2027 Yılbaşı Ağacı parlıyor! ✨');
      return;
    }
    if (id.startsWith('gp_tribune_')) {
      const seat = this.venues.grandstandSeats.find((s) => s.id === id);
      if (seat) {
        this.playerPos.copy(seat.position);
        this.playerVel.set(0, 0, 0);
        this.playerRotY = seat.rotationY;
        this.lookYaw = seat.rotationY;
        this.sittingBenchId = id;
        this.animState = 'sit';
        this.grounded = true;
        this.localAvatar.group.position.copy(this.playerPos);
        this.localAvatar.group.rotation.y = this.playerRotY;
        this.localAvatar.setAnimation('sit');
        store.showToast(`${seat.label} — GP pistini izliyorsun! [W/A/S/D veya Space: Kalk]`);
      }
      return;
    }
    if (id.startsWith('kahvehane_spectator_stool_')) {
      const stool = this.venueProps.getAnchors().find((a) => a.id === id);
      if (stool) {
        // Sit cleanly ON TOP of the stool cushion (y = 0.56 matches cushion top 0.54 + sit bob!)
        this.playerPos.set(stool.position.x, 0.56, stool.position.z);
        this.playerVel.set(0, 0, 0);
        this.playerRotY = Math.atan2(-64 - stool.position.x, 0 - stool.position.z);
        this.sittingBenchId = id;
        this.animState = 'sit';
        this.grounded = true;
        this.localAvatar.group.position.copy(this.playerPos);
        this.localAvatar.group.rotation.y = this.playerRotY;
        this.localAvatar.setAnimation('sit');
        this.recordPassport('kahvehane_tea');
        store.showToast('Kahvehane taburesine oturdun.');
      }
      return;
    }
    if (id === 'memory_board') {
      this.triggerGroupPhoto();
      return;
    }
    if (id === 'scoreboard') {
      window.dispatchEvent(new CustomEvent('nilfcon:open-passport'));
      return;
    }
    if (id === 'new_year_bell') {
      this.newYearBell.triggerRingAnimation();
      this.network.send({ type: 'bell_ring' });
      return;
    }
    if (id.includes('gong')) {
      this.venueProps.hitGong();
      this.sound.playBoxingBell();
      this.recordPassport('boxing_gong');
      return;
    }
    if (id.includes('bag')) {
      this.venueProps.punchBag();
      this.sound.playPunchHit();
      return;
    }

    // Check plaza interactive props (scooter, bench, firepit, stall)
    const prop = this.props.getInteractables({
      x: this.playerPos.x,
      y: this.playerPos.y,
      z: this.playerPos.z,
    }).find((p) => p.id === id);
    if (!prop) return;

    if (prop.kind === 'scooter') {
      if (this.activeScooterId) {
        this.props.releaseScooter(this.activeScooterId, this.playerPos.clone(), this.playerRotY);
        this.activeScooterId = null;
        this.localAvatar.setOnScooter(false);
        this.localAvatar.setScooterLed(false);
        this.sound.updateScooterHum(0, false);
        this.rebuildWorldAnchors();
      } else if (this.props.mountScooter(prop.id)) {
        this.activeScooterId = prop.id;
        this.sittingBenchId = null;
        this.localAvatar.setOnScooter(true);
        this.localAvatar.setScooterLed(this.props.getScooterHasLed(prop.id));
        this.sound.playScooterBell();
        this.rebuildWorldAnchors();
        store.showToast('Elektrikli scootera bindin! [Space] zil · [E] in');
      }
      return;
    }
    if (prop.kind === 'bench') {
      const seat = this.props.getBenchSeat(prop.id);
      if (seat) {
        this.playerPos.set(seat.position.x, seat.position.y - 0.04, seat.position.z);
        this.playerRotY = seat.rotationY;
        this.sittingBenchId = prop.id;
        this.animState = 'sit';
        store.showToast('Banka oturdun.');
      }
      return;
    }
    if (prop.kind === 'firepit') {
      this.props.triggerFireWarmBurst(prop.id);
      const seat = this.props.getFirepitSeat(prop.id);
      if (seat) {
        this.playerPos.set(seat.position.x, seat.position.y - 0.04, seat.position.z);
        this.playerRotY = seat.rotationY;
        this.sittingBenchId = prop.id;
        this.animState = 'sit';
      } else {
        this.triggerTimedAnim('emote_cheer', 2.0);
      }
      this.frozenUntilMs = 0;
      this.localAvatar.setFrozen(false);
      this.sound.playSparkler();
      this.recordPassport('fire_jam');
      store.showToast('Ateş başına oturdun, için ısınıyor!');
      return;
    }
    if (prop.itemId) {
      store.addItem(prop.itemId, 3);
      this.sound.playCrunch();
      store.showToast(`Tezgahtan 3 adet ${getItemDef(prop.itemId)?.name ?? prop.label} aldın!`);
    }
  }

  public enterKahvehaneTable(gameType: 'okey' | 'tavla' | 'pisti' | 'batak', tableId: string): void {
    const store = useGameStore.getState();
    this.leaveActiveMode();
    this.sittingBenchId = null;
    this.activeTableKind = 'kahvehane';
    this.activeTableGameType = gameType;
    this.activeTableId = tableId;
    store.setIn3DTableMode(true);
    this.kahvehane3D.enterTable(gameType, tableId, store.playerId ?? 'local');
    const seat = this.kahvehane3D.getSeatTransform();
    if (seat) {
      this.playerPos.copy(seat.position);
      this.playerRotY = seat.rotationY;
      this.animState = 'sit';
      this.localAvatar.group.position.copy(this.playerPos);
      this.localAvatar.group.rotation.y = this.playerRotY;
      this.localAvatar.setAnimation('sit');
    }
    // Hide local avatar during focused 3D table camera so player's head/body never glitches into the camera!
    this.localAvatar.group.visible = false;
    if (document.pointerLockElement) document.exitPointerLock();
    this.network.send({ type: 'game_join', gameType, tableId });
    this.recordPassport('kahvehane_tea');
    for (const l of this.hudListeners) {
      l.onTableBarChange?.({
        kind: 'kahvehane',
        title: this.kahvehane3D.getStatusText() || gameType.toUpperCase(),
        gameType,
      });
    }
  }

  public enterArcadeTable(gameType: 'airhockey' | 'foosball', tableId: string): void {
    this.leaveActiveMode();
    this.activeTableKind = 'arcade';
    this.activeTableGameType = gameType;
    this.activeTableId = tableId;
    useGameStore.getState().setIn3DTableMode(true);
    this.arcade3D.enterTable(gameType, tableId);
    const seat = this.arcade3D.getSeatTransform();
    if (seat) {
      this.playerPos.copy(seat.position);
      this.playerRotY = seat.rotationY;
      this.localAvatar.group.position.copy(this.playerPos);
      this.localAvatar.group.rotation.y = this.playerRotY;
      this.localAvatar.setAnimation('idle');
    }
    // Hide local avatar during focused 3D Arcade camera so player's head never blocks the Air Hockey/Foosball table!
    this.localAvatar.group.visible = false;
    if (document.pointerLockElement) document.exitPointerLock();
    this.network.send({ type: 'game_join', gameType, tableId });
    for (const l of this.hudListeners) {
      l.onTableBarChange?.({
        kind: 'arcade',
        title: this.arcade3D.getStatusText() || gameType.toUpperCase(),
        gameType,
      });
    }
  }

  public enterFairgroundBooth(booth: 'shooting' | 'ringtoss'): void {
    this.leaveActiveMode();
    this.activeTableKind = 'fairground';
    this.activeFairgroundBooth = booth;
    const fairGameType = booth === 'shooting' ? 'shooting_gallery' : 'ring_toss';
    useGameStore.getState().setIn3DTableMode(true);
    this.localAvatar.group.visible = false;
    this.fairground3D.enterBooth(booth);
    for (const l of this.hudListeners) {
      l.onTableBarChange?.({
        kind: 'fairground',
        title: this.fairground3D.getStatusText() || (booth === 'shooting' ? '3D Hedef Atışı' : '3D Halka Atma'),
        gameType: fairGameType,
      });
    }
  }

  public leaveActiveMode(): void {
    if (this.activeTableKind === 'kahvehane') {
      this.kahvehane3D.leaveTable();
      if (this.activeTableGameType && this.activeTableId) {
        this.network.send({
          type: 'game_leave',
          gameType: this.activeTableGameType,
          tableId: this.activeTableId,
        });
      }
    } else if (this.activeTableKind === 'arcade') {
      this.arcade3D.leaveTable();
      if (this.activeTableGameType && this.activeTableId) {
        this.network.send({
          type: 'game_leave',
          gameType: this.activeTableGameType,
          tableId: this.activeTableId,
        });
      }
    } else if (this.activeTableKind === 'fairground') {
      this.fairground3D.leaveBooth();
      this.activeFairgroundBooth = null;
    } else if (this.activeTableKind === 'dj_deck') {
      this.network.send({ type: 'dj_release' });
      // Immediately clear DJ & dance animations so walking never stays stuck dancing!
      this.isDjActiveLocal = false;
      this.activeDance = null;
      this.animState = 'idle';
      this.localAvatar.setDjMode(false);
      this.localAvatar.setDanceStyle(null);
      useGameStore.getState().setIsDjPanelOpen(false);
      // Step player cleanly onto the front stage apron in front of the DJ desk so 3rd-person camera never clips behind the black LED backdrop wall!
      const anchor = this.djDeck.getDeckAnchor();
      this.playerPos.set(anchor.x, 1.1, anchor.z + 1.85);
      this.playerVel.set(0, 0, 0);
      this.playerRotY = 0;
      this.lookYaw = 0;
      this.lookPitch = 0.22;
      this.localAvatar.group.position.copy(this.playerPos);
      this.localAvatar.group.rotation.y = this.playerRotY;
      this.engine.camera.position.set(anchor.x, 3.2, anchor.z + 6.4);
      this.engine.camera.lookAt(anchor.x, 2.2, anchor.z + 1.2);
    }
    const hadTable = this.activeTableKind !== null;
    this.activeTableKind = null;
    this.activeTableGameType = null;
    this.activeTableId = null;
    this.closestAnchorId = null;
    if (hadTable) {
      this.modeExitCooldownUntilMs = performance.now() + 700;
      if (document.pointerLockElement) document.exitPointerLock();
    }
    const store = useGameStore.getState();
    store.setIn3DTableMode(false);
    this.localAvatar.group.visible = store.cameraMode !== 'handheld_pov' && store.cameraMode !== 'first_person';
    for (const l of this.hudListeners) l.onTableBarChange?.(null);
    this.leave3DGame(true);
  }

  public submitParkourSkyText(text: string): void {
    const clean = text.trim();
    if (!clean) return;
    this.network.send({ type: 'parkour_sky_write', text: clean });
  }

  public openVenue(venueId: VenueId): void {
    if (venueId === 'kahvehane') this.enterKahvehaneTable('okey', 'okey-1');
    else if (venueId === 'arcade') this.enterArcadeTable('airhockey', 'airhockey-1');
    else if (venueId === 'fairground') this.enterFairgroundBooth('shooting');
    else if (venueId === 'dj_stage') this.interactByAnchorId('dj_deck');
    else if (venueId === 'gokart' || venueId === 'iceskating' || venueId === 'boxing' || venueId === 'snowball') {
      this.enter3DGame(venueId, true);
    }
  }

  // ===== 3D Minigames (GoKart, IceSkating, Boxing, Snowball) =====
  public setGoKartTouchInput(patch: Partial<GoKartTouchInput>): void { this.goKart?.setTouchInput(patch); }
  public respawnGoKart(): void { this.goKart?.respawnOnTrack(); }
  public setIceTouchSteer(steer: number): void { this.iceSkating?.setTouchInput({ steer }); }
  public setIceTouchThrottle(throttle: number): void { this.iceSkating?.setTouchInput({ throttle }); }
  public setIceTouchCarve(carve: boolean): void { this.iceSkating?.setTouchInput({ carve }); }
  public triggerIcePush(): void { this.iceSkating?.triggerPush(); }
  public setIceSpinHeld(held: boolean): void { this.iceSkating?.setSpinHeld(held); }
  public selectIceMode(mode: IceSkatingMode): void { this.sendGameAction('iceskating', 'iceskating-1', { type: 'set_mode', mode }); }
  public startSnowballCharge(): void { this.snowball?.startCharge(); }
  public releaseSnowballCharge(): void { this.snowball?.releaseCharge(); }
  public cancelSnowballCharge(): void { this.snowball?.cancelCharge(); }

  public enter3DGame(game: Exclude<Active3DGame, null>, sendJoin = true): void {
    const store = useGameStore.getState();
    if (store.active3DGame && store.active3DGame !== game) {
      this.leave3DGame(true);
    }
    this.sittingBenchId = null;
    if (this.activeScooterId) {
      this.props.releaseScooter(this.activeScooterId, this.playerPos.clone(), this.playerRotY);
      this.activeScooterId = null;
      this.localAvatar.setOnScooter(false);
      this.localAvatar.setScooterLed(false);
      this.sound.updateScooterHum(0, false);
      this.rebuildWorldAnchors();
    }

    if (game === 'gokart') {
      if (!this.goKart) {
        this.goKartGridPlaced = false;
        this.goKart = new GoKartController({
          scene: this.engine.scene,
          bindKeyboard: true,
          callbacks: {
            onCheckpoint: (checkpointIndex, x, z) => {
              this.sendGameAction('gokart', 'gokart-1', { type: 'checkpoint', checkpointIndex, x, z });
              this.sound.playCountdownTick();
            },
            onTelemetry: (sample) => {
              this.sendGameAction('gokart', 'gokart-1', { type: 'telemetry', ...sample });
            },
            onBarrierHit: () => this.sound.playCrunch(),
          },
        });
      }
      this.goKart.attachInput();
      this.localAvatar.group.visible = false;
      store.setActive3DGame('gokart');
      this.recordPassport('gokart');
      if (sendJoin) this.network.send({ type: 'game_join', gameType: 'gokart', tableId: 'gokart-1' });
      return;
    }

    if (game === 'iceskating') {
      if (!this.iceSkating) {
        this.iceSkating = new IceSkatingController({
          scene: this.engine.scene,
          targetObject: this.localAvatar.group,
          initialPosition: { x: VENUES.iceskating.center.x, y: 0.12, z: VENUES.iceskating.center.z + 6 },
          onTelemetry: (p) => this.sendGameAction('iceskating', 'iceskating-1', { type: 'telemetry', ...p }),
          onTrickLanded: (ev) => {
            this.sound.playTargetDing();
            this.sendGameAction('iceskating', 'iceskating-1', { type: 'trick_landed', ...ev });
          },
          onTrickBail: () => this.sendGameAction('iceskating', 'iceskating-1', { type: 'trick_bail' }),
          onGateCrossed: (_i, x, z) => {
            this.sound.playCountdownTick();
            this.sendGameAction('iceskating', 'iceskating-1', { type: 'gate_check', x, z });
          },
        });
      }
      this.iceSkating.attachKeyboard();
      store.setActive3DGame('iceskating');
      this.recordPassport('iceskating');
      if (sendJoin) this.network.send({ type: 'game_join', gameType: 'iceskating', tableId: 'iceskating-1' });
      return;
    }

    if (game === 'boxing') {
      if (!this.boxing) {
        this.boxing = new BoxingController({
          scene: this.engine.scene,
          soundEngine: this.sound,
          network: this.network,
          tableId: 'boxing-1',
          myPlayerId: store.playerId,
          heavyBagPosition: this.venues.heavyBagPosition,
        });
      }
      if (sendJoin) this.boxing.joinRing();
      store.setActive3DGame('boxing');
      for (const l of this.hudListeners) l.onBoxingController?.(this.boxing);
      return;
    }

    if (game === 'snowball') {
      if (!this.snowball) {
        this.snowball = new SnowballController(this.engine.scene, {
          onThrow: (p) => this.sendGameAction('snowball', 'snowball_main', { type: 'throw', ...p }),
          onTargetHit: (targetId) => this.sendGameAction('snowball', 'snowball_main', { type: 'target_hit', targetId }),
          onSplatSound: () => this.sound.playSnowballSplat(),
          onTargetSound: () => this.sound.playTargetDing(),
        });
      }
      this.playerPos.set(VENUES.snowball.center.x, 0, VENUES.snowball.center.z + 10);
      this.snowballEnteredAtMs = performance.now();
      this.cameraStudio.setCamcorderEquipped(false);
      store.setActive3DGame('snowball');
      if (sendJoin) this.network.send({ type: 'game_join', gameType: 'snowball', tableId: 'snowball_main' });
    }
  }

  public leave3DGame(sendLeave = true): void {
    const store = useGameStore.getState();
    const active = store.active3DGame;
    if (!active) return;

    if (active === 'gokart' && this.goKart) {
      this.goKart.detachInput();
      this.goKart.dispose();
      this.goKart = null;
      this.goKartGridPlaced = false;
      this.localAvatar.group.visible = store.cameraMode !== 'handheld_pov';
      this.playerPos.set(VENUES.gokart.center.x + 28, 0, VENUES.gokart.center.z);
      if (sendLeave) this.network.send({ type: 'game_leave', gameType: 'gokart', tableId: 'gokart-1' });
    } else if (active === 'iceskating' && this.iceSkating) {
      this.iceSkating.detachKeyboard();
      this.iceSkating.dispose();
      this.iceSkating = null;
      this.playerPos.set(VENUES.iceskating.center.x - 19, 0, VENUES.iceskating.center.z);
      if (sendLeave) this.network.send({ type: 'game_leave', gameType: 'iceskating', tableId: 'iceskating-1' });
    } else if (active === 'boxing' && this.boxing) {
      if (sendLeave) this.boxing.leaveRing();
      this.boxing.stopBagTraining();
      this.boxing.dispose();
      this.boxing = null;
      for (const l of this.hudListeners) l.onBoxingController?.(null);
      this.playerPos.set(VENUES.boxing.center.x + 8, 0, VENUES.boxing.center.z + 8);
    } else if (active === 'snowball' && this.snowball) {
      this.snowball.dispose();
      this.snowball = null;
      if (sendLeave) this.network.send({ type: 'game_leave', gameType: 'snowball', tableId: 'snowball_main' });
    }
    this.playerVel.set(0, 0, 0);
    store.setActive3DGame(null);
    // Restore camera studio mode & camcorder visibility cleanly after exiting 3D game
    const equippedAfter =
      store.activeHotbarSlot !== null ? (store.hotbar[store.activeHotbarSlot] ?? null) : null;
    this.cameraStudio.setCamcorderEquipped(equippedAfter === 'el_kamerasi');
    this.cameraStudio.setMode(store.cameraMode);
    this.localAvatar.group.visible = store.cameraMode !== 'handheld_pov' && store.cameraMode !== 'first_person';
  }

  private handleIncoming3DGameState(gameType: MiniGameType, state: Record<string, unknown>): void {
    const store = useGameStore.getState();
    if (gameType === 'gokart' && this.goKart) {
      const st = state as unknown as GoKartServerStateView & {
        players: Array<GoKartRemoteRacer & { lap?: number; nextCheckpoint?: number }>;
      };
      this.goKart.setMode(st.mode ?? 'pvp');
      this.goKart.setPhase(st.phase);
      if ((!this.goKartGridPlaced || st.phase === 'countdown') && typeof st.mySeatIndex === 'number') {
        this.goKart.placeOnGrid(st.mySeatIndex);
        this.goKartGridPlaced = true;
      }
      const me = st.players?.find((p) => p.playerId === store.playerId);
      if (me && typeof me.lap === 'number' && typeof me.nextCheckpoint === 'number') {
        this.goKart.syncServerProgress(me.lap, me.nextCheckpoint);
      }
      if (Array.isArray(st.players)) this.goKart.syncRemoteRacers(st.players, store.playerId);
    } else if (gameType === 'iceskating' && this.iceSkating) {
      const st = state as unknown as IceSkatingServerView & {
        gates?: SlalomGateDef[];
        self?: { nextGateIndex?: number; gatesPassed?: number; finished?: boolean };
      };
      if (st.mode !== 'free' && Array.isArray(st.gates) && st.gates.length > 0) {
        this.iceSkating.setActiveGates(
          st.gates,
          st.self?.nextGateIndex ?? 0,
          st.phase === 'racing' || (st.mode === 'time_trial' && !st.self?.finished),
          st.self?.gatesPassed ?? 0
        );
      } else {
        this.iceSkating.clearGates();
      }
    } else if (gameType === 'snowball' && this.snowball) {
      const st = state as unknown as SnowballServerState;
      this.snowball.syncServerState(st);
      if (typeof st.myFrozenUntilMs === 'number') {
        const isFrozenNow = st.myFrozenUntilMs > this.network.getServerNowMs();
        this.frozenUntilMs = isFrozenNow ? st.myFrozenUntilMs : 0;
        this.localAvatar.setFrozen(isFrozenNow);
      }
    }
  }

  // ===== Input Isolation & Pointer Lock =====

  private getNDC(e: PointerEvent): { x: number; y: number } {
    const rect = this.engine.getCanvas().getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1,
      y: -((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1,
    };
  }

  private safeRequestPointerLock(): void {
    const canvas = this.engine.getCanvas();
    if (!canvas || !canvas.isConnected || !document.hasFocus()) return;
    if (document.pointerLockElement === canvas) return;
    try {
      const res = canvas.requestPointerLock?.() as unknown as Promise<void> | undefined;
      if (res && typeof res.catch === 'function') {
        res.catch(() => {
          // Ignore transient WrongDocumentError / user-cancel pointer lock rejections
        });
      }
    } catch {
      // Ignore pointer lock rejection in headless / unfocused states
    }
  }

  private getIndoorRoom(x: number, z: number): 'kahvehane' | 'arcade' | null {
    if (x >= -71.2 && x <= -56.8 && z >= -9.2 && z <= 9.2) return 'kahvehane';
    if (x >= -9.2 && x <= 9.2 && z >= 60.8 && z <= 75.2) return 'arcade';
    return null;
  }

  private isTypingTarget(el: EventTarget | null): boolean {
    if (!(el instanceof HTMLElement)) return false;
    const tag = el.tagName.toLowerCase();
    return tag === 'input' || tag === 'textarea' || el.isContentEditable;
  }

  private handleKeyDown(e: KeyboardEvent): void {
    if (this.isTypingTarget(e.target)) return;
    const code = e.code;
    this.keys.add(code);

    const store = useGameStore.getState();
    if (!store.isAuthenticated) return;

    if (code === 'Escape') {
      if (document.activeElement instanceof HTMLButtonElement) {
        document.activeElement.blur();
      }
      if (store.isDjPanelOpen) {
        this.leaveDjBooth();
      } else if (this.activeTableKind) {
        this.leaveActiveMode();
      } else if (
        store.inventoryOpen ||
        store.avatarModalOpen ||
        store.settingsOpen ||
        store.directorOpen ||
        store.mapOpen ||
        store.activeGameModal !== null
      ) {
        store.closeAllOverlays();
      } else if (store.active3DGame !== null) {
        this.leave3DGame(true);
      } else if (this.sittingBenchId) {
        this.standUpFromSeat();
      } else if (this.activeScooterId) {
        this.dismountScooter();
      }
      return;
    }

    const owner = this.getInputOwner();
    if (owner === 'table_game' && this.activeTableKind === 'arcade' && code === 'Space') {
      e.preventDefault();
      this.arcade3D.handleSpinKick();
      return;
    }
    if (owner !== 'world' && owner !== 'snowball') return;

    if (owner === 'snowball' && code === 'KeyF' && !e.repeat) {
      this.snowball?.startCharge();
      return;
    }

    if (code === 'KeyE') {
      this.interact();
    } else if (code === 'Space') {
      e.preventDefault();
      this.triggerJump();
    } else if (code === 'Digit0') {
      this.unequipItem();
    } else if (code.startsWith('Digit')) {
      const n = Number(code.slice(5));
      if (n >= 1 && n <= 6) {
        const idx = n - 1;
        const prevSlot = store.activeHotbarSlot;
        store.setActiveHotbarSlot(idx);
        const itemId = store.hotbar[idx] ?? null;
        // Switching away from handheld camera restores third_person automatically
        if (
          prevSlot !== idx &&
          itemId !== 'el_kamerasi' &&
          (store.cameraMode === 'handheld_pov' || store.cameraMode === 'handheld_vlog')
        ) {
          this.setCameraMode('third_person');
        }
        // Only equip mesh on hotbar switch; press again or click to actually consume/trigger
        this.localAvatar.setEquippedItem(itemId);
        if (prevSlot === idx && itemId) {
          this.useItem(itemId);
        }
      }
    } else if (code === 'KeyM' && !e.repeat) {
      const next = !store.mapOpen;
      if (next && document.pointerLockElement) document.exitPointerLock();
      store.setMapOpen(next);
    } else if (code === 'KeyI') {
      store.setInventoryOpen(!store.inventoryOpen);
    } else if (code === 'KeyC') {
      store.setDirectorOpen(!store.directorOpen);
    } else if (code === 'KeyP') {
      this.triggerGroupPhoto();
    } else if (code === 'KeyV' && !e.repeat) {
      const next: CameraMode = store.cameraMode === 'first_person' ? 'third_person' : 'first_person';
      this.setCameraMode(next);
      store.showToast(next === 'first_person' ? 'Birinci Şahıs (FPS) Kamera' : 'Üçüncü Şahıs Kamera');
    } else if (code === 'KeyB' && !e.repeat) {
      if (document.pointerLockElement) document.exitPointerLock();
      window.dispatchEvent(new CustomEvent('nilfcon:open-emotes'));
    } else if (code === 'KeyU') {
      this.isPeeing = true;
    }
  }

  private handleKeyUp(e: KeyboardEvent): void {
    this.keys.delete(e.code);
    if (e.code === 'KeyU') {
      this.isPeeing = false;
    }
    if (e.code === 'KeyF' && useGameStore.getState().active3DGame === 'snowball') {
      this.snowball?.releaseCharge();
    }
  }

  private handlePointerDown(e: PointerEvent): void {
    const store = useGameStore.getState();
    if (!store.isAuthenticated) return;
    this.sound.unlock();
    const ndc = this.getNDC(e);
    const owner = this.getInputOwner();

    // Direct 3D table / booth / DJ deck raycast interaction!
    if (owner === 'table_game') {
      if (this.activeTableKind === 'kahvehane') {
        this.kahvehane3D.handlePointerDown(ndc.x, ndc.y, this.engine.camera);
      } else if (this.activeTableKind === 'arcade') {
        this.arcade3D.handlePointerDown(ndc.x, ndc.y, this.engine.camera);
      }
      return;
    }
    if (owner === 'fairground') {
      this.fairground3D.handlePointerDown(ndc.x, ndc.y, this.engine.camera);
      return;
    }
    if (owner === 'dj_deck') {
      this.djDeck.handlePointerDown(ndc.x, ndc.y, this.engine.camera);
      return;
    }

    // Go-Kart mode: allow Pointer Lock on canvas click so mouse stays locked inside driving view
    if (owner === 'gokart' && e.button === 0) {
      if (e.pointerType === 'mouse' && !detectIsMobile() && document.pointerLockElement !== this.engine.getCanvas()) {
        this.safeRequestPointerLock();
      }
      return;
    }

    // First-person handheld camcorder: hold Right-Click to zoom in & view live viewfinder
    if (owner === 'world' && e.button === 2 && store.cameraMode === 'first_person') {
      this.cameraStudio.setFirstPersonZoom(true);
      return;
    }

    // FPS Snowball Arena: Left-Click charges & releases snowball (no button needed!)
    if (owner === 'snowball' && e.button === 0) {
      if (this.network.getServerNowMs() < this.frozenUntilMs) return;
      if (!detectIsMobile() && document.pointerLockElement !== this.engine.getCanvas()) {
        this.safeRequestPointerLock();
      }
      this.snowball?.startCharge();
      return;
    }

    // Left-click in world mode: direct DJ deck click OR lock mouse (never auto-re-enter fairground/tables on world click!)
    if (owner === 'world' && e.button === 0) {
      // Blur any focused chat/text input so WASD never stays trapped after clicking back onto the 3D scene
      const activeEl = document.activeElement;
      if (activeEl instanceof HTMLInputElement || activeEl instanceof HTMLTextAreaElement) {
        activeEl.blur();
      }
      if (performance.now() >= this.modeExitCooldownUntilMs && this.djDeck.handlePointerDown(ndc.x, ndc.y, this.engine.camera)) {
        return;
      }
      const targetId = this.closestAnchorId ?? this.findBest3DAnchor();
      const isFocusModeAnchor =
        Boolean(targetId) &&
        (targetId!.startsWith('fair_') || targetId!.startsWith('kahve_') || targetId!.startsWith('arcade_') || targetId === 'dj_deck');
      if (
        this.pointerLocked &&
        targetId &&
        !isFocusModeAnchor &&
        performance.now() >= this.modeExitCooldownUntilMs
      ) {
        this.interactByAnchorId(targetId);
        return;
      }
      if (e.pointerType === 'mouse' && !detectIsMobile() && document.pointerLockElement !== this.engine.getCanvas()) {
        this.safeRequestPointerLock();
      }
    }

    this.isPointerDragging = true;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
  }

  private handlePointerMove(e: PointerEvent): void {
    const owner = this.getInputOwner();
    if (owner === 'table_game') {
      const rect = this.engine.getCanvas().getBoundingClientRect();
      const nx = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
      const ny = -((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
      if (this.activeTableKind === 'kahvehane') this.kahvehane3D.handlePointerMove(nx, ny, this.engine.camera);
      if (this.activeTableKind === 'arcade') this.arcade3D.handlePointerMove(nx, ny, this.engine.camera);
      return;
    }
    if (owner === 'fairground') {
      const rect = this.engine.getCanvas().getBoundingClientRect();
      const nx = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
      const ny = -((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
      this.fairground3D.handlePointerMove(nx, ny, this.engine.camera);
      return;
    }
    if (owner === 'dj_deck') {
      const rect = this.engine.getCanvas().getBoundingClientRect();
      const nx = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
      const ny = -((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
      this.djDeck.handlePointerMove(nx, ny, this.engine.camera);
      return;
    }

    if (this.pointerLocked) {
      this.lookYaw -= e.movementX * 0.0028;
      this.lookPitch = Math.max(-1.32, Math.min(1.12, this.lookPitch + e.movementY * 0.0024));
      return;
    }
    if (!this.isPointerDragging) return;
    const dx = e.clientX - this.lastPointerX;
    const dy = e.clientY - this.lastPointerY;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
    this.lookYaw -= dx * 0.0052;
    this.lookPitch = Math.max(-1.32, Math.min(1.12, this.lookPitch + dy * 0.0044));
  }

  private handlePointerUp(e?: PointerEvent): void {
    this.isPointerDragging = false;
    const rect = this.engine.getCanvas().getBoundingClientRect();
    const cx = e ? e.clientX : this.lastPointerX;
    const cy = e ? e.clientY : this.lastPointerY;
    const nx = ((cx - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    const ny = -((cy - rect.top) / Math.max(1, rect.height)) * 2 + 1;
    this.kahvehane3D.handlePointerUp(nx, ny, this.engine.camera);
    this.fairground3D.handlePointerUp(nx, ny, this.engine.camera);
    this.djDeck.handlePointerUp();
    if (!e || e.button === 2) {
      this.cameraStudio.setFirstPersonZoom(false);
    }
    if (this.getInputOwner() === 'snowball' && (!e || e.button === 0)) {
      this.snowball?.releaseCharge();
    }
  }

  private handleWheel(e: WheelEvent): void {
    if (this.getInputOwner() !== 'world') return;
    this.orbitDistance = Math.max(3.4, Math.min(16, this.orbitDistance + e.deltaY * 0.006));
  }

  private handleResize(): void {
    this.engine.resize();
    const rect = this.engine.getCanvas().getBoundingClientRect();
    this.viewportW = rect.width || window.innerWidth;
    this.viewportH = rect.height || window.innerHeight;
    this.lobbyBackdropRendered = false;
    useGameStore.getState().setIsMobile(detectIsMobile());
  }

  // ===== Main Animation Loop =====

  private tick = (nowPerf: number): void => {
    if (this.disposed) return;
    this.rafId = window.requestAnimationFrame(this.tick);

    const dt = Math.min(0.05, Math.max(0.001, (nowPerf - this.lastFrameMs) / 1000));
    this.lastFrameMs = nowPerf;
    this.elapsedTime += dt;

    const store = useGameStore.getState();
    const serverNowMs = this.network.getServerNowMs();

    // While on the login lobby screen, render a single crisp static backdrop frame and stay idle
    // so the LandingLobby 3D Avatar Studio has 100% of GPU/CPU with zero dual-WebGL lag!
    if (!store.isAuthenticated) {
      this.labels.setVisible(false);
      if (!this.lobbyBackdropRendered) {
        this.lobbyBackdropRendered = true;
        const solar = this.sky.update(serverNowMs, dt, store.solarState.hourOverride, {
          x: this.playerPos.x,
          z: this.playerPos.z,
        });
        this.terrain.update(this.elapsedTime, solar.nightFactor);
        this.tower.update(dt, serverNowMs, solar.nightFactor, false);
        this.engine.camera.position.set(18, 15.5, 42);
        this.engine.camera.lookAt(0, 5.2, -16);
        this.engine.renderer.shadowMap.needsUpdate = true;
        this.engine.render(dt);
      }
      return;
    }
    this.lobbyBackdropRendered = false;

    // Update sky with player-following shadows (every-frame smooth shadow pass, zero periodic 120ms spike!)
    const solar = this.sky.update(serverNowMs, dt, store.solarState.hourOverride, {
      x: this.playerPos.x,
      z: this.playerPos.z,
    });

    // Update fixed 8-light PointLight pool (~6 Hz) without ever changing NUM_POINT_LIGHTS (zero shader stutter!)
    this.lightCullTimer += dt;
    if (this.lightCullTimer >= 0.16 && this.pooledPointLights.length > 0) {
      this.lightCullTimer = 0;
      const px = this.playerPos.x;
      const pz = this.playerPos.z;
      const ranked: { idx: number; d2: number }[] = [];
      for (let i = 0; i < this.staticLightSources.length; i++) {
        const src = this.staticLightSources[i];
        const dx = src.worldPos.x - px;
        const dz = src.worldPos.z - pz;
        const d2 = dx * dx + dz * dz;
        if (d2 <= src.maxRangeSq) {
          ranked.push({ idx: i, d2 });
        }
      }
      if (ranked.length > this.pooledPointLights.length) {
        ranked.sort((a, b) => a.d2 - b.d2);
      }
      for (let i = 0; i < this.pooledPointLights.length; i++) {
        const pl = this.pooledPointLights[i];
        if (i < ranked.length) {
          const src = this.staticLightSources[ranked[i].idx];
          pl.position.copy(src.worldPos);
          pl.color.copy(src.color);
          pl.intensity = src.intensity;
          pl.distance = src.distance;
          pl.decay = src.decay;
        } else {
          pl.intensity = 0;
        }
      }
    }

    if (this.isCelebrating && nowPerf > this.celebrationEndsAtMs) this.isCelebrating = false;

    this.terrain.update(this.elapsedTime, solar.nightFactor);
    this.tower.update(dt, serverNowMs, solar.nightFactor, this.isCelebrating || store.isNewYear);

    const djDist = this.playerPos.distanceTo(this.djStagePos);
    this.sound.setDjListenerDistance(djDist);
    this.ytSync.setListenerDistance(djDist);

    let eqBands: number[];
    if (store.djState.mode === 'youtube' && store.djState.isPlaying) {
      const energy = this.ytSync.getEnergyEstimate();
      for (let i = 0; i < 16; i++) {
        this.eqBandsBuf[i] = Math.min(1, Math.max(0.1, energy * (0.6 + 0.4 * Math.sin(this.elapsedTime * 6 + i))));
      }
      eqBands = this.eqBandsBuf;
    } else {
      eqBands = this.sound.getFrequencyBands(16);
    }

    // Skip distant decorative world ticks during high-speed GoKart racing for rock-solid frame pacing!
    const isHighSpeedRacing = store.active3DGame === 'gokart';
    this.venues.update(dt, this.elapsedTime, solar.nightFactor, eqBands, store.djState.strobeActive);
    this.djStage.update(dt, this.elapsedTime, store.djState);
    this.djDeck.update(dt, this.elapsedTime, store.djState);
    this.itemEffects.update(dt);
    this.fireworks.update(dt, this.elapsedTime, this.engine.camera.position);

    if (!isHighSpeedRacing) {
      this.pond.update(dt, this.elapsedTime, solar);
      this.birds.update(dt, this.elapsedTime, { x: this.playerPos.x, y: this.playerPos.y, z: this.playerPos.z }, solar.nightFactor);
      this.props.update(dt, this.elapsedTime, solar.nightFactor);
      const allPlayers = this.latestPlayersList;
      this.wishLanterns.update(dt, this.elapsedTime);
      this.chainHalay.update(dt, this.elapsedTime, store.djState.bpm, allPlayers);
      this.raffle.update(dt, this.elapsedTime);
      this.memoryBoard.update(dt, this.elapsedTime);
      this.venueProps.update(dt, this.elapsedTime);
      this.scoreboards.update(dt, this.elapsedTime);
      this.newYearBell.update(dt, this.elapsedTime);
      this.peeStream.update(dt, getTerrainHeight);
    }
    // Theme acoustic jam pauses when Theme Music is muted, All Music is muted, or whenever DJ plays!
    const playThemeMusic = !store.themeMusicMuted && !store.musicMuted && !store.soundMuted && !store.djState.isPlaying;
    this.fireJam.update(dt, serverNowMs, playThemeMusic ? 1 : 0, this.sound);

    // Hold-to-pee stream emission + network broadcast
    if (this.isPeeing && store.isAuthenticated && this.getInputOwner() === 'world') {
      this.peeEmitTimer += dt;
      if (this.peeEmitTimer >= 0.045) {
        this.peeEmitTimer = 0;
        const fwd = { x: Math.sin(this.playerRotY), y: 0, z: Math.cos(this.playerRotY) };
        const origin = { x: this.playerPos.x, y: this.playerPos.y, z: this.playerPos.z };
        this.peeStream.emit(origin, fwd);
      }
      this.peeNetTimer += dt;
      if (this.peeNetTimer >= 0.14) {
        this.peeNetTimer = 0;
        this.network.send({
          type: 'item_effect',
          itemId: 'pee',
          action: 'pee_stream',
          position: { x: this.playerPos.x, y: this.playerPos.y, z: this.playerPos.z },
          direction: { x: Math.sin(this.playerRotY), y: 0, z: Math.cos(this.playerRotY) },
        });
      }
    }

    // Active Chaos Mode confetti storm
    if (this.chaosState.active && this.chaosState.mode === 'confetti_storm') {
      this.chaosConfettiTimer += dt;
      if (this.chaosConfettiTimer >= 0.85) {
        this.chaosConfettiTimer = 0;
        this.fireworks.spawnConfetti({
          x: this.playerPos.x + (Math.random() - 0.5) * 14,
          y: this.playerPos.y + 4.5,
          z: this.playerPos.z + (Math.random() - 0.5) * 14,
        });
      }
    }

    // Active 3D table game cameras vs free movement
    if (this.activeTableKind === 'kahvehane') {
      this.localAvatar.group.visible = false;
      this.kahvehane3D.update(dt, this.engine.camera);
      this.labels.setVisible(false);
    } else if (this.activeTableKind === 'arcade') {
      this.localAvatar.group.visible = false;
      this.arcade3D.update(dt, this.engine.camera);
      this.labels.setVisible(false);
    } else if (this.activeTableKind === 'fairground') {
      this.localAvatar.group.visible = false;
      this.fairground3D.update(dt, this.engine.camera);
      this.labels.setVisible(false);
    } else if (this.activeTableKind === 'dj_deck') {
      // Keep local avatar visibly DJing BEHIND the 3D DJ desk while framing the entire desk in front of the camera!
      this.localAvatar.group.visible = true;
      this.localAvatar.setAnimation('dj');
      this.localAvatar.update(dt, nowPerf * 0.001, 0);
      this.localNametag.update(dt);
      const anchor = this.djDeck.getDeckAnchor();
      this.tmpCamPos.set(anchor.x, anchor.y + 1.55, anchor.z + 2.85);
      this.tmpLookAt.set(anchor.x, anchor.y - 0.15, anchor.z - 0.05);
      const camAlpha = 1 - Math.exp(-10 * dt);
      this.engine.camera.position.lerp(this.tmpCamPos, camAlpha);
      this.engine.camera.lookAt(this.tmpLookAt);
      this.labels.setVisible(false);
    } else {
      // Regular world / 3D minigames
      const active3D = store.active3DGame;
      this.minigameHudTimer += dt;
      // Throttle GoKart HUD React pushes to ~8Hz (0.12s) so high-speed driving never triggers React render hitches!
      const hudInterval = active3D === 'gokart' ? 0.12 : 0.06;
      const emitHud = this.minigameHudTimer >= hudInterval;
      if (emitHud) this.minigameHudTimer = 0;

      if (active3D === 'gokart' && this.goKart) {
        this.goKart.update(dt, serverNowMs);
        const gkSnap = this.goKart.getHudSnapshot();
        this.playerPos.copy(gkSnap.position);
        this.playerRotY = gkSnap.rotationY;
        this.animState = 'kart';
        this.localAvatar.group.visible = false;
        if (emitHud) for (const l of this.hudListeners) l.onGoKartHud?.(gkSnap);
      } else if (active3D === 'iceskating' && this.iceSkating) {
        const iceSnap = this.iceSkating.update(dt);
        const tel = this.iceSkating.getTelemetry();
        this.playerPos.set(tel.x, tel.y, tel.z);
        this.playerRotY = tel.rotY;
        this.animState = 'skate';
        this.localAvatar.group.visible = store.cameraMode !== 'handheld_pov';
        this.localAvatar.setAnimation('skate');
        this.localAvatar.update(dt, nowPerf * 0.001, tel.speed);
        this.localNametag.update(dt);
        if (emitHud) for (const l of this.hudListeners) l.onIceHud?.(iceSnap);
      } else if (active3D === 'boxing' && this.boxing) {
        this.boxing.update(dt, this.engine.camera);
        const ft = this.boxing.getLocalFighterWorldTransform();
        if (ft) {
          this.playerPos.set(ft.x, ft.y, ft.z);
          this.playerRotY = ft.rotationY;
        }
        this.animState = 'boxing';
        this.localAvatar.group.visible = store.cameraMode !== 'handheld_pov';
        this.localAvatar.group.position.copy(this.playerPos);
        this.localAvatar.group.rotation.y = this.playerRotY;
        this.localAvatar.setAnimation('boxing');
        this.localAvatar.update(dt, nowPerf * 0.001, 0);
        this.localNametag.update(dt);
      } else {
        const isFP = store.cameraMode === 'first_person' || store.cameraMode === 'handheld_pov' || active3D === 'snowball';
        this.localAvatar.group.visible = !isFP;
        this.updateLocalPlayer(dt, nowPerf, serverNowMs);
        if (active3D === 'snowball' && this.snowball) {
          // Automatically end the Snowball match when the player walks outside the Snowball Arena!
          const sbDist = Math.hypot(
            this.playerPos.x - VENUES.snowball.center.x,
            this.playerPos.z - VENUES.snowball.center.z
          );
          if (nowPerf - this.snowballEnteredAtMs > 650 && sbDist > VENUES.snowball.radius + 2.5) {
            this.leave3DGame(true);
            store.showToast('Kartopu arenasından çıktın — kartopu savaşı sona erdi!', 2800);
          } else {
            this.snowball.update(
              dt,
              serverNowMs,
              { x: this.playerPos.x, y: this.playerPos.y, z: this.playerPos.z },
              this.lookYaw,
              Math.max(-0.85, Math.min(1.05, 0.12 - this.lookPitch * 0.85)),
              this.engine.camera
            );
            if (emitHud) {
              const sbSnap = this.snowball.getHudSnapshot();
              for (const l of this.hudListeners) l.onSnowballHud?.(sbSnap);
            }
          }
        }
      }

      // Camera positioning (Snowball forces FPS view automatically!)
      const camMode = active3D === 'snowball' ? 'first_person' : store.cameraMode;
      if (camMode === 'third_person' && active3D === 'gokart' && this.goKart) {
        this.goKart.updateCamera(this.engine.camera, dt);
      } else if (camMode === 'first_person') {
        if (active3D === 'snowball') {
          this.cameraStudio.setCamcorderEquipped(false);
        }
        if (this.cameraStudio.getMode() !== 'first_person') {
          this.cameraStudio.setMode('first_person');
        }
        this.cameraStudio.update(
          dt,
          this.elapsedTime,
          { x: this.playerPos.x, y: this.playerPos.y, z: this.playerPos.z },
          this.playerRotY,
          this.lookYaw,
          this.lookPitch
        );
      } else if (camMode === 'third_person') {
        const shake = active3D === 'boxing' && this.boxing ? this.boxing.getCameraShakeOffset() : null;
        const targetX = this.playerPos.x + (shake ? shake.x : 0);
        const targetY = this.playerPos.y + 1.45 + (shake ? shake.y : 0);
        const targetZ = this.playerPos.z + (shake ? shake.z : 0);
        const sinY = Math.sin(this.lookYaw);
        const cosY = Math.cos(this.lookYaw);
        const cosP = Math.cos(this.lookPitch);
        const sinP = Math.sin(this.lookPitch);

        const indoorRoom = this.getIndoorRoom(this.playerPos.x, this.playerPos.z);
        const onGpTribune = Boolean(this.sittingBenchId?.startsWith('gp_tribune_'));
        const baseOrbit = onGpTribune
          ? Math.min(this.orbitDistance, 2.35)
          : indoorRoom
            ? Math.min(this.orbitDistance, 3.25)
            : this.orbitDistance;

        const camAlpha = 1 - Math.exp(-14 * dt);
        if (onGpTribune) {
          // Keep GP grandstand camera cleanly in front of the back brick wall (z = 21.9) overlooking the main straight!
          const cx = targetX - sinY * cosP * baseOrbit;
          const cy = Math.max(this.playerPos.y + 1.25, Math.min(this.playerPos.y + 2.6, targetY + 0.85 + sinP * baseOrbit));
          const cz = Math.max(22.9, targetZ - cosY * cosP * baseOrbit);
          this.tmpCamPos.set(cx, cy, cz);
          this.engine.camera.position.lerp(this.tmpCamPos, camAlpha);
          this.tmpLookAt.set(
            targetX + sinY * 14,
            Math.max(1.0, targetY - sinP * 8),
            targetZ + cosY * 14
          );
          this.engine.camera.lookAt(this.tmpLookAt);
        } else if (this.lookPitch < 0) {
          // Looking UP into the sky/aurora/tower: keep camera above ground and tilt view upward smoothly
          const upT = Math.min(1, -this.lookPitch / 1.25);
          const effDist = Math.max(2.4, baseOrbit * (1 - upT * 0.42));
          let cx = targetX - sinY * cosP * effDist;
          let cy = Math.max(this.playerPos.y + 0.55, targetY + sinP * effDist);
          let cz = targetZ - cosY * cosP * effDist;
          if (indoorRoom === 'kahvehane') {
            cx = THREE.MathUtils.clamp(cx, -70.4, -57.6);
            cz = THREE.MathUtils.clamp(cz, -8.4, 8.4);
            cy = Math.min(cy, 3.75);
          } else if (indoorRoom === 'arcade') {
            cx = THREE.MathUtils.clamp(cx, -8.4, 8.4);
            cz = THREE.MathUtils.clamp(cz, 61.6, 74.4);
            cy = Math.min(cy, 3.75);
          }
          this.tmpCamPos.set(cx, cy, cz);
          this.engine.camera.position.lerp(this.tmpCamPos, camAlpha);
          const lookDist = 18;
          this.tmpLookAt.set(
            targetX + sinY * cosP * lookDist,
            targetY - sinP * lookDist,
            targetZ + cosY * cosP * lookDist
          );
          this.engine.camera.lookAt(this.tmpLookAt);
        } else {
          let cx = targetX - sinY * cosP * baseOrbit;
          let cy = Math.max(0.8, targetY + sinP * baseOrbit);
          let cz = targetZ - cosY * cosP * baseOrbit;
          if (indoorRoom === 'kahvehane') {
            cx = THREE.MathUtils.clamp(cx, -70.4, -57.6);
            cz = THREE.MathUtils.clamp(cz, -8.4, 8.4);
            cy = Math.min(cy, 3.75);
          } else if (indoorRoom === 'arcade') {
            cx = THREE.MathUtils.clamp(cx, -8.4, 8.4);
            cz = THREE.MathUtils.clamp(cz, 61.6, 74.4);
            cy = Math.min(cy, 3.75);
          }
          this.tmpCamPos.set(cx, cy, cz);
          this.engine.camera.position.lerp(this.tmpCamPos, camAlpha);
          this.engine.camera.lookAt(targetX, targetY, targetZ);
        }
        const fovAlpha = 1 - Math.exp(-10 * dt);
        if (Math.abs(this.engine.camera.fov - store.zoomFov) > 0.05) {
          this.engine.camera.fov = THREE.MathUtils.lerp(this.engine.camera.fov, store.zoomFov, fovAlpha);
          this.engine.camera.updateProjectionMatrix();
        }
      } else {
        this.cameraStudio.update(
          dt,
          this.elapsedTime,
          { x: this.playerPos.x, y: this.playerPos.y, z: this.playerPos.z },
          this.playerRotY,
          this.lookYaw,
          this.lookPitch
        );
      }

      // Diegetic floating 3D world labels (room-gated so indoor prompts NEVER bleed through solid exterior walls!)
      const showLabels = this.getInputOwner() === 'world';
      this.labels.setVisible(showLabels);
      if (showLabels) {
        const currentRoom = this.getIndoorRoom(this.playerPos.x, this.playerPos.z);
        const shouldShowLabel = (anchorId: string): boolean => {
          const isKahve = anchorId.startsWith('kahve_') || anchorId.startsWith('kahvehane_');
          const isArcade = anchorId.startsWith('arcade_');
          if (currentRoom === 'kahvehane') return isKahve;
          if (currentRoom === 'arcade') return isArcade;
          // Outdoors: hide enclosed interior table/stool prompts behind solid chalet walls
          if (isKahve || isArcade) return false;
          return true;
        };
        this.labels.update(
          this.engine.camera,
          this.playerPos,
          this.viewportW,
          this.viewportH,
          this.sittingBenchId,
          shouldShowLabel
        );
        this.closestAnchorId = this.findBest3DAnchor() ?? this.labels.getClosestId();
      }
    }

    // Dance prestige ticking near DJ stage!
    if (this.activeDance && djDist < 22) {
      this.dancePrestigeTimer += dt;
      if (this.dancePrestigeTimer >= 1.6) {
        this.dancePrestigeTimer = 0;
        this.network.send({ type: 'dance_prestige_tick', dance: this.activeDance });
      }
    }

    this.updateRemotePlayers(dt);
    this.pets.syncOwnerPet(
      store.playerId ?? 'local',
      store.avatar.pet,
      store.avatar.petName || 'Dostum',
      { x: this.playerPos.x, y: this.playerPos.y, z: this.playerPos.z },
      this.playerRotY
    );
    this.pets.update(dt, this.elapsedTime, { x: this.playerPos.x, y: this.playerPos.y, z: this.playerPos.z });

    this.netSendTimer += dt;
    if (this.netSendTimer >= 0.066) {
      this.netSendTimer = 0;
      const moved =
        this.playerPos.distanceToSquared(this.lastSentPos) > 0.0004 ||
        Math.abs(this.playerRotY - this.lastSentRotY) > 0.01 ||
        this.animState !== this.lastSentAnim ||
        this.elapsedTime - this.lastNetIdleSendTime >= 0.5;
      if (moved) {
        this.lastSentPos.copy(this.playerPos);
        this.lastSentRotY = this.playerRotY;
        this.lastSentAnim = this.animState;
        this.lastNetIdleSendTime = this.elapsedTime;
        this.network.send({
          type: 'player_move',
          position: { x: this.playerPos.x, y: this.playerPos.y, z: this.playerPos.z },
          rotationY: this.playerRotY,
          velocity: { x: this.playerVel.x, y: this.playerVel.y, z: this.playerVel.z },
          animState: this.animState,
          equippedItemId:
            store.activeHotbarSlot !== null ? (store.hotbar[store.activeHotbarSlot] ?? null) : null,
          onScooter: Boolean(this.activeScooterId),
        });
      }
      // Sync Snowball Arena PvP position directly to SnowballServer (skip while frozen to avoid 20Hz error spam!)
      if (store.active3DGame === 'snowball' && serverNowMs >= this.frozenUntilMs) {
        this.sendGameAction('snowball', 'snowball_main', {
          type: 'player_sync',
          position: { x: this.playerPos.x, y: this.playerPos.y, z: this.playerPos.z },
          rotationY: this.playerRotY,
        });
      }
    }

    this.uiSyncTimer += dt;
    if (this.uiSyncTimer >= 0.45) {
      this.uiSyncTimer = 0;
      const snap = getCountdownSnapshot(serverNowMs);
      if (solar.phaseLabel !== this.lastUiPhase || snap.turkeyClockText !== this.lastUiClock) {
        this.lastUiPhase = solar.phaseLabel;
        this.lastUiClock = snap.turkeyClockText;
        store.setSolarState({
          phaseLabel: solar.phaseLabel,
          isDaylight: solar.isDaylight,
          turkeyClockText: snap.turkeyClockText,
        });
      }
      const nextFps = this.engine.getFps();
      if (nextFps !== this.lastUiFps) {
        this.lastUiFps = nextFps;
        store.setFps(nextFps);
      }
      if (this.cameraStudio.isRecording()) {
        store.setRecordingSec(this.cameraStudio.getRecordingDurationSec());
      }
      // Detect closest active venue across ALL 8 venues so Minimap label updates everywhere!
      let nextVenue: VenueId = 'plaza';
      if (store.active3DGame) {
        nextVenue = store.active3DGame;
      } else {
        let bestDist = Infinity;
        for (const vid of Object.keys(VENUES) as VenueId[]) {
          if (vid === 'plaza') continue;
          const v = VENUES[vid];
          const d = Math.hypot(this.playerPos.x - v.center.x, this.playerPos.z - v.center.z);
          const hitR = vid === 'gokart' ? 58 : Math.max(v.radius + 4, 16);
          if (d <= hitR && d < bestDist) {
            bestDist = d;
            nextVenue = vid;
          }
        }
      }
      if (nextVenue !== this.lastUiVenue) {
        this.lastUiVenue = nextVenue;
        store.setActiveVenue(nextVenue);
      }
      const nearDeck = this.isVeryNearDjDeck(6.5);
      if (nearDeck !== store.nearDjDeck) {
        store.setNearDjDeck(nearDeck);
      }
      if (store.isDjPanelOpen && (!this.isVeryNearDjDeck(7.8) || (store.djState.activeDjId && store.djState.activeDjId !== store.playerId))) {
        store.setIsDjPanelOpen(false);
      }
    }

    this.engine.render(dt);
  };

  private updateLocalPlayer(dt: number, nowPerf: number, serverNowMs: number): void {
    // Prevent stuck movement keys if browser lost focus while W/A/S/D was held down
    if (typeof document !== 'undefined' && !document.hasFocus()) {
      if (this.keys.size > 0) this.keys.clear();
      this.isPeeing = false;
    }

    const owner = this.getInputOwner();
    const isFrozen = serverNowMs < this.frozenUntilMs;
    if (!isFrozen) this.localAvatar.setFrozen(false);

    let moveX = this.mobileMove.x;
    let moveZ = -this.mobileMove.y;
    const sprint = this.mobileMove.sprint || this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');

    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) moveZ += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) moveZ -= 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) moveX -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) moveX += 1;

    if (this.sittingBenchId && owner === 'world' && !isFrozen && Math.hypot(moveX, moveZ) > 0.15) {
      this.standUpFromSeat();
    }

    if ((owner !== 'world' && owner !== 'snowball') || isFrozen || this.sittingBenchId) {
      moveX = 0;
      moveZ = 0;
    }

    if (this.isDjActiveLocal && this.playerPos.distanceTo(this.djStagePos) > 16) {
      this.isDjActiveLocal = false;
      this.localAvatar.setDjMode(false);
    }

    const inputLen = Math.hypot(moveX, moveZ);
    const speedMult = this.chaosState.active && this.chaosState.mode === 'super_speed' ? 1.85 : 1.0;
    const isSlippery = this.chaosState.active && this.chaosState.mode === 'slippery_plaza';
    const maxSpeed = (this.activeScooterId ? 13.5 : sprint ? 9.2 : 6.0) * speedMult;
    const accelLerp = isSlippery ? dt * 1.8 : dt * 10;
    const stopLerp = isSlippery ? dt * 0.65 : dt * 12;

    if (inputLen > 0.05) {
      if (this.activeDance === 'halay') {
        this.network.send({ type: 'halay_leave' });
      }
      this.activeDance = null;
      this.localAvatar.setDanceStyle(null);
      const nx = moveX / Math.max(1, inputLen);
      const nz = moveZ / Math.max(1, inputLen);
      const fwdX = Math.sin(this.lookYaw);
      const fwdZ = Math.cos(this.lookYaw);
      const rightX = -fwdZ;
      const rightZ = fwdX;
      const wx = fwdX * nz + rightX * nx;
      const wz = fwdZ * nz + rightZ * nx;
      const targetRot = Math.atan2(wx, wz);

      let diff = targetRot - this.playerRotY;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.playerRotY += diff * Math.min(1, dt * 11);

      this.playerVel.x = THREE.MathUtils.lerp(this.playerVel.x, wx * maxSpeed, accelLerp);
      this.playerVel.z = THREE.MathUtils.lerp(this.playerVel.z, wz * maxSpeed, accelLerp);
      this.sittingBenchId = null;

      if (this.grounded && !this.activeScooterId) {
        this.stepSoundTimer -= dt;
        if (this.stepSoundTimer <= 0) {
          this.stepSoundTimer = sprint ? 0.28 : 0.42;
          this.sound.playFootstepSnow();
        }
      }
    } else {
      // If following a Chain Halay leader, gently pull along the synchronized snake target!
      const localId = useGameStore.getState().playerId;
      const halayTarget =
        this.activeDance === 'halay' && localId ? this.chainHalay.getFollowerTarget(localId) : null;
      if (halayTarget) {
        const alpha = 1 - Math.exp(-8 * dt);
        this.playerPos.x = THREE.MathUtils.lerp(this.playerPos.x, halayTarget.position.x, alpha);
        this.playerPos.z = THREE.MathUtils.lerp(this.playerPos.z, halayTarget.position.z, alpha);
        this.playerRotY = halayTarget.rotationY;
        this.playerVel.x = 0;
        this.playerVel.z = 0;
      } else {
        this.playerVel.x = THREE.MathUtils.lerp(this.playerVel.x, 0, stopLerp);
        this.playerVel.z = THREE.MathUtils.lerp(this.playerVel.z, 0, stopLerp);
      }
    }

    // Keep player pinned cleanly on elevated GP grandstand seats & Kahvehane stools without gravity/collision drop-through
    if (
      this.sittingBenchId?.startsWith('gp_tribune_') ||
      this.sittingBenchId?.startsWith('kahvehane_spectator_stool_')
    ) {
      this.playerVel.set(0, 0, 0);
      this.grounded = true;
      this.animState = 'sit';
      this.localAvatar.group.position.copy(this.playerPos);
      this.localAvatar.group.rotation.y = this.playerRotY;
      this.localAvatar.setAnimation('sit');
      this.localAvatar.update(dt, nowPerf * 0.001, 0);
      this.localNametag.update(dt);
      return;
    }

    const gravity = this.chaosState.active && this.chaosState.mode === 'low_gravity' ? 6.5 : 18;
    this.playerVel.y -= gravity * dt;
    this.playerPos.x += this.playerVel.x * dt;
    this.playerPos.y += this.playerVel.y * dt;
    this.playerPos.z += this.playerVel.z * dt;

    // True 3D climbable/walkable surface collision (extended bounds cover 505m GP circuit & Sky Parkour!)
    const inParkourCorridor = this.playerPos.z < -76 && this.playerPos.x > -2 && this.playerPos.x < 68;
    const inGoKartCircuitZone = this.playerPos.x < -18 && this.playerPos.z > 18;
    const maxBound = inParkourCorridor ? 305 : inGoKartCircuitZone ? 168 : 162;
    const resolved = this.engine.collision.resolve3D(
      this.playerPos.x,
      this.playerPos.y,
      this.playerPos.z,
      0.48,
      maxBound
    );
    this.playerPos.x = resolved.x;
    this.playerPos.z = resolved.z;

    // 3D Sky Parkour platforms (pure jump-and-run, auto-respawn on fall!)
    const parkourStep = this.parkour.update(this.elapsedTime, this.playerPos, this.playerVel.y);
    if (parkourStep.respawnToStart) {
      this.playerPos.copy(this.parkour.startPosition);
      this.playerVel.set(0, 0, 0);
      this.grounded = true;
    } else {
      if (parkourStep.carryDx !== 0 || parkourStep.carryDy !== 0 || parkourStep.carryDz !== 0) {
        this.playerPos.x += parkourStep.carryDx;
        this.playerPos.y += parkourStep.carryDy;
        this.playerPos.z += parkourStep.carryDz;
      }
      if (parkourStep.reachedFinish || parkourStep.finishedSummit) {
        this.fireworks.launchFirework({ x: this.playerPos.x, y: this.playerPos.y + 1, z: this.playerPos.z }, 'gold');
        this.sound.playPartyHorn();
        this.network.send({ type: 'parkour_finish' });
        useGameStore.getState().showToast('🏆 Parkur Zirvesine Ulaştın! Gökyüzüne tek seferlik mesaj yazabilirsin!', 5000);
      }
    }

    const groundY = Math.max(
      getTerrainHeight(this.playerPos.x, this.playerPos.z),
      resolved.supportY,
      parkourStep.supportY
    );
    if (this.playerPos.y <= groundY) {
      this.playerPos.y = groundY;
      this.playerVel.y = 0;
      this.grounded = true;
    } else if (this.playerPos.y > groundY + 0.08) {
      this.grounded = false;
    }

    const horizSpeed = Math.hypot(this.playerVel.x, this.playerVel.z);
    this.sound.updateScooterHum(Math.min(1, horizSpeed / 12.5), Boolean(this.activeScooterId));
    if (this.emoteTimer > 0) this.emoteTimer -= dt;
    else if (this.sittingBenchId) this.animState = 'sit';
    else if (this.isDjActiveLocal) this.animState = 'dj';
    else if (this.activeDance) this.animState = this.activeDance === 'halay' ? 'emote_halay' : this.activeDance === 'clap' ? 'emote_clap' : 'emote_dance';
    else if (this.activeScooterId) this.animState = 'scooter';
    else if (!this.grounded) this.animState = 'jump';
    else if (useGameStore.getState().cameraMode === 'handheld_pov' || useGameStore.getState().cameraMode === 'handheld_vlog') this.animState = 'hold_camera';
    else if (horizSpeed > 6.6) this.animState = 'run';
    else if (horizSpeed > 0.35) this.animState = 'walk';
    else if (this.localBubblePending) this.animState = 'emote_wave';
    else this.animState = 'idle';

    this.localAvatar.group.position.copy(this.playerPos);
    this.localAvatar.group.rotation.y = this.playerRotY;
    this.localAvatar.setAnimation(this.animState);
    this.localAvatar.update(dt, nowPerf * 0.001, horizSpeed);
    this.localNametag.update(dt);
  }

  private updateRemotePlayers(dt: number): void {
    const store = useGameStore.getState();
    const remotes = this.network.getInterpolatedPlayers(dt);
    const activeIds = new Set<string>();
    this.remoteConfigCheckTimer += dt;
    const checkAvatarDiff = this.remoteConfigCheckTimer >= 0.5;
    if (checkAvatarDiff) this.remoteConfigCheckTimer = 0;

    for (const p of remotes) {
      if (p.id === store.playerId || p.connected === false) continue;
      activeIds.add(p.id);

      let entry = this.remoteAvatars.get(p.id);
      if (!entry) {
        const cfgKey = JSON.stringify(p.avatar) + '|' + p.name;
        const mesh = new ChibiAvatarMesh(p.avatar);
        const nametag = new NametagSystem();
        nametag.attach(mesh.group, p.name, p.avatar.nametagColor, p.avatar.title);
        this.engine.scene.add(mesh.group);
        entry = { mesh, nametag, lastConfigKey: cfgKey };
        this.remoteAvatars.set(p.id, entry);
      } else if (checkAvatarDiff) {
        const cfgKey = JSON.stringify(p.avatar) + '|' + p.name;
        if (entry.lastConfigKey !== cfgKey) {
          entry.mesh.updateConfig(p.avatar);
          entry.nametag.updateTag(p.name, p.avatar.nametagColor, p.avatar.title);
          entry.lastConfigKey = cfgKey;
        }
      }

      entry.mesh.group.position.set(p.position.x, p.position.y, p.position.z);
      entry.mesh.group.rotation.y = p.rotationY;
      entry.mesh.setAnimation(p.animState);
      entry.mesh.setEquippedItem(p.equippedItemId);
      entry.mesh.setOnScooter(p.onScooter);
      entry.mesh.setDjMode(store.djState.activeDjId === p.id);
      entry.mesh.setCrown(Boolean(p.crownCategory));
      entry.mesh.setBigHead(this.chaosState.active && this.chaosState.mode === 'big_head');
      entry.mesh.setDanceStyle((p.activeDance as DanceType | null) ?? null);
      entry.mesh.setFrozen(p.isFrozen);
      entry.mesh.update(dt, this.elapsedTime, Math.hypot(p.velocity.x, p.velocity.z));
      entry.nametag.update(dt);
      this.pets.syncOwnerPet(p.id, p.avatar.pet, p.avatar.petName || 'Dost', p.position, p.rotationY);
    }

    for (const id of this.remoteAvatars.keys()) {
      if (!activeIds.has(id)) {
        this.disposeRemoteAvatar(id);
        this.pets.removeOwnerPet(id);
      }
    }
  }

  private disposeRemoteAvatar(id: string): void {
    const entry = this.remoteAvatars.get(id);
    if (!entry) return;
    entry.nametag.dispose();
    entry.mesh.dispose();
    this.engine.scene.remove(entry.mesh.group);
    this.remoteAvatars.delete(id);
  }

  public getCurrentAnchorCount(): number {
    return this.currentAnchors.length;
  }

  public dispose(): void {
    this.disposed = true;
    window.cancelAnimationFrame(this.rafId);
    if (this.groupPhotoTimer !== null) window.clearInterval(this.groupPhotoTimer);
    window.removeEventListener('keydown', this.onKeyDownBound);
    window.removeEventListener('keyup', this.onKeyUpBound);
    window.removeEventListener('resize', this.onResizeBound);
    window.removeEventListener('pointermove', this.onPointerMoveBound);
    window.removeEventListener('pointerup', this.onPointerUpBound);
    window.removeEventListener('blur', this.onBlurBound);
    window.removeEventListener('focus', this.onBlurBound);
    document.removeEventListener('visibilitychange', this.onVisibilityChangeBound);
    document.removeEventListener('pointerlockchange', this.onPointerLockChangeBound);
    window.removeEventListener('nilfcon:dance', this.onDanceEventBound);
    window.removeEventListener('nilfcon:dj-takeover', this.onTakeoverEventBound);
    window.removeEventListener('nilfcon:pee', this.onPeeEventBound);
    const canvas = this.engine.getCanvas();
    canvas.removeEventListener('pointerdown', this.onPointerDownBound);
    canvas.removeEventListener('wheel', this.onWheelBound);
    canvas.removeEventListener('contextmenu', this.onContextMenuBound);

    this.leaveActiveMode();
    for (const id of Array.from(this.remoteAvatars.keys())) this.disposeRemoteAvatar(id);
    this.labels.dispose();
    this.scoreboards.dispose();
    this.newYearBell.dispose();
    this.peeStream.dispose();
    this.venueProps.dispose();
    this.memoryBoard.dispose();
    this.raffle.dispose();
    this.chainHalay.dispose();
    this.wishLanterns.dispose();
    this.fairground3D.dispose();
    this.arcade3D.dispose();
    this.kahvehane3D.dispose();
    this.djDeck.dispose();
    this.djStage.dispose();
    this.ytSync.dispose();
    this.localNametag.dispose();
    this.localAvatar.dispose();
    this.cameraStudio.dispose();
    this.props.dispose();
    this.itemEffects.dispose();
    this.pets.dispose();
    this.birds.dispose();
    this.pond.dispose();
    this.fireworks.dispose();
    this.parkour.dispose();
    this.venues.dispose();
    this.tower.dispose();
    this.terrain.dispose();
    this.sky.dispose();
    this.sound.dispose();
    this.network.disconnect();
    this.engine.dispose();
  }
}
