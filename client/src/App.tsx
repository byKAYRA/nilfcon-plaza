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

type KahvehaneGameType = 'okey' | 'tavla' | 'pisti' | 'batak';

export const App: React.FC = () => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const orchestratorRef = useRef<WorldOrchestrator | null>(null);

  const isAuthenticated = useGameStore((s) => s.isAuthenticated);
  const activeGameModal = useGameStore((s) => s.activeGameModal);
  const isDjPanelOpen = useGameStore((s) => s.isDjPanelOpen);
  const playerId = useGameStore((s) => s.playerId);
  const nickname = useGameStore((s) => s.nickname);
  const inventory = useGameStore((s) => s.inventory);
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
        }
      },
      onGameError: (gameType, _tableId, message) => {
        if (gameType === 'okey' || gameType === 'tavla' || gameType === 'pisti' || gameType === 'batak') {
          setKahveError(message);
        }
      },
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
      onRedeemItem: (itemId, cost) => {
        const s = useGameStore.getState();
        const tickets = getTicketBalance(s.inventory);
        if (tickets < cost) {
          s.showToast('Yeterli panayır biletin yok.');
          return;
        }
        s.consumeItem('panayir_bileti', cost);
        s.addItem(itemId, 1);
        s.showToast('Özel eşya envanterine eklendi!');
      },
    });

    return () => {
      unsubGames();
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
          addItem('cay', 1);
          showToast('Taze ince belli çay envanterine geldi!');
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
