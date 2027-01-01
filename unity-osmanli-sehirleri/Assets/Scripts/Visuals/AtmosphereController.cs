using UnityEngine;
using UnityEngine.Rendering;

namespace OsmanliSehirleri
{
    /// <summary>
    /// Controls atmospheric lighting presets (Day, GoldenHour, Dusk, Night),
    /// smooth transitions, optional continuous day-night cycle, fog, ambient
    /// trilight, skybox/camera background, NightLightingController, and Bosphorus water uniforms.
    /// </summary>
    public class AtmosphereController : MonoBehaviour
    {
        public enum LightingPreset
        {
            Day,
            GoldenHour,
            Dusk,
            Night
        }

        [System.Serializable]
        private struct PresetConfig
        {
            public float elevationDeg;
            public float azimuthDeg;
            public Color sunColor;
            public float sunIntensity;
            public Color ambientSky;
            public Color ambientEquator;
            public Color ambientGround;
            public Color fogColor;
            public float fogDensity;
            public Color skyTint;
            public Color waterSkyColor;
            public Color waterHorizonColor;
            public Color waterDeepColor;
            public Color waterShallowColor;
            public float nightFactor;
        }

        [Header("Scene References")]
        public Light directionalLight;
        public NightLightingController nightLighting;
        public Renderer waterRenderer;
        public Camera mainCamera;

        [Header("Transition & Day-Night Cycle")]
        [Tooltip("Duration in seconds to blend between lighting presets.")]
        public float transitionDuration = 1.25f;

        [Tooltip("When enabled, smoothly cycles through Day -> GoldenHour -> Dusk -> Night -> Day.")]
        public bool autoCycle = false;

        [Tooltip("Full day-night cycle duration in seconds when autoCycle is enabled.")]
        public float cycleDurationSeconds = 120f;

        public LightingPreset CurrentPreset { get; private set; } = LightingPreset.Day;

        private static readonly int PropSkyColor = Shader.PropertyToID("_SkyColor");
        private static readonly int PropHorizonColor = Shader.PropertyToID("_HorizonColor");
        private static readonly int PropDeepColor = Shader.PropertyToID("_DeepColor");
        private static readonly int PropShallowColor = Shader.PropertyToID("_ShallowColor");
        private static readonly int PropSunColor = Shader.PropertyToID("_SunColor");
        private static readonly int PropNightFactor = Shader.PropertyToID("_NightFactor");

        private static readonly int SkyboxTintId = Shader.PropertyToID("_SkyTint");
        private static readonly int SkyboxGroundId = Shader.PropertyToID("_GroundColor");
        private static readonly int SkyboxExposureId = Shader.PropertyToID("_Exposure");
        private static readonly int SkyboxAtmosphereId = Shader.PropertyToID("_AtmosphereThickness");

        private PresetConfig _current;
        private PresetConfig _from;
        private PresetConfig _target;
        private float _transitionTimer = 1f;
        private bool _isTransitioning;
        private float _cycleTime;
        private Material _runtimeWaterMat;

        private static readonly PresetConfig DayPreset = new PresetConfig
        {
            elevationDeg = 34f,
            azimuthDeg = 132f,
            sunColor = new Color(1.00f, 0.96f, 0.89f),
            sunIntensity = 1.85f,
            ambientSky = new Color(0.66f, 0.80f, 0.96f),
            ambientEquator = new Color(0.76f, 0.82f, 0.86f),
            ambientGround = new Color(0.36f, 0.35f, 0.28f),
            fogColor = new Color(0.84f, 0.91f, 0.97f),
            fogDensity = 0.00038f,
            skyTint = new Color(0.45f, 0.67f, 0.92f),
            waterSkyColor = new Color(0.23f, 0.48f, 0.77f),
            waterHorizonColor = new Color(0.86f, 0.92f, 0.98f),
            waterDeepColor = new Color(0.025f, 0.13f, 0.24f),
            waterShallowColor = new Color(0.07f, 0.42f, 0.45f),
            nightFactor = 0f
        };

        private static readonly PresetConfig GoldenHourPreset = new PresetConfig
        {
            elevationDeg = 12f,
            azimuthDeg = 110f,
            sunColor = new Color(1.00f, 0.72f, 0.42f),
            sunIntensity = 1.75f,
            ambientSky = new Color(0.78f, 0.64f, 0.56f),
            ambientEquator = new Color(0.92f, 0.70f, 0.50f),
            ambientGround = new Color(0.35f, 0.27f, 0.20f),
            fogColor = new Color(0.92f, 0.72f, 0.55f),
            fogDensity = 0.00055f,
            skyTint = new Color(0.76f, 0.55f, 0.44f),
            waterSkyColor = new Color(0.29f, 0.42f, 0.58f),
            waterHorizonColor = new Color(0.92f, 0.72f, 0.55f),
            waterDeepColor = new Color(0.03f, 0.11f, 0.20f),
            waterShallowColor = new Color(0.11f, 0.34f, 0.36f),
            nightFactor = 0.15f
        };

        private static readonly PresetConfig DuskPreset = new PresetConfig
        {
            elevationDeg = 3.5f,
            azimuthDeg = 225f,
            sunColor = new Color(0.98f, 0.53f, 0.29f),
            sunIntensity = 0.68f,
            ambientSky = new Color(0.22f, 0.31f, 0.48f),
            ambientEquator = new Color(0.38f, 0.34f, 0.44f),
            ambientGround = new Color(0.12f, 0.14f, 0.20f),
            fogColor = new Color(0.16f, 0.23f, 0.35f),
            fogDensity = 0.00072f,
            skyTint = new Color(0.18f, 0.26f, 0.42f),
            waterSkyColor = new Color(0.08f, 0.14f, 0.24f),
            waterHorizonColor = new Color(0.18f, 0.25f, 0.38f),
            waterDeepColor = new Color(0.015f, 0.055f, 0.12f),
            waterShallowColor = new Color(0.04f, 0.16f, 0.21f),
            nightFactor = 0.68f
        };

        private static readonly PresetConfig NightPreset = new PresetConfig
        {
            elevationDeg = 26f,
            azimuthDeg = 215f,
            sunColor = new Color(0.54f, 0.66f, 0.90f),
            sunIntensity = 0.28f,
            ambientSky = new Color(0.06f, 0.10f, 0.19f),
            ambientEquator = new Color(0.08f, 0.12f, 0.20f),
            ambientGround = new Color(0.04f, 0.05f, 0.08f),
            fogColor = new Color(0.04f, 0.07f, 0.14f),
            fogDensity = 0.00085f,
            skyTint = new Color(0.04f, 0.07f, 0.15f),
            waterSkyColor = new Color(0.03f, 0.06f, 0.14f),
            waterHorizonColor = new Color(0.06f, 0.10f, 0.19f),
            waterDeepColor = new Color(0.008f, 0.025f, 0.065f),
            waterShallowColor = new Color(0.02f, 0.07f, 0.11f),
            nightFactor = 1.0f
        };

        private void Awake()
        {
            ResolveReferences();
            _current = GetPresetConfig(CurrentPreset);
            _from = _current;
            _target = _current;
            ApplyAtmosphere(_current);
        }

        private void Start()
        {
            ResolveReferences();
            ApplyAtmosphere(_current);
        }

        private void Update()
        {
            if (autoCycle && cycleDurationSeconds > 0.1f)
            {
                _cycleTime = (_cycleTime + Time.deltaTime / cycleDurationSeconds) % 1f;
                PresetConfig cycled = EvaluateCycle(_cycleTime);
                _current = cycled;
                CurrentPreset = ClassifyPresetFromCycle(_cycleTime);
                ApplyAtmosphere(_current);
                return;
            }

            if (_isTransitioning)
            {
                float duration = Mathf.Max(0.05f, transitionDuration);
                _transitionTimer += Time.deltaTime / duration;
                float t = Mathf.SmoothStep(0f, 1f, Mathf.Clamp01(_transitionTimer));
                _current = LerpConfig(_from, _target, t);
                ApplyAtmosphere(_current);

                if (_transitionTimer >= 1f)
                {
                    _current = _target;
                    _isTransitioning = false;
                }
            }
        }

        public void SetPreset(LightingPreset preset)
        {
            autoCycle = false;
            CurrentPreset = preset;
            ResolveReferences();

            PresetConfig next = GetPresetConfig(preset);
            if (!Application.isPlaying || transitionDuration <= 0.01f)
            {
                _current = next;
                _from = next;
                _target = next;
                _isTransitioning = false;
                ApplyAtmosphere(_current);
            }
            else
            {
                _from = _current;
                _target = next;
                _transitionTimer = 0f;
                _isTransitioning = true;
            }
        }

        public void ToggleAutoCycle()
        {
            autoCycle = !autoCycle;
            if (autoCycle)
            {
                _isTransitioning = false;
                _cycleTime = CurrentPreset switch
                {
                    LightingPreset.Day => 0.0f,
                    LightingPreset.GoldenHour => 0.30f,
                    LightingPreset.Dusk => 0.50f,
                    LightingPreset.Night => 0.72f,
                    _ => 0.0f
                };
            }
        }

        private void ResolveReferences()
        {
            if (directionalLight == null)
            {
                directionalLight = RenderSettings.sun;
                if (directionalLight == null)
                {
                    Light[] lights = FindObjectsOfType<Light>();
                    for (int i = 0; i < lights.Length; i++)
                    {
                        if (lights[i].type == LightType.Directional)
                        {
                            directionalLight = lights[i];
                            break;
                        }
                    }
                }
            }

            if (nightLighting == null)
            {
                nightLighting = FindObjectOfType<NightLightingController>();
            }

            if (mainCamera == null)
            {
                mainCamera = Camera.main;
            }

            if (waterRenderer == null)
            {
                GameObject waterObj = GameObject.Find("Water");
                if (waterObj == null) waterObj = GameObject.Find("BosphorusWater");
                if (waterObj != null) waterRenderer = waterObj.GetComponent<Renderer>();
            }
        }

        private void ApplyAtmosphere(PresetConfig cfg)
        {
            // 1. Directional Sun / Moon light
            if (directionalLight != null)
            {
                directionalLight.transform.rotation = Quaternion.Euler(cfg.elevationDeg, cfg.azimuthDeg, 0f);
                directionalLight.color = cfg.sunColor;
                directionalLight.intensity = cfg.sunIntensity;
                RenderSettings.sun = directionalLight;
            }

            // 2. Trilight Ambient
            RenderSettings.ambientMode = AmbientMode.Trilight;
            RenderSettings.ambientSkyColor = cfg.ambientSky;
            RenderSettings.ambientEquatorColor = cfg.ambientEquator;
            RenderSettings.ambientGroundColor = cfg.ambientGround;

            // 3. Atmospheric Horizon Fog
            RenderSettings.fog = true;
            RenderSettings.fogMode = FogMode.ExponentialSquared;
            RenderSettings.fogColor = cfg.fogColor;
            RenderSettings.fogDensity = cfg.fogDensity;

            // 4. Skybox & Camera Background
            if (RenderSettings.skybox != null)
            {
                Material skyMat = RenderSettings.skybox;
                if (skyMat.HasProperty(SkyboxTintId)) skyMat.SetColor(SkyboxTintId, cfg.skyTint);
                if (skyMat.HasProperty(SkyboxGroundId)) skyMat.SetColor(SkyboxGroundId, cfg.ambientGround);
                if (skyMat.HasProperty(SkyboxExposureId))
                {
                    float exposure = Mathf.Lerp(1.15f, 0.25f, cfg.nightFactor);
                    skyMat.SetFloat(SkyboxExposureId, exposure);
                }
                if (skyMat.HasProperty(SkyboxAtmosphereId))
                {
                    float thickness = Mathf.Lerp(0.85f, 1.45f, Mathf.Sin(cfg.nightFactor * Mathf.PI));
                    skyMat.SetFloat(SkyboxAtmosphereId, thickness);
                }
            }

            if (mainCamera != null)
            {
                mainCamera.backgroundColor = cfg.fogColor;
            }

            // 5. Night lighting controller (emissive windows + minaret/landmark kandils)
            if (nightLighting != null)
            {
                nightLighting.SetNightFactor(cfg.nightFactor);
            }

            // 6. Bosphorus water shader uniforms
            UpdateWaterMaterial(cfg);
        }

        private void UpdateWaterMaterial(PresetConfig cfg)
        {
            if (waterRenderer == null) return;

            Material mat = Application.isPlaying
                ? (_runtimeWaterMat != null ? _runtimeWaterMat : (_runtimeWaterMat = waterRenderer.material))
                : waterRenderer.sharedMaterial;

            if (mat == null) return;

            if (mat.HasProperty(PropSkyColor)) mat.SetColor(PropSkyColor, cfg.waterSkyColor);
            if (mat.HasProperty(PropHorizonColor)) mat.SetColor(PropHorizonColor, cfg.waterHorizonColor);
            if (mat.HasProperty(PropDeepColor)) mat.SetColor(PropDeepColor, cfg.waterDeepColor);
            if (mat.HasProperty(PropShallowColor)) mat.SetColor(PropShallowColor, cfg.waterShallowColor);
            if (mat.HasProperty(PropSunColor)) mat.SetColor(PropSunColor, cfg.sunColor);
            if (mat.HasProperty(PropNightFactor)) mat.SetFloat(PropNightFactor, cfg.nightFactor);
        }

        private static PresetConfig GetPresetConfig(LightingPreset preset)
        {
            return preset switch
            {
                LightingPreset.Day => DayPreset,
                LightingPreset.GoldenHour => GoldenHourPreset,
                LightingPreset.Dusk => DuskPreset,
                LightingPreset.Night => NightPreset,
                _ => DayPreset
            };
        }

        private static PresetConfig EvaluateCycle(float t)
        {
            // 0.00..0.30 Day -> GoldenHour
            // 0.30..0.50 GoldenHour -> Dusk
            // 0.50..0.72 Dusk -> Night
            // 0.72..0.88 Night -> GoldenHour (Dawn)
            // 0.88..1.00 GoldenHour -> Day
            if (t < 0.30f)
                return LerpConfig(DayPreset, GoldenHourPreset, Mathf.SmoothStep(0f, 1f, t / 0.30f));
            if (t < 0.50f)
                return LerpConfig(GoldenHourPreset, DuskPreset, Mathf.SmoothStep(0f, 1f, (t - 0.30f) / 0.20f));
            if (t < 0.72f)
                return LerpConfig(DuskPreset, NightPreset, Mathf.SmoothStep(0f, 1f, (t - 0.50f) / 0.22f));
            if (t < 0.88f)
                return LerpConfig(NightPreset, GoldenHourPreset, Mathf.SmoothStep(0f, 1f, (t - 0.72f) / 0.16f));
            return LerpConfig(GoldenHourPreset, DayPreset, Mathf.SmoothStep(0f, 1f, (t - 0.88f) / 0.12f));
        }

        private static LightingPreset ClassifyPresetFromCycle(float t)
        {
            if (t < 0.20f || t >= 0.92f) return LightingPreset.Day;
            if (t < 0.42f || t >= 0.80f) return LightingPreset.GoldenHour;
            if (t < 0.60f) return LightingPreset.Dusk;
            return LightingPreset.Night;
        }

        private static PresetConfig LerpConfig(PresetConfig a, PresetConfig b, float t)
        {
            return new PresetConfig
            {
                elevationDeg = Mathf.Lerp(a.elevationDeg, b.elevationDeg, t),
                azimuthDeg = Mathf.LerpAngle(a.azimuthDeg, b.azimuthDeg, t),
                sunColor = Color.Lerp(a.sunColor, b.sunColor, t),
                sunIntensity = Mathf.Lerp(a.sunIntensity, b.sunIntensity, t),
                ambientSky = Color.Lerp(a.ambientSky, b.ambientSky, t),
                ambientEquator = Color.Lerp(a.ambientEquator, b.ambientEquator, t),
                ambientGround = Color.Lerp(a.ambientGround, b.ambientGround, t),
                fogColor = Color.Lerp(a.fogColor, b.fogColor, t),
                fogDensity = Mathf.Lerp(a.fogDensity, b.fogDensity, t),
                skyTint = Color.Lerp(a.skyTint, b.skyTint, t),
                waterSkyColor = Color.Lerp(a.waterSkyColor, b.waterSkyColor, t),
                waterHorizonColor = Color.Lerp(a.waterHorizonColor, b.waterHorizonColor, t),
                waterDeepColor = Color.Lerp(a.waterDeepColor, b.waterDeepColor, t),
                waterShallowColor = Color.Lerp(a.waterShallowColor, b.waterShallowColor, t),
                nightFactor = Mathf.Lerp(a.nightFactor, b.nightFactor, t)
            };
        }
    }
}
