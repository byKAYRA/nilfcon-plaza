import React, { useEffect, useRef, useState } from 'react';
import { ArrowUp, Hand, Sparkles, Video } from 'lucide-react';
import { getGameActions, useGameStore } from '@/store/useGameStore';

export interface MobileControlsProps {
  onMove?: (vec: { x: number; y: number; sprint: boolean }) => void;
  onLook?: (dx: number, dy: number) => void;
  onJump?: () => void;
  onInteract?: () => void;
  onUseItem?: () => void;
  onToggleRec?: () => void;
}

const JOYSTICK_MAX_RADIUS = 40;
const SPRINT_THRESHOLD = 0.82;

export const MobileControls: React.FC<MobileControlsProps> = ({
  onMove,
  onLook,
  onJump,
  onInteract,
  onUseItem,
  onToggleRec,
}) => {
  const isMobile = useGameStore((s) => s.isMobile);
  const touchControlsMode = useGameStore((s) => s.touchControlsMode);
  const isRecording = useGameStore((s) => s.isRecording);
  const hotbar = useGameStore((s) => s.hotbar);
  const activeHotbarSlot = useGameStore((s) => s.activeHotbarSlot);
  const inventoryOpen = useGameStore((s) => s.inventoryOpen);
  const avatarModalOpen = useGameStore((s) => s.avatarModalOpen);
  const settingsOpen = useGameStore((s) => s.settingsOpen);
  const directorOpen = useGameStore((s) => s.directorOpen);
  const activeGameModal = useGameStore((s) => s.activeGameModal);
  const isDjPanelOpen = useGameStore((s) => s.isDjPanelOpen);
  const in3DTableMode = useGameStore((s) => s.in3DTableMode);
  const uiPopupOpen = useGameStore((s) => s.uiPopupOpen);
  const active3DGame = useGameStore((s) => s.active3DGame);

  const visible =
    touchControlsMode === 'on' || (touchControlsMode === 'auto' && isMobile);

  const anyModalOpen =
    inventoryOpen ||
    avatarModalOpen ||
    settingsOpen ||
    directorOpen ||
    in3DTableMode ||
    uiPopupOpen ||
    activeGameModal !== null ||
    isDjPanelOpen ||
    active3DGame === 'gokart' ||
    active3DGame === 'iceskating' ||
    active3DGame === 'boxing';

  const stickPointerId = useRef<number | null>(null);
  const stickCenter = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const lookPointerId = useRef<number | null>(null);
  const lastLook = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  const [knobOffset, setKnobOffset] = useState({ x: 0, y: 0 });
  const [isSprint, setIsSprint] = useState(false);

  // Always zero joystick velocity if hidden or unmounted so character never keeps running!
  useEffect(() => {
    if (!visible || anyModalOpen) {
      stickPointerId.current = null;
      lookPointerId.current = null;
      setKnobOffset({ x: 0, y: 0 });
      setIsSprint(false);
      if (onMove) onMove({ x: 0, y: 0, sprint: false });
      else getGameActions().onMobileMove?.({ x: 0, y: 0, sprint: false });
    }
    return () => {
      if (onMove) onMove({ x: 0, y: 0, sprint: false });
      else getGameActions().onMobileMove?.({ x: 0, y: 0, sprint: false });
    };
  }, [visible, anyModalOpen, onMove]);

  if (!visible || anyModalOpen) return null;

  const emitMove = (x: number, y: number, sprint: boolean) => {
    if (onMove) {
      onMove({ x, y, sprint });
    } else {
      getGameActions().onMobileMove?.({ x, y, sprint });
    }
  };

  const emitLook = (dx: number, dy: number) => {
    if (onLook) {
      onLook(dx, dy);
    } else {
      getGameActions().onMobileLook?.(dx, dy);
    }
  };

  const handleStickDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (stickPointerId.current !== null) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    stickPointerId.current = e.pointerId;
    const rect = e.currentTarget.getBoundingClientRect();
    stickCenter.current = {
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2,
    };
    updateStick(e.clientX, e.clientY);
  };

  const updateStick = (clientX: number, clientY: number) => {
    const rawDx = clientX - stickCenter.current.x;
    const rawDy = clientY - stickCenter.current.y;
    const dist = Math.hypot(rawDx, rawDy);
    const clamped = Math.min(dist, JOYSTICK_MAX_RADIUS);
    const angle = Math.atan2(rawDy, rawDx);
    const ox = dist > 0 ? Math.cos(angle) * clamped : 0;
    const oy = dist > 0 ? Math.sin(angle) * clamped : 0;

    const nx = ox / JOYSTICK_MAX_RADIUS;
    const ny = oy / JOYSTICK_MAX_RADIUS;
    const sprint = Math.hypot(nx, ny) >= SPRINT_THRESHOLD;

    setKnobOffset({ x: ox, y: oy });
    setIsSprint(sprint);
    emitMove(nx, ny, sprint);
  };

  const handleStickMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerId !== stickPointerId.current) return;
    updateStick(e.clientX, e.clientY);
  };

  const handleStickEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerId !== stickPointerId.current) return;
    stickPointerId.current = null;
    setKnobOffset({ x: 0, y: 0 });
    setIsSprint(false);
    emitMove(0, 0, false);
  };

  const handleLookDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (lookPointerId.current !== null) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    lookPointerId.current = e.pointerId;
    lastLook.current = { x: e.clientX, y: e.clientY };
  };

  const handleLookMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerId !== lookPointerId.current) return;
    const dx = e.clientX - lastLook.current.x;
    const dy = e.clientY - lastLook.current.y;
    lastLook.current = { x: e.clientX, y: e.clientY };
    emitLook(dx, dy);
  };

  const handleLookEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerId !== lookPointerId.current) return;
    lookPointerId.current = null;
  };

  const handleJump = () => {
    if (onJump) onJump();
    else getGameActions().onMobileJump?.();
  };

  const handleInteract = () => {
    if (onInteract) onInteract();
    else getGameActions().onInteract?.();
  };

  const handleUseItem = () => {
    if (onUseItem) {
      onUseItem();
    } else {
      const itemId = activeHotbarSlot !== null ? hotbar[activeHotbarSlot] : null;
      if (itemId) getGameActions().onUseItem?.(itemId);
    }
  };

  const handleRec = () => {
    if (onToggleRec) onToggleRec();
    else getGameActions().onToggleRecording?.();
  };

  return (
    <div className="nc-mobile-layer" aria-label="Mobil Dokunmatik Kontroller">
      {/* Right-side invisible touch-drag camera look zone */}
      <div
        className="nc-mobile-look-zone"
        onPointerDown={handleLookDown}
        onPointerMove={handleLookMove}
        onPointerUp={handleLookEnd}
        onPointerCancel={handleLookEnd}
      />

      {/* Left-thumb virtual analog joystick */}
      <div
        className={`nc-joystick-zone ${isSprint ? 'is-sprint' : ''}`}
        role="group"
        aria-label={isSprint ? 'Hareket Joystick (Koşma)' : 'Hareket Joystick'}
        onPointerDown={handleStickDown}
        onPointerMove={handleStickMove}
        onPointerUp={handleStickEnd}
        onPointerCancel={handleStickEnd}
      >
        <div
          className="nc-joystick-knob"
          style={{
            transform: `translate3d(${knobOffset.x}px, ${knobOffset.y}px, 0)`,
          }}
        />
      </div>

      {/* Right-thumb ergonomic action cluster */}
      <div className="nc-mobile-actions">
        <button
          type="button"
          className="nc-mobile-btn"
          aria-label="Eşya Kullan"
          onClick={handleUseItem}
        >
          <Sparkles size={16} color="var(--nc-brass)" />
          <span>Kullan</span>
        </button>

        <button
          type="button"
          className={`nc-mobile-btn ${isRecording ? 'is-rec' : ''}`}
          aria-label="El Kamerası REC"
          onClick={handleRec}
        >
          <Video size={16} />
          <span>{isRecording ? 'DURDUR' : 'REC'}</span>
        </button>

        <button
          type="button"
          className="nc-mobile-btn is-primary"
          aria-label="Etkileşim [E]"
          onClick={handleInteract}
        >
          <Hand size={17} />
          <span>[E]</span>
        </button>

        <button
          type="button"
          className="nc-mobile-btn"
          aria-label="Zıpla"
          onClick={handleJump}
        >
          <ArrowUp size={18} color="var(--nc-text)" />
          <span>Zıpla</span>
        </button>
      </div>
    </div>
  );
};
