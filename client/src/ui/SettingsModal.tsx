import React, { useEffect } from 'react';
import { LogOut, RefreshCw, Smartphone, Volume2, VolumeX, X } from 'lucide-react';
import type { QualityPreset } from '@nilfcon/shared';
import {
  getGameActions,
  useGameStore,
  type TouchControlsMode,
} from '@/store/useGameStore';

const QUALITY_OPTIONS: { id: QualityPreset; label: string; desc: string }[] = [
  { id: 'ultra', label: 'Ultra', desc: 'Tam gölge & maksimum atmosfer' },
  { id: 'high', label: 'Yüksek', desc: 'Masaüstü için dengeli detay' },
  { id: 'balanced', label: 'Dengeli', desc: 'Akıcı kare hızı & netlik' },
  { id: 'performance', label: 'Performans', desc: 'Telefon ve düşük donanım' },
];

const TOUCH_MODES: { id: TouchControlsMode; label: string }[] = [
  { id: 'auto', label: 'Otomatik' },
  { id: 'on', label: 'Açık' },
  { id: 'off', label: 'Kapalı' },
];

const KEY_LEGEND: { keys: string; desc: string }[] = [
  { keys: 'W A S D', desc: 'Hareket et' },
  { keys: 'Shift', desc: 'Koş' },
  { keys: 'Space', desc: 'Zıpla' },
  { keys: 'E', desc: 'Etkileşim / Mekâna gir' },
  { keys: '1 – 6', desc: 'Hızlı slot kullan' },
  { keys: 'I', desc: 'Envanter çantası' },
  { keys: 'Enter', desc: 'Sohbeti aç / mesaj gönder' },
  { keys: 'Esc', desc: 'Açık paneli kapat' },
];

export const SettingsModal: React.FC = () => {
  const settingsOpen = useGameStore((s) => s.settingsOpen);
  const qualityPreset = useGameStore((s) => s.qualityPreset);
  const masterVolume = useGameStore((s) => s.masterVolume);
  const soundMuted = useGameStore((s) => s.soundMuted);
  const touchControlsMode = useGameStore((s) => s.touchControlsMode);
  const fps = useGameStore((s) => s.fps);

  const setSettingsOpen = useGameStore((s) => s.setSettingsOpen);
  const setQualityPreset = useGameStore((s) => s.setQualityPreset);
  const setMasterVolume = useGameStore((s) => s.setMasterVolume);
  const toggleSoundMuted = useGameStore((s) => s.toggleSoundMuted);
  const setTouchControlsMode = useGameStore((s) => s.setTouchControlsMode);
  const resetSession = useGameStore((s) => s.resetSession);

  useEffect(() => {
    if (!settingsOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSettingsOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [settingsOpen, setSettingsOpen]);

  if (!settingsOpen) return null;

  const fpsColor = fps >= 50 ? '#4ca97d' : fps >= 30 ? '#d4a259' : '#c24136';

  const handleQuality = (preset: QualityPreset) => {
    setQualityPreset(preset);
    getGameActions().onSetQualityPreset?.(preset);
  };

  const handleVolume = (value: number) => {
    setMasterVolume(value);
    getGameActions().onSetMasterVolume?.(value);
  };

  const handleLeave = () => {
    setSettingsOpen(false);
    getGameActions().onLeavePlaza?.();
    resetSession();
  };

  const handleReconnect = () => {
    setSettingsOpen(false);
    window.location.reload();
  };

  return (
    <div
      className="nc-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) setSettingsOpen(false);
      }}
    >
      <div className="nc-modal nc-modal-sm" role="dialog" aria-modal="true" aria-labelledby="nc-settings-title">
        <div className="nc-modal-header">
          <div>
            <div className="nc-eyebrow" style={{ fontSize: 10 }}>
              NilfCon Tercihleri
            </div>
            <h2 id="nc-settings-title" className="nc-modal-title">
              Ayarlar
            </h2>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div className="nc-badge" title="Anlık kare hızı">
              <span
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: '50%',
                  background: fpsColor,
                }}
              />
              <span className="nc-mono" style={{ fontSize: 11.5 }}>
                {Math.round(fps)} FPS
              </span>
            </div>
            <button
              type="button"
              className="nc-btn nc-btn-ghost nc-btn-icon"
              aria-label="Ayarları kapat"
              onClick={() => setSettingsOpen(false)}
            >
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="nc-modal-body nc-scroll" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          {/* Graphics Quality */}
          <div>
            <div className="nc-label">Grafik Kalitesi</div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              {QUALITY_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={`nc-btn ${qualityPreset === opt.id ? 'nc-btn-active' : 'nc-btn-ghost'}`}
                  style={{
                    flexDirection: 'column',
                    alignItems: 'flex-start',
                    minHeight: 54,
                    padding: '8px 12px',
                    gap: 2,
                    whiteSpace: 'normal',
                    textAlign: 'left',
                  }}
                  onClick={() => handleQuality(opt.id)}
                >
                  <span style={{ fontSize: 13, fontWeight: 700 }}>{opt.label}</span>
                  <span style={{ fontSize: 11, color: 'var(--nc-text-muted)', fontWeight: 400 }}>
                    {opt.desc}
                  </span>
                </button>
              ))}
            </div>
          </div>

          {/* Audio */}
          <div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
              <label htmlFor="nc-master-vol" className="nc-label" style={{ margin: 0 }}>
                Ana Ses: <span className="nc-mono">{Math.round(masterVolume * 100)}%</span>
              </label>
              <button
                type="button"
                className={`nc-btn nc-btn-sm ${soundMuted ? 'nc-btn-crimson' : 'nc-btn-ghost'}`}
                onClick={toggleSoundMuted}
              >
                {soundMuted ? <VolumeX size={13} /> : <Volume2 size={13} />}
                {soundMuted ? 'Sessiz' : 'Ses Açık'}
              </button>
            </div>
            <input
              id="nc-master-vol"
              type="range"
              className="nc-range"
              min={0}
              max={1}
              step={0.01}
              value={masterVolume}
              style={{
                ['--attr-min' as string]: 0,
                ['--attr-max' as string]: 1,
                ['--control-value' as string]: masterVolume,
              }}
              onChange={(e) => handleVolume(Number(e.target.value))}
            />
          </div>

          {/* Touch Controls */}
          <div>
            <div className="nc-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <Smartphone size={13} color="var(--nc-brass)" />
              Mobil Dokunmatik Kontroller
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 6 }}>
              {TOUCH_MODES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  className={`nc-btn nc-btn-sm ${touchControlsMode === m.id ? 'nc-btn-active' : 'nc-btn-ghost'}`}
                  onClick={() => setTouchControlsMode(m.id)}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          {/* Keyboard Controls Legend */}
          <div>
            <div className="nc-label">Klavye Kısayolları</div>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))',
                gap: 6,
                padding: 10,
                borderRadius: 9,
                border: '1px solid var(--nc-border)',
                background: 'rgba(18, 21, 26, 0.55)',
              }}
            >
              {KEY_LEGEND.map((row) => (
                <div
                  key={row.keys}
                  style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12 }}
                >
                  <span className="nc-keycap" style={{ minWidth: 54, fontSize: 10 }}>
                    {row.keys}
                  </span>
                  <span style={{ color: 'var(--nc-text-muted)' }}>{row.desc}</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="nc-modal-footer" style={{ justifyContent: 'space-between' }}>
          <button type="button" className="nc-btn nc-btn-ghost nc-btn-sm" onClick={handleReconnect}>
            <RefreshCw size={13} />
            Yeniden Bağlan
          </button>
          <button type="button" className="nc-btn nc-btn-crimson nc-btn-sm" onClick={handleLeave}>
            <LogOut size={13} />
            Meydandan Ayrıl
          </button>
        </div>
      </div>
    </div>
  );
};
