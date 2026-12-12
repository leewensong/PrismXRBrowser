import * as THREE from 'three';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';
import * as xb from 'xrblocks';
import type {EnvironmentMode} from '../browser/types';
import {
  createBrushedMetalMap,
  createCarbonWeaveMap,
  createContactShadowTexture,
  createFloorGridTexture,
} from './textures';

const _targetAccent = new THREE.Color();

/**
 * Studio PBR 3D workspace anchored beneath the floating spatial browser arc:
 * - RoomEnvironment + PMREMGenerator reflections (WebGPU & WebGL2 compatible)
 * - Warm key light + cool HemisphereLight fill + rim fill
 * - Composite 8-part procedural Spatial Desk & Holo-Dock Console
 * - Composite 6-part procedural WebGPU Gimbal Orb reacting to page loading & Incognito state
 * - Toggleable VR Studio Floor Sanctuary (auto-hidden in AR Passthrough mode)
 */
export class SpatialEnvironment extends xb.Script {
  private readonly isSoftwareGl: boolean;
  private studioFloorGroup = new THREE.Group();
  private consoleGroup = new THREE.Group();
  private gimbalOuter?: THREE.Mesh;
  private gimbalInner?: THREE.Mesh;
  private gimbalCore?: THREE.Mesh;
  private statusStripMat?: THREE.MeshStandardMaterial;
  private orbGlowMat?: THREE.MeshStandardMaterial;
  private envTexture?: THREE.Texture;
  private disposables: Array<{dispose: () => void}> = [];

  private targetSpinSpeed = 0.55;
  private currentSpinSpeed = 0.55;
  private targetColorHex = 0x4f8cff;
  private elapsed = 0;

  constructor(isSoftwareGl: boolean) {
    super();
    this.isSoftwareGl = isSoftwareGl;
    this.name = 'Spatial browser workspace';
  }

  async init() {
    this.setupLightingAndEnvironment();
    this.buildStudioFloor();
    this.buildHoloDeskConsole();
    this.buildWebGpuGimbalOrb();
    this.setEnvironmentMode('studio');
  }

  setLoadingActivity(isLoading: boolean, incognito: boolean): void {
    this.targetSpinSpeed = isLoading ? 3.2 : 0.55;
    this.targetColorHex = incognito ? 0xa855f7 : isLoading ? 0x22d3ee : 0x4f8cff;
  }

  setEnvironmentMode(mode: EnvironmentMode): void {
    const showStudio = mode === 'studio';
    this.studioFloorGroup.visible = showStudio;

    if (xb.core.transition) {
      if (showStudio) {
        if (xb.core.transition.currentMode !== 'VR') {
          xb.core.transition.toVR({color: 0x0b101d});
        }
      } else if (xb.core.transition.currentMode !== 'AR') {
        xb.core.transition.toAR();
      }
    }
  }

  update() {
    const dt = Math.min(xb.getDeltaTime(), 0.1);
    this.elapsed += dt;

    // Frame-rate independent exponential damping for gimbal spin & accent tint
    const factor = 1 - Math.exp(-5.0 * dt);
    this.currentSpinSpeed += (this.targetSpinSpeed - this.currentSpinSpeed) * factor;

    if (this.gimbalOuter) {
      this.gimbalOuter.rotation.y += this.currentSpinSpeed * dt;
    }
    if (this.gimbalInner) {
      this.gimbalInner.rotation.x += this.currentSpinSpeed * 1.35 * dt;
      this.gimbalInner.rotation.z = Math.sin(this.elapsed * 0.9) * 0.25;
    }
    if (this.gimbalCore) {
      this.gimbalCore.rotation.y -= this.currentSpinSpeed * 1.8 * dt;
      this.gimbalCore.position.y = 0.11 + Math.sin(this.elapsed * 1.6) * 0.005;
    }

    _targetAccent.setHex(this.targetColorHex);
    if (this.statusStripMat) {
      this.statusStripMat.emissive.lerp(_targetAccent, factor);
      this.statusStripMat.color.lerp(_targetAccent, factor);
    }
    if (this.orbGlowMat) {
      this.orbGlowMat.emissive.lerp(_targetAccent, factor);
    }
  }

  private async setupLightingAndEnvironment() {
    const renderer = xb.core.renderer;
    if (renderer && 'toneMapping' in renderer) {
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.12;
      if ('shadowMap' in renderer && renderer.shadowMap) {
        renderer.shadowMap.enabled = !this.isSoftwareGl;
      }
      // Build studio IBL reflections using matching PMREMGenerator for WebGPU or WebGL
      try {
        const envScene = new RoomEnvironment();
        if (xb.isWebGPURenderer(renderer)) {
          const {PMREMGenerator} = await import('three/webgpu');
          const pmrem = new PMREMGenerator(renderer as never);
          this.envTexture = pmrem.fromScene(envScene, 0.04).texture;
          xb.core.scene.environment = this.envTexture;
          pmrem.dispose();
        } else {
          const pmrem = new THREE.PMREMGenerator(renderer as THREE.WebGLRenderer);
          this.envTexture = pmrem.fromScene(envScene, 0.04).texture;
          xb.core.scene.environment = this.envTexture;
          pmrem.dispose();
        }
        envScene.dispose();
      } catch {
        // Environment map is a progressive enhancement; lighting rig below guarantees crisp PBR.
      }
    }

    // Cool sky / slate ground fill paired with warm directional key + rim light
    const hemi = new THREE.HemisphereLight(0xcfe0ff, 0x262d3d, 2.2);
    hemi.position.set(0, 6, 0);
    this.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff1dc, 2.4);
    keyLight.position.set(2.4, 4.5, 2.2);
    if (!this.isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.near = 0.5;
      keyLight.shadow.camera.far = 12;
      keyLight.shadow.camera.left = -2.5;
      keyLight.shadow.camera.right = 2.5;
      keyLight.shadow.camera.top = 2.5;
      keyLight.shadow.camera.bottom = -2.5;
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.02;
    }
    this.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x7aa8ff, 1.0);
    rimLight.position.set(-2.6, 2.8, -2.5);
    this.add(rimLight);
  }

  private buildStudioFloor() {
    this.studioFloorGroup.name = 'VR studio sanctuary floor';
    this.studioFloorGroup.xb = {pointerEvents: 'none'};

    const floorGeo = new THREE.CircleGeometry(3.8, 48);
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0x111726,
      roughness: 0.78,
      metalness: 0.18,
    });
    const floorMesh = new THREE.Mesh(floorGeo, floorMat);
    floorMesh.rotation.x = -Math.PI / 2;
    floorMesh.position.y = 0.01;
    floorMesh.receiveShadow = !this.isSoftwareGl;
    floorMesh.xb = {pointerEvents: 'none'};

    const gridTex = createFloorGridTexture(this.isSoftwareGl ? 1 : 4);
    const gridGeo = new THREE.PlaneGeometry(5.6, 5.6);
    const gridMat = new THREE.MeshBasicMaterial({
      map: gridTex,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const gridMesh = new THREE.Mesh(gridGeo, gridMat);
    gridMesh.rotation.x = -Math.PI / 2;
    gridMesh.position.y = 0.032;
    gridMesh.xb = {pointerEvents: 'none'};

    // Architectural perimeter curb ring (disjoint Y offset, matte anodized slate)
    const rimGeo = new THREE.TorusGeometry(3.75, 0.028, 12, 64);
    const rimMat = new THREE.MeshStandardMaterial({
      color: 0x26324a,
      roughness: 0.42,
      metalness: 0.65,
    });
    const rimMesh = new THREE.Mesh(rimGeo, rimMat);
    rimMesh.rotation.x = Math.PI / 2;
    rimMesh.position.y = 0.028;
    rimMesh.xb = {pointerEvents: 'none'};

    this.studioFloorGroup.add(floorMesh, gridMesh, rimMesh);
    this.add(this.studioFloorGroup);
    this.disposables.push(floorGeo, floorMat, gridTex, gridGeo, gridMat, rimGeo, rimMat);
  }

  /**
   * Composite 8-part procedural Spatial Desk & Holo-Dock Console resting cleanly
   * below the Quest 3S browser arc so the workspace feels physical and grounded.
   */
  private buildHoloDeskConsole() {
    this.consoleGroup.name = 'Spatial holo-dock console';
    this.consoleGroup.position.set(0, 0.78, -1.08);
    this.consoleGroup.xb = {pointerEvents: 'none'};

    const aniso = this.isSoftwareGl ? 1 : 4;
    const brushedMap = createBrushedMetalMap(aniso);
    const carbonMap = createCarbonWeaveMap(aniso);
    const shadowMap = createContactShadowTexture();

    // 1. Primary silhouette: beveled curved-corner extruded anodized aluminum plinth
    const deckShape = createRoundedRectShape(1.16, 0.34, 0.06);
    const plinthGeo = new THREE.ExtrudeGeometry(deckShape, {
      depth: 0.026,
      bevelEnabled: true,
      bevelThickness: 0.006,
      bevelSize: 0.006,
      bevelSegments: 3,
    });
    plinthGeo.rotateX(Math.PI / 2);
    const aluminumMat = new THREE.MeshStandardMaterial({
      color: 0xb8c4d8,
      metalness: 0.86,
      roughness: 0.28,
      bumpMap: brushedMap,
      bumpScale: 0.002,
    });
    const plinth = new THREE.Mesh(plinthGeo, aluminumMat);
    plinth.position.y = 0.032;
    plinth.castShadow = !this.isSoftwareGl;
    plinth.receiveShadow = !this.isSoftwareGl;
    this.consoleGroup.add(plinth);

    // 2. Top matte carbon-weave surface inlay (roughness contrast >= 0.45 vs brushed metal)
    const inlayShape = createRoundedRectShape(1.06, 0.26, 0.045);
    const inlayGeo = new THREE.ExtrudeGeometry(inlayShape, {
      depth: 0.006,
      bevelEnabled: false,
    });
    inlayGeo.rotateX(Math.PI / 2);
    const carbonMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: carbonMap,
      roughness: 0.74,
      metalness: 0.14,
    });
    const inlay = new THREE.Mesh(inlayGeo, carbonMat);
    inlay.position.y = 0.041;
    inlay.receiveShadow = !this.isSoftwareGl;
    this.consoleGroup.add(inlay);

    // 3. Recessed central frosted trackpad plate
    const padGeo = new THREE.BoxGeometry(0.42, 0.006, 0.16);
    const padMat = new THREE.MeshPhysicalMaterial({
      color: 0x1b2538,
      roughness: 0.18,
      metalness: 0.12,
      clearcoat: 0.85,
      clearcoatRoughness: 0.14,
    });
    const trackpad = new THREE.Mesh(padGeo, padMat);
    trackpad.position.set(0, 0.044, 0.01);
    this.consoleGroup.add(trackpad);

    // 4. Luminous front WebGPU / Incognito status strip along console bevel
    const stripGeo = new THREE.BoxGeometry(0.66, 0.006, 0.008);
    this.statusStripMat = new THREE.MeshStandardMaterial({
      color: 0x4f8cff,
      emissive: 0x4f8cff,
      emissiveIntensity: 1.5,
      roughness: 0.2,
      metalness: 0.1,
    });
    const strip = new THREE.Mesh(stripGeo, this.statusStripMat);
    strip.position.set(0, 0.024, 0.172);
    this.consoleGroup.add(strip);

    // 5 & 6. Dual tapered architectural leg struts grounding the console to y = 0
    const legProfile = [
      new THREE.Vector2(0.045, 0),
      new THREE.Vector2(0.032, 0.04),
      new THREE.Vector2(0.018, 0.72),
      new THREE.Vector2(0.034, 0.77),
    ];
    const legGeo = new THREE.LatheGeometry(legProfile, 20);
    const darkAnodizedMat = new THREE.MeshStandardMaterial({
      color: 0x263042,
      roughness: 0.56,
      metalness: 0.72,
    });
    const leftLeg = new THREE.Mesh(legGeo, darkAnodizedMat);
    leftLeg.position.set(-0.42, -0.78, -0.02);
    const rightLeg = new THREE.Mesh(legGeo, darkAnodizedMat);
    rightLeg.position.set(0.42, -0.78, -0.02);
    this.consoleGroup.add(leftLeg, rightLeg);

    // 7. Crossbar stabilizer beam between the legs
    const braceGeo = new THREE.CylinderGeometry(0.012, 0.012, 0.84, 16);
    braceGeo.rotateZ(Math.PI / 2);
    const brace = new THREE.Mesh(braceGeo, aluminumMat);
    brace.position.set(0, -0.56, -0.02);
    this.consoleGroup.add(brace);

    // 8. Left Quest 3S Touch Plus controller charging dock cradle
    const cradleProfile = [
      new THREE.Vector2(0.068, 0),
      new THREE.Vector2(0.064, 0.014),
      new THREE.Vector2(0.048, 0.022),
      new THREE.Vector2(0.042, 0.012),
      new THREE.Vector2(0.0, 0.012),
    ];
    const cradleGeo = new THREE.LatheGeometry(cradleProfile, 24);
    const cradle = new THREE.Mesh(cradleGeo, darkAnodizedMat);
    cradle.position.set(-0.41, 0.041, 0.0);
    this.consoleGroup.add(cradle);

    // Soft radial contact shadow beneath the desk on the floor (y = 0.025)
    const shadowGeo = new THREE.PlaneGeometry(1.5, 0.8);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: shadowMap,
      transparent: true,
      opacity: 0.6,
      depthWrite: false,
    });
    const shadowPlane = new THREE.Mesh(shadowGeo, shadowMat);
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.set(0, -0.755, 0);
    this.consoleGroup.add(shadowPlane);

    this.add(this.consoleGroup);
    this.disposables.push(
      brushedMap,
      carbonMap,
      shadowMap,
      plinthGeo,
      aluminumMat,
      inlayGeo,
      carbonMat,
      padGeo,
      padMat,
      stripGeo,
      this.statusStripMat,
      legGeo,
      darkAnodizedMat,
      braceGeo,
      cradleGeo,
      shadowGeo,
      shadowMat,
    );
  }

  /**
   * Composite 6-part WebGPU Telemetry Gimbal Orb mounted on the right wing of the console.
   */
  private buildWebGpuGimbalOrb() {
    const orbGroup = new THREE.Group();
    orbGroup.name = 'WebGPU telemetry gimbal';
    orbGroup.position.set(0.41, 0.042, 0.0);
    orbGroup.xb = {pointerEvents: 'none'};

    // 1. Machined base collar
    const baseProfile = [
      new THREE.Vector2(0.066, 0),
      new THREE.Vector2(0.058, 0.018),
      new THREE.Vector2(0.044, 0.026),
      new THREE.Vector2(0.012, 0.026),
    ];
    const baseGeo = new THREE.LatheGeometry(baseProfile, 24);
    const titaniumMat = new THREE.MeshStandardMaterial({
      color: 0x354054,
      metalness: 0.82,
      roughness: 0.34,
    });
    const baseMesh = new THREE.Mesh(baseGeo, titaniumMat);
    orbGroup.add(baseMesh);

    // 2. Outer brushed titanium azimuth ring
    const outerRingGeo = new THREE.TorusGeometry(0.062, 0.0055, 14, 40);
    const chromeMat = new THREE.MeshStandardMaterial({
      color: 0xd0d9e8,
      metalness: 0.92,
      roughness: 0.16,
    });
    this.gimbalOuter = new THREE.Mesh(outerRingGeo, chromeMat);
    this.gimbalOuter.position.y = 0.11;
    orbGroup.add(this.gimbalOuter);

    // 3. Inner warm brass/copper elevation ring
    const innerRingGeo = new THREE.TorusGeometry(0.047, 0.0042, 12, 36);
    const brassMat = new THREE.MeshStandardMaterial({
      color: 0xd8a65a,
      metalness: 0.88,
      roughness: 0.24,
    });
    this.gimbalInner = new THREE.Mesh(innerRingGeo, brassMat);
    this.gimbalInner.position.y = 0.11;
    orbGroup.add(this.gimbalInner);

    // 4 & 5. Side pivot pins bridging the base to the outer gimbal
    const pinGeo = new THREE.CylinderGeometry(0.004, 0.004, 0.028, 12);
    const leftPin = new THREE.Mesh(pinGeo, brassMat);
    leftPin.position.set(0, 0.036, 0);
    orbGroup.add(leftPin);

    // 6. Faceted WebGPU core crystal
    const coreGeo = new THREE.OctahedronGeometry(0.026, 1);
    this.orbGlowMat = new THREE.MeshStandardMaterial({
      color: 0x1e2b45,
      emissive: 0x4f8cff,
      emissiveIntensity: 1.35,
      roughness: 0.18,
      metalness: 0.55,
    });
    this.gimbalCore = new THREE.Mesh(coreGeo, this.orbGlowMat);
    this.gimbalCore.position.y = 0.11;
    orbGroup.add(this.gimbalCore);

    this.consoleGroup.add(orbGroup);
    this.disposables.push(
      baseGeo,
      titaniumMat,
      outerRingGeo,
      chromeMat,
      innerRingGeo,
      brassMat,
      pinGeo,
      coreGeo,
      this.orbGlowMat,
    );
  }

  dispose() {
    this.envTexture?.dispose();
    for (const item of this.disposables) {
      item.dispose();
    }
    this.disposables = [];
  }
}

function createRoundedRectShape(width: number, height: number, radius: number): THREE.Shape {
  const s = new THREE.Shape();
  const hw = width / 2;
  const hh = height / 2;
  s.moveTo(-hw + radius, -hh);
  s.lineTo(hw - radius, -hh);
  s.quadraticCurveTo(hw, -hh, hw, -hh + radius);
  s.lineTo(hw, hh - radius);
  s.quadraticCurveTo(hw, hh, hw - radius, hh);
  s.lineTo(-hw + radius, hh);
  s.quadraticCurveTo(-hw, hh, -hw, hh - radius);
  s.lineTo(-hw, -hh + radius);
  s.quadraticCurveTo(-hw, -hh, -hw + radius, -hh);
  return s;
}
