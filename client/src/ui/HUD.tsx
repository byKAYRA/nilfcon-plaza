import React, { useEffect, useState } from 'react';
import {
  Backpack,
  BookOpen,
  Camera,
  Crown,
  Download,
  MousePointer2,
  Settings,
  Sparkles,
  User,
  Users,
  Video,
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
  const inventory = useGameStore((s) => s.inventory);
  const hotbar = useGameStore((s) => s.hotbar);
  const activeHotbarSlot = useGameStore((s) => s.activeHotbarSlot);
  const soundMuted = useGameStore((s) => s.soundMuted);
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
  const toast = useGameStore((s) => s.toast);

  const setActiveHotbarSlot = useGameStore((s) => s.setActiveHotbarSlot);
  const setInventoryOpen = useGameStore((s) => s.setInventoryOpen);
  const setAvatarModalOpen = useGameStore((s) => s.setAvatarModalOpen);
  const setSettingsOpen = useGameStore((s) => s.setSettingsOpen);
  const setDirectorOpen = useGameStore((s) => s.setDirectorOpen);
  const toggleSoundMuted = useGameStore((s) => s.toggleSoundMuted);
  const setLastGroupPhotoUrl = useGameStore((s) => s.setLastGroupPhotoUrl);
  const showToast = useGameStore((s) => s.showToast);

  // Authoritative UTC+3 tick synced via serverOffsetMs
  const [nowServerMs, setNowServerMs] = useState(() => Date.now() + serverOffsetMs);
  const [isPointerLocked, setIsPointerLocked] = useState(() =>
    typeof document !== 'undefined' ? Boolean(document.pointerLockElement) : false
  );
  const [selectedDance, setSelectedDance] = useState<DanceType | null>(null);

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
    };
    document.addEventListener('pointerlockchange', onPointerLockChange);
    return () => document.removeEventListener('pointerlockchange', onPointerLockChange);
  }, []);

  const countdown = getCountdownSnapshot(nowServerMs);
  const onlineCount = Math.max(
    1,
    Object.values(players).filter((p) => p.connected !== false).length
  );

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

  const anyModalOpen =
    inventoryOpen ||
    avatarModalOpen ||
    settingsOpen ||
    activeGameModal !== null ||
    isDjPanelOpen ||
    active3DGame !== null;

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

      {/* Main Editorial HUD Layer (clean, breathable, >90% viewport open) */}
      <div className="nc-hud">
        {/* Top-Left: Online count, Group Photo, Director Studio, Pointer Lock hint */}
        <div className="nc-hud-top-left">
          <div className="nc-hud-top-row nc-hud-interactive">
            <div className="nc-badge" title="Çevrimiçi katılımcılar">
              <span className="nc-dot-online" />
              <Users size={13} color="var(--nc-brass)" />
              <span className="nc-mono">{onlineCount}</span>
            </div>

            <button
              type="button"
              className="nc-btn nc-btn-primary nc-btn-sm"
              onClick={handleGroupPhoto}
              title="3-2-1 flaşlı toplu fotoğraf çek"
            >
              <Camera size={14} />
              <span className="nc-btn-label-hide-mobile">📸 Toplu Fotoğraf</span>
            </button>

            <button
              type="button"
              className={`nc-btn nc-btn-sm ${directorOpen ? 'nc-btn-active' : 'nc-btn-ghost'}`}
              onClick={() => setDirectorOpen(!directorOpen)}
              title="Yönetmen Stüdyosu & Kamera"
              aria-label="Yönetmen Stüdyosu"
            >
              <Video size={14} />
            </button>
          </div>

          {showPointerHint && (
            <div className="nc-pointer-hint" role="note">
              <MousePointer2 size={12} color="var(--nc-brass)" />
              <span>Tıkla: Fare Kilitle · ESC: İmleç</span>
            </div>
          )}

          {isRecording && (
            <div
              className="nc-badge nc-hud-interactive"
              style={{ borderColor: 'rgba(194, 65, 54, 0.7)', background: 'rgba(42, 16, 14, 0.9)' }}
            >
              <span className="nc-rec-dot" />
              <span className="nc-mono" style={{ fontSize: 11.5 }}>
                KAYIT {formatRecTime(recordingSec)} · {recordingFormatLabel}
              </span>
            </div>
          )}
        </div>

        {/* Top-Center: Slim brass-accented UTC+3 2027 Countdown pill */}
        <div className="nc-hud-top-center">
          <div className="nc-countdown-pill" aria-live="polite">
            <span className="nc-eyebrow" style={{ fontSize: 10 }}>
              {countdown.isNewYear ? '2027' : 'UTC+3'}
            </span>
            <span className={`nc-countdown-value ${countdown.isNewYear ? 'is-newyear' : ''}`}>
              {countdown.isNewYear ? 'MUTLU YILLAR 2027!' : countdown.formatted}
            </span>
            <span className="nc-countdown-meta">
              <span className="nc-mono">{clockShort}</span>
            </span>
          </div>
        </div>

        {/* Top-Right: Minimap + Avatar, Pasaport, Mini-Etkinlik, Ses, Ayarlar */}
        <div className="nc-hud-top-right">
          <div className="nc-hud-top-row nc-hud-interactive">
            <button
              type="button"
              className="nc-btn nc-btn-ghost nc-btn-icon"
              aria-label="İşeme (U tuşuna basılı tut)"
              title="İşeme (Basılı Tut / U)"
              onPointerDown={() => window.dispatchEvent(new CustomEvent('nilfcon:pee', { detail: { active: true } }))}
              onPointerUp={() => window.dispatchEvent(new CustomEvent('nilfcon:pee', { detail: { active: false } }))}
              onPointerLeave={() => window.dispatchEvent(new CustomEvent('nilfcon:pee', { detail: { active: false } }))}
              onPointerCancel={() => window.dispatchEvent(new CustomEvent('nilfcon:pee', { detail: { active: false } }))}
            >
              <span style={{ fontSize: 15, lineHeight: 1 }}>💧</span>
            </button>
            <button
              type="button"
              className="nc-btn nc-btn-ghost nc-btn-icon"
              aria-label="Animasyon Çarkı (B)"
              title="Animasyon Çarkı (B)"
              onClick={() => window.dispatchEvent(new CustomEvent('nilfcon:open-emotes'))}
            >
              <span style={{ fontSize: 15, lineHeight: 1 }}>🕺</span>
            </button>
            <button
              type="button"
              className="nc-btn nc-btn-ghost nc-btn-icon"
              aria-label="Avatar Stüdyosu"
              title="Avatar Stüdyosu"
              onClick={() => setAvatarModalOpen(true)}
            >
              <User size={16} />
            </button>
            <button
              type="button"
              className="nc-btn nc-btn-ghost nc-btn-icon"
              aria-label="Pasaport"
              title="Pasaport"
              onClick={handleOpenPassport}
            >
              <BookOpen size={16} />
            </button>
            <button
              type="button"
              className="nc-btn nc-btn-ghost nc-btn-icon"
              aria-label="Mini-Etkinlik"
              title="Mini-Etkinlik"
              onClick={handleOpenMiniEvent}
            >
              <Sparkles size={16} />
            </button>
            <button
              type="button"
              className="nc-btn nc-btn-ghost nc-btn-icon"
              aria-label={soundMuted ? 'Sesi aç' : 'Sesi kapat'}
              title={soundMuted ? 'Sesi aç' : 'Sesi kapat'}
              onClick={toggleSoundMuted}
            >
              {soundMuted ? <VolumeX size={16} /> : <Volume2 size={16} />}
            </button>
            <button
              type="button"
              className="nc-btn nc-btn-ghost nc-btn-icon"
              aria-label="Ayarlar"
              title="Ayarlar"
              onClick={() => setSettingsOpen(true)}
            >
              <Settings size={16} />
            </button>
          </div>
          <Minimap onClick={() => setSettingsOpen(true)} />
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

          {/* Compact 6-slot Hotbar + Inventory icon (no 2D interaction box!) */}
          <div className="nc-hotbar nc-hud-interactive" role="toolbar" aria-label="Hızlı Erişim Çubuğu">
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
        </div>
      </div>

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
        <div className="nc-toast" role="status" aria-live="polite">
          {toast}
        </div>
      )}
    </>
  );
};
