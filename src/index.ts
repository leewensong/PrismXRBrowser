import * as THREE from 'three';
import * as xb from 'xrblocks';
import {BrowserStore} from './browser/browserStore';
import {DesktopCompanionHud} from './ui/DesktopCompanionHud';
import {SpatialBrowserApp} from './ui/SpatialBrowserApp';

function detectSoftwareGl(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

/**
 * When running under software WebGL (e.g. SwiftShader headless preview), pace
 * Three.js's continuous animation loop using a GPU fence + short cooldown so
 * software rasterization never saturates CPU cores. Hardware GPUs and XR
 * headsets bypass this completely and run at native 90Hz+.
 */
function installSoftwareGlLoopPacer(): void {
  const original = THREE.WebGLRenderer.prototype.setAnimationLoop;
  THREE.WebGLRenderer.prototype.setAnimationLoop = function (
    this: THREE.WebGLRenderer,
    callback: XRFrameRequestCallback | null,
  ) {
    if (!callback) {
      return original.call(this, null);
    }
    let lastRenderAt = 0;
    let fencePending = false;
    const gl = this.getContext() as WebGL2RenderingContext | null;
    const paced: XRFrameRequestCallback = (time, frame) => {
      if (this.xr.isPresenting) {
        callback(time, frame);
        return;
      }
      const now = performance.now();
      if (fencePending || now - lastRenderAt < 85) {
        return;
      }
      lastRenderAt = now;
      callback(time, frame);
      if (gl && 'fenceSync' in gl) {
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        if (sync) {
          gl.flush();
          fencePending = true;
          const poll = () => {
            const status = gl.clientWaitSync(sync, 0, 0);
            if (status === gl.TIMEOUT_EXPIRED) {
              window.setTimeout(poll, 16);
              return;
            }
            gl.deleteSync(sync);
            window.setTimeout(() => {
              fencePending = false;
            }, 60);
          };
          window.setTimeout(poll, 16);
        }
      }
    };
    return original.call(this, paced);
  };
}

async function start(): Promise<void> {
  const isSoftwareGl = detectSoftwareGl();
  if (isSoftwareGl) {
    installSoftwareGlLoopPacer();
  }

  const params = new URLSearchParams(window.location.search);
  const autostart = params.has('autostart');
  const forceWebGPU = params.get('rendererBackend') === 'webgpu';

  const store = new BrowserStore({
    storage: window.localStorage,
  });
  store.updateDiagnostics({
    requestedBackend: forceWebGPU ? 'webgpu' : 'webgl',
    activeBackend: forceWebGPU ? 'WebGPU' : 'WebGL2 Multiview',
    isSoftwareGl,
    targetFps: 90,
    framebufferScale: isSoftwareGl ? 0.85 : 1.0,
  });

  const browserApp = new SpatialBrowserApp(store, isSoftwareGl);
  const companionHud = new DesktopCompanionHud(store, {
    onSnapArc: () => browserApp.snapAllWindowsToArc(),
  });

  // Expose HUD visibility synced with simulator / XR session lifecycle
  const lifecycleObserver = new (class extends xb.Script {
    onSimulatorStarted() {
      companionHud.setVisible(true);
    }
    onXRSessionStarted() {
      // In real headset immersive XR, keep 2D DOM HUD hidden so only spatial UI shows
      const isPresenting = Boolean(xb.core.renderer?.xr?.isPresenting);
      companionHud.setVisible(!isPresenting);
    }
    onXRSessionEnded() {
      companionHud.setVisible(false);
    }
  })();

  const options = new xb.Options();
  // Default to THREE.WebGLRenderer (WebGL2 Multiview + Foveation) so XR Blocks
  // MSDF spatial UI fonts render crisply without the missing @pmndrs/uikit/webgpu
  // submodule in Vite, while still supporting ?rendererBackend=webgpu opt-in and
  // real navigator.gpu adapter diagnostics in chrome://gpu.
  if (forceWebGPU) {
    options.enableWebGPU();
  }
  options.antialias = !isSoftwareGl;
  options.fallbackToVR = true;
  options.targetFrameRate = 90;
  options.framebufferScaleFactor = isSoftwareGl ? 0.85 : 1.0;

  options.enableReticles();
  options.enableHands();
  options.enableXRTransitions();
  options.xrButton.showEnterSimulatorButton = true;
  if (autostart) {
    options.xrButton.alwaysAutostartSimulator = true;
    options.simulator.instructions.showAutomatically = false;
  }

  options.setAppTitle('PrismXR Browser');
  options.setAppDescription(
    'WebXR spatial Chrome-class browser for Meta Quest 3S with live Google search, YouTube player, GitHub/Wikipedia live fetching, multi-window curved arc, tabs, bookmarks, incognito, and 3D virtual keyboard.',
  );

  xb.add(browserApp);
  xb.add(lifecycleObserver);
  await xb.init(options);

  if (isSoftwareGl && xb.core.renderer) {
    xb.core.renderer.setPixelRatio(1);
  }
}

document.addEventListener('DOMContentLoaded', () => {
  void start();
});
