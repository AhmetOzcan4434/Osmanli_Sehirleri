import * as THREE from 'three';

const TEX_SIZE = 512;
const ROWS = 32;
const COLS = 16;

function hash01(a, b, seed = 0) {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b ^ seed, 0xc2b2ae35);
  h ^= h >>> 16;
  h = Math.imul(h, 0x27d4eb2f);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function periodicNoise(px, py, cells, seed) {
  const scale = cells / TEX_SIZE;
  const fx = px * scale;
  const fy = py * scale;
  const ix0 = Math.floor(fx);
  const iy0 = Math.floor(fy);
  const tx = fx - ix0;
  const ty = fy - iy0;
  const sx = tx * tx * (3 - 2 * tx);
  const sy = ty * ty * (3 - 2 * ty);

  const x0 = ((ix0 % cells) + cells) % cells;
  const y0 = ((iy0 % cells) + cells) % cells;
  const x1 = (x0 + 1) % cells;
  const y1 = (y0 + 1) % cells;

  const v00 = hash01(x0, y0, seed);
  const v10 = hash01(x1, y0, seed);
  const v01 = hash01(x0, y1, seed);
  const v11 = hash01(x1, y1, seed);

  const a = v00 + (v10 - v00) * sx;
  const b = v01 + (v11 - v01) * sx;
  return a + (b - a) * sy;
}

function makeCanvasTexture(imageData, colorSpace, anisotropy) {
  const canvas = document.createElement('canvas');
  canvas.width = TEX_SIZE;
  canvas.height = TEX_SIZE;
  const ctx = canvas.getContext('2d');
  ctx.putImageData(imageData, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = colorSpace;
  tex.anisotropy = anisotropy;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

function createCobbleTextures(renderer) {
  const maxAniso = renderer?.capabilities?.getMaxAnisotropy?.() || 8;
  const anisotropy = Math.min(8, maxAniso);

  const rowH = TEX_SIZE / ROWS; // 16 px (~15.6 cm)
  const colW = TEX_SIZE / COLS; // 32 px (~31.25 cm)
  const cornerR = 3.0;
  const tw = (2 * Math.PI) / TEX_SIZE;

  const height = new Float32Array(TEX_SIZE * TEX_SIZE);
  const colorImg = new ImageData(TEX_SIZE, TEX_SIZE);
  const roughImg = new ImageData(TEX_SIZE, TEX_SIZE);
  const normalImg = new ImageData(TEX_SIZE, TEX_SIZE);
  const cData = colorImg.data;
  const rData = roughImg.data;
  const nData = normalImg.data;

  for (let py = 0; py < TEX_SIZE; py++) {
    for (let px = 0; px < TEX_SIZE; px++) {
      // Toroidally periodic organic hand-laid course warp
      const u = px + 1.05 * Math.sin(py * tw * 6) + 0.55 * Math.cos((px + py) * tw * 4);
      const v = py + 0.85 * Math.cos(px * tw * 6) + 0.45 * Math.sin((px - py) * tw * 4);

      const r0 = Math.floor(v / rowH);
      let bestDist = 1e9;
      let bestWr = 0;
      let bestWc = 0;
      let bestNxNorm = 0;
      let bestNyNorm = 0;

      for (let dr = -1; dr <= 1; dr++) {
        const r = r0 + dr;
        const wr = ((r % ROWS) + ROWS) % ROWS;
        const rowOff = (wr % 2) * (colW * 0.5);
        const c0 = Math.floor((u - rowOff) / colW);

        for (let dc = -1; dc <= 1; dc++) {
          const c = c0 + dc;
          const wc = ((c % COLS) + COLS) % COLS;
          const wcNext = (wc + 1) % COLS;

          // Shared joint jitter avoids neighbor overlap across periodic boundaries
          const jLeft = (hash01(wr, wc, 11) - 0.5) * 4.2;
          const jRight = (hash01(wr, wcNext, 11) - 0.5) * 4.2;
          const left = c * colW + rowOff + jLeft + 1.5;
          const right = (c + 1) * colW + rowOff + jRight - 1.5;

          const top = r * rowH + 1.35 + (hash01(wr, wc, 23) - 0.5) * 0.9;
          const bottom = (r + 1) * rowH - 1.35 + (hash01(wr, wc, 37) - 0.5) * 0.9;

          const cx = (left + right) * 0.5;
          const cy = (top + bottom) * 0.5;
          const hx = Math.max(1.0, (right - left) * 0.5 - cornerR);
          const hy = Math.max(1.0, (bottom - top) * 0.5 - cornerR);

          const dx = Math.max(Math.abs(u - cx) - hx, 0);
          const dy = Math.max(Math.abs(v - cy) - hy, 0);
          const dist = Math.hypot(dx, dy) - cornerR;

          if (dist < bestDist) {
            bestDist = dist;
            bestWr = wr;
            bestWc = wc;
            bestNxNorm = (u - cx) / (hx + cornerR);
            bestNyNorm = (v - cy) / (hy + cornerR);
          }
        }
      }

      const idx = py * TEX_SIZE + px;
      const p4 = idx * 4;

      // Mortar base (#46433e = 70, 67, 62) with subtle sandy mineral grain
      const mortarGrain = (periodicNoise(px, py, 128, 157) - 0.5) * 10 + (hash01(px, py, 163) - 0.5) * 6;
      const mR = Math.max(48, Math.min(86, 70 + mortarGrain));
      const mG = Math.max(45, Math.min(82, 67 + mortarGrain));
      const mB = Math.max(41, Math.min(76, 62 + mortarGrain));
      const mH = 0.04 + 0.05 * periodicNoise(px, py, 128, 157) + 0.03 * hash01(px, py, 163);
      const mRough = 0.95 + (hash01(px, py, 179) - 0.5) * 0.04;

      // Smooth anti-aliased edge blend across [-0.9, +0.6] px
      const stoneAlpha = smoothstep(0.6, -0.9, bestDist);

      if (stoneAlpha > 0) {
        const inward = Math.max(0, -bestDist);
        const bevel = smoothstep(0, 4.8, inward);
        const dome = Math.max(0, 1 - 0.22 * (bestNxNorm * bestNxNorm + bestNyNorm * bestNyNorm));
        const elev = 0.86 + 0.18 * hash01(bestWr, bestWc, 41);
        const tilt =
          (hash01(bestWr, bestWc, 53) - 0.5) * 0.08 * bestNxNorm +
          (hash01(bestWr, bestWc, 67) - 0.5) * 0.08 * bestNyNorm;
        const stoneGrain =
          (periodicNoise(px, py, 64, 71) - 0.5) * 0.075 +
          (hash01(px, py, 89) - 0.5) * 0.035;

        const sH = Math.max(0.18, Math.min(1.0, (0.28 + 0.62 * bevel * dome) * elev + tilt + stoneGrain));

        // Warm Istanbul basalt / granite / limestone tones calibrated for ACES exposure = 1.0
        const baseL = 94 + hash01(bestWr, bestWc, 101) * 34; // 94..128
        const tonePick = hash01(bestWr, bestWc, 113);
        let tR = 1;
        let tG = -1;
        let tB = -4;
        if (tonePick < 0.34) {
          // Cool dark basalt
          tR = -4; tG = -1; tB = 5;
        } else if (tonePick < 0.72) {
          // Warm Anatolian granite / limestone
          tR = 7; tG = 2; tB = -6;
        }

        const edgeAO = 0.78 + 0.22 * bevel;
        const speck =
          (periodicNoise(px, py, 128, 131) - 0.5) * 14 +
          (hash01(px, py, 149) - 0.5) * 10;

        const sR = Math.max(58, Math.min(156, (baseL + tR) * edgeAO + speck));
        const sG = Math.max(56, Math.min(150, (baseL + tG) * edgeAO + speck));
        const sB = Math.max(52, Math.min(144, (baseL + tB) * edgeAO + speck));

        // Worn stone crown is smoother (0.65..0.75); edges stay rougher (~0.88)
        const crownRough = 0.65 + 0.10 * hash01(bestWr, bestWc, 191);
        const sRough = 0.89 + (crownRough - 0.89) * bevel + (hash01(px, py, 197) - 0.5) * 0.04;

        height[idx] = mH + (sH - mH) * stoneAlpha;
        cData[p4] = Math.round(mR + (sR - mR) * stoneAlpha);
        cData[p4 + 1] = Math.round(mG + (sG - mG) * stoneAlpha);
        cData[p4 + 2] = Math.round(mB + (sB - mB) * stoneAlpha);
        cData[p4 + 3] = 255;

        const rVal = Math.max(0.55, Math.min(0.98, mRough + (sRough - mRough) * stoneAlpha));
        const rByte = Math.round(rVal * 255);
        rData[p4] = rByte;
        rData[p4 + 1] = rByte;
        rData[p4 + 2] = rByte;
        rData[p4 + 3] = 255;
      } else {
        height[idx] = mH;
        cData[p4] = Math.round(mR);
        cData[p4 + 1] = Math.round(mG);
        cData[p4 + 2] = Math.round(mB);
        cData[p4 + 3] = 255;

        const rByte = Math.round(Math.max(0.90, Math.min(0.99, mRough)) * 255);
        rData[p4] = rByte;
        rData[p4 + 1] = rByte;
        rData[p4 + 2] = rByte;
        rData[p4 + 3] = 255;
      }
    }
  }

  // Toroidal 3x3 Sobel normal map
  const mask = TEX_SIZE - 1;
  const strength = 2.6;
  for (let y = 0; y < TEX_SIZE; y++) {
    const ym = (y - 1) & mask;
    const yp = (y + 1) & mask;
    for (let x = 0; x < TEX_SIZE; x++) {
      const xm = (x - 1) & mask;
      const xp = (x + 1) & mask;

      const hTL = height[ym * TEX_SIZE + xm];
      const hT = height[ym * TEX_SIZE + x];
      const hTR = height[ym * TEX_SIZE + xp];
      const hL = height[y * TEX_SIZE + xm];
      const hR = height[y * TEX_SIZE + xp];
      const hBL = height[yp * TEX_SIZE + xm];
      const hB = height[yp * TEX_SIZE + x];
      const hBR = height[yp * TEX_SIZE + xp];

      const gx = (hTR + 2 * hR + hBR) - (hTL + 2 * hL + hBL);
      const gy = (hBL + 2 * hB + hBR) - (hTL + 2 * hT + hTR);

      let nx = -gx * strength;
      let ny = gy * strength;
      let nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;

      const p4 = (y * TEX_SIZE + x) * 4;
      nData[p4] = Math.round((nx * 0.5 + 0.5) * 255);
      nData[p4 + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      nData[p4 + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      nData[p4 + 3] = 255;
    }
  }

  return {
    map: makeCanvasTexture(colorImg, THREE.SRGBColorSpace, anisotropy),
    normalMap: makeCanvasTexture(normalImg, THREE.NoColorSpace, anisotropy),
    roughnessMap: makeCanvasTexture(roughImg, THREE.NoColorSpace, anisotropy),
  };
}

export const PROCEDURAL_BUILDERS = {
  arnavut_kaldirimi(def, renderer) {
    const group = new THREE.Group();
    group.name = 'arnavut_kaldirimi_root';

    const { map, normalMap, roughnessMap } = createCobbleTextures(renderer);

    const sideMat = new THREE.MeshStandardMaterial({
      color: 0x524e48,
      roughness: 0.90,
      metalness: 0.02,
    });

    const topMat = new THREE.MeshStandardMaterial({
      map,
      normalMap,
      normalScale: new THREE.Vector2(1.1, 1.1),
      roughnessMap,
      roughness: 1.0,
      metalness: 0.03,
      envMapIntensity: 0.85,
    });

    const geo = new THREE.BoxGeometry(5.0, 0.08, 5.0);
    const slab = new THREE.Mesh(geo, [sideMat, sideMat, topMat, sideMat, sideMat, sideMat]);
    slab.name = 'arnavut_kaldirimi_slab';
    slab.position.y = 0.04;
    group.add(slab);

    return group;
  },
};
