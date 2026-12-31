import React, { useEffect, useState } from 'react';
import {
  Box,
  Crown,
  Disc3,
  Pause,
  Play,
  Radio,
  Sparkles,
  Volume2,
  Wind,
  X,
  Youtube,
} from 'lucide-react';
import { getGameActions, useGameStore } from '@/store/useGameStore';

const TRACKS: { id: string; label: string; bpm: number }[] = [
  { id: 'nilfcon_synthwave', label: 'Synthwave', bpm: 118 },
  { id: 'winter_lofi', label: 'Kış Lo-Fi', bpm: 84 },
  { id: 'bosphorus_disco', label: 'Boğaz Disco', bpm: 124 },
  { id: 'midnight_techno', label: 'Midnight Techno', bpm: 132 },
];

const TEMPO_STEPS: { rate: number; bpm: number; label: string }[] = [
  { rate: 0.8, bpm: 96, label: '0.8×' },
  { rate: 1.0, bpm: 118, label: '1.0×' },
  { rate: 1.25, bpm: 148, label: '1.25×' },
];

const FX_PADS: { idx: number; label: string; color: string }[] = [
  { idx: 0, label: 'KICK', color: '#D4A259' },
  { idx: 4, label: 'CLAP', color: '#E07A5F' },
  { idx: 2, label: 'HAT', color: '#4C8E78' },
  { idx: 10, label: 'DUM', color: '#E8C27A' },
  { idx: 5, label: 'TEK', color: '#2D5447' },
  { idx: 6, label: 'SUB', color: '#C24136' },
  { idx: 12, label: 'HORN', color: '#E07A5F' },
  { idx: 14, label: 'RISE', color: '#F4EFE6' },
];

export const DJPanel: React.FC = () => {
  const isDjPanelOpen = useGameStore((s) => s.isDjPanelOpen);
  const djState = useGameStore((s) => s.djState);
  const nearDjDeck = useGameStore((s) => s.nearDjDeck);
  const playerId = useGameStore((s) => s.playerId);
  const players = useGameStore((s) => s.players);
  const setIsDjPanelOpen = useGameStore((s) => s.setIsDjPanelOpen);

  const [ytUrl, setYtUrl] = useState('');

  useEffect(() => {
    if (!isDjPanelOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        getGameActions().onLeaveDjBooth?.();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isDjPanelOpen]);

  const isOccupiedByOther = Boolean(djState.activeDjId && djState.activeDjId !== playerId);
  if (!isDjPanelOpen || !nearDjDeck || isOccupiedByOther) return null;

  const actions = getGameActions();
  const isMine = Boolean(djState.activeDjId && djState.activeDjId === playerId);
  const isEmpty = !djState.activeDjId;
  const myPrestige = (playerId ? players[playerId]?.prestige : 0) ?? 0;
  const canTakeover = !isEmpty && !isMine && myPrestige > djState.activeDjPrestige;

  const handleYouTubePlay = (e: React.FormEvent) => {
    e.preventDefault();
    if (!ytUrl.trim()) return;
    actions.onDjSetYouTube?.(ytUrl.trim());
    setYtUrl('');
  };

  return (
    <div
      className="nc-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          actions.onCloseDjPanel ? actions.onCloseDjPanel() : setIsDjPanelOpen(false);
        }
      }}
    >
      <div
        className="nc-modal"
        style={{ width: 'min(560px, 95vw)', maxHeight: '90dvh' }}
        role="dialog"
        aria-modal="true"
        aria-labelledby="nc-dj-ui-title"
      >
        <div className="nc-modal-header">
          <div>
            <div className="nc-eyebrow" style={{ fontSize: 10 }}>
              NilfCon Canlı DJ Kabini
            </div>
            <h2 id="nc-dj-ui-title" className="nc-modal-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Disc3 size={18} color="var(--nc-brass)" />
              DJ Kontrol Paneli
            </h2>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button
              type="button"
              className="nc-btn nc-btn-sm nc-btn-primary"
              title="3D DJ Masasını tam önüne aç"
              onClick={() => actions.onOpen3DDjDeck?.()}
            >
              <Box size={13} />
              3D Masayı Önüme Aç
            </button>
            <button
              type="button"
              className="nc-btn nc-btn-ghost nc-btn-icon"
              aria-label="DJ panelini kapat"
              onClick={() => (actions.onCloseDjPanel ? actions.onCloseDjPanel() : setIsDjPanelOpen(false))}
            >
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="nc-modal-body nc-scroll" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {/* Booth status & Claim/Release */}
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              padding: '10px 12px',
              borderRadius: 10,
              border: '1px solid var(--nc-border-strong)',
              background: 'rgba(18, 21, 26, 0.72)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
              <Radio size={15} color={djState.isPlaying ? '#4ca97d' : 'var(--nc-brass)'} />
              <div>
                <strong>
                  {isEmpty
                    ? 'DJ Kabini Boş'
                    : isMine
                    ? 'Kabin Sende!'
                    : `Aktif DJ: ${djState.activeDjName}`}
                </strong>
                <div style={{ fontSize: 11, color: 'var(--nc-text-muted)' }}>
                  {djState.mode === 'youtube' && djState.youtubeTitle
                    ? `YouTube: ${djState.youtubeTitle}`
                    : `Set: ${TRACKS.find((t) => t.id === djState.trackId)?.label ?? djState.trackId}`}
                  {' · '}
                  {djState.isPlaying ? 'Çalıyor' : 'Duraklatıldı'}
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', gap: 6 }}>
              {isEmpty && (
                <button type="button" className="nc-btn nc-btn-sm nc-btn-primary" onClick={() => actions.onDjClaim?.()}>
                  Kabini Al
                </button>
              )}
              {isMine && (
                <button
                  type="button"
                  className="nc-btn nc-btn-sm nc-btn-ghost"
                  onClick={() => (actions.onLeaveDjBooth ? actions.onLeaveDjBooth() : actions.onDjRelease?.())}
                >
                  Kabini Bırak [ESC]
                </button>
              )}
              {!isEmpty && !isMine && (
                <button
                  type="button"
                  className={`nc-btn nc-btn-sm ${canTakeover ? 'nc-btn-primary' : 'nc-btn-ghost'}`}
                  onClick={() => actions.onDjTakeover?.()}
                >
                  <Crown size={12} />
                  Zorla Devral ({myPrestige}/{djState.activeDjPrestige})
                </button>
              )}
            </div>
          </div>

          {/* Main Transport: Play/Pause + Scratch */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <button
              type="button"
              className={`nc-btn ${djState.isPlaying ? 'nc-btn-crimson' : 'nc-btn-primary'}`}
              style={{ minHeight: 44 }}
              onClick={() => actions.onDjUpdate?.({ isPlaying: !djState.isPlaying })}
            >
              {djState.isPlaying ? <Pause size={16} /> : <Play size={16} />}
              {djState.isPlaying ? 'Duraklat' : 'Çal / Başlat'}
            </button>

            <button
              type="button"
              className="nc-btn nc-btn-active"
              style={{ minHeight: 44 }}
              onClick={() => actions.onDjScratch?.()}
            >
              <Disc3 size={16} />
              Scratch! (Plak Çiz)
            </button>
          </div>

          {/* YouTube Link */}
          <form onSubmit={handleYouTubePlay} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div className="nc-label" style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 0 }}>
              <Youtube size={14} color="#e05246" />
              YouTube Şarkı Linki (Açıldığında tema müziği otomatik kapanır)
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <input
                type="url"
                className="nc-input"
                placeholder="https://www.youtube.com/watch?v=..."
                value={ytUrl}
                onChange={(e) => setYtUrl(e.target.value)}
                style={{ flex: 1 }}
              />
              <button type="submit" className="nc-btn nc-btn-primary nc-btn-sm">
                YouTube Çal
              </button>
            </div>
          </form>

          {/* Preset Tracks */}
          <div>
            <div className="nc-label">Hazır DJ Setleri</div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
              {TRACKS.map((t) => {
                const active = djState.mode !== 'youtube' && djState.trackId === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    className={`nc-btn nc-btn-sm ${active ? 'nc-btn-active' : 'nc-btn-ghost'}`}
                    onClick={() =>
                      actions.onDjUpdate?.({
                        mode: 'preset',
                        trackId: t.id,
                        bpm: t.bpm,
                        isPlaying: true,
                      })
                    }
                  >
                    <span>{t.label}</span>
                    <span className="nc-mono" style={{ fontSize: 10, opacity: 0.7 }}>
                      {t.bpm} BPM
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Sliders: Volume, Crossfader, Low-Pass, Tempo */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div>
              <div className="nc-label" style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <Volume2 size={12} /> DJ Ses
                </span>
                <span className="nc-mono">{Math.round(djState.volume * 100)}%</span>
              </div>
              <input
                type="range"
                className="nc-range"
                min={0}
                max={1}
                step={0.02}
                value={djState.volume}
                onChange={(e) => actions.onDjUpdate?.({ volume: Number(e.target.value) })}
              />
            </div>

            <div>
              <div className="nc-label" style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>Crossfader (A ↔ B)</span>
                <span className="nc-mono">{djState.crossfader.toFixed(2)}</span>
              </div>
              <input
                type="range"
                className="nc-range"
                min={-1}
                max={1}
                step={0.05}
                value={djState.crossfader}
                onChange={(e) => actions.onDjUpdate?.({ crossfader: Number(e.target.value) })}
              />
            </div>

            <div>
              <div className="nc-label" style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>Low-Pass Filtre</span>
                <span className="nc-mono">{Math.round(djState.lowPassHz)} Hz</span>
              </div>
              <input
                type="range"
                className="nc-range"
                min={400}
                max={18000}
                step={200}
                value={djState.lowPassHz}
                onChange={(e) => actions.onDjUpdate?.({ lowPassHz: Number(e.target.value) })}
              />
            </div>

            <div>
              <div className="nc-label">Hız / Tempo</div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 5 }}>
                {TEMPO_STEPS.map((st) => (
                  <button
                    key={st.label}
                    type="button"
                    className={`nc-btn nc-btn-sm ${Math.abs(djState.playbackRate - st.rate) < 0.05 ? 'nc-btn-active' : 'nc-btn-ghost'}`}
                    onClick={() => actions.onDjUpdate?.({ playbackRate: st.rate, bpm: st.bpm })}
                  >
                    {st.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Stage FX: Strobe & Fog */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <button
              type="button"
              className={`nc-btn nc-btn-sm ${djState.strobeActive ? 'nc-btn-active' : 'nc-btn-ghost'}`}
              onClick={() => actions.onDjUpdate?.({ strobeActive: !djState.strobeActive })}
            >
              <Sparkles size={13} />
              Strobe Işıkları: {djState.strobeActive ? 'AÇIK' : 'KAPALI'}
            </button>
            <button
              type="button"
              className={`nc-btn nc-btn-sm ${djState.fogActive ? 'nc-btn-active' : 'nc-btn-ghost'}`}
              onClick={() => actions.onDjUpdate?.({ fogActive: !djState.fogActive })}
            >
              <Wind size={13} />
              Sahne Sisi: {djState.fogActive ? 'AÇIK' : 'KAPALI'}
            </button>
          </div>

          {/* 8 Live FX Pads */}
          <div>
            <div className="nc-label">Canlı FX Padler</div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 6 }}>
              {FX_PADS.map((pad) => (
                <button
                  key={pad.idx}
                  type="button"
                  className="nc-btn nc-btn-sm nc-btn-ghost"
                  style={{ borderColor: pad.color, minHeight: 36, fontWeight: 700 }}
                  onClick={() => actions.onDjPad?.(pad.idx)}
                >
                  {pad.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
