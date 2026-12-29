import * as THREE from 'three';

const DEFAULT_SUN_DIR = new THREE.Vector3(0.62, 0.47, 0.62).normalize();
const WORLD_UP = new THREE.Vector3(0, 1, 0);
const ALT_UP = new THREE.Vector3(0, 0, 1);

/**
 * Kamera mesafesine ve hedefine uyarlanan, texel-snapping destekli dinamik
 * DirectionalLight golge sistemi olusturur.
 *
 * @param {THREE.Scene} scene
 * @param {object} [options]
 * @param {THREE.Vector3} [options.sunDirection]  Hedef -> gunes yon vektoru (normalize)
 * @param {number} [options.mapSize=800]          Harita kenar uzunlugu (metre)
 * @param {number} [options.shadowMapSize=2048]   Shadow map cozunurlugu (2048 veya 4096)
 * @returns {{ sun: THREE.DirectionalLight, update: (camera: THREE.Camera, controls: any, sunDirection?: THREE.Vector3) => void, dispose: () => void, getFrustumRadius: () => number }}
 */
export function createDynamicShadows(scene, {
  sunDirection,
  mapSize = 800,
  shadowMapSize = 2048,
} = {}) {
  const sun = new THREE.DirectionalLight(0xfff3dc, 2.4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(shadowMapSize, shadowMapSize);
  sun.shadow.autoUpdate = true;
  sun.shadow.bias = -0.0003;
  sun.shadow.normalBias = 0.08;
  sun.shadow.radius = 2.5;

  const cam = sun.shadow.camera;
  const minRadius = Math.max(42, mapSize * 0.055);
  const maxRadius = Math.max(mapSize * 0.72, 200);
  let currentRadius = Math.min(maxRadius, mapSize * 0.5);

  const dir = new THREE.Vector3().copy(sunDirection || DEFAULT_SUN_DIR);
  if (dir.lengthSq() < 1e-6) dir.copy(DEFAULT_SUN_DIR);
  dir.normalize();

  // Baslangic konumu (harita merkezi)
  const initialCenter = new THREE.Vector3(mapSize * 0.5, 0, mapSize * 0.5);
  const initDepthHalf = Math.max(currentRadius * 1.5, 250);
  const initSunDist = initDepthHalf + 200;

  cam.left = -currentRadius;
  cam.right = currentRadius;
  cam.top = currentRadius;
  cam.bottom = -currentRadius;
  cam.near = 10;
  cam.far = initSunDist + initDepthHalf + 200;
  cam.updateProjectionMatrix();

  sun.target.position.copy(initialCenter);
  sun.position.copy(initialCenter).addScaledVector(dir, initSunDist);
  scene.add(sun, sun.target);

  // Kare basina tahsisat yapmamak icin calisma vektorleri
  const lightZ = new THREE.Vector3();
  const lightX = new THREE.Vector3();
  const lightY = new THREE.Vector3();
  const focus = new THREE.Vector3();
  const snappedCenter = new THREE.Vector3();

  function update(camera, controls, nextSunDirection) {
    if (nextSunDirection && nextSunDirection.lengthSq() > 1e-6) {
      dir.copy(nextSunDirection).normalize();
    }

    if (controls && controls.target) {
      focus.copy(controls.target);
    } else {
      focus.copy(initialCenter);
    }

    // Kamera mesafesine gore dinamik ortografik frustum yaricapi
    let dist = currentRadius / 0.85;
    if (camera && camera.position) {
      dist = camera.position.distanceTo(focus);
    }
    const radius = THREE.MathUtils.clamp(dist * 0.85, minRadius, maxRadius);
    currentRadius = radius;

    // Isik uzayi taban vektorleri (DirectionalLightShadow.lookAt ile uyumlu)
    lightZ.copy(dir);
    const up = Math.abs(lightZ.y) > 0.99 ? ALT_UP : WORLD_UP;
    lightX.crossVectors(up, lightZ).normalize();
    lightY.crossVectors(lightZ, lightX).normalize();

    // Light-space texel snapping: kamera kayarken golge kenarlarinin titresmesini onler
    const texelSize = (2 * radius) / shadowMapSize;
    const snapX = Math.floor(focus.dot(lightX) / texelSize + 0.5) * texelSize;
    const snapY = Math.floor(focus.dot(lightY) / texelSize + 0.5) * texelSize;
    const snapZ = focus.dot(lightZ);

    snappedCenter
      .set(0, 0, 0)
      .addScaledVector(lightX, snapX)
      .addScaledVector(lightY, snapY)
      .addScaledVector(lightZ, snapZ);

    const depthHalf = Math.max(radius * 1.5, 250);
    const sunDistance = depthHalf + 200;

    sun.target.position.copy(snappedCenter);
    sun.position.copy(snappedCenter).addScaledVector(lightZ, sunDistance);
    sun.target.updateMatrixWorld();

    // Frustum sinirlarini ve mesafeye uyarlanan bias degerlerini guncelle
    const needsProjUpdate =
      Math.abs(cam.right - radius) > 1e-3 ||
      Math.abs(cam.far - (sunDistance + depthHalf + 200)) > 1e-3;

    if (needsProjUpdate) {
      cam.left = -radius;
      cam.right = radius;
      cam.top = radius;
      cam.bottom = -radius;
      cam.near = 10;
      cam.far = sunDistance + depthHalf + 200;
      cam.updateProjectionMatrix();
    }

    // Yakinlastiginda dusuk normalBias (peter-panning yok), uzaklastiginda acne'yi onleyen bias.
    // Ust sinir dusuk tutulur: 0.42 m'ye varan normalBias ince duvarlarin/kulelerin golgesini siliyordu.
    const t = THREE.MathUtils.clamp((radius - minRadius) / (maxRadius - minRadius), 0, 1);
    sun.shadow.normalBias = THREE.MathUtils.clamp(texelSize * 0.9, 0.03, 0.22);
    sun.shadow.bias = THREE.MathUtils.lerp(-0.00016, -0.00032, t);
  }

  function dispose() {
    if (sun.shadow && sun.shadow.map) {
      sun.shadow.map.dispose();
    }
    scene.remove(sun, sun.target);
    sun.dispose();
  }

  return {
    sun,
    update,
    dispose,
    getFrustumRadius: () => currentRadius,
  };
}
