import * as THREE from 'three';

const VERTEX_SHADER = /* glsl */ `
  varying vec3 vWorldPos;

  void main() {
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vWorldPos = worldPos.xyz;
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform vec3 uSunDirection;
  uniform vec3 uSkyColor;
  uniform vec3 uHorizonColor;
  uniform vec3 uDeepColor;
  uniform vec3 uShallowColor;
  uniform vec3 uFogColor;
  uniform float uFogNear;
  uniform float uFogFar;
  uniform float uFogDensity;
  uniform float uFogType; // 0.0 = linear, 1.0 = exp2
  uniform vec2 uIslandOrigin;
  uniform vec2 uIslandSize;
  uniform vec2 uIslandCenter;
  uniform float uEdgeFadeStart;
  uniform float uEdgeFadeEnd;

  varying vec3 vWorldPos;

  // --- Procedural hash & value noise (no external textures) ---
  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }

  // 3-octave rotated FBM for organic ripples and shoreline foam
  float fbm3(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
    for (int i = 0; i < 3; i++) {
      v += a * vnoise(p);
      p = rot * p * 2.07 + vec2(13.7, 7.3);
      a *= 0.5;
    }
    return v;
  }

  // Sharp-crested directional Gerstner-like wave layer (returns vec3(dhdx, dhdz, height))
  vec3 waveLayer(vec2 p, vec2 dir, float wavelength, float amp, float speed, float time) {
    float k = 6.2831853 / wavelength;
    float phase = dot(dir, p) * k + time * speed * k;
    float s = sin(phase);
    float e = exp(s - 1.0);
    float deriv = amp * k * cos(phase) * e;
    return vec3(dir * deriv, amp * e);
  }

  // Multi-layered animated wave height + slope gradient with distance attenuation
  vec3 computeWaves(vec2 p, float time, float dist) {
    // Distance attenuation factors to eliminate far-field aliasing / moire
    float midFade = 1.0 - smoothstep(260.0, 1650.0, dist);
    float fineFade = 1.0 - smoothstep(75.0, 520.0, dist);
    float farDamp = 1.0 / (1.0 + dist * 0.00135);

    vec3 w = vec3(0.0);

    // Broad ocean swells (visible across wide isometric views)
    w += waveLayer(p, normalize(vec2( 0.86,  0.51)), 46.0, 0.34, 2.6, time);
    w += waveLayer(p, normalize(vec2(-0.62,  0.78)), 31.0, 0.25, 2.2, time);
    w += waveLayer(p, normalize(vec2( 0.28, -0.96)), 21.0, 0.18, 1.9, time);

    // Medium wind chop (attenuated at long distance)
    if (midFade > 0.001) {
      vec3 mid = vec3(0.0);
      mid += waveLayer(p, normalize(vec2(-0.93, -0.37)), 13.5, 0.11, 1.65, time);
      mid += waveLayer(p, normalize(vec2( 0.72, -0.69)),  8.4, 0.072, 1.45, time);
      mid += waveLayer(p, normalize(vec2(-0.41,  0.91)),  5.2, 0.045, 1.25, time);
      w += mid * midFade;
    }

    // Fine procedural FBM capillary ripples (close-up crispness, damped cleanly with distance)
    if (fineFade > 0.001) {
      vec2 rp1 = p * 0.30 + vec2(time * 0.34, time * 0.21);
      vec2 rp2 = p * 0.58 + vec2(-time * 0.27, time * 0.39);
      float eps = 0.22;
      float h0 = fbm3(rp1) * 0.6 + fbm3(rp2) * 0.4;
      float hx = fbm3(rp1 + vec2(eps, 0.0)) * 0.6 + fbm3(rp2 + vec2(eps, 0.0)) * 0.4;
      float hz = fbm3(rp1 + vec2(0.0, eps)) * 0.6 + fbm3(rp2 + vec2(0.0, eps)) * 0.4;
      vec2 rGrad = vec2(hx - h0, hz - h0) / eps;
      w.xy += rGrad * 0.13 * fineFade;
      w.z += h0 * 0.08 * fineFade;
    }

    w.xy *= farDamp;
    return w;
  }

  // Signed distance to the rectangular island [uIslandOrigin, uIslandOrigin + uIslandSize]
  float islandSDF(vec2 xz) {
    vec2 halfSize = uIslandSize * 0.5;
    vec2 p = xz - (uIslandOrigin + halfSize);
    vec2 q = abs(p) - halfSize;
    return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
  }

  void main() {
    vec3 toCam = cameraPosition - vWorldPos;
    float dist = length(toCam);
    vec3 V = toCam / max(dist, 0.0001);
    vec3 L = normalize(uSunDirection);

    float sunElev = clamp(L.y, 0.0, 1.0);
    float sunVis = smoothstep(-0.04, 0.08, L.y);

    // 1. Multi-layered animated wave normal
    vec3 waveData = computeWaves(vWorldPos.xz, uTime, dist);
    vec3 N = normalize(vec3(-waveData.x, 1.0, -waveData.y));

    // 2. Island coastal SDF -> shallow water & animated shoreline foam
    float shoreDist = islandSDF(vWorldPos.xz);
    float shallowMask = smoothstep(40.0, 0.0, shoreDist);

    // Subtle organic coastal contour perturbation + lapping wave foam
    float foamFade = 1.0 - smoothstep(420.0, 1350.0, dist);
    float foamMask = 0.0;
    if (shoreDist < 18.0 && shoreDist > -2.0 && foamFade > 0.001) {
      float nLow = fbm3(vWorldPos.xz * 0.095 + vec2(uTime * 0.07, -uTime * 0.05));
      float nHigh = fbm3(vWorldPos.xz * 0.38 - vec2(uTime * 0.14, uTime * 0.12));
      float dPerturbed = shoreDist + (nLow - 0.5) * 3.4;

      // Soft foam band right against the island edge
      float edgeBand = smoothstep(2.8, 0.0, dPerturbed) * (0.60 + 0.40 * nHigh);
      // Concentric lapping wave crests approaching the coast
      float lapPhase = sin(dPerturbed * 1.1 - uTime * 2.1 + nLow * 4.2);
      float shoreZone = smoothstep(12.5, 0.8, dPerturbed) * smoothstep(-0.8, 0.3, shoreDist);
      float laceCrest = shoreZone * smoothstep(0.32, 0.82, lapPhase * 0.45 + nHigh * 0.72) * 0.62;

      foamMask = clamp(max(edgeBand, laceCrest), 0.0, 0.86) * foamFade;
    }

    // 3. Sun color (warm golden at low angles, crisp daylight at higher elevation)
    vec3 sunCol = mix(vec3(1.0, 0.52, 0.24), vec3(1.0, 0.96, 0.88), smoothstep(0.05, 0.45, sunElev));

    // 4. Fresnel sky reflection
    vec3 R = reflect(-V, N);
    float reflY = clamp(max(R.y, 0.0), 0.0, 1.0);
    vec3 skyRefl = mix(uHorizonColor, uSkyColor, pow(reflY, 0.55));
    // Atmospheric solar scatter in reflected sky
    float rDotL = max(dot(R, L), 0.0);
    skyRefl += sunCol * pow(rDotL, 10.0) * 0.26 * sunVis;

    float NdotV = max(dot(N, V), 0.001);
    float fresnel = 0.02 + 0.98 * pow(1.0 - NdotV, 5.0);
    fresnel = clamp(fresnel * 0.90, 0.02, 0.94);

    // 5. Deep / shallow water body color + subtle subsurface crest scatter
    vec3 waterBody = mix(uDeepColor, uShallowColor, shallowMask * 0.85);
    float NdotL = max(dot(N, L), 0.0);
    float ambient = mix(0.28, 0.62, sunElev);
    waterBody *= (ambient + 0.58 * NdotL * sunVis);

    float sss = pow(max(dot(V, -L + N * 0.45), 0.0), 3.0) * clamp(waveData.z * 0.9 + 0.15, 0.0, 1.0) * sunVis;
    waterBody += vec3(0.03, 0.24, 0.28) * sss * (0.45 + 0.55 * shallowMask);

    vec3 color = mix(waterBody, skyRefl, fresnel);

    // 6. Blend shoreline foam (matte, lit by sky + sun)
    vec3 foamColor = mix(uHorizonColor * 0.75 + vec3(0.25), vec3(0.95, 0.98, 1.0), 0.65);
    foamColor *= (0.48 + 0.52 * sunVis);
    color = mix(color, foamColor, foamMask);

    // 7. Crisp sun glitter (dual-lobe specular)
    vec3 H = normalize(L + V);
    float NdotH = max(dot(N, H), 0.0);
    float glitterDamp = 1.0 - smoothstep(900.0, 3200.0, dist) * 0.65;
    float specTight = pow(NdotH, 340.0) * 3.6 * glitterDamp;
    float specBroad = pow(NdotH, 38.0) * 0.30;
    color += sunCol * (specTight + specBroad) * sunVis * (1.0 - foamMask * 0.85);

    // 8. Seamless horizon fog + smooth radial alpha dissolve into the Sky dome
    float fogFactor = (uFogType > 0.5)
      ? (1.0 - exp(-uFogDensity * uFogDensity * dist * dist))
      : smoothstep(uFogNear, uFogFar, dist);

    float radialDist = length(vWorldPos.xz - uIslandCenter);
    float edgeFade = smoothstep(uEdgeFadeStart, uEdgeFadeEnd, radialDist);
    float farHorizonFade = (uFogType > 0.5)
      ? smoothstep(0.65, 0.98, fogFactor)
      : smoothstep(uFogFar * 0.70, uFogFar * 1.02, dist);

    float colorFog = clamp(max(fogFactor, edgeFade), 0.0, 1.0);
    color = mix(color, uFogColor, colorFog);

    float alpha = 1.0 - clamp(max(edgeFade, farHorizonFade), 0.0, 1.0);
    alpha = alpha * alpha * (3.0 - 2.0 * alpha);
    if (alpha < 0.002) discard;

    gl_FragColor = vec4(color, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

function toColor(value, fallbackHex) {
  if (value instanceof THREE.Color) return value.clone();
  return new THREE.Color(value !== undefined && value !== null ? value : fallbackHex);
}

/**
 * Creates a procedural, texture-free GLSL animated water surface surrounding the city island.
 *
 * Island is expected at x = [0, width], z = [0, height], y = 0.
 * Water disc is centered at (width / 2, -0.35, height / 2) with radius max(width, height) * 5
 * (diameter = max(width, height) * 10) and dissolves smoothly into the Sky dome at the horizon.
 *
 * @param {THREE.Scene} scene
 * @param {object} [options]
 * @param {number} [options.width=800]
 * @param {number} [options.height=800]
 * @param {THREE.Vector3} [options.sunDirection]
 * @param {THREE.Color|number|string} [options.skyColor]
 * @param {THREE.Color|number|string} [options.horizonColor]
 * @param {THREE.Color|number|string} [options.fogColor]
 * @param {number} [options.fogNear]
 * @param {number} [options.fogFar]
 * @param {number} [options.fogDensity]
 * @returns {{ mesh: THREE.Mesh, update: (elapsedSec: number, sunDirection?: THREE.Vector3, camera?: THREE.Camera) => void, dispose: () => void }}
 */
export function createWater(scene, {
  width = 800,
  height = 800,
  sunDirection,
  skyColor,
  horizonColor,
  fogColor,
  fogNear,
  fogFar,
  fogDensity,
} = {}) {
  const maxSpan = Math.max(width, height);
  const discRadius = maxSpan * 5.0;

  const sunDir = sunDirection instanceof THREE.Vector3
    ? sunDirection.clone().normalize()
    : new THREE.Vector3(0.45, 0.5, 0.25).normalize();

  const hasExplicitFogColor = fogColor !== undefined && fogColor !== null;
  const hasExplicitLinearFog = fogNear !== undefined || fogFar !== undefined;
  const hasExplicitExpFog = fogDensity !== undefined;

  const sceneFog = scene && scene.fog ? scene.fog : null;
  const initialFogColor = hasExplicitFogColor
    ? toColor(fogColor, 0xc8ddf0)
    : (sceneFog && sceneFog.color ? sceneFog.color.clone() : toColor(horizonColor, 0xc8ddf0));

  let useExpFog = false;
  if (hasExplicitExpFog) {
    useExpFog = true;
  } else if (!hasExplicitLinearFog && sceneFog && sceneFog.isFogExp2) {
    useExpFog = true;
  }

  const resolvedFogNear = fogNear !== undefined
    ? fogNear
    : (sceneFog && sceneFog.isFog ? sceneFog.near : Math.max(900, maxSpan * 1.1));
  const resolvedFogFar = fogFar !== undefined
    ? fogFar
    : (sceneFog && sceneFog.isFog ? sceneFog.far : Math.max(2600, maxSpan * 3.4));
  const resolvedFogDensity = fogDensity !== undefined
    ? fogDensity
    : (sceneFog && sceneFog.isFogExp2 ? sceneFog.density : 0.00042);

  const uniforms = {
    uTime: { value: 0 },
    uSunDirection: { value: sunDir },
    uSkyColor: { value: toColor(skyColor, 0x3b7bc4) },
    uHorizonColor: { value: toColor(horizonColor, 0xb8d4ec) },
    uDeepColor: { value: new THREE.Color(0x05233a) },
    uShallowColor: { value: new THREE.Color(0x137c8b) },
    uFogColor: { value: initialFogColor },
    uFogNear: { value: resolvedFogNear },
    uFogFar: { value: resolvedFogFar },
    uFogDensity: { value: resolvedFogDensity },
    uFogType: { value: useExpFog ? 1.0 : 0.0 },
    uIslandOrigin: { value: new THREE.Vector2(0, 0) },
    uIslandSize: { value: new THREE.Vector2(width, height) },
    uIslandCenter: { value: new THREE.Vector2(width * 0.5, height * 0.5) },
    uEdgeFadeStart: { value: maxSpan * 1.85 },
    uEdgeFadeEnd: { value: maxSpan * 4.75 },
  };

  const geometry = new THREE.CircleGeometry(discRadius, 96);
  geometry.rotateX(-Math.PI / 2);

  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: VERTEX_SHADER,
    fragmentShader: FRAGMENT_SHADER,
    depthWrite: false,
    transparent: true,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'env-water';
  mesh.position.set(width * 0.5, -0.35, height * 0.5);
  mesh.receiveShadow = false;
  mesh.castShadow = false;

  if (scene) {
    scene.add(mesh);
  }

  function update(elapsedSec, nextSunDirection, _camera) {
    if (typeof elapsedSec === 'number' && Number.isFinite(elapsedSec)) {
      uniforms.uTime.value = elapsedSec;
    }
    if (nextSunDirection instanceof THREE.Vector3 && nextSunDirection.lengthSq() > 0) {
      uniforms.uSunDirection.value.copy(nextSunDirection).normalize();
    }
    // Keep water horizon fog synchronized with scene.fog if not explicitly locked
    const activeFog = scene && scene.fog ? scene.fog : null;
    if (activeFog) {
      if (!hasExplicitFogColor && activeFog.color) {
        uniforms.uFogColor.value.copy(activeFog.color);
      }
      if (!hasExplicitLinearFog && !hasExplicitExpFog) {
        if (activeFog.isFogExp2) {
          uniforms.uFogType.value = 1.0;
          uniforms.uFogDensity.value = activeFog.density;
        } else if (activeFog.isFog) {
          uniforms.uFogType.value = 0.0;
          uniforms.uFogNear.value = activeFog.near;
          uniforms.uFogFar.value = activeFog.far;
        }
      }
    }
  }

  function setColors(nextSkyColor, nextHorizonColor) {
    if (nextSkyColor !== undefined && nextSkyColor !== null) {
      uniforms.uSkyColor.value.copy(toColor(nextSkyColor, 0x3b7bc4));
    }
    if (nextHorizonColor !== undefined && nextHorizonColor !== null) {
      uniforms.uHorizonColor.value.copy(toColor(nextHorizonColor, 0xb8d4ec));
    }
  }

  function dispose() {
    if (mesh.parent) {
      mesh.parent.remove(mesh);
    }
    geometry.dispose();
    material.dispose();
  }

  return { mesh, update, setColors, dispose };
}
