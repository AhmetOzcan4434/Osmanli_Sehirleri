using System.Collections.Generic;
using UnityEngine;

namespace OsmanliSehirleri
{
    /// <summary>
    /// Manages warm Ottoman night illumination: drives emissive window/glass glow
    /// on registered buildings and spawns subtle warm point lights (lanterns and
    /// minaret kandil rings) on landmarks and mosques scaled by nightFactor (0..1).
    /// </summary>
    public class NightLightingController : MonoBehaviour
    {
        private class BuildingNightEntry
        {
            public GameObject root;
            public string buildingId;
            public float phaseOffset;
            public readonly List<Material> windowMaterials = new List<Material>();
            public readonly List<Color> windowBaseColors = new List<Color>();
            public readonly List<Light> pointLights = new List<Light>();
            public readonly List<float> lightBaseIntensities = new List<float>();
        }

        [Header("Window Emission Settings")]
        public Color warmWindowColor = new Color(1.0f, 0.72f, 0.34f, 1.0f);
        public Color lanternColor = new Color(1.0f, 0.68f, 0.28f, 1.0f);
        public float maxWindowEmissionIntensity = 2.4f;

        [Header("Subtle Candle Flicker")]
        public bool enableKandilFlicker = true;
        public float flickerAmplitude = 0.06f;
        public float flickerSpeed = 2.2f;

        public float CurrentNightFactor { get; private set; }

        private static readonly int EmissionColorId = Shader.PropertyToID("_EmissionColor");

        private readonly List<BuildingNightEntry> _entries = new List<BuildingNightEntry>();
        private readonly HashSet<int> _registeredIds = new HashSet<int>();

        public void SetNightFactor(float factor)
        {
            CurrentNightFactor = Mathf.Clamp01(factor);
            ApplyToAll(Time.time);
        }

        public void RegisterBuilding(GameObject root, string buildingId)
        {
            if (root == null) return;

            int instanceId = root.GetInstanceID();
            if (_registeredIds.Contains(instanceId)) return;
            _registeredIds.Add(instanceId);

            var entry = new BuildingNightEntry
            {
                root = root,
                buildingId = buildingId ?? string.Empty,
                phaseOffset = (instanceId & 0xFF) * 0.137f
            };

            CollectWindowMaterials(entry);
            SpawnLandmarkLights(entry);

            _entries.Add(entry);
            ApplyToEntry(entry, CurrentNightFactor, Time.time);
        }

        public void UnregisterBuilding(GameObject root)
        {
            if (root == null) return;
            int instanceId = root.GetInstanceID();
            _registeredIds.Remove(instanceId);

            for (int i = _entries.Count - 1; i >= 0; i--)
            {
                if (_entries[i].root == root)
                {
                    _entries.RemoveAt(i);
                }
            }
        }

        private void Update()
        {
            if (!enableKandilFlicker || CurrentNightFactor <= 0.02f || _entries.Count == 0)
                return;

            ApplyToAll(Time.time);
        }

        private void ApplyToAll(float timeSec)
        {
            for (int i = _entries.Count - 1; i >= 0; i--)
            {
                BuildingNightEntry entry = _entries[i];
                if (entry.root == null)
                {
                    _entries.RemoveAt(i);
                    continue;
                }

                ApplyToEntry(entry, CurrentNightFactor, timeSec);
            }
        }

        private void ApplyToEntry(BuildingNightEntry entry, float factor, float timeSec)
        {
            float active = Mathf.SmoothStep(0f, 1f, Mathf.InverseLerp(0.08f, 0.95f, factor));
            float flicker = 1f;
            if (enableKandilFlicker && active > 0.01f)
            {
                flicker = 1f + Mathf.Sin(timeSec * flickerSpeed + entry.phaseOffset) * flickerAmplitude;
            }

            // Emissive window materials
            for (int i = 0; i < entry.windowMaterials.Count; i++)
            {
                Material mat = entry.windowMaterials[i];
                if (mat == null) continue;

                if (active <= 0.005f)
                {
                    mat.SetColor(EmissionColorId, Color.black);
                }
                else
                {
                    Color c = entry.windowBaseColors[i] * (maxWindowEmissionIntensity * active * flicker);
                    mat.EnableKeyword("_EMISSION");
                    mat.SetColor(EmissionColorId, c);
                }
            }

            // Landmark & mosque point lights
            bool lightsOn = active > 0.02f;
            for (int i = 0; i < entry.pointLights.Count; i++)
            {
                Light pt = entry.pointLights[i];
                if (pt == null) continue;

                pt.enabled = lightsOn;
                if (lightsOn)
                {
                    pt.intensity = entry.lightBaseIntensities[i] * active * flicker;
                }
            }
        }

        private void CollectWindowMaterials(BuildingNightEntry entry)
        {
            Renderer[] renderers = entry.root.GetComponentsInChildren<Renderer>(true);
            var seen = new HashSet<Material>();

            for (int r = 0; r < renderers.Length; r++)
            {
                Renderer rend = renderers[r];
                if (rend == null) continue;

                string objName = rend.gameObject.name.ToLowerInvariant();
                Material[] mats = rend.materials;

                for (int m = 0; m < mats.Length; m++)
                {
                    Material mat = mats[m];
                    if (mat == null || !seen.Add(mat)) continue;

                    string combined = (mat.name + " " + objName).ToLowerInvariant();
                    if (!IsWindowOrGlowMaterial(combined)) continue;

                    if (!mat.HasProperty(EmissionColorId)) continue;

                    mat.EnableKeyword("_EMISSION");
                    entry.windowMaterials.Add(mat);

                    // Subtle per-window warmth variation (honey amber to soft candlelight)
                    float tintShift = ((mat.GetInstanceID() & 0x1F) / 31f - 0.5f) * 0.14f;
                    Color winCol = new Color(
                        Mathf.Clamp01(warmWindowColor.r),
                        Mathf.Clamp01(warmWindowColor.g + tintShift),
                        Mathf.Clamp01(warmWindowColor.b + tintShift * 0.6f),
                        1f
                    );
                    entry.windowBaseColors.Add(winCol);
                }
            }
        }

        private static bool IsWindowOrGlowMaterial(string nameLower)
        {
            return nameLower.Contains("glass")
                || nameLower.Contains("window")
                || nameLower.Contains("recessed_dark_win")
                || nameLower.Contains("shadow_interior")
                || nameLower.Contains("gf_dark_interior")
                || nameLower.Contains("lamp")
                || nameLower.Contains("lantern")
                || nameLower.Contains("beacon")
                || nameLower.Contains("glow")
                || nameLower.Contains("clock_dial")
                || nameLower.Contains("tower_deep_interior");
        }

        private void SpawnLandmarkLights(BuildingNightEntry entry)
        {
            string id = entry.buildingId.ToLowerInvariant();
            if (id != "sultanahmet_camii"
                && id != "kiz_kulesi"
                && id != "topkapi_sarayi"
                && id != "izmir_saat_kulesi"
                && id != "ishak_pasa_sarayi")
            {
                return;
            }

            if (!TryComputeWorldBounds(entry.root, out Bounds bounds))
                return;

            GameObject container = new GameObject("NightLights_" + entry.buildingId);
            container.transform.SetParent(entry.root.transform, true);
            container.transform.position = bounds.center;

            Vector3 c = bounds.center;
            Vector3 ext = bounds.extents;
            float baseY = bounds.min.y;
            float h = Mathf.Max(bounds.size.y, 4f);

            switch (id)
            {
                case "sultanahmet_camii":
                    // Central dome warm glow
                    AddPointLight(entry, container.transform, "DomeKandil",
                        new Vector3(c.x, baseY + h * 0.62f, c.z),
                        lanternColor, range: Mathf.Max(ext.x, ext.z) * 1.45f, intensity: 14f);

                    // 4 corner minaret kandil lights near upper gallery (serefe)
                    float mx = ext.x * 0.72f;
                    float mz = ext.z * 0.72f;
                    float my = baseY + h * 0.78f;
                    AddPointLight(entry, container.transform, "MinaretKandil_NE", new Vector3(c.x + mx, my, c.z + mz), lanternColor, 26f, 8.5f);
                    AddPointLight(entry, container.transform, "MinaretKandil_NW", new Vector3(c.x - mx, my, c.z + mz), lanternColor, 26f, 8.5f);
                    AddPointLight(entry, container.transform, "MinaretKandil_SE", new Vector3(c.x + mx, my, c.z - mz), lanternColor, 26f, 8.5f);
                    AddPointLight(entry, container.transform, "MinaretKandil_SW", new Vector3(c.x - mx, my, c.z - mz), lanternColor, 26f, 8.5f);
                    break;

                case "kiz_kulesi":
                    // Lighthouse beacon at the top of the tower
                    AddPointLight(entry, container.transform, "LighthouseBeacon",
                        new Vector3(c.x, baseY + h * 0.88f, c.z),
                        new Color(1.0f, 0.82f, 0.45f), range: 42f, intensity: 16f);
                    // Lower quay lantern
                    AddPointLight(entry, container.transform, "QuayLantern",
                        new Vector3(c.x, baseY + h * 0.25f, c.z),
                        lanternColor, range: 22f, intensity: 7f);
                    break;

                case "topkapi_sarayi":
                    // Imperial gate & courtyard lanterns
                    AddPointLight(entry, container.transform, "ImperialCourtyardLight",
                        new Vector3(c.x, baseY + h * 0.45f, c.z),
                        lanternColor, range: Mathf.Max(ext.x, ext.z) * 1.25f, intensity: 12f);
                    AddPointLight(entry, container.transform, "TowerOfJusticeLight",
                        new Vector3(c.x - ext.x * 0.35f, baseY + h * 0.82f, c.z),
                        new Color(1.0f, 0.74f, 0.36f), range: 28f, intensity: 9f);
                    break;

                case "izmir_saat_kulesi":
                    // Illuminated clock tower upper gallery
                    AddPointLight(entry, container.transform, "ClockFaceGlow",
                        new Vector3(c.x, baseY + h * 0.78f, c.z),
                        new Color(1.0f, 0.80f, 0.46f), range: 28f, intensity: 12f);
                    break;

                case "ishak_pasa_sarayi":
                    // Mountain palace courtyard & dome torches
                    AddPointLight(entry, container.transform, "PalaceCourtyardTorch",
                        new Vector3(c.x, baseY + h * 0.48f, c.z),
                        lanternColor, range: Mathf.Max(ext.x, ext.z) * 1.35f, intensity: 12f);
                    AddPointLight(entry, container.transform, "PalaceDomeGlow",
                        new Vector3(c.x + ext.x * 0.25f, baseY + h * 0.76f, c.z - ext.z * 0.2f),
                        lanternColor, range: 26f, intensity: 8.5f);
                    break;
            }
        }

        private static void AddPointLight(
            BuildingNightEntry entry,
            Transform parent,
            string lightName,
            Vector3 worldPos,
            Color color,
            float range,
            float intensity)
        {
            GameObject go = new GameObject(lightName);
            go.transform.SetParent(parent, false);
            go.transform.position = worldPos;

            Light pt = go.AddComponent<Light>();
            pt.type = LightType.Point;
            pt.color = color;
            pt.range = Mathf.Clamp(range, 10f, 80f);
            pt.intensity = 0f;
            pt.shadows = LightShadows.None;
            pt.enabled = false;

            entry.pointLights.Add(pt);
            entry.lightBaseIntensities.Add(intensity);
        }

        private static bool TryComputeWorldBounds(GameObject root, out Bounds bounds)
        {
            Renderer[] renderers = root.GetComponentsInChildren<Renderer>(true);
            bool found = false;
            bounds = new Bounds(root.transform.position, Vector3.one);

            for (int i = 0; i < renderers.Length; i++)
            {
                if (renderers[i] == null || !renderers[i].enabled) continue;
                if (!found)
                {
                    bounds = renderers[i].bounds;
                    found = true;
                }
                else
                {
                    bounds.Encapsulate(renderers[i].bounds);
                }
            }

            return found;
        }
    }
}
