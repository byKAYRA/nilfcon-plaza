import React, { useEffect, useRef, useState } from 'react';
import {
  Backpack,
  BookOpen,
  Box,
  Crown,
  Disc3,
  Download,
  Moon,
  MoreHorizontal,
  MousePointer2,
  Music,
  Settings,
  Sparkles,
  Sun,
  User,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  getCountdownSnapshot,
  getItemDef,
  LENS_LABELS,
  VENUES,
  type DanceType,
} from '@nilfcon/shared';
import { getGameActions, useGameStore } from '@/store/useGameStore';
import { Minimap } from '@/ui/Minimap';

const DJ_DANCE_BUTTONS: { id: DanceType; label: string }[] = [
  { id: 'halay', label: 'Halay' },
  { id: 'breakdance', label: 'Break' },
  { id: 'robot', label: 'Robot' },
  { id: 'disco', label: 'Disco' },
  { id: 'kolbasti', label: 'Kolbastı' },
  { id: 'clap', label: 'Alkış' },
];

function formatRecTime(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const mm = String(Math.floor(s / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

export const HUD: React.FC = () => {
  const serverOffsetMs = useGameStore((s) => s.serverOffsetMs);
  const solarState = useGameStore((s) => s.solarState);
  const players = useGameStore((s) => s.players);
  const playerId = useGameStore((s) => s.playerId);
  const activeVenue = useGameStore((s) => s.activeVenue);
  const djState = useGameStore((s) => s.djState);
  const nearDjDeck = useGameStore((s) => s.nearDjDeck);
  const inventory = useGameStore((s) => s.inventory);
  const hotbar = useGameStore((s) => s.hotbar);
  const activeHotbarSlot = useGameStore((s) => s.activeHotbarSlot);
  const soundMuted = useGameStore((s) => s.soundMuted);
  const musicMuted = useGameStore((s) => s.musicMuted);
  const directorOpen = useGameStore((s) => s.directorOpen);
  const lensFilter = useGameStore((s) => s.lensFilter);
  const isRecording = useGameStore((s) => s.isRecording);
  const recordingSec = useGameStore((s) => s.recordingSec);
  const recordingFormatLabel = useGameStore((s) => s.recordingFormatLabel);
  const groupPhotoFlash = useGameStore((s) => s.groupPhotoFlash);
  const groupPhotoCountdown = useGameStore((s) => s.groupPhotoCountdown);
  const lastGroupPhotoUrl = useGameStore((s) => s.lastGroupPhotoUrl);
  const isMobile = useGameStore((s) => s.isMobile);
  const active3DGame = useGameStore((s) => s.active3DGame);
  const activeGameModal = useGameStore((s) => s.activeGameModal);
  const avatarModalOpen = useGameStore((s) => s.avatarModalOpen);
  const settingsOpen = useGameStore((s) => s.settingsOpen);
  const inventoryOpen = useGameStore((s) => s.inventoryOpen);
  const isDjPanelOpen = useGameStore((s) => s.isDjPanelOpen);
  const mapOpen = useGameStore((s) => s.mapOpen);
  const in3DTableMode = useGameStore((s) => s.in3DTableMode);
  const toast = useGameStore((s) => s.toast);

  const setActiveHotbarSlot = useGameStore((s) => s.setActiveHotbarSlot);
  const setInventoryOpen = useGameStore((s) => s.setInventoryOpen);
  const setAvatarModalOpen = useGameStore((s) => s.setAvatarModalOpen);
  const setSettingsOpen = useGameStore((s) => s.setSettingsOpen);
  const setDirectorOpen = useGameStore((s) => s.setDirectorOpen);
  const setIsDjPanelOpen = useGameStore((s) => s.setIsDjPanelOpen);
  const setMapOpen = useGameStore((s) => s.setMapOpen);
  const toggleSoundMuted = useGameStore((s) => s.toggleSoundMuted);
  const toggleMusicMuted = useGameStore((s) => s.toggleMusicMuted);
  const setLastGroupPhotoUrl = useGameStore((s) => s.setLastGroupPhotoUrl);
  const showToast = useGameStore((s) => s.showToast);

  // Authoritative UTC+3 tick synced via serverOffsetMs
  const [nowServerMs, setNowServerMs] = useState(() => Date.now() + serverOffsetMs);
  const [isPointerLocked, setIsPointerLocked] = useState(() =>
    typeof document !== 'undefined' ? Boolean(document.pointerLockElement) : false
  );
  const [selectedDance, setSelectedDance] = useState<DanceType | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const [playersOpen, setPlayersOpen] = useState(false);
  const moreRef = useRef<HTMLDivElement | null>(null);
  const playersRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setNowServerMs(Date.now() + serverOffsetMs);
    const id = window.setInterval(() => {
      setNowServerMs(Date.now() + serverOffsetMs);
    }, 500);
    return () => window.clearInterval(id);
  }, [serverOffsetMs]);

  useEffect(() => {
    const onPointerLockChange = () => {
      setIsPointerLocked(Boolean(document.pointerLockElement));
      if (document.pointerLockElement) {
        setMoreOpen(false);
        setPlayersOpen(false);
      }
    };
    document.addEventListener('pointerlockchange', onPointerLockChange);
    return () => document.removeEventListener('pointerlockchange', onPointerLockChange);
  }, []);

  useEffect(() => {
    if (!moreOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (moreRef.current && !moreRef.current.contains(e.target as Node)) {
        setMoreOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMoreOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [moreOpen]);

  useEffect(() => {
    if (!playersOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (playersRef.current && !playersRef.current.contains(e.target as Node)) {
        setPlayersOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPlayersOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [playersOpen]);

  const countdown = getCountdownSnapshot(nowServerMs);
  const onlinePlayers = Object.values(players).filter((p) => p.connected !== false);
  const onlineCount = Math.max(1, onlinePlayers.length);

  const myPlayer = playerId ? players[playerId] : undefined;
  const myPrestige = myPlayer?.prestige ?? 0;

  const isNearDjStage = (() => {
    if (activeVenue === 'dj_stage') return true;
    if (!myPlayer) return false;
    const dx = myPlayer.position.x - VENUES.dj_stage.center.x;
    const dz = myPlayer.position.z - VENUES.dj_stage.center.z;
    const r = VENUES.dj_stage.radius + 4;
    return dx * dx + dz * dz <= r * r;
  })();

  const canForceTakeover =
    djState.activeDjId !== null &&
    djState.activeDjId !== playerId &&
    myPrestige > djState.activeDjPrestige;

  const isDjLockedByOther = djState.activeDjId !== null && djState.activeDjId !== playerId;
  const canOpenDjControls = nearDjDeck && !isDjLockedByOther;

  const anyModalOpen =
    inventoryOpen ||
    avatarModalOpen ||
    settingsOpen ||
    activeGameModal !== null ||
    isDjPanelOpen ||
    mapOpen ||
    in3DTableMode ||
    active3DGame !== null;

  const hidePlazaHudFor3DGame = active3DGame !== null;
  const showPointerHint = !isMobile && !isPointerLocked && !anyModalOpen;
  const showDjStrip = isNearDjStage && !anyModalOpen;
  const activeDanceId = (myPlayer?.activeDance as DanceType | null | undefined) ?? selectedDance;

  const handleGroupPhoto = () => {
    const fn = getGameActions().onTriggerGroupPhoto;
    if (fn) {
      fn();
    } else {
      showToast('Toplu fotoğraf hazırlanıyor…');
    }
  };

  const handleOpenPassport = () => {
    window.dispatchEvent(new CustomEvent('nilfcon:open-passport', { cancelable: true }));
  };

  const handleToggleDayNight = () => {
    const nextHour = solarState.isDaylight ? 22.5 : 13.0;
    getGameActions().onSetHourOverride?.(nextHour);
    showToast(nextHour === 13.0 ? '☀️ Gündüz moduna geçildi' : '🌙 Gece moduna geçildi', 1800);
  };

  const handleOpenMiniEvent = () => {
    window.dispatchEvent(new CustomEvent('nilfcon:open-mini-event', { cancelable: true }));
  };

  const handleDanceClick = (dance: DanceType) => {
    setSelectedDance(dance);
    window.dispatchEvent(new CustomEvent('nilfcon:dance', { detail: { dance } }));
  };

  const handleForceTakeover = () => {
    window.dispatchEvent(new CustomEvent('nilfcon:dj-takeover'));
  };

  const handleHotbarClick = (slotIndex: number, itemId: string | null) => {
    setActiveHotbarSlot(slotIndex);
    if (itemId) {
      getGameActions().onUseItem?.(itemId);
    }
  };

  const getQty = (itemId: string): number =>
    inventory.find((s) => s.itemId === itemId)?.qty ?? 0;

  const clockShort =
    solarState.turkeyClockText !== '--:--:--'
      ? solarState.turkeyClockText.slice(0, 5)
      : countdown.turkeyClockText.slice(0, 5);

  return (
    <>
      {/* Honest Camera Lens Overlays */}
      {lensFilter !== 'natural' && (
        <div
          className={`nc-lens-overlay nc-lens-${lensFilter}`}
          aria-hidden="true"
        >
          {lensFilter === 'vhs' && (
            <div className="nc-lens-vhs-stamp">
              SP · {countdown.turkeyClockText} UTC+3 · {LENS_LABELS.vhs.toUpperCase()}
            </div>
          )}
        </div>
      )}

      {/* Main Editorial HUD Layer (hidden while a dedicated 3D Minigame HUD owns the viewport) */}
      {!hidePlazaHudFor3DGame && (
      <div className="nc-hud">
        {/* Top-Left: Minimal Online badge + Fotoğraf + Stüdyo */}
        <div className="nc-hud-top-left">
          <div className="nc-hud-top-row nc-hud-interactive">
            <div ref={playersRef} style={{ position: 'relative' }}>
              <button
                type="button"
                className="nc-badge"
                title="Çevrimiçi katılımcıları göster"
                aria-label={`Çevrimiçi katılımcılar (${onlineCount})`}
                aria-expanded={playersOpen}
                aria-haspopup="listbox"
                onClick={() => setPlayersOpen((v) => !v)}
                style={{
                  cursor: 'pointer',
                  borderColor: playersOpen ? 'var(--nc-brass)' : undefined,
                }}
              >
                <span className="nc-dot-online" />
                <Users size={12} color="var(--nc-brass)" />
                <span className="nc-mono">{onlineCount}</span>
              </button>

              {playersOpen && (
                <div
                  className="nc-panel nc-scroll"
                  role="listbox"
                  aria-label="Çevrimiçi Oyuncular"
                  style={{
                    position: 'absolute',
                    top: 'calc(100% + 6px)',
                    left: 0,
                    minWidth: 185,
                    maxWidth: 250,
                    maxHeight: 240,
                    overflowY: 'auto',
                    padding: 8,
                    zIndex: 40,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 4,
                  }}
                >
                  <div
                    style={{
                      fontSize: 10.5,
                      fontWeight: 700,
                      letterSpacing: '0.08em',
                      textTransform: 'uppercase',
                      color: 'var(--nc-brass)',
                      padding: '2px 6px 5px',
                      borderBottom: '1px solid var(--nc-border)',
                    }}
                  >
                    Çevrimiçi ({onlineCount})
                  </div>
                  {onlinePlayers.length > 0 ? (
                    onlinePlayers.map((p) => {
                      const isMe = p.id === playerId;
                      return (
                        <div
                          key={p.id}
                          role="option"
                          aria-selected={isMe}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 7,
                            padding: '4px 6px',
                            borderRadius: 6,
                            fontSize: 12,
                            background: isMe ? 'rgba(212, 162, 89, 0.12)' : 'transparent',
                          }}
                        >
                          <span className="nc-dot-online" style={{ flexShrink: 0 }} />
                          <span
                            style={{
                              color: p.avatar?.nametagColor || 'var(--nc-text)',
                              fontWeight: isMe ? 700 : 500,
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {p.name || 'NilfCon Gezgini'}
                            {isMe ? ' (Sen)' : ''}
                          </span>
                        </div>
                      );
                    })
                  ) : (
                    <div style={{ padding: '4px 6px', fontSize: 12, color: 'var(--nc-text-muted)' }}>
                      Henüz çevrimiçi oyuncu yok
                    </div>
                  )}
                </div>
              )}
            </div>

            <button
              type="button"
              className="nc-hud-pill-btn nc-hud-pill-brass"
              onClick={handleGroupPhoto}
              title="3-2-1 flaşlı toplu fotoğraf çek"
              aria-label="Toplu Fotoğraf"
            >
              <span className="nc-hud-emoji" aria-hidden="true">📸</span>
              <span className="nc-btn-label-hide-mobile">Fotoğraf</span>
            </button>

            <button
              type="button"
              className={`nc-hud-pill-btn ${directorOpen ? 'is-active' : ''}`}
              onClick={() => setDirectorOpen(!directorOpen)}
              title="Yönetmen Stüdyosu & Kamera"
              aria-label="Yönetmen Stüdyosu"
              aria-pressed={directorOpen}
            >
              <span className="nc-hud-emoji" aria-hidden="true">🎥</span>
              <span className="nc-btn-label-hide-mobile">Stüdyo</span>
            </button>
          </div>

          {showPointerHint && (
            <div className="nc-pointer-hint" role="note">
              <MousePointer2 size={11} color="var(--nc-brass)" />
              <span>Tıkla: Fare Kilitle · ESC: İmleç</span>
            </div>
          )}

          {isRecording && (
            <div className="nc-badge nc-badge-rec nc-hud-interactive">
              <span className="nc-rec-dot" />
              <span className="nc-mono">
                KAYIT {formatRecTime(recordingSec)} · {recordingFormatLabel}
              </span>
            </div>
          )}
        </div>

        {/* Top-Center: Ultra-slim crisp UTC+3 2027 Countdown pill */}
        <div className="nc-hud-top-center">
          <div className="nc-countdown-pill" aria-live="polite">
            <span className="nc-countdown-tag">
              {countdown.isNewYear ? '2027' : 'UTC+3'}
            </span>
            <span className={`nc-countdown-value ${countdown.isNewYear ? 'is-newyear' : ''}`}>
              {countdown.isNewYear ? 'MUTLU YILLAR 2027!' : countdown.formatted}
            </span>
            <span className="nc-countdown-meta nc-mono">{clockShort}</span>
          </div>
        </div>

        {/* Top-Right: 3 high-frequency actions (Emote, Pee, Ayarlar) + collapsible "Diğer" tray + Minimap */}
        <div className="nc-hud-top-right">
          <div className="nc-hud-top-right-anchor nc-hud-interactive" ref={moreRef}>
            <div className="nc-hud-action-strip" role="toolbar" aria-label="Hızlı Araçlar">
              <button
                type="button"
                className="nc-hud-icon-btn"
                aria-label={solarState.isDaylight ? 'Gece moduna geç' : 'Gündüz moduna geç'}
                title={solarState.isDaylight ? 'Gece Moduna Geç' : 'Gündüz Moduna Geç'}
                onClick={handleToggleDayNight}
              >
                {solarState.isDaylight ? <Sun size={15} color="#FFD266" /> : <Moon size={15} color="#A7C3E8" />}
              </button>

              {canOpenDjControls && (
                <button
                  type="button"
                  className={`nc-hud-icon-btn ${isDjPanelOpen ? 'is-active' : ''}`}
                  aria-label="DJ Kontrol Paneli"
                  title="DJ Kontrol Paneli (UI / 3D Masa)"
                  onClick={() => {
                    setMoreOpen(false);
                    if (isDjPanelOpen) setIsDjPanelOpen(false);
                    else getGameActions().onOpenDjPanel?.();
                  }}
                >
                  <Disc3 size={15} />
                </button>
              )}

              <button
                type="button"
                className="nc-hud-icon-btn"
                aria-label="Animasyon Çarkı (B)"
                title="Emote Çarkı (B)"
                onClick={() => {
                  setMoreOpen(false);
                  window.dispatchEvent(new CustomEvent('nilfcon:open-emotes'));
                }}
              >
                <span className="nc-hud-emoji" aria-hidden="true">🕺</span>
              </button>

              <button
                type="button"
                className="nc-hud-icon-btn"
                aria-label="İşeme (U tuşuna basılı tut)"
                title="İşeme (Basılı Tut / U)"
                onPointerDown={() => window.dispatchEvent(new CustomEvent('nilfcon:pee', { detail: { active: true } }))}
                onPointerUp={() => window.dispatchEvent(new CustomEvent('nilfcon:pee', { detail: { active: false } }))}
                onPointerLeave={() => window.dispatchEvent(new CustomEvent('nilfcon:pee', { detail: { active: false } }))}
                onPointerCancel={() => window.dispatchEvent(new CustomEvent('nilfcon:pee', { detail: { active: false } }))}
              >
                <span className="nc-hud-emoji" aria-hidden="true">💧</span>
              </button>

              <button
                type="button"
                className={`nc-hud-icon-btn ${settingsOpen ? 'is-active' : ''}`}
                aria-label="Menü ve Ayarlar"
                title="Menü / Ayarlar"
                onClick={() => {
                  setMoreOpen(false);
                  setSettingsOpen(true);
                }}
              >
                <Settings size={15} />
              </button>

              <span className="nc-hud-strip-sep" aria-hidden="true" />

              <button
                type="button"
                className={`nc-hud-more-btn ${moreOpen ? 'is-open' : ''}`}
                aria-label="Diğer araçlar"
                aria-expanded={moreOpen}
                aria-haspopup="menu"
                title="Diğer (Avatar, Pasaport, Mini-Etkinlik, Ses)"
                onClick={() => setMoreOpen((v) => !v)}
              >
                <MoreHorizontal size={15} />
                <span className="nc-btn-label-hide-mobile">Diğer</span>
                {soundMuted && <span className="nc-hud-muted-dot" title="Ses kapalı" />}
              </button>
            </div>

            {moreOpen && (
              <div className="nc-hud-more-popover" role="menu" aria-label="Diğer Araçlar">
                <button
                  type="button"
                  role="menuitem"
                  className="nc-hud-more-item"
                  onClick={() => {
                    setMoreOpen(false);
                    setAvatarModalOpen(true);
                  }}
                >
                  <User size={14} className="nc-hud-more-icon" />
                  <span>Avatar</span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  className="nc-hud-more-item"
                  onClick={() => {
                    setMoreOpen(false);
                    handleOpenPassport();
                  }}
                >
                  <BookOpen size={14} className="nc-hud-more-icon" />
                  <span>Pasaport</span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  className="nc-hud-more-item"
                  onClick={() => {
                    setMoreOpen(false);
                    handleOpenMiniEvent();
                  }}
                >
                  <Sparkles size={14} className="nc-hud-more-icon" />
                  <span>Mini-Etkinlik</span>
                </button>

                {canOpenDjControls && (
                  <>
                    <button
                      type="button"
                      role="menuitem"
                      className="nc-hud-more-item"
                      onClick={() => {
                        setMoreOpen(false);
                        getGameActions().onOpen3DDjDeck?.();
                      }}
                    >
                      <Box size={14} className="nc-hud-more-icon" />
                      <span>3D DJ Masası</span>
                    </button>

                    <button
                      type="button"
                      role="menuitem"
                      className="nc-hud-more-item"
                      onClick={() => {
                        setMoreOpen(false);
                        getGameActions().onOpenDjPanel?.();
                      }}
                    >
                      <Disc3 size={14} className="nc-hud-more-icon" />
                      <span>DJ Paneli (UI)</span>
                    </button>
                  </>
                )}

                <div className="nc-hud-more-divider" />

                <button
                  type="button"
                  role="menuitem"
                  className={`nc-hud-more-item ${musicMuted ? 'is-muted' : ''}`}
                  onClick={toggleMusicMuted}
                >
                  <Music size={14} className="nc-hud-more-icon" />
                  <span>{musicMuted ? 'Müzik: Kapalı' : 'Müzik: Açık'}</span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  className={`nc-hud-more-item ${soundMuted ? 'is-muted' : ''}`}
                  onClick={toggleSoundMuted}
                >
                  {soundMuted ? (
                    <VolumeX size={14} className="nc-hud-more-icon" />
                  ) : (
                    <Volume2 size={14} className="nc-hud-more-icon" />
                  )}
                  <span>{soundMuted ? 'Ses: Kapalı' : 'Ses: Açık'}</span>
                </button>
              </div>
            )}
          </div>

          <Minimap
            onClick={() => {
              if (document.pointerLockElement) document.exitPointerLock();
              setMapOpen(true);
            }}
          />
        </div>

        {/* Bottom-Center: Minimal 1-line DJ Dance & Prestige strip (near DJ stage) + 6-Slot Hotbar */}
        <div className="nc-hud-bottom-center">
          {showDjStrip && (
            <div className="nc-dj-strip nc-hud-interactive" role="toolbar" aria-label="DJ Dans ve Prestij">
              <div className="nc-dj-strip-dances">
                {DJ_DANCE_BUTTONS.map((d) => {
                  const active = activeDanceId === d.id;
                  return (
                    <button
                      key={d.id}
                      type="button"
                      className={`nc-dj-dance-btn ${active ? 'is-active' : ''}`}
                      onClick={() => handleDanceClick(d.id)}
                    >
                      {d.label}
                    </button>
                  );
                })}
              </div>

              <div className="nc-dj-strip-divider" />

              <div className="nc-dj-prestige" title="Dans Prestij Puanı">
                <Crown size={12} color="var(--nc-brass)" />
                <span className="nc-mono">{myPrestige}</span>
                {djState.activeDjId && (
                  <span className="nc-dj-prestige-sep">
                    / <span className="nc-mono">{djState.activeDjPrestige}</span>
                  </span>
                )}
              </div>

              {canOpenDjControls && (
                <>
                  <button
                    type="button"
                    className="nc-dj-dance-btn"
                    title="3D DJ Masasını tam önüne aç"
                    onClick={() => getGameActions().onOpen3DDjDeck?.()}
                  >
                    3D Masa
                  </button>
                  <button
                    type="button"
                    className="nc-dj-dance-btn"
                    title="2D DJ Kontrol Panelini aç"
                    onClick={() => getGameActions().onOpenDjPanel?.()}
                  >
                    DJ UI
                  </button>
                </>
              )}

              {canForceTakeover && (
                <button
                  type="button"
                  className="nc-btn nc-btn-crimson nc-btn-sm nc-dj-takeover-btn"
                  onClick={handleForceTakeover}
                >
                  Zorla Devral
                </button>
              )}
            </div>
          )}

          {/* Compact 6-slot Hotbar + Empty-Hand (0) + Inventory icon — hidden while at DJ desk / 3D table mode! */}
          {!in3DTableMode && !isDjPanelOpen && (
          <div className="nc-hotbar nc-hud-interactive" role="toolbar" aria-label="Hızlı Erişim Çubuğu">
            <button
              type="button"
              className={`nc-hotbar-slot ${activeHotbarSlot === null ? 'is-active' : ''}`}
              title="El Boş (0) — Elindeki eşyayı bırak"
              aria-label="El Boş"
              onClick={() => {
                setActiveHotbarSlot(null);
                getGameActions().onUnequipItem?.();
              }}
            >
              <span className="nc-hotbar-num">0</span>
              <span className="nc-hotbar-icon" aria-hidden="true" style={{ fontSize: 15 }}>
                ✋
              </span>
            </button>
            {hotbar.map((itemId, idx) => {
              const def = getItemDef(itemId);
              const qty = itemId ? getQty(itemId) : 0;
              const active = idx === activeHotbarSlot;
              return (
                <button
                  key={idx}
                  type="button"
                  className={`nc-hotbar-slot ${active ? 'is-active' : ''}`}
                  title={def ? `${def.name} (${idx + 1})` : `Boş Slot (${idx + 1})`}
                  aria-label={
                    def
                      ? `${def.name}, ${def.consumable ? qty + ' adet' : 'ekipman'}`
                      : `Boş slot ${idx + 1}`
                  }
                  onClick={() => handleHotbarClick(idx, itemId)}
                >
                  <span className="nc-hotbar-num">{idx + 1}</span>
                  {def ? (
                    <>
                      <span className="nc-hotbar-icon" aria-hidden="true">
                        {def.icon}
                      </span>
                      {def.consumable && <span className="nc-hotbar-qty">{qty}</span>}
                    </>
                  ) : (
                    <span style={{ fontSize: 10, color: 'var(--nc-text-dim)' }}>·</span>
                  )}
                </button>
              );
            })}

            <div className="nc-hotbar-divider" />

            <button
              type="button"
              className="nc-hotbar-slot"
              title="Envanter Çantası (I)"
              aria-label="Envanter Çantasını Aç"
              onClick={() => setInventoryOpen(true)}
            >
              <Backpack size={18} color="var(--nc-brass)" />
            </button>
          </div>
          )}
        </div>
      </div>
      )}

      {/* Group Photo 3-2-1 Countdown Overlay */}
      {groupPhotoCountdown !== null && groupPhotoCountdown > 0 && (
        <div className="nc-photo-countdown" role="status" aria-live="assertive">
          <div className="nc-eyebrow" style={{ marginBottom: 4 }}>
            NilfCon Toplu Fotoğraf
          </div>
          <div className="nc-photo-countdown-num">{groupPhotoCountdown}</div>
        </div>
      )}

      {/* Group Photo White Flash */}
      {groupPhotoFlash && <div className="nc-photo-flash" aria-hidden="true" />}

      {/* Captured Photo Thumbnail Toast */}
      {lastGroupPhotoUrl && (
        <div className="nc-photo-toast" role="status">
          <img src={lastGroupPhotoUrl} alt="Son çekilen toplu fotoğraf" className="nc-photo-thumb" />
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span style={{ fontSize: 12, fontWeight: 700 }}>Fotoğraf Hazır!</span>
            <div style={{ display: 'flex', gap: 6 }}>
              <a
                href={lastGroupPhotoUrl}
                download={`nilfcon-2027-toplu-${Date.now()}.png`}
                className="nc-btn nc-btn-primary nc-btn-sm"
                style={{ textDecoration: 'none', minHeight: 26, fontSize: 11 }}
              >
                <Download size={12} />
                İndir
              </a>
              <button
                type="button"
                className="nc-btn nc-btn-ghost nc-btn-sm"
                style={{ minHeight: 26, padding: '0 6px' }}
                aria-label="Fotoğraf bildirimini kapat"
                onClick={() => setLastGroupPhotoUrl(null)}
              >
                <X size={13} />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Global Toast */}
      {toast && (
        <div
          className="nc-toast"
          role="status"
          aria-live="polite"
          style={{ top: 'calc(124px + var(--nc-safe-top))' }}
        >
          {toast}
        </div>
      )}
    </>
  );
};
