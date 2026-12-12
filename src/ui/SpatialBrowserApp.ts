import * as THREE from 'three';
import * as xb from 'xrblocks';
import type {BrowserStore} from '../browser/browserStore';
import type {BrowserSnapshot} from '../browser/types';
import {SpatialEnvironment} from '../scene/SpatialEnvironment';
import {disposeBannerCache} from '../scene/textures';
import {BrowserWindowCard} from './BrowserWindowCard';
import {SpatialKeyboard} from './SpatialKeyboard';

const _targetPos = new THREE.Vector3();
const _targetQuat = new THREE.Quaternion();
const _targetEuler = new THREE.Euler(0, 0, 0, 'YXZ');

interface WindowPoseTarget {
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  active: boolean;
}

/**
 * Root XR Blocks script coordinating:
 * - Multi-window curved Quest 3S browser arc (up to 3 simultaneous spatial windows)
 * - Smooth exponential damping when snapping windows into the arc
 * - Floating 3D Virtual Keyboard routed into the active window's omnibox
 * - Studio PBR workspace environment + live WebGPU/WebXR diagnostics detection
 */
export class SpatialBrowserApp extends xb.Script {
  readonly store: BrowserStore;
  private readonly environment: SpatialEnvironment;
  private windowCards = new Map<string, BrowserWindowCard>();
  private poseTargets = new Map<string, WindowPoseTarget>();
  private keyboard!: SpatialKeyboard;
  private unsubscribe?: () => void;
  private lastArcRadius = 1.10;
  private lastEnvironmentMode = 'studio';
  private lastUiThemePreset = '';

  constructor(store: BrowserStore, isSoftwareGl: boolean) {
    super();
    this.store = store;
    this.environment = new SpatialEnvironment(isSoftwareGl);
    this.name = 'PrismXR Spatial Browser';
  }

  async init() {
    this.add(this.environment);

    this.keyboard = new SpatialKeyboard({
      onChar: (text) => {
        const card = this.getActiveWindowCard();
        if (!card) return;
        card.handleVirtualKeyboardChar(text);
        this.keyboard.setPreviewText(card.getVirtualKeyboardPreview());
      },
      onBackspace: () => {
        const card = this.getActiveWindowCard();
        if (!card) return;
        card.handleVirtualKeyboardBackspace();
        this.keyboard.setPreviewText(card.getVirtualKeyboardPreview());
      },
      onClear: () => {
        const card = this.getActiveWindowCard();
        if (!card) return;
        card.handleVirtualKeyboardClear();
        this.keyboard.setPreviewText(card.getVirtualKeyboardPreview());
      },
      onEnter: () => {
        const card = this.getActiveWindowCard();
        if (!card) return;
        const keepOpen = card.handleVirtualKeyboardEnter();
        if (!keepOpen) {
          this.store.setKeyboardVisible(false);
        }
      },
      onClose: () => {
        this.store.setKeyboardVisible(false);
      },
    });
    this.keyboard.visible = false;
    this.keyboard.position.set(0, 1.0, -0.94);
    this.keyboard.rotation.x = -0.34;
    this.add(this.keyboard);

    this.unsubscribe = this.store.subscribe((snapshot) => this.syncFromStore(snapshot));
    this.syncFromStore(this.store.getSnapshot());

    void this.detectRuntimeDiagnostics();
  }

  snapAllWindowsToArc(): void {
    const snap = this.store.getSnapshot();
    const radius = snap.settings.arcRadius;
    for (const win of snap.windows) {
      this.assignArcTarget(win.id, win.slotIndex, radius, true);
    }
  }

  update() {
    const dt = Math.min(xb.getDeltaTime(), 0.1);
    const factor = 1 - Math.exp(-8.5 * dt);

    for (const [id, target] of this.poseTargets.entries()) {
      if (!target.active) continue;
      const card = this.windowCards.get(id);
      if (!card) continue;

      if (xb.user.isManipulating(card)) {
        target.active = false;
        continue;
      }

      card.position.lerp(target.position, factor);
      card.quaternion.slerp(target.quaternion, factor);

      if (
        card.position.distanceToSquared(target.position) < 0.00004 &&
        card.quaternion.angleTo(target.quaternion) < 0.004
      ) {
        card.position.copy(target.position);
        card.quaternion.copy(target.quaternion);
        target.active = false;
      }
    }

    for (const card of this.windowCards.values()) {
      card.syncWebViewportTransform();
    }
  }

  private getActiveWindowCard(): BrowserWindowCard | undefined {
    const activeId = this.store.getActiveWindow().id;
    return this.windowCards.get(activeId);
  }

  private syncFromStore(snapshot: BrowserSnapshot): void {
    // 1. Sync XR Blocks global theme preset subtly with user theme
    const desiredPreset =
      snapshot.settings.theme === 'colorful' ? 'colorful' : 'grayGlass';
    if (desiredPreset !== this.lastUiThemePreset) {
      this.lastUiThemePreset = desiredPreset;
      xb.ui.theme = desiredPreset;
    }

    // 2. Sync AR Passthrough vs VR Studio environment mode
    if (snapshot.settings.environmentMode !== this.lastEnvironmentMode) {
      this.lastEnvironmentMode = snapshot.settings.environmentMode;
      this.environment.setEnvironmentMode(snapshot.settings.environmentMode);
    }

    const arcRadiusChanged =
      Math.abs(snapshot.settings.arcRadius - this.lastArcRadius) > 0.001;
    this.lastArcRadius = snapshot.settings.arcRadius;

    // 3. Remove closed windows
    const liveIds = new Set(snapshot.windows.map((w) => w.id));
    for (const [id, card] of this.windowCards.entries()) {
      if (!liveIds.has(id)) {
        this.remove(card.webViewport);
        card.dispose();
        this.remove(card);
        this.windowCards.delete(id);
        this.poseTargets.delete(id);
      }
    }

    // 4. Add new windows & sync all window cards
    for (const win of snapshot.windows) {
      let card = this.windowCards.get(win.id);
      if (!card) {
        card = new BrowserWindowCard(win.id, this.store, {
          onFocusWindow: (windowId) => this.store.setActiveWindow(windowId),
          onRequestArcReset: () => this.snapAllWindowsToArc(),
        });
        // Start slightly behind target for crisp spatial arrival
        const initialPose = computeArcPose(win.slotIndex, snapshot.settings.arcRadius);
        card.position.copy(initialPose.position).add(new THREE.Vector3(0, -0.04, -0.08));
        card.quaternion.copy(initialPose.quaternion);
        this.add(card);
        this.add(card.webViewport);
        card.syncWebViewportTransform();
        this.windowCards.set(win.id, card);
        this.assignArcTarget(win.id, win.slotIndex, snapshot.settings.arcRadius, true);
      } else if (arcRadiusChanged) {
        this.assignArcTarget(win.id, win.slotIndex, snapshot.settings.arcRadius, true);
      }

      card.sync(snapshot);
      card.syncWebViewportTransform();
    }

    // 5. Update 3D virtual keyboard visibility & preview
    this.keyboard.visible = snapshot.keyboardVisible;
    if (snapshot.keyboardVisible) {
      const activeCard = this.getActiveWindowCard();
      this.keyboard.setPreviewText(activeCard?.getVirtualKeyboardPreview() ?? '');
    }

    // 6. Drive 3D gimbal orb telemetry from active tab state
    const activeWin = this.store.getActiveWindow();
    const activeTab = this.store.getActiveTab(activeWin.id);
    this.environment.setLoadingActivity(activeTab.loading, activeWin.incognito);
  }

  private assignArcTarget(
    windowId: string,
    slotIndex: number,
    arcRadius: number,
    activate: boolean,
  ): void {
    const pose = computeArcPose(slotIndex, arcRadius);
    let target = this.poseTargets.get(windowId);
    if (!target) {
      target = {
        position: pose.position.clone(),
        quaternion: pose.quaternion.clone(),
        active: activate,
      };
      this.poseTargets.set(windowId, target);
    } else {
      target.position.copy(pose.position);
      target.quaternion.copy(pose.quaternion);
      target.active = activate;
    }
  }

  private async detectRuntimeDiagnostics(): Promise<void> {
    const renderer = xb.core.renderer;
    const isWebGpuRenderer = renderer ? xb.isWebGPURenderer(renderer) : false;
    const backendObj = renderer as unknown as {backend?: {isWebGPUBackend?: boolean}};
    const usingNativeWebGpu = Boolean(isWebGpuRenderer && backendObj?.backend?.isWebGPUBackend);

    const hasNavigatorGpu = typeof navigator !== 'undefined' && 'gpu' in navigator;
    const hasWebXr = typeof navigator !== 'undefined' && 'xr' in navigator;

    let adapterInfo = 'WebGL2 Hardware / Software Driver';
    if (hasNavigatorGpu) {
      try {
        const navGpu = (navigator as unknown as {
          gpu: {requestAdapter: () => Promise<{info?: {vendor?: string; architecture?: string; description?: string}} | null>};
        }).gpu;
        const adapter = await navGpu.requestAdapter();
        if (adapter?.info) {
          const parts = [
            adapter.info.vendor,
            adapter.info.architecture,
            adapter.info.description,
          ].filter(Boolean);
          if (parts.length > 0) {
            adapterInfo = parts.join(' - ');
          }
        } else if (adapter) {
          adapterInfo = 'WebGPU Adapter Ready';
        }
      } catch {
        // Keep clean fallback string
      }
    }

    this.store.updateDiagnostics({
      requestedBackend: isWebGpuRenderer ? 'webgpu' : 'webgl',
      activeBackend: usingNativeWebGpu
        ? 'WebGPU'
        : isWebGpuRenderer
          ? 'WebGL2 (WebGPURenderer fallback)'
          : 'WebGL2 Multiview',
      hasNavigatorGpu,
      hasWebXr,
      adapterInfo,
    });
  }

  dispose() {
    this.unsubscribe?.();
    for (const card of this.windowCards.values()) {
      card.dispose();
    }
    this.windowCards.clear();
    disposeBannerCache();
  }
}

function computeArcPose(
  slotIndex: number,
  arcRadius: number,
): {position: THREE.Vector3; quaternion: THREE.Quaternion} {
  // Ergonomic Quest 3S panoramic curved arc: center (0 deg), right (+36 deg), left (-36 deg)
  const angleRad = slotIndex * 0.62;
  const x = Math.sin(angleRad) * arcRadius;
  const z = -Math.cos(angleRad) * arcRadius;
  const y = 1.46;

  _targetPos.set(x, y, z);
  _targetEuler.set(0, -angleRad, 0, 'YXZ');
  _targetQuat.setFromEuler(_targetEuler);

  return {
    position: _targetPos.clone(),
    quaternion: _targetQuat.clone(),
  };
}
