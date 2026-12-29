import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { GRID, CATALOG, CATEGORIES } from './buildings.js';
import { createAtmosphere } from './env-sky.js';
import { createWater } from './env-water.js';
import { createDynamicShadows } from './env-shadows.js';
import { createPostProcessing } from './env-post.js';
import { createGroundMaterial, enrichTemplatePBR } from './env-pbr.js';
import { PROCEDURAL_BUILDERS, syncRoadNeighbors } from './tiles.js';

const CELL = GRID.cellSize, COLS = GRID.cols, ROWS = GRID.rows;
const SAVE_KEY = 'sehir-kurucu-v1';
const $ = (s) => document.querySelector(s);
const byId = Object.fromEntries(CATALOG.map(c => [c.id, c]));

// ---------- sahne ----------
const wrap = $('#canvas-wrap');
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
wrap.appendChild(renderer.domElement);

const W = COLS * CELL, H = ROWS * CELL;
const mapSize = Math.max(W, H);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(38, 1, 1, Math.max(20000, mapSize * 24));

const atmosphere = createAtmosphere(scene, renderer, { elevation: 34, azimuth: 132, mapSize, environmentIntensity: 0.24 });
const hemiLight = new THREE.HemisphereLight(0xdceeff, 0x6b6a55, 0.16);
scene.add(hemiLight);
const shadows = createDynamicShadows(scene, {
  sunDirection: atmosphere.sunDirection,
  mapSize,
  shadowMapSize: 4096,
});

// Zemin shader'ina gomulu anti-aliased izgara: fwidth tabanli cizgi kapsami sayesinde uzakta moire yapmadan
// kaybolur, her 8 hucrede (40 m) bir kalin "blok" cizgisi cizer. Ayri mesh olmadigi icin z-fighting yoktur
// ve golge/AO ile ayni yuzeyde kalir.
function injectGridIntoGroundMaterial(material) {
  const baseOnBeforeCompile = material.onBeforeCompile.bind(material);
  material.onBeforeCompile = (shader, rendererArg) => {
    baseOnBeforeCompile(shader, rendererArg);
    shader.uniforms.uGridCell = { value: CELL };
    shader.uniforms.uGridMajor = { value: 8.0 };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vGridWorldXZ;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGridWorldXZ = (modelMatrix * vec4(transformed, 1.0)).xz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec2 vGridWorldXZ;
        uniform float uGridCell;
        uniform float uGridMajor;`)
      .replace('#include <dithering_fragment>', `#include <dithering_fragment>
        {
          vec2 gCell = vGridWorldXZ / uGridCell;
          vec2 gMinorD = abs(fract(gCell - 0.5) - 0.5) / max(fwidth(gCell), vec2(1e-5));
          float minorLine = 1.0 - min(min(gMinorD.x, gMinorD.y), 1.0);
          vec2 gMajorCoord = gCell / uGridMajor;
          vec2 gMajorD = abs(fract(gMajorCoord - 0.5) - 0.5) / max(fwidth(gMajorCoord), vec2(1e-5));
          float majorLine = 1.0 - min(min(gMajorD.x, gMajorD.y), 1.0);
          float cellPx = 1.0 / max(max(fwidth(gCell.x), fwidth(gCell.y)), 1e-5);
          float densityFade = smoothstep(2.5, 9.0, cellPx);
          float gCover = max(minorLine, majorLine) * densityFade;
          vec3 gTint = mix(vec3(0.70, 0.82, 0.66), vec3(0.46, 0.60, 0.43), majorLine);
          gl_FragColor.rgb *= mix(vec3(1.0), gTint, gCover);
        }`);
  };
  material.customProgramCacheKey = () => 'env-pbr-ground-grid-v1';
}

// zemin: harita (0..W, 0..H) ; dunya merkezi (W/2, H/2) -> orijin degil, dogrudan x=[0,W]
const groundMaterial = createGroundMaterial(renderer, { width: W, height: H });
injectGridIntoGroundMaterial(groundMaterial);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(W, H), groundMaterial);
ground.rotation.x = -Math.PI / 2; ground.position.set(W / 2, 0, H / 2); ground.receiveShadow = true;
scene.add(ground);
const water = createWater(scene, {
  width: W,
  height: H,
  sunDirection: atmosphere.sunDirection,
  horizonColor: atmosphere.horizonColor,
});

const post = createPostProcessing(renderer, scene, camera, { enabled: true, ao: true, bloom: true });

const controls = new OrbitControls(camera, renderer.domElement);
controls.mouseButtons = { LEFT: null, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.ROTATE };
controls.enableDamping = true; controls.dampingFactor = 0.12;
controls.maxPolarAngle = Math.PI * 0.56; controls.minDistance = 4; controls.zoomToCursor = true; controls.zoomSpeed = 1.4; controls.screenSpacePanning = true; controls.panSpeed = 1.2; controls.maxDistance = Math.max(1200, W * 1.8);
function isoCamera() {
  controls.target.set(W / 2, 0, H / 2);
  camera.position.set(W / 2 + 280, 260, H / 2 + 280);
  controls.update();
}
function eyeLevelCamera() {
  let focus = hovered;
  if (!focus && placed.length > 0) {
    const structures = placed.filter(p => !byId[p.type]?.procedural);
    const pool = structures.length > 0 ? structures : placed;
    let bestDistSq = Infinity;
    for (const p of pool) {
      const dx = p.obj.position.x - controls.target.x;
      const dz = p.obj.position.z - controls.target.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        focus = p;
      }
    }
  }
  if (focus && focus.obj) {
    const box = new THREE.Box3().setFromObject(focus.obj);
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const span = Math.max(size.x, size.z, 24);
    const dist = Math.max(34, Math.min(135, span * 1.18));
    const eyeY = Math.max(2.4, Math.min(5.5, size.y * 0.16));
    const targetY = Math.max(3.0, Math.min(18, size.y * 0.42));
    const angle = Math.PI * 0.22;
    controls.target.set(center.x, targetY, center.z);
    camera.position.set(
      center.x + Math.cos(angle) * dist,
      eyeY,
      center.z + Math.sin(angle) * dist
    );
  } else {
    controls.target.set(W / 2, 10, H / 2);
    camera.position.set(W / 2 + 58, 3.2, H / 2 + 46);
  }
  controls.update();
}
isoCamera();

function resize() {
  const r = wrap.getBoundingClientRect();
  renderer.setSize(r.width, r.height);
  camera.aspect = r.width / r.height; camera.updateProjectionMatrix();
  post.setSize(r.width, r.height);
}
addEventListener('resize', resize); resize();

// ---------- model yukleme ----------
const templates = {};
const pbrStats = {};
const loader = new GLTFLoader();
function finalizeTemplate(def, root) {
  const hide = (def.hideNodes || []).map(p => new RegExp(p));
  const toRemove = [];
  root.traverse(o => { if (hide.some(r => r.test(o.name))) toRemove.push(o); });
  toRemove.forEach(o => o.parent && o.parent.remove(o));
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  const c = box.getCenter(new THREE.Vector3());
  const holder = new THREE.Group();
  root.position.set(-c.x, -box.min.y, -c.z); // XZ ortala, tabani y=0'a oturt
  holder.add(root);
  holder.scale.setScalar(def.scale ?? 1);
  if (!def.procedural) {
    pbrStats[def.id] = enrichTemplatePBR(holder, renderer, { scale: def.scale ?? 1 });
  }
  const castShadow = def.castShadow ?? true;
  holder.traverse(o => { if (o.isMesh) { o.castShadow = castShadow; o.receiveShadow = true; } });
  const size = box.getSize(new THREE.Vector3()).multiplyScalar(def.scale ?? 1);
  templates[def.id] = { holder, size };
}

function loadModel(def) {
  if (def.procedural) {
    const builder = PROCEDURAL_BUILDERS[def.procedural];
    if (!builder) return Promise.reject(new Error(`Bilinmeyen prosedurel sablon: ${def.procedural}`));
    finalizeTemplate(def, builder(def, renderer));
    return Promise.resolve();
  }
  return new Promise((res, rej) => loader.load('/' + def.glb, (g) => {
    finalizeTemplate(def, g.scene);
    res();
  }, undefined, rej));
}

// ---------- durum ----------
const placed = []; // {uid, type, x, z, rot, obj}
let uidCounter = 1;
let tool = 'place';      // place | move | delete
let selectedType = CATALOG[0].id;
let rot = 0;
let ghost = null;        // {obj, type}
let moving = null;       // tasinan bina (placed kaydi)
let cursorCell = null;   // {cx, cz} imlecin hucre koordinati (float -> hucre)
let hovered = null;
const ghostOk = new THREE.MeshBasicMaterial({ color: 0x33ff88, transparent: true, opacity: 0.55, depthWrite: false });
const ghostBad = new THREE.MeshBasicMaterial({ color: 0xff3b3b, transparent: true, opacity: 0.55, depthWrite: false });

const footprintMesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: 0x33ff88, transparent: true, opacity: 0.4, depthWrite: false }));
footprintMesh.rotation.x = -Math.PI / 2; footprintMesh.visible = false; footprintMesh.position.y = 0.12;
scene.add(footprintMesh);

function dims(type, r) {
  const f = byId[type].footprint;
  return (r % 2) ? { w: f.d, d: f.w } : { w: f.w, d: f.d };
}
const SEA_MARGIN = 40; // waterborne (denize konabilen) yapilar icin ada disina tasma payi (hucre)
function inBounds(type, x, z, w, d) {
  if (byId[type]?.waterborne) {
    return x >= -SEA_MARGIN && z >= -SEA_MARGIN && x + w <= COLS + SEA_MARGIN && z + d <= ROWS + SEA_MARGIN;
  }
  return x >= 0 && z >= 0 && x + w <= COLS && z + d <= ROWS;
}
function overlaps(x, z, w, d, ignore) {
  return placed.some(p => {
    if (p === ignore) return false;
    const q = dims(p.type, p.rot);
    return x < p.x + q.w && x + w > p.x && z < p.z + q.d && z + d > p.z;
  });
}
function isValid(type, x, z, r, ignore) {
  const { w, d } = dims(type, r);
  return inBounds(type, x, z, w, d) && !overlaps(x, z, w, d, ignore);
}
function originFor(type, r, pt) { // imlec hucresi -> sol ust kose
  const { w, d } = dims(type, r);
  return { x: Math.round(pt.x / CELL - w / 2), z: Math.round(pt.z / CELL - d / 2) };
}
function makeInstance(type, r, x, z) {
  const o = templates[type].holder.clone(true);
  const { w, d } = dims(type, r);
  o.rotation.y = -r * Math.PI / 2;
  o.position.set((x + w / 2) * CELL, 0, (z + d / 2) * CELL);
  return o;
}
function placeObj(obj, type, r, x, z) {
  const { w, d } = dims(type, r);
  obj.rotation.y = -r * Math.PI / 2;
  obj.position.set((x + w / 2) * CELL, 0, (z + d / 2) * CELL);
}

let deferRoadSync = false;
function addBuilding(type, x, z, r) {
  if (!byId[type] || !templates[type]) return null;
  const rec = { uid: uidCounter++, type, x, z, rot: r, obj: makeInstance(type, r, x, z) };
  rec.obj.userData.uid = rec.uid;
  scene.add(rec.obj); placed.push(rec);
  if (!deferRoadSync && type === 'arnavut_kaldirimi') syncRoadNeighbors(placed, moving);
  updateCount();
  return rec;
}
function removeBuilding(rec) {
  const wasRoad = rec.type === 'arnavut_kaldirimi';
  scene.remove(rec.obj);
  placed.splice(placed.indexOf(rec), 1);
  if (!deferRoadSync && wasRoad) syncRoadNeighbors(placed, moving);
  updateCount();
}

// ---------- hayalet / onizleme ----------
function clearGhost() {
  if (ghost) { scene.remove(ghost.obj); ghost = null; }
  footprintMesh.visible = false;
}
function ensureGhost(type) {
  if (ghost && ghost.type === type) return;
  clearGhost();
  const o = templates[type].holder.clone(true);
  o.traverse(m => {
    if (m.userData?.isRoadCurb) { m.visible = false; return; }
    if (m.isMesh) { m.material = ghostOk; m.castShadow = false; m.receiveShadow = false; }
  });
  scene.add(o); ghost = { obj: o, type };
}
function setStatus(txt, cls = '') { const s = $('#status'); s.textContent = txt; s.className = cls; }
function updateCount() { $('#count').textContent = `Yapı sayısı: ${placed.length}`; }

function activeType() { return moving ? moving.type : selectedType; }
function updatePreview() {
  hovered = null;
  const showGhost = cursorCell && (tool === 'place' || (tool === 'move' && moving));
  if (showGhost) {
    const type = activeType();
    ensureGhost(type);
    const r = moving ? rot : rot;
    const o = originFor(type, r, cursorCell);
    const ok = isValid(type, o.x, o.z, r, moving);
    const { w, d } = dims(type, r);
    placeObj(ghost.obj, type, r, o.x, o.z);
    ghost.obj.traverse(m => { if (m.isMesh) m.material = ok ? ghostOk : ghostBad; });
    footprintMesh.visible = true;
    footprintMesh.scale.set(w * CELL, d * CELL, 1);
    footprintMesh.position.set((o.x + w / 2) * CELL, 0.12, (o.z + d / 2) * CELL);
    footprintMesh.material.color.set(ok ? 0x33ff88 : 0xff3b3b);
    ghost.cell = o; ghost.ok = ok; ghost.rot = r;
    setStatus(ok ? `${byId[type].name} – yerleştirilebilir (${w}×${d})` : `${byId[type].name} – geçersiz konum (çakışma/sınır)`, ok ? 'ok' : 'bad');
    return;
  }
  clearGhost();
  if (cursorCell && (tool === 'delete' || tool === 'move')) {
    hovered = placed.find(p => { const q = dims(p.type, p.rot); const cx = cursorCell.x / CELL, cz = cursorCell.z / CELL;
      return cx >= p.x && cx < p.x + q.w && cz >= p.z && cz < p.z + q.d; }) || null;
    if (hovered) {
      const q = dims(hovered.type, hovered.rot);
      footprintMesh.visible = true;
      footprintMesh.scale.set(q.w * CELL, q.d * CELL, 1);
      footprintMesh.position.set((hovered.x + q.w / 2) * CELL, 0.12, (hovered.z + q.d / 2) * CELL);
      footprintMesh.material.color.set(tool === 'delete' ? 0xff3b3b : 0xffd23b);
      setStatus(`${byId[hovered.type].name} – ${tool === 'delete' ? 'silmek için tıkla' : 'taşımak için tıkla'}`);
      return;
    }
  }
  setStatus(tool === 'place' ? 'Hazır' : tool === 'move' ? 'Taşımak için bir yapı seç' : 'Silmek için bir yapı seç');
}

// ---------- girdi ----------
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
function pointerToGround(ev) {
  const r = renderer.domElement.getBoundingClientRect();
  ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  const p = new THREE.Vector3();
  return ray.ray.intersectPlane(plane, p) ? p : null;
}
function track(ev) { const p = pointerToGround(ev); cursorCell = p ? p : null; updatePreview(); }

function doClick() {
  if (!cursorCell) return;
  if (tool === 'place') {
    updatePreview();
    if (ghost && ghost.ok) { addBuilding(ghost.type, ghost.cell.x, ghost.cell.z, ghost.rot); updatePreview(); }
  } else if (tool === 'delete') {
    if (hovered) { removeBuilding(hovered); hovered = null; updatePreview(); }
  } else if (tool === 'move') {
    if (!moving) {
      if (hovered) {
        moving = hovered; rot = moving.rot; moving.obj.visible = false;
        if (moving.type === 'arnavut_kaldirimi') syncRoadNeighbors(placed, moving);
        updatePreview();
      }
    } else {
      updatePreview();
      if (ghost && ghost.ok) {
        const wasRoad = moving.type === 'arnavut_kaldirimi';
        moving.x = ghost.cell.x; moving.z = ghost.cell.z; moving.rot = ghost.rot;
        placeObj(moving.obj, moving.type, moving.rot, moving.x, moving.z);
        moving.obj.visible = true; moving = null;
        if (wasRoad) syncRoadNeighbors(placed);
        updatePreview();
      }
    }
  }
}
let downPos = null;
let isPainting = false;
let lastPaintCell = null;
function stopPainting() {
  isPainting = false;
  lastPaintCell = null;
  downPos = null;
}

function isPaintMode() { return tool === 'place' && Boolean(byId[selectedType]?.paintable); }
function isEraseMode() { return tool === 'delete'; }
function bresenhamCells(x0, z0, x1, z1) {
  const cells = [];
  let dx = Math.abs(x1 - x0), sx = x0 < x1 ? 1 : -1;
  let dz = Math.abs(z1 - z0), sz = z0 < z1 ? 1 : -1;
  let err = dx - dz;
  let x = x0, z = z0;
  while (true) {
    cells.push({ x, z });
    if (x === x1 && z === z1) break;
    const e2 = 2 * err;
    if (e2 > -dz) { err -= dz; x += sx; }
    if (e2 < dx) { err += dx; z += sz; }
  }
  return cells;
}
function paintTargetCell() {
  if (!cursorCell) return null;
  if (isPaintMode()) return originFor(selectedType, rot, cursorCell);
  return { x: Math.floor(cursorCell.x / CELL), z: Math.floor(cursorCell.z / CELL) };
}
function paintAtCell(x, z) {
  if (isPaintMode()) {
    if (isValid(selectedType, x, z, rot)) addBuilding(selectedType, x, z, rot);
  } else if (isEraseMode()) {
    const rec = placed.find(p => {
      const q = dims(p.type, p.rot);
      return x >= p.x && x < p.x + q.w && z >= p.z && z < p.z + q.d;
    });
    if (rec) removeBuilding(rec);
  }
}

function cancelAction() {
  stopPainting();
  if (moving) {
    const wasRoad = moving.type === 'arnavut_kaldirimi';
    moving.obj.visible = true; moving = null;
    if (wasRoad) syncRoadNeighbors(placed);
  }
  updatePreview();
}
function rotate() { rot = (rot + 1) % 4; updatePreview(); }

const dom = renderer.domElement;
dom.addEventListener('pointermove', (e) => {
  track(e);
  if (!isPainting) return;
  if ((e.buttons & 1) === 0 || (!isPaintMode() && !isEraseMode())) { stopPainting(); return; }
  const c = paintTargetCell();
  if (!c) return;
  if (!lastPaintCell) {
    paintAtCell(c.x, c.z);
    lastPaintCell = c;
    updatePreview();
  } else if (c.x !== lastPaintCell.x || c.z !== lastPaintCell.z) {
    for (const step of bresenhamCells(lastPaintCell.x, lastPaintCell.z, c.x, c.z)) {
      paintAtCell(step.x, step.z);
    }
    lastPaintCell = c;
    updatePreview();
  }
});
dom.addEventListener('pointerleave', () => { stopPainting(); cursorCell = null; updatePreview(); });
dom.addEventListener('pointercancel', stopPainting);
addEventListener('blur', stopPainting);
dom.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  downPos = [e.clientX, e.clientY];
  track(e);
  if (cursorCell && (isPaintMode() || isEraseMode())) {
    isPainting = true;
    const c = paintTargetCell();
    if (c) {
      paintAtCell(c.x, c.z);
      lastPaintCell = c;
      updatePreview();
    }
  }
});
dom.addEventListener('pointerup', (e) => {
  if (e.button !== 0) return;
  if (isPainting) {
    stopPainting();
    track(e);
    return;
  }
  if (downPos) { track(e); doClick(); downPos = null; }
});
dom.addEventListener('contextmenu', e => e.preventDefault());

// palet -> surukle & birak
const stage = $('#stage');
stage.addEventListener('dragover', (e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; track(e); });
stage.addEventListener('drop', (e) => {
  e.preventDefault();
  const id = e.dataTransfer.getData('text/plain');
  if (!byId[id]) return;
  selectType(id); setTool('place'); track(e); doClick();
});
stage.addEventListener('dragleave', (e) => { if (!stage.contains(e.relatedTarget)) { cursorCell = null; updatePreview(); } });

addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (k === 'r') rotate();
  else if (k === 'escape') cancelAction();
  else if (k === '1') setTool('place');
  else if (k === '2') setTool('move');
  else if (k === '3') setTool('delete');
  else if (k === 'delete' || k === 'backspace') { if (hovered) { removeBuilding(hovered); hovered = null; updatePreview(); } }
  else if (k.startsWith('arrow')) {
    e.preventDefault();
    const dir = new THREE.Vector3(); camera.getWorldDirection(dir); dir.y = 0; dir.normalize();
    const right = new THREE.Vector3().crossVectors(dir, new THREE.Vector3(0, 1, 0));
    const v = new THREE.Vector3();
    if (k === 'arrowup') v.add(dir); if (k === 'arrowdown') v.sub(dir);
    if (k === 'arrowright') v.add(right); if (k === 'arrowleft') v.sub(right);
    const step = Math.max(8, camera.position.distanceTo(controls.target) * 0.06);
    v.multiplyScalar(step); camera.position.add(v); controls.target.add(v);
  }
});

// ---------- palet / araclar ----------
function buildPalette() {
  const pal = $('#palette'); pal.innerHTML = '';
  const cats = [...new Set(CATALOG.map(c => c.category))];
  for (const cat of cats) {
    const h = document.createElement('h2'); h.textContent = (CATEGORIES[cat] && CATEGORIES[cat].name) || cat; h.dataset.cat = cat; pal.appendChild(h);
    for (const def of CATALOG.filter(c => c.category === cat)) {
      const el = document.createElement('div');
      el.className = 'card'; el.draggable = true; el.dataset.id = def.id; el.title = def.description || '';
      el.innerHTML = `<span class="ic">${def.icon}</span><div><div class="nm">${def.name}</div><div class="ft">${def.footprint.w}×${def.footprint.d} hücre</div></div>`;
      el.addEventListener('click', () => { selectType(def.id); setTool('place'); });
      el.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/plain', def.id); e.dataTransfer.effectAllowed = 'copy'; selectType(def.id); setTool('place'); });
      pal.appendChild(el);
    }
  }
}
function selectType(id) {
  stopPainting();
  selectedType = id;
  document.querySelectorAll('.card').forEach(c => c.classList.toggle('active', c.dataset.id === id));
  if (moving) cancelAction();
  updatePreview();
}
function setTool(t) {
  stopPainting();
  if (moving) cancelAction();
  tool = t;
  ['place', 'move', 'delete'].forEach(n => $('#t-' + n).classList.toggle('active', n === t));
  updatePreview();
}
['place', 'move', 'delete'].forEach(n => $('#t-' + n).addEventListener('click', () => setTool(n)));

// ---------- kaydet / yukle ----------
function serialize() {
  return { version: 1, grid: { cols: COLS, rows: ROWS, cellSize: CELL }, buildings: placed.map(p => ({ type: p.type, x: p.x, z: p.z, rot: p.rot })) };
}
function clearAll() {
  deferRoadSync = true;
  try { [...placed].forEach(removeBuilding); } finally { deferRoadSync = false; }
}
function deserialize(data) {
  if (!data || !Array.isArray(data.buildings)) throw new Error('Geçersiz şehir dosyası');
  clearAll();
  let skipped = 0;
  deferRoadSync = true;
  try {
    for (const b of data.buildings) {
      const r = ((b.rot | 0) % 4 + 4) % 4;
      if (byId[b.type] && isValid(b.type, b.x, b.z, r)) addBuilding(b.type, b.x, b.z, r); else skipped++;
    }
  } finally {
    deferRoadSync = false;
  }
  syncRoadNeighbors(placed);
  setStatus(`Şehir yüklendi (${placed.length} yapı${skipped ? `, ${skipped} atlandı` : ''})`);
}
$('#b-save').onclick = () => { localStorage.setItem(SAVE_KEY, JSON.stringify(serialize())); setStatus('Şehir kaydedildi (tarayıcı)'); };
$('#b-load').onclick = () => {
  const s = localStorage.getItem(SAVE_KEY);
  if (!s) return setStatus('Kayıtlı şehir yok', 'bad');
  try { deserialize(JSON.parse(s)); } catch (e) { setStatus(e.message, 'bad'); }
};
$('#b-export').onclick = () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(serialize(), null, 2)], { type: 'application/json' }));
  a.download = 'sehir.json'; a.click();
};
$('#b-import').onclick = () => $('#file').click();
$('#file').onchange = async (e) => {
  const f = e.target.files[0]; if (!f) return;
  try { deserialize(JSON.parse(await f.text())); } catch (err) { setStatus('JSON okunamadı: ' + err.message, 'bad'); }
  e.target.value = '';
};
$('#b-clear').onclick = () => { if (!placed.length || confirm('Tüm yapılar silinsin mi?')) { clearAll(); setStatus('Şehir temizlendi'); } };
$('#b-preset').onclick = async () => {
  if (placed.length && !confirm('Mevcut şehir örnek şehirle değiştirilsin mi?')) return;
  try { await loadDefaultCity(); } catch (e) { setStatus(e.message, 'bad'); }
};
$('#b-iso').onclick = isoCamera;
$('#b-eye').onclick = eyeLevelCamera;
const btnFx = $('#b-fx');
function setPostFxEnabled(v) {
  post.setEnabled(v);
  if (btnFx) btnFx.classList.toggle('active', post.isEnabled());
  setStatus(post.isEnabled() ? 'Sinematik FX açık (SSAO + Bloom)' : 'Sinematik FX kapalı');
}
if (btnFx) {
  btnFx.classList.toggle('active', post.isEnabled());
  btnFx.onclick = () => setPostFxEnabled(!post.isEnabled());
}

// ---------- Cycles benzeri isik on ayarlari ----------
// Işık dengesi: Preetham gokyuzunden uretilen PMREM IBL cok parlak oldugu icin ortam isigi
// (envIntensity + hemi) dusuk, dogrudan gunes isigi yuksek tutulur. Boylece golgeler belirgin
// okunur ve beyaz taslar guneste yikanip detay kaybetmez.
const LIGHTING_PRESETS = {
  day: {
    elevation: 34, azimuth: 132, envIntensity: 0.24, exposure: 0.96,
    sunColor: 0xfff5e4, sunIntensity: 4.6,
    hemiSky: 0xdceeff, hemiGround: 0x6b6a55, hemiIntensity: 0.16,
    waterSky: 0x3b7bc4, waterHorizon: 0xdcebf9,
  },
  golden: {
    elevation: 12, azimuth: 110, envIntensity: 0.30, exposure: 0.98,
    sunColor: 0xffb76b, sunIntensity: 4.6,
    hemiSky: 0xffd7b0, hemiGround: 0x5c4a38, hemiIntensity: 0.18,
    waterSky: 0x4b6a94, waterHorizon: 0xebb88c,
  },
  dusk: {
    elevation: 1.5, azimuth: 225, envIntensity: 0.32, exposure: 1.08,
    sunColor: 0xff8c4a, sunIntensity: 1.4,
    hemiSky: 0x48628a, hemiGround: 0x1e2533, hemiIntensity: 0.20,
    waterSky: 0x14223b, waterHorizon: 0x2a3b58,
  },
};
let lightingPreset = 'day';
function setLightingPreset(name) {
  const p = LIGHTING_PRESETS[name];
  if (!p) return;
  lightingPreset = name;
  atmosphere.updateSun(p.elevation, p.azimuth, p.envIntensity);
  renderer.toneMappingExposure = p.exposure;
  shadows.sun.color.setHex(p.sunColor);
  shadows.sun.intensity = p.sunIntensity;
  hemiLight.color.setHex(p.hemiSky);
  hemiLight.groundColor.setHex(p.hemiGround);
  hemiLight.intensity = p.hemiIntensity;
  if (typeof water.setColors === 'function') {
    water.setColors(p.waterSky, p.waterHorizon);
  }
  ['day', 'golden', 'dusk'].forEach(k => $('#l-' + k)?.classList.toggle('active', k === name));
}
function getLightingPreset() { return lightingPreset; }
['day', 'golden', 'dusk'].forEach(k => $('#l-' + k)?.addEventListener('click', () => setLightingPreset(k)));
setLightingPreset('day');

// ---------- baslat ----------
async function loadDefaultCity() {
  const res = await fetch('/sehir-baslangic.json', { cache: 'no-store' });
  if (!res.ok) throw new Error('Örnek şehir dosyası bulunamadı');
  deserialize(await res.json());
}
buildPalette();
selectType(selectedType);
updateCount();
Promise.all(CATALOG.map(loadModel)).then(async () => {
  $('#loading').remove();
  const s = localStorage.getItem(SAVE_KEY);
  if (s) { try { deserialize(JSON.parse(s)); } catch {} }
  else { try { await loadDefaultCity(); } catch {} }
  updatePreview();
}).catch(e => { $('#loading').textContent = 'Model yüklenemedi: ' + e; });

const startTime = performance.now();
renderer.setAnimationLoop(() => {
  const elapsedSec = (performance.now() - startTime) * 0.001;
  controls.update();
  if (camera.position.y < 1.8) camera.position.y = 1.8;
  water.update(elapsedSec, atmosphere.sunDirection, camera);
  shadows.update(camera, controls, atmosphere.sunDirection);
  post.render();
});

// test/hata ayiklama icin
window.__city = {
  placed, addBuilding, removeBuilding, isValid, serialize, deserialize,
  syncRoadNeighbors: () => syncRoadNeighbors(placed, moving),
  camera, controls, scene, renderer, THREE, templates,
  atmosphere, water, shadows, ground, post,
  isoCamera, eyeLevelCamera, setPostFxEnabled,
  setLightingPreset, getLightingPreset, pbrStats,
};
