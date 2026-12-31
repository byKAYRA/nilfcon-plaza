import React, { useEffect, useState, useRef } from 'react';
import type { PlazaMiniEventState } from '@nilfcon/shared';
import { WorldOrchestrator } from '@/world/WorldOrchestrator';
import {
  getTicketBalance,
  registerGameActions,
  useGameStore,
} from '@/store/useGameStore';
import { LandingLobby } from '@/ui/LandingLobby';
import { LoadingScreen } from '@/ui/LoadingScreen';
import { HUD } from '@/ui/HUD';
import { InventoryPanel } from '@/ui/InventoryPanel';
import { ChatPanel } from '@/ui/ChatPanel';
import { AvatarCustomizerModal } from '@/ui/AvatarCustomizerModal';
import { DirectorStudioOverlay } from '@/ui/DirectorStudioOverlay';
import { SettingsModal } from '@/ui/SettingsModal';
import { DJPanel } from '@/ui/DJPanel';
import { MobileControls } from '@/ui/MobileControls';
import { EmoteWheel, type EmoteSlice } from '@/ui/EmoteWheel';
import { GoKartHUD, type GoKartServerStateView } from '@/games/gokart/GoKartHUD';
import type { GoKartHudSnapshot } from '@/games/gokart/GoKartController';
import { IceSkatingHUD, type IceSkatingServerView } from '@/games/iceskating/IceSkatingHUD';
import type { SkatingHudSnapshot } from '@/games/iceskating/IceSkatingController';
import { BoxingHUD } from '@/games/boxing/BoxingHUD';
import type { BoxingController } from '@/games/boxing/BoxingController';
import { SnowballHUD } from '@/games/snowball/SnowballHUD';
import type { SnowballHudSnapshot, SnowballServerState } from '@/games/snowball/SnowballController';
import { PASSPORT_STAMPS, loadPassportStamps } from '@/festive/LiveScoreboardsAndPassport';

const DEFAULT_ICE_HUD: SkatingHudSnapshot = {
  speedKmh: 0,
  speedMps: 0,
  isGrounded: true,
  isCarving: false,
  isSpinning: false,
  stridePhase: 0,
  comboMultiplier: 0,
  comboPoints: 0,
  comboProgress: 0,
  styleScore: 0,
  lastTrickName: null,
  lastTrickFlash: 0,
  bailFlash: 0,
  gatesPassedLocal: 0,
  nextGateIndex: 0,
  distanceToNextGate: 0,
};

const DEFAULT_SNOWBALL_HUD: SnowballHudSnapshot = {
  charge: 0,
  isCharging: false,
  cooldownRatio: 1,
  practiceScore: 0,
  practiceHits: 0,
  isInsideArena: true,
};

export const App: React.FC = () => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const orchestratorRef = useRef<WorldOrchestrator | null>(null);

  const isAuthenticated = useGameStore((s) => s.isAuthenticated);
  const active3DGame = useGameStore((s) => s.active3DGame);
  const playerId = useGameStore((s) => s.playerId);
  const inventory = useGameStore((s) => s.inventory);
  const isMobile = useGameStore((s) => s.isMobile);
  const serverOffsetMs = useGameStore((s) => s.serverOffsetMs);

  // Minimal 1-line bar for in-world 3D table/booth/DJ interactions (NO big 2D modals!)
  const [tableBar, setTableBar] = useState<{
    kind: 'kahvehane' | 'arcade' | 'fairground' | 'dj_deck';
    title: string;
    gameType?: string;
  } | null>(null);

  // Tiny inline popovers (only when requested by clicking 3D YouTube screen / Wish Lantern / Passport / Event)
  const [ytModalOpen, setYtModalOpen] = useState(false);
  const [ytInput, setYtInput] = useState('');
  const [wishModalOpen, setWishModalOpen] = useState(false);
  const [wishInput, setWishInput] = useState('');
  const [skyWriteModalOpen, setSkyWriteModalOpen] = useState(false);
  const [skyWriteInput, setSkyWriteInput] = useState('');
  const [loadingVisible, setLoadingVisible] = useState(true);
  const [loadingProgress, setLoadingProgress] = useState(8);
  const [loadingStatus, setLoadingStatus] = useState('NilfCon Meydanı hazırlanıyor...');
  const [passportOpen, setPassportOpen] = useState(false);
  const [eventModalOpen, setEventModalOpen] = useState(false);
  const [emoteWheelOpen, setEmoteWheelOpen] = useState(false);
  const [arcadeMode, setArcadeMode] = useState<'pvp' | 'solo_practice'>('pvp');
  const [cardMeta, setCardMeta] = useState<{
    gameType: 'pisti' | 'batak';
    status: string;
    phase: string;
    isMyTurn: boolean;
    highestBid: number;
  } | null>(null);

  // Sync local popup open state to Zustand so world hotkeys & mobile controls lock properly, and Escape closes them!
  useEffect(() => {
    const anyPopup = ytModalOpen || wishModalOpen || skyWriteModalOpen || passportOpen || eventModalOpen || emoteWheelOpen;
    useGameStore.getState().setUiPopupOpen(anyPopup);
    if (!anyPopup) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setYtModalOpen(false);
        setWishModalOpen(false);
        setSkyWriteModalOpen(false);
        setPassportOpen(false);
        setEventModalOpen(false);
        setEmoteWheelOpen(false);
      }
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [ytModalOpen, wishModalOpen, skyWriteModalOpen, passportOpen, eventModalOpen, emoteWheelOpen]);

  // 3D Minigame HUD States
  const [goKartState, setGoKartState] = useState<GoKartServerStateView | null>(null);
  const [goKartHud, setGoKartHud] = useState<GoKartHudSnapshot | null>(null);
  const [iceState, setIceState] = useState<IceSkatingServerView | null>(null);
  const [iceHud, setIceHud] = useState<SkatingHudSnapshot>(DEFAULT_ICE_HUD);
  const [boxingController, setBoxingController] = useState<BoxingController | null>(null);
  const [snowballState, setSnowballState] = useState<SnowballServerState | null>(null);
  const [snowballHud, setSnowballHud] = useState<SnowballHudSnapshot>(DEFAULT_SNOWBALL_HUD);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    let cancelled = false;
    let orch: WorldOrchestrator | null = null;
    let unsubHud: (() => void) | null = null;
    let fadeTimer: number | null = null;

    const onOpenPassport = () => setPassportOpen(true);
    const onOpenMiniEvent = () => setEventModalOpen(true);
    const onOpenEmotes = () => setEmoteWheelOpen(true);
    window.addEventListener('nilfcon:open-passport', onOpenPassport);
    window.addEventListener('nilfcon:open-mini-event', onOpenMiniEvent);
    window.addEventListener('nilfcon:open-emotes', onOpenEmotes);

    // Yield one animation frame so LoadingScreen paints cleanly before heavy 3D world initialization
    const initTimer = window.setTimeout(() => {
      if (cancelled) return;
      const instance = new WorldOrchestrator(el, (progress, status) => {
        if (!cancelled) {
          setLoadingProgress(progress);
          setLoadingStatus(status);
        }
      });
      orch = instance;
      orchestratorRef.current = instance;

      unsubHud = instance.addMinigameHudListener({
        onGoKartHud: (snap) => setGoKartHud(snap),
        onIceHud: (snap) => setIceHud(snap),
        onSnowballHud: (snap) => setSnowballHud(snap),
        onBoxingController: (ctrl) => setBoxingController(ctrl),
        onTableBarChange: (bar) => setTableBar(bar),
        onYouTubeInputRequest: () => setYtModalOpen(true),
        onWishLanternRequest: () => setWishModalOpen(true),
        onParkourSkyWriteReady: () => setSkyWriteModalOpen(true),
        onGameState: (gameType, state) => {
          if (gameType === 'gokart') setGoKartState(state as unknown as GoKartServerStateView);
          else if (gameType === 'iceskating') setIceState(state as unknown as IceSkatingServerView);
          else if (gameType === 'snowball') setSnowballState(state as unknown as SnowballServerState);
          else if (gameType === 'airhockey' || gameType === 'foosball') {
            if (state.mode === 'solo_practice' || state.mode === 'pvp') {
              setArcadeMode(state.mode);
            }
          } else if (gameType === 'pisti' || gameType === 'batak') {
            setCardMeta({
              gameType,
              status: String(state.status ?? 'waiting'),
              phase: String(state.phase ?? ''),
              isMyTurn: Boolean(state.isMyTurn),
              highestBid: typeof state.highestBid === 'number' ? state.highestBid : 0,
            });
          }
        },
      });

      registerGameActions({
        onJoinPlaza: ({ password, nickname: n, avatar }) => instance.joinPlaza(password, n, avatar),
        onLeavePlaza: () => instance.leavePlaza(),
        onSendChat: (text, megaphone) => instance.sendChat(text, megaphone),
        onUseItem: (itemId) => instance.useItem(itemId),
        onUnequipItem: () => instance.unequipItem(),
        onUpdateAvatar: (avatar, n) => instance.updateAvatar(avatar, n),
        onSetCameraMode: (mode) => instance.setCameraMode(mode),
        onSelectTripod: (id) => instance.selectTripod(id),
        onPlaceTripod: () => instance.placeTripodCamera(),
        onRemoveTripod: (id) => instance.removeTripodCamera(id),
        onToggleRecording: () => instance.toggleRecording(),
        onSetLensFilter: (f) => instance.setLensFilter(f),
        onSetZoomFov: (fov) => instance.setZoomFov(fov),
        onDeleteClip: (id) => instance.deleteClip(id),
        onTriggerGroupPhoto: () => instance.triggerGroupPhoto(),
        onTriggerMidnightRehearsal: () => instance.triggerMidnightRehearsal(),
        onSetHourOverride: (h) => instance.setHourOverride(h),
        onInteract: () => instance.interact(),
        onSetQualityPreset: (p) => instance.setQualityPreset(p),
        onSetMasterVolume: (v) => instance.setMasterVolume(v),
        onSetSoundMuted: (m) => instance.setSoundMuted(m),
        onSetMusicMuted: (m) => instance.setMusicMuted(m),
        onOpen3DDjDeck: () => instance.open3DDjDeck(),
        onOpenDjPanel: () => instance.openDjPanelUI(),
        onCloseDjPanel: () => instance.closeDjPanelKeepBooth(),
        onLeaveDjBooth: () => instance.leaveDjBooth(),
        onDjClaim: () => instance.djClaim(),
        onDjRelease: () => instance.djRelease(),
        onDjTakeover: () => instance.requestDjTakeover(),
        onDjUpdate: (patch) => instance.djUpdate(patch),
        onDjSetYouTube: (url) => instance.setDjYouTubeUrl(url),
        onDjPad: (padIndex) => instance.djTriggerPad(padIndex),
        onDjScratch: () => instance.djTriggerScratch(),
        onMobileMove: (input) => instance.setMobileMove(input),
        onMobileLook: (dx, dy) => instance.applyMobileLook(dx, dy),
        onMobileJump: () => instance.triggerJump(),
        onOpenVenueModal: (venue) => instance.openVenue(venue),
        getLocalPlayerPose: () => instance.getLocalPlayerPose(),
      });

      setLoadingProgress(100);
      setLoadingStatus('Meydan hazır!');
      fadeTimer = window.setTimeout(() => {
        if (!cancelled) setLoadingVisible(false);
      }, 280);
    }, 30);

    return () => {
      cancelled = true;
      window.clearTimeout(initTimer);
      if (fadeTimer !== null) window.clearTimeout(fadeTimer);
      window.removeEventListener('nilfcon:open-passport', onOpenPassport);
      window.removeEventListener('nilfcon:open-mini-event', onOpenMiniEvent);
      window.removeEventListener('nilfcon:open-emotes', onOpenEmotes);
      unsubHud?.();
      orch?.dispose();
      orchestratorRef.current = null;
    };
  }, []);

  const handleLeave3DGame = () => {
    orchestratorRef.current?.leave3DGame(true);
    setGoKartState(null);
    setGoKartHud(null);
    setIceState(null);
    setIceHud(DEFAULT_ICE_HUD);
    setSnowballState(null);
    setSnowballHud(DEFAULT_SNOWBALL_HUD);
  };

  const hasHandWarmer = (inventory.find((s) => s.itemId === 'el_isiticisi')?.qty ?? 0) > 0;
  const stamps = passportOpen ? loadPassportStamps() : [];

  const startMiniEvent = (kind: Exclude<PlazaMiniEventState['kind'], null>) => {
    orchestratorRef.current?.network.send({ type: 'mini_event_start', kind });
    setEventModalOpen(false);
  };

  return (
    <div style={{ position: 'relative', width: '100vw', height: '100dvh', overflow: 'hidden', background: '#14171C' }}>
      <div ref={containerRef} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }} />

      {/* Split-screen Lobby with Live 3D Avatar + Always-Open Right Avatar Studio */}
      {!isAuthenticated && <LandingLobby />}

      {isAuthenticated && (
        <>
          <HUD />
          <ChatPanel />
          <InventoryPanel />
          <DirectorStudioOverlay />
          <SettingsModal />
          <DJPanel />
          <MobileControls />
        </>
      )}

      {/* Post-login Avatar Studio modal */}
      {isAuthenticated && <AvatarCustomizerModal />}

      {/* Fortnite-style Radial Animation & Dance Wheel (Hold B or click Emote button) */}
      {isAuthenticated && (
        <EmoteWheel
          open={emoteWheelOpen}
          onSelect={(slice: EmoteSlice) => {
            if (slice.dance) {
              orchestratorRef.current?.startDance(slice.dance);
            } else if (slice.animState) {
              orchestratorRef.current?.playEmoteAnim(slice.animState);
            }
          }}
          onClose={() => setEmoteWheelOpen(false)}
        />
      )}

      {/* Minimal 1-line bar when playing directly at a 3D table, 3D booth, or 3D DJ Deck */}
      {isAuthenticated && tableBar && (
        <div className="nc-table3d-bar" style={{ position: 'fixed', top: 58, left: '50%', transform: 'translateX(-50%)', zIndex: 45, display: 'flex', alignItems: 'center', gap: 10, padding: '6px 14px', borderRadius: 999, background: 'rgba(20, 23, 28, 0.88)', border: '1px solid rgba(212, 162, 89, 0.45)', color: '#F4EFE6', fontSize: 13 }}>
          <span>{tableBar.title}</span>
          {tableBar.kind === 'kahvehane' && tableBar.gameType === 'okey' && (
            <>
              <button className="nc-btn nc-btn-sm nc-btn-primary" onClick={() => orchestratorRef.current?.kahvehane3D.triggerQuickAction('start')}>Başlat</button>
              <button className="nc-btn nc-btn-sm" onClick={() => orchestratorRef.current?.kahvehane3D.triggerQuickAction('practice')}>Pratik (101)</button>
              <button className="nc-btn nc-btn-sm" onClick={() => orchestratorRef.current?.kahvehane3D.triggerQuickAction('sort_series')}>Seri Diz</button>
              <button className="nc-btn nc-btn-sm" onClick={() => orchestratorRef.current?.kahvehane3D.triggerQuickAction('sort_pairs')}>Çift Diz</button>
              <button className="nc-btn nc-btn-sm nc-btn-primary" onClick={() => orchestratorRef.current?.kahvehane3D.triggerQuickAction('open_series')}>101 Aç</button>
              <button className="nc-btn nc-btn-sm" onClick={() => orchestratorRef.current?.kahvehane3D.triggerQuickAction('open_pairs')}>Çift Aç</button>
              <button className="nc-btn nc-btn-sm" onClick={() => orchestratorRef.current?.kahvehane3D.triggerQuickAction('layoff')}>İşle</button>
              <button className="nc-btn nc-btn-sm nc-btn-primary" onClick={() => orchestratorRef.current?.kahvehane3D.triggerQuickAction('finish')}>Bitir</button>
            </>
          )}
          {tableBar.kind === 'kahvehane' && tableBar.gameType === 'tavla' && (
            <>
              <button className="nc-btn nc-btn-sm nc-btn-primary" onClick={() => orchestratorRef.current?.kahvehane3D.triggerQuickAction('start')}>Başlat</button>
              <button className="nc-btn nc-btn-sm" onClick={() => orchestratorRef.current?.kahvehane3D.triggerQuickAction('practice')}>Aynı Ekranda</button>
              <button className="nc-btn nc-btn-sm nc-btn-primary" onClick={() => orchestratorRef.current?.kahvehane3D.triggerQuickAction('roll')}>Zar At</button>
            </>
          )}
          {tableBar.kind === 'kahvehane' && (tableBar.gameType === 'pisti' || tableBar.gameType === 'batak') && (
            <>
              <button
                className={`nc-btn nc-btn-sm ${tableBar.gameType === 'pisti' ? 'nc-btn-active' : 'nc-btn-ghost'}`}
                onClick={() => orchestratorRef.current?.enterKahvehaneTable('pisti', 'pisti-1')}
              >
                Pişti
              </button>
              <button
                className={`nc-btn nc-btn-sm ${tableBar.gameType === 'batak' ? 'nc-btn-active' : 'nc-btn-ghost'}`}
                onClick={() => orchestratorRef.current?.enterKahvehaneTable('batak', 'batak-1')}
              >
                Batak
              </button>
              <button className="nc-btn nc-btn-sm nc-btn-primary" onClick={() => orchestratorRef.current?.kahvehane3D.triggerQuickAction('start')}>Eli Başlat</button>
              {tableBar.gameType === 'batak' && cardMeta?.phase === 'bidding' && cardMeta.isMyTurn && (
                <>
                  <button
                    className="nc-btn nc-btn-sm nc-btn-ghost"
                    onClick={() => orchestratorRef.current?.kahvehane3D.sendCardAction({ type: 'bid', bid: 0 })}
                  >
                    Pas
                  </button>
                  {[Math.max(4, cardMeta.highestBid + 1), Math.max(6, cardMeta.highestBid + 2), Math.max(8, cardMeta.highestBid + 3)]
                    .filter((b, i, arr) => b <= 13 && arr.indexOf(b) === i)
                    .map((bidVal) => (
                      <button
                        key={bidVal}
                        className="nc-btn nc-btn-sm nc-btn-primary"
                        onClick={() => orchestratorRef.current?.kahvehane3D.sendCardAction({ type: 'bid', bid: bidVal })}
                      >
                        İhale {bidVal}
                      </button>
                    ))}
                </>
              )}
              {tableBar.gameType === 'batak' && cardMeta?.phase === 'choose_trump' && cardMeta.isMyTurn && (
                <>
                  {(['spades', 'hearts', 'diamonds', 'clubs'] as const).map((suit) => (
                    <button
                      key={suit}
                      className="nc-btn nc-btn-sm nc-btn-primary"
                      onClick={() => orchestratorRef.current?.kahvehane3D.sendCardAction({ type: 'choose_trump', suit })}
                    >
                      {suit === 'spades' ? '♠ Maça' : suit === 'hearts' ? '♥ Kupa' : suit === 'diamonds' ? '♦ Karo' : '♣ Sinek'}
                    </button>
                  ))}
                </>
              )}
            </>
          )}
          {tableBar.kind === 'arcade' && (
            <>
              <button
                className={`nc-btn nc-btn-sm ${arcadeMode === 'pvp' ? 'nc-btn-primary' : 'nc-btn-ghost'}`}
                onClick={() => {
                  setArcadeMode('pvp');
                  orchestratorRef.current?.arcade3D.setMode('pvp');
                }}
              >
                PvP
              </button>
              <button
                className={`nc-btn nc-btn-sm ${arcadeMode === 'solo_practice' ? 'nc-btn-primary' : 'nc-btn-ghost'}`}
                onClick={() => {
                  setArcadeMode('solo_practice');
                  orchestratorRef.current?.arcade3D.setMode('solo_practice');
                }}
              >
                Solo Antrenman
              </button>
            </>
          )}
          {tableBar.kind === 'fairground' && tableBar.gameType === 'shooting_gallery' && (
            <button
              className="nc-btn nc-btn-sm nc-btn-primary"
              onClick={() => orchestratorRef.current?.fairground3D.startShootingRoundFromUI()}
            >
              Başla (45s)
            </button>
          )}
          {tableBar.kind === 'dj_deck' && (
            <>
              <button className="nc-btn nc-btn-sm nc-btn-primary" onClick={() => setYtModalOpen(true)}>YouTube Linki</button>
              <button className="nc-btn nc-btn-sm" onClick={() => orchestratorRef.current?.djTriggerScratch()}>Scratch!</button>
              <button
                className="nc-btn nc-btn-sm"
                onClick={() => orchestratorRef.current?.openDjPanelUI()}
              >
                2D DJ Paneli
              </button>
            </>
          )}
          <button
            className="nc-btn nc-btn-sm nc-btn-ghost"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              orchestratorRef.current?.leaveActiveMode();
            }}
          >
            Kalk [ESC]
          </button>
        </div>
      )}

      {/* Tiny inline YouTube URL prompt triggered by clicking the 3D DJ YouTube screen */}
      {ytModalOpen && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 70, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,0.5)' }}>
          <div style={{ background: '#1C2128', border: '1px solid #D4A259', borderRadius: 12, padding: 18, width: 'min(420px, 92vw)', color: '#F4EFE6' }}>
            <h3 style={{ margin: '0 0 10px', fontFamily: 'Fraunces, serif' }}>DJ Sahnesi — YouTube Linki</h3>
            <input
              type="url"
              value={ytInput}
              onChange={(e) => setYtInput(e.target.value)}
              placeholder="https://www.youtube.com/watch?v=..."
              style={{ width: '100%', padding: '10px 12px', borderRadius: 8, background: '#14171C', border: '1px solid rgba(244,239,230,0.2)', color: '#F4EFE6', marginBottom: 12 }}
            />
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button className="nc-btn nc-btn-ghost nc-btn-sm" onClick={() => setYtModalOpen(false)}>Vazgeç</button>
              <button
                className="nc-btn nc-btn-primary nc-btn-sm"
                onClick={() => {
                  if (ytInput.trim()) orchestratorRef.current?.setDjYouTubeUrl(ytInput.trim());
                  setYtInput('');
                  setYtModalOpen(false);
                }}
              >
                Çal
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Wish Lantern Prompt */}
      {wishModalOpen && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 70, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,0.5)' }}>
          <div style={{ background: '#1C2128', border: '1px solid #F4A261', borderRadius: 12, padding: 18, width: 'min(400px, 92vw)', color: '#F4EFE6' }}>
            <h3 style={{ margin: '0 0 10px', fontFamily: 'Fraunces, serif' }}>2027 Dilek Feneri</h3>
            <input
              type="text"
              maxLength={80}
              value={wishInput}
              onChange={(e) => setWishInput(e.target.value)}
              placeholder="Yeni yıl dileğini yaz..."
              style={{ width: '100%', padding: '10px 12px', borderRadius: 8, background: '#14171C', border: '1px solid rgba(244,239,230,0.2)', color: '#F4EFE6', marginBottom: 12 }}
            />
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button className="nc-btn nc-btn-ghost nc-btn-sm" onClick={() => setWishModalOpen(false)}>Kapat</button>
              <button
                className="nc-btn nc-btn-primary nc-btn-sm"
                onClick={() => {
                  orchestratorRef.current?.launchWishLantern(wishInput || 'Mutlu yıllar NilfCon 2027!');
                  setWishInput('');
                  setWishModalOpen(false);
                }}
              >
                Gökyüzüne Bırak
              </button>
            </div>
          </div>
        </div>
      )}

      {/* NilfCon 2027 Passport (8 Stamps) */}
      {passportOpen && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 70, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,0.55)' }}>
          <div style={{ background: '#1C2128', border: '1px solid #D4A259', borderRadius: 14, padding: 20, width: 'min(460px, 92vw)', color: '#F4EFE6' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h3 style={{ margin: 0, fontFamily: 'Fraunces, serif' }}>NilfCon 2027 Pasaportu ({stamps.length}/{PASSPORT_STAMPS.length})</h3>
              <span style={{ fontSize: 12, color: '#D4A259' }}>{getTicketBalance(inventory)} Bilet</span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 14 }}>
              {PASSPORT_STAMPS.map((s) => {
                const done = stamps.includes(s.id);
                return (
                  <div
                    key={s.id}
                    style={{
                      padding: '8px 10px',
                      borderRadius: 8,
                      border: done ? '1px solid #D4A259' : '1px solid rgba(244,239,230,0.12)',
                      background: done ? 'rgba(212,162,89,0.12)' : '#14171C',
                      fontSize: 12.5,
                    }}
                  >
                    <strong>{done ? '✓ ' : '○ '}{s.title}</strong>
                  </div>
                );
              })}
            </div>
            <button className="nc-btn nc-btn-primary nc-btn-sm" onClick={() => setPassportOpen(false)}>Kapat</button>
          </div>
        </div>
      )}

      {/* Plaza Mini-Event Launcher */}
      {eventModalOpen && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 70, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,0.55)' }}>
          <div style={{ background: '#1C2128', border: '1px solid #D4A259', borderRadius: 14, padding: 20, width: 'min(420px, 92vw)', color: '#F4EFE6' }}>
            <h3 style={{ margin: '0 0 12px', fontFamily: 'Fraunces, serif' }}>Meydan Mini-Etkinlik Çağrısı</h3>
            <div style={{ display: 'grid', gap: 8, marginBottom: 12 }}>
              <button className="nc-btn nc-btn-primary" onClick={() => startMiniEvent('gokart_gp')}>Karting GP Başlat</button>
              <button className="nc-btn" onClick={() => startMiniEvent('snowball_clash')}>Kartopu Baskını</button>
              <button className="nc-btn" onClick={() => startMiniEvent('ice_hunt')}>Buz Pisti Altın Avı</button>
              <button className="nc-btn" onClick={() => startMiniEvent('dj_dance_off')}>DJ Sahnesi Dans Kapışması</button>
            </div>
            <button className="nc-btn nc-btn-ghost nc-btn-sm" onClick={() => setEventModalOpen(false)}>Kapat</button>
          </div>
        </div>
      )}

      {/* Parkour Summit One-Time Sky Writing Modal */}
      {skyWriteModalOpen && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 75, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,0.58)' }}>
          <div style={{ background: '#1C2128', border: '1px solid #D4A259', borderRadius: 12, padding: 20, width: 'min(420px, 92vw)', color: '#F4EFE6' }}>
            <h3 style={{ margin: '0 0 6px', fontFamily: 'Fraunces, serif', color: '#D4A259' }}>🏔️ Zirve Ödülü: Gökyüzüne Yaz!</h3>
            <p style={{ margin: '0 0 12px', fontSize: 13, color: 'rgba(244,239,230,0.78)' }}>
              Bu mesaj tüm meydanın gökyüzünde görünecek. Değiştirmek için parkuru tekrar bitirmen gerekir!
            </p>
            <input
              type="text"
              maxLength={48}
              value={skyWriteInput}
              onChange={(e) => setSkyWriteInput(e.target.value)}
              placeholder="Gökyüzü mesajını yaz (maks. 48 karakter)..."
              style={{ width: '100%', padding: '10px 12px', borderRadius: 8, background: '#14171C', border: '1px solid rgba(212,162,89,0.45)', color: '#F4EFE6', marginBottom: 12 }}
            />
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button className="nc-btn nc-btn-ghost nc-btn-sm" onClick={() => setSkyWriteModalOpen(false)}>Vazgeç</button>
              <button
                className="nc-btn nc-btn-primary nc-btn-sm"
                onClick={() => {
                  const text = skyWriteInput.trim();
                  if (!text) return;
                  orchestratorRef.current?.submitParkourSkyText(text);
                  setSkyWriteInput('');
                  setSkyWriteModalOpen(false);
                }}
              >
                Gökyüzüne Yaz
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Startup Loading Screen */}
      <LoadingScreen visible={loadingVisible} progress={loadingProgress} status={loadingStatus} />

      {/* Active 3D Minigame HUDs */}
      {isAuthenticated && active3DGame === 'gokart' && goKartState && (
        <GoKartHUD
          serverState={goKartState}
          hudSnapshot={goKartHud}
          serverOffsetMs={serverOffsetMs}
          isMobile={isMobile}
          onAction={(payload) => orchestratorRef.current?.sendGameAction('gokart', 'gokart-1', payload)}
          onLeave={handleLeave3DGame}
          onTouchInputChange={(patch) => orchestratorRef.current?.setGoKartTouchInput(patch)}
          onRespawn={() => orchestratorRef.current?.respawnGoKart()}
        />
      )}

      {isAuthenticated && active3DGame === 'iceskating' && (
        <IceSkatingHUD
          serverState={iceState}
          localHud={iceHud}
          isMobile={isMobile}
          onSelectMode={(mode) => orchestratorRef.current?.selectIceMode(mode)}
          onStartRace={() => orchestratorRef.current?.sendGameAction('iceskating', 'iceskating-1', { type: 'start_race' })}
          onToggleReady={() => orchestratorRef.current?.sendGameAction('iceskating', 'iceskating-1', { type: 'ready' })}
          onResetRun={() => orchestratorRef.current?.sendGameAction('iceskating', 'iceskating-1', { type: 'reset_run' })}
          onLeave={handleLeave3DGame}
          onTouchSteer={(steer) => orchestratorRef.current?.setIceTouchSteer(steer)}
          onTouchThrottle={(throttle) => orchestratorRef.current?.setIceTouchThrottle(throttle)}
          onTouchCarve={(active) => orchestratorRef.current?.setIceTouchCarve(active)}
          onTouchPush={() => orchestratorRef.current?.triggerIcePush()}
          onTouchSpinDown={() => orchestratorRef.current?.setIceSpinHeld(true)}
          onTouchSpinUp={() => orchestratorRef.current?.setIceSpinHeld(false)}
        />
      )}

      {isAuthenticated && active3DGame === 'boxing' && boxingController && (
        <BoxingHUD controller={boxingController} onExit={handleLeave3DGame} />
      )}

      {isAuthenticated && active3DGame === 'snowball' && (
        <SnowballHUD
          state={snowballState}
          playerId={playerId}
          charge={snowballHud.charge}
          isCharging={snowballHud.isCharging}
          cooldownRatio={snowballHud.cooldownRatio}
          practiceScore={snowballHud.practiceScore}
          practiceHits={snowballHud.practiceHits}
          isTouchDevice={isMobile}
          hasHandWarmer={hasHandWarmer}
          onChargeStart={() => orchestratorRef.current?.startSnowballCharge()}
          onChargeRelease={() => orchestratorRef.current?.releaseSnowballCharge()}
          onChargeCancel={() => orchestratorRef.current?.cancelSnowballCharge()}
          onStartMatch={() => orchestratorRef.current?.sendGameAction('snowball', 'snowball_main', { type: 'start_match' })}
          onRestartMatch={() => orchestratorRef.current?.sendGameAction('snowball', 'snowball_main', { type: 'restart_match' })}
          onSetMode={(mode) => orchestratorRef.current?.sendGameAction('snowball', 'snowball_main', { type: 'set_mode', mode })}
          onSetTeam={(team) => orchestratorRef.current?.sendGameAction('snowball', 'snowball_main', { type: 'set_team', team })}
          onUseHandWarmer={() => orchestratorRef.current?.useItem('el_isiticisi')}
          onLeave={handleLeave3DGame}
        />
      )}
    </div>
  );
};

export default App;
