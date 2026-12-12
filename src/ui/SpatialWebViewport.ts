import * as THREE from 'three';
import * as xb from 'xrblocks';
import {
  RemoteBrowserClient,
  type RemoteTabStateMessage,
} from '../browser/remoteBrowserClient';

const TEXTURE_WIDTH = 1280;
const TEXTURE_HEIGHT = 720;
const DRAG_SCROLL_THRESHOLD_PX = 16;

export interface SpatialWebViewportCallbacks {
  onFocusViewport: () => void;
  onRemoteState: (state: RemoteTabStateMessage) => void;
}

/**
 * Interactive 3D WebXR Web Viewport (`xb.MeshScript`) embedded directly inside
 * each spatial `BrowserWindowCard`.
 *
 * Renders live headless Chromium frames onto a crisp 1280x720 3D texture right
 * in stereo WebXR space (zero popup HTML iframes) and maps XR laser rays, hand
 * direct touches, drag-scrolling, desktop wheel, and 3D virtual keyboard input
 * directly into real webpage DOM coordinates.
 */
export class SpatialWebViewport extends xb.MeshScript {
  readonly texture: THREE.CanvasTexture;
  private readonly callbacks: SpatialWebViewportCallbacks;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly client: RemoteBrowserClient;
  private readonly wheelListener: (e: WheelEvent) => void;

  private lastFrameBitmap: ImageBitmap | null = null;
  private hoverCoords: {x: number; y: number} | null = null;
  private lastMoveSentAt = 0;
  private activeSelect: {
    startX: number;
    startY: number;
    lastY: number;
    dragged: boolean;
  } | null = null;

  private currentUrl = '';
  private connectionStatus: 'connecting' | 'connected' | 'disconnected' = 'disconnected';
  private lastError = '';
  private isLoading = false;
  private isHovered = false;
  private isActive = false;
  private frameCount = 0;

  constructor(callbacks: SpatialWebViewportCallbacks) {
    const canvas = document.createElement('canvas');
    canvas.width = TEXTURE_WIDTH;
    canvas.height = TEXTURE_HEIGHT;
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.minFilter = THREE.LinearFilter;
    texture.magFilter = THREE.LinearFilter;
    texture.generateMipmaps = false;

    const geometry = new THREE.PlaneGeometry(1, 1);
    // Invisible raycast UV hit surface sitting flush in front of the native xb.UIImage
    // inside BrowserWindowCard so WebXR laser rays, drag-scroll, and hand direct-touch
    // map 1:1 into live Chromium viewport pixels without any Z-fighting.
    const material = new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0,
      colorWrite: false,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    super(geometry, material);

    this.callbacks = callbacks;
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.texture = texture;
    this.name = 'Immersive 3D Web Viewport';
    this.visible = false;
    this.renderOrder = 20;

    this.client = new RemoteBrowserClient({
      onFrame: (bitmap) => {
        if (this.lastFrameBitmap) {
          this.lastFrameBitmap.close();
        }
        this.lastFrameBitmap = bitmap;
        this.frameCount += 1;
        this.redrawCanvas();
        document.body.dataset.viewportFrames = String(this.frameCount);
      },
      onState: (state) => {
        this.isLoading = state.loading;
        this.lastError = state.error ?? '';
        if (state.url && state.url !== 'about:blank') {
          this.currentUrl = state.url;
        }
        if (!this.lastFrameBitmap || this.lastError) {
          this.redrawCanvas();
        }
        this.callbacks.onRemoteState(state);
      },
      onConnectionChange: (status) => {
        this.connectionStatus = status;
        document.body.dataset.viewportStatus = status;
        if (!this.lastFrameBitmap) {
          this.redrawCanvas();
        }
      },
    });

    // Desktop simulator convenience: mouse wheel scrolls the hovered 3D webpage
    this.wheelListener = (ev: WheelEvent) => {
      if (!this.isActive || !this.visible || !this.isHovered) return;
      ev.preventDefault();
      const x = this.hoverCoords?.x ?? TEXTURE_WIDTH / 2;
      const y = this.hoverCoords?.y ?? TEXTURE_HEIGHT / 2;
      this.client.wheel(x, y, ev.deltaX, ev.deltaY);
    };
    window.addEventListener('wheel', this.wheelListener, {passive: false});

    this.drawPlaceholder('Connecting to PrismXR Chromium Engine...');
  }

  /**
   * Positions and scales the 3D web screen inside its parent BrowserWindowCard
   * so it stays flush with the chrome frame even when resized in XR.
   */
  setLayout(widthMeters: number, heightMeters: number, centerY: number): void {
    this.scale.set(Math.max(0.2, widthMeters), Math.max(0.15, heightMeters), 1);
    this.position.set(0, centerY, 0.011);
  }

  /**
   * Activates live Chromium streaming for a real web URL inside this 3D mesh.
   */
  activate(tabId: string, incognito: boolean, url: string): void {
    const switchingTabOrUrl = !this.isActive || this.currentUrl !== url;
    this.isActive = true;
    this.visible = true;
    this.currentUrl = url;
    this.lastError = '';

    if (switchingTabOrUrl) {
      this.isLoading = true;
      if (this.lastFrameBitmap) {
        this.lastFrameBitmap.close();
        this.lastFrameBitmap = null;
      }
      this.drawPlaceholder(`Loading ${url}...`);
    }

    this.client.connect(tabId, incognito, url);
  }

  /**
   * Hides the 3D live viewport when displaying native internal `chrome://` pages.
   */
  deactivate(): void {
    if (!this.isActive && !this.visible) return;
    this.isActive = false;
    this.visible = false;
    this.isHovered = false;
    this.hoverCoords = null;
    this.activeSelect = null;
  }

  /**
   * Temporarily masks visibility (e.g. while the Chrome overflow menu is open)
   * without dropping the live remote tab session.
   */
  setMenuOccluded(occluded: boolean): void {
    if (!this.isActive) return;
    this.visible = !occluded;
  }

  reload(): void {
    if (!this.isActive) return;
    this.isLoading = true;
    this.client.reload();
  }

  goBack(): void {
    if (!this.isActive) return;
    this.client.goBack();
  }

  goForward(): void {
    if (!this.isActive) return;
    this.client.goForward();
  }

  scrollBy(deltaY: number): void {
    if (!this.isActive) return;
    this.client.wheel(TEXTURE_WIDTH / 2, TEXTURE_HEIGHT / 2, 0, deltaY);
  }

  sendText(text: string): void {
    if (!this.isActive) return;
    this.client.typeText(text);
  }

  sendKey(key: string): void {
    if (!this.isActive) return;
    this.client.pressKey(key);
  }

  // --- XR Blocks Native Raycast & Direct-Touch Interaction Handlers ---

  onHoverStart(event: xb.HoverEvent): void {
    if (!this.isActive || !this.visible) return;
    this.isHovered = true;
    this.handlePointerHover(event);
    event.stopPropagation();
  }

  onHovering(event: xb.HoverEvent): void {
    if (!this.isActive || !this.visible) return;
    this.isHovered = true;
    this.handlePointerHover(event);
    event.stopPropagation();
  }

  onHoverEnd(): void {
    this.isHovered = false;
    this.hoverCoords = null;
    this.redrawCanvas();
  }

  onObjectSelectStart(event: xb.SelectEvent): void {
    if (!this.isActive || !this.visible) return;
    event.stopGlobalPropagation();
    event.stopPropagation();
    this.callbacks.onFocusViewport();

    const coords = this.uvToPixels(event.intersection?.uv);
    if (!coords) return;
    this.hoverCoords = coords;
    this.activeSelect = {
      startX: coords.x,
      startY: coords.y,
      lastY: coords.y,
      dragged: false,
    };
    this.redrawCanvas();
  }

  onObjectSelecting(event: xb.SelectEvent): void {
    if (!this.isActive || !this.visible || !this.activeSelect) return;
    event.stopPropagation();

    const coords = this.uvToPixels(event.intersection?.uv);
    if (!coords) return;
    this.hoverCoords = coords;

    const totalDy = coords.y - this.activeSelect.startY;
    if (!this.activeSelect.dragged && Math.abs(totalDy) >= DRAG_SCROLL_THRESHOLD_PX) {
      this.activeSelect.dragged = true;
    }

    if (this.activeSelect.dragged) {
      const stepDy = coords.y - this.activeSelect.lastY;
      this.activeSelect.lastY = coords.y;
      if (Math.abs(stepDy) >= 2) {
        // Dragging ray upward scrolls page down (natural touch-scroll feel in XR)
        this.client.wheel(coords.x, coords.y, 0, -stepDy * 2.4);
      }
    }
    this.redrawCanvas();
  }

  onObjectSelectEnd(event: xb.SelectEvent): void {
    if (!this.isActive || !this.visible) return;
    event.stopPropagation();

    const coords = this.uvToPixels(event.intersection?.uv) ?? this.hoverCoords;
    const wasDrag = this.activeSelect?.dragged ?? false;
    this.activeSelect = null;

    if (!wasDrag && coords) {
      this.client.click(coords.x, coords.y);
    }
    this.redrawCanvas();
  }

  onObjectTouchStart(event: {
    preventDefault: () => void;
    stopPropagation: () => void;
    touchPosition?: THREE.Vector3;
  }): void {
    if (!this.isActive || !this.visible) return;
    event.preventDefault();
    event.stopPropagation();
    this.callbacks.onFocusViewport();
    const coords = this.worldPointToPixels(event.touchPosition);
    if (coords) {
      this.hoverCoords = coords;
      this.client.click(coords.x, coords.y);
      this.redrawCanvas();
    }
  }

  private handlePointerHover(event: xb.HoverEvent): void {
    const coords = this.uvToPixels(event.intersection?.uv);
    if (!coords) return;
    this.hoverCoords = coords;
    const now = performance.now();
    if (now - this.lastMoveSentAt >= 55) {
      this.lastMoveSentAt = now;
      this.client.pointerMove(coords.x, coords.y);
    }
    this.redrawCanvas();
  }

  private uvToPixels(uv?: THREE.Vector2): {x: number; y: number} | null {
    if (!uv) return null;
    const x = Math.max(0, Math.min(TEXTURE_WIDTH, Math.round(uv.x * TEXTURE_WIDTH)));
    const y = Math.max(
      0,
      Math.min(TEXTURE_HEIGHT, Math.round((1 - uv.y) * TEXTURE_HEIGHT)),
    );
    return {x, y};
  }

  private worldPointToPixels(worldPoint?: THREE.Vector3): {x: number; y: number} | null {
    if (!worldPoint) return null;
    const local = this.worldToLocal(worldPoint.clone());
    const u = local.x + 0.5;
    const v = local.y + 0.5;
    if (u < 0 || u > 1 || v < 0 || v > 1) return null;
    return {
      x: Math.round(u * TEXTURE_WIDTH),
      y: Math.round((1 - v) * TEXTURE_HEIGHT),
    };
  }

  private redrawCanvas(): void {
    const ctx = this.ctx;
    if (this.lastFrameBitmap) {
      ctx.drawImage(this.lastFrameBitmap, 0, 0, TEXTURE_WIDTH, TEXTURE_HEIGHT);
    } else {
      const msg = this.lastError
        ? `Unable to load page: ${this.lastError}`
        : this.connectionStatus === 'connecting'
          ? `Connecting to immersive Chromium engine for ${this.currentUrl}...`
          : `Loading ${this.currentUrl}...`;
      this.drawPlaceholder(msg, Boolean(this.lastError));
    }

    // Draw subtle non-intrusive error toast at top of 3D screen if a navigation was blocked
    if (this.lastFrameBitmap && this.lastError) {
      ctx.fillStyle = 'rgba(127, 29, 29, 0.92)';
      ctx.fillRect(0, 0, TEXTURE_WIDTH, 46);
      ctx.fillStyle = '#fecaca';
      ctx.font = '600 18px sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(`Blocked / Error: ${this.lastError}`, 20, 23);
    }

    // Draw crisp XR laser pointer reticle on the live 3D webpage surface
    if (this.hoverCoords) {
      const {x, y} = this.hoverCoords;
      const pressing = Boolean(this.activeSelect);
      ctx.save();
      ctx.beginPath();
      ctx.arc(x, y, pressing ? 11 : 9, 0, Math.PI * 2);
      ctx.fillStyle = pressing
        ? 'rgba(79, 140, 255, 0.42)'
        : 'rgba(255, 255, 255, 0.25)';
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = pressing ? '#60a5fa' : '#ffffff';
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(x, y, 2.5, 0, Math.PI * 2);
      ctx.fillStyle = '#4f8cff';
      ctx.fill();
      ctx.restore();
    }

    this.texture.needsUpdate = true;
  }

  private drawPlaceholder(statusText: string, isError = false): void {
    const ctx = this.ctx;
    const grad = ctx.createLinearGradient(0, 0, TEXTURE_WIDTH, TEXTURE_HEIGHT);
    grad.addColorStop(0, '#0c1220');
    grad.addColorStop(1, '#141e33');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, TEXTURE_WIDTH, TEXTURE_HEIGHT);

    // Subtle architectural grid
    ctx.strokeStyle = 'rgba(148, 174, 224, 0.08)';
    ctx.lineWidth = 1;
    for (let x = 0; x <= TEXTURE_WIDTH; x += 64) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, TEXTURE_HEIGHT);
      ctx.stroke();
    }
    for (let y = 0; y <= TEXTURE_HEIGHT; y += 64) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(TEXTURE_WIDTH, y);
      ctx.stroke();
    }

    // Centered status card
    ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
    ctx.strokeStyle = isError ? '#ef4444' : '#3b82f6';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(220, 260, 840, 190, 20);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = isError ? '#fca5a5' : '#93c5fd';
    ctx.font = '700 28px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(
      isError ? 'PrismXR Spatial Browser' : 'Immersive WebXR Live Viewport',
      TEXTURE_WIDTH / 2,
      320,
    );

    ctx.fillStyle = '#e2e8f0';
    ctx.font = '400 20px sans-serif';
    const trimmed =
      statusText.length > 82 ? `${statusText.slice(0, 79)}...` : statusText;
    ctx.fillText(trimmed, TEXTURE_WIDTH / 2, 372);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '400 15px sans-serif';
    ctx.fillText(
      'Real Chromium rendering directly to 3D WebGL texture | Click or drag ray to scroll',
      TEXTURE_WIDTH / 2,
      416,
    );

    this.texture.needsUpdate = true;
  }

  dispose(): void {
    window.removeEventListener('wheel', this.wheelListener);
    if (this.lastFrameBitmap) {
      this.lastFrameBitmap.close();
      this.lastFrameBitmap = null;
    }
    this.client.dispose();
    this.texture.dispose();
    this.geometry.dispose();
    if (Array.isArray(this.material)) {
      this.material.forEach((m) => m.dispose());
    } else {
      this.material.dispose();
    }
  }
}
