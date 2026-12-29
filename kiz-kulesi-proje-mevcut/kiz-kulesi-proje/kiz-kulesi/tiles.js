import * as THREE from 'three';

const TEX_SIZE = 1024;
const CELLS_X = 24;
const CELLS_Y = 24;
const CURB_TEX_SIZE = 256;

const TILE_SIZE = 5.0;
const SLAB_H = 0.08;
const CURB_W = 0.24;
const CURB_H = 0.115;
const EDGE_LEN = TILE_SIZE - 2 * CURB_W;
const CURB_OFFSET = TILE_SIZE * 0.5 - CURB_W * 0.5;

// World directions: 0=N (-Z), 1=E (+X), 2=S (+Z), 3=W (-X)
const DIR_DX = [0, 1, 0, -1];
const DIR_DZ = [-1, 0, 1, 0];
// World diagonal corners between dir c and (c+1)%4: 0=NE, 1=SE, 2=SW, 3=NW
const DIAG_DX = [1, 1, -1, -1];
const DIAG_DZ = [-1, 1, 1, -1];

function hash01(a, b, seed = 0) {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b ^ seed, 0xc2b2ae35);
  h ^= h >>> 16;
  h = Math.imul(h, 0x27d4eb2f);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function periodicNoiseAt(u, v, cells, seed) {
  const fx = u * cells;
  const fy = v * cells;
  const ix0 = Math.floor(fx);
  const iy0 = Math.floor(fy);
  const tx = fx - ix0;
  const ty = fy - iy0;
  const sx = tx * tx * (3 - 2 * tx);
  const sy = ty * ty * (3 - 2 * ty);

  const mask = cells - 1;
  const x0 = ix0 & mask;
  const y0 = iy0 & mask;
  const x1 = (x0 + 1) & mask;
  const y1 = (y0 + 1) & mask;

  const v00 = hash01(x0, y0, seed);
  const v10 = hash01(x1, y0, seed);
  const v01 = hash01(x0, y1, seed);
  const v11 = hash01(x1, y1, seed);

  const a = v00 + (v10 - v00) * sx;
  const b = v01 + (v11 - v01) * sx;
  return a + (b - a) * sy;
}

function buildPeriodicFbmTable(size, baseCells, octaves, seed) {
  const out = new Float32Array(size * size);
  const inv = 1 / size;
  for (let y = 0; y < size; y++) {
    const v = y * inv;
    const row = y * size;
    for (let x = 0; x < size; x++) {
      const u = x * inv;
      let sum = 0;
      let amp = 0.5;
      let norm = 0;
      let cells = baseCells;
      for (let o = 0; o < octaves; o++) {
        sum += amp * periodicNoiseAt(u, v, cells, seed + o * 97);
        norm += amp;
        amp *= 0.5;
        cells <<= 1;
      }
      out[row + x] = sum / norm;
    }
  }
  return out;
}

function makeCanvasTexture(imageData, size, colorSpace, anisotropy) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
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

function buildMultiScaleNormal(height, size, macroStrength, fineStrength) {
  const img = new ImageData(size, size);
  const data = img.data;
  const mask = size - 1;

  for (let y = 0; y < size; y++) {
    const ym1 = (y - 1) & mask;
    const yp1 = (y + 1) & mask;
    const ym2 = (y - 2) & mask;
    const yp2 = (y + 2) & mask;

    const rM1 = ym1 * size;
    const r0 = y * size;
    const rP1 = yp1 * size;
    const rM2 = ym2 * size;
    const rP2 = yp2 * size;

    for (let x = 0; x < size; x++) {
      const xm1 = (x - 1) & mask;
      const xp1 = (x + 1) & mask;
      const xm2 = (x - 2) & mask;
      const xp2 = (x + 2) & mask;

      // Fine 1px Sobel (crisp bevels, micro-grain, mortar grit)
      const fgx =
        (height[rM1 + xp1] + 2 * height[r0 + xp1] + height[rP1 + xp1]) -
        (height[rM1 + xm1] + 2 * height[r0 + xm1] + height[rP1 + xm1]);
      const fgy =
        (height[rP1 + xm1] + 2 * height[rP1 + x] + height[rP1 + xp1]) -
        (height[rM1 + xm1] + 2 * height[rM1 + x] + height[rM1 + xp1]);

      // Macro 2px Sobel (chunky stone pillowing & broad dome curvature)
      const mgx =
        (height[rM2 + xp2] + 2 * height[r0 + xp2] + height[rP2 + xp2]) -
        (height[rM2 + xm2] + 2 * height[r0 + xm2] + height[rP2 + xm2]);
      const mgy =
        (height[rP2 + xm2] + 2 * height[rP2 + x] + height[rP2 + xp2]) -
        (height[rM2 + xm2] + 2 * height[rM2 + x] + height[rM2 + xp2]);

      const gx = mgx * macroStrength + fgx * fineStrength;
      const gy = mgy * macroStrength + fgy * fineStrength;

      let nx = -gx;
      let ny = gy;
      let nz = 1.0;
      const invLen = 1.0 / Math.sqrt(nx * nx + ny * ny + 1.0);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;

      const p4 = (r0 + x) * 4;
      data[p4] = ((nx * 0.5 + 0.5) * 255 + 0.5) | 0;
      data[p4 + 1] = ((ny * 0.5 + 0.5) * 255 + 0.5) | 0;
      data[p4 + 2] = ((nz * 0.5 + 0.5) * 255 + 0.5) | 0;
      data[p4 + 3] = 255;
    }
  }
  return img;
}

function createCobbleTextures(renderer) {
  const maxAniso = renderer?.capabilities?.getMaxAnisotropy?.() || 8;
  const anisotropy = Math.min(16, maxAniso);

  // Precompute 24x24 toroidal undulating-course Ottoman cobble cell sites
  const totalCells = CELLS_X * CELLS_Y;
  const siteX = new Float32Array(totalCells);
  const siteY = new Float32Array(totalCells);
  const siteR = new Float32Array(totalCells);
  const siteG = new Float32Array(totalCells);
  const siteB = new Float32Array(totalCells);
  const siteElev = new Float32Array(totalCells);
  const siteTiltX = new Float32Array(totalCells);
  const siteTiltY = new Float32Array(totalCells);
  const siteCrownRough = new Float32Array(totalCells);
  const siteJointBias = new Float32Array(totalCells);

  for (let gy = 0; gy < CELLS_Y; gy++) {
    // Gentle undulating course stagger
    const rowStagger = (gy & 1) * 0.46 + (hash01(gy, 7, 13) - 0.5) * 0.14;
    for (let gx = 0; gx < CELLS_X; gx++) {
      const idx = gy * CELLS_X + gx;
      const uNorm = (gx + 0.5) / CELLS_X;
      // Subtle historic Istanbul fan/wave arch undulation (3 arches per 5m tile)
      const archWaveY = 0.24 * Math.sin(uNorm * Math.PI * 6.0);

      const jx = (hash01(gx, gy, 17) - 0.5) * 0.54;
      const jy = (hash01(gx, gy, 29) - 0.5) * 0.44;

      let sx = gx + 0.5 + rowStagger + jx;
      let sy = gy + 0.5 + archWaveY + jy;
      sx = ((sx % CELLS_X) + CELLS_X) % CELLS_X;
      sy = ((sy % CELLS_Y) + CELLS_Y) % CELLS_Y;

      siteX[idx] = sx;
      siteY[idx] = sy;

      // Authentic Ottoman stone mix: Istanbul basalt, Anatolian granite, dusty porphyry, worn limestone
      const pick = hash01(gx, gy, 43);
      const lumVar = (hash01(gx, gy, 59) - 0.5) * 26;
      let r, g, b;
      if (pick < 0.30) {
        // Cool dark grey-blue basalt
        r = 92 + lumVar;
        g = 95 + lumVar;
        b = 101 + lumVar;
      } else if (pick < 0.66) {
        // Warm grey-taupe Anatolian granite
        r = 124 + lumVar;
        g = 119 + lumVar;
        b = 110 + lumVar;
      } else if (pick < 0.82) {
        // Subtle dusty reddish-brown porphyry
        r = 128 + lumVar * 0.9;
        g = 109 + lumVar * 0.85;
        b = 100 + lumVar * 0.8;
      } else {
        // Worn pale Marmara limestone / kufeki sett
        r = 148 + lumVar * 0.85;
        g = 142 + lumVar * 0.82;
        b = 130 + lumVar * 0.78;
      }
      siteR[idx] = clamp(r, 64, 176);
      siteG[idx] = clamp(g, 62, 170);
      siteB[idx] = clamp(b, 58, 160);

      siteElev[idx] = 0.84 + 0.20 * hash01(gx, gy, 73);
      siteTiltX[idx] = (hash01(gx, gy, 89) - 0.5) * 0.14;
      siteTiltY[idx] = (hash01(gx, gy, 103) - 0.5) * 0.14;
      // Traffic-polished crowns: 0.48..0.65
      siteCrownRough[idx] = 0.48 + 0.17 * hash01(gx, gy, 127);
      siteJointBias[idx] = (hash01(gx, gy, 149) - 0.5) * 0.7;
    }
  }

  // Padded (CELLS_X+2)x(CELLS_Y+2) toroidal lookup eliminates modulo/wrap branches in inner loop
  const PAD_X = CELLS_X + 2;
  const PAD_Y = CELLS_Y + 2;
  const padSX = new Float32Array(PAD_X * PAD_Y);
  const padSY = new Float32Array(PAD_X * PAD_Y);
  const padIdx = new Int32Array(PAD_X * PAD_Y);
  for (let py = 0; py < PAD_Y; py++) {
    const rawY = py - 1;
    const gy = (rawY + CELLS_Y) % CELLS_Y;
    const shiftY = rawY < 0 ? -CELLS_Y : rawY >= CELLS_Y ? CELLS_Y : 0;
    for (let px = 0; px < PAD_X; px++) {
      const rawX = px - 1;
      const gx = (rawX + CELLS_X) % CELLS_X;
      const shiftX = rawX < 0 ? -CELLS_X : rawX >= CELLS_X ? CELLS_X : 0;
      const sIdx = gy * CELLS_X + gx;
      const pIdx = py * PAD_X + px;
      padSX[pIdx] = siteX[sIdx] + shiftX;
      padSY[pIdx] = siteY[sIdx] + shiftY;
      padIdx[pIdx] = sIdx;
    }
  }

  // Fast precomputed periodic FBM tables (replaces per-pixel noise loops)
  const coarseTable = buildPeriodicFbmTable(256, 8, 3, 211);   // warp & crevice moss patches
  const detailTable = buildPeriodicFbmTable(512, 32, 3, 337);  // mineral grain, pitting, mortar pebbles

  // Precompute 1D toroidal wave terms for smooth hand-hewn course perturbation
  const sinWave = new Float32Array(TEX_SIZE);
  const cosWave = new Float32Array(TEX_SIZE);
  const tw = (2 * Math.PI) / TEX_SIZE;
  for (let i = 0; i < TEX_SIZE; i++) {
    sinWave[i] = Math.sin(i * tw * 4);
    cosWave[i] = Math.cos(i * tw * 4);
  }

  const height = new Float32Array(TEX_SIZE * TEX_SIZE);
  const colorImg = new ImageData(TEX_SIZE, TEX_SIZE);
  const roughImg = new ImageData(TEX_SIZE, TEX_SIZE);
  const aoImg = new ImageData(TEX_SIZE, TEX_SIZE);
  const cData = colorImg.data;
  const rData = roughImg.data;
  const aData = aoImg.data;

  const invTex = 1.0 / TEX_SIZE;
  const pxPerCell = TEX_SIZE / CELLS_X; // 42.667 px per ~20.8 cm cell
  const kRound = 0.14;

  // Reusable 9-element scratch arrays for 3x3 Voronoi neighborhood
  const nDx = new Float32Array(9);
  const nDy = new Float32Array(9);

  for (let py = 0; py < TEX_SIZE; py++) {
    const cy256 = (py >> 2) & 255;
    const dy512 = (py >> 1) & 511;
    const row256 = cy256 << 8;
    const row256B = ((cy256 + 91) & 255) << 8;
    const row512 = dy512 << 9;
    const row512B = ((dy512 + 173) & 511) << 9;
    const rowOut = py * TEX_SIZE;
    const baseFy = py * invTex * CELLS_Y;
    const sinY = 0.085 * sinWave[py];

    for (let px = 0; px < TEX_SIZE; px++) {
      const cx256 = (px >> 2) & 255;
      const dx512 = (px >> 1) & 511;
      const coarseVal = coarseTable[row256 + cx256];
      const coarseVal2 = coarseTable[row256B + ((cx256 + 137) & 255)];
      const detailVal = detailTable[row512 + dx512];
      const fineSpeck = detailTable[row512B + ((dx512 + 241) & 511)];

      // Toroidal domain warp: breaks straight Voronoi edges into hand-chipped stone edges
      let fx = px * invTex * CELLS_X + sinY + (coarseVal - 0.5) * 0.17 + (detailVal - 0.5) * 0.055;
      let fy = baseFy + 0.085 * cosWave[px] + (coarseVal2 - 0.5) * 0.17 + (fineSpeck - 0.5) * 0.055;
      if (fx < 0) fx += CELLS_X;
      else if (fx >= CELLS_X) fx -= CELLS_X;
      if (fy < 0) fy += CELLS_Y;
      else if (fy >= CELLS_Y) fy -= CELLS_Y;

      const ix = fx | 0;
      const iy = fy | 0;

      // Pass 1: locate closest Voronoi cell site in 3x3 padded neighborhood (zero branches)
      let bestK = 0;
      let bestIdx = 0;
      let bestD2 = 1e9;
      let bestDx = 0;
      let bestDy = 0;
      let k = 0;
      const basePadY = iy * PAD_X + ix;

      for (let oy = 0; oy < 3; oy++) {
        const pRow = basePadY + oy * PAD_X;
        for (let ox = 0; ox < 3; ox++) {
          const pIdx = pRow + ox;
          const dx = padSX[pIdx] - fx;
          const dy = padSY[pIdx] - fy;
          nDx[k] = dx;
          nDy[k] = dy;
          const d2 = dx * dx + dy * dy;
          if (d2 < bestD2) {
            bestD2 = d2;
            bestK = k;
            bestIdx = padIdx[pIdx];
            bestDx = dx;
            bestDy = dy;
          }
          k++;
        }
      }

      // Pass 2: exact perpendicular bisector distance with squared early-out & corner rounding
      let edgeDist = 10.0;
      for (let j = 0; j < 9; j++) {
        if (j === bestK) continue;
        const vx = nDx[j] - bestDx;
        const vy = nDy[j] - bestDy;
        const lenSq = vx * vx + vy * vy;
        if (lenSq > 1e-6) {
          const dot = 0.5 * ((nDx[j] + bestDx) * vx + (nDy[j] + bestDy) * vy);
          const limit = edgeDist + kRound;
          if (dot <= 0 || dot * dot < limit * limit * lenSq) {
            const dist = dot / Math.sqrt(lenSq);
            const h = Math.max(kRound - Math.abs(edgeDist - dist), 0.0) * (1.0 / kRound);
            edgeDist = (edgeDist < dist ? edgeDist : dist) - h * h * (kRound * 0.25);
          }
        }
      }

      const edgePx = edgeDist * pxPerCell;
      const jointHalfPx = 2.85 + siteJointBias[bestIdx] + (detailVal - 0.5) * 1.1;
      const inward = edgePx - jointHalfPx;

      // Deep sandy-lime / earth mortar with micro-pebble grit & subtle crevice moss hints
      const pebble = (detailVal - 0.5) * 18 + (fineSpeck - 0.5) * 12;
      let mR = clamp(65 + pebble, 42, 88);
      let mG = clamp(61 + pebble * 0.96, 40, 84);
      let mB = clamp(54 + pebble * 0.90, 35, 76);

      if (inward < 2.2 && coarseVal > 0.56) {
        const mossAmt = smoothstep(0.56, 0.80, coarseVal) * smoothstep(2.2, -1.2, inward) * 0.42;
        mR += (52 - mR) * mossAmt;
        mG += (66 - mG) * mossAmt;
        mB += (44 - mB) * mossAmt;
      }

      const mH = 0.03 + 0.07 * detailVal + 0.04 * fineSpeck;
      const mRough = clamp(0.95 + (fineSpeck - 0.5) * 0.05, 0.91, 0.99);
      const mAO = clamp(0.36 + 0.12 * detailVal, 0.28, 0.52);

      // Smooth anti-aliased edge transition across [-0.9, +0.9] px
      const idx = rowOut + px;
      const p4 = idx * 4;

      if (inward > -0.9) {
        const stoneAlpha = inward >= 0.9 ? 1.0 : smoothstep(-0.9, 0.9, inward);
        const clampedInward = inward > 0 ? inward : 0;
        const bevel = clampedInward >= 7.2 ? 1.0 : smoothstep(0.0, 7.2, clampedInward);
        // Domed traffic-worn crown peaking toward stone center
        const dome = Math.max(0.0, 1.0 - 0.714 * bestD2);
        const tilt = -(siteTiltX[bestIdx] * bestDx + siteTiltY[bestIdx] * bestDy);

        // Micro-pitting & subtle hairline crack relief
        const pit = fineSpeck > 0.76 ? smoothstep(0.76, 0.94, fineSpeck) * 0.08 : 0.0;
        const grainH = (detailVal - 0.5) * 0.065 + (fineSpeck - 0.5) * 0.03 - pit;

        const sH = clamp(
          (0.24 + 0.68 * bevel * (0.45 + 0.55 * dome)) * siteElev[bestIdx] + tilt + grainH,
          0.16,
          1.0
        );

        // Slight crown brightening from foot/cart wear + mineral speckling
        const wearLift = 0.92 + 0.13 * bevel * dome;
        const mineral = (detailVal - 0.5) * 18 + (fineSpeck - 0.5) * 12 - pit * 80;
        const sR = clamp(siteR[bestIdx] * wearLift + mineral, 52, 188);
        const sG = clamp(siteG[bestIdx] * wearLift + mineral * 0.98, 50, 182);
        const sB = clamp(siteB[bestIdx] * wearLift + mineral * 0.94, 46, 174);

        // Polished stone crown (0.48..0.65) vs chipped matte bevel (~0.85)
        const crownR = siteCrownRough[bestIdx];
        const sRough = clamp(
          0.86 + (crownR - 0.86) * bevel * (0.55 + 0.45 * dome) + (fineSpeck - 0.5) * 0.06 + pit * 0.4,
          0.44,
          0.95
        );

        // Dedicated cavity AO: dark right in mortar joints, bright on crowns
        const sAO = clamp(0.50 + 0.50 * (clampedInward >= 9.0 ? 1.0 : smoothstep(0.0, 9.0, clampedInward)) - pit * 0.35, 0.42, 1.0);

        height[idx] = mH + (sH - mH) * stoneAlpha;
        cData[p4] = (mR + (sR - mR) * stoneAlpha + 0.5) | 0;
        cData[p4 + 1] = (mG + (sG - mG) * stoneAlpha + 0.5) | 0;
        cData[p4 + 2] = (mB + (sB - mB) * stoneAlpha + 0.5) | 0;
        cData[p4 + 3] = 255;

        const rByte = ((mRough + (sRough - mRough) * stoneAlpha) * 255 + 0.5) | 0;
        rData[p4] = rByte;
        rData[p4 + 1] = rByte;
        rData[p4 + 2] = rByte;
        rData[p4 + 3] = 255;

        const aByte = ((mAO + (sAO - mAO) * stoneAlpha) * 255 + 0.5) | 0;
        aData[p4] = aByte;
        aData[p4 + 1] = aByte;
        aData[p4 + 2] = aByte;
        aData[p4 + 3] = 255;
      } else {
        height[idx] = mH;
        cData[p4] = (mR + 0.5) | 0;
        cData[p4 + 1] = (mG + 0.5) | 0;
        cData[p4 + 2] = (mB + 0.5) | 0;
        cData[p4 + 3] = 255;

        const rByte = (mRough * 255 + 0.5) | 0;
        rData[p4] = rByte;
        rData[p4 + 1] = rByte;
        rData[p4 + 2] = rByte;
        rData[p4 + 3] = 255;

        const aByte = (mAO * 255 + 0.5) | 0;
        aData[p4] = aByte;
        aData[p4 + 1] = aByte;
        aData[p4 + 2] = aByte;
        aData[p4 + 3] = 255;
      }
    }
  }

  const normalImg = buildMultiScaleNormal(height, TEX_SIZE, 2.35, 1.45);

  return {
    map: makeCanvasTexture(colorImg, TEX_SIZE, THREE.SRGBColorSpace, anisotropy),
    normalMap: makeCanvasTexture(normalImg, TEX_SIZE, THREE.NoColorSpace, anisotropy),
    roughnessMap: makeCanvasTexture(roughImg, TEX_SIZE, THREE.NoColorSpace, anisotropy),
    aoMap: makeCanvasTexture(aoImg, TEX_SIZE, THREE.NoColorSpace, anisotropy),
  };
}

// Dressed Ottoman limestone curb texture (kufeki tasi) with carved block joints
function createCurbTextures(renderer) {
  const maxAniso = renderer?.capabilities?.getMaxAnisotropy?.() || 8;
  const anisotropy = Math.min(8, maxAniso);
  const sz = CURB_TEX_SIZE;
  const blocks = 6; // ~75 cm dressed curb blocks along 4.52 m curb strip

  const fbm = buildPeriodicFbmTable(sz, 16, 3, 521);
  const height = new Float32Array(sz * sz);
  const colorImg = new ImageData(sz, sz);
  const roughImg = new ImageData(sz, sz);
  const cData = colorImg.data;
  const rData = roughImg.data;

  const blockW = sz / blocks;

  for (let y = 0; y < sz; y++) {
    const v = y / sz;
    const row = y * sz;
    // Chamfered edge bevel near top/bottom of UV strip
    const edgeV = Math.min(v, 1 - v);
    const vBevel = smoothstep(0.0, 0.08, edgeV);

    for (let x = 0; x < sz; x++) {
      const bIdx = Math.floor(x / blockW) % blocks;
      const localX = x - bIdx * blockW;
      const distJoint = Math.min(localX, blockW - localX);
      const jointMask = smoothstep(0.8, 3.2, distJoint);

      const n = fbm[row + x];
      const blockTone = (hash01(bIdx, 11, 617) - 0.5) * 14;
      const grain = (n - 0.5) * 16;

      // Pale warm cream-gray kufeki limestone (#cfc7b9) with darkened mortar joints
      const baseR = 204 + blockTone + grain;
      const baseG = 196 + blockTone * 0.96 + grain * 0.96;
      const baseB = 182 + blockTone * 0.90 + grain * 0.90;

      const jointDark = 0.58 + 0.42 * jointMask;
      const edgeShade = 0.88 + 0.12 * vBevel;

      const p4 = (row + x) * 4;
      cData[p4] = Math.round(clamp(baseR * jointDark * edgeShade, 88, 224));
      cData[p4 + 1] = Math.round(clamp(baseG * jointDark * edgeShade, 84, 216));
      cData[p4 + 2] = Math.round(clamp(baseB * jointDark * edgeShade, 76, 204));
      cData[p4 + 3] = 255;

      const rVal = clamp(0.76 + (1 - jointMask) * 0.18 + (n - 0.5) * 0.12, 0.68, 0.96);
      const rByte = Math.round(rVal * 255);
      rData[p4] = rByte;
      rData[p4 + 1] = rByte;
      rData[p4 + 2] = rByte;
      rData[p4 + 3] = 255;

      height[row + x] = (0.25 + 0.70 * jointMask * (0.75 + 0.25 * vBevel)) + (n - 0.5) * 0.08;
    }
  }

  const normalImg = buildMultiScaleNormal(height, sz, 1.4, 0.9);

  return {
    map: makeCanvasTexture(colorImg, sz, THREE.SRGBColorSpace, anisotropy),
    normalMap: makeCanvasTexture(normalImg, sz, THREE.NoColorSpace, anisotropy),
    roughnessMap: makeCanvasTexture(roughImg, sz, THREE.NoColorSpace, anisotropy),
  };
}

// World-space macro variation shader: eliminates 5m tiling across wide plazas & streets
function injectWorldVariation(material) {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vCobbleWorldXZ;')
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvCobbleWorldXZ = (modelMatrix * vec4(transformed, 1.0)).xz;'
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec2 vCobbleWorldXZ;
        float cobbleHash21(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }
        float cobbleNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          float a = cobbleHash21(i);
          float b = cobbleHash21(i + vec2(1.0, 0.0));
          float c = cobbleHash21(i + vec2(0.0, 1.0));
          float d = cobbleHash21(i + vec2(1.0, 1.0));
          return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
        }`
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        {
          // Multi-scale continuous world-space modulation (12m, 23m, 37m wavelengths)
          float n12 = cobbleNoise(vCobbleWorldXZ * 0.083 + vec2(3.1, 7.4));
          float n23 = cobbleNoise(vCobbleWorldXZ * 0.043 + vec2(19.7, 5.2));
          float n37 = cobbleNoise(vCobbleWorldXZ * 0.027 + vec2(11.3, 29.1));

          // Large-scale organic weathering & subtle stone-batch warm/cool tint
          float macroLum = 0.91 + 0.18 * (0.55 * n23 + 0.45 * n37);
          vec3 batchTint = mix(vec3(0.96, 0.98, 1.03), vec3(1.04, 1.00, 0.95), n37);
          diffuseColor.rgb *= macroLum * batchTint;

          // Subtle crevice dampness & patina/moss in darker joint regions
          float lum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
          float creviceMask = 1.0 - smoothstep(0.06, 0.18, lum);
          float dampPatch = smoothstep(0.45, 0.82, n12 * 0.65 + n23 * 0.35);
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.76, 0.84, 0.72), creviceMask * dampPatch * 0.45);
        }`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        {
          // Subtle traffic wear paths & damp patches modulate specular polish across plazas
          float wear = cobbleNoise(vCobbleWorldXZ * 0.062 + vec2(41.2, 13.8));
          roughnessFactor = clamp(roughnessFactor + (wear - 0.5) * 0.14, 0.38, 0.98);
        }`
      );
  };
  material.customProgramCacheKey = () => 'arnavut-kaldirimi-world-v2';
}

function makeCurbGroup(curbGeo, curbMat, gutterGeo, gutterMat, gutterOffsetAxis, gutterSign, name) {
  const g = new THREE.Group();
  g.name = name;
  g.userData.isRoadCurb = true;

  const block = new THREE.Mesh(curbGeo, curbMat);
  block.userData.isRoadCurb = true;
  block.castShadow = false;
  block.receiveShadow = true;
  g.add(block);

  if (gutterGeo && gutterMat) {
    const gutter = new THREE.Mesh(gutterGeo, gutterMat);
    gutter.userData.isRoadCurb = true;
    gutter.castShadow = false;
    gutter.receiveShadow = true;
    gutter.position.y = SLAB_H - CURB_H * 0.5 + 0.0025;
    if (gutterOffsetAxis === 'z') gutter.position.z = gutterSign * (CURB_W * 0.5 + 0.038);
    else gutter.position.x = gutterSign * (CURB_W * 0.5 + 0.038);
    g.add(gutter);
  }
  return g;
}

/**
 * Updates visibility of perimeter curbs & corner caps on all placed `arnavut_kaldirimi`
 * tiles so contiguous tiles fuse into seamless cobblestone squares/streets framed by
 * dressed Ottoman limestone curbs on exposed outer edges.
 */
export function syncRoadNeighbors(placed, ignoreRec = null) {
  const roadCells = new Set();
  const roadRecs = [];

  for (const p of placed) {
    if (p.type !== 'arnavut_kaldirimi' || p === ignoreRec || !p.obj.visible) continue;
    roadCells.add(`${p.x},${p.z}`);
    roadRecs.push(p);
  }

  for (const p of roadRecs) {
    const root = p.obj.getObjectByName('arnavut_kaldirimi_root');
    if (!root) continue;

    const r = ((p.rot | 0) % 4 + 4) % 4;
    const hasDir = [false, false, false, false];
    const hasDiag = [false, false, false, false];

    for (let d = 0; d < 4; d++) {
      hasDir[d] = roadCells.has(`${p.x + DIR_DX[d]},${p.z + DIR_DZ[d]}`);
      hasDiag[d] = roadCells.has(`${p.x + DIAG_DX[d]},${p.z + DIAG_DZ[d]}`);
    }

    // Local edge i points to world direction (i + r) % 4 (since obj.rotation.y = -r * PI/2)
    for (let i = 0; i < 4; i++) {
      const worldDir = (i + r) & 3;
      const curb = root.getObjectByName(`curb_${i}`);
      if (curb) curb.visible = !hasDir[worldDir];
    }

    // Local corner c sits between local edges c and (c+1)%4 -> world corner (c + r) % 4
    for (let c = 0; c < 4; c++) {
      const wdA = (c + r) & 3;
      const wdB = (c + 1 + r) & 3;
      const corner = root.getObjectByName(`corner_${c}`);
      if (corner) corner.visible = !hasDir[wdA] || !hasDir[wdB] || !hasDiag[wdA];
    }
  }
}

export const PROCEDURAL_BUILDERS = {
  arnavut_kaldirimi(def, renderer) {
    const group = new THREE.Group();
    group.name = 'arnavut_kaldirimi_root';

    const { map, normalMap, roughnessMap, aoMap } = createCobbleTextures(renderer);
    const curbTex = createCurbTextures(renderer);

    const sideMat = new THREE.MeshStandardMaterial({
      color: 0x4b4741,
      roughness: 0.92,
      metalness: 0.02,
    });

    const topMat = new THREE.MeshStandardMaterial({
      map,
      normalMap,
      normalScale: new THREE.Vector2(1.25, 1.25),
      roughnessMap,
      roughness: 1.0,
      aoMap,
      aoMapIntensity: 0.85,
      metalness: 0.03,
      envMapIntensity: 0.88,
    });
    injectWorldVariation(topMat);

    const slabGeo = new THREE.BoxGeometry(TILE_SIZE, SLAB_H, TILE_SIZE);
    slabGeo.setAttribute('uv2', slabGeo.attributes.uv);
    const slab = new THREE.Mesh(slabGeo, [sideMat, sideMat, topMat, sideMat, sideMat, sideMat]);
    slab.name = 'arnavut_kaldirimi_slab';
    slab.position.y = SLAB_H * 0.5;
    group.add(slab);

    // Dressed Ottoman limestone curbs (kufeki bordur tasi)
    const curbMat = new THREE.MeshStandardMaterial({
      map: curbTex.map,
      normalMap: curbTex.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: curbTex.roughnessMap,
      roughness: 1.0,
      metalness: 0.02,
      envMapIntensity: 0.65,
    });

    const gutterMat = new THREE.MeshStandardMaterial({
      color: 0x1e1b17,
      roughness: 0.95,
      metalness: 0.0,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });

    const curbGeoNS = new THREE.BoxGeometry(EDGE_LEN, CURB_H, CURB_W);
    const curbGeoEW = new THREE.BoxGeometry(CURB_W, CURB_H, EDGE_LEN);
    const cornerGeo = new THREE.BoxGeometry(CURB_W, CURB_H, CURB_W);
    const gutterGeoNS = new THREE.BoxGeometry(EDGE_LEN, 0.004, 0.075);
    const gutterGeoEW = new THREE.BoxGeometry(0.075, 0.004, EDGE_LEN);

    const curbY = CURB_H * 0.5;

    // 0=N (-Z), 1=E (+X), 2=S (+Z), 3=W (-X)
    const curbN = makeCurbGroup(curbGeoNS, curbMat, gutterGeoNS, gutterMat, 'z', +1, 'curb_0');
    curbN.position.set(0, curbY, -CURB_OFFSET);
    group.add(curbN);

    const curbE = makeCurbGroup(curbGeoEW, curbMat, gutterGeoEW, gutterMat, 'x', -1, 'curb_1');
    curbE.position.set(CURB_OFFSET, curbY, 0);
    group.add(curbE);

    const curbS = makeCurbGroup(curbGeoNS, curbMat, gutterGeoNS, gutterMat, 'z', -1, 'curb_2');
    curbS.position.set(0, curbY, CURB_OFFSET);
    group.add(curbS);

    const curbW = makeCurbGroup(curbGeoEW, curbMat, gutterGeoEW, gutterMat, 'x', +1, 'curb_3');
    curbW.position.set(-CURB_OFFSET, curbY, 0);
    group.add(curbW);

    // 0=NE, 1=SE, 2=SW, 3=NW
    const cornerCoords = [
      [CURB_OFFSET, -CURB_OFFSET],
      [CURB_OFFSET, CURB_OFFSET],
      [-CURB_OFFSET, CURB_OFFSET],
      [-CURB_OFFSET, -CURB_OFFSET],
    ];
    for (let c = 0; c < 4; c++) {
      const corner = new THREE.Mesh(cornerGeo, curbMat);
      corner.name = `corner_${c}`;
      corner.userData.isRoadCurb = true;
      corner.castShadow = false;
      corner.receiveShadow = true;
      corner.position.set(cornerCoords[c][0], curbY, cornerCoords[c][1]);
      group.add(corner);
    }

    return group;
  },
};
