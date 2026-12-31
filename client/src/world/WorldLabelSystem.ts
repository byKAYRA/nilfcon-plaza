import * as THREE from 'three';

export interface WorldLabelAnchor {
  id: string;
  label: string;
  sublabel?: string;
  keyHint?: string;
  position: THREE.Vector3;
  accent?: string;
  maxDist?: number;
}

interface LabelEntry {
  anchor: WorldLabelAnchor;
  el: HTMLButtonElement;
  keyEl: HTMLSpanElement;
  labelEl: HTMLSpanElement;
  subEl: HTMLSpanElement;
  lastVisible: boolean;
  lastClosest: boolean;
  lastTextSig: string;
  lastSx: number;
  lastSy: number;
  lastScale: number;
  lastOpacity: string;
  lastZIndex: string;
}

const DEFAULT_MAX_DIST = 12;
const MAX_VISIBLE_LABELS = 4;
const SAFE_MARGIN_X = 90;
const SAFE_MARGIN_Y = 60;

export function isTouchInteractionDevice(): boolean {
  if (typeof window === 'undefined') return false;
  if (typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches) {
    return true;
  }
  return 'ontouchstart' in window && typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0;
}

export function formatInteractionHint(
  keyHint: string | undefined,
  isTouch: boolean = isTouchInteractionDevice()
): string {
  if (!keyHint) return '';
  const trimmed = keyHint.trim();
  if (!trimmed) return '';
  const upper = trimmed.toUpperCase();
  if (upper === 'E' || upper === '[E]') {
    return isTouch ? 'Dokun' : 'Sol Tık';
  }
  if (/\[E\]/i.test(trimmed)) {
    return trimmed.replace(/\[E\]/gi, isTouch ? 'Dokun' : 'Sol Tık');
  }
  return trimmed;
}

export class WorldLabelSystem {
  private container: HTMLElement | null = null;
  private layerEl: HTMLDivElement | null = null;
  private entries = new Map<string, LabelEntry>();
  private tapCallbacks = new Set<(id: string) => void>();
  private closestId: string | null = null;
  private visible = true;

  // Reusable math temporaries to avoid per-frame allocations
  private readonly projVec = new THREE.Vector3();
  private readonly camDir = new THREE.Vector3();
  private readonly toAnchor = new THREE.Vector3();

  public mount(container: HTMLElement): void {
    this.unmountLayer();
    this.container = container;

    const layer = document.createElement('div');
    layer.className = 'nc-world-labels-layer';
    layer.setAttribute('aria-hidden', 'false');
    container.appendChild(layer);
    this.layerEl = layer;

    // Re-attach any anchors registered before mount()
    for (const entry of this.entries.values()) {
      layer.appendChild(entry.el);
    }
  }

  public setVisible(visible: boolean): void {
    this.visible = visible;
    if (this.layerEl) {
      this.layerEl.style.display = visible ? '' : 'none';
    }
  }

  public onTap(cb: (id: string) => void): () => void {
    this.tapCallbacks.add(cb);
    return () => {
      this.tapCallbacks.delete(cb);
    };
  }

  public getClosestId(): string | null {
    return this.closestId;
  }

  public setAnchors(anchors: WorldLabelAnchor[]): void {
    const nextIds = new Set<string>();

    for (const anchor of anchors) {
      nextIds.add(anchor.id);
      const existing = this.entries.get(anchor.id);
      if (existing) {
        existing.anchor = anchor;
        this.syncEntryContent(existing);
      } else {
        const entry = this.createEntry(anchor);
        this.entries.set(anchor.id, entry);
        if (this.layerEl) {
          this.layerEl.appendChild(entry.el);
        }
      }
    }

    // Remove stale anchors
    for (const [id, entry] of this.entries.entries()) {
      if (!nextIds.has(id)) {
        entry.el.remove();
        this.entries.delete(id);
        if (this.closestId === id) {
          this.closestId = null;
        }
      }
    }
  }

  public update(
    camera: THREE.Camera,
    playerPos: THREE.Vector3,
    width: number,
    height: number,
    hiddenId?: string | null
  ): void {
    if (!this.layerEl || !this.visible || width <= 0 || height <= 0) {
      return;
    }

    camera.getWorldDirection(this.camDir);
    const camPos = camera.position;

    let bestId: string | null = null;
    let bestDistSq = Infinity;

    // Pass 1: find closest visible interactable anchor (prefers anchors with keyHint)
    for (const entry of this.entries.values()) {
      const a = entry.anchor;
      if (hiddenId && a.id === hiddenId) continue;
      const maxDist = Math.min(a.maxDist ?? DEFAULT_MAX_DIST, DEFAULT_MAX_DIST);
      const maxDistSq = maxDist * maxDist;
      const distSq = playerPos.distanceToSquared(a.position);
      if (distSq > maxDistSq) continue;

      this.toAnchor.subVectors(a.position, camPos);
      if (this.toAnchor.dot(this.camDir) <= 0.05) continue;

      if (a.keyHint && distSq < bestDistSq) {
        bestDistSq = distSq;
        bestId = a.id;
      }
    }

    // Fallback: if no anchor has keyHint, highlight closest visible anchor within range
    if (!bestId) {
      for (const entry of this.entries.values()) {
        const a = entry.anchor;
        if (hiddenId && a.id === hiddenId) continue;
        const maxDist = Math.min(a.maxDist ?? DEFAULT_MAX_DIST, DEFAULT_MAX_DIST);
        const distSq = playerPos.distanceToSquared(a.position);
        if (distSq > maxDist * maxDist) continue;
        this.toAnchor.subVectors(a.position, camPos);
        if (this.toAnchor.dot(this.camDir) <= 0.05) continue;
        if (distSq < bestDistSq) {
          bestDistSq = distSq;
          bestId = a.id;
        }
      }
    }

    this.closestId = bestId;

    const minX = Math.min(SAFE_MARGIN_X, width * 0.5);
    const maxX = Math.max(width - SAFE_MARGIN_X, width * 0.5);
    const minY = Math.min(SAFE_MARGIN_Y, height * 0.5);
    const maxY = Math.max(height - SAFE_MARGIN_Y, height * 0.5);

    // Collect in-range, in-frustum candidates so we can cap clutter to the top N closest anchors
    const candidates: Array<{
      entry: LabelEntry;
      dist: number;
      distSq: number;
      sx: number;
      sy: number;
    }> = [];

    for (const entry of this.entries.values()) {
      const a = entry.anchor;
      if (hiddenId && a.id === hiddenId) continue;

      const maxDist = Math.min(a.maxDist ?? DEFAULT_MAX_DIST, DEFAULT_MAX_DIST);
      const distSq = playerPos.distanceToSquared(a.position);
      if (distSq > maxDist * maxDist) continue;

      this.toAnchor.subVectors(a.position, camPos);
      if (this.toAnchor.dot(this.camDir) <= 0.05) continue;

      this.projVec.copy(a.position).project(camera);
      if (
        this.projVec.z < -1 ||
        this.projVec.z > 1 ||
        this.projVec.x < -1.08 ||
        this.projVec.x > 1.08 ||
        this.projVec.y < -1.12 ||
        this.projVec.y > 1.12
      ) {
        continue;
      }

      const rawSx = (this.projVec.x * 0.5 + 0.5) * width;
      const rawSy = (-this.projVec.y * 0.5 + 0.5) * height;
      const sx = THREE.MathUtils.clamp(rawSx, minX, maxX);
      const sy = THREE.MathUtils.clamp(rawSy, minY, maxY);

      candidates.push({ entry, dist: Math.sqrt(distSq), distSq, sx, sy });
    }

    candidates.sort((a, b) => a.distSq - b.distSq);

    const visibleMap = new Map<string, { dist: number; sx: number; sy: number }>();
    const visibleLimit = Math.min(MAX_VISIBLE_LABELS, candidates.length);
    for (let i = 0; i < visibleLimit; i++) {
      const c = candidates[i];
      visibleMap.set(c.entry.anchor.id, { dist: c.dist, sx: c.sx, sy: c.sy });
    }

    // Pass 2: project onto screen space using GPU-composited translate3d
    for (const entry of this.entries.values()) {
      const a = entry.anchor;
      const vis = visibleMap.get(a.id);

      if (!vis) {
        if (entry.lastVisible) {
          entry.el.style.opacity = '0';
          entry.el.style.pointerEvents = 'none';
          entry.lastVisible = false;
        }
        continue;
      }

      const maxDist = Math.min(a.maxDist ?? DEFAULT_MAX_DIST, DEFAULT_MAX_DIST);
      const { dist, sx, sy } = vis;

      const isClosest = a.id === bestId;
      const fadeStart = maxDist * 0.72;
      const opacity =
        dist <= fadeStart
          ? 1
          : Math.max(0.18, 1 - (dist - fadeStart) / Math.max(0.01, maxDist - fadeStart));
      const scale = isClosest ? 1.04 : THREE.MathUtils.clamp(1 - dist / (maxDist * 3.8), 0.84, 1);

      const opacityStr = opacity.toFixed(2);
      const zStr = isClosest ? '6' : String(Math.max(1, 5 - Math.floor(dist / 6)));

      if (
        !entry.lastVisible ||
        Math.abs(sx - entry.lastSx) >= 0.45 ||
        Math.abs(sy - entry.lastSy) >= 0.45 ||
        Math.abs(scale - entry.lastScale) >= 0.005
      ) {
        entry.el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -100%) scale(${scale.toFixed(3)})`;
        entry.lastSx = sx;
        entry.lastSy = sy;
        entry.lastScale = scale;
      }
      if (!entry.lastVisible || entry.lastOpacity !== opacityStr) {
        entry.el.style.opacity = opacityStr;
        entry.lastOpacity = opacityStr;
      }
      if (!entry.lastVisible) {
        entry.el.style.pointerEvents = 'auto';
      }
      if (!entry.lastVisible || entry.lastZIndex !== zStr) {
        entry.el.style.zIndex = zStr;
        entry.lastZIndex = zStr;
      }
      entry.lastVisible = true;

      if (isClosest !== entry.lastClosest) {
        entry.lastClosest = isClosest;
        entry.el.classList.toggle('is-closest', isClosest);
      }
    }
  }

  public dispose(): void {
    this.tapCallbacks.clear();
    for (const entry of this.entries.values()) {
      entry.el.remove();
    }
    this.entries.clear();
    this.unmountLayer();
    this.container = null;
    this.closestId = null;
  }

  private unmountLayer(): void {
    if (this.layerEl) {
      this.layerEl.remove();
      this.layerEl = null;
    }
    void this.container;
  }

  private createEntry(anchor: WorldLabelAnchor): LabelEntry {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'nc-world-pin';
    el.style.opacity = '0';
    el.style.pointerEvents = 'none';
    el.style.background = 'rgba(20, 23, 28, 0.90)';
    el.style.color = '#F4EFE6';
    el.style.border = '1px solid rgba(212, 162, 89, 0.55)';
    el.dataset.anchorId = anchor.id;

    // Prevent taps on world labels from dragging the 3D camera underneath
    const stopPropagation = (e: Event) => {
      e.stopPropagation();
    };
    el.addEventListener('pointerdown', stopPropagation);
    el.addEventListener('mousedown', stopPropagation);
    el.addEventListener('touchstart', stopPropagation, { passive: true });

    el.addEventListener('click', (e) => {
      e.stopPropagation();
      for (const cb of this.tapCallbacks) {
        cb(anchor.id);
      }
    });

    const keyEl = document.createElement('span');
    keyEl.className = 'nc-world-pin-key';

    const textWrap = document.createElement('span');
    textWrap.className = 'nc-world-pin-body';

    const labelEl = document.createElement('span');
    labelEl.className = 'nc-world-pin-label';
    labelEl.style.color = '#F4EFE6';

    const subEl = document.createElement('span');
    subEl.className = 'nc-world-pin-sub';
    subEl.style.color = 'rgba(244, 239, 230, 0.80)';

    textWrap.appendChild(labelEl);
    textWrap.appendChild(subEl);
    el.appendChild(keyEl);
    el.appendChild(textWrap);

    const entry: LabelEntry = {
      anchor,
      el,
      keyEl,
      labelEl,
      subEl,
      lastVisible: false,
      lastClosest: false,
      lastTextSig: '',
      lastSx: -9999,
      lastSy: -9999,
      lastScale: 1,
      lastOpacity: '0',
      lastZIndex: '1',
    };

    this.syncEntryContent(entry);
    return entry;
  }

  private syncEntryContent(entry: LabelEntry): void {
    const { label, sublabel, keyHint, accent } = entry.anchor;
    const isTouch = isTouchInteractionDevice();
    const formattedKeyHint = formatInteractionHint(keyHint, isTouch);
    const formattedSublabel = sublabel
      ? sublabel.replace(/\[E\]/gi, isTouch ? 'Dokun' : 'Sol Tık')
      : undefined;
    const sig = `${label}|${formattedSublabel ?? ''}|${formattedKeyHint}|${accent ?? ''}`;
    if (sig === entry.lastTextSig) return;
    entry.lastTextSig = sig;

    entry.labelEl.textContent = label;
    entry.el.setAttribute(
      'aria-label',
      formattedSublabel ? `${label} — ${formattedSublabel}` : label
    );

    if (formattedSublabel) {
      entry.subEl.textContent = formattedSublabel;
      entry.subEl.style.display = '';
    } else {
      entry.subEl.textContent = '';
      entry.subEl.style.display = 'none';
    }

    if (formattedKeyHint) {
      entry.keyEl.textContent = formattedKeyHint;
      entry.keyEl.style.display = '';
    } else {
      entry.keyEl.textContent = '';
      entry.keyEl.style.display = 'none';
    }

    if (accent) {
      entry.el.style.setProperty('--pin-accent', accent);
    } else {
      entry.el.style.removeProperty('--pin-accent');
    }
  }
}
