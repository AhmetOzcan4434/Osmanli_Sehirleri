#if UNITY_EDITOR
using System.Collections.Generic;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.SceneManagement;

namespace OsmanliSehirleri.Editor
{
    /// <summary>
    /// 1-click Editor scene setup tool:
    /// Menu: Osmanlı Şehirleri -> Sahneyi Otomatik Kur
    /// Builds a complete playable URP scene (Assets/Scenes/OsmanliSehri.unity) with
    /// Directional Sun, AtmosphereController, NightLightingController, 800x800m Ground plane,
    /// Bosphorus Water plane, Main Camera + CityCameraController, and CityManager.
    /// </summary>
    public static class OsmanliCitySetupEditor
    {
        private const string ScenePath = "Assets/Scenes/OsmanliSehri.unity";
        private const string GroundMatPath = "Assets/Materials/OsmanliGround.mat";
        private const string WaterMatPath = "Assets/Materials/OsmanliWater.mat";

        [MenuItem("Osmanlı Şehirleri/Sahneyi Otomatik Kur")]
        public static void SetupOsmanliCityScene()
        {
            EnsureFolder("Assets/Scenes");
            EnsureFolder("Assets/Materials");

            Scene scene = EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);

            float halfW = GridConfig.MapWidth * 0.5f;   // 400m
            float halfH = GridConfig.MapHeight * 0.5f;  // 400m

            // 1. Directional Sun
            var sunGo = new GameObject("Directional Sun");
            var sunLight = sunGo.AddComponent<Light>();
            sunLight.type = LightType.Directional;
            sunLight.color = new Color(1.00f, 0.96f, 0.89f);
            sunLight.intensity = 1.85f;
            sunLight.shadows = LightShadows.Soft;
            sunLight.shadowStrength = 0.85f;
            sunLight.shadowBias = 0.05f;
            sunLight.shadowNormalBias = 0.4f;
            sunGo.transform.rotation = Quaternion.Euler(34f, 132f, 0f);

            // 2. Ground Plane (800x800m centered at (400, 0, 400)) with OsmanliGroundGrid shader
            Material groundMat = CreateOrLoadGroundMaterial();
            GameObject groundGo = GameObject.CreatePrimitive(PrimitiveType.Plane);
            groundGo.name = "Ground";
            groundGo.transform.position = new Vector3(halfW, 0f, halfH);
            // Unity Plane is 10x10 units -> scale 80x80 = 800x800m
            groundGo.transform.localScale = new Vector3(GridConfig.MapWidth / 10f, 1f, GridConfig.MapHeight / 10f);
            var groundRenderer = groundGo.GetComponent<MeshRenderer>();
            groundRenderer.sharedMaterial = groundMat;
            groundRenderer.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            groundRenderer.receiveShadows = true;

            // 3. Bosphorus Water Plane (4000x4000m surrounding the island at y = -0.35m)
            Material waterMat = CreateOrLoadWaterMaterial();
            GameObject waterGo = GameObject.CreatePrimitive(PrimitiveType.Plane);
            waterGo.name = "BosphorusWater";
            waterGo.transform.position = new Vector3(halfW, -0.35f, halfH);
            waterGo.transform.localScale = new Vector3(400f, 1f, 400f); // 4000x4000m
            Collider waterCol = waterGo.GetComponent<Collider>();
            if (waterCol != null) Object.DestroyImmediate(waterCol);
            var waterRenderer = waterGo.GetComponent<MeshRenderer>();
            waterRenderer.sharedMaterial = waterMat;
            waterRenderer.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            waterRenderer.receiveShadows = false;

            // 4. Main Camera + CityCameraController
            var camGo = new GameObject("Main Camera");
            camGo.tag = "MainCamera";
            var cam = camGo.AddComponent<Camera>();
            cam.fieldOfView = 38f;
            cam.nearClipPlane = 0.5f;
            cam.farClipPlane = 15000f;
            cam.clearFlags = CameraClearFlags.Skybox;
            camGo.AddComponent<AudioListener>();
            var camController = camGo.AddComponent<CityCameraController>();
            camGo.transform.position = new Vector3(halfW + 280f, 260f, halfH + 280f);
            camGo.transform.LookAt(new Vector3(halfW, 0f, halfH));

            // 5. Atmosphere + NightLightingController
            var atmosGo = new GameObject("Atmosphere");
            var nightLighting = atmosGo.AddComponent<NightLightingController>();
            var atmosphere = atmosGo.AddComponent<AtmosphereController>();
            atmosphere.directionalLight = sunLight;
            atmosphere.nightLighting = nightLighting;
            atmosphere.waterRenderer = waterRenderer;
            atmosphere.mainCamera = cam;

            // 6. CityManager (CityGrid + CityLoader + CityBuilderController + CityUIController)
            var managerGo = new GameObject("CityManager");
            var cityGrid = managerGo.AddComponent<CityGrid>();
            var cityLoader = managerGo.AddComponent<CityLoader>();
            var builder = managerGo.AddComponent<CityBuilderController>();
            var ui = managerGo.AddComponent<CityUIController>();

            // Cross-wire references
            camController.cityGrid = cityGrid;

            cityLoader.cityGrid = cityGrid;
            cityLoader.nightLighting = nightLighting;

            builder.cityGrid = cityGrid;
            builder.cityLoader = cityLoader;
            builder.cameraController = camController;
            builder.mainCamera = cam;

            ui.cityGrid = cityGrid;
            ui.cityLoader = cityLoader;
            ui.builderController = builder;
            ui.cameraController = camController;
            ui.atmosphereController = atmosphere;

            // 7. Save scene & add to Build Settings
            EditorSceneManager.MarkSceneDirty(scene);
            bool saved = EditorSceneManager.SaveScene(scene, ScenePath);
            AddSceneToBuildSettings(ScenePath);
            AssetDatabase.SaveAssets();
            AssetDatabase.Refresh();

            if (saved)
            {
                Debug.Log($"[Osmanlı Şehirleri] Sahne başarıyla kuruldu ve kaydedildi: {ScenePath}. Oynamak için Play tuşuna basın!");
                EditorUtility.DisplayDialog(
                    "Osmanlı Şehirleri",
                    "Sahne başarıyla kuruldu!\n\nKaydedilen sahne: " + ScenePath + "\n\nŞehri görmek için Play (▶) tuşuna basabilirsiniz.",
                    "Tamam");
            }
        }

        private static Material CreateOrLoadGroundMaterial()
        {
            Material mat = AssetDatabase.LoadAssetAtPath<Material>(GroundMatPath);
            Shader shader = Shader.Find("OsmanliSehirleri/OsmanliGroundGrid")
                            ?? Shader.Find("Universal Render Pipeline/Lit")
                            ?? Shader.Find("Standard");

            if (mat == null)
            {
                mat = new Material(shader);
                AssetDatabase.CreateAsset(mat, GroundMatPath);
            }
            else if (shader != null)
            {
                mat.shader = shader;
            }

            Texture2D meadowAlbedo = AssetDatabase.LoadAssetAtPath<Texture2D>("Assets/Textures/PBR/ground_meadow_albedo.png");
            Texture2D meadowNormal = AssetDatabase.LoadAssetAtPath<Texture2D>("Assets/Textures/PBR/ground_meadow_normal.png");

            if (meadowAlbedo != null && mat.HasProperty("_BaseMap"))
                mat.SetTexture("_BaseMap", meadowAlbedo);
            if (meadowNormal != null && mat.HasProperty("_BumpMap"))
                mat.SetTexture("_BumpMap", meadowNormal);
            if (mat.HasProperty("_IslandSize"))
                mat.SetVector("_IslandSize", new Vector4(GridConfig.MapWidth, GridConfig.MapHeight, 0f, 0f));
            if (mat.HasProperty("_GridCellSize"))
                mat.SetFloat("_GridCellSize", GridConfig.CellSize);
            if (mat.HasProperty("_GridMajorDiv"))
                mat.SetFloat("_GridMajorDiv", 8f);

            EditorUtility.SetDirty(mat);
            return mat;
        }

        private static Material CreateOrLoadWaterMaterial()
        {
            Material mat = AssetDatabase.LoadAssetAtPath<Material>(WaterMatPath);
            Shader shader = Shader.Find("OsmanliSehirleri/OsmanliWater")
                            ?? Shader.Find("Universal Render Pipeline/Lit")
                            ?? Shader.Find("Standard");

            if (mat == null)
            {
                mat = new Material(shader);
                AssetDatabase.CreateAsset(mat, WaterMatPath);
            }
            else if (shader != null)
            {
                mat.shader = shader;
            }

            if (mat.HasProperty("_IslandOrigin"))
                mat.SetVector("_IslandOrigin", Vector4.zero);
            if (mat.HasProperty("_IslandSize"))
                mat.SetVector("_IslandSize", new Vector4(GridConfig.MapWidth, GridConfig.MapHeight, 0f, 0f));

            EditorUtility.SetDirty(mat);
            return mat;
        }

        private static void EnsureFolder(string assetPath)
        {
            if (AssetDatabase.IsValidFolder(assetPath)) return;

            string[] parts = assetPath.Split('/');
            string current = parts[0];
            for (int i = 1; i < parts.Length; i++)
            {
                string next = current + "/" + parts[i];
                if (!AssetDatabase.IsValidFolder(next))
                {
                    AssetDatabase.CreateFolder(current, parts[i]);
                }
                current = next;
            }
        }

        private static void AddSceneToBuildSettings(string scenePath)
        {
            var scenes = new List<EditorBuildSettingsScene>(EditorBuildSettings.scenes);
            for (int i = 0; i < scenes.Count; i++)
            {
                if (scenes[i].path == scenePath)
                {
                    scenes[i].enabled = true;
                    EditorBuildSettings.scenes = scenes.ToArray();
                    return;
                }
            }
            scenes.Insert(0, new EditorBuildSettingsScene(scenePath, true));
            EditorBuildSettings.scenes = scenes.ToArray();
        }
    }
}
#endif
