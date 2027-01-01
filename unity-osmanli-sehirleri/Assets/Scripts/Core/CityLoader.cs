using System;
using System.Collections.Generic;
using System.IO;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using GLTFast;
using UnityEngine;
using UnityEngine.Networking;
using UnityEngine.Rendering;
#if UNITY_EDITOR
using UnityEditor;
#endif

namespace OsmanliSehirleri
{
    /// <summary>
    /// Async glTFast model loader with template caching, regex node hiding,
    /// XZ centering & bottom-to-y=0 grounding, PBR enrichment, NightLighting registration,
    /// and city save/load (StreamingAssets default city, PlayerPrefs, and JSON file export/import).
    /// </summary>
    public class CityLoader : MonoBehaviour
    {
        public const string PlayerPrefsSaveKey = "sehir-kurucu-v1";
        public const string DefaultCityFileName = "sehir-baslangic.json";

        [Header("Scene References")]
        public CityGrid cityGrid;
        public NightLightingController nightLighting;

        [Header("Startup")]
        public bool autoLoadOnStart = true;

        private readonly Dictionary<string, GameObject> _templates = new Dictionary<string, GameObject>(StringComparer.Ordinal);
        private readonly List<GltfImport> _gltfImports = new List<GltfImport>();

        private Transform _templatesRoot;
        private Transform _buildingsRoot;

        public bool IsReady { get; private set; }
        public bool IsLoading { get; private set; }

        public event Action<string> OnLoadProgress;
        public event Action OnTemplatesReady;
        public event Action<string, bool> OnStatusMessage;

        private void Awake()
        {
            if (cityGrid == null) cityGrid = GetComponent<CityGrid>();
            if (nightLighting == null) nightLighting = FindObjectOfType<NightLightingController>();

            var templatesGo = new GameObject("_BuildingTemplates");
            templatesGo.transform.SetParent(transform, false);
            _templatesRoot = templatesGo.transform;

            var buildingsGo = new GameObject("_PlacedBuildings");
            buildingsGo.transform.SetParent(transform, false);
            _buildingsRoot = buildingsGo.transform;
        }

        private async void Start()
        {
            if (!autoLoadOnStart) return;
            await InitializeAndLoadCityAsync();
        }

        private void OnDestroy()
        {
            for (int i = 0; i < _gltfImports.Count; i++)
            {
                _gltfImports[i]?.Dispose();
            }
            _gltfImports.Clear();
        }

        public async Task InitializeAndLoadCityAsync()
        {
            if (IsLoading) return;
            IsLoading = true;

            try
            {
                await LoadAllTemplatesAsync();
                IsReady = true;
                OnTemplatesReady?.Invoke();

                if (PlayerPrefs.HasKey(PlayerPrefsSaveKey))
                {
                    if (!LoadFromPlayerPrefs())
                    {
                        await LoadDefaultCityAsync();
                    }
                }
                else
                {
                    await LoadDefaultCityAsync();
                }
            }
            catch (Exception ex)
            {
                Debug.LogError($"[CityLoader] Yükleme hatası: {ex}");
                OnStatusMessage?.Invoke($"Model yüklenemedi: {ex.Message}", true);
            }
            finally
            {
                IsLoading = false;
            }
        }

        public async Task LoadAllTemplatesAsync()
        {
            BuildingDef[] catalog = BuildingCatalog.All;
            for (int i = 0; i < catalog.Length; i++)
            {
                BuildingDef def = catalog[i];
                if (_templates.ContainsKey(def.id)) continue;

                OnLoadProgress?.Invoke($"Modeller yükleniyor ({i + 1}/{catalog.Length}): {def.name}...");

                if (def.procedural)
                {
                    GameObject procRoot = RoadTileBuilder.CreateTemplate();
                    FinalizeTemplate(def, procRoot);
                }
                else
                {
                    await LoadGlbTemplateAsync(def);
                }
            }
        }

        private async Task LoadGlbTemplateAsync(BuildingDef def)
        {
            if (string.IsNullOrEmpty(def.glbFile))
            {
                Debug.LogWarning($"[CityLoader] '{def.id}' için glbFile tanımlı değil.");
                return;
            }

            string fullPath = Path.Combine(Application.streamingAssetsPath, "Models", def.glbFile);
            string uri = fullPath.Contains("://") ? fullPath : new Uri(fullPath).AbsoluteUri;

            var gltf = new GltfImport();
            bool loaded = await gltf.Load(uri);
            if (!loaded)
            {
                Debug.LogError($"[CityLoader] GLB yüklenemedi: {fullPath}");
                gltf.Dispose();
                return;
            }

            _gltfImports.Add(gltf);

            var modelRoot = new GameObject(def.id + "_model");
            bool instantiated = await gltf.InstantiateMainSceneAsync(modelRoot.transform);
            if (!instantiated)
            {
                Debug.LogError($"[CityLoader] GLB sahneye aktarılamadı: {def.glbFile}");
                Destroy(modelRoot);
                return;
            }

            FinalizeTemplate(def, modelRoot);
        }

        private void FinalizeTemplate(BuildingDef def, GameObject modelRoot)
        {
            // 1. Hide/remove nodes matching hideNodePatterns (e.g. bosphorus_*, street_cobble_*, garden_*)
            if (def.hideNodePatterns != null && def.hideNodePatterns.Length > 0)
            {
                var regexes = new Regex[def.hideNodePatterns.Length];
                for (int i = 0; i < def.hideNodePatterns.Length; i++)
                {
                    regexes[i] = new Regex(def.hideNodePatterns[i], RegexOptions.Compiled);
                }

                var toHide = new List<GameObject>();
                CollectMatchingNodes(modelRoot.transform, regexes, toHide);
                for (int i = 0; i < toHide.Count; i++)
                {
                    if (toHide[i] != null)
                    {
                        toHide[i].SetActive(false);
                        Destroy(toHide[i]);
                    }
                }
            }

            // 2. Wrap in holder, auto-center XZ and snap bottom to y = 0
            var holder = new GameObject($"Template_{def.id}");
            holder.transform.SetParent(_templatesRoot, false);
            holder.transform.position = Vector3.zero;
            holder.transform.rotation = Quaternion.identity;
            holder.transform.localScale = Vector3.one;

            modelRoot.transform.SetParent(holder.transform, false);
            modelRoot.transform.localPosition = Vector3.zero;
            modelRoot.transform.localRotation = Quaternion.identity;

            if (TryCalculateActiveBounds(modelRoot, out Bounds bounds))
            {
                modelRoot.transform.localPosition = new Vector3(
                    -bounds.center.x,
                    -bounds.min.y,
                    -bounds.center.z
                );
            }

            holder.transform.localScale = Vector3.one * (def.scale > 0f ? def.scale : 1f);

            // 3. Enrich PBR materials for glTF models
            if (!def.procedural)
            {
                PbrMaterialEnricher.EnrichModel(holder);
            }

            // 4. Configure shadows
            ShadowCastingMode shadowMode = def.castShadow ? ShadowCastingMode.On : ShadowCastingMode.Off;
            Renderer[] renderers = holder.GetComponentsInChildren<Renderer>(true);
            for (int i = 0; i < renderers.Length; i++)
            {
                renderers[i].shadowCastingMode = shadowMode;
                renderers[i].receiveShadows = true;
            }

            holder.SetActive(false);
            _templates[def.id] = holder;
        }

        private static void CollectMatchingNodes(Transform node, Regex[] regexes, List<GameObject> results)
        {
            for (int i = 0; i < regexes.Length; i++)
            {
                if (regexes[i].IsMatch(node.name))
                {
                    results.Add(node.gameObject);
                    return;
                }
            }

            for (int c = 0; c < node.childCount; c++)
            {
                CollectMatchingNodes(node.GetChild(c), regexes, results);
            }
        }

        private static bool TryCalculateActiveBounds(GameObject root, out Bounds combined)
        {
            Renderer[] renderers = root.GetComponentsInChildren<Renderer>(false);
            bool hasBounds = false;
            combined = new Bounds(Vector3.zero, Vector3.zero);

            for (int i = 0; i < renderers.Length; i++)
            {
                Renderer r = renderers[i];
                if (r == null || !r.enabled || !r.gameObject.activeInHierarchy) continue;

                if (!hasBounds)
                {
                    combined = r.bounds;
                    hasBounds = true;
                }
                else
                {
                    combined.Encapsulate(r.bounds);
                }
            }

            return hasBounds;
        }

        public bool HasTemplate(string buildingId)
        {
            return !string.IsNullOrEmpty(buildingId) && _templates.ContainsKey(buildingId);
        }

        public GameObject InstantiateTemplate(string buildingId, Transform parent = null)
        {
            if (!_templates.TryGetValue(buildingId, out GameObject template) || template == null)
                return null;

            GameObject clone = Instantiate(template, parent != null ? parent : _buildingsRoot);
            clone.name = buildingId;
            clone.SetActive(true);
            return clone;
        }

        public PlacedBuilding SpawnBuilding(string type, int x, int z, int rot, bool deferRoadSync = false)
        {
            if (cityGrid == null || !BuildingCatalog.TryGet(type, out _))
                return null;

            GameObject instance = InstantiateTemplate(type, _buildingsRoot);
            if (instance == null)
                return null;

            int normRot = CityGrid.NormalizeRot(rot);
            CityGrid.ApplyTransform(instance.transform, type, x, z, normRot);

            PlacedBuilding rec = cityGrid.Register(type, x, z, normRot, instance);
            instance.name = $"{type}_{rec.uid}";

            if (nightLighting != null)
            {
                nightLighting.RegisterBuilding(instance, type);
            }

            if (!deferRoadSync && type == RoadTileBuilder.RoadBuildingId)
            {
                RoadTileBuilder.SyncRoadNeighbors(cityGrid.Placed);
            }

            return rec;
        }

        public void RemoveBuilding(PlacedBuilding rec, bool deferRoadSync = false)
        {
            if (rec == null || cityGrid == null) return;

            bool wasRoad = rec.type == RoadTileBuilder.RoadBuildingId;
            cityGrid.Unregister(rec);

            if (rec.instance != null)
            {
                if (nightLighting != null)
                    nightLighting.UnregisterBuilding(rec.instance);
                rec.instance.SetActive(false);
                Destroy(rec.instance);
                rec.instance = null;
            }

            if (!deferRoadSync && wasRoad)
            {
                RoadTileBuilder.SyncRoadNeighbors(cityGrid.Placed);
            }
        }

        public void ClearAllBuildings()
        {
            if (cityGrid == null) return;

            IReadOnlyList<PlacedBuilding> list = cityGrid.Placed;
            for (int i = list.Count - 1; i >= 0; i--)
            {
                if (list[i].instance != null)
                {
                    if (nightLighting != null)
                        nightLighting.UnregisterBuilding(list[i].instance);
                    Destroy(list[i].instance);
                    list[i].instance = null;
                }
            }
            cityGrid.Clear();
        }

        public void LoadFromSaveData(CitySaveData data)
        {
            if (data == null || data.buildings == null)
            {
                OnStatusMessage?.Invoke("Geçersiz şehir dosyası", true);
                return;
            }

            ClearAllBuildings();

            int skipped = 0;
            for (int i = 0; i < data.buildings.Count; i++)
            {
                PlacedBuildingRecord b = data.buildings[i];
                if (b == null || string.IsNullOrEmpty(b.type))
                {
                    skipped++;
                    continue;
                }

                int r = CityGrid.NormalizeRot(b.rot);
                if (BuildingCatalog.TryGet(b.type, out _) &&
                    HasTemplate(b.type) &&
                    cityGrid.IsValidPlacement(b.type, b.x, b.z, r))
                {
                    SpawnBuilding(b.type, b.x, b.z, r, deferRoadSync: true);
                }
                else
                {
                    skipped++;
                }
            }

            RoadTileBuilder.SyncRoadNeighbors(cityGrid.Placed);

            string msg = skipped > 0
                ? $"Şehir yüklendi ({cityGrid.Count} yapı, {skipped} atlandı)"
                : $"Şehir yüklendi ({cityGrid.Count} yapı)";
            OnStatusMessage?.Invoke(msg, false);
        }

        public async Task LoadDefaultCityAsync()
        {
            string path = Path.Combine(Application.streamingAssetsPath, DefaultCityFileName);
            string json = null;

            if (path.Contains("://"))
            {
                using (UnityWebRequest req = UnityWebRequest.Get(path))
                {
                    UnityWebRequestAsyncOperation op = req.SendWebRequest();
                    while (!op.isDone)
                        await Task.Yield();

                    if (req.result == UnityWebRequest.Result.Success)
                        json = req.downloadHandler.text;
                    else
                        Debug.LogError($"[CityLoader] Örnek şehir indirilemedi: {req.error}");
                }
            }
            else if (File.Exists(path))
            {
                json = File.ReadAllText(path);
            }
            else
            {
                OnStatusMessage?.Invoke("Örnek şehir dosyası bulunamadı", true);
                return;
            }

            CitySaveData data = CityGrid.ParseSaveData(json);
            LoadFromSaveData(data);
        }

        public void SaveToPlayerPrefs()
        {
            if (cityGrid == null) return;
            string json = cityGrid.ToJson(prettyPrint: false);
            PlayerPrefs.SetString(PlayerPrefsSaveKey, json);
            PlayerPrefs.Save();
            OnStatusMessage?.Invoke("Şehir kaydedildi", false);
        }

        public bool LoadFromPlayerPrefs()
        {
            if (!PlayerPrefs.HasKey(PlayerPrefsSaveKey))
            {
                OnStatusMessage?.Invoke("Kayıtlı şehir yok", true);
                return false;
            }

            string json = PlayerPrefs.GetString(PlayerPrefsSaveKey);
            CitySaveData data = CityGrid.ParseSaveData(json);
            if (data == null || data.buildings == null)
            {
                OnStatusMessage?.Invoke("Kayıtlı şehir okunamadı", true);
                return false;
            }

            LoadFromSaveData(data);
            return true;
        }

        public string ExportJsonToFile(string customPath = null)
        {
            if (cityGrid == null) return null;

            string path = customPath;
#if UNITY_EDITOR
            if (string.IsNullOrEmpty(path))
            {
                path = EditorUtility.SaveFilePanel("Şehri JSON Olarak Kaydet", Application.persistentDataPath, "sehir", "json");
                if (string.IsNullOrEmpty(path)) return null;
            }
#endif
            if (string.IsNullOrEmpty(path))
            {
                path = Path.Combine(Application.persistentDataPath, "sehir.json");
            }

            try
            {
                string json = cityGrid.ToJson(prettyPrint: true);
                File.WriteAllText(path, json);
                OnStatusMessage?.Invoke($"JSON kaydedildi: {Path.GetFileName(path)}", false);
                return path;
            }
            catch (Exception ex)
            {
                OnStatusMessage?.Invoke($"JSON kaydedilemedi: {ex.Message}", true);
                return null;
            }
        }

        public bool ImportJsonFromFile(string customPath = null)
        {
            string path = customPath;
#if UNITY_EDITOR
            if (string.IsNullOrEmpty(path))
            {
                path = EditorUtility.OpenFilePanel("Şehir JSON Dosyası Aç", Application.persistentDataPath, "json");
                if (string.IsNullOrEmpty(path)) return false;
            }
#endif
            if (string.IsNullOrEmpty(path))
            {
                path = Path.Combine(Application.persistentDataPath, "sehir.json");
            }

            if (!File.Exists(path))
            {
                OnStatusMessage?.Invoke("JSON dosyası bulunamadı", true);
                return false;
            }

            try
            {
                string json = File.ReadAllText(path);
                CitySaveData data = CityGrid.ParseSaveData(json);
                LoadFromSaveData(data);
                return true;
            }
            catch (Exception ex)
            {
                OnStatusMessage?.Invoke($"JSON okunamadı: {ex.Message}", true);
                return false;
            }
        }
    }
}
