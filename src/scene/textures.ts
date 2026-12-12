import * as THREE from 'three';

const bannerCache = new Map<string, THREE.CanvasTexture>();

export function createBrushedMetalMap(anisotropy = 4): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, 256, 256);

  for (let y = 0; y < 256; y += 1) {
    const shade = 112 + Math.floor(Math.sin(y * 0.37) * 14 + (Math.random() - 0.5) * 28);
    ctx.fillStyle = `rgb(${shade},${shade},${shade})`;
    ctx.fillRect(0, y, 256, 1);
  }
  for (let i = 0; i < 420; i += 1) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const w = 18 + Math.random() * 70;
    const alpha = 0.04 + Math.random() * 0.07;
    ctx.fillStyle = Math.random() > 0.5 ? `rgba(255,255,255,${alpha})` : `rgba(0,0,0,${alpha})`;
    ctx.fillRect(x, y, w, 1);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(3, 3);
  texture.anisotropy = anisotropy;
  return texture;
}

export function createCarbonWeaveMap(anisotropy = 4): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#20242c';
  ctx.fillRect(0, 0, 128, 128);

  const cell = 8;
  for (let y = 0; y < 128; y += cell) {
    for (let x = 0; x < 128; x += cell) {
      const parity = ((x / cell) + (y / cell)) % 2 === 0;
      const grad = ctx.createLinearGradient(x, y, x + cell, y + cell);
      if (parity) {
        grad.addColorStop(0, '#303642');
        grad.addColorStop(1, '#191d24');
      } else {
        grad.addColorStop(0, '#181c22');
        grad.addColorStop(1, '#2b313d');
      }
      ctx.fillStyle = grad;
      ctx.fillRect(x, y, cell - 1, cell - 1);
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(8, 5);
  texture.anisotropy = anisotropy;
  return texture;
}

export function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(128, 128, 18, 128, 128, 122);
  grad.addColorStop(0, 'rgba(4, 7, 14, 0.72)');
  grad.addColorStop(0.55, 'rgba(4, 7, 14, 0.32)');
  grad.addColorStop(1, 'rgba(4, 7, 14, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export function createFloorGridTexture(anisotropy = 4): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, 512, 512);
  const cx = 256;
  const cy = 256;

  // Concentric architectural rings
  const radii = [64, 124, 184, 240];
  radii.forEach((r, idx) => {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.strokeStyle =
      idx === radii.length - 1
        ? 'rgba(116, 168, 255, 0.24)'
        : 'rgba(148, 174, 224, 0.12)';
    ctx.lineWidth = idx === 1 ? 2 : 1.25;
    ctx.stroke();
  });

  // Subtle cross-axis markers
  ctx.strokeStyle = 'rgba(148, 174, 224, 0.1)';
  ctx.lineWidth = 1;
  for (let a = 0; a < 8; a += 1) {
    const rad = (a * Math.PI) / 4;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(rad) * 44, cy + Math.sin(rad) * 44);
    ctx.lineTo(cx + Math.cos(rad) * 244, cy + Math.sin(rad) * 244);
    ctx.stroke();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = anisotropy;
  return texture;
}

/**
 * Generates crisp, cached procedural editorial hero artwork for spatial web pages.
 * Zero external image URLs — guaranteed 0% 404 errors in WebXR / offline mode.
 */
export function getSiteBannerTexture(
  bannerId: string,
  accentHex = '#4f8cff',
): THREE.CanvasTexture {
  const key = `${bannerId}:${accentHex}`;
  const cached = bannerCache.get(key);
  if (cached) return cached;

  const canvas = document.createElement('canvas');
  canvas.width = 960;
  canvas.height = 240;
  const ctx = canvas.getContext('2d')!;

  // Rich atmospheric gradient backdrop
  const bg = ctx.createLinearGradient(0, 0, 960, 240);
  bg.addColorStop(0, '#0d1424');
  bg.addColorStop(0.55, '#131d33');
  bg.addColorStop(1, '#1b2742');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 960, 240);

  // Soft accent illumination orb
  const glow = ctx.createRadialGradient(780, 92, 12, 780, 92, 260);
  glow.addColorStop(0, `${accentHex}70`);
  glow.addColorStop(0.55, `${accentHex}22`);
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 960, 240);

  // Perspective spatial grid
  ctx.strokeStyle = 'rgba(255,255,255,0.06)';
  ctx.lineWidth = 1;
  for (let x = 0; x <= 960; x += 48) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 240);
    ctx.stroke();
  }
  for (let y = 0; y <= 240; y += 48) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(960, y);
    ctx.stroke();
  }

  // Domain-specific vector illustration on the right side
  ctx.save();
  ctx.translate(770, 120);
  if (bannerId === 'quest3s') {
    // Stylized Quest 3S dual-visor geometric silhouette + triangular RGB camera array
    ctx.strokeStyle = accentHex;
    ctx.lineWidth = 3.5;
    roundRectPath(ctx, -102, -52, 204, 104, 34);
    ctx.fillStyle = 'rgba(20, 32, 56, 0.85)';
    ctx.fill();
    ctx.stroke();

    // Left & right triangular sensor clusters
    const clusters = [-54, 54];
    for (const cx of clusters) {
      ctx.fillStyle = '#0a0f1c';
      ctx.beginPath();
      ctx.arc(cx, 0, 28, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.28)';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      const dots = [
        [cx - 9, -8],
        [cx + 9, -8],
        [cx, 10],
      ];
      for (const [dx, dy] of dots) {
        ctx.fillStyle = accentHex;
        ctx.beginPath();
        ctx.arc(dx, dy, 5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else if (bannerId === 'webgpu') {
    // Stylized GPU compute tiles & wave pipelines
    for (let row = -1; row <= 1; row += 1) {
      for (let col = -2; col <= 2; col += 1) {
        const x = col * 38 - 14;
        const y = row * 38 - 14;
        ctx.fillStyle = (row + col) % 2 === 0 ? `${accentHex}aa` : 'rgba(255,255,255,0.14)';
        roundRectPath(ctx, x, y, 28, 28, 6);
        ctx.fill();
      }
    }
  } else if (bannerId === 'threejs') {
    // Wireframe geometric polyhedron rings
    for (let r = 28; r <= 82; r += 26) {
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.strokeStyle = r === 54 ? accentHex : 'rgba(255,255,255,0.25)';
      ctx.lineWidth = r === 54 ? 3 : 1.5;
      ctx.stroke();
    }
    ctx.beginPath();
    for (let i = 0; i < 6; i += 1) {
      const a = (i * Math.PI) / 3 - Math.PI / 6;
      const px = Math.cos(a) * 68;
      const py = Math.sin(a) * 68;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.strokeStyle = accentHex;
    ctx.lineWidth = 2.5;
    ctx.stroke();
  } else {
    // Clean concentric signal arcs
    for (let i = 1; i <= 4; i += 1) {
      ctx.beginPath();
      ctx.arc(0, 0, i * 22, -Math.PI * 0.75, Math.PI * 0.75);
      ctx.strokeStyle = i === 3 ? accentHex : 'rgba(255,255,255,0.22)';
      ctx.lineWidth = i === 3 ? 3 : 1.8;
      ctx.stroke();
    }
  }
  ctx.restore();

  // Accent bar on left margin
  ctx.fillStyle = accentHex;
  ctx.fillRect(0, 0, 8, 240);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  bannerCache.set(key, texture);
  return texture;
}

export function disposeBannerCache(): void {
  for (const tex of bannerCache.values()) {
    tex.dispose();
  }
  bannerCache.clear();
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}
