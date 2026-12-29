import React, { useMemo, useState } from 'react';
import type { GameTableSummary, MiniGameType } from '@nilfcon/shared';
import { useGameStore } from '../../store/useGameStore';
import { OkeyGame } from './OkeyGame';
import { TavlaGame } from './TavlaGame';
import { CardGames } from './CardGames';

export type KahvehaneGameType = 'okey' | 'tavla' | 'pisti' | 'batak';

export interface KahvehaneOverlayProps {
  open?: boolean;
  onClose?: () => void;
  onJoinTable?: (gameType: MiniGameType, tableId: string, preferredSeat?: number) => void;
  onLeaveTable?: (gameType: MiniGameType, tableId: string) => void;
  onGameAction?: (gameType: MiniGameType, tableId: string, payload: Record<string, unknown>) => void;
  activeTable?: { gameType: KahvehaneGameType; tableId: string } | null;
  gameState?: Record<string, unknown> | null;
  gameError?: string | null;
  onOrderTea?: () => void;
}

const KAHVEHANE_TYPES: readonly KahvehaneGameType[] = ['okey', 'tavla', 'pisti', 'batak'];

const GAME_META: Record<
  KahvehaneGameType,
  { title: string; subtitle: string; icon: string; playersHint: string; accent: string }
> = {
  okey: {
    title: 'Okey',
    subtitle: '106 taşlı klasik Türk Okeyi · 2×14 (28 yuva) ıstaka & pratik modu',
    icon: '🀄',
    playersHint: '2–4 Gerçek Oyuncu (veya Pratik)',
    accent: '#D4A259',
  },
  tavla: {
    title: 'Tavla',
    subtitle: 'Klasik Türk Tavlası · Zar, bar önceliği, toplama & Mars tespiti',
    icon: '🎲',
    playersHint: '2 Gerçek Oyuncu (veya Aynı Cihaz)',
    accent: '#C24136',
  },
  pisti: {
    title: 'Pişti',
    subtitle: 'Vale süpürme, Pişti (+10), Vale Pişti (+20), 2♣ / 10♦ / A-J hesabı',
    icon: '🃏',
    playersHint: '2 veya 4 Gerçek Oyuncu',
    accent: '#2D5447',
  },
  batak: {
    title: 'İhaleli Batak',
    subtitle: '5–13 ihale, koz seçimi, renk takip ve büyütme kurallı',
    icon: '♠',
    playersHint: '4 Gerçek Oyuncu',
    accent: '#B3ACA0',
  },
};

function playTeaClinkSfx(): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const t = ctx.currentTime;
    // Delicate porcelain saucer + glass spoon clink
    [1920, 2560].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t + i * 0.09);
      gain.gain.setValueAtTime(0.001, t + i * 0.09);
      gain.gain.linearRampToValueAtTime(0.11, t + i * 0.09 + 0.006);
      gain.gain.exponentialRampToValueAtTime(0.001, t + i * 0.09 + 0.28);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t + i * 0.09);
      osc.stop(t + i * 0.09 + 0.3);
    });
    setTimeout(() => {
      ctx.close().catch(() => {});
    }, 520);
  } catch {
    // Ignore
  }
}

export const KahvehaneOverlay: React.FC<KahvehaneOverlayProps> = ({
  open,
  onClose,
  onJoinTable,
  onLeaveTable,
  onGameAction,
  activeTable = null,
  gameState = null,
  gameError = null,
  onOrderTea,
}) => {
  const activeGameModal = useGameStore((s) => s.activeGameModal);
  const setActiveGameModal = useGameStore((s) => s.setActiveGameModal);
  const gameTables = useGameStore((s) => s.gameTables);
  const playerId = useGameStore((s) => s.playerId);
  const inventory = useGameStore((s) => s.inventory);
  const addItem = useGameStore((s) => s.addItem);
  const showToast = useGameStore((s) => s.showToast);

  const [filter, setFilter] = useState<'all' | KahvehaneGameType>('all');
  const [teaCountFeedback, setTeaCountFeedback] = useState(0);

  const isVisible = open !== undefined ? open : activeGameModal === 'kahvehane';

  const teaQty = useMemo(
    () => inventory.find((i) => i.itemId === 'cay')?.qty ?? 0,
    [inventory]
  );

  const tables = useMemo(() => {
    const khTables = gameTables.filter((t): t is GameTableSummary & { gameType: KahvehaneGameType } =>
      (KAHVEHANE_TYPES as readonly string[]).includes(t.gameType)
    );
    if (filter === 'all') return khTables;
    return khTables.filter((t) => t.gameType === filter);
  }, [gameTables, filter]);

  if (!isVisible) return null;

  const handleClose = () => {
    if (onClose) onClose();
    else setActiveGameModal(null);
  };

  const handleOrderTea = () => {
    playTeaClinkSfx();
    addItem('cay', 1);
    setTeaCountFeedback((c) => c + 1);
    onOrderTea?.();
    showToast(`🫖 Tavşan kanı ince belli çay geldi! (Çantan: ${teaQty + 1} adet)`);
  };

  const handleJoin = (gameType: KahvehaneGameType, tableId: string, preferredSeat?: number) => {
    onJoinTable?.(gameType, tableId, preferredSeat);
  };

  const handlePracticeOkey = () => {
    const practiceId = `okey-practice-${(playerId ?? 'misafir').slice(0, 8)}`;
    onJoinTable?.('okey', practiceId, 0);
    // Start practice right after join if parent wires actions
    window.setTimeout(() => {
      onGameAction?.('okey', practiceId, { type: 'start_practice' });
    }, 180);
  };

  const handleLeaveActive = () => {
    if (activeTable) {
      onLeaveTable?.(activeTable.gameType, activeTable.tableId);
    }
  };

  const handleActiveAction = (payload: Record<string, unknown>) => {
    if (activeTable) {
      onGameAction?.(activeTable.gameType, activeTable.tableId, payload);
    }
  };

  return (
    <div
      className="nc-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="NilfCon Kahvehanesi"
    >
      <div
        className="nc-modal"
        style={{
          width: activeTable ? 'min(1080px, 98vw)' : 'min(880px, 96vw)',
          maxHeight: '94dvh',
          background: 'linear-gradient(180deg, #1E1915 0%, #171A1F 100%)',
          border: '1px solid rgba(212, 162, 89, 0.5)',
        }}
      >
        {/* Warm Kahvehane Header */}
        <div
          className="nc-modal-header"
          style={{
            background: 'linear-gradient(90deg, rgba(66, 41, 24, 0.72) 0%, rgba(28, 33, 40, 0.9) 100%)',
            borderBottom: '1px solid rgba(212, 162, 89, 0.28)',
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <span className="nc-eyebrow">NilfCon Yılbaşı Meydanı · Sıcak Kıraathane</span>
            <h2 className="nc-modal-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span aria-hidden="true">🫖</span>
              {activeTable
                ? `${GAME_META[activeTable.gameType].title} Masası`
                : 'NilfCon Kahvehanesi'}
            </h2>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="nc-btn nc-btn-sm"
              style={{
                minHeight: 38,
                background: 'rgba(194, 65, 54, 0.24)',
                borderColor: 'rgba(212, 162, 89, 0.55)',
                color: '#F4EFE6',
              }}
              onClick={handleOrderTea}
            >
              🫖 Çay Söyle ({teaQty})
              {teaCountFeedback > 0 && <span className="nc-mono" style={{ fontSize: 10, color: '#E5BE7E' }}>+</span>}
            </button>

            {activeTable && (
              <button
                type="button"
                className="nc-btn nc-btn-ghost nc-btn-sm"
                style={{ minHeight: 38 }}
                onClick={handleLeaveActive}
              >
                ← Masalara Dön
              </button>
            )}

            <button
              type="button"
              className="nc-btn nc-btn-icon"
              aria-label="Kahvehaneyi kapat"
              onClick={handleClose}
            >
              ✕
            </button>
          </div>
        </div>

        {/* Inline Error Toast inside Modal */}
        {gameError && (
          <div style={{ padding: '8px 16px 0' }}>
            <div className="nc-error-box">⚠ {gameError}</div>
          </div>
        )}

        {/* Body */}
        <div className="nc-modal-body nc-scroll" style={{ padding: activeTable ? '12px 14px' : '16px 20px' }}>
          {activeTable ? (
            <>
              {activeTable.gameType === 'okey' && (
                <OkeyGame
                  state={gameState}
                  playerId={playerId}
                  tableId={activeTable.tableId}
                  onAction={handleActiveAction}
                  onLeave={handleLeaveActive}
                  onOrderTea={handleOrderTea}
                />
              )}
              {activeTable.gameType === 'tavla' && (
                <TavlaGame
                  state={gameState}
                  playerId={playerId}
                  tableId={activeTable.tableId}
                  onAction={handleActiveAction}
                  onLeave={handleLeaveActive}
                />
              )}
              {(activeTable.gameType === 'pisti' || activeTable.gameType === 'batak') && (
                <CardGames
                  state={gameState}
                  playerId={playerId}
                  tableId={activeTable.tableId}
                  gameType={activeTable.gameType}
                  onAction={handleActiveAction}
                  onLeave={handleLeaveActive}
                />
              )}
            </>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              {/* Tea-house Intro + Quick Solo Practice */}
              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                  padding: '12px 16px',
                  borderRadius: 12,
                  background: 'rgba(110, 71, 40, 0.22)',
                  border: '1px solid rgba(212, 162, 89, 0.3)',
                }}
              >
                <div style={{ maxWidth: 500 }}>
                  <div style={{ fontSize: 13.5, fontWeight: 700, color: '#F4EFE6' }}>
                    Gerçek Arkadaşlarla Sıcak Oyun Masaları
                  </div>
                  <div style={{ fontSize: 12.5, color: '#C8BFAE', marginTop: 2, lineHeight: 1.45 }}>
                    Sıfır yapay zeka bot! Tüm masalar gerçek oyuncularla kurulur. Bağlantısı kopan arkadaşın koltuğu 90 saniye boyunca rezerve kalır.
                  </div>
                </div>
                <button
                  type="button"
                  className="nc-btn nc-btn-pine"
                  style={{ minHeight: 42 }}
                  onClick={handlePracticeOkey}
                >
                  🀄 Tek Başına Taş Dizme Pratiği
                </button>
              </div>

              {/* Filter Tabs */}
              <div className="nc-tabs" role="tablist" aria-label="Oyun türleri">
                <button
                  type="button"
                  role="tab"
                  aria-selected={filter === 'all'}
                  className={`nc-tab ${filter === 'all' ? 'nc-tab-active' : ''}`}
                  onClick={() => setFilter('all')}
                >
                  Tüm Masalar
                </button>
                {KAHVEHANE_TYPES.map((gt) => (
                  <button
                    key={gt}
                    type="button"
                    role="tab"
                    aria-selected={filter === gt}
                    className={`nc-tab ${filter === gt ? 'nc-tab-active' : ''}`}
                    onClick={() => setFilter(gt)}
                  >
                    {GAME_META[gt].icon} {GAME_META[gt].title}
                  </button>
                ))}
              </div>

              {/* Table Cards Grid */}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))',
                  gap: 12,
                }}
              >
                {tables.map((table) => {
                  const meta = GAME_META[table.gameType];
                  const isMyTable = table.players.some((p) => p.playerId === playerId);
                  const disconnectedCount = table.players.filter((p) => !p.connected).length;

                  return (
                    <div
                      key={table.tableId}
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 10,
                        padding: 14,
                        borderRadius: 12,
                        background: 'rgba(28, 33, 40, 0.9)',
                        border: isMyTable
                          ? '1.5px solid #D4A259'
                          : '1px solid rgba(244, 239, 230, 0.14)',
                        boxShadow: '0 6px 18px rgba(0, 0, 0, 0.3)',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                        <div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                            <span aria-hidden="true" style={{ fontSize: 18 }}>{meta.icon}</span>
                            <span className="nc-display" style={{ fontSize: 17, fontWeight: 700 }}>
                              {table.label}
                            </span>
                          </div>
                          <div style={{ fontSize: 11.5, color: 'var(--nc-text-muted)', marginTop: 2 }}>
                            {meta.playersHint}
                          </div>
                        </div>

                        <span
                          className="nc-mono"
                          style={{
                            fontSize: 11,
                            fontWeight: 700,
                            padding: '3px 8px',
                            borderRadius: 999,
                            background:
                              table.status === 'playing'
                                ? 'rgba(194, 65, 54, 0.25)'
                                : 'rgba(45, 84, 71, 0.35)',
                            color: table.status === 'playing' ? '#F6B8B2' : '#9FD8BA',
                            border: '1px solid rgba(244, 239, 230, 0.15)',
                          }}
                        >
                          {table.status === 'playing' ? 'Oyunda' : 'Bekliyor'} · {table.players.length}/{table.maxPlayers}
                        </span>
                      </div>

                      <div style={{ fontSize: 12, color: '#BFB8AB', lineHeight: 1.4 }}>
                        {meta.subtitle}
                      </div>

                      {/* Seat Pills */}
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                        {Array.from({ length: table.maxPlayers }, (_, idx) => {
                          const occupant = table.players.find((p) => p.seatIndex === idx);
                          return (
                            <div
                              key={idx}
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 5,
                                padding: '3px 8px',
                                borderRadius: 6,
                                fontSize: 11,
                                background: occupant
                                  ? occupant.connected
                                    ? 'rgba(45, 84, 71, 0.32)'
                                    : 'rgba(194, 65, 54, 0.25)'
                                  : 'rgba(244, 239, 230, 0.05)',
                                border: occupant
                                  ? occupant.connected
                                    ? '1px solid rgba(76, 169, 125, 0.45)'
                                    : '1px solid rgba(194, 65, 54, 0.55)'
                                  : '1px dashed rgba(244, 239, 230, 0.18)',
                                color: occupant ? '#F4EFE6' : 'var(--nc-text-dim)',
                              }}
                            >
                              <span
                                style={{
                                  width: 6,
                                  height: 6,
                                  borderRadius: '50%',
                                  background: occupant ? (occupant.connected ? '#4CA97D' : '#E05A4F') : '#666B75',
                                }}
                              />
                              <span>
                                {occupant
                                  ? occupant.connected
                                    ? occupant.name
                                    : `${occupant.name} · 90sn`
                                  : `Boş #${idx + 1}`}
                              </span>
                            </div>
                          );
                        })}
                      </div>

                      {disconnectedCount > 0 && (
                        <div style={{ fontSize: 11, color: '#F6B8B2' }}>
                          {disconnectedCount} oyuncunun bağlantısı koptu; koltuğu 90 sn rezerve.
                        </div>
                      )}

                      <button
                        type="button"
                        className={`nc-btn ${isMyTable ? 'nc-btn-primary' : 'nc-btn-pine'}`}
                        style={{ minHeight: 42, marginTop: 'auto' }}
                        disabled={!isMyTable && table.players.length >= table.maxPlayers}
                        onClick={() => handleJoin(table.gameType, table.tableId)}
                      >
                        {isMyTable
                          ? 'Masaya Dön'
                          : table.players.length >= table.maxPlayers
                            ? 'Masa Dolu'
                            : table.players.length === 0
                              ? 'Otur & Arkadaşını Bekle'
                              : 'Masaya Katıl'}
                      </button>
                    </div>
                  );
                })}
              </div>

              {tables.length === 0 && (
                <div style={{ padding: 28, textAlign: 'center', color: 'var(--nc-text-muted)', fontSize: 13 }}>
                  Sunucu bağlantısı bekleniyor veya seçili türde masa yok.
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
