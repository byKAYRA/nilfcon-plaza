import * as THREE from 'three';

const BUBBLE_DURATION_SEC = 6.0;
const TAG_BASE_Y = 2.32;
const BUBBLE_BASE_Y = 2.84;

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const clean = text.trim().replace(/\s+/g, ' ');
  if (!clean) return [''];
  const words = clean.split(' ');
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) {
        lines.push(current);
        if (lines.length >= maxLines) {
          lines[maxLines - 1] = truncateToWidth(ctx, `${lines[maxLines - 1]}…`, maxWidth);
          return lines;
        }
      }
      if (ctx.measureText(word).width > maxWidth) {
        lines.push(truncateToWidth(ctx, word, maxWidth));
        current = '';
        if (lines.length >= maxLines) return lines;
      } else {
        current = word;
      }
    }
  }
  if (current) {
    if (lines.length < maxLines) {
      lines.push(current);
    } else {
      lines[maxLines - 1] = truncateToWidth(ctx, `${lines[maxLines - 1]}…`, maxWidth);
    }
  }
  return lines;
}

function truncateToWidth(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let out = text;
  while (out.length > 1 && ctx.measureText(`${out}…`).width > maxWidth) {
    out = out.slice(0, -1);
  }
  return `${out}…`;
}

export class NametagSystem {
  private parent: THREE.Group | null = null;
  private tagSprite: THREE.Sprite | null = null;
  private tagCanvas: HTMLCanvasElement;
  private tagTexture: THREE.CanvasTexture;
  private tagMaterial: THREE.SpriteMaterial;

  private bubbleSprite: THREE.Sprite | null = null;
  private bubbleCanvas: HTMLCanvasElement;
  private bubbleTexture: THREE.CanvasTexture;
  private bubbleMaterial: THREE.SpriteMaterial;

  private bubbleTimer = 0;
  private bubbleAge = 0;
  private bubbleMegaphone = false;
  private bubbleBaseScaleX = 1.85;
  private bubbleBaseScaleY = 0.72;

  private currentName = '';
  private currentColor = '#D4A259';
  private currentTitle = '';

  constructor() {
    this.tagCanvas = document.createElement('canvas');
    this.tagCanvas.width = 512;
    this.tagCanvas.height = 148;
    this.tagTexture = new THREE.CanvasTexture(this.tagCanvas);
    this.tagTexture.colorSpace = THREE.SRGBColorSpace;
    this.tagTexture.minFilter = THREE.LinearFilter;
    this.tagTexture.magFilter = THREE.LinearFilter;
    this.tagMaterial = new THREE.SpriteMaterial({
      map: this.tagTexture,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      sizeAttenuation: true,
    });

    this.bubbleCanvas = document.createElement('canvas');
    this.bubbleCanvas.width = 640;
    this.bubbleCanvas.height = 256;
    this.bubbleTexture = new THREE.CanvasTexture(this.bubbleCanvas);
    this.bubbleTexture.colorSpace = THREE.SRGBColorSpace;
    this.bubbleTexture.minFilter = THREE.LinearFilter;
    this.bubbleTexture.magFilter = THREE.LinearFilter;
    this.bubbleMaterial = new THREE.SpriteMaterial({
      map: this.bubbleTexture,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      sizeAttenuation: true,
      opacity: 0,
    });
  }

  attach(parent: THREE.Group, name: string, color: string, title: string): void {
    this.detachSprites();
    this.parent = parent;

    this.tagSprite = new THREE.Sprite(this.tagMaterial);
    this.tagSprite.position.set(0, TAG_BASE_Y, 0);
    this.tagSprite.scale.set(1.75, 0.5, 1);
    this.tagSprite.renderOrder = 20;
    parent.add(this.tagSprite);

    this.bubbleSprite = new THREE.Sprite(this.bubbleMaterial);
    this.bubbleSprite.position.set(0, BUBBLE_BASE_Y, 0);
    this.bubbleSprite.scale.set(this.bubbleBaseScaleX, this.bubbleBaseScaleY, 1);
    this.bubbleSprite.visible = false;
    this.bubbleSprite.renderOrder = 22;
    parent.add(this.bubbleSprite);

    this.updateTag(name, color, title);
  }

  updateTag(name: string, color: string, title: string): void {
    this.currentName = name.trim() || 'Misafir';
    this.currentColor = color || '#D4A259';
    this.currentTitle = title.trim();

    const ctx = this.tagCanvas.getContext('2d');
    if (!ctx) return;

    const w = this.tagCanvas.width;
    const h = this.tagCanvas.height;
    ctx.clearRect(0, 0, w, h);

    // Subtle title pill
    if (this.currentTitle) {
      ctx.font = '600 22px system-ui, -apple-system, "Segoe UI", sans-serif';
      const titleText = truncateToWidth(ctx, this.currentTitle, 380);
      const tw = Math.min(430, ctx.measureText(titleText).width + 36);
      const tx = (w - tw) / 2;
      const ty = 14;
      const th = 36;

      drawRoundedRect(ctx, tx, ty, tw, th, 18);
      ctx.fillStyle = 'rgba(18, 24, 34, 0.72)';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = 'rgba(212, 162, 89, 0.52)';
      ctx.stroke();

      ctx.fillStyle = '#F4EFE6';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(titleText, w / 2, ty + th / 2 + 1);
    }

    // Main name pill
    ctx.font = '700 38px system-ui, -apple-system, "Segoe UI", sans-serif';
    const nameText = truncateToWidth(ctx, this.currentName, 390);
    const dotSize = 18;
    const nameWidth = ctx.measureText(nameText).width;
    const pillW = Math.min(w - 16, nameWidth + dotSize + 58);
    const pillH = 68;
    const pillX = (w - pillW) / 2;
    const pillY = 62;

    drawRoundedRect(ctx, pillX, pillY, pillW, pillH, 34);
    ctx.fillStyle = 'rgba(15, 20, 28, 0.84)';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = this.currentColor;
    ctx.stroke();

    // Colored NilfCon dot
    const dotX = pillX + 30;
    const dotY = pillY + pillH / 2;
    ctx.beginPath();
    ctx.arc(dotX, dotY, dotSize / 2, 0, Math.PI * 2);
    ctx.fillStyle = this.currentColor;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#FFF8EC';
    ctx.stroke();

    // Player name
    ctx.fillStyle = '#FAF6EF';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(nameText, dotX + 20, dotY + 1);

    this.tagTexture.needsUpdate = true;
  }

  showBubble(text: string, megaphone = false): void {
    const trimmed = text.trim();
    if (!trimmed || !this.bubbleSprite) return;

    const ctx = this.bubbleCanvas.getContext('2d');
    if (!ctx) return;

    const w = this.bubbleCanvas.width;
    const h = this.bubbleCanvas.height;
    ctx.clearRect(0, 0, w, h);

    const fontSize = megaphone ? 32 : 30;
    ctx.font = `${megaphone ? '800' : '600'} ${fontSize}px system-ui, -apple-system, "Segoe UI", sans-serif`;

    const prefix = megaphone ? '📣 ' : '';
    const lines = wrapText(ctx, `${prefix}${trimmed}`, w - 96, 3);
    const lineHeight = megaphone ? 42 : 38;

    let maxLineW = 0;
    for (const line of lines) {
      maxLineW = Math.max(maxLineW, ctx.measureText(line).width);
    }

    const boxW = Math.min(w - 24, Math.max(190, maxLineW + 64));
    const headerH = megaphone ? 34 : 0;
    const boxH = Math.min(h - 40, lines.length * lineHeight + 38 + headerH);
    const boxX = (w - boxW) / 2;
    const boxY = h - 32 - boxH;
    const radius = megaphone ? 24 : 28;

    // Drop shadow
    ctx.save();
    ctx.shadowColor = megaphone ? 'rgba(212, 162, 89, 0.55)' : 'rgba(0, 0, 0, 0.42)';
    ctx.shadowBlur = 16;
    ctx.shadowOffsetY = 4;

    drawRoundedRect(ctx, boxX, boxY, boxW, boxH, radius);
    if (megaphone) {
      const grad = ctx.createLinearGradient(boxX, boxY, boxX, boxY + boxH);
      grad.addColorStop(0, '#3D2712');
      grad.addColorStop(1, '#24170C');
      ctx.fillStyle = grad;
    } else {
      ctx.fillStyle = 'rgba(250, 246, 239, 0.96)';
    }
    ctx.fill();
    ctx.restore();

    // Pointer triangle
    ctx.beginPath();
    ctx.moveTo(w / 2 - 14, boxY + boxH - 2);
    ctx.lineTo(w / 2, boxY + boxH + 18);
    ctx.lineTo(w / 2 + 14, boxY + boxH - 2);
    ctx.closePath();
    ctx.fillStyle = megaphone ? '#24170C' : 'rgba(250, 246, 239, 0.96)';
    ctx.fill();

    // Border stroke
    drawRoundedRect(ctx, boxX, boxY, boxW, boxH, radius);
    ctx.lineWidth = megaphone ? 6 : 3.5;
    ctx.strokeStyle = megaphone ? '#F2C14E' : 'rgba(42, 52, 66, 0.25)';
    ctx.stroke();

    // Triangle border lines
    ctx.beginPath();
    ctx.moveTo(w / 2 - 14, boxY + boxH);
    ctx.lineTo(w / 2, boxY + boxH + 18);
    ctx.lineTo(w / 2 + 14, boxY + boxH);
    ctx.lineWidth = megaphone ? 5 : 3;
    ctx.strokeStyle = megaphone ? '#F2C14E' : 'rgba(42, 52, 66, 0.25)';
    ctx.stroke();

    if (megaphone) {
      ctx.font = '800 20px system-ui, -apple-system, "Segoe UI", sans-serif';
      ctx.fillStyle = '#F2C14E';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('NILFCON DUYURU', w / 2, boxY + 24);
      ctx.font = `800 ${fontSize}px system-ui, -apple-system, "Segoe UI", sans-serif`;
    }

    // Text lines
    ctx.fillStyle = megaphone ? '#FFF6DE' : '#1E242B';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const textStartY = boxY + headerH + (boxH - headerH - (lines.length - 1) * lineHeight) / 2;
    lines.forEach((line, i) => {
      ctx.fillText(line, w / 2, textStartY + i * lineHeight);
    });

    this.bubbleTexture.needsUpdate = true;
    this.bubbleMegaphone = megaphone;
    this.bubbleTimer = BUBBLE_DURATION_SEC;
    this.bubbleAge = 0;

    this.bubbleBaseScaleX = megaphone ? 2.25 : 1.95;
    this.bubbleBaseScaleY = megaphone ? 0.9 : 0.78;
    this.bubbleSprite.visible = true;
    this.bubbleMaterial.opacity = 1;
  }

  update(dt: number): void {
    if (!this.bubbleSprite || this.bubbleTimer <= 0) return;

    this.bubbleAge += dt;
    this.bubbleTimer = Math.max(0, this.bubbleTimer - dt);

    // Pop-in spring over first 0.22s
    let pop = 1;
    if (this.bubbleAge < 0.22) {
      const t = this.bubbleAge / 0.22;
      pop = 0.65 + 0.35 * (1 - Math.pow(1 - t, 3)) + Math.sin(t * Math.PI) * 0.08;
    }

    // Gentle fade out in final 0.7s
    const fade = this.bubbleTimer < 0.7 ? this.bubbleTimer / 0.7 : 1;
    this.bubbleMaterial.opacity = fade;

    // Slight float bob
    const floatY = Math.sin(this.bubbleAge * 2.4) * 0.03 + (1 - fade) * 0.14;
    const megaPulse = this.bubbleMegaphone ? 1 + Math.sin(this.bubbleAge * 6.5) * 0.025 : 1;
    this.bubbleSprite.position.set(0, BUBBLE_BASE_Y + floatY, 0);
    this.bubbleSprite.scale.set(
      this.bubbleBaseScaleX * pop * megaPulse,
      this.bubbleBaseScaleY * pop * megaPulse,
      1
    );

    if (this.bubbleTimer <= 0) {
      this.bubbleSprite.visible = false;
      this.bubbleMaterial.opacity = 0;
    }
  }

  getInfo(): { name: string; color: string; title: string } {
    return { name: this.currentName, color: this.currentColor, title: this.currentTitle };
  }

  private detachSprites(): void {
    if (this.parent) {
      if (this.tagSprite) this.parent.remove(this.tagSprite);
      if (this.bubbleSprite) this.parent.remove(this.bubbleSprite);
    }
    this.tagSprite = null;
    this.bubbleSprite = null;
    this.parent = null;
  }

  dispose(): void {
    this.detachSprites();
    this.tagTexture.dispose();
    this.tagMaterial.dispose();
    this.bubbleTexture.dispose();
    this.bubbleMaterial.dispose();
  }
}
