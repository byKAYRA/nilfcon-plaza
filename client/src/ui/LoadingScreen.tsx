import React from 'react';

export interface LoadingScreenProps {
  visible: boolean;
  progress: number;
  status: string;
}

export const LoadingScreen: React.FC<LoadingScreenProps> = ({
  visible,
  progress,
  status,
}) => {
  const clamped = Number.isFinite(progress)
    ? Math.max(0, Math.min(100, progress))
    : 0;
  const rounded = Math.round(clamped);
  const displayStatus = status.trim() || 'Meydan hazırlanıyor...';

  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy={visible}
      aria-hidden={!visible}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 120,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '24px',
        backgroundColor: '#14171C',
        color: '#F4EFE6',
        fontFamily: 'var(--nc-font-ui, "Plus Jakarta Sans", system-ui, -apple-system, sans-serif)',
        opacity: visible ? 1 : 0,
        pointerEvents: visible ? 'auto' : 'none',
        transition: 'opacity 480ms cubic-bezier(0.22, 1, 0.36, 1)',
        userSelect: 'none',
      }}
    >
      {/* Subtle architectural vignette frame */}
      <div
        aria-hidden="true"
        style={{
          position: 'absolute',
          inset: '16px',
          border: '1px solid rgba(212, 162, 89, 0.16)',
          borderRadius: '12px',
          pointerEvents: 'none',
        }}
      />

      {/* Editorial Craft Card */}
      <div
        style={{
          position: 'relative',
          width: 'min(460px, 100%)',
          padding: '32px 28px 28px',
          backgroundColor: '#1C2128',
          border: '1px solid rgba(212, 162, 89, 0.36)',
          borderRadius: '14px',
          boxShadow:
            '0 24px 60px rgba(0, 0, 0, 0.52), inset 0 1px 0 rgba(212, 162, 89, 0.16)',
          display: 'flex',
          flexDirection: 'column',
          gap: '20px',
        }}
      >
        {/* Top Crest & Title */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
            paddingBottom: '16px',
            borderBottom: '1px solid rgba(244, 239, 230, 0.1)',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              fontSize: '11px',
              fontWeight: 600,
              letterSpacing: '0.16em',
              textTransform: 'uppercase',
              color: '#D4A259',
            }}
          >
            <span
              aria-hidden="true"
              style={{
                width: '6px',
                height: '6px',
                backgroundColor: '#D4A259',
                transform: 'rotate(45deg)',
                display: 'inline-block',
                flexShrink: 0,
              }}
            />
            <span>Kuzey-Boğaz Kış Festivali</span>
          </div>

          <h1
            style={{
              margin: 0,
              fontFamily:
                'var(--nc-font-display, "Fraunces", Georgia, "Times New Roman", serif)',
              fontSize: 'clamp(24px, 4vw, 30px)',
              fontWeight: 700,
              lineHeight: 1.12,
              letterSpacing: '-0.015em',
              color: '#F4EFE6',
            }}
          >
            NilfCon Yılbaşı Meydanı 2027
          </h1>
        </div>

        {/* Progress Readout & Animated Bar */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'baseline',
              justifyContent: 'space-between',
              gap: '12px',
            }}
          >
            <span
              style={{
                fontSize: '13.5px',
                fontWeight: 500,
                color: '#F4EFE6',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {displayStatus}
            </span>

            <span
              style={{
                fontFamily:
                  'var(--nc-font-mono, "JetBrains Mono", ui-monospace, SFMono-Regular, monospace)',
                fontVariantNumeric: 'tabular-nums',
                fontSize: '14px',
                fontWeight: 600,
                color: '#D4A259',
                flexShrink: 0,
              }}
            >
              %{rounded}
            </span>
          </div>

          <div
            role="progressbar"
            aria-label="Yükleme ilerlemesi"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={rounded}
            style={{
              width: '100%',
              height: '8px',
              backgroundColor: '#14171C',
              border: '1px solid rgba(244, 239, 230, 0.12)',
              borderRadius: '999px',
              overflow: 'hidden',
            }}
          >
            <div
              style={{
                width: `${clamped}%`,
                height: '100%',
                backgroundColor: '#D4A259',
                borderRadius: '999px',
                boxShadow: 'inset -2px 0 0 rgba(244, 239, 230, 0.35)',
                transition: 'width 260ms cubic-bezier(0.22, 1, 0.36, 1)',
              }}
            />
          </div>
        </div>

        {/* Quiet Editorial Footnote */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            fontSize: '11.5px',
            color: 'rgba(244, 239, 230, 0.58)',
            paddingTop: '2px',
          }}
        >
          <span>Meydan ışıkları ve ses ortamı hazırlanıyor</span>
          <span
            style={{
              fontFamily:
                'var(--nc-font-mono, "JetBrains Mono", ui-monospace, SFMono-Regular, monospace)',
              color: 'rgba(212, 162, 89, 0.78)',
            }}
          >
            01.01.2027
          </span>
        </div>
      </div>
    </div>
  );
};
