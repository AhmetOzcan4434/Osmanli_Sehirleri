import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';

const COLOR_DUSK_HORIZON = new THREE.Color(0x1c2c47);
const COLOR_GOLDEN_HORIZON = new THREE.Color(0xebb88c);
const COLOR_DAY_HORIZON = new THREE.Color(0xe6f1fc);

const COLOR_DUSK_BOUNCE = new THREE.Color(0x1f2838);
const COLOR_GOLDEN_BOUNCE = new THREE.Color(0x6d5440);
const COLOR_DAY_BOUNCE = new THREE.Color(0x5b6c6a);

/**
 * Computes physical Preetham sky parameters, horizon fog color, and ground
 * bounce color for a given solar elevation (degrees).
 */
function sampleAtmosphereParams(elevationDeg, outHorizonColor, outBounceColor) {
  const clamped = THREE.MathUtils.clamp(elevationDeg, -5, 90);

  // Smooth blend factors:
  // tGolden: 0 at dusk (<= 0 deg) -> 1 at golden hour (~12 deg)
  // tDay:    0 at golden hour (~10 deg) -> 1 in clear daylight (>= 28 deg)
  const tGolden = THREE.MathUtils.smoothstep(clamped, -2, 12);
  const tDay = THREE.MathUtils.smoothstep(clamped, 10, 28);

  const rayleigh = THREE.MathUtils.lerp(
    THREE.MathUtils.lerp(3.1, 2.0, tGolden),
    1.15,
    tDay
  );
  const mieCoefficient = THREE.MathUtils.lerp(
    THREE.MathUtils.lerp(0.0085, 0.0055, tGolden),
    0.0032,
    tDay
  );
  const mieDirectionalG = THREE.MathUtils.lerp(0.82, 0.80, tDay);
  const absorptionScale = THREE.MathUtils.lerp(
    THREE.MathUtils.lerp(1.85, 1.18, tGolden),
    1.0,
    tDay
  );
  const cloudDensity = THREE.MathUtils.lerp(0.38, 0.44, tDay);
  const showSunDisc = clamped > 1.0 ? 1 : 0;

  outHorizonColor.copy(COLOR_DUSK_HORIZON)
    .lerp(COLOR_GOLDEN_HORIZON, tGolden)
    .lerp(COLOR_DAY_HORIZON, tDay);

  outBounceColor.copy(COLOR_DUSK_BOUNCE)
    .lerp(COLOR_GOLDEN_BOUNCE, tGolden)
    .lerp(COLOR_DAY_BOUNCE, tDay);

  return {
    rayleigh,
    mieCoefficient,
    mieDirectionalG,
    absorptionScale,
    cloudDensity,
    showSunDisc,
  };
}

/**
 * Creates a procedural Preetham Sky dome, real-time PMREM IBL environment map
 * (`scene.environment`), atmospheric horizon fog (`scene.fog`), and configures
 * renderer tone mapping / color space for Three.js r188+.
 *
 * @param {THREE.Scene} scene
 * @param {THREE.WebGLRenderer} renderer
 * @param {{ elevation?: number, azimuth?: number, mapSize?: number }} [options]
 * @returns {{
 *   sky: Sky,
 *   sunDirection: THREE.Vector3,
 *   horizonColor: THREE.Color,
 *   updateSun: (elevationDeg: number, azimuthDeg: number) => void,
 *   dispose: () => void
 * }}
 */
export function createAtmosphere(
  scene,
  renderer,
  { elevation = 28, azimuth = 135, mapSize = 800, environmentIntensity = 0.55 } = {}
) {
  // 1. Renderer color management & Cycles-native AgX tone mapping
  renderer.toneMapping = THREE.AgXToneMapping;
  renderer.toneMappingExposure = 1.02;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  // 2. Visible atmospheric Sky dome (replaces flat scene.background)
  scene.background = null;

  const sky = new Sky();
  sky.scale.setScalar(Math.max(4500, mapSize * 12));
  sky.frustumCulled = false;

  const skyU = sky.material.uniforms;
  skyU.cloudScale.value = 0.00024;
  skyU.cloudSpeed.value = 0.00002;
  skyU.cloudCoverage.value = 0.38;
  skyU.cloudElevation.value = 0.5;
  skyU.sunSize.value = 1.1;
  scene.add(sky);

  // 3. Procedural HDRI IBL environment via PMREMGenerator
  const pmremGenerator = new THREE.PMREMGenerator(renderer);
  pmremGenerator.compileCubemapShader();

  const envScene = new THREE.Scene();
  const envSky = new Sky();
  envSky.scale.setScalar(500);
  const envSkyU = envSky.material.uniforms;
  envSkyU.showSunDisc.value = 0; // avoid specular fireflies in cubemap IBL
  envSkyU.cloudScale.value = skyU.cloudScale.value;
  envSkyU.cloudSpeed.value = 0;
  envSkyU.cloudCoverage.value = skyU.cloudCoverage.value;
  envSkyU.cloudElevation.value = skyU.cloudElevation.value;
  envScene.add(envSky);

  // Lower-hemisphere ground/sea bounce so PBR surfaces receive realistic upward fill
  const groundBounceGeo = new THREE.SphereGeometry(
    240,
    24,
    12,
    0,
    Math.PI * 2,
    Math.PI * 0.5,
    Math.PI * 0.5
  );
  const groundBounceMat = new THREE.MeshBasicMaterial({
    color: COLOR_DAY_BOUNCE.clone(),
    side: THREE.BackSide,
  });
  const groundBounceMesh = new THREE.Mesh(groundBounceGeo, groundBounceMat);
  envScene.add(groundBounceMesh);

  // 4. Shared mutable outputs & atmospheric fog
  const sunDirection = new THREE.Vector3();
  const horizonColor = COLOR_DAY_HORIZON.clone();
  const bounceColor = COLOR_DAY_BOUNCE.clone();

  const fogNear = Math.max(550, mapSize * 0.85);
  const fogFar = Math.max(2400, mapSize * 3.2);
  scene.fog = new THREE.Fog(horizonColor.clone(), fogNear, fogFar);
  scene.environmentIntensity = environmentIntensity;

  let envRenderTarget = null;
  let disposed = false;

  function updateSun(elevationDeg = elevation, azimuthDeg = azimuth, nextEnvIntensity) {
    if (disposed) return;
    if (typeof nextEnvIntensity === 'number' && Number.isFinite(nextEnvIntensity)) {
      scene.environmentIntensity = nextEnvIntensity;
    }

    const phi = THREE.MathUtils.degToRad(90 - elevationDeg);
    const theta = THREE.MathUtils.degToRad(azimuthDeg);
    sunDirection.setFromSphericalCoords(1, phi, theta).normalize();

    const params = sampleAtmosphereParams(elevationDeg, horizonColor, bounceColor);

    // Update visible Sky uniforms (r188 API; no deprecated turbidity)
    skyU.rayleigh.value = params.rayleigh;
    skyU.mieCoefficient.value = params.mieCoefficient;
    skyU.mieDirectionalG.value = params.mieDirectionalG;
    skyU.absorptionScale.value = params.absorptionScale;
    skyU.cloudDensity.value = params.cloudDensity;
    skyU.showSunDisc.value = params.showSunDisc;
    skyU.sunPosition.value.copy(sunDirection);

    // Update IBL Sky & bounce hemisphere
    envSkyU.rayleigh.value = params.rayleigh;
    envSkyU.mieCoefficient.value = params.mieCoefficient;
    envSkyU.mieDirectionalG.value = params.mieDirectionalG;
    envSkyU.absorptionScale.value = params.absorptionScale;
    envSkyU.cloudDensity.value = params.cloudDensity;
    envSkyU.sunPosition.value.copy(sunDirection);
    groundBounceMat.color.copy(bounceColor);

    // Update atmospheric horizon fog
    if (scene.fog) {
      scene.fog.color.copy(horizonColor);
    } else {
      scene.fog = new THREE.Fog(horizonColor.clone(), fogNear, fogFar);
    }

    // Regenerate PMREM environment map and dispose previous renderTarget
    const nextEnvRT = pmremGenerator.fromScene(envScene, 0.025, 0.5, 800);
    if (envRenderTarget) {
      envRenderTarget.dispose();
    }
    envRenderTarget = nextEnvRT;
    scene.environment = envRenderTarget.texture;
  }

  function dispose() {
    if (disposed) return;
    disposed = true;

    scene.remove(sky);
    if (envRenderTarget && scene.environment === envRenderTarget.texture) {
      scene.environment = null;
    }

    if (envRenderTarget) {
      envRenderTarget.dispose();
      envRenderTarget = null;
    }

    pmremGenerator.dispose();
    sky.dispose();
    envSky.dispose();
    groundBounceGeo.dispose();
    groundBounceMat.dispose();
  }

  // Initial atmosphere bake
  updateSun(elevation, azimuth);

  return {
    sky,
    sunDirection,
    horizonColor,
    updateSun,
    dispose,
  };
}
