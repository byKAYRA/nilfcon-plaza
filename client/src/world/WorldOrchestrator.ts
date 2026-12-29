import * as THREE from 'three';
import {
  getCountdownSnapshot,
  getItemDef,
  VENUES,
  type AnimationState,
  type AvatarConfig,
  type CameraMode,
  type LensFilter,
  type MiniGameType,
  type PlacedCamera,
  type PlayerState,
  type QualityPreset,
  type Vec3,
  type VenueId,
} from '@nilfcon/shared';
import { EngineCore, detectIsMobile } from '@/engine/EngineCore';
import { PlazaTerrain, getTerrainHeight } from '@/world/PlazaTerrain';
import { CountdownTower } from '@/world/CountdownTower';
import { VenueArchitectures, type VenueTrigger } from '@/world/VenueArchitectures';
import { DynamicSkySystem } from '@/atmosphere/DynamicSkySystem';
import { WeatherAndFireworks } from '@/atmosphere/WeatherAndFireworks';
import { OrnamentalPond } from '@/living/OrnamentalPond';
import { FlockingBirds } from '@/living/FlockingBirds';
import { PetsAndCats } from '@/living/PetsAndCats';
import { ChibiAvatarMesh } from '@/avatar/ChibiAvatarMesh';
import { NametagSystem } from '@/avatar/NametagSystem';
import { ItemEffects } from '@/inventory/ItemEffects';
import { PlazaInteractiveProps, type PlazaInteractable } from '@/props/PlazaInteractiveProps';
import { NetworkClient } from '@/network/NetworkClient';
import { SoundEngine } from '@/audio/SoundEngine';
import { CameraStudioSystem, type GroupPhotoPlayerInfo } from '@/camera/CameraStudioSystem';
import { DJStageController } from '@/games/dj/DJStageController';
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

interface RemoteAvatarEntry {
  mesh: ChibiAvatarMesh;
  nametag: NametagSystem;
  lastBubbleAt: number;
  lastConfigKey: string;
}

export interface GameStateListener {
  onGameState: (gameType: MiniGameType, tableId: string, state: Record<string, unknown>) => void;
  onGameError: (gameType: MiniGameType, tableId: string, message: string) => void;
}

export interface MinigameHudListener {
  onGoKartHud?: (snap: GoKartHudSnapshot) => void;
  onIceHud?: (snap: SkatingHudSnapshot) => void;
  onSnowballHud?: (snap: SnowballHudSnapshot) => void;
  onBoxingController?: (ctrl: BoxingController | null) => void;
}

export class WorldOrchestrator {
  public readonly engine: EngineCore;
  public readonly network: NetworkClient;
  public readonly sound: SoundEngine;
  public readonly cameraStudio: CameraStudioSystem;
  public readonly djStage: DJStageController;
  public readonly fireworks: WeatherAndFireworks;

  private readonly terrain: PlazaTerrain;
  private readonly tower: CountdownTower;
  private readonly venues: VenueArchitectures;
  private readonly sky: DynamicSkySystem;
  private readonly pond: OrnamentalPond;
  private readonly birds: FlockingBirds;
  private readonly pets: PetsAndCats;
  private readonly itemEffects: ItemEffects;
  private readonly props: PlazaInteractiveProps;

  private readonly localAvatar: ChibiAvatarMesh;
  private readonly localNametag: NametagSystem;
  private readonly remoteAvatars = new Map<string, RemoteAvatarEntry>();
  private readonly venueTriggers: VenueTrigger[];

  // Local player physics state
  private playerPos = new THREE.Vector3(0, 0, 16);
  private playerVel = new THREE.Vector3();
  private playerRotY = Math.PI; // Facing Countdown Tower / Pond
  private lookYaw = Math.PI;
  private lookPitch = 0.24;
  private orbitDistance = 7.4;
  private grounded = true;
  private animState: AnimationState = 'idle';
  private emoteTimer = 0;
  private sittingBenchId: string | null = null;
  private activeScooterId: string | null = null;
  private flashlightOn = false;
  private frozenUntilMs = 0;
  private isCelebrating = false;
  private celebrationEndsAtMs = 0;
  private localBubblePending = false;
  private nearbyTarget:
    | { kind: 'venue'; trigger: VenueTrigger }
    | { kind: 'prop'; item: PlazaInteractable }
    | null = null;

  // Input state
  private keys = new Set<string>();
  private mobileMove: MobileMoveInput = { x: 0, y: 0, sprint: false };
  private isPointerDragging = false;
  private lastPointerX = 0;
  private lastPointerY = 0;

  // Loop & timers
  private rafId = 0;
  private lastFrameMs = 0;
  private elapsedTime = 0;
  private netSendTimer = 0;
  private uiSyncTimer = 0;
  private stepSoundTimer = 0;
  private groupPhotoTimer: number | null = null;
  private disposed = false;

  private gameStateListeners = new Set<GameStateListener>();
  private hudListeners = new Set<MinigameHudListener>();

  // 3D Minigame Controllers (lazily mounted while inside respective venues)
  private goKart: GoKartController | null = null;
  private goKartGridPlaced = false;
  private iceSkating: IceSkatingController | null = null;
  private boxing: BoxingController | null = null;
  private snowball: SnowballController | null = null;
  private minigameHudTimer = 0;

  // Bound event handlers for clean dispose
  private readonly onKeyDownBound: (e: KeyboardEvent) => void;
  private readonly onKeyUpBound: (e: KeyboardEvent) => void;
  private readonly onResizeBound: () => void;
  private readonly onPointerDownBound: (e: PointerEvent) => void;
  private readonly onPointerMoveBound: (e: PointerEvent) => void;
  private readonly onPointerUpBound: () => void;
  private readonly onWheelBound: (e: WheelEvent) => void;

  constructor(container: HTMLElement) {
    const store = useGameStore.getState();

    this.engine = new EngineCore(container, store.qualityPreset);
    this.sound = new SoundEngine();
    this.sound.setMasterVolume(store.masterVolume);
    this.sound.setMuted(store.soundMuted);

    // Build core 3D world
    this.sky = new DynamicSkySystem(this.engine.scene);
    this.terrain = new PlazaTerrain(this.engine.collision);
    this.engine.scene.add(this.terrain.group);

    this.tower = new CountdownTower(this.engine.collision);
    this.engine.scene.add(this.tower.group);

    this.venues = new VenueArchitectures(this.engine.collision);
    this.engine.scene.add(this.venues.group);
    this.venueTriggers = this.venues.getVenueTriggers();

    this.fireworks = new WeatherAndFireworks(this.engine.scene);
    this.pond = new OrnamentalPond(this.engine.scene, this.engine.collision);
    this.birds = new FlockingBirds(this.engine.scene);
    this.pets = new PetsAndCats(this.engine.scene);
    this.itemEffects = new ItemEffects(this.engine.scene);
    this.props = new PlazaInteractiveProps(this.engine.scene, this.engine.collision);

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

    // Active hotbar item in hand
    const initialItemId = store.hotbar[store.activeHotbarSlot] ?? null;
    this.localAvatar.setEquippedItem(initialItemId);

    // Camera Studio (Handheld POV + Vlog + 6 placed tripods + dynamic recording)
    this.cameraStudio = new CameraStudioSystem(
      this.engine.scene,
      this.engine.camera,
      () => this.engine.getCanvas(),
      () => this.sound.getRecordAudioStream()
    );
    const mimeInfo = this.cameraStudio.getSupportedMimeInfo();
    store.setRecordingFormatLabel(
      mimeInfo.supported ? mimeInfo.extension.replace('.', '').toUpperCase() : 'Desteklenmiyor'
    );

    // Network client (same-origin /ws via Vite proxy in dev or Express in prod)
    this.network = new NetworkClient();
    this.bindNetworkEvents();

    // Events
    this.onKeyDownBound = this.handleKeyDown.bind(this);
    this.onKeyUpBound = this.handleKeyUp.bind(this);
    this.onResizeBound = this.handleResize.bind(this);
    this.onPointerDownBound = this.handlePointerDown.bind(this);
    this.onPointerMoveBound = this.handlePointerMove.bind(this);
    this.onPointerUpBound = this.handlePointerUp.bind(this);
    this.onWheelBound = this.handleWheel.bind(this);

    window.addEventListener('keydown', this.onKeyDownBound);
    window.addEventListener('keyup', this.onKeyUpBound);
    window.addEventListener('resize', this.onResizeBound);
    const canvas = this.engine.getCanvas();
    canvas.addEventListener('pointerdown', this.onPointerDownBound);
    window.addEventListener('pointermove', this.onPointerMoveBound);
    window.addEventListener('pointerup', this.onPointerUpBound);
    canvas.addEventListener('wheel', this.onWheelBound, { passive: true });

    // Start loop
    this.lastFrameMs = performance.now();
    this.tick(this.lastFrameMs);
  }

  public addGameStateListener(listener: GameStateListener): () => void {
    this.gameStateListeners.add(listener);
    return () => this.gameStateListeners.delete(listener);
  }

  public addMinigameHudListener(listener: MinigameHudListener): () => void {
    this.hudListeners.add(listener);
    if (this.boxing) listener.onBoxingController?.(this.boxing);
    return () => this.hudListeners.delete(listener);
  }

  public getBoxingController(): BoxingController | null {
    return this.boxing;
  }

  public setGoKartTouchInput(patch: Partial<GoKartTouchInput>): void {
    this.goKart?.setTouchInput(patch);
  }

  public respawnGoKart(): void {
    this.goKart?.respawnOnTrack();
  }

  public setIceTouchSteer(steer: number): void {
    this.iceSkating?.setTouchInput({ steer });
  }

  public setIceTouchThrottle(throttle: number): void {
    this.iceSkating?.setTouchInput({ throttle });
  }

  public setIceTouchCarve(carve: boolean): void {
    this.iceSkating?.setTouchInput({ carve });
  }

  public triggerIcePush(): void {
    this.iceSkating?.triggerPush();
  }

  public setIceSpinHeld(held: boolean): void {
    this.iceSkating?.setSpinHeld(held);
  }

  public startSnowballCharge(): void {
    this.snowball?.startCharge();
  }

  public releaseSnowballCharge(): void {
    this.snowball?.releaseCharge();
  }

  public cancelSnowballCharge(): void {
    this.snowball?.cancelCharge();
  }

  public sendGameAction(gameType: MiniGameType, tableId: string, payload: Record<string, unknown>): void {
    this.network.send({ type: 'game_action', gameType, tableId, payload });
  }

  public selectIceMode(mode: IceSkatingMode): void {
    this.sendGameAction('iceskating', 'iceskating-1', { type: 'set_mode', mode });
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

      // Restore server-authoritative spawn or pre-disconnect position so reconnects never get clobbered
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
        const gType = msg.restoreSeat.gameType;
        if (gType === 'okey' || gType === 'tavla' || gType === 'pisti' || gType === 'batak') {
          store.setActiveGameModal('kahvehane');
        } else if (gType === 'airhockey' || gType === 'foosball') {
          store.setActiveGameModal('arcade');
        } else if (gType === 'gokart' || gType === 'iceskating' || gType === 'boxing' || gType === 'snowball') {
          this.enter3DGame(gType, false);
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
      useGameStore.getState().setPlayers(msg.players);
    });

    this.network.on('player_joined', (msg) => {
      useGameStore.getState().upsertPlayer(msg.player);
    });

    this.network.on('player_left', (msg) => {
      useGameStore.getState().removePlayer(msg.playerId);
      if (!msg.temporary) {
        this.disposeRemoteAvatar(msg.playerId);
        this.pets.removeOwnerPet(msg.playerId);
      }
    });

    this.network.on('chat_message', (msg) => {
      const store = useGameStore.getState();
      store.addChatMessage(msg.message);
      this.sound.playChatPing();

      // Show 3D speech bubble above sender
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
        if (remote) {
          remote.nametag.showBubble(msg.message.text, msg.message.megaphone);
          remote.lastBubbleAt = msg.message.timestamp;
        }
      }
    });

    this.network.on('item_effect', (msg) => {
      if (msg.event.playerId === useGameStore.getState().playerId) return;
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
      useGameStore.getState().setDjState(msg.dj);
      this.sound.applyDjState(msg.dj);
    });

    this.network.on('dj_pad', (msg) => {
      if (msg.playerId !== useGameStore.getState().playerId) {
        this.sound.triggerDjPad(msg.padIndex);
        this.djStage.triggerPadPulse(msg.padIndex);
      }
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
      this.handleIncoming3DGameState(msg.gameType, msg.state);
      for (const l of this.gameStateListeners) {
        l.onGameState(msg.gameType, msg.tableId, msg.state);
      }
    });

    this.network.on('game_error', (msg) => {
      useGameStore.getState().showToast(msg.message);
      for (const l of this.gameStateListeners) {
        l.onGameError(msg.gameType, msg.tableId, msg.message);
      }
    });

    this.network.on('player_frozen', (msg) => {
      const store = useGameStore.getState();
      if (msg.playerId === store.playerId) {
        const isFrozenNow = msg.untilMs > Date.now();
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
    this.leave3DGame(false);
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

  public useItem(itemId: string): void {
    this.sound.unlock();
    const def = getItemDef(itemId);
    if (!def) return;
    const store = useGameStore.getState();

    // Enforce consumable quantity BEFORE triggering audio, effects, or network events
    if (def.consumable) {
      const qty = store.inventory.find((s) => s.itemId === itemId)?.qty ?? 0;
      if (qty <= 0) {
        store.showToast(`${def.shortName} kalmadı!`);
        return;
      }
    }

    // Always equip in hand visually
    this.localAvatar.setEquippedItem(itemId);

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
        store.showToast(this.flashlightOn ? 'El feneri açıldı' : 'El feneri kapatıldı');
        return;
      }
      case 'scooter': {
        if (this.activeScooterId) {
          this.props.releaseScooter(this.activeScooterId, this.playerPos.clone(), this.playerRotY);
          this.activeScooterId = null;
          store.showToast('Scooter bırakıldı');
        } else {
          this.activeScooterId = 'inventory_scooter';
          this.sittingBenchId = null;
          this.sound.playScooterBell();
          store.showToast('Katlanabilir scooter açıldı!');
        }
        return;
      }
      case 'binoculars': {
        const nextFov = store.zoomFov < 35 ? 58 : 24;
        this.setZoomFov(nextFov);
        store.showToast(nextFov < 35 ? 'Dürbün yakınlaştırıldı' : 'Dürbün kapatıldı');
        return;
      }
      case 'eat_seeds': {
        this.sound.playSeedCrack();
        this.triggerTimedAnim('eat_seeds', 1.8);
        break;
      }
      case 'drink_warm': {
        this.sound.playSip();
        this.triggerTimedAnim('drink', 2.0);
        break;
      }
      case 'eat_food': {
        this.sound.playCrunch();
        this.triggerTimedAnim('drink', 1.8);
        break;
      }
      case 'sparkler': {
        this.sound.playSparkler();
        this.fireworks.spawnSparkle(origin);
        break;
      }
      case 'confetti': {
        this.sound.playConfetti();
        this.fireworks.spawnConfetti(origin);
        break;
      }
      case 'firework_hand': {
        this.sound.playFireworkWhistle();
        this.fireworks.launchFirework(origin, 'mixed');
        break;
      }
      case 'party_horn': {
        this.sound.playPartyHorn();
        this.triggerTimedAnim('emote_cheer', 1.8);
        break;
      }
      case 'play_guitar': {
        this.sound.playGuitarChord();
        this.triggerTimedAnim('emote_dance', 2.4);
        break;
      }
      case 'play_darbuka': {
        this.sound.playDarbukaHit();
        this.triggerTimedAnim('emote_halay', 2.2);
        break;
      }
      case 'feed_pet': {
        if (store.playerId) {
          this.pets.triggerLoveBurst(store.playerId);
        }
        store.showToast(`${store.avatar.petName || 'Dostun'} mamayı çok sevdi!`);
        break;
      }
      case 'hand_warmer': {
        this.frozenUntilMs = 0;
        this.localAvatar.setFrozen(false);
        if (store.active3DGame === 'snowball') {
          this.sendGameAction('snowball', 'snowball_main', { type: 'thaw' });
        }
        store.showToast('İçin ısındı, donma kalktı!');
        break;
      }
      case 'megaphone': {
        store.setMegaphoneArmed(true);
        store.setChatOpen(true);
        store.showToast('Megafon hazır: Bir sonraki chat mesajın duyuru olarak gidecek!');
        return;
      }
      case 'snowball_throw': {
        this.sound.playSnowballSplat();
        break;
      }
      default:
        break;
    }

    if (def.consumable) {
      const consumed = store.consumeItem(itemId, 1);
      if (!consumed) {
        store.showToast(`${def.shortName} kalmadı!`);
        return;
      }
    }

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
    if (mode === 'handheld_pov' || mode === 'handheld_vlog') {
      this.localAvatar.setEquippedItem('el_kamerasi');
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
    const camPos: Vec3 = {
      x: this.playerPos.x + Math.sin(this.playerRotY) * 1.4,
      y: this.playerPos.y,
      z: this.playerPos.z + Math.cos(this.playerRotY) * 1.4,
    };
    this.network.send({
      type: 'camera_place',
      camera: {
        name: `Tripod #${store.placedCameras.length + 1}`,
        position: camPos,
        yaw: this.playerRotY + Math.PI,
        pitch: -0.05,
        fov: 54,
        filter: store.lensFilter,
        isRecording: false,
      },
    });
    this.sound.playCameraShutter();
    store.showToast('Tripod kamera meydana yerleştirildi!');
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
          store.showToast(`Kayıt kaydedildi (${uiClip.formatLabel}) — Yönetmen panelinden indirebilirsin.`);
        }
      });
    } else {
      const info = this.cameraStudio.getSupportedMimeInfo();
      if (!info.supported) {
        store.showToast('Bu tarayıcı canlı video kaydını desteklemiyor. Toplu Fotoğraf PNG özelliğini kullanabilirsin!');
        return;
      }
      const started = this.cameraStudio.startRecording();
      if (started.ok) {
        store.setIsRecording(true);
        store.setRecordingSec(0);
        store.showToast('Kayıt başladı! Kayıt sırasında kameralar arasında geçiş yapabilirsin.');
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

        // Render one scenic frame and generate postcard PNG
        const nowMs = this.network.getServerNowMs();
        const snap = getCountdownSnapshot(nowMs);
        const pList = Object.values(store.players).filter((p) => p.connected);
        const photoPlayers: GroupPhotoPlayerInfo[] = pList.map((p) => ({
          id: p.id,
          name: p.name,
          position: p.position,
        }));
        const dataUrl = this.cameraStudio.captureGroupPhoto(photoPlayers, snap.turkeyClockText);
        if (dataUrl) {
          store.setLastGroupPhotoUrl(dataUrl);
          store.showToast('NilfCon 2027 Toplu Fotoğrafı indirildi!', 4000);
        } else {
          store.showToast('Fotoğraf oluşturuldu!');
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
      useGameStore.getState().showToast('10 saniyelik gece yarısı provası başladı!', 4000);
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
    this.sound.setMasterVolume(vol);
    useGameStore.getState().setMasterVolume(vol);
  }

  public setSoundMuted(muted: boolean): void {
    this.sound.setMuted(muted);
    useGameStore.getState().setSoundMuted(muted);
  }

  public setMobileMove(input: MobileMoveInput): void {
    this.mobileMove = input;
  }

  public applyMobileLook(dx: number, dy: number): void {
    this.lookYaw -= dx * 0.0055;
    this.lookPitch = Math.max(-0.35, Math.min(1.05, this.lookPitch + dy * 0.0045));
  }

  public triggerJump(): void {
    if (this.sittingBenchId) {
      this.sittingBenchId = null;
      return;
    }
    if (this.activeScooterId) {
      this.sound.playScooterBell();
      return;
    }
    if (this.grounded) {
      this.playerVel.y = 7.4;
      this.grounded = false;
    }
  }

  public interact(): void {
    this.sound.unlock();
    const store = useGameStore.getState();

    // If sitting or riding near nothing special, toggle
    if (this.sittingBenchId) {
      this.sittingBenchId = null;
      return;
    }

    if (this.nearbyTarget) {
      if (this.nearbyTarget.kind === 'venue') {
        this.openVenue(this.nearbyTarget.trigger.id);
        return;
      }
      const item = this.nearbyTarget.item;
      if (item.kind === 'scooter') {
        if (this.activeScooterId) {
          this.props.releaseScooter(this.activeScooterId, this.playerPos.clone(), this.playerRotY);
          this.activeScooterId = null;
        } else if (this.props.mountScooter(item.id)) {
          this.activeScooterId = item.id;
          this.sound.playScooterBell();
          store.showToast('Elektrikli scootera bindin! [Space] zil çalar, [E] bırakır.');
        }
        return;
      }
      if (item.kind === 'bench') {
        const seat = this.props.getBenchSeat(item.id);
        if (seat) {
          this.playerPos.copy(seat.position);
          this.playerRotY = seat.rotationY;
          this.sittingBenchId = item.id;
          this.animState = 'sit';
          store.showToast('Banka oturdun. Kalkmak için [E] veya [Space].');
        }
        return;
      }
      if (item.itemId) {
        store.addItem(item.itemId, 3);
        this.sound.playCrunch();
        store.showToast(`Tezgahtan 3 adet ${getItemDef(item.itemId)?.name ?? item.label} aldın!`);
        return;
      }
    }

    if (this.activeScooterId) {
      this.props.releaseScooter(this.activeScooterId, this.playerPos.clone(), this.playerRotY);
      this.activeScooterId = null;
      store.showToast('Scooterdan indin.');
    }
  }

  public openVenue(venueId: VenueId): void {
    const store = useGameStore.getState();
    if (venueId === 'kahvehane') {
      store.setActiveGameModal('kahvehane');
    } else if (venueId === 'fairground') {
      store.setActiveGameModal('fairground');
    } else if (venueId === 'arcade') {
      store.setActiveGameModal('arcade');
    } else if (venueId === 'dj_stage') {
      store.setIsDjPanelOpen(true);
    } else if (venueId === 'gokart' || venueId === 'iceskating' || venueId === 'boxing' || venueId === 'snowball') {
      this.enter3DGame(venueId, true);
    }
  }

  public enter3DGame(game: Exclude<Active3DGame, null>, sendJoin = true): void {
    const store = useGameStore.getState();
    if (store.active3DGame && store.active3DGame !== game) {
      this.leave3DGame(true);
    }
    this.sittingBenchId = null;
    if (this.activeScooterId) {
      this.props.releaseScooter(this.activeScooterId, this.playerPos.clone(), this.playerRotY);
      this.activeScooterId = null;
    }

    if (game === 'gokart') {
      if (!this.goKart) {
        this.goKartGridPlaced = false;
        this.goKart = new GoKartController({
          scene: this.engine.scene,
          bindKeyboard: true,
          callbacks: {
            onCheckpoint: (checkpointIndex, x, z) => {
              this.sendGameAction('gokart', 'gokart-1', {
                type: 'checkpoint',
                checkpointIndex,
                x,
                z,
              });
              this.sound.playCountdownTick();
            },
            onTelemetry: (sample) => {
              this.sendGameAction('gokart', 'gokart-1', {
                type: 'telemetry',
                ...sample,
              });
            },
            onBarrierHit: () => this.sound.playCrunch(),
          },
        });
      }
      this.goKart.attachInput();
      this.localAvatar.group.visible = false;
      store.setActive3DGame('gokart');
      if (sendJoin) {
        this.network.send({ type: 'game_join', gameType: 'gokart', tableId: 'gokart-1' });
      }
      store.showToast(`${VENUES.gokart.name} pistine girdin! [W/A/S/D] Sür, [Space] Drift, [Shift] Nitro.`);
      return;
    }

    if (game === 'iceskating') {
      if (!this.iceSkating) {
        const spawn = { x: VENUES.iceskating.center.x, y: 0.12, z: VENUES.iceskating.center.z + 5 };
        this.iceSkating = new IceSkatingController({
          scene: this.engine.scene,
          targetObject: this.localAvatar.group,
          initialPosition: spawn,
          onTelemetry: (payload) => {
            this.sendGameAction('iceskating', 'iceskating-1', {
              type: 'telemetry',
              ...payload,
            });
          },
          onTrickLanded: (ev) => {
            this.sound.playTargetDing();
            this.sendGameAction('iceskating', 'iceskating-1', {
              type: 'trick_landed',
              trickName: ev.trickName,
              spins: ev.spins,
              basePoints: ev.basePoints,
            });
          },
          onTrickBail: () => {
            this.sendGameAction('iceskating', 'iceskating-1', { type: 'trick_bail' });
          },
          onGateCrossed: (_idx, x, z) => {
            this.sound.playCountdownTick();
            this.sendGameAction('iceskating', 'iceskating-1', {
              type: 'gate_check',
              x,
              z,
            });
          },
        });
      }
      this.iceSkating.attachKeyboard();
      store.setActive3DGame('iceskating');
      if (sendJoin) {
        this.network.send({ type: 'game_join', gameType: 'iceskating', tableId: 'iceskating-1' });
      }
      store.showToast(`${VENUES.iceskating.name} pistine çıktın! [W/A/S/D] Kay, [Shift] Keskin Viraj, [Space] Piruet.`);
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
        });
      }
      if (sendJoin) {
        this.boxing.joinRing();
      }
      store.setActive3DGame('boxing');
      for (const l of this.hudListeners) {
        l.onBoxingController?.(this.boxing);
      }
      store.showToast(`${VENUES.boxing.name} ringine çıktın! [J/K/L] Yumruk, [Shift] Gard, [Space] Kaçınma.`);
      return;
    }

    if (game === 'snowball') {
      if (!this.snowball) {
        this.snowball = new SnowballController(this.engine.scene, {
          onThrow: (payload) => {
            this.sendGameAction('snowball', 'snowball_main', {
              type: 'throw',
              ...payload,
            });
          },
          onTargetHit: (targetId) => {
            this.sendGameAction('snowball', 'snowball_main', {
              type: 'target_hit',
              targetId,
            });
          },
          onSplatSound: () => this.sound.playSnowballSplat(),
          onTargetSound: () => this.sound.playTargetDing(),
        });
      }
      const dx = this.playerPos.x - VENUES.snowball.center.x;
      const dz = this.playerPos.z - VENUES.snowball.center.z;
      if (Math.hypot(dx, dz) > VENUES.snowball.radius - 1) {
        this.playerPos.set(VENUES.snowball.center.x, 0, VENUES.snowball.center.z + 6);
      }
      store.setActive3DGame('snowball');
      if (sendJoin) {
        this.network.send({ type: 'game_join', gameType: 'snowball', tableId: 'snowball_main' });
      }
      store.showToast(`${VENUES.snowball.name} alanına girdin! [F] basılı tut & bırak veya HUD butonunu kullan.`);
    }
  }

  public leave3DGame(sendLeave = true): void {
    const store = useGameStore.getState();
    const active = store.active3DGame;
    if (!active) return;

    if (active === 'gokart') {
      if (this.goKart) {
        this.goKart.detachInput();
        this.goKart.dispose();
        this.goKart = null;
      }
      this.goKartGridPlaced = false;
      this.localAvatar.group.visible = store.cameraMode !== 'handheld_pov';
      this.playerPos.set(VENUES.gokart.center.x + 19.6, 0, VENUES.gokart.center.z + 4.5);
      this.playerVel.set(0, 0, 0);
      if (sendLeave) {
        this.network.send({ type: 'game_leave', gameType: 'gokart', tableId: 'gokart-1' });
      }
    } else if (active === 'iceskating') {
      if (this.iceSkating) {
        this.iceSkating.detachKeyboard();
        this.iceSkating.dispose();
        this.iceSkating = null;
      }
      this.playerPos.set(VENUES.iceskating.center.x - 11.2, 0, VENUES.iceskating.center.z);
      this.playerVel.set(0, 0, 0);
      if (sendLeave) {
        this.network.send({ type: 'game_leave', gameType: 'iceskating', tableId: 'iceskating-1' });
      }
    } else if (active === 'boxing') {
      if (this.boxing) {
        if (sendLeave) this.boxing.leaveRing();
        this.boxing.stopBagTraining();
        this.boxing.dispose();
        this.boxing = null;
      }
      for (const l of this.hudListeners) {
        l.onBoxingController?.(null);
      }
      this.playerPos.set(VENUES.boxing.center.x + 5.8, 0, VENUES.boxing.center.z + 5.8);
      this.playerVel.set(0, 0, 0);
    } else if (active === 'snowball') {
      if (this.snowball) {
        this.snowball.dispose();
        this.snowball = null;
      }
      if (sendLeave) {
        this.network.send({ type: 'game_leave', gameType: 'snowball', tableId: 'snowball_main' });
      }
    }

    store.setActive3DGame(null);
  }

  private handleIncoming3DGameState(gameType: MiniGameType, state: Record<string, unknown>): void {
    const store = useGameStore.getState();
    if (gameType === 'gokart' && this.goKart) {
      const st = state as unknown as GoKartServerStateView & {
        players: Array<GoKartRemoteRacer & { lap?: number; nextCheckpoint?: number }>;
      };
      this.goKart.setPhase(st.phase);
      if (!this.goKartGridPlaced && typeof st.mySeatIndex === 'number') {
        this.goKart.placeOnGrid(st.mySeatIndex);
        this.goKartGridPlaced = true;
      } else if (st.phase === 'countdown' && typeof st.mySeatIndex === 'number') {
        this.goKart.placeOnGrid(st.mySeatIndex);
      }
      const me = st.players?.find((p) => p.playerId === store.playerId);
      if (me && typeof me.lap === 'number' && typeof me.nextCheckpoint === 'number') {
        this.goKart.syncServerProgress(me.lap, me.nextCheckpoint);
      }
      if (Array.isArray(st.players)) {
        this.goKart.syncRemoteRacers(st.players, store.playerId);
      }
    } else if (gameType === 'iceskating' && this.iceSkating) {
      const st = state as unknown as IceSkatingServerView & {
        gates?: SlalomGateDef[];
        self?: { nextGateIndex?: number; gatesPassed?: number; finished?: boolean };
      };
      if (st.mode !== 'free' && Array.isArray(st.gates) && st.gates.length > 0) {
        const raceActive =
          st.phase === 'racing' || (st.mode === 'time_trial' && !st.self?.finished);
        this.iceSkating.setActiveGates(
          st.gates,
          st.self?.nextGateIndex ?? 0,
          raceActive,
          st.self?.gatesPassed ?? 0
        );
      } else {
        this.iceSkating.clearGates();
      }
    } else if (gameType === 'snowball' && this.snowball) {
      const st = state as unknown as SnowballServerState;
      this.snowball.syncServerState(st);
      if (typeof st.myFrozenUntilMs === 'number') {
        const isFrozenNow = st.myFrozenUntilMs > Date.now();
        this.frozenUntilMs = isFrozenNow ? st.myFrozenUntilMs : 0;
        this.localAvatar.setFrozen(isFrozenNow);
      }
    }
  }

  public teleportToVenue(venueId: VenueId): void {
    const v = VENUES[venueId];
    if (!v) return;
    this.playerPos.set(v.center.x, 0, v.center.z + 6);
    this.sittingBenchId = null;
    this.lookYaw = Math.PI;
  }

  public getPlacedCameras(): PlacedCamera[] {
    return useGameStore.getState().placedCameras;
  }

  // ===== Input Handlers =====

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
      if (
        store.inventoryOpen ||
        store.avatarModalOpen ||
        store.settingsOpen ||
        store.directorOpen ||
        store.activeGameModal !== null ||
        store.isDjPanelOpen
      ) {
        store.closeAllOverlays();
      } else if (store.active3DGame !== null) {
        this.leave3DGame(true);
      }
      return;
    }

    // Never fire plaza hotbar / interaction / camera / jump shortcuts while a modal or DJ panel is open
    const modalOpen =
      store.inventoryOpen ||
      store.avatarModalOpen ||
      store.settingsOpen ||
      store.activeGameModal !== null ||
      store.isDjPanelOpen;
    if (modalOpen) return;

    // 3D minigames with their own dedicated keybindings (GoKart, IceSkating, Boxing) own the keyboard
    if (
      store.active3DGame === 'gokart' ||
      store.active3DGame === 'iceskating' ||
      store.active3DGame === 'boxing'
    ) {
      return;
    }

    // Snowball arena quick-charge key [F]
    if (store.active3DGame === 'snowball' && code === 'KeyF' && !e.repeat) {
      this.snowball?.startCharge();
      return;
    }

    if (code === 'KeyE') {
      this.interact();
    } else if (code === 'Space') {
      e.preventDefault();
      this.triggerJump();
    } else if (code.startsWith('Digit')) {
      const n = Number(code.slice(5));
      if (n >= 1 && n <= 6) {
        const idx = n - 1;
        store.setActiveHotbarSlot(idx);
        const itemId = store.hotbar[idx];
        if (itemId) this.useItem(itemId);
      }
    } else if (code === 'KeyI') {
      store.setInventoryOpen(!store.inventoryOpen);
    } else if (code === 'KeyC') {
      store.setDirectorOpen(!store.directorOpen);
    } else if (code === 'KeyP') {
      this.triggerGroupPhoto();
    }
  }

  private handleKeyUp(e: KeyboardEvent): void {
    this.keys.delete(e.code);
    if (e.code === 'KeyF' && useGameStore.getState().active3DGame === 'snowball') {
      this.snowball?.releaseCharge();
    }
  }

  private handlePointerDown(e: PointerEvent): void {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    this.isPointerDragging = true;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
  }

  private handlePointerMove(e: PointerEvent): void {
    if (!this.isPointerDragging) return;
    const dx = e.clientX - this.lastPointerX;
    const dy = e.clientY - this.lastPointerY;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
    this.lookYaw -= dx * 0.0052;
    this.lookPitch = Math.max(-0.25, Math.min(1.12, this.lookPitch + dy * 0.0044));
  }

  private handlePointerUp(): void {
    this.isPointerDragging = false;
  }

  private handleWheel(e: WheelEvent): void {
    this.orbitDistance = Math.max(3.2, Math.min(14, this.orbitDistance + e.deltaY * 0.006));
  }

  private handleResize(): void {
    this.engine.resize();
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

    // Update solar sky & real 1:1 UTC+3 lighting
    const solar = this.sky.update(serverNowMs, dt, store.solarState.hourOverride);

    // Update celebration window
    if (this.isCelebrating && nowPerf > this.celebrationEndsAtMs) {
      this.isCelebrating = false;
    }

    // World modules
    this.terrain.update(this.elapsedTime, solar.nightFactor);
    this.tower.update(dt, serverNowMs, solar.nightFactor, this.isCelebrating || store.isNewYear);
    const eqBands = this.sound.getFrequencyBands(16);
    this.venues.update(dt, this.elapsedTime, solar.nightFactor, eqBands, store.djState.strobeActive);
    this.djStage.update(dt, this.elapsedTime, store.djState);
    this.pond.update(dt, this.elapsedTime, solar);
    this.birds.update(dt, this.elapsedTime, { x: this.playerPos.x, y: this.playerPos.y, z: this.playerPos.z }, solar.nightFactor);
    this.props.update(dt, this.elapsedTime, solar.nightFactor);
    this.itemEffects.update(dt);
    this.fireworks.update(dt, this.elapsedTime, this.engine.camera.position);

    // Spatial DJ audio falloff
    const djDist = this.playerPos.distanceTo(
      new THREE.Vector3(VENUES.dj_stage.center.x, 0, VENUES.dj_stage.center.z)
    );
    this.sound.setDjListenerDistance(djDist);

    // Lobby rotating hero camera vs active player control
    if (!store.isAuthenticated) {
      const a = this.elapsedTime * 0.1;
      const r = 34;
      this.engine.camera.position.set(Math.sin(a) * r, 13.5, Math.cos(a) * r - 4);
      this.engine.camera.lookAt(0, 5.5, -14);
      this.engine.render(dt);
      return;
    }

    // Update local player movement or active 3D minigame controller
    const active3D = store.active3DGame;
    this.minigameHudTimer += dt;
    const emitHud = this.minigameHudTimer >= 0.06;
    if (emitHud) this.minigameHudTimer = 0;

    if (active3D === 'gokart' && this.goKart) {
      this.goKart.update(dt, serverNowMs);
      const gkSnap = this.goKart.getHudSnapshot();
      this.playerPos.copy(gkSnap.position);
      this.playerRotY = gkSnap.rotationY;
      this.animState = 'kart';
      this.localAvatar.group.visible = false;
      if (emitHud) {
        for (const l of this.hudListeners) l.onGoKartHud?.(gkSnap);
      }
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
      if (emitHud) {
        for (const l of this.hudListeners) l.onIceHud?.(iceSnap);
      }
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
      this.localAvatar.group.visible = store.cameraMode !== 'handheld_pov';
      this.updateLocalPlayer(dt, nowPerf);
      if (active3D === 'snowball' && this.snowball) {
        this.snowball.update(
          dt,
          serverNowMs,
          { x: this.playerPos.x, y: this.playerPos.y, z: this.playerPos.z },
          this.lookYaw,
          Math.max(-0.2, 0.28 - this.lookPitch * 0.65)
        );
        if (emitHud) {
          const sbSnap = this.snowball.getHudSnapshot();
          for (const l of this.hudListeners) l.onSnowballHud?.(sbSnap);
        }
      }
    }

    // Update remote avatars + pets
    this.updateRemotePlayers(dt);

    // Update local pet
    this.pets.syncOwnerPet(
      store.playerId ?? 'local',
      store.avatar.pet,
      store.avatar.petName || 'Dostum',
      { x: this.playerPos.x, y: this.playerPos.y, z: this.playerPos.z },
      this.playerRotY
    );
    this.pets.update(dt, this.elapsedTime, {
      x: this.playerPos.x,
      y: this.playerPos.y,
      z: this.playerPos.z,
    });

    // Camera positioning (GoKart chase camera vs third-person orbit vs Handheld POV / Vlog / Tripod)
    const camMode = store.cameraMode;
    if (camMode === 'third_person' && active3D === 'gokart' && this.goKart) {
      this.goKart.updateCamera(this.engine.camera, dt);
    } else if (camMode === 'third_person') {
      const shake = active3D === 'boxing' && this.boxing ? this.boxing.getCameraShakeOffset() : null;
      const targetX = this.playerPos.x + (shake ? shake.x : 0);
      const targetY = this.playerPos.y + 1.45 + (shake ? shake.y : 0);
      const targetZ = this.playerPos.z + (shake ? shake.z : 0);
      const cosP = Math.cos(this.lookPitch);
      const sinP = Math.sin(this.lookPitch);
      const cx = targetX - Math.sin(this.lookYaw) * cosP * this.orbitDistance;
      const cy = Math.max(0.8, targetY + sinP * this.orbitDistance);
      const cz = targetZ - Math.cos(this.lookYaw) * cosP * this.orbitDistance;
      this.engine.camera.position.lerp(new THREE.Vector3(cx, cy, cz), Math.min(1, dt * 10));
      this.engine.camera.lookAt(targetX, targetY, targetZ);
      this.engine.camera.fov = THREE.MathUtils.lerp(this.engine.camera.fov, store.zoomFov, dt * 8);
      this.engine.camera.updateProjectionMatrix();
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

    // Periodic UI & network sync
    this.netSendTimer += dt;
    if (this.netSendTimer >= 0.05) {
      this.netSendTimer = 0;
      const activeItemId = store.hotbar[store.activeHotbarSlot] ?? null;
      this.network.send({
        type: 'player_move',
        position: { x: this.playerPos.x, y: this.playerPos.y, z: this.playerPos.z },
        rotationY: this.playerRotY,
        velocity: { x: this.playerVel.x, y: this.playerVel.y, z: this.playerVel.z },
        animState: this.animState,
        equippedItemId: activeItemId,
        onScooter: Boolean(this.activeScooterId),
      });
      if (active3D === 'snowball' && this.snowball) {
        this.sendGameAction('snowball', 'snowball_main', {
          type: 'move',
          position: { x: this.playerPos.x, y: this.playerPos.y, z: this.playerPos.z },
          rotationY: this.playerRotY,
        });
      }
    }

    this.uiSyncTimer += dt;
    if (this.uiSyncTimer >= 0.25) {
      this.uiSyncTimer = 0;
      const snap = getCountdownSnapshot(serverNowMs);
      store.setSolarState({
        phaseLabel: solar.phaseLabel,
        isDaylight: solar.isDaylight,
        turkeyClockText: snap.turkeyClockText,
      });
      store.setFps(this.engine.getFps());
      if (this.cameraStudio.isRecording()) {
        store.setRecordingSec(this.cameraStudio.getRecordingDurationSec());
      }
      this.updateNearbyPrompt();
    }

    this.engine.render(dt);
  };

  private updateLocalPlayer(dt: number, nowPerf: number): void {
    const store = useGameStore.getState();
    const isFrozen = Date.now() < this.frozenUntilMs;
    if (!isFrozen && this.localAvatar) {
      this.localAvatar.setFrozen(false);
    }

    let moveX = this.mobileMove.x;
    let moveZ = -this.mobileMove.y;
    let sprint = this.mobileMove.sprint || this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');

    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) moveZ += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) moveZ -= 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) moveX -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) moveX += 1;

    const modalBlocking =
      store.inventoryOpen ||
      store.avatarModalOpen ||
      store.settingsOpen ||
      store.activeGameModal !== null ||
      store.isDjPanelOpen;

    if (modalBlocking || isFrozen || this.sittingBenchId) {
      moveX = 0;
      moveZ = 0;
    }

    const inputLen = Math.hypot(moveX, moveZ);
    const maxSpeed = this.activeScooterId ? 11.2 : sprint ? 8.2 : 5.4;

    if (inputLen > 0.05) {
      const nx = moveX / Math.max(1, inputLen);
      const nz = moveZ / Math.max(1, inputLen);
      // Camera-relative movement direction
      const fwdX = Math.sin(this.lookYaw);
      const fwdZ = Math.cos(this.lookYaw);
      const rightX = -fwdZ;
      const rightZ = fwdX;
      const wx = fwdX * nz + rightX * nx;
      const wz = fwdZ * nz + rightZ * nx;
      const targetRot = Math.atan2(wx, wz);

      // Smooth yaw turn
      let diff = targetRot - this.playerRotY;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.playerRotY += diff * Math.min(1, dt * 11);

      this.playerVel.x = THREE.MathUtils.lerp(this.playerVel.x, wx * maxSpeed, dt * 10);
      this.playerVel.z = THREE.MathUtils.lerp(this.playerVel.z, wz * maxSpeed, dt * 10);
      this.sittingBenchId = null;

      // Snow footsteps audio
      if (this.grounded && !this.activeScooterId) {
        this.stepSoundTimer -= dt;
        if (this.stepSoundTimer <= 0) {
          this.stepSoundTimer = sprint ? 0.28 : 0.42;
          this.sound.playFootstepSnow();
        }
      }
    } else {
      this.playerVel.x = THREE.MathUtils.lerp(this.playerVel.x, 0, dt * 12);
      this.playerVel.z = THREE.MathUtils.lerp(this.playerVel.z, 0, dt * 12);
    }

    // Gravity
    this.playerVel.y -= 18 * dt;
    this.playerPos.x += this.playerVel.x * dt;
    this.playerPos.y += this.playerVel.y * dt;
    this.playerPos.z += this.playerVel.z * dt;

    // Collisions
    const resolved = this.engine.collision.resolve(this.playerPos.x, this.playerPos.z, 0.52, 84);
    this.playerPos.x = resolved.x;
    this.playerPos.z = resolved.z;

    const groundY = getTerrainHeight(this.playerPos.x, this.playerPos.z);
    if (this.playerPos.y <= groundY) {
      this.playerPos.y = groundY;
      this.playerVel.y = 0;
      this.grounded = true;
    }

    // Animation state
    const horizSpeed = Math.hypot(this.playerVel.x, this.playerVel.z);
    if (this.emoteTimer > 0) {
      this.emoteTimer -= dt;
    } else if (this.sittingBenchId) {
      this.animState = 'sit';
    } else if (this.activeScooterId) {
      this.animState = 'scooter';
    } else if (!this.grounded) {
      this.animState = 'jump';
    } else if (store.cameraMode === 'handheld_pov' || store.cameraMode === 'handheld_vlog') {
      this.animState = 'hold_camera';
    } else if (horizSpeed > 6.2) {
      this.animState = 'run';
    } else if (horizSpeed > 0.35) {
      this.animState = 'walk';
    } else if (this.localBubblePending) {
      this.animState = 'emote_wave';
    } else {
      this.animState = 'idle';
    }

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

    for (const p of remotes) {
      if (p.id === store.playerId) continue;
      activeIds.add(p.id);

      let entry = this.remoteAvatars.get(p.id);
      const cfgKey = JSON.stringify(p.avatar) + '|' + p.name;
      if (!entry) {
        const mesh = new ChibiAvatarMesh(p.avatar);
        const nametag = new NametagSystem();
        nametag.attach(mesh.group, p.name, p.avatar.nametagColor, p.avatar.title);
        this.engine.scene.add(mesh.group);
        entry = { mesh, nametag, lastBubbleAt: 0, lastConfigKey: cfgKey };
        this.remoteAvatars.set(p.id, entry);
      } else if (entry.lastConfigKey !== cfgKey) {
        entry.mesh.updateConfig(p.avatar);
        entry.nametag.updateTag(p.name, p.avatar.nametagColor, p.avatar.title);
        entry.lastConfigKey = cfgKey;
      }

      entry.mesh.group.position.set(p.position.x, p.position.y, p.position.z);
      entry.mesh.group.rotation.y = p.rotationY;
      entry.mesh.setAnimation(p.animState);
      entry.mesh.setEquippedItem(p.equippedItemId);
      entry.mesh.setFrozen(p.isFrozen);
      const speed = Math.hypot(p.velocity.x, p.velocity.z);
      entry.mesh.update(dt, this.elapsedTime, speed);
      entry.nametag.update(dt);

      // Update remote pet
      this.pets.syncOwnerPet(p.id, p.avatar.pet, p.avatar.petName || 'Dost', p.position, p.rotationY);
    }

    for (const id of this.remoteAvatars.keys()) {
      if (!activeIds.has(id)) {
        this.disposeRemoteAvatar(id);
        this.pets.removeOwnerPet(id);
      }
    }
  }

  private updateNearbyPrompt(): void {
    const store = useGameStore.getState();
    let bestVenue: { trigger: VenueTrigger; dist: number } | null = null;
    for (const t of this.venueTriggers) {
      const d = Math.hypot(this.playerPos.x - t.position.x, this.playerPos.z - t.position.z);
      if (d < t.radius && (!bestVenue || d < bestVenue.dist)) {
        bestVenue = { trigger: t, dist: d };
      }
    }

    const props = this.props.getInteractables({
      x: this.playerPos.x,
      y: this.playerPos.y,
      z: this.playerPos.z,
    });
    const bestProp = props[0] ?? null;

    if (bestVenue) {
      this.nearbyTarget = { kind: 'venue', trigger: bestVenue.trigger };
      store.setActiveVenue(bestVenue.trigger.id);
      store.setNearbyPrompt({ label: bestVenue.trigger.label, actionKey: 'E' });
    } else if (bestProp) {
      this.nearbyTarget = { kind: 'prop', item: bestProp };
      store.setActiveVenue('plaza');
      store.setNearbyPrompt({ label: bestProp.label, actionKey: 'E' });
    } else {
      this.nearbyTarget = null;
      store.setActiveVenue('plaza');
      store.setNearbyPrompt(null);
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

  public getRemotePlayers(): PlayerState[] {
    return Object.values(useGameStore.getState().players);
  }

  public dispose(): void {
    this.disposed = true;
    window.cancelAnimationFrame(this.rafId);
    if (this.groupPhotoTimer !== null) {
      window.clearInterval(this.groupPhotoTimer);
    }
    window.removeEventListener('keydown', this.onKeyDownBound);
    window.removeEventListener('keyup', this.onKeyUpBound);
    window.removeEventListener('resize', this.onResizeBound);
    const canvas = this.engine.getCanvas();
    canvas.removeEventListener('pointerdown', this.onPointerDownBound);
    window.removeEventListener('pointermove', this.onPointerMoveBound);
    window.removeEventListener('pointerup', this.onPointerUpBound);
    canvas.removeEventListener('wheel', this.onWheelBound);

    this.leave3DGame(false);
    for (const id of Array.from(this.remoteAvatars.keys())) {
      this.disposeRemoteAvatar(id);
    }
    this.localNametag.dispose();
    this.localAvatar.dispose();
    this.cameraStudio.dispose();
    this.djStage.dispose();
    this.props.dispose();
    this.itemEffects.dispose();
    this.pets.dispose();
    this.birds.dispose();
    this.pond.dispose();
    this.fireworks.dispose();
    this.venues.dispose();
    this.tower.dispose();
    this.terrain.dispose();
    this.sky.dispose();
    this.sound.dispose();
    this.network.disconnect();
    this.engine.dispose();
  }
}
