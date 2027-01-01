using System.Collections.Generic;
using System.IO;
using System.Text.RegularExpressions;
using UnityEngine;
#if UNITY_EDITOR
using UnityEditor;
#endif

namespace OsmanliSehirleri
{
    /// <summary>
    /// Enriches loaded glTFast building models with procedural Ottoman PBR textures
    /// (albedo, normal, roughness/smoothness) and world-space box-projected UVs,
    /// mirroring the 17-category semantic classifier in env-pbr.js.
    /// Gracefully falls back to tuned URP smoothness/metallic when textures are absent.
    /// </summary>
    public static class PbrMaterialEnricher
    {
        private enum MaterialCategory
        {
            EmissiveGlow,
            Water,
            GlassWindow,
            FoliageGrass,
            IznikTile,
            WoodEavesPainted,
            GoldBronzeMetal,
            WroughtIronMetal,
            LeadZincSlate,
            TerracottaRoof,
            BrickMasonry,
            Marble,
            WoodTimber,
            CobblePavingEarth,
            CutStoneAshlar,
            PlasterStucco,
            PaintedAccent
        }

        private struct CategorySpec
        {
            public string texturePrefix;
            public float uvScale;
            public float normalScale;
            public float smoothness;
            public float metallic;
            public bool skip;
        }

        private struct TextureTriplet
        {
            public Texture2D albedo;
            public Texture2D normal;
            public bool attempted;
        }

        private static readonly int BaseMapId = Shader.PropertyToID("_BaseMap");
        private static readonly int BaseColorId = Shader.PropertyToID("_BaseColor");
        private static readonly int BumpMapId = Shader.PropertyToID("_BumpMap");
        private static readonly int BumpScaleId = Shader.PropertyToID("_BumpScale");
        private static readonly int SmoothnessId = Shader.PropertyToID("_Smoothness");
        private static readonly int MetallicId = Shader.PropertyToID("_Metallic");
        private static readonly int EmissionColorId = Shader.PropertyToID("_EmissionColor");

        // Ordered semantic patterns matching env-pbr.js
        private static readonly Regex RxEmissive = new Regex("(glow|beacon|lamp|tower_deep_interior)", RegexOptions.IgnoreCase | RegexOptions.Compiled);
        private static readonly Regex RxWater = new Regex("(water|pool|bosphorus)", RegexOptions.IgnoreCase | RegexOptions.Compiled);
        private static readonly Regex RxGlass = new Regex("(glass|recessed_dark_win|shadow_interior|gf_dark_interior)", RegexOptions.IgnoreCase | RegexOptions.Compiled);
        private static readonly Regex RxFoliage = new Regex("(grass|turf|cypress|pine|cinar)", RegexOptions.IgnoreCase | RegexOptions.Compiled);
        private static readonly Regex RxIznik = new Regex("iznik", RegexOptions.IgnoreCase | RegexOptions.Compiled);
        private static readonly Regex RxWoodEaves = new Regex("crimson_gold_eaves", RegexOptions.IgnoreCase | RegexOptions.Compiled);
        private static readonly Regex RxGold = new Regex("(gold|gilded|bronze)", RegexOptions.IgnoreCase | RegexOptions.Compiled);
        private static readonly Regex RxIron = new Regex("(iron|wrought)", RegexOptions.IgnoreCase | RegexOptions.Compiled);
        private static readonly Regex RxLead = new Regex("(lead|zinc|slate|patina_copper)", RegexOptions.IgnoreCase | RegexOptions.Compiled);
        private static readonly Regex RxTerracotta = new Regex("(terracotta_tiles|terracotta_ridge|alaturka)", RegexOptions.IgnoreCase | RegexOptions.Compiled);
        private static readonly Regex RxBrick = new Regex("(brick|minaret_band_red|harem_red_plinth)", RegexOptions.IgnoreCase | RegexOptions.Compiled);
        private static readonly Regex RxMarble = new Regex("marble", RegexOptions.IgnoreCase | RegexOptions.Compiled);
        private static readonly Regex RxWood = new Regex("(wood|timber|walnut|oak|asi_boyasi|soffit|door|shutter|sash|bark)", RegexOptions.IgnoreCase | RegexOptions.Compiled);
        private static readonly Regex RxCobble = new Regex("(cobble|flagstone|paving|gravel|curb|riprap|basalt)", RegexOptions.IgnoreCase | RegexOptions.Compiled);
        private static readonly Regex RxCutStone = new Regex("(stone|ashlar|limestone|sandstone|quoin|masonry|plinth|minaret_band_cream|mustard_trim)", RegexOptions.IgnoreCase | RegexOptions.Compiled);
        private static readonly Regex RxPlaster = new Regex("(plaster|neoclassical_white|lighthouse_white|curtain|clock_dial)", RegexOptions.IgnoreCase | RegexOptions.Compiled);
        private static readonly Regex RxPainted = new Regex("(flag|sign|boat_|lighthouse_red|railing|mast)", RegexOptions.IgnoreCase | RegexOptions.Compiled);
        private static readonly Regex RxDarkInterior = new Regex("(shadow_interior|gf_dark_interior)", RegexOptions.IgnoreCase | RegexOptions.Compiled);

        private static readonly Dictionary<string, TextureTriplet> TextureCache = new Dictionary<string, TextureTriplet>();

        public static void EnrichModel(GameObject root)
        {
            if (root == null) return;

            MeshRenderer[] renderers = root.GetComponentsInChildren<MeshRenderer>(true);
            var seenMaterials = new HashSet<Material>();

            for (int i = 0; i < renderers.Length; i++)
            {
                MeshRenderer rend = renderers[i];
                if (rend == null) continue;

                MeshFilter mf = rend.GetComponent<MeshFilter>();
                Material[] mats = rend.sharedMaterials;
                if (mats == null || mats.Length == 0) continue;

                Material primaryMat = mats[0];
                MaterialCategory primaryCat = ClassifyMaterial(primaryMat, rend.gameObject.name);
                CategorySpec primarySpec = GetSpec(primaryCat);

                if (mf != null && mf.sharedMesh != null)
                {
                    EnsureBoxUVs(mf, primarySpec.uvScale);
                }

                for (int m = 0; m < mats.Length; m++)
                {
                    Material mat = mats[m];
                    if (mat == null || !seenMaterials.Add(mat)) continue;

                    // Preserve already-textured or transparent materials
                    if (mat.HasProperty(BaseMapId) && mat.GetTexture(BaseMapId) != null)
                        continue;
                    if (mat.renderQueue >= 3000)
                        continue;

                    MaterialCategory category = ClassifyMaterial(mat, rend.gameObject.name);
                    CategorySpec spec = GetSpec(category);
                    if (spec.skip) continue;

                    ApplyCategoryToMaterial(mat, category, spec);
                }
            }
        }

        private static void ApplyCategoryToMaterial(Material mat, MaterialCategory category, CategorySpec spec)
        {
            string lowerName = (mat.name ?? string.Empty).ToLowerInvariant();
            bool isDarkInterior = RxDarkInterior.IsMatch(lowerName);
            bool isClockDial = lowerName.Contains("clock_dial");

            // Load PBR textures if available for this category
            if (!string.IsNullOrEmpty(spec.texturePrefix))
            {
                TextureTriplet triplet = LoadTextureTriplet(spec.texturePrefix);

                if (triplet.albedo != null && mat.HasProperty(BaseMapId))
                {
                    mat.SetTexture(BaseMapId, triplet.albedo);
                }

                if (triplet.normal != null && mat.HasProperty(BumpMapId))
                {
                    mat.SetTexture(BumpMapId, triplet.normal);
                    mat.EnableKeyword("_NORMALMAP");
                    if (mat.HasProperty(BumpScaleId))
                    {
                        float ns = (isClockDial || isDarkInterior) ? 0.15f : spec.normalScale;
                        mat.SetFloat(BumpScaleId, ns);
                    }
                }
            }

            // Tune URP Smoothness & Metallic (also serves as clean fallback if textures aren't present)
            if (mat.HasProperty(SmoothnessId))
            {
                float targetSmoothness;
                if (isDarkInterior)
                {
                    targetSmoothness = 0.05f;
                }
                else if (isClockDial)
                {
                    targetSmoothness = 0.35f;
                }
                else
                {
                    float authored = mat.GetFloat(SmoothnessId);
                    targetSmoothness = Mathf.Clamp(authored * 0.45f + spec.smoothness * 0.55f, 0.04f, 0.92f);
                }
                mat.SetFloat(SmoothnessId, targetSmoothness);
            }

            if (mat.HasProperty(MetallicId) && spec.metallic > 0f)
            {
                float currentMet = mat.GetFloat(MetallicId);
                mat.SetFloat(MetallicId, Mathf.Max(currentMet, spec.metallic));
            }

            // Prevent overly bright whites from blowing out under direct sunlight (matches env-pbr.js)
            if (mat.HasProperty(BaseColorId))
            {
                Color c = mat.GetColor(BaseColorId);
                float maxChannel = Mathf.Max(c.r, Mathf.Max(c.g, c.b));
                if (maxChannel > 0.78f && category != MaterialCategory.EmissiveGlow)
                {
                    float scale = 0.78f / maxChannel;
                    c.r *= scale;
                    c.g *= scale;
                    c.b *= scale;
                    mat.SetColor(BaseColorId, c);
                }
            }
        }

        private static MaterialCategory ClassifyMaterial(Material mat, string meshName)
        {
            string matName = mat != null ? mat.name : string.Empty;
            string combined = (matName + " " + (meshName ?? string.Empty)).ToLowerInvariant();

            if (RxEmissive.IsMatch(combined) || IsEmissive(mat)) return MaterialCategory.EmissiveGlow;
            if (RxWater.IsMatch(combined)) return MaterialCategory.Water;
            if (RxGlass.IsMatch(combined)) return MaterialCategory.GlassWindow;
            if (RxFoliage.IsMatch(combined)) return MaterialCategory.FoliageGrass;
            if (RxIznik.IsMatch(combined)) return MaterialCategory.IznikTile;
            if (RxWoodEaves.IsMatch(combined)) return MaterialCategory.WoodEavesPainted;
            if (RxGold.IsMatch(combined)) return MaterialCategory.GoldBronzeMetal;
            if (RxIron.IsMatch(combined)) return MaterialCategory.WroughtIronMetal;
            if (RxLead.IsMatch(combined)) return MaterialCategory.LeadZincSlate;
            if (RxTerracotta.IsMatch(combined)) return MaterialCategory.TerracottaRoof;
            if (RxBrick.IsMatch(combined)) return MaterialCategory.BrickMasonry;
            if (RxMarble.IsMatch(combined)) return MaterialCategory.Marble;
            if (RxWood.IsMatch(combined)) return MaterialCategory.WoodTimber;
            if (RxCobble.IsMatch(combined)) return MaterialCategory.CobblePavingEarth;
            if (RxCutStone.IsMatch(combined)) return MaterialCategory.CutStoneAshlar;
            if (RxPlaster.IsMatch(combined)) return MaterialCategory.PlasterStucco;
            if (RxPainted.IsMatch(combined)) return MaterialCategory.PaintedAccent;

            // Physical fallback heuristics matching env-pbr.js
            if (mat != null)
            {
                if (mat.HasProperty(MetallicId) && mat.GetFloat(MetallicId) > 0.4f)
                {
                    Color c = mat.HasProperty(BaseColorId) ? mat.GetColor(BaseColorId) : Color.gray;
                    float lum = c.r * 0.299f + c.g * 0.587f + c.b * 0.114f;
                    return lum < 0.25f ? MaterialCategory.WroughtIronMetal : MaterialCategory.GoldBronzeMetal;
                }
                if (mat.HasProperty(SmoothnessId) && mat.GetFloat(SmoothnessId) > 0.75f)
                {
                    return MaterialCategory.GlassWindow;
                }
            }

            return MaterialCategory.PlasterStucco;
        }

        private static bool IsEmissive(Material mat)
        {
            if (mat == null || !mat.HasProperty(EmissionColorId)) return false;
            Color e = mat.GetColor(EmissionColorId);
            return (e.r + e.g + e.b) > 0.02f;
        }

        private static CategorySpec GetSpec(MaterialCategory cat)
        {
            return cat switch
            {
                MaterialCategory.EmissiveGlow => new CategorySpec { skip = true },
                MaterialCategory.Water => new CategorySpec { texturePrefix = null, uvScale = 0.25f, normalScale = 0.45f, smoothness = 0.85f, metallic = 0.0f },
                MaterialCategory.GlassWindow => new CategorySpec { texturePrefix = null, uvScale = 0.50f, normalScale = 0.25f, smoothness = 0.86f, metallic = 0.10f },
                MaterialCategory.FoliageGrass => new CategorySpec { texturePrefix = "ground_meadow", uvScale = 0.35f, normalScale = 0.75f, smoothness = 0.08f, metallic = 0.0f },
                MaterialCategory.IznikTile => new CategorySpec { texturePrefix = "iznik_tile", uvScale = 1.20f, normalScale = 0.75f, smoothness = 0.72f, metallic = 0.05f },
                MaterialCategory.WoodEavesPainted => new CategorySpec { texturePrefix = "wood_timber", uvScale = 0.60f, normalScale = 0.65f, smoothness = 0.28f, metallic = 0.0f },
                MaterialCategory.GoldBronzeMetal => new CategorySpec { texturePrefix = null, uvScale = 1.00f, normalScale = 0.40f, smoothness = 0.68f, metallic = 0.88f },
                MaterialCategory.WroughtIronMetal => new CategorySpec { texturePrefix = null, uvScale = 1.50f, normalScale = 0.70f, smoothness = 0.48f, metallic = 0.82f },
                MaterialCategory.LeadZincSlate => new CategorySpec { texturePrefix = "cut_stone_ashlar", uvScale = 0.45f, normalScale = 0.55f, smoothness = 0.54f, metallic = 0.55f },
                MaterialCategory.TerracottaRoof => new CategorySpec { texturePrefix = "terracotta_roof", uvScale = 0.90f, normalScale = 1.05f, smoothness = 0.18f, metallic = 0.0f },
                MaterialCategory.BrickMasonry => new CategorySpec { texturePrefix = "brick_masonry", uvScale = 0.55f, normalScale = 0.95f, smoothness = 0.12f, metallic = 0.0f },
                MaterialCategory.Marble => new CategorySpec { texturePrefix = "marble", uvScale = 0.40f, normalScale = 0.45f, smoothness = 0.58f, metallic = 0.0f },
                MaterialCategory.WoodTimber => new CategorySpec { texturePrefix = "wood_timber", uvScale = 0.65f, normalScale = 0.85f, smoothness = 0.22f, metallic = 0.0f },
                MaterialCategory.CobblePavingEarth => new CategorySpec { texturePrefix = "arnavut_kaldirimi", uvScale = 0.50f, normalScale = 1.05f, smoothness = 0.15f, metallic = 0.0f },
                MaterialCategory.CutStoneAshlar => new CategorySpec { texturePrefix = "cut_stone_ashlar", uvScale = 0.38f, normalScale = 0.95f, smoothness = 0.16f, metallic = 0.0f },
                MaterialCategory.PlasterStucco => new CategorySpec { texturePrefix = "plaster_stucco", uvScale = 0.50f, normalScale = 0.55f, smoothness = 0.18f, metallic = 0.0f },
                MaterialCategory.PaintedAccent => new CategorySpec { texturePrefix = "plaster_stucco", uvScale = 0.80f, normalScale = 0.35f, smoothness = 0.52f, metallic = 0.05f },
                _ => new CategorySpec { texturePrefix = "plaster_stucco", uvScale = 0.50f, normalScale = 0.55f, smoothness = 0.18f, metallic = 0.0f }
            };
        }

        private static TextureTriplet LoadTextureTriplet(string prefix)
        {
            if (TextureCache.TryGetValue(prefix, out TextureTriplet cached) && cached.attempted)
            {
                return cached;
            }

            var triplet = new TextureTriplet
            {
                albedo = LoadTexture(prefix + "_albedo", linear: false),
                normal = LoadTexture(prefix + "_normal", linear: true),
                attempted = true
            };

            TextureCache[prefix] = triplet;
            return triplet;
        }

        private static Texture2D LoadTexture(string baseName, bool linear)
        {
            // 1. Try Resources/PBR/<baseName>
            Texture2D tex = Resources.Load<Texture2D>("PBR/" + baseName);
            if (tex != null) return tex;

            // 2. Editor AssetDatabase fallback from Assets/Textures/PBR/<baseName>.png
#if UNITY_EDITOR
            string assetPath = "Assets/Textures/PBR/" + baseName + ".png";
            tex = AssetDatabase.LoadAssetAtPath<Texture2D>(assetPath);
            if (tex != null) return tex;
#endif

            // 3. Runtime file fallback (useful in Editor Play Mode or unpacked builds)
            string diskPath = Path.Combine(Application.dataPath, "Textures", "PBR", baseName + ".png");
            if (File.Exists(diskPath))
            {
                byte[] bytes = File.ReadAllBytes(diskPath);
                Texture2D loaded = new Texture2D(2, 2, TextureFormat.RGBA32, mipChain: true, linear: linear);
                if (loaded.LoadImage(bytes))
                {
                    loaded.name = baseName;
                    loaded.wrapMode = TextureWrapMode.Repeat;
                    loaded.filterMode = FilterMode.Trilinear;
                    loaded.anisoLevel = 8;
                    loaded.Apply(true, true);
                    return loaded;
                }
                Object.Destroy(loaded);
            }

            return null;
        }

        /// <summary>
        /// Generates world-space face-normal box-projected UVs for meshes lacking UV0,
        /// mirroring ensureBoxUVs in env-pbr.js.
        /// </summary>
        private static void EnsureBoxUVs(MeshFilter mf, float uvScale)
        {
            Mesh src = mf.sharedMesh;
            if (src == null || !src.isReadable) return;
            if (src.uv != null && src.uv.Length == src.vertexCount && src.vertexCount > 0) return;

            Vector3[] verts = src.vertices;
            Vector3[] norms = src.normals;
            if (verts == null || verts.Length == 0) return;

            Mesh meshCopy = Object.Instantiate(src);
            meshCopy.name = src.name + "_BoxUV";

            Vector2[] uvs = new Vector2[verts.Length];
            Transform tr = mf.transform;
            Vector3 lossy = tr.lossyScale;

            for (int i = 0; i < verts.Length; i++)
            {
                Vector3 v = Vector3.Scale(verts[i], lossy);
                Vector3 n = (norms != null && i < norms.Length) ? norms[i] : Vector3.up;
                float ax = Mathf.Abs(n.x);
                float ay = Mathf.Abs(n.y);
                float az = Mathf.Abs(n.z);

                if (ay >= ax && ay >= az)
                {
                    uvs[i] = new Vector2(v.x * uvScale, v.z * uvScale);
                }
                else if (ax >= az)
                {
                    uvs[i] = new Vector2(v.z * uvScale, v.y * uvScale);
                }
                else
                {
                    uvs[i] = new Vector2(v.x * uvScale, v.y * uvScale);
                }
            }

            meshCopy.uv = uvs;
            meshCopy.RecalculateTangents();
            mf.sharedMesh = meshCopy;
        }
    }
}
