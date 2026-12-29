import React, { useEffect, useRef, useState } from 'react';
import type { MiniGameType } from '@nilfcon/shared';
import { WorldOrchestrator } from '@/world/WorldOrchestrator';
import {
  getTicketBalance,
  registerGameActions,
  useGameStore,
} from '@/store/useGameStore';
import { LandingLobby } from '@/ui/LandingLobby';
import { HUD } from '@/ui/HUD';
import { InventoryPanel } from '@/ui/InventoryPanel';
import { ChatPanel } from '@/ui/ChatPanel';
import { AvatarCustomizerModal } from '@/ui/AvatarCustomizerModal';
import { DirectorStudioOverlay } from '@/ui/DirectorStudioOverlay';
import { SettingsModal } from '@/ui/SettingsModal';
import { MobileControls } from '@/ui/MobileControls';
import { KahvehaneOverlay } from '@/games/kahvehane/KahvehaneOverlay';
import { FairgroundGames } from '@/games/fairground/FairgroundGames';
import { AirHockeyGame } from '@/games/arcade/AirHockeyGame';
import { FoosballGame } from '@/games/arcade/FoosballGame';
import { DJBoothPanel } from '@/games/dj/DJBoothPanel';
import { GoKartHUD, type GoKartServerStateView } from '@/games/gokart/GoKartHUD';
import type { GoKartHudSnapshot } from '@/games/gokart/GoKartController';
import { IceSkatingHUD, type IceSkatingServerView } from '@/games/iceskating/IceSkatingHUD';
import type { SkatingHudSnapshot } from '@/games/iceskating/IceSkatingController';
import { BoxingHUD } from '@/games/boxing/BoxingHUD';
import type { BoxingController } from '@/games/boxing/BoxingController';
import { SnowballHUD } from '@/games/snowball/SnowballHUD';
import type { SnowballHudSnapshot, SnowballServerState } from '@/games/snowball/SnowballController';

type KahvehaneGameType = 'okey' | 'tavla' | 'pisti' | 'batak';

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
  const activeGameModal = useGameStore((s) => s.activeGameModal);
  const active3DGame = useGameStore((s) => s.active3DGame);
  const isDjPanelOpen = useGameStore((s) => s.isDjPanelOpen);
  const playerId = useGameStore((s) => s.playerId);
  const nickname = useGameStore((s) => s.nickname);
  const inventory = useGameStore((s) => s.inventory);
  const isMobile = useGameStore((s) => s.isMobile);
  const serverOffsetMs = useGameStore((s) => s.serverOffsetMs);
  const setActiveGameModal = useGameStore((s) => s.setActiveGameModal);
  const setIsDjPanelOpen = useGameStore((s) => s.setIsDjPanelOpen);
  const addItem = useGameStore((s) => s.addItem);
  const showToast = useGameStore((s) => s.showToast);

  const [arcadeTab, setArcadeTab] = useState<'airhockey' | 'foosball'>('airhockey');
  const [kahveTable, setKahveTable] = useState<{
    gameType: KahvehaneGameType;
    tableId: string;
  } | null>(null);
  const [kahveState, setKahveState] = useState<Record<string, unknown> | null>(null);
  const [kahveError, setKahveError] = useState<string | null>(null);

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

    const orch = new WorldOrchestrator(el);
    orchestratorRef.current = orch;

    const unsubGames = orch.addGameStateListener({
      onGameState: (gameType, tableId, state) => {
        if (gameType === 'okey' || gameType === 'tavla' || gameType === 'pisti' || gameType === 'batak') {
          setKahveTable({ gameType, tableId });
          setKahveState(state);
          setKahveError(null);
        } else if (gameType === 'gokart') {
          setGoKartState(state as unknown as GoKartServerStateView);
        } else if (gameType === 'iceskating') {
          setIceState(state as unknown as IceSkatingServerView);
        } else if (gameType === 'snowball') {
          setSnowballState(state as unknown as SnowballServerState);
        }
      },
      onGameError: (gameType, _tableId, message) => {
        if (gameType === 'okey' || gameType === 'tavla' || gameType === 'pisti' || gameType === 'batak') {
          setKahveError(message);
        }
      },
    });

    const unsubHud = orch.addMinigameHudListener({
      onGoKartHud: (snap) => setGoKartHud(snap),
      onIceHud: (snap) => setIceHud(snap),
      onSnowballHud: (snap) => setSnowballHud(snap),
      onBoxingController: (ctrl) => setBoxingController(ctrl),
    });

    registerGameActions({
      onJoinPlaza: ({ password, nickname: n, avatar }) => orch.joinPlaza(password, n, avatar),
      onLeavePlaza: () => orch.leavePlaza(),
      onSendChat: (text, megaphone) => orch.sendChat(text, megaphone),
      onUseItem: (itemId) => orch.useItem(itemId),
      onUpdateAvatar: (avatar, n) => orch.updateAvatar(avatar, n),
      onSetCameraMode: (mode) => orch.setCameraMode(mode),
      onSelectTripod: (id) => orch.selectTripod(id),
      onPlaceTripod: () => orch.placeTripodCamera(),
      onRemoveTripod: (id) => orch.removeTripodCamera(id),
      onToggleRecording: () => orch.toggleRecording(),
      onSetLensFilter: (f) => orch.setLensFilter(f),
      onSetZoomFov: (fov) => orch.setZoomFov(fov),
      onDeleteClip: (id) => orch.deleteClip(id),
      onTriggerGroupPhoto: () => orch.triggerGroupPhoto(),
      onTriggerMidnightRehearsal: () => orch.triggerMidnightRehearsal(),
      onSetHourOverride: (h) => orch.setHourOverride(h),
      onInteract: () => orch.interact(),
      onSetQualityPreset: (p) => orch.setQualityPreset(p),
      onSetMasterVolume: (v) => orch.setMasterVolume(v),
      onSetSoundMuted: (m) => orch.setSoundMuted(m),
      onMobileMove: (input) => orch.setMobileMove(input),
      onMobileLook: (dx, dy) => orch.applyMobileLook(dx, dy),
      onMobileJump: () => orch.triggerJump(),
      onOpenVenueModal: (venue) => orch.openVenue(venue),
    });

    return () => {
      unsubGames();
      unsubHud();
      orch.dispose();
      orchestratorRef.current = null;
    };
  }, []);

  const handleKahveJoin = (gameType: MiniGameType, tableId: string, preferredSeat?: number) => {
    setKahveError(null);
    orchestratorRef.current?.network.send({
      type: 'game_join',
      gameType,
      tableId,
      preferredSeat,
    });
  };

  const handleKahveLeave = (gameType: MiniGameType, tableId: string) => {
    orchestratorRef.current?.network.send({
      type: 'game_leave',
      gameType,
      tableId,
    });
    setKahveTable(null);
    setKahveState(null);
  };

  const handleKahveAction = (
    gameType: MiniGameType,
    tableId: string,
    payload: Record<string, unknown>
  ) => {
    orchestratorRef.current?.network.send({
      type: 'game_action',
      gameType,
      tableId,
      payload,
    });
  };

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

  return (
    <div style={{ position: 'relative', width: '100vw', height: '100dvh', overflow: 'hidden', background: '#14171C' }}>
      {/* Live 3D NilfCon Meydanı Canvas */}
      <div
        ref={containerRef}
        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }}
      />

      {/* Password-gated Entry Lobby */}
      {!isAuthenticated && <LandingLobby />}

      {/* Active Plaza UI */}
      {isAuthenticated && (
        <>
          <HUD />
          <ChatPanel />
          <InventoryPanel />
          <DirectorStudioOverlay />
          <SettingsModal />
          <MobileControls />
        </>
      )}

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
          onStartRace={() =>
            orchestratorRef.current?.sendGameAction('iceskating', 'iceskating-1', {
              type: 'start_race',
            })
          }
          onToggleReady={() =>
            orchestratorRef.current?.sendGameAction('iceskating', 'iceskating-1', {
              type: 'ready',
            })
          }
          onResetRun={() =>
            orchestratorRef.current?.sendGameAction('iceskating', 'iceskating-1', {
              type: 'reset_run',
            })
          }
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
        <BoxingHUD
          controller={boxingController}
          onExit={handleLeave3DGame}
        />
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
          hasHandWarmer={hasHandWarmer}
          onChargeStart={() => orchestratorRef.current?.startSnowballCharge()}
          onChargeRelease={() => orchestratorRef.current?.releaseSnowballCharge()}
          onChargeCancel={() => orchestratorRef.current?.cancelSnowballCharge()}
          onStartMatch={() =>
            orchestratorRef.current?.sendGameAction('snowball', 'snowball_main', {
              type: 'start_match',
            })
          }
          onRestartMatch={() =>
            orchestratorRef.current?.sendGameAction('snowball', 'snowball_main', {
              type: 'restart_match',
            })
          }
          onSetMode={(mode) =>
            orchestratorRef.current?.sendGameAction('snowball', 'snowball_main', {
              type: 'set_mode',
              mode,
            })
          }
          onSetTeam={(team) =>
            orchestratorRef.current?.sendGameAction('snowball', 'snowball_main', {
              type: 'set_team',
              team,
            })
          }
          onUseHandWarmer={() => orchestratorRef.current?.useItem('el_isiticisi')}
          onLeave={handleLeave3DGame}
        />
      )}

      {/* Avatar Customizer can also open from Lobby before joining */}
      <AvatarCustomizerModal />

      {/* NilfCon Kahvehanesi (Okey, Tavla, Pişti, Batak) */}
      <KahvehaneOverlay
        open={activeGameModal === 'kahvehane'}
        onClose={() => setActiveGameModal(null)}
        onJoinTable={handleKahveJoin}
        onLeaveTable={handleKahveLeave}
        onGameAction={handleKahveAction}
        activeTable={kahveTable}
        gameState={kahveState}
        gameError={kahveError}
        onOrderTea={() => {
          orchestratorRef.current?.sound.playSip();
        }}
      />

      {/* NilfCon Kış Panayırı */}
      <FairgroundGames
        isOpen={activeGameModal === 'fairground'}
        onClose={() => setActiveGameModal(null)}
        currentTickets={getTicketBalance(inventory)}
        onTicketsEarned={(amount) => {
          addItem('panayir_bileti', amount);
          showToast(`+${amount} NilfCon Panayır Bileti kazandın!`);
        }}
      />

      {/* NilfCon Arcade Salonu (Hava Hokeyi & Langırt) */}
      {activeGameModal === 'arcade' && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 60,
            background: 'rgba(10, 13, 18, 0.78)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '12px',
          }}
        >
          <div style={{ display: 'flex', gap: '8px', marginBottom: '10px' }}>
            <button
              className={`nc-btn ${arcadeTab === 'airhockey' ? 'nc-btn-primary' : 'nc-btn-ghost'}`}
              onClick={() => setArcadeTab('airhockey')}
            >
              Hava Hokeyi
            </button>
            <button
              className={`nc-btn ${arcadeTab === 'foosball' ? 'nc-btn-primary' : 'nc-btn-ghost'}`}
              onClick={() => setArcadeTab('foosball')}
            >
              Langırt
            </button>
            <button className="nc-btn nc-btn-ghost" onClick={() => setActiveGameModal(null)}>
              Kapat
            </button>
          </div>
          <div style={{ width: '100%', maxWidth: '760px', maxHeight: '84dvh', overflow: 'auto' }}>
            {arcadeTab === 'airhockey' ? (
              <AirHockeyGame
                network={orchestratorRef.current?.network ?? null}
                playerId={playerId}
                playerName={nickname}
                onClose={() => setActiveGameModal(null)}
              />
            ) : (
              <FoosballGame
                network={orchestratorRef.current?.network ?? null}
                playerId={playerId}
                playerName={nickname}
                onClose={() => setActiveGameModal(null)}
              />
            )}
          </div>
        </div>
      )}

      {/* NilfCon Canlı DJ Sahnesi Konsolu */}
      <DJBoothPanel
        isOpen={isDjPanelOpen}
        network={orchestratorRef.current?.network ?? null}
        soundEngine={orchestratorRef.current?.sound ?? null}
        onClose={() => setIsDjPanelOpen(false)}
        onPadTriggered={(idx) => orchestratorRef.current?.djStage.triggerPadPulse(idx)}
      />
    </div>
  );
};

export default App;
