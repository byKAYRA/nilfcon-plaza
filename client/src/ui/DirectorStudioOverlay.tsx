import React, { useEffect, useMemo, useState } from 'react';
import {
  Camera,
  Clock,
  Download,
  Film,
  Play,
  Plus,
  Sparkles,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import { LENS_LABELS, type CameraMode, type LensFilter } from '@nilfcon/shared';
import { getGameActions, useGameStore, type RecordedClip } from '@/store/useGameStore';

function formatTimecode(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const mm = String(Math.floor(s / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

export function detectSupportedRecordingFormat(): { mimeType: string; extension: string; label: string } {
  if (typeof window === 'undefined' || typeof MediaRecorder === 'undefined') {
    return { mimeType: '', extension: 'mp4', label: 'DESTEKLENMİYOR' };
  }
  const candidates = [
    { mimeType: 'video/mp4;codecs=avc1,mp4a.40.2', extension: 'mp4', label: 'MP4' },
    { mimeType: 'video/mp4;codecs=avc1', extension: 'mp4', label: 'MP4' },
    { mimeType: 'video/mp4', extension: 'mp4', label: 'MP4' },
    { mimeType: 'video/webm;codecs=vp9,opus', extension: 'webm', label: 'WEBM' },
    { mimeType: 'video/webm;codecs=vp8,opus', extension: 'webm', label: 'WEBM' },
    { mimeType: 'video/webm', extension: 'webm', label: 'WEBM' },
  ];
  for (const c of candidates) {
    if (MediaRecorder.isTypeSupported(c.mimeType)) {
      return c;
    }
  }
  return { mimeType: '', extension: 'webm', label: 'WEBM' };
}

const CAMERA_MODES: { id: CameraMode; label: string }[] = [
  { id: 'third_person', label: '3. Şahıs' },
  { id: 'handheld_pov', label: 'El Kamerası (POV)' },
  { id: 'handheld_vlog', label: 'Vlog / Selfie' },
];

const LENS_ORDER: LensFilter[] = ['natural', 'cinema', 'vhs', 'night'];

export const DirectorStudioOverlay: React.FC = () => {
  const directorOpen = useGameStore((s) => s.directorOpen);
  const cameraMode = useGameStore((s) => s.cameraMode);
  const activeTripodId = useGameStore((s) => s.activeTripodId);
  const placedCameras = useGameStore((s) => s.placedCameras);
  const lensFilter = useGameStore((s) => s.lensFilter);
  const zoomFov = useGameStore((s) => s.zoomFov);
  const isRecording = useGameStore((s) => s.isRecording);
  const recordingSec = useGameStore((s) => s.recordingSec);
  const recordingFormatLabel = useGameStore((s) => s.recordingFormatLabel);
  const recordedClips = useGameStore((s) => s.recordedClips);
  const solarState = useGameStore((s) => s.solarState);

  const setDirectorOpen = useGameStore((s) => s.setDirectorOpen);
  const setCameraMode = useGameStore((s) => s.setCameraMode);
  const setActiveTripodId = useGameStore((s) => s.setActiveTripodId);
  const setLensFilter = useGameStore((s) => s.setLensFilter);
  const setZoomFov = useGameStore((s) => s.setZoomFov);
  const setRecordingFormatLabel = useGameStore((s) => s.setRecordingFormatLabel);
  const removeRecordedClip = useGameStore((s) => s.removeRecordedClip);
  const setSolarState = useGameStore((s) => s.setSolarState);
  const showToast = useGameStore((s) => s.showToast);

  const [previewClip, setPreviewClip] = useState<RecordedClip | null>(null);

  const detectedFormat = useMemo(() => detectSupportedRecordingFormat(), []);

  useEffect(() => {
    if (detectedFormat.label && detectedFormat.label !== 'DESTEKLENMİYOR') {
      setRecordingFormatLabel(detectedFormat.label);
    }
  }, [detectedFormat.label, setRecordingFormatLabel]);

  if (!directorOpen) return null;

  const displayFormat = recordingFormatLabel || detectedFormat.label;

  const handleCameraMode = (mode: CameraMode) => {
    setCameraMode(mode);
    if (mode !== 'tripod_fixed') setActiveTripodId(null);
    getGameActions().onSetCameraMode?.(mode);
  };

  const handleSelectTripod = (id: string) => {
    setCameraMode('tripod_fixed');
    setActiveTripodId(id);
    getGameActions().onSetCameraMode?.('tripod_fixed');
    getGameActions().onSelectTripod?.(id);
  };

  const handlePlaceTripod = () => {
    if (placedCameras.length >= 6) {
      showToast('En fazla 6 tripod kamera yerleştirilebilir.');
      return;
    }
    const fn = getGameActions().onPlaceTripod;
    if (fn) {
      fn();
    } else {
      showToast('Tripod yerleştirme komutu gönderildi.');
    }
  };

  const handleRemoveTripod = (id: string) => {
    if (activeTripodId === id) {
      setActiveTripodId(null);
      setCameraMode('third_person');
      getGameActions().onSetCameraMode?.('third_person');
    }
    getGameActions().onRemoveTripod?.(id);
  };

  const handleLens = (filter: LensFilter) => {
    setLensFilter(filter);
    getGameActions().onSetLensFilter?.(filter);
  };

  const handleFov = (fov: number) => {
    setZoomFov(fov);
    getGameActions().onSetZoomFov?.(fov);
  };

  const handleToggleRec = () => {
    const fn = getGameActions().onToggleRecording;
    if (fn) {
      fn();
    } else {
      showToast(`Kayıt motoru bekleniyor (${displayFormat}).`);
    }
  };

  const handleHourOverride = (hour: number) => {
    setSolarState({ hourOverride: hour });
    getGameActions().onSetHourOverride?.(hour);
  };

  const handleResetLiveTime = () => {
    setSolarState({ hourOverride: null });
    getGameActions().onSetHourOverride?.(null);
    showToast('Canlı UTC+3 Türkiye saatine dönüldü.');
  };

  return (
    <>
      <aside className="nc-director-dock" aria-label="Yönetmen Stüdyosu">
        <header
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '10px 14px',
            borderBottom: '1px solid var(--nc-border)',
            background: 'rgba(28, 33, 40, 0.9)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
            <Film size={15} color="var(--nc-brass)" />
            <span style={{ fontWeight: 700, fontSize: 13.5 }}>Yönetmen Stüdyosu</span>
          </div>
          <button
            type="button"
            className="nc-btn nc-btn-ghost nc-btn-sm"
            style={{ width: 28, minHeight: 28, padding: 0 }}
            aria-label="Yönetmen stüdyosunu kapat"
            onClick={() => setDirectorOpen(false)}
          >
            <X size={14} />
          </button>
        </header>

        <div
          className="nc-scroll"
          style={{
            padding: 12,
            overflowY: 'auto',
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
          }}
        >
          {/* REC Control Bar */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              padding: 10,
              borderRadius: 9,
              background: isRecording ? 'rgba(194, 65, 54, 0.16)' : 'rgba(18, 21, 26, 0.72)',
              border: isRecording
                ? '1px solid rgba(194, 65, 54, 0.65)'
                : '1px solid var(--nc-border)',
            }}
          >
            <button
              type="button"
              className={`nc-btn nc-btn-sm ${isRecording ? 'nc-btn-crimson' : 'nc-btn-primary'}`}
              style={{ flex: 1, minHeight: 34 }}
              onClick={handleToggleRec}
            >
              {isRecording ? <span className="nc-rec-dot" /> : <Video size={14} />}
              {isRecording ? 'Kaydı Durdur' : `REC · ${displayFormat}`}
            </button>
            <span className="nc-mono" style={{ fontSize: 13, fontWeight: 700, minWidth: 46, textAlign: 'right' }}>
              {formatTimecode(recordingSec)}
            </span>
          </div>

          {/* Camera Modes */}
          <div>
            <div className="nc-label">Kamera Açısı</div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 5 }}>
              {CAMERA_MODES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  className={`nc-btn nc-btn-sm ${cameraMode === m.id ? 'nc-btn-active' : 'nc-btn-ghost'}`}
                  style={{ fontSize: 11, padding: '0 6px', minHeight: 30 }}
                  onClick={() => handleCameraMode(m.id)}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          {/* Tripod Cameras 1–6 */}
          <div>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: 6,
              }}
            >
              <span className="nc-label" style={{ margin: 0 }}>
                Tripod Kameralar ({placedCameras.length}/6)
              </span>
              <button
                type="button"
                className="nc-btn nc-btn-sm nc-btn-pine"
                style={{ minHeight: 26, fontSize: 11, padding: '0 8px' }}
                disabled={placedCameras.length >= 6}
                onClick={handlePlaceTripod}
              >
                <Plus size={12} />
                Kamera Yerleştir
              </button>
            </div>
            {placedCameras.length === 0 ? (
              <div style={{ fontSize: 11.5, color: 'var(--nc-text-dim)' }}>
                Henüz sabit tripod kurulmadı.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                {placedCameras.map((cam, idx) => {
                  const active = cameraMode === 'tripod_fixed' && activeTripodId === cam.id;
                  return (
                    <div key={cam.id} style={{ display: 'flex', gap: 5 }}>
                      <button
                        type="button"
                        className={`nc-btn nc-btn-sm ${active ? 'nc-btn-active' : 'nc-btn-ghost'}`}
                        style={{ flex: 1, justifyContent: 'space-between', fontSize: 11.5 }}
                        onClick={() => handleSelectTripod(cam.id)}
                      >
                        <span>
                          Tripod {idx + 1}: {cam.name}
                        </span>
                        <span style={{ fontSize: 10, color: 'var(--nc-text-muted)' }}>
                          {cam.ownerName}
                        </span>
                      </button>
                      <button
                        type="button"
                        className="nc-btn nc-btn-ghost nc-btn-sm"
                        style={{ width: 30, padding: 0 }}
                        title="Kamerayı Sil"
                        aria-label={`Tripod ${idx + 1} kamerasını sil`}
                        onClick={() => handleRemoveTripod(cam.id)}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Honest Lens Selector */}
          <div>
            <div className="nc-label">Lens Filtresi</div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 5 }}>
              {LENS_ORDER.map((f) => (
                <button
                  key={f}
                  type="button"
                  className={`nc-btn nc-btn-sm ${lensFilter === f ? 'nc-btn-active' : 'nc-btn-ghost'}`}
                  style={{ fontSize: 11.5, minHeight: 30 }}
                  onClick={() => handleLens(f)}
                >
                  {LENS_LABELS[f]}
                </button>
              ))}
            </div>
          </div>

          {/* Zoom FOV Slider */}
          <div>
            <label htmlFor="nc-director-fov" className="nc-label">
              Zoom (FOV): <span className="nc-mono">{zoomFov}°</span>
            </label>
            <input
              id="nc-director-fov"
              type="range"
              className="nc-range"
              min={20}
              max={85}
              step={1}
              value={zoomFov}
              style={{
                ['--attr-min' as string]: 20,
                ['--attr-max' as string]: 85,
                ['--control-value' as string]: zoomFov,
              }}
              onChange={(e) => handleFov(Number(e.target.value))}
            />
          </div>

          {/* Special Festival Actions */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <button
              type="button"
              className="nc-btn nc-btn-primary nc-btn-sm"
              style={{ width: '100%', minHeight: 34 }}
              onClick={() => getGameActions().onTriggerGroupPhoto?.()}
            >
              <Camera size={14} />
              Gece Yarısı Toplu Fotoğraf
            </button>
            <button
              type="button"
              className="nc-btn nc-btn-pine nc-btn-sm"
              style={{ width: '100%', minHeight: 34 }}
              onClick={() => getGameActions().onTriggerMidnightRehearsal?.()}
            >
              <Sparkles size={14} />
              10sn Gece Yarısı Provası
            </button>
          </div>

          {/* Local Preview Time Slider */}
          <div
            style={{
              padding: 10,
              borderRadius: 9,
              border: '1px solid var(--nc-border)',
              background: 'rgba(18, 21, 26, 0.55)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
              <label htmlFor="nc-preview-hour" className="nc-label" style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 5 }}>
                <Clock size={12} color="var(--nc-brass)" />
                Yerel Önizleme Saati
              </label>
              <span className="nc-mono" style={{ fontSize: 11.5, color: 'var(--nc-brass-bright)' }}>
                {solarState.hourOverride === null
                  ? 'Canlı'
                  : `${String(Math.floor(solarState.hourOverride)).padStart(2, '0')}:00`}
              </span>
            </div>
            <input
              id="nc-preview-hour"
              type="range"
              className="nc-range"
              min={0}
              max={23.5}
              step={0.5}
              value={solarState.hourOverride ?? 22}
              style={{
                ['--attr-min' as string]: 0,
                ['--attr-max' as string]: 23.5,
                ['--control-value' as string]: solarState.hourOverride ?? 22,
              }}
              onChange={(e) => handleHourOverride(Number(e.target.value))}
            />
            {solarState.hourOverride !== null && (
              <button
                type="button"
                className="nc-btn nc-btn-ghost nc-btn-sm"
                style={{ width: '100%', marginTop: 4, minHeight: 28, fontSize: 11 }}
                onClick={handleResetLiveTime}
              >
                Canlı UTC+3 Saate Dön
              </button>
            )}
          </div>

          {/* Recorded Clip Gallery */}
          <div>
            <div className="nc-label">Kayıt Galerisi ({recordedClips.length})</div>
            {recordedClips.length === 0 ? (
              <div style={{ fontSize: 11.5, color: 'var(--nc-text-dim)' }}>
                Henüz video klibi kaydedilmedi.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {recordedClips.map((clip) => (
                  <div
                    key={clip.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                      padding: 7,
                      borderRadius: 8,
                      border: '1px solid var(--nc-border)',
                      background: 'rgba(36, 43, 52, 0.72)',
                    }}
                  >
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 11.5, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {clip.name}
                      </div>
                      <div className="nc-mono" style={{ fontSize: 10, color: 'var(--nc-text-muted)' }}>
                        {formatTimecode(clip.durationSec)} · {clip.formatLabel} · {LENS_LABELS[clip.lensFilter]}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="nc-btn nc-btn-ghost nc-btn-sm"
                      style={{ width: 28, minHeight: 28, padding: 0 }}
                      title="Oynat"
                      aria-label={`${clip.name} klibini oynat`}
                      onClick={() => setPreviewClip(clip)}
                    >
                      <Play size={12} />
                    </button>
                    <a
                      href={clip.url}
                      download={(() => {
                        const ext = clip.extension.replace(/^\./, '');
                        const base = clip.name.replace(/\s+/g, '-');
                        return base.toLowerCase().endsWith(`.${ext.toLowerCase()}`) ? base : `${base}.${ext}`;
                      })()}
                      className="nc-btn nc-btn-primary nc-btn-sm"
                      style={{ width: 28, minHeight: 28, padding: 0, textDecoration: 'none' }}
                      title="İndir"
                      aria-label={`${clip.name} klibini indir`}
                    >
                      <Download size={12} />
                    </a>
                    <button
                      type="button"
                      className="nc-btn nc-btn-ghost nc-btn-sm"
                      style={{ width: 28, minHeight: 28, padding: 0 }}
                      title="Sil"
                      aria-label={`${clip.name} klibini sil`}
                      onClick={() => {
                        if (previewClip?.id === clip.id) setPreviewClip(null);
                        removeRecordedClip(clip.id);
                        getGameActions().onDeleteClip?.(clip.id);
                      }}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </aside>

      {/* Clip Playback Modal */}
      {previewClip && (
        <div
          className="nc-modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPreviewClip(null);
          }}
        >
          <div className="nc-modal nc-modal-sm" role="dialog" aria-modal="true" aria-labelledby="nc-clip-title">
            <div className="nc-modal-header">
              <h3 id="nc-clip-title" className="nc-modal-title" style={{ fontSize: 16 }}>
                {previewClip.name}
              </h3>
              <button
                type="button"
                className="nc-btn nc-btn-ghost nc-btn-icon"
                aria-label="Klip oynatıcıyı kapat"
                onClick={() => setPreviewClip(null)}
              >
                <X size={16} />
              </button>
            </div>
            <div className="nc-modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <video
                src={previewClip.url}
                controls
                autoPlay
                playsInline
                style={{ width: '100%', borderRadius: 8, background: '#000' }}
              />
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span className="nc-mono" style={{ fontSize: 11.5, color: 'var(--nc-text-muted)' }}>
                  {previewClip.formatLabel} · {formatTimecode(previewClip.durationSec)}
                </span>
                <a
                  href={previewClip.url}
                  download={(() => {
                    const ext = previewClip.extension.replace(/^\./, '');
                    const base = previewClip.name.replace(/\s+/g, '-');
                    return base.toLowerCase().endsWith(`.${ext.toLowerCase()}`) ? base : `${base}.${ext}`;
                  })()}
                  className="nc-btn nc-btn-primary nc-btn-sm"
                  style={{ textDecoration: 'none' }}
                >
                  <Download size={13} />
                  Klibi İndir
                </a>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
