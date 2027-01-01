#!/usr/bin/env node
/**
 * Zero-dependency procedural PBR texture exporter for Unity (Osmanli Sehirleri).
 * Ports the exact deterministic procedural generators from kiz-kulesi/env-pbr.js
 * and kiz-kulesi/tiles.js and encodes RGBA/RGB PNGs using node:zlib.
 *
 * Output: unity-osmanli-sehirleri/Assets/Textures/PBR/<material>_{albedo,normal,roughness[,ao]}.png
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const OUT_DIR = path.resolve(__dirname, '..', 'Assets', 'Textures', 'PBR');

// ---------- Minimal spec-compliant PNG encoder (RGB / RGBA, 8-bit) ----------

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePNGFromRGBA(rgba, width, height) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // color type: Truecolor RGB (no wasted alpha channel)
  ihdr[10] = 0; // compression method
  ihdr[11] = 0; // filter method
  ihdr[12] = 0; // interlace: none

  const stride = width * 3;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filter type: None
    const srcRow = y * width * 4;
    let dst = rowStart + 1;
    for (let x = 0; x < width; x++) {
      const s = srcRow + x * 4;
      raw[dst++] = rgba[s];
      raw[dst++] = rgba[s + 1];
      raw[dst++] = rgba[s + 2];
    }
  }

  const compressed = deflateSync(raw, { level: 6 });

  return Buffer.concat([
    signature,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function writePNG(filePath, rgba, width, height) {
  const png = encodePNGFromRGBA(rgba, width, height);
  fs.writeFileSync(filePath, png);
  return png.length;
}

// ---------- Deterministic noise & math helpers (from env-pbr.js & tiles.js) ----------

const TEX_SIZE = 512;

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

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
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

function writeGray(arr, idx, v) {
  const b = Math.max(0, Math.min(255, Math.round(v * 255)));
  arr[idx] = b;
  arr[idx + 1] = b;
  arr[idx + 2] = b;
  arr[idx + 3] = 255;
}

function writeRGB(arr, idx, r, g, b) {
  arr[idx] = Math.max(0, Math.min(255, Math.round(r * 255)));
  arr[idx + 1] = Math.max(0, Math.min(255, Math.round(g * 255)));
  arr[idx + 2] = Math.max(0, Math.min(255, Math.round(b * 255)));
  arr[idx + 3] = 255;
}

function buildNormalFromHeight(height, size, strength) {
  const nData = new Uint8ClampedArray(size * size * 4);
  const mask = size - 1;

  for (let y = 0; y < size; y++) {
    const ym = (y - 1) & mask;
    const yp = (y + 1) & mask;
    const rowM = ym * size;
    const row0 = y * size;
    const rowP = yp * size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1) & mask;
      const xp = (x + 1) & mask;

      const tl = height[rowM + xm];
      const t = height[rowM + x];
      const tr = height[rowM + xp];
      const l = height[row0 + xm];
      const r = height[row0 + xp];
      const bl = height[rowP + xm];
      const b = height[rowP + x];
      const br = height[rowP + xp];

      const gx = (tr + 2 * r + br) - (tl + 2 * l + bl);
      const gy = (bl + 2 * b + br) - (tl + 2 * t + tr);

      let nx = -gx * strength;
      let ny = gy * strength;
      let nz = 1.0;
      const invLen = 1.0 / Math.hypot(nx, ny, nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;

      const idx = (row0 + x) * 4;
      nData[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      nData[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      nData[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      nData[idx + 3] = 255;
    }
  }
  return nData;
}

// ---------- Generators from env-pbr.js (512x512) ----------

function genCutStoneAshlar() {
  const cData = new Uint8ClampedArray(TEX_SIZE * TEX_SIZE * 4);
  const rData = new Uint8ClampedArray(TEX_SIZE * TEX_SIZE * 4);
  const height = new Float32Array(TEX_SIZE * TEX_SIZE);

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

      const lum = clamp01(0.935 + blockTone + (nMacro - 0.5) * 0.08 + (nMicro - 0.5) * 0.05 - (1 - bevel) * 0.14 - pore * 0.35);
      const warm = (hash01(cIdx, rIdx, 503) - 0.5) * 0.025;
      const idx = (py * TEX_SIZE + px) * 4;
      writeRGB(cData, idx, lum + warm, lum, lum - warm * 0.8);

      const rough = clamp01(0.76 + (1 - bevel) * 0.20 + (0.5 - nMicro) * 0.12 + pore * 0.25);
      writeGray(rData, idx, rough);
    }
  }
  return {
    size: TEX_SIZE,
    albedo: cData,
    normal: buildNormalFromHeight(height, TEX_SIZE, 3.2),
    roughness: rData,
  };
}

function genBrickMasonry() {
  const cData = new Uint8ClampedArray(TEX_SIZE * TEX_SIZE * 4);
  const rData = new Uint8ClampedArray(TEX_SIZE * TEX_SIZE * 4);
  const height = new Float32Array(TEX_SIZE * TEX_SIZE);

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

      const brickLum = clamp01(0.90 + bTone + (nFine - 0.5) * 0.08);
      const mortarLum = clamp01(0.95 + (nFine - 0.5) * 0.04);
      const lum = brickMask * brickLum + (1 - brickMask) * mortarLum;
      const idx = (py * TEX_SIZE + px) * 4;
      writeRGB(cData, idx, lum, lum * 0.99, lum * 0.98);

      const rough = clamp01(0.78 + (1 - brickMask) * 0.18 + (0.5 - nFine) * 0.10);
      writeGray(rData, idx, rough);
    }
  }
  return {
    size: TEX_SIZE,
    albedo: cData,
    normal: buildNormalFromHeight(height, TEX_SIZE, 3.6),
    roughness: rData,
  };
}

function genTerracottaRoof() {
  const cData = new Uint8ClampedArray(TEX_SIZE * TEX_SIZE * 4);
  const rData = new Uint8ClampedArray(TEX_SIZE * TEX_SIZE * 4);
  const height = new Float32Array(TEX_SIZE * TEX_SIZE);

  const cols = 12;
  const rows = 8;
  const colW = TEX_SIZE / cols;
  const rowH = TEX_SIZE / rows;

  for (let py = 0; py < TEX_SIZE; py++) {
    const rIdx = Math.floor(py / rowH);
    const fy = (py - rIdx * rowH) / rowH;
    const overlapLip = smoothstep(0.0, 0.12, fy);
    const slope = 0.22 * (1.0 - fy);

    for (let px = 0; px < TEX_SIZE; px++) {
      const cIdx = Math.floor(px / colW);
      const fx = (px - cIdx * colW) / colW;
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
  return {
    size: TEX_SIZE,
    albedo: cData,
    normal: buildNormalFromHeight(height, TEX_SIZE, 4.4),
    roughness: rData,
  };
}

function genMarble() {
  const cData = new Uint8ClampedArray(TEX_SIZE * TEX_SIZE * 4);
  const rData = new Uint8ClampedArray(TEX_SIZE * TEX_SIZE * 4);
  const height = new Float32Array(TEX_SIZE * TEX_SIZE);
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
  return {
    size: TEX_SIZE,
    albedo: cData,
    normal: buildNormalFromHeight(height, TEX_SIZE, 1.4),
    roughness: rData,
  };
}

function genWoodTimber() {
  const cData = new Uint8ClampedArray(TEX_SIZE * TEX_SIZE * 4);
  const rData = new Uint8ClampedArray(TEX_SIZE * TEX_SIZE * 4);
  const height = new Float32Array(TEX_SIZE * TEX_SIZE);

  const planks = 8;
  const plankH = TEX_SIZE / planks;
  const tw = (2 * Math.PI) / TEX_SIZE;

  for (let py = 0; py < TEX_SIZE; py++) {
    const pIdx = Math.floor(py / plankH);
    const localY = py - pIdx * plankH;
    const seam = smoothstep(0.9, 3.2, Math.min(localY, plankH - localY));
    const plankTone = (hash01(pIdx, 7, 1409) - 0.5) * 0.085;
    const grainPhase = hash01(pIdx, 19, 1451) * 10.0;

    for (let px = 0; px < TEX_SIZE; px++) {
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
  return {
    size: TEX_SIZE,
    albedo: cData,
    normal: buildNormalFromHeight(height, TEX_SIZE, 3.0),
    roughness: rData,
  };
}

function genIznikTile() {
  const cData = new Uint8ClampedArray(TEX_SIZE * TEX_SIZE * 4);
  const rData = new Uint8ClampedArray(TEX_SIZE * TEX_SIZE * 4);
  const height = new Float32Array(TEX_SIZE * TEX_SIZE);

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
  return {
    size: TEX_SIZE,
    albedo: cData,
    normal: buildNormalFromHeight(height, TEX_SIZE, 2.4),
    roughness: rData,
  };
}

function genPlasterStucco() {
  const cData = new Uint8ClampedArray(TEX_SIZE * TEX_SIZE * 4);
  const rData = new Uint8ClampedArray(TEX_SIZE * TEX_SIZE * 4);
  const height = new Float32Array(TEX_SIZE * TEX_SIZE);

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
  return {
    size: TEX_SIZE,
    albedo: cData,
    normal: buildNormalFromHeight(height, TEX_SIZE, 1.8),
    roughness: rData,
  };
}

function genMeadowGround() {
  const cData = new Uint8ClampedArray(TEX_SIZE * TEX_SIZE * 4);
  const rData = new Uint8ClampedArray(TEX_SIZE * TEX_SIZE * 4);
  const height = new Float32Array(TEX_SIZE * TEX_SIZE);

  for (let py = 0; py < TEX_SIZE; py++) {
    for (let px = 0; px < TEX_SIZE; px++) {
      const macro = periodicFBM(px, py, 6, 3, 4111);
      const tuft = periodicFBM(px, py, 24, 3, 4217);
      const blade = periodicNoise(px, py, 96, 4327);
      const clover = smoothstep(0.68, 0.84, periodicNoise(px, py, 48, 4409));

      const soilMask = smoothstep(0.36, 0.22, macro) * 0.55;

      const h = clamp01(tuft * 0.48 + blade * 0.32 + macro * 0.20 - soilMask * 0.25);
      height[py * TEX_SIZE + px] = h;

      const dryMix = smoothstep(0.54, 0.78, macro);
      let r = 0.34 + dryMix * 0.12 + (tuft - 0.5) * 0.08 + (blade - 0.5) * 0.05;
      let g = 0.49 + dryMix * 0.03 + (tuft - 0.5) * 0.10 + (blade - 0.5) * 0.06;
      let b = 0.24 + dryMix * 0.02 + (tuft - 0.5) * 0.05;

      r = r * (1 - clover * 0.20) + 0.32 * (clover * 0.20);
      g = g * (1 - clover * 0.20) + 0.56 * (clover * 0.20);
      b = b * (1 - clover * 0.20) + 0.22 * (clover * 0.20);

      r = r * (1 - soilMask) + 0.44 * soilMask;
      g = g * (1 - soilMask) + 0.38 * soilMask;
      b = b * (1 - soilMask) + 0.26 * soilMask;

      const idx = (py * TEX_SIZE + px) * 4;
      writeRGB(cData, idx, clamp01(r), clamp01(g), clamp01(b));

      const rough = clamp01(0.84 + (1 - tuft) * 0.10 + soilMask * 0.06);
      writeGray(rData, idx, rough);
    }
  }
  return {
    size: TEX_SIZE,
    albedo: cData,
    normal: buildNormalFromHeight(height, TEX_SIZE, 2.8),
    roughness: rData,
  };
}

// ---------- Arnavut Kaldirimi Voronoi generator from tiles.js (1024x1024) ----------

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

function buildMultiScaleNormal(height, size, macroStrength, fineStrength) {
  const data = new Uint8ClampedArray(size * size * 4);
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

      const fgx =
        (height[rM1 + xp1] + 2 * height[r0 + xp1] + height[rP1 + xp1]) -
        (height[rM1 + xm1] + 2 * height[r0 + xm1] + height[rP1 + xm1]);
      const fgy =
        (height[rP1 + xm1] + 2 * height[rP1 + x] + height[rP1 + xp1]) -
        (height[rM1 + xm1] + 2 * height[rM1 + x] + height[rM1 + xp1]);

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
  return data;
}

function genArnavutKaldirimi() {
  const COBBLE_SIZE = 1024;
  const CELLS_X = 24;
  const CELLS_Y = 24;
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
    const rowStagger = (gy & 1) * 0.46 + (hash01(gy, 7, 13) - 0.5) * 0.14;
    for (let gx = 0; gx < CELLS_X; gx++) {
      const idx = gy * CELLS_X + gx;
      const uNorm = (gx + 0.5) / CELLS_X;
      const archWaveY = 0.24 * Math.sin(uNorm * Math.PI * 6.0);

      const jx = (hash01(gx, gy, 17) - 0.5) * 0.54;
      const jy = (hash01(gx, gy, 29) - 0.5) * 0.44;

      let sx = gx + 0.5 + rowStagger + jx;
      let sy = gy + 0.5 + archWaveY + jy;
      sx = ((sx % CELLS_X) + CELLS_X) % CELLS_X;
      sy = ((sy % CELLS_Y) + CELLS_Y) % CELLS_Y;

      siteX[idx] = sx;
      siteY[idx] = sy;

      const pick = hash01(gx, gy, 43);
      const lumVar = (hash01(gx, gy, 59) - 0.5) * 26;
      let r, g, b;
      if (pick < 0.30) {
        r = 92 + lumVar;
        g = 95 + lumVar;
        b = 101 + lumVar;
      } else if (pick < 0.66) {
        r = 124 + lumVar;
        g = 119 + lumVar;
        b = 110 + lumVar;
      } else if (pick < 0.82) {
        r = 128 + lumVar * 0.9;
        g = 109 + lumVar * 0.85;
        b = 100 + lumVar * 0.8;
      } else {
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
      siteCrownRough[idx] = 0.48 + 0.17 * hash01(gx, gy, 127);
      siteJointBias[idx] = (hash01(gx, gy, 149) - 0.5) * 0.7;
    }
  }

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

  const coarseTable = buildPeriodicFbmTable(256, 8, 3, 211);
  const detailTable = buildPeriodicFbmTable(512, 32, 3, 337);

  const sinWave = new Float32Array(COBBLE_SIZE);
  const cosWave = new Float32Array(COBBLE_SIZE);
  const tw = (2 * Math.PI) / COBBLE_SIZE;
  for (let i = 0; i < COBBLE_SIZE; i++) {
    sinWave[i] = Math.sin(i * tw * 4);
    cosWave[i] = Math.cos(i * tw * 4);
  }

  const height = new Float32Array(COBBLE_SIZE * COBBLE_SIZE);
  const cData = new Uint8ClampedArray(COBBLE_SIZE * COBBLE_SIZE * 4);
  const rData = new Uint8ClampedArray(COBBLE_SIZE * COBBLE_SIZE * 4);
  const aData = new Uint8ClampedArray(COBBLE_SIZE * COBBLE_SIZE * 4);

  const invTex = 1.0 / COBBLE_SIZE;
  const pxPerCell = COBBLE_SIZE / CELLS_X;
  const kRound = 0.14;

  const nDx = new Float32Array(9);
  const nDy = new Float32Array(9);

  for (let py = 0; py < COBBLE_SIZE; py++) {
    const cy256 = (py >> 2) & 255;
    const dy512 = (py >> 1) & 511;
    const row256 = cy256 << 8;
    const row256B = ((cy256 + 91) & 255) << 8;
    const row512 = dy512 << 9;
    const row512B = ((dy512 + 173) & 511) << 9;
    const rowOut = py * COBBLE_SIZE;
    const baseFy = py * invTex * CELLS_Y;
    const sinY = 0.085 * sinWave[py];

    for (let px = 0; px < COBBLE_SIZE; px++) {
      const cx256 = (px >> 2) & 255;
      const dx512 = (px >> 1) & 511;
      const coarseVal = coarseTable[row256 + cx256];
      const coarseVal2 = coarseTable[row256B + ((cx256 + 137) & 255)];
      const detailVal = detailTable[row512 + dx512];
      const fineSpeck = detailTable[row512B + ((dx512 + 241) & 511)];

      let fx = px * invTex * CELLS_X + sinY + (coarseVal - 0.5) * 0.17 + (detailVal - 0.5) * 0.055;
      let fy = baseFy + 0.085 * cosWave[px] + (coarseVal2 - 0.5) * 0.17 + (fineSpeck - 0.5) * 0.055;
      if (fx < 0) fx += CELLS_X;
      else if (fx >= CELLS_X) fx -= CELLS_X;
      if (fy < 0) fy += CELLS_Y;
      else if (fy >= CELLS_Y) fy -= CELLS_Y;

      const ix = fx | 0;
      const iy = fy | 0;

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

      const idx = rowOut + px;
      const p4 = idx * 4;

      if (inward > -0.9) {
        const stoneAlpha = inward >= 0.9 ? 1.0 : smoothstep(-0.9, 0.9, inward);
        const clampedInward = inward > 0 ? inward : 0;
        const bevel = clampedInward >= 7.2 ? 1.0 : smoothstep(0.0, 7.2, clampedInward);
        const dome = Math.max(0.0, 1.0 - 0.714 * bestD2);
        const tilt = -(siteTiltX[bestIdx] * bestDx + siteTiltY[bestIdx] * bestDy);

        const pit = fineSpeck > 0.76 ? smoothstep(0.76, 0.94, fineSpeck) * 0.08 : 0.0;
        const grainH = (detailVal - 0.5) * 0.065 + (fineSpeck - 0.5) * 0.03 - pit;

        const sH = clamp(
          (0.24 + 0.68 * bevel * (0.45 + 0.55 * dome)) * siteElev[bestIdx] + tilt + grainH,
          0.16,
          1.0
        );

        const wearLift = 0.92 + 0.13 * bevel * dome;
        const mineral = (detailVal - 0.5) * 18 + (fineSpeck - 0.5) * 12 - pit * 80;
        const sR = clamp(siteR[bestIdx] * wearLift + mineral, 52, 188);
        const sG = clamp(siteG[bestIdx] * wearLift + mineral * 0.98, 50, 182);
        const sB = clamp(siteB[bestIdx] * wearLift + mineral * 0.94, 46, 174);

        const crownR = siteCrownRough[bestIdx];
        const sRough = clamp(
          0.86 + (crownR - 0.86) * bevel * (0.55 + 0.45 * dome) + (fineSpeck - 0.5) * 0.06 + pit * 0.4,
          0.44,
          0.95
        );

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

  return {
    size: COBBLE_SIZE,
    albedo: cData,
    normal: buildMultiScaleNormal(height, COBBLE_SIZE, 2.35, 1.45),
    roughness: rData,
    ao: aData,
  };
}

// ---------- Main export runner ----------

const MATERIALS = [
  { name: 'arnavut_kaldirimi', gen: genArnavutKaldirimi },
  { name: 'cut_stone_ashlar',  gen: genCutStoneAshlar },
  { name: 'brick_masonry',     gen: genBrickMasonry },
  { name: 'terracotta_roof',   gen: genTerracottaRoof },
  { name: 'marble',            gen: genMarble },
  { name: 'wood_timber',       gen: genWoodTimber },
  { name: 'iznik_tile',        gen: genIznikTile },
  { name: 'plaster_stucco',    gen: genPlasterStucco },
  { name: 'ground_meadow',     gen: genMeadowGround },
];

fs.mkdirSync(OUT_DIR, { recursive: true });

let totalFiles = 0;
let totalBytes = 0;
const t0 = performance.now();

for (const mat of MATERIALS) {
  const mt0 = performance.now();
  const res = mat.gen();
  const maps = [
    ['albedo', res.albedo],
    ['normal', res.normal],
    ['roughness', res.roughness],
  ];
  if (res.ao) maps.push(['ao', res.ao]);

  for (const [suffix, data] of maps) {
    const outPath = path.join(OUT_DIR, `${mat.name}_${suffix}.png`);
    const bytes = writePNG(outPath, data, res.size, res.size);
    totalFiles++;
    totalBytes += bytes;
  }
  const dt = (performance.now() - mt0).toFixed(0);
  console.log(`[PBR] ${mat.name} (${res.size}x${res.size}, ${maps.length} maps) -> ${dt} ms`);
}

const totalSec = ((performance.now() - t0) / 1000).toFixed(2);
console.log(`Done: ${totalFiles} PNG files (${(totalBytes / 1024 / 1024).toFixed(2)} MB) written to ${OUT_DIR} in ${totalSec}s`);
