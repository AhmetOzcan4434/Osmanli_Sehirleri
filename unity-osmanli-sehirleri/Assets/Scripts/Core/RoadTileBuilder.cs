using System.Collections.Generic;
using System.IO;
using UnityEngine;
using UnityEngine.Rendering;
#if UNITY_EDITOR
using UnityEditor;
#endif

namespace OsmanliSehirleri
{
    /// <summary>
    /// Marker component placed on road curb and gutter child objects so ghost previews can hide them
    /// (matching userData.isRoadCurb in tiles.js / city.js).
    /// </summary>
    public class RoadCurbMarker : MonoBehaviour
    {
    }

    /// <summary>
    /// Procedural Arnavut Kaldırımı 5x5m cobblestone tile mesh + neighbor-aware Ottoman kufeki
    /// limestone perimeter curbs and corner caps. Faithfully ports tiles.js to Unity URP.
    /// </summary>
    public static class RoadTileBuilder
    {
        public const float TileSize = GridConfig.CellSize; // 5.0m
        public const float SlabHeight = 0.08f;
        public const float CurbWidth = 0.24f;
        public const float CurbHeight = 0.115f;
        public const float EdgeLength = TileSize - 2f * CurbWidth;       // 4.52m
        public const float CurbOffset = TileSize * 0.5f - CurbWidth * 0.5f; // 2.38m

        public const string RootName = "arnavut_kaldirimi_root";
        public const string RoadBuildingId = "arnavut_kaldirimi";

        // World directions: 0=N (-Z), 1=E (+X), 2=S (+Z), 3=W (-X)
        private static readonly int[] DirDx = { 0, 1, 0, -1 };
        private static readonly int[] DirDz = { -1, 0, 1, 0 };

        // World diagonal corners between dir c and (c+1)%4: 0=NE, 1=SE, 2=SW, 3=NW
        private static readonly int[] DiagDx = { 1, 1, -1, -1 };
        private static readonly int[] DiagDz = { -1, 1, 1, -1 };

        private static Material _cobbleTopMat;
        private static Material _cobbleSideMat;
        private static Material _curbMat;
        private static Material _gutterMat;

        private static Mesh _slabMesh;
        private static Mesh _curbMeshNS;
        private static Mesh _curbMeshEW;
        private static Mesh _cornerMesh;
        private static Mesh _gutterMeshNS;
        private static Mesh _gutterMeshEW;

        /// <summary>
        /// Creates a reusable template GameObject for the 5x5m Arnavut Kaldırımı tile with
        /// neighbor-toggleable perimeter curbs (curb_0..3) and corners (corner_0..3).
        /// </summary>
        public static GameObject CreateTemplate()
        {
            EnsureMaterials();
            EnsureMeshes();

            var root = new GameObject(RootName);

            // Main cobblestone slab (5m x 0.08m x 5m), top submesh uses ArnavutKaldirimi shader/PBR
            var slabGo = new GameObject("arnavut_kaldirimi_slab");
            slabGo.transform.SetParent(root.transform, false);
            slabGo.transform.localPosition = new Vector3(0f, SlabHeight * 0.5f, 0f);

            var slabMf = slabGo.AddComponent<MeshFilter>();
            slabMf.sharedMesh = _slabMesh;

            var slabMr = slabGo.AddComponent<MeshRenderer>();
            slabMr.sharedMaterials = new[] { _cobbleSideMat, _cobbleTopMat };
            slabMr.shadowCastingMode = ShadowCastingMode.Off;
            slabMr.receiveShadows = true;

            float curbY = CurbHeight * 0.5f;

            // 4 edge curbs: 0=N (-Z), 1=E (+X), 2=S (+Z), 3=W (-X)
            var curbN = CreateCurbGroup("curb_0", _curbMeshNS, _gutterMeshNS, isZAxis: true, gutterSign: +1f);
            curbN.transform.SetParent(root.transform, false);
            curbN.transform.localPosition = new Vector3(0f, curbY, -CurbOffset);

            var curbE = CreateCurbGroup("curb_1", _curbMeshEW, _gutterMeshEW, isZAxis: false, gutterSign: -1f);
            curbE.transform.SetParent(root.transform, false);
            curbE.transform.localPosition = new Vector3(CurbOffset, curbY, 0f);

            var curbS = CreateCurbGroup("curb_2", _curbMeshNS, _gutterMeshNS, isZAxis: true, gutterSign: -1f);
            curbS.transform.SetParent(root.transform, false);
            curbS.transform.localPosition = new Vector3(0f, curbY, CurbOffset);

            var curbW = CreateCurbGroup("curb_3", _curbMeshEW, _gutterMeshEW, isZAxis: false, gutterSign: +1f);
            curbW.transform.SetParent(root.transform, false);
            curbW.transform.localPosition = new Vector3(-CurbOffset, curbY, 0f);

            // 4 corner caps: 0=NE, 1=SE, 2=SW, 3=NW
            Vector3[] cornerPositions =
            {
                new Vector3( CurbOffset, curbY, -CurbOffset),
                new Vector3( CurbOffset, curbY,  CurbOffset),
                new Vector3(-CurbOffset, curbY,  CurbOffset),
                new Vector3(-CurbOffset, curbY, -CurbOffset)
            };

            for (int c = 0; c < 4; c++)
            {
                var cornerGo = new GameObject($"corner_{c}");
                cornerGo.transform.SetParent(root.transform, false);
                cornerGo.transform.localPosition = cornerPositions[c];
                cornerGo.AddComponent<RoadCurbMarker>();

                var mf = cornerGo.AddComponent<MeshFilter>();
                mf.sharedMesh = _cornerMesh;

                var mr = cornerGo.AddComponent<MeshRenderer>();
                mr.sharedMaterial = _curbMat;
                mr.shadowCastingMode = ShadowCastingMode.Off;
                mr.receiveShadows = true;
            }

            return root;
        }

        /// <summary>
        /// Updates active state of perimeter curbs and corner caps across all placed arnavut_kaldirimi
        /// tiles so contiguous tiles fuse into seamless Ottoman cobblestone plazas and streets.
        /// </summary>
        public static void SyncRoadNeighbors(IReadOnlyList<PlacedBuilding> placed, PlacedBuilding ignoreRec = null)
        {
            if (placed == null) return;

            var roadCells = new HashSet<Vector2Int>();
            var roadRecs = new List<PlacedBuilding>();

            for (int i = 0; i < placed.Count; i++)
            {
                PlacedBuilding p = placed[i];
                if (p == null || p == ignoreRec) continue;
                if (p.type != RoadBuildingId) continue;
                if (p.instance == null || !p.instance.activeSelf) continue;

                roadCells.Add(new Vector2Int(p.x, p.z));
                roadRecs.Add(p);
            }

            bool[] hasDir = new bool[4];
            bool[] hasDiag = new bool[4];

            for (int idx = 0; idx < roadRecs.Count; idx++)
            {
                PlacedBuilding p = roadRecs[idx];
                Transform root = FindRoadRoot(p.instance.transform);
                if (root == null) continue;

                int r = CityGrid.NormalizeRot(p.rot);

                for (int d = 0; d < 4; d++)
                {
                    hasDir[d] = roadCells.Contains(new Vector2Int(p.x + DirDx[d], p.z + DirDz[d]));
                    hasDiag[d] = roadCells.Contains(new Vector2Int(p.x + DiagDx[d], p.z + DiagDz[d]));
                }

                // Local edge i points to world direction (i + r) % 4 (rotation.y = -r * 90 deg)
                for (int i = 0; i < 4; i++)
                {
                    int worldDir = (i + r) & 3;
                    Transform curb = root.Find($"curb_{i}");
                    if (curb != null)
                        curb.gameObject.SetActive(!hasDir[worldDir]);
                }

                // Local corner c sits between local edges c and (c + 1) % 4
                for (int c = 0; c < 4; c++)
                {
                    int wdA = (c + r) & 3;
                    int wdB = (c + 1 + r) & 3;
                    Transform corner = root.Find($"corner_{c}");
                    if (corner != null)
                        corner.gameObject.SetActive(!hasDir[wdA] || !hasDir[wdB] || !hasDiag[wdA]);
                }
            }
        }

        private static Transform FindRoadRoot(Transform instanceTransform)
        {
            if (instanceTransform == null) return null;
            if (instanceTransform.name == RootName) return instanceTransform;
            Transform direct = instanceTransform.Find(RootName);
            if (direct != null) return direct;

            for (int i = 0; i < instanceTransform.childCount; i++)
            {
                Transform child = instanceTransform.GetChild(i);
                if (child.name == RootName) return child;
            }
            return instanceTransform;
        }

        private static GameObject CreateCurbGroup(string name, Mesh curbMesh, Mesh gutterMesh, bool isZAxis, float gutterSign)
        {
            var group = new GameObject(name);
            group.AddComponent<RoadCurbMarker>();

            var blockGo = new GameObject("block");
            blockGo.transform.SetParent(group.transform, false);
            blockGo.AddComponent<RoadCurbMarker>();

            var blockMf = blockGo.AddComponent<MeshFilter>();
            blockMf.sharedMesh = curbMesh;

            var blockMr = blockGo.AddComponent<MeshRenderer>();
            blockMr.sharedMaterial = _curbMat;
            blockMr.shadowCastingMode = ShadowCastingMode.Off;
            blockMr.receiveShadows = true;

            var gutterGo = new GameObject("gutter");
            gutterGo.transform.SetParent(group.transform, false);
            gutterGo.AddComponent<RoadCurbMarker>();

            float gy = SlabHeight - CurbHeight * 0.5f + 0.0025f;
            float offset = CurbWidth * 0.5f + 0.038f;
            gutterGo.transform.localPosition = isZAxis
                ? new Vector3(0f, gy, gutterSign * offset)
                : new Vector3(gutterSign * offset, gy, 0f);

            var gutterMf = gutterGo.AddComponent<MeshFilter>();
            gutterMf.sharedMesh = gutterMesh;

            var gutterMr = gutterGo.AddComponent<MeshRenderer>();
            gutterMr.sharedMaterial = _gutterMat;
            gutterMr.shadowCastingMode = ShadowCastingMode.Off;
            gutterMr.receiveShadows = true;

            return group;
        }

        private static void EnsureMaterials()
        {
            if (_cobbleTopMat != null && _cobbleSideMat != null && _curbMat != null && _gutterMat != null)
                return;

            Shader urpLit = Shader.Find("Universal Render Pipeline/Lit") ?? Shader.Find("Standard");
            Shader cobbleShader = Shader.Find("OsmanliSehirleri/ArnavutKaldirimi") ?? urpLit;

            Texture2D cobbleAlbedo = LoadPbrTexture("arnavut_kaldirimi_albedo");
            Texture2D cobbleNormal = LoadPbrTexture("arnavut_kaldirimi_normal", isNormal: true);
            Texture2D cobbleRough = LoadPbrTexture("arnavut_kaldirimi_roughness");

            if (cobbleAlbedo == null)
                cobbleAlbedo = CreateFallbackCobbleTexture();

            _cobbleTopMat = new Material(cobbleShader) { name = "Mat_ArnavutKaldirimi_Top" };
            SetBaseColor(_cobbleTopMat, Color.white);
            if (cobbleAlbedo != null) _cobbleTopMat.SetTexture("_BaseMap", cobbleAlbedo);
            if (cobbleNormal != null)
            {
                _cobbleTopMat.SetTexture("_BumpMap", cobbleNormal);
                if (_cobbleTopMat.HasProperty("_BumpScale")) _cobbleTopMat.SetFloat("_BumpScale", 1.2f);
                _cobbleTopMat.EnableKeyword("_NORMALMAP");
            }
            if (cobbleRough != null && _cobbleTopMat.HasProperty("_RoughnessMap"))
            {
                _cobbleTopMat.SetTexture("_RoughnessMap", cobbleRough);
            }
            if (_cobbleTopMat.HasProperty("_Smoothness")) _cobbleTopMat.SetFloat("_Smoothness", 0.35f);
            if (_cobbleTopMat.HasProperty("_Metallic")) _cobbleTopMat.SetFloat("_Metallic", 0.03f);

            _cobbleSideMat = new Material(urpLit) { name = "Mat_ArnavutKaldirimi_Side" };
            SetBaseColor(_cobbleSideMat, new Color(0.294f, 0.278f, 0.255f, 1f));
            if (_cobbleSideMat.HasProperty("_Smoothness")) _cobbleSideMat.SetFloat("_Smoothness", 0.08f);
            if (_cobbleSideMat.HasProperty("_Metallic")) _cobbleSideMat.SetFloat("_Metallic", 0.02f);

            // Dressed Ottoman limestone curb (kufeki tasi #cfc7b9)
            Texture2D curbAlbedo = LoadPbrTexture("cut_stone_ashlar_albedo");
            Texture2D curbNormal = LoadPbrTexture("cut_stone_ashlar_normal", isNormal: true);
            _curbMat = new Material(urpLit) { name = "Mat_OttomanCurb_Kufeki" };
            SetBaseColor(_curbMat, new Color(0.812f, 0.780f, 0.725f, 1f));
            if (curbAlbedo != null)
            {
                _curbMat.SetTexture("_BaseMap", curbAlbedo);
                _curbMat.SetTextureScale("_BaseMap", new Vector2(3f, 0.5f));
            }
            if (curbNormal != null)
            {
                _curbMat.SetTexture("_BumpMap", curbNormal);
                if (_curbMat.HasProperty("_BumpScale")) _curbMat.SetFloat("_BumpScale", 0.85f);
                _curbMat.EnableKeyword("_NORMALMAP");
            }
            if (_curbMat.HasProperty("_Smoothness")) _curbMat.SetFloat("_Smoothness", 0.22f);
            if (_curbMat.HasProperty("_Metallic")) _curbMat.SetFloat("_Metallic", 0.02f);

            // Subtle dark gutter seam strip
            _gutterMat = new Material(urpLit) { name = "Mat_RoadGutter" };
            SetBaseColor(_gutterMat, new Color(0.118f, 0.106f, 0.090f, 1f));
            if (_gutterMat.HasProperty("_Smoothness")) _gutterMat.SetFloat("_Smoothness", 0.05f);
            if (_gutterMat.HasProperty("_Metallic")) _gutterMat.SetFloat("_Metallic", 0.0f);
        }

        private static void SetBaseColor(Material mat, Color color)
        {
            if (mat.HasProperty("_BaseColor")) mat.SetColor("_BaseColor", color);
            else if (mat.HasProperty("_Color")) mat.SetColor("_Color", color);
        }

        private static Texture2D LoadPbrTexture(string baseName, bool isNormal = false)
        {
            Texture2D tex = Resources.Load<Texture2D>($"PBR/{baseName}");
            if (tex != null) return tex;

#if UNITY_EDITOR
            string assetPath = $"Assets/Textures/PBR/{baseName}.png";
            tex = AssetDatabase.LoadAssetAtPath<Texture2D>(assetPath);
            if (tex != null) return tex;
#endif

            string diskPath = Path.Combine(Application.dataPath, "Textures", "PBR", baseName + ".png");
            if (File.Exists(diskPath))
            {
                byte[] bytes = File.ReadAllBytes(diskPath);
                tex = new Texture2D(2, 2, TextureFormat.RGBA32, true, isNormal);
                if (tex.LoadImage(bytes))
                {
                    tex.wrapMode = TextureWrapMode.Repeat;
                    tex.filterMode = FilterMode.Trilinear;
                    tex.anisoLevel = 8;
                    tex.name = baseName;
                    return tex;
                }
            }

            return null;
        }

        private static Texture2D CreateFallbackCobbleTexture()
        {
            const int size = 256;
            const int cells = 12;
            var tex = new Texture2D(size, size, TextureFormat.RGBA32, true)
            {
                name = "Fallback_ArnavutKaldirimi",
                wrapMode = TextureWrapMode.Repeat,
                filterMode = FilterMode.Trilinear,
                anisoLevel = 8
            };

            var pixels = new Color32[size * size];
            for (int y = 0; y < size; y++)
            {
                float fy = (float)y / size * cells;
                int iy = Mathf.FloorToInt(fy);
                float ty = fy - iy;
                float stagger = (iy & 1) * 0.5f;

                for (int x = 0; x < size; x++)
                {
                    float fx = (float)x / size * cells + stagger;
                    int ix = Mathf.FloorToInt(fx);
                    float tx = fx - ix;

                    float edge = Mathf.Min(Mathf.Min(tx, 1f - tx), Mathf.Min(ty, 1f - ty));
                    bool isMortar = edge < 0.08f;

                    int h = ((ix * 73856093) ^ (iy * 19349663)) & 0xFF;
                    float shade = 0.42f + (h / 255f) * 0.18f;

                    Color c = isMortar
                        ? new Color(0.25f, 0.23f, 0.20f, 1f)
                        : new Color(shade, shade * 0.97f, shade * 0.93f, 1f);
                    pixels[y * size + x] = c;
                }
            }

            tex.SetPixels32(pixels);
            tex.Apply(true);
            return tex;
        }

        private static void EnsureMeshes()
        {
            if (_slabMesh != null) return;

            _slabMesh = BuildTwoSubmeshBox(TileSize, SlabHeight, TileSize);
            _curbMeshNS = BuildBoxMesh(EdgeLength, CurbHeight, CurbWidth);
            _curbMeshEW = BuildBoxMesh(CurbWidth, CurbHeight, EdgeLength);
            _cornerMesh = BuildBoxMesh(CurbWidth, CurbHeight, CurbWidth);
            _gutterMeshNS = BuildBoxMesh(EdgeLength, 0.004f, 0.075f);
            _gutterMeshEW = BuildBoxMesh(0.075f, 0.004f, EdgeLength);
        }

        /// <summary>
        /// Builds a box with submesh 0 = sides/bottom and submesh 1 = top (+Y) face with 0..1 UVs.
        /// </summary>
        private static Mesh BuildTwoSubmeshBox(float w, float h, float d)
        {
            float hx = w * 0.5f;
            float hy = h * 0.5f;
            float hz = d * 0.5f;

            var verts = new Vector3[24];
            var norms = new Vector3[24];
            var uvs = new Vector2[24];
            var sideTris = new List<int>(30);
            var topTris = new List<int>(6);

            int v = 0;

            void AddFace(Vector3 p0, Vector3 p1, Vector3 p2, Vector3 p3, Vector3 n, List<int> targetTris)
            {
                verts[v] = p0; norms[v] = n; uvs[v] = new Vector2(0f, 0f);
                verts[v + 1] = p1; norms[v + 1] = n; uvs[v + 1] = new Vector2(1f, 0f);
                verts[v + 2] = p2; norms[v + 2] = n; uvs[v + 2] = new Vector2(1f, 1f);
                verts[v + 3] = p3; norms[v + 3] = n; uvs[v + 3] = new Vector2(0f, 1f);

                targetTris.Add(v);
                targetTris.Add(v + 2);
                targetTris.Add(v + 1);
                targetTris.Add(v);
                targetTris.Add(v + 3);
                targetTris.Add(v + 2);
                v += 4;
            }

            // Top (+Y) -> submesh 1
            AddFace(
                new Vector3(-hx, hy, -hz),
                new Vector3( hx, hy, -hz),
                new Vector3( hx, hy,  hz),
                new Vector3(-hx, hy,  hz),
                Vector3.up, topTris);

            // Bottom (-Y)
            AddFace(
                new Vector3(-hx, -hy,  hz),
                new Vector3( hx, -hy,  hz),
                new Vector3( hx, -hy, -hz),
                new Vector3(-hx, -hy, -hz),
                Vector3.down, sideTris);

            // North (-Z)
            AddFace(
                new Vector3( hx, -hy, -hz),
                new Vector3(-hx, -hy, -hz),
                new Vector3(-hx,  hy, -hz),
                new Vector3( hx,  hy, -hz),
                Vector3.back, sideTris);

            // South (+Z)
            AddFace(
                new Vector3(-hx, -hy, hz),
                new Vector3( hx, -hy, hz),
                new Vector3( hx,  hy, hz),
                new Vector3(-hx,  hy, hz),
                Vector3.forward, sideTris);

            // East (+X)
            AddFace(
                new Vector3(hx, -hy,  hz),
                new Vector3(hx, -hy, -hz),
                new Vector3(hx,  hy, -hz),
                new Vector3(hx,  hy,  hz),
                Vector3.right, sideTris);

            // West (-X)
            AddFace(
                new Vector3(-hx, -hy, -hz),
                new Vector3(-hx, -hy,  hz),
                new Vector3(-hx,  hy,  hz),
                new Vector3(-hx,  hy, -hz),
                Vector3.left, sideTris);

            var mesh = new Mesh { name = "ArnavutKaldirimi_SlabMesh" };
            mesh.vertices = verts;
            mesh.normals = norms;
            mesh.uv = uvs;
            mesh.subMeshCount = 2;
            mesh.SetTriangles(sideTris, 0);
            mesh.SetTriangles(topTris, 1);
            mesh.RecalculateBounds();
            mesh.RecalculateTangents();
            return mesh;
        }

        private static Mesh BuildBoxMesh(float w, float h, float d)
        {
            Mesh twoSub = BuildTwoSubmeshBox(w, h, d);
            var combined = new List<int>(36);
            combined.AddRange(twoSub.GetTriangles(0));
            combined.AddRange(twoSub.GetTriangles(1));

            var mesh = new Mesh { name = $"RoadBox_{w:0.##}x{h:0.##}x{d:0.##}" };
            mesh.vertices = twoSub.vertices;
            mesh.normals = twoSub.normals;
            mesh.uv = twoSub.uv;
            mesh.tangents = twoSub.tangents;
            mesh.SetTriangles(combined, 0);
            mesh.RecalculateBounds();
            Object.DestroyImmediate(twoSub);
            return mesh;
        }
    }
}
