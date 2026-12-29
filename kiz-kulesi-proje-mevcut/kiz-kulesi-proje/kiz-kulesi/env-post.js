import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

const FULLSCREEN_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SSAO_FRAGMENT_SHADER = /* glsl */ `
  uniform sampler2D tDepth;
  uniform mat4 uInvProjection;
  uniform vec2 uProjScale;
  uniform vec2 uInvResolution;
  uniform float uRadius;
  uniform float uBias;
  uniform float uIntensity;
  uniform float uMaxOcclusion;

  varying vec2 vUv;

  vec3 getViewPos(vec2 uv, float depth) {
    vec4 clip = vec4(uv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
    vec4 view = uInvProjection * clip;
    return view.xyz / view.w;
  }

  // Edge-aware normal reconstruction from 4-neighbor depth samples (avoids silhouette halos)
  vec3 reconstructNormal(vec2 uv, vec3 P) {
    vec2 px = uInvResolution;
    float dL = texture2D(tDepth, uv - vec2(px.x, 0.0)).r;
    float dR = texture2D(tDepth, uv + vec2(px.x, 0.0)).r;
    float dD = texture2D(tDepth, uv - vec2(0.0, px.y)).r;
    float dU = texture2D(tDepth, uv + vec2(0.0, px.y)).r;

    vec3 pL = getViewPos(uv - vec2(px.x, 0.0), dL);
    vec3 pR = getViewPos(uv + vec2(px.x, 0.0), dR);
    vec3 pD = getViewPos(uv - vec2(0.0, px.y), dD);
    vec3 pU = getViewPos(uv + vec2(0.0, px.y), dU);

    vec3 dPdx = (abs(pR.z - P.z) < abs(pL.z - P.z)) ? (pR - P) : (P - pL);
    vec3 dPdy = (abs(pU.z - P.z) < abs(pD.z - P.z)) ? (pU - P) : (P - pD);

    vec3 n = cross(dPdx, dPdy);
    float len = length(n);
    return len > 1e-6 ? (n / len) : vec3(0.0, 0.0, 1.0);
  }

  // Interleaved Gradient Noise (Jimenez 2014) for flicker-free per-pixel spiral rotation
  float interleavedGradientNoise(vec2 fragCoord) {
    vec3 magic = vec3(0.06711056, 0.00583715, 52.9829189);
    return fract(magic.z * fract(dot(fragCoord, magic.xy)));
  }

  void main() {
    float centerDepth = texture2D(tDepth, vUv).r;
    if (centerDepth >= 0.9999) {
      gl_FragColor = vec4(1.0, 1.0, 1.0, 1.0);
      return;
    }

    vec3 P = getViewPos(vUv, centerDepth);
    float dist = max(-P.z, 0.001);

    // Smoothly attenuate AO at long horizon distances to avoid far-field noise/darkening
    float distFade = 1.0 - smoothstep(460.0, 1150.0, dist);
    if (distFade <= 0.001) {
      gl_FragColor = vec4(1.0, 1.0, 1.0, 1.0);
      return;
    }

    vec3 N = reconstructNormal(vUv, P);

    // Project 1:1 meter architectural radius into UV space
    vec2 uvRadius = (uRadius / dist) * uProjScale;
    float maxUv = 0.085;
    float scaleCap = min(1.0, maxUv / max(uvRadius.y, 1e-5));
    uvRadius *= scaleCap;
    uvRadius = max(uvRadius, uInvResolution * 1.5);

    float rotAngle = interleavedGradientNoise(gl_FragCoord.xy) * 6.2831853;
    float angleBias = uBias + 0.00018 * dist;
    float occSum = 0.0;
    float weightSum = 0.0;

    const int SAMPLES = 16;
    for (int i = 0; i < SAMPLES; i++) {
      float fi = float(i);
      float frac = (fi + 0.5) / float(SAMPLES);
      float r = sqrt(frac);
      float theta = fi * 2.39996323 + rotAngle;
      vec2 sampleUv = vUv + vec2(cos(theta), sin(theta)) * r * uvRadius;

      if (sampleUv.x < 0.001 || sampleUv.x > 0.999 || sampleUv.y < 0.001 || sampleUv.y > 0.999) {
        continue;
      }

      float sDepth = texture2D(tDepth, sampleUv).r;
      weightSum += 1.0;
      if (sDepth >= 0.9999) continue;

      vec3 S = getViewPos(sampleUv, sDepth);
      vec3 v = S - P;
      float d = length(v);
      if (d <= 0.001 || d >= uRadius) continue;

      float cosTheta = dot(N, v) / d;
      float rangeFalloff = smoothstep(uRadius, uRadius * 0.15, d);
      float contrib = max(0.0, cosTheta - angleBias) * rangeFalloff;
      occSum += contrib;
    }

    float occ = (weightSum > 0.0) ? (occSum / weightSum) : 0.0;
    float ao = 1.0 - clamp(occ * uIntensity * distFade, 0.0, uMaxOcclusion);
    gl_FragColor = vec4(ao, ao, ao, 1.0);
  }
`;

const BILATERAL_BLUR_FRAGMENT_SHADER = /* glsl */ `
  uniform sampler2D tAo;
  uniform sampler2D tDepth;
  uniform mat4 uInvProjection;
  uniform vec2 uDirection;
  uniform vec2 uInvResolution;

  varying vec2 vUv;

  float getLinearDepth(vec2 uv, float depth) {
    vec4 clip = vec4(uv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
    vec4 view = uInvProjection * clip;
    return -view.z / view.w;
  }

  void main() {
    float centerDepth = texture2D(tDepth, vUv).r;
    if (centerDepth >= 0.9999) {
      gl_FragColor = vec4(1.0);
      return;
    }

    float centerZ = getLinearDepth(vUv, centerDepth);
    float centerAo = texture2D(tAo, vUv).r;
    float zSigma = max(0.35, centerZ * 0.014);

    float totalAo = centerAo * 0.227027;
    float totalW = 0.227027;

    vec2 stepUv = uDirection * uInvResolution;

    float weights[4];
    weights[0] = 0.1945946;
    weights[1] = 0.1216216;
    weights[2] = 0.054054;
    weights[3] = 0.016216;

    for (int i = 1; i <= 4; i++) {
      float fi = float(i);
      float gw = weights[i - 1];

      vec2 uvPos = vUv + stepUv * fi;
      float dPos = texture2D(tDepth, uvPos).r;
      if (dPos < 0.9999) {
        float zPos = getLinearDepth(uvPos, dPos);
        float dw = exp(-abs(zPos - centerZ) / zSigma);
        float w = gw * dw;
        totalAo += texture2D(tAo, uvPos).r * w;
        totalW += w;
      }

      vec2 uvNeg = vUv - stepUv * fi;
      float dNeg = texture2D(tDepth, uvNeg).r;
      if (dNeg < 0.9999) {
        float zNeg = getLinearDepth(uvNeg, dNeg);
        float dw = exp(-abs(zNeg - centerZ) / zSigma);
        float w = gw * dw;
        totalAo += texture2D(tAo, uvNeg).r * w;
        totalW += w;
      }
    }

    float blurred = totalAo / max(totalW, 1e-5);
    gl_FragColor = vec4(blurred, blurred, blurred, 1.0);
  }
`;

const AO_COMPOSITE_FRAGMENT_SHADER = /* glsl */ `
  uniform sampler2D tDiffuse;
  uniform sampler2D tAo;

  varying vec2 vUv;

  void main() {
    vec4 base = texture2D(tDiffuse, vUv);
    float ao = texture2D(tAo, vUv).r;
    gl_FragColor = vec4(base.rgb * ao, base.a);
  }
`;

function isNonSolidMaterial(material) {
  if (!material) return true;
  if (Array.isArray(material)) {
    return material.every(m => !m || m.transparent || m.depthWrite === false);
  }
  return Boolean(material.transparent || material.depthWrite === false);
}

/**
 * Custom WebGL2 Screen-Space Ambient Occlusion pass calibrated for 1:1 meter
 * architectural scenes (Three.js r188 removed GTAOPass/SSAOPass from WebGL jsm).
 *
 * Renders an opaque-only depth pre-pass (skipping water, sky, ghosts, and lines),
 * computes horizon-based hemisphere occlusion with edge-aware normal reconstruction,
 * applies a separable bilateral depth blur, and multiplies onto the HDR color buffer.
 */
class ArchitecturalSSAOPass extends Pass {
  constructor(scene, camera, width, height, {
    radius = 2.6,
    bias = 0.08,
    intensity = 1.65,
    maxOcclusion = 0.52,
  } = {}) {
    super();

    this.scene = scene;
    this.camera = camera;
    this.needsSwap = true;

    const { aoW, aoH } = this._computeAoSize(width, height);

    this._depthTexture = new THREE.DepthTexture(aoW, aoH, THREE.UnsignedIntType);
    this._depthTexture.minFilter = THREE.NearestFilter;
    this._depthTexture.magFilter = THREE.NearestFilter;

    this._depthTarget = new THREE.WebGLRenderTarget(aoW, aoH, {
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      depthBuffer: true,
      stencilBuffer: false,
      depthTexture: this._depthTexture,
    });

    this._aoTarget1 = new THREE.WebGLRenderTarget(aoW, aoH, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
      stencilBuffer: false,
    });

    this._aoTarget2 = new THREE.WebGLRenderTarget(aoW, aoH, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
      stencilBuffer: false,
    });

    this._depthMaterial = new THREE.MeshBasicMaterial({
      colorWrite: false,
      depthWrite: true,
      depthTest: true,
    });

    this._invProjection = new THREE.Matrix4();
    this._projScale = new THREE.Vector2(1, 1);
    this._invResolution = new THREE.Vector2(1 / aoW, 1 / aoH);
    this._hiddenObjects = [];

    this._ssaoMaterial = new THREE.ShaderMaterial({
      uniforms: {
        tDepth: { value: this._depthTexture },
        uInvProjection: { value: this._invProjection },
        uProjScale: { value: this._projScale },
        uInvResolution: { value: this._invResolution },
        uRadius: { value: radius },
        uBias: { value: bias },
        uIntensity: { value: intensity },
        uMaxOcclusion: { value: maxOcclusion },
      },
      vertexShader: FULLSCREEN_VERTEX_SHADER,
      fragmentShader: SSAO_FRAGMENT_SHADER,
      depthTest: false,
      depthWrite: false,
    });

    this._blurMaterial = new THREE.ShaderMaterial({
      uniforms: {
        tAo: { value: null },
        tDepth: { value: this._depthTexture },
        uInvProjection: { value: this._invProjection },
        uDirection: { value: new THREE.Vector2(1, 0) },
        uInvResolution: { value: this._invResolution },
      },
      vertexShader: FULLSCREEN_VERTEX_SHADER,
      fragmentShader: BILATERAL_BLUR_FRAGMENT_SHADER,
      depthTest: false,
      depthWrite: false,
    });

    this._compositeMaterial = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: null },
        tAo: { value: this._aoTarget1.texture },
      },
      vertexShader: FULLSCREEN_VERTEX_SHADER,
      fragmentShader: AO_COMPOSITE_FRAGMENT_SHADER,
      depthTest: false,
      depthWrite: false,
    });

    this._fsQuad = new FullScreenQuad(this._ssaoMaterial);
  }

  _computeAoSize(width, height) {
    const w = Math.max(1, Math.floor(width));
    const h = Math.max(1, Math.floor(height));
    const maxDim = Math.max(w, h);
    const scale = maxDim > 1280 ? (1280 / maxDim) : 1.0;
    return {
      aoW: Math.max(1, Math.round(w * scale)),
      aoH: Math.max(1, Math.round(h * scale)),
    };
  }

  setSize(width, height) {
    const { aoW, aoH } = this._computeAoSize(width, height);
    this._depthTarget.setSize(aoW, aoH);
    this._aoTarget1.setSize(aoW, aoH);
    this._aoTarget2.setSize(aoW, aoH);
    this._invResolution.set(1 / aoW, 1 / aoH);
  }

  render(renderer, writeBuffer, readBuffer) {
    const prevTarget = renderer.getRenderTarget();
    const prevAutoClear = renderer.autoClear;
    const prevShadowAutoUpdate = renderer.shadowMap.autoUpdate;
    const prevOverride = this.scene.overrideMaterial;
    const prevBackground = this.scene.background;

    // 1. Opaque-only depth pre-pass (excludes Sky, transparent water, placement ghosts, grid lines)
    this._hiddenObjects.length = 0;
    this.scene.traverse((obj) => {
      if (!obj.visible) return;
      if (
        obj.isLine ||
        obj.isPoints ||
        obj.isSprite ||
        obj.isSky ||
        (obj.isMesh && isNonSolidMaterial(obj.material))
      ) {
        obj.visible = false;
        this._hiddenObjects.push(obj);
      }
    });

    try {
      renderer.autoClear = true;
      renderer.shadowMap.autoUpdate = false;
      this.scene.overrideMaterial = this._depthMaterial;
      this.scene.background = null;

      renderer.setRenderTarget(this._depthTarget);
      renderer.clear(false, true, false);
      renderer.render(this.scene, this.camera);
    } finally {
      for (let i = 0; i < this._hiddenObjects.length; i++) {
        this._hiddenObjects[i].visible = true;
      }
      this._hiddenObjects.length = 0;
      this.scene.overrideMaterial = prevOverride;
      this.scene.background = prevBackground;
      renderer.shadowMap.autoUpdate = prevShadowAutoUpdate;
    }

    // Update projection uniforms from current camera
    this._invProjection.copy(this.camera.projectionMatrixInverse);
    const p = this.camera.projectionMatrix.elements;
    this._projScale.set(p[0] * 0.5, p[5] * 0.5);

    // 2. Compute raw SSAO
    renderer.autoClear = false;
    this._fsQuad.material = this._ssaoMaterial;
    renderer.setRenderTarget(this._aoTarget1);
    this._fsQuad.render(renderer);

    // 3. Separable edge-preserving bilateral blur (H then V)
    this._fsQuad.material = this._blurMaterial;
    this._blurMaterial.uniforms.tAo.value = this._aoTarget1.texture;
    this._blurMaterial.uniforms.uDirection.value.set(1, 0);
    renderer.setRenderTarget(this._aoTarget2);
    this._fsQuad.render(renderer);

    this._blurMaterial.uniforms.tAo.value = this._aoTarget2.texture;
    this._blurMaterial.uniforms.uDirection.value.set(0, 1);
    renderer.setRenderTarget(this._aoTarget1);
    this._fsQuad.render(renderer);

    // 4. Composite AO onto the HDR color buffer
    this._compositeMaterial.uniforms.tDiffuse.value = readBuffer.texture;
    this._compositeMaterial.uniforms.tAo.value = this._aoTarget1.texture;
    this._fsQuad.material = this._compositeMaterial;

    if (this.renderToScreen) {
      renderer.setRenderTarget(null);
    } else {
      renderer.setRenderTarget(writeBuffer);
    }
    this._fsQuad.render(renderer);

    renderer.autoClear = prevAutoClear;
    renderer.setRenderTarget(prevTarget);
  }

  dispose() {
    this._depthTexture.dispose();
    this._depthTarget.dispose();
    this._aoTarget1.dispose();
    this._aoTarget2.dispose();
    this._depthMaterial.dispose();
    this._ssaoMaterial.dispose();
    this._blurMaterial.dispose();
    this._compositeMaterial.dispose();
    this._fsQuad.dispose();
  }
}

/**
 * Creates a cinematic WebGL2 post-processing pipeline for Three.js r188:
 *   RenderPass (MSAA HalfFloat HDR) -> ArchitecturalSSAOPass -> UnrealBloomPass -> OutputPass
 *
 * @param {THREE.WebGLRenderer} renderer
 * @param {THREE.Scene} scene
 * @param {THREE.Camera} camera
 * @param {{ enabled?: boolean, ao?: boolean, bloom?: boolean }} [options]
 * @returns {{
 *   composer: EffectComposer,
 *   renderPass: RenderPass,
 *   aoPass: ArchitecturalSSAOPass,
 *   bloomPass: UnrealBloomPass,
 *   outputPass: OutputPass,
 *   setSize: (w: number, h: number) => void,
 *   render: () => void,
 *   setEnabled: (v: boolean) => void,
 *   isEnabled: () => boolean,
 *   dispose: () => void
 * }}
 */
export function createPostProcessing(
  renderer,
  scene,
  camera,
  { enabled = true, ao = true, bloom = true } = {}
) {
  const size = renderer.getSize(new THREE.Vector2());
  const pixelRatio = renderer.getPixelRatio();
  const initW = Math.max(1, Math.floor(size.width * pixelRatio));
  const initH = Math.max(1, Math.floor(size.height * pixelRatio));

  // Hardware MSAA HDR render target for crisp architectural silhouettes
  const maxSamples = renderer.capabilities?.maxSamples || 0;
  const msaaTarget = new THREE.WebGLRenderTarget(initW, initH, {
    type: THREE.HalfFloatType,
    samples: Math.min(4, maxSamples),
  });

  const composer = new EffectComposer(renderer, msaaTarget);
  composer.setPixelRatio(pixelRatio);
  composer.setSize(Math.max(1, size.width), Math.max(1, size.height));

  const renderPass = new RenderPass(scene, camera);
  composer.addPass(renderPass);

  const aoPass = new ArchitecturalSSAOPass(scene, camera, initW, initH, {
    radius: 2.6,
    bias: 0.08,
    intensity: 1.65,
    maxOcclusion: 0.52,
  });
  aoPass.enabled = Boolean(ao);
  composer.addPass(aoPass);

  // Sadece gercek HDR parlamalarini (gunes isiltilari, emissive lambalar) yakalayan bloom.
  // 0.95 esigi guneste parlak beyaz tas yuzeylerini de yakalayip tum kareyi sütlü bir örtüyle kapliyordu.
  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(Math.max(1, size.width), Math.max(1, size.height)),
    0.12, // strength
    0.30, // radius
    4.0   // threshold (linear HDR)
  );
  bloomPass.enabled = Boolean(bloom);
  composer.addPass(bloomPass);

  const outputPass = new OutputPass();
  composer.addPass(outputPass);

  let isPostEnabled = Boolean(enabled);
  let disposed = false;

  function setSize(w, h) {
    if (disposed) return;
    const safeW = Math.max(1, Math.floor(w));
    const safeH = Math.max(1, Math.floor(h));
    composer.setPixelRatio(renderer.getPixelRatio());
    composer.setSize(safeW, safeH);
  }

  function render() {
    if (disposed) return;
    if (isPostEnabled) {
      composer.render();
    } else {
      renderer.render(scene, camera);
    }
  }

  function setEnabled(v) {
    isPostEnabled = Boolean(v);
  }

  function isEnabled() {
    return isPostEnabled;
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    aoPass.dispose();
    bloomPass.dispose();
    outputPass.dispose();
    renderPass.dispose();
    composer.dispose();
  }

  return {
    composer,
    renderPass,
    aoPass,
    bloomPass,
    outputPass,
    setSize,
    render,
    setEnabled,
    isEnabled,
    dispose,
  };
}
