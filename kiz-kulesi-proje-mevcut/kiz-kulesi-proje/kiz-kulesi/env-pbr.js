import * as THREE from 'three';

const TEX_SIZE = 512;

// ---------- deterministic periodic noise & Sobel helpers ----------

function hash01(a, b, seed = 0) {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b ^ seed, 0xc2b2ae35);
  h ^= h >>> 16;
  h = Math.imul(h, 0x27d4eb2f);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp01((x - edge0) / (edge1 - edge0));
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

function periodicFBM(px, py, baseCells, octaves, seed) {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let cells = baseCells;
  for (let o = 0; o < octaves; o++) {
    sum += amp * periodicNoise(px, py, cells, seed + o * 97);
    norm += amp;
    amp *= 0.5;
    cells *= 2;
  }
  return sum / norm;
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

function buildNormalFromHeight(height, strength) {
  const normalImg = new ImageData(TEX_SIZE, TEX_SIZE);
  const nData = normalImg.data;
  const mask = TEX_SIZE - 1;

  for (let y = 0; y < TEX_SIZE; y++) {
    const ym = (y - 1) & mask;
    const yp = (y + 1) & mask;
    const rowM = ym * TEX_SIZE;
    const row0 = y * TEX_SIZE;
    const rowP = yp * TEX_SIZE;
    for (let x = 0; x < TEX_SIZE; x++) {
      const xm = (x - 1) & mask;
      const xp = (x + 1) & mask;

      const tl = height[rowM + xm];
      const t  = height[rowM + x];
      const tr = height[rowM + xp];
      const l  = height[row0 + xm];
      const r  = height[row0 + xp];
      const bl = height[rowP + xm];
      const b  = height[rowP + x];
      const br = height[rowP + xp];

      const gx = (tr + 2 * r + br) - (tl + 2 * l + bl);
      const gy = (bl + 2 * b + br) - (tl + 2 * t + tr);

      let nx = -gx * strength;
      let ny =  gy * strength;
      let nz =  1.0;
      const invLen = 1.0 / Math.hypot(nx, ny, nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;

      const idx = (row0 + x) * 4;
      nData[idx]     = Math.round((nx * 0.5 + 0.5) * 255);
      nData[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      nData[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      nData[idx + 3] = 255;
    }
  }
  return normalImg;
}

function packTriplet(colorImg, roughImg, height, normalStrength, anisotropy) {
  const normalImg = buildNormalFromHeight(height, normalStrength);
  return {
    map: makeCanvasTexture(colorImg, THREE.SRGBColorSpace, anisotropy),
    normalMap: makeCanvasTexture(normalImg, THREE.NoColorSpace, anisotropy),
    roughnessMap: makeCanvasTexture(roughImg, THREE.NoColorSpace, anisotropy),
  };
}

function writeGray(arr, idx, v) {
  const b = Math.max(0, Math.min(255, Math.round(v * 255)));
  arr[idx] = b;
  arr[idx + 1] = b;
  arr[idx + 2] = b;
  arr[idx + 3] = 255;
}

function writeRGB(arr, idx, r, g, b) {
  arr[idx]     = Math.max(0, Math.min(255, Math.round(r * 255)));
  arr[idx + 1] = Math.max(0, Math.min(255, Math.round(g * 255)));
  arr[idx + 2] = Math.max(0, Math.min(255, Math.round(b * 255)));
  arr[idx + 3] = 255;
}

// ---------- procedural 512x512 neutral-mean PBR generators ----------

function genCutStoneAshlar(anisotropy) {
  const colorImg = new ImageData(TEX_SIZE, TEX_SIZE);
  const roughImg = new ImageData(TEX_SIZE, TEX_SIZE);
  const height = new Float32Array(TEX_SIZE * TEX_SIZE);
  const cData = colorImg.data;
  const rData = roughImg.data;

  const rows = 8;
  const cols = 4;
  const rowH = TEX_SIZE / rows;
  const colW = TEX_SIZE / cols;

  for (let py = 0; py < TEX_SIZE; py++) {
    const rIdx = Math.floor(py / rowH);
    const localY = py - rIdx * rowH;
    const rowOff = (rIdx % 2) * (colW * 0.5);

    for (let px = 0; px < TEX_SIZE; px++) {
      const sx = (px + rowOff) % TEX_SIZE;
      const cIdx = Math.floor(sx / colW);
      const localX = sx - cIdx * colW;

      const mortarW = 2.6;
      const dx = Math.min(localX, colW - localX);
      const dy = Math.min(localY, rowH - localY);
      const dEdge = Math.min(dx, dy);

      const nMacro = periodicFBM(px, py, 8, 3, 101);
      const nMicro = periodicFBM(px, py, 32, 3, 211);
      const blockTone = (hash01(cIdx, rIdx, 307) - 0.5) * 0.075;

      const bevel = smoothstep(mortarW * 0.55, mortarW + 3.5, dEdge);
      const pore = smoothstep(0.66, 0.85, periodicNoise(px, py, 64, 409)) * 0.12;

      const h = bevel * (0.72 + nMacro * 0.16 + nMicro * 0.12 - pore) + (1 - bevel) * (0.18 + nMicro * 0.08);
      height[py * TEX_SIZE + px] = h;

      // Neutral-mean ~0.92 so material.color preserves authentic sandstone/limestone hue
      const lum = clamp01(0.935 + blockTone + (nMacro - 0.5) * 0.08 + (nMicro - 0.5) * 0.05 - (1 - bevel) * 0.14 - pore * 0.35);
      const warm = (hash01(cIdx, rIdx, 503) - 0.5) * 0.025;
      const idx = (py * TEX_SIZE + px) * 4;
      writeRGB(cData, idx, lum + warm, lum, lum - warm * 0.8);

      const rough = clamp01(0.76 + (1 - bevel) * 0.20 + (0.5 - nMicro) * 0.12 + pore * 0.25);
      writeGray(rData, idx, rough);
    }
  }
  return packTriplet(colorImg, roughImg, height, 3.2, anisotropy);
}

function genCobblePaving(anisotropy) {
  const colorImg = new ImageData(TEX_SIZE, TEX_SIZE);
  const roughImg = new ImageData(TEX_SIZE, TEX_SIZE);
  const height = new Float32Array(TEX_SIZE * TEX_SIZE);
  const cData = colorImg.data;
  const rData = roughImg.data;

  const rows = 14;
  const cols = 10;
  const rowH = TEX_SIZE / rows;
  const colW = TEX_SIZE / cols;
  const tw = (2 * Math.PI) / TEX_SIZE;

  for (let py = 0; py < TEX_SIZE; py++) {
    for (let px = 0; px < TEX_SIZE; px++) {
      const u = px + 2.2 * Math.sin(py * tw * 4);
      const v = py + 1.8 * Math.cos(px * tw * 4);
      const r0 = Math.floor(v / rowH);
      const wr = ((r0 % rows) + rows) % rows;
      const rowOff = (wr % 2) * (colW * 0.5);
      const c0 = Math.floor((u - rowOff) / colW);
      const wc = ((c0 % cols) + cols) % cols;

      const fx = ((u - rowOff) - c0 * colW) / colW;
      const fy = (v - r0 * rowH) / rowH;

      const dx = Math.abs(fx - 0.5) * 2;
      const dy = Math.abs(fy - 0.5) * 2;
      const rounded = Math.hypot(Math.max(dx - 0.55, 0), Math.max(dy - 0.45, 0));
      const stoneMask = 1.0 - smoothstep(0.28, 0.46, rounded);

      const nFine = periodicFBM(px, py, 24, 3, 613);
      const cellTone = (hash01(wc, wr, 709) - 0.5) * 0.11;

      const h = stoneMask * (0.68 + 0.20 * (1 - rounded) + nFine * 0.12) + (1 - stoneMask) * (0.12 + nFine * 0.10);
      height[py * TEX_SIZE + px] = h;

      const lum = clamp01(0.91 + cellTone + (nFine - 0.5) * 0.08 - (1 - stoneMask) * 0.18);
      const idx = (py * TEX_SIZE + px) * 4;
      writeGray(cData, idx, lum);

      const rough = clamp01(0.74 + (1 - stoneMask) * 0.22 + (0.5 - nFine) * 0.12);
      writeGray(rData, idx, rough);
    }
  }
  return packTriplet(colorImg, roughImg, height, 4.2, anisotropy);
}

function genMarble(anisotropy) {
  const colorImg = new ImageData(TEX_SIZE, TEX_SIZE);
  const roughImg = new ImageData(TEX_SIZE, TEX_SIZE);
  const height = new Float32Array(TEX_SIZE * TEX_SIZE);
  const cData = colorImg.data;
  const rData = roughImg.data;
  const tw = (2 * Math.PI) / TEX_SIZE;

  const rows = 4;
  const cols = 4;
  const rowH = TEX_SIZE / rows;
  const colW = TEX_SIZE / cols;

  for (let py = 0; py < TEX_SIZE; py++) {
    const localY = py % rowH;
    for (let px = 0; px < TEX_SIZE; px++) {
      const localX = px % colW;
      const dEdge = Math.min(localX, colW - localX, localY, rowH - localY);
      const seam = smoothstep(0.8, 2.2, dEdge);

      const warp = periodicFBM(px, py, 4, 4, 821) * 5.2;
      const veinRaw = Math.abs(Math.sin((px * 2 + py * 1) * tw + warp));
      const vein = Math.pow(1.0 - veinRaw, 4.0);
      const fine = periodicFBM(px, py, 16, 3, 911);

      const h = seam * (0.88 - vein * 0.06 + fine * 0.06) + (1 - seam) * 0.45;
      height[py * TEX_SIZE + px] = h;

      const lum = clamp01(0.96 - vein * 0.10 + (fine - 0.5) * 0.03 - (1 - seam) * 0.08);
      const idx = (py * TEX_SIZE + px) * 4;
      writeRGB(cData, idx, lum, lum, clamp01(lum + 0.008));

      const rough = clamp01(0.30 + vein * 0.14 + (1 - seam) * 0.45 + (fine - 0.5) * 0.08);
      writeGray(rData, idx, rough);
    }
  }
  return packTriplet(colorImg, roughImg, height, 1.4, anisotropy);
}

function genBrickMasonry(anisotropy) {
  const colorImg = new ImageData(TEX_SIZE, TEX_SIZE);
  const roughImg = new ImageData(TEX_SIZE, TEX_SIZE);
  const height = new Float32Array(TEX_SIZE * TEX_SIZE);
  const cData = colorImg.data;
  const rData = roughImg.data;

  const rows = 16;
  const cols = 8;
  const rowH = TEX_SIZE / rows;
  const colW = TEX_SIZE / cols;

  for (let py = 0; py < TEX_SIZE; py++) {
    const rIdx = Math.floor(py / rowH);
    const localY = py - rIdx * rowH;
    const rowOff = (rIdx % 2) * (colW * 0.5);
    for (let px = 0; px < TEX_SIZE; px++) {
      const sx = (px + rowOff) % TEX_SIZE;
      const cIdx = Math.floor(sx / colW);
      const localX = sx - cIdx * colW;

      const mortar = 2.5;
      const dx = Math.min(localX, colW - localX);
      const dy = Math.min(localY, rowH - localY);
      const brickMask = smoothstep(mortar * 0.5, mortar + 1.8, Math.min(dx, dy));

      const nFine = periodicFBM(px, py, 24, 3, 1019);
      const bTone = (hash01(cIdx, rIdx, 1103) - 0.5) * 0.10;

      const h = brickMask * (0.76 + nFine * 0.18) + (1 - brickMask) * (0.22 + nFine * 0.10);
      height[py * TEX_SIZE + px] = h;

      // Slightly lighter lime mortar contrasting with neutral brick body
      const brickLum = clamp01(0.90 + bTone + (nFine - 0.5) * 0.08);
      const mortarLum = clamp01(0.95 + (nFine - 0.5) * 0.04);
      const lum = brickMask * brickLum + (1 - brickMask) * mortarLum;
      const idx = (py * TEX_SIZE + px) * 4;
      writeRGB(cData, idx, lum, lum * 0.99, lum * 0.98);

      const rough = clamp01(0.78 + (1 - brickMask) * 0.18 + (0.5 - nFine) * 0.10);
      writeGray(rData, idx, rough);
    }
  }
  return packTriplet(colorImg, roughImg, height, 3.6, anisotropy);
}

function genTerracottaRoof(anisotropy) {
  const colorImg = new ImageData(TEX_SIZE, TEX_SIZE);
  const roughImg = new ImageData(TEX_SIZE, TEX_SIZE);
  const height = new Float32Array(TEX_SIZE * TEX_SIZE);
  const cData = colorImg.data;
  const rData = roughImg.data;

  const cols = 12; // curved alaturka tile channels along X
  const rows = 8;  // tile overlap courses along Y
  const colW = TEX_SIZE / cols;
  const rowH = TEX_SIZE / rows;

  for (let py = 0; py < TEX_SIZE; py++) {
    const rIdx = Math.floor(py / rowH);
    const fy = (py - rIdx * rowH) / rowH;
    // Step down at overlap edge
    const overlapLip = smoothstep(0.0, 0.12, fy);
    const slope = 0.22 * (1.0 - fy);

    for (let px = 0; px < TEX_SIZE; px++) {
      const cIdx = Math.floor(px / colW);
      const fx = (px - cIdx * colW) / colW;
      // Arched Ottoman tile barrel profile
      const arch = Math.sin(fx * Math.PI);
      const barrel = Math.pow(Math.max(0, arch), 0.72);
      const nWeather = periodicFBM(px, py, 16, 3, 1217);
      const tileTone = (hash01(cIdx, rIdx, 1301) - 0.5) * 0.10;

      const h = clamp01((0.18 + barrel * 0.62 + slope) * (0.4 + 0.6 * overlapLip) + (nWeather - 0.5) * 0.08);
      height[py * TEX_SIZE + px] = h;

      const creviceShadow = 0.80 + 0.20 * barrel;
      const lipShadow = 0.82 + 0.18 * overlapLip;
      const lum = clamp01((0.94 + tileTone + (nWeather - 0.5) * 0.08) * creviceShadow * lipShadow);
      const idx = (py * TEX_SIZE + px) * 4;
      writeRGB(cData, idx, lum, lum * 0.99, lum * 0.97);

      const rough = clamp01(0.70 + (1 - barrel) * 0.18 + (0.5 - nWeather) * 0.12);
      writeGray(rData, idx, rough);
    }
  }
  return packTriplet(colorImg, roughImg, height, 4.4, anisotropy);
}

function genWoodTimber(anisotropy) {
  const colorImg = new ImageData(TEX_SIZE, TEX_SIZE);
  const roughImg = new ImageData(TEX_SIZE, TEX_SIZE);
  const height = new Float32Array(TEX_SIZE * TEX_SIZE);
  const cData = colorImg.data;
  const rData = roughImg.data;

  const planks = 8; // horizontal clapboard/timber courses (v is vertical Y)
  const plankH = TEX_SIZE / planks;
  const tw = (2 * Math.PI) / TEX_SIZE;

  for (let py = 0; py < TEX_SIZE; py++) {
    const pIdx = Math.floor(py / plankH);
    const localY = py - pIdx * plankH;
    const seam = smoothstep(0.9, 3.2, Math.min(localY, plankH - localY));
    const plankTone = (hash01(pIdx, 7, 1409) - 0.5) * 0.085;
    const grainPhase = hash01(pIdx, 19, 1451) * 10.0;

    for (let px = 0; px < TEX_SIZE; px++) {
      // Elongated wood grain along X
      const warp = periodicFBM(px, py, 8, 3, 1511) * 2.4;
      const ring = Math.sin((py * 0.42 + grainPhase) * tw * 16 + warp * 3.0) * 0.5 + 0.5;
      const fiber = periodicNoise(px, py * 4, 16, 1601);
      const grain = ring * 0.55 + fiber * 0.45;

      const h = seam * (0.65 + grain * 0.25) + (1 - seam) * 0.15;
      height[py * TEX_SIZE + px] = h;

      const lum = clamp01((0.92 + plankTone + (grain - 0.5) * 0.11) * (0.82 + 0.18 * seam));
      const idx = (py * TEX_SIZE + px) * 4;
      writeRGB(cData, idx, lum, lum * 0.99, lum * 0.97);

      const rough = clamp01(0.68 + (1 - grain) * 0.16 + (1 - seam) * 0.18);
      writeGray(rData, idx, rough);
    }
  }
  return packTriplet(colorImg, roughImg, height, 3.0, anisotropy);
}

function genLeadZincSlate(anisotropy) {
  const colorImg = new ImageData(TEX_SIZE, TEX_SIZE);
  const roughImg = new ImageData(TEX_SIZE, TEX_SIZE);
  const height = new Float32Array(TEX_SIZE * TEX_SIZE);
  const cData = colorImg.data;
  const rData = roughImg.data;

  const panels = 8; // standing-seam vertical ribs
  const panelW = TEX_SIZE / panels;

  for (let py = 0; py < TEX_SIZE; py++) {
    for (let px = 0; px < TEX_SIZE; px++) {
      const pIdx = Math.floor(px / panelW);
      const localX = px - pIdx * panelW;
      const distRib = Math.min(localX, panelW - localX);
      const rib = 1.0 - smoothstep(1.2, 4.2, distRib);

      // Vertical oxidation streaks
      const streak = periodicFBM(px * 2, py * 0.5, 16, 3, 1709);
      const patina = periodicFBM(px, py, 8, 3, 1801);
      const panelTone = (hash01(pIdx, 3, 1901) - 0.5) * 0.05;

      const h = clamp01(0.45 + rib * 0.45 + (patina - 0.5) * 0.06);
      height[py * TEX_SIZE + px] = h;

      const lum = clamp01(0.92 + panelTone + (streak - 0.5) * 0.09 + rib * 0.04);
      const idx = (py * TEX_SIZE + px) * 4;
      writeRGB(cData, idx, lum * 0.99, lum, clamp01(lum * 1.01));

      const rough = clamp01(0.36 + patina * 0.22 + (streak - 0.5) * 0.12 - rib * 0.05);
      writeGray(rData, idx, rough);
    }
  }
  return packTriplet(colorImg, roughImg, height, 3.0, anisotropy);
}

function genGoldBronzeMetal(anisotropy) {
  const colorImg = new ImageData(TEX_SIZE, TEX_SIZE);
  const roughImg = new ImageData(TEX_SIZE, TEX_SIZE);
  const height = new Float32Array(TEX_SIZE * TEX_SIZE);
  const cData = colorImg.data;
  const rData = roughImg.data;

  for (let py = 0; py < TEX_SIZE; py++) {
    for (let px = 0; px < TEX_SIZE; px++) {
      const brush = periodicFBM(px * 0.5, py * 2, 16, 3, 2003);
      const hammer = periodicFBM(px, py, 16, 3, 2111);
      const h = clamp01(0.5 + (hammer - 0.5) * 0.22 + (brush - 0.5) * 0.12);
      height[py * TEX_SIZE + px] = h;

      const lum = clamp01(0.95 + (brush - 0.5) * 0.06 + (hammer - 0.5) * 0.05);
      const idx = (py * TEX_SIZE + px) * 4;
      writeRGB(cData, idx, lum, lum * 0.995, lum * 0.98);

      const rough = clamp01(0.24 + (hammer - 0.5) * 0.16 + (brush - 0.5) * 0.08);
      writeGray(rData, idx, rough);
    }
  }
  return packTriplet(colorImg, roughImg, height, 1.5, anisotropy);
}

function genWroughtIron(anisotropy) {
  const colorImg = new ImageData(TEX_SIZE, TEX_SIZE);
  const roughImg = new ImageData(TEX_SIZE, TEX_SIZE);
  const height = new Float32Array(TEX_SIZE * TEX_SIZE);
  const cData = colorImg.data;
  const rData = roughImg.data;

  for (let py = 0; py < TEX_SIZE; py++) {
    for (let px = 0; px < TEX_SIZE; px++) {
      const pit = periodicFBM(px, py, 32, 4, 2207);
      const scale = periodicFBM(px, py, 8, 3, 2309);
      const h = clamp01(0.5 + (pit - 0.5) * 0.45 + (scale - 0.5) * 0.20);
      height[py * TEX_SIZE + px] = h;

      const lum = clamp01(0.92 + (pit - 0.5) * 0.12 + (scale - 0.5) * 0.06);
      const idx = (py * TEX_SIZE + px) * 4;
      writeGray(cData, idx, lum);

      const rough = clamp01(0.42 + (1 - pit) * 0.20 + (scale - 0.5) * 0.10);
      writeGray(rData, idx, rough);
    }
  }
  return packTriplet(colorImg, roughImg, height, 2.8, anisotropy);
}

function genIznikTile(anisotropy) {
  const colorImg = new ImageData(TEX_SIZE, TEX_SIZE);
  const roughImg = new ImageData(TEX_SIZE, TEX_SIZE);
  const height = new Float32Array(TEX_SIZE * TEX_SIZE);
  const cData = colorImg.data;
  const rData = roughImg.data;

  const grid = 8;
  const cell = TEX_SIZE / grid;

  for (let py = 0; py < TEX_SIZE; py++) {
    const rIdx = Math.floor(py / cell);
    const ly = py - rIdx * cell;
    for (let px = 0; px < TEX_SIZE; px++) {
      const cIdx = Math.floor(px / cell);
      const lx = px - cIdx * cell;
      const dEdge = Math.min(lx, cell - lx, ly, cell - ly);
      const tileMask = smoothstep(1.2, 3.0, dEdge);

      // Subtle traditional geometric medallion relief inside each ceramic tile
      const cx = (lx / cell) * 2 - 1;
      const cy = (ly / cell) * 2 - 1;
      const rad = Math.hypot(cx, cy);
      const motif = smoothstep(0.68, 0.52, rad) * (0.5 + 0.5 * Math.cos(Math.atan2(cy, cx) * 8.0));
      const glaze = periodicFBM(px, py, 16, 2, 2411);

      const h = tileMask * (0.82 + motif * 0.06 + (glaze - 0.5) * 0.03) + (1 - tileMask) * 0.25;
      height[py * TEX_SIZE + px] = h;

      const lum = clamp01(tileMask * (0.93 + motif * 0.06 + (glaze - 0.5) * 0.03) + (1 - tileMask) * 0.88);
      const idx = (py * TEX_SIZE + px) * 4;
      writeRGB(cData, idx, lum, lum, clamp01(lum + 0.01));

      const rough = clamp01(tileMask * (0.20 + (glaze - 0.5) * 0.08) + (1 - tileMask) * 0.85);
      writeGray(rData, idx, rough);
    }
  }
  return packTriplet(colorImg, roughImg, height, 2.4, anisotropy);
}

function genPlasterStucco(anisotropy) {
  const colorImg = new ImageData(TEX_SIZE, TEX_SIZE);
  const roughImg = new ImageData(TEX_SIZE, TEX_SIZE);
  const height = new Float32Array(TEX_SIZE * TEX_SIZE);
  const cData = colorImg.data;
  const rData = roughImg.data;

  for (let py = 0; py < TEX_SIZE; py++) {
    for (let px = 0; px < TEX_SIZE; px++) {
      const trowel = periodicFBM(px, py, 8, 3, 2503);
      const grit = periodicFBM(px, py, 48, 3, 2609);
      const h = clamp01(0.5 + (trowel - 0.5) * 0.28 + (grit - 0.5) * 0.16);
      height[py * TEX_SIZE + px] = h;

      const lum = clamp01(0.955 + (trowel - 0.5) * 0.05 + (grit - 0.5) * 0.03);
      const idx = (py * TEX_SIZE + px) * 4;
      writeGray(cData, idx, lum);

      const rough = clamp01(0.76 + (trowel - 0.5) * 0.12 + (grit - 0.5) * 0.08);
      writeGray(rData, idx, rough);
    }
  }
  return packTriplet(colorImg, roughImg, height, 1.8, anisotropy);
}

function genFoliageGrass(anisotropy) {
  const colorImg = new ImageData(TEX_SIZE, TEX_SIZE);
  const roughImg = new ImageData(TEX_SIZE, TEX_SIZE);
  const height = new Float32Array(TEX_SIZE * TEX_SIZE);
  const cData = colorImg.data;
  const rData = roughImg.data;

  for (let py = 0; py < TEX_SIZE; py++) {
    for (let px = 0; px < TEX_SIZE; px++) {
      const clump = periodicFBM(px, py, 12, 3, 2707);
      const leaf = periodicFBM(px, py, 48, 3, 2801);
      const blade = periodicNoise(px, py, 96, 2903);
      const h = clamp01(clump * 0.45 + leaf * 0.35 + blade * 0.20);
      height[py * TEX_SIZE + px] = h;

      const lum = clamp01(0.86 + (clump - 0.5) * 0.18 + (leaf - 0.5) * 0.14 + (blade - 0.5) * 0.08);
      const idx = (py * TEX_SIZE + px) * 4;
      writeRGB(cData, idx, lum * 0.98, clamp01(lum * 1.02), lum * 0.95);

      const rough = clamp01(0.84 + (1 - leaf) * 0.12);
      writeGray(rData, idx, rough);
    }
  }
  return packTriplet(colorImg, roughImg, height, 3.2, anisotropy);
}

function genGlassWindow(anisotropy) {
  const colorImg = new ImageData(TEX_SIZE, TEX_SIZE);
  const roughImg = new ImageData(TEX_SIZE, TEX_SIZE);
  const height = new Float32Array(TEX_SIZE * TEX_SIZE);
  const cData = colorImg.data;
  const rData = roughImg.data;

  const panes = 4;
  const cell = TEX_SIZE / panes;

  for (let py = 0; py < TEX_SIZE; py++) {
    const ly = py % cell;
    for (let px = 0; px < TEX_SIZE; px++) {
      const lx = px % cell;
      const dEdge = Math.min(lx, cell - lx, ly, cell - ly);
      const paneMask = smoothstep(1.5, 3.2, dEdge);
      const ripple = periodicFBM(px, py, 6, 2, 3001);

      const h = paneMask * (0.48 + ripple * 0.06) + (1 - paneMask) * 0.72;
      height[py * TEX_SIZE + px] = h;

      const lum = clamp01(paneMask * (0.96 + (ripple - 0.5) * 0.04) + (1 - paneMask) * 0.86);
      const idx = (py * TEX_SIZE + px) * 4;
      writeGray(cData, idx, lum);

      const rough = clamp01(paneMask * (0.12 + ripple * 0.06) + (1 - paneMask) * 0.65);
      writeGray(rData, idx, rough);
    }
  }
  return packTriplet(colorImg, roughImg, height, 1.2, anisotropy);
}

function genWaterSurface(anisotropy) {
  const colorImg = new ImageData(TEX_SIZE, TEX_SIZE);
  const roughImg = new ImageData(TEX_SIZE, TEX_SIZE);
  const height = new Float32Array(TEX_SIZE * TEX_SIZE);
  const cData = colorImg.data;
  const rData = roughImg.data;

  for (let py = 0; py < TEX_SIZE; py++) {
    for (let px = 0; px < TEX_SIZE; px++) {
      const r1 = periodicFBM(px, py, 8, 3, 3109);
      const r2 = periodicFBM(px, py, 24, 2, 3203);
      const h = clamp01(r1 * 0.65 + r2 * 0.35);
      height[py * TEX_SIZE + px] = h;

      const lum = clamp01(0.95 + (h - 0.5) * 0.06);
      const idx = (py * TEX_SIZE + px) * 4;
      writeGray(cData, idx, lum);

      const rough = clamp01(0.10 + (1 - h) * 0.08);
      writeGray(rData, idx, rough);
    }
  }
  return packTriplet(colorImg, roughImg, height, 1.6, anisotropy);
}

function genPaintedAccent(anisotropy) {
  const colorImg = new ImageData(TEX_SIZE, TEX_SIZE);
  const roughImg = new ImageData(TEX_SIZE, TEX_SIZE);
  const height = new Float32Array(TEX_SIZE * TEX_SIZE);
  const cData = colorImg.data;
  const rData = roughImg.data;

  for (let py = 0; py < TEX_SIZE; py++) {
    for (let px = 0; px < TEX_SIZE; px++) {
      const fine = periodicFBM(px, py, 24, 3, 3301);
      const h = clamp01(0.5 + (fine - 0.5) * 0.14);
      height[py * TEX_SIZE + px] = h;

      const lum = clamp01(0.96 + (fine - 0.5) * 0.04);
      const idx = (py * TEX_SIZE + px) * 4;
      writeGray(cData, idx, lum);

      const rough = clamp01(0.44 + (fine - 0.5) * 0.12);
      writeGray(rData, idx, rough);
    }
  }
  return packTriplet(colorImg, roughImg, height, 0.9, anisotropy);
}

// ---------- terrain meadow grass/earth/clover generator ----------

function genMeadowGround(anisotropy) {
  const colorImg = new ImageData(TEX_SIZE, TEX_SIZE);
  const roughImg = new ImageData(TEX_SIZE, TEX_SIZE);
  const height = new Float32Array(TEX_SIZE * TEX_SIZE);
  const cData = colorImg.data;
  const rData = roughImg.data;

  for (let py = 0; py < TEX_SIZE; py++) {
    for (let px = 0; px < TEX_SIZE; px++) {
      const macro = periodicFBM(px, py, 6, 3, 4111);
      const tuft = periodicFBM(px, py, 24, 3, 4217);
      const blade = periodicNoise(px, py, 96, 4327);
      const clover = smoothstep(0.68, 0.84, periodicNoise(px, py, 48, 4409));

      // Soil patches emerge where macro is low
      const soilMask = smoothstep(0.36, 0.22, macro) * 0.55;

      const h = clamp01(tuft * 0.48 + blade * 0.32 + macro * 0.20 - soilMask * 0.25);
      height[py * TEX_SIZE + px] = h;

      // Anatolian meadow palette: rich olive-meadow green + warm dry grass + earthy soil
      const dryMix = smoothstep(0.54, 0.78, macro);
      let r = 0.34 + dryMix * 0.12 + (tuft - 0.5) * 0.08 + (blade - 0.5) * 0.05;
      let g = 0.49 + dryMix * 0.03 + (tuft - 0.5) * 0.10 + (blade - 0.5) * 0.06;
      let b = 0.24 + dryMix * 0.02 + (tuft - 0.5) * 0.05;

      // Subtle fresh clover highlights
      r = r * (1 - clover * 0.20) + 0.32 * (clover * 0.20);
      g = g * (1 - clover * 0.20) + 0.56 * (clover * 0.20);
      b = b * (1 - clover * 0.20) + 0.22 * (clover * 0.20);

      // Blend warm Anatolian earth in sparse patches
      r = r * (1 - soilMask) + 0.44 * soilMask;
      g = g * (1 - soilMask) + 0.38 * soilMask;
      b = b * (1 - soilMask) + 0.26 * soilMask;

      const idx = (py * TEX_SIZE + px) * 4;
      writeRGB(cData, idx, clamp01(r), clamp01(g), clamp01(b));

      const rough = clamp01(0.84 + (1 - tuft) * 0.10 + soilMask * 0.06);
      writeGray(rData, idx, rough);
    }
  }
  return packTriplet(colorImg, roughImg, height, 2.8, anisotropy);
}

// ---------- session texture cache & 17-category specification ----------

const textureCache = new Map();

const CATEGORY_SPECS = {
  emissive_glow:      { skip: true },
  water:              { gen: genWaterSurface,   uvScale: 0.25, normalScale: 0.45, roughness: 0.15, envMapIntensity: 1.55 },
  glass_window:       { gen: genGlassWindow,    uvScale: 0.50, normalScale: 0.30, roughness: 0.16, envMapIntensity: 1.75 },
  foliage_grass:      { gen: genFoliageGrass,   uvScale: 0.35, normalScale: 0.75, roughness: 0.92, envMapIntensity: 0.65 },
  iznik_tile:         { gen: genIznikTile,      uvScale: 1.20, normalScale: 0.75, roughness: 0.30, envMapIntensity: 1.35 },
  wood_eaves_painted: { gen: genWoodTimber,     uvScale: 0.60, normalScale: 0.65, roughness: 0.72, envMapIntensity: 0.90 },
  gold_bronze_metal:  { gen: genGoldBronzeMetal,uvScale: 1.00, normalScale: 0.45, roughness: 0.32, envMapIntensity: 1.55 },
  wrought_iron_metal: { gen: genWroughtIron,    uvScale: 1.50, normalScale: 0.75, roughness: 0.48, envMapIntensity: 1.25 },
  lead_zinc_slate:    { gen: genLeadZincSlate,  uvScale: 0.45, normalScale: 0.85, roughness: 0.46, envMapIntensity: 1.35 },
  terracotta_roof:    { gen: genTerracottaRoof, uvScale: 0.90, normalScale: 1.05, roughness: 0.82, envMapIntensity: 0.80 },
  brick_masonry:      { gen: genBrickMasonry,   uvScale: 0.55, normalScale: 0.95, roughness: 0.88, envMapIntensity: 0.75 },
  marble:             { gen: genMarble,         uvScale: 0.40, normalScale: 0.45, roughness: 0.42, envMapIntensity: 1.25 },
  wood_timber:        { gen: genWoodTimber,     uvScale: 0.65, normalScale: 0.85, roughness: 0.78, envMapIntensity: 0.85 },
  cobble_paving_earth:{ gen: genCobblePaving,   uvScale: 0.50, normalScale: 1.05, roughness: 0.88, envMapIntensity: 0.75 },
  cut_stone_ashlar:   { gen: genCutStoneAshlar, uvScale: 0.38, normalScale: 0.95, roughness: 0.84, envMapIntensity: 0.80 },
  plaster_stucco:     { gen: genPlasterStucco,  uvScale: 0.50, normalScale: 0.55, roughness: 0.82, envMapIntensity: 0.80 },
  painted_accent:     { gen: genPaintedAccent,  uvScale: 0.80, normalScale: 0.35, roughness: 0.48, envMapIntensity: 0.95 },
};

function getCategoryTextures(category, renderer) {
  if (textureCache.has(category)) return textureCache.get(category);
  const spec = CATEGORY_SPECS[category];
  if (!spec || !spec.gen) return null;
  const maxAniso = renderer?.capabilities?.getMaxAnisotropy?.() || 8;
  const anisotropy = Math.min(8, maxAniso);
  const triplet = spec.gen(anisotropy);
  textureCache.set(category, triplet);
  return triplet;
}

// ---------- 17-category ordered semantic classifier ----------

function isEmissiveMaterial(mat) {
  if (!mat) return false;
  if (mat.emissive && (mat.emissiveIntensity ?? 1) > 0) {
    const e = mat.emissive;
    if ((e.r + e.g + e.b) > 0.01) return true;
  }
  return false;
}

/**
 * Classifies a GLB material into one of 17 ordered PBR categories.
 * Covers 100% of the 137 unique material names across all 6 workspace GLBs
 * plus physical property fallbacks for future models.
 */
export function classifyMaterial(matName, meshName, mat) {
  const n = `${matName || ''} ${meshName || ''}`.toLowerCase();

  // 1. Emissive glow (name or actual emissive factor)
  if (/(glow|beacon|lamp|tower_deep_interior)/.test(n) || isEmissiveMaterial(mat)) {
    return 'emissive_glow';
  }
  // 2. Water / pool
  if (/(water|pool|bosphorus)/.test(n)) return 'water';
  // 3. Glass / dark recessed windows
  if (/(glass|recessed_dark_win|shadow_interior|gf_dark_interior)/.test(n)) return 'glass_window';
  // 4. Foliage / grass
  if (/(grass|turf|cypress|pine|cinar)/.test(n)) return 'foliage_grass';
  // 5. Iznik ceramic tile
  if (/iznik/.test(n)) return 'iznik_tile';
  // 6. Painted wood eaves (must precede gold)
  if (/crimson_gold_eaves/.test(n)) return 'wood_eaves_painted';
  // 7. Gold / gilded / bronze metal
  if (/(gold|gilded|bronze)/.test(n)) return 'gold_bronze_metal';
  // 8. Wrought / cast iron metal
  if (/(iron|wrought)/.test(n)) return 'wrought_iron_metal';
  // 9. Lead / zinc / slate / copper roof metal
  if (/(lead|zinc|slate|patina_copper)/.test(n)) return 'lead_zinc_slate';
  // 10. Terracotta / alaturka roof tiles (excludes dome_terracotta_stone)
  if (/(terracotta_tiles|terracotta_ridge|alaturka)/.test(n)) return 'terracotta_roof';
  // 11. Brick masonry
  if (/(brick|minaret_band_red|harem_red_plinth)/.test(n)) return 'brick_masonry';
  // 12. Marble
  if (/marble/.test(n)) return 'marble';
  // 13. Wood / timber / bark / shutters / doors
  if (/(wood|timber|walnut|oak|asi_boyasi|soffit|door|shutter|sash|bark)/.test(n)) return 'wood_timber';
  // 14. Cobble / paving / gravel / curb / riprap / basalt
  if (/(cobble|flagstone|paving|gravel|curb|riprap|basalt)/.test(n)) return 'cobble_paving_earth';
  // 15. Cut stone / ashlar / limestone / sandstone / quoin / masonry / plinth
  if (/(stone|ashlar|limestone|sandstone|quoin|masonry|plinth|minaret_band_cream|mustard_trim)/.test(n)) return 'cut_stone_ashlar';
  // 16. Plaster / stucco / whitewash / curtains / clock dial
  if (/(plaster|neoclassical_white|lighthouse_white|curtain|clock_dial)/.test(n)) return 'plaster_stucco';
  // 17. Painted accents / flags / boats / railings / masts
  if (/(flag|sign|boat_|lighthouse_red|railing|mast)/.test(n)) return 'painted_accent';

  // Fallback physical heuristics for any unrecognized future material
  if (mat) {
    if (mat.metalness > 0.4) {
      const lum = mat.color ? (mat.color.r * 0.299 + mat.color.g * 0.587 + mat.color.b * 0.114) : 0.5;
      return lum < 0.25 ? 'wrought_iron_metal' : 'gold_bronze_metal';
    }
    if (mat.roughness < 0.25) return 'glass_window';
  }
  return 'plaster_stucco';
}

// ---------- world-space face-normal box-projected UV generator ----------

const _v0 = new THREE.Vector3();
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _e1 = new THREE.Vector3();
const _e2 = new THREE.Vector3();
const _fn = new THREE.Vector3();
const _normalMat = new THREE.Matrix3();

/**
 * Generates world-space face-normal box-projected UVs for any mesh lacking
 * `geometry.attributes.uv`. Converts indexed geometry via `toNonIndexed()`
 * (or clones non-indexed geometry) so shared geometries across non-uniformly
 * scaled sibling nodes are never clobbered and 45-degree seams are eliminated.
 */
export function ensureBoxUVs(mesh, uvScale = 0.5) {
  if (!mesh || !mesh.geometry) return false;
  if (mesh.geometry.attributes.uv) return false;

  const geo = mesh.geometry.index
    ? mesh.geometry.toNonIndexed()
    : mesh.geometry.clone();
  mesh.geometry = geo;

  const pos = geo.attributes.position;
  if (!pos || pos.count < 3) return false;

  const norm = geo.attributes.normal;
  const matWorld = mesh.matrixWorld;
  _normalMat.getNormalMatrix(matWorld);

  const uvs = new Float32Array(pos.count * 2);

  for (let i = 0; i + 2 < pos.count; i += 3) {
    _v0.fromBufferAttribute(pos, i).applyMatrix4(matWorld);
    _v1.fromBufferAttribute(pos, i + 1).applyMatrix4(matWorld);
    _v2.fromBufferAttribute(pos, i + 2).applyMatrix4(matWorld);

    _e1.subVectors(_v1, _v0);
    _e2.subVectors(_v2, _v0);
    _fn.crossVectors(_e1, _e2);

    if (_fn.lengthSq() < 1e-10 && norm) {
      _fn.fromBufferAttribute(norm, i).applyMatrix3(_normalMat);
    }

    const ax = Math.abs(_fn.x);
    const ay = Math.abs(_fn.y);
    const az = Math.abs(_fn.z);

    let u0, w0, u1, w1, u2, w2;
    if (ay >= ax && ay >= az) {
      // Horizontal surfaces (roofs, floors, domes top): (wx, wz)
      u0 = _v0.x * uvScale; w0 = _v0.z * uvScale;
      u1 = _v1.x * uvScale; w1 = _v1.z * uvScale;
      u2 = _v2.x * uvScale; w2 = _v2.z * uvScale;
    } else if (ax >= az) {
      // East/West walls: (wz, wy) — V stays vertical Y
      u0 = _v0.z * uvScale; w0 = _v0.y * uvScale;
      u1 = _v1.z * uvScale; w1 = _v1.y * uvScale;
      u2 = _v2.z * uvScale; w2 = _v2.y * uvScale;
    } else {
      // North/South walls: (wx, wy) — V stays vertical Y
      u0 = _v0.x * uvScale; w0 = _v0.y * uvScale;
      u1 = _v1.x * uvScale; w1 = _v1.y * uvScale;
      u2 = _v2.x * uvScale; w2 = _v2.y * uvScale;
    }

    const o = i * 2;
    uvs[o]     = u0; uvs[o + 1] = w0;
    uvs[o + 2] = u1; uvs[o + 3] = w1;
    uvs[o + 4] = u2; uvs[o + 5] = w2;
  }

  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  return true;
}

// ---------- template PBR enrichment ----------

/**
 * Enriches all meshes/materials in a loaded GLB template with world-space box
 * UVs and cached procedural PBR maps while preserving authored colors, emissive
 * materials, transparent materials, and already-textured materials.
 */
export function enrichTemplatePBR(root, renderer, { scale = 1 } = {}) {
  root.updateMatrixWorld(true);

  let meshesProcessed = 0;
  let uvsGenerated = 0;
  let materialsEnriched = 0;
  let materialsSkipped = 0;

  const seenMaterials = new Set();

  // If root already has scale applied in its matrixWorld, avoid double-scaling
  const rootScale = new THREE.Vector3();
  root.getWorldScale(rootScale);
  const effectiveScaleFactor = Math.abs(rootScale.x - scale) < 1e-3 ? 1 : scale;

  root.traverse((obj) => {
    if (!obj.isMesh) return;
    meshesProcessed++;

    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    const primaryMat = mats[0];
    const primaryCat = classifyMaterial(primaryMat?.name, obj.name, primaryMat);
    const primarySpec = CATEGORY_SPECS[primaryCat] || CATEGORY_SPECS.plaster_stucco;
    const uvScale = (primarySpec.uvScale || 0.5) * effectiveScaleFactor;

    if (ensureBoxUVs(obj, uvScale)) {
      uvsGenerated++;
    }

    for (const mat of mats) {
      if (!mat || seenMaterials.has(mat.uuid)) continue;
      seenMaterials.add(mat.uuid);

      // Skip non-PBR, transparent, or already-textured materials (e.g. arnavut_kaldirimi)
      if (
        (!mat.isMeshStandardMaterial && !mat.isMeshPhysicalMaterial) ||
        mat.transparent ||
        mat.map ||
        mat.normalMap ||
        mat.roughnessMap
      ) {
        materialsSkipped++;
        continue;
      }

      const category = classifyMaterial(mat.name, obj.name, mat);
      const spec = CATEGORY_SPECS[category];
      if (!spec || spec.skip) {
        materialsSkipped++;
        continue;
      }

      const triplet = getCategoryTextures(category, renderer);
      if (!triplet) {
        materialsSkipped++;
        continue;
      }

      const lowerName = (mat.name || '').toLowerCase();
      const isDarkInterior = /(shadow_interior|gf_dark_interior)/.test(lowerName);
      const isClockDial = /clock_dial/.test(lowerName);

      mat.map = triplet.map;
      mat.normalMap = triplet.normalMap;
      mat.roughnessMap = triplet.roughnessMap;

      const ns = isClockDial ? 0.15 : isDarkInterior ? 0.15 : spec.normalScale;
      mat.normalScale.set(ns, ns);

      if (isDarkInterior) {
        mat.roughness = 0.95;
        mat.envMapIntensity = 0.25;
      } else if (isClockDial) {
        mat.roughness = 0.65;
        mat.envMapIntensity = 0.85;
      } else {
        // Blend authored GLB roughness with category physical target (roughnessMap modulates by ~0.75-0.95)
        const authoredR = typeof mat.roughness === 'number' ? mat.roughness : spec.roughness;
        const blendedR = authoredR * 0.5 + spec.roughness * 0.5;
        mat.roughness = THREE.MathUtils.clamp(blendedR / 0.85, 0.12, 1.0);
        mat.envMapIntensity = spec.envMapIntensity;
      }

      // Asiri parlak (neredeyse beyaz) taban renklerini sinirla: guneste dogrudan isik altinda
      // detaylarin yikanmasini ve bloom'a tasmasini onler; mermer/beyaz tas hala acik tonlu kalir.
      const maxChannel = Math.max(mat.color.r, mat.color.g, mat.color.b);
      if (maxChannel > 0.74) mat.color.multiplyScalar(0.74 / maxChannel);

      mat.needsUpdate = true;
      materialsEnriched++;
    }
  });

  return { meshesProcessed, uvsGenerated, materialsEnriched, materialsSkipped };
}

// ---------- terrain / ground PBR material with anti-tiling & coastal blend ----------

/**
 * Creates a rich Anatolian meadow grass/earth/clover PBR material for the city
 * island terrain, with world-space macro FBM anti-tiling modulation and subtle
 * sandy/earthy coastal shoreline blending near the island perimeter.
 */
export function createGroundMaterial(renderer, { width = 800, height = 800 } = {}) {
  let triplet = textureCache.get('__ground_meadow');
  if (!triplet) {
    const maxAniso = renderer?.capabilities?.getMaxAnisotropy?.() || 8;
    const anisotropy = Math.min(8, maxAniso);
    triplet = genMeadowGround(anisotropy);
    textureCache.set('__ground_meadow', triplet);
  }

  const repeatX = Math.max(1, width / 10);
  const repeatY = Math.max(1, height / 10);
  triplet.map.repeat.set(repeatX, repeatY);
  triplet.normalMap.repeat.set(repeatX, repeatY);
  triplet.roughnessMap.repeat.set(repeatX, repeatY);

  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: triplet.map,
    normalMap: triplet.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: triplet.roughnessMap,
    roughness: 1.0,
    metalness: 0.0,
    envMapIntensity: 0.65,
  });

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uIslandSize = { value: new THREE.Vector2(width, height) };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vPbrWorldPos;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vPbrWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform vec2 uIslandSize;
        varying vec3 vPbrWorldPos;

        float pbrHash21(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }
        float pbrNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(pbrHash21(i), pbrHash21(i + vec2(1.0, 0.0)), u.x),
            mix(pbrHash21(i + vec2(0.0, 1.0)), pbrHash21(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }
        float pbrFbm(vec2 p) {
          float v = 0.0;
          float a = 0.5;
          mat2 r = mat2(0.80, -0.60, 0.60, 0.80);
          for (int i = 0; i < 3; i++) {
            v += a * pbrNoise(p);
            p = r * p * 2.03 + vec2(17.1, 9.7);
            a *= 0.5;
          }
          return v;
        }`
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        {
          vec2 wp = vPbrWorldPos.xz;
          float macro1 = pbrFbm(wp * 0.011);
          float macro2 = pbrFbm(wp * 0.037 + vec2(31.4, 17.8));

          // Macro meadow variation (eliminates isometric tiling)
          vec3 lushTint = vec3(0.88, 1.04, 0.84);
          vec3 warmDryTint = vec3(1.12, 1.02, 0.82);
          vec3 macroTint = mix(lushTint, warmDryTint, smoothstep(0.32, 0.72, macro1));
          float microVar = 0.90 + 0.20 * macro2;
          diffuseColor.rgb *= macroTint * microVar;

          // Subtle coastal sandy/pebble shoreline transition near island edges [0..width, 0..height]
          float edgeDist = min(min(wp.x, uIslandSize.x - wp.x), min(wp.y, uIslandSize.y - wp.y));
          float perturbedEdge = edgeDist + (macro2 - 0.5) * 6.5;
          float coastMask = 1.0 - smoothstep(1.5, 16.0, perturbedEdge);
          vec3 coastColor = mix(vec3(0.46, 0.42, 0.31), vec3(0.34, 0.31, 0.23), smoothstep(6.0, 0.0, perturbedEdge));
          diffuseColor.rgb = mix(diffuseColor.rgb, coastColor, coastMask * 0.82);
        }`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        {
          float macroR = pbrFbm(vPbrWorldPos.xz * 0.019 + vec2(5.2, 11.7));
          roughnessFactor = clamp(roughnessFactor * (0.90 + 0.18 * macroR), 0.72, 1.0);
        }`
      );
  };

  material.customProgramCacheKey = () => 'env-pbr-ground-v1';
  return material;
}
