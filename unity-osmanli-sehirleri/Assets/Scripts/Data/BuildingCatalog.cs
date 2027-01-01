using System;
using System.Collections.Generic;

namespace OsmanliSehirleri
{
    public static class GridConfig
    {
        public const float CellSize = 5f;
        public const int Cols = 160;
        public const int Rows = 160;
        public const float MapWidth = Cols * CellSize;
        public const float MapHeight = Rows * CellSize;
    }

    [Serializable]
    public class BuildingDef
    {
        public string id;
        public string name;
        /// <summary>
        /// Filename under Assets/StreamingAssets/Models/ (e.g. "kiz_kulesi.glb"), or null for procedural tiles.
        /// </summary>
        public string glbFile;
        public int footprintW;
        public int footprintD;
        public float scale = 1f;
        public string category;
        public bool waterborne;
        public bool procedural;
        public bool paintable;
        public bool castShadow = true;
        public string[] hideNodePatterns;
        public string description;
    }

    public static class BuildingCatalog
    {
        public static readonly BuildingDef[] All = new BuildingDef[]
        {
            new BuildingDef
            {
                id = "kiz_kulesi",
                name = "Kız Kulesi",
                glbFile = "kiz_kulesi.glb",
                footprintW = 8,
                footprintD = 7,
                scale = 1.0f,
                category = "landmark",
                waterborne = true,
                procedural = false,
                paintable = false,
                castShadow = true,
                hideNodePatterns = new[] { "^bosphorus_" },
                description = "Üsküdar açıklarındaki ikonik kule."
            },
            new BuildingDef
            {
                id = "zeyrek_evi",
                name = "Zeyrek Evi",
                glbFile = "zeyrek_evi.glb",
                footprintW = 2,
                footprintD = 2,
                scale = 1.0f,
                category = "house",
                waterborne = false,
                procedural = false,
                paintable = false,
                castShadow = true,
                hideNodePatterns = new[] { "^street_cobble_apron$", "^street_stone_curb$" },
                description = "Tarihi ahşap köşk (cumbalı Osmanlı evi)."
            },
            new BuildingDef
            {
                id = "safranbolu_konagi",
                name = "Safranbolu Konağı",
                glbFile = "safranbolu_konagi.glb",
                footprintW = 4,
                footprintD = 4,
                scale = 1.0f,
                category = "house",
                waterborne = false,
                procedural = false,
                paintable = false,
                castShadow = true,
                hideNodePatterns = new[] { "^garden_" },
                description = "Çift cumbalı, payandalı ve alaturka kiremit çatılı tarihi Safranbolu konağı."
            },
            new BuildingDef
            {
                id = "topkapi_sarayi",
                name = "Topkapı Sarayı",
                glbFile = "topkapi_sarayi.glb",
                footprintW = 50,
                footprintD = 28,
                scale = 1.0f,
                category = "palace",
                waterborne = false,
                procedural = false,
                paintable = false,
                castShadow = true,
                hideNodePatterns = Array.Empty<string>(),
                description = "Sarayburnu'ndaki saray külliyesi (avlular, harem, sur)."
            },
            new BuildingDef
            {
                id = "ishak_pasa_sarayi",
                name = "İshak Paşa Sarayı",
                glbFile = "ishak_pasa_sarayi.glb",
                footprintW = 24,
                footprintD = 10,
                scale = 1.0f,
                category = "palace",
                waterborne = false,
                procedural = false,
                paintable = false,
                castShadow = true,
                hideNodePatterns = Array.Empty<string>(),
                description = "Doğubayazıt'taki iki avlulu, taç kapılı, almaşık minareli ve konik külahlı türbeli tarihi saray külliyesi."
            },
            new BuildingDef
            {
                id = "izmir_saat_kulesi",
                name = "İzmir Saat Kulesi",
                glbFile = "izmir_saat_kulesi.glb",
                footprintW = 2,
                footprintD = 2,
                scale = 1.0f,
                category = "landmark",
                waterborne = false,
                procedural = false,
                paintable = false,
                castShadow = true,
                hideNodePatterns = Array.Empty<string>(),
                description = "Konak Meydanı'ndaki 25 m yüksekliğinde, dört çeşmeli mermer kaideli, revaklı ve sekizgen gövdeli tarihi saat kulesi."
            },
            new BuildingDef
            {
                id = "sultanahmet_camii",
                name = "Sultanahmet Camii",
                glbFile = "sultanahmet_camii.glb",
                footprintW = 14,
                footprintD = 26,
                scale = 1.0f,
                category = "mosque",
                waterborne = false,
                procedural = false,
                paintable = false,
                castShadow = true,
                hideNodePatterns = Array.Empty<string>(),
                description = "İstanbul'daki altı minareli (16 şerefeli), kademeli kubbeli, 30 kubbeli revaklı avlulu ve altıgen şadırvanlı tarihi selatin camii."
            },
            new BuildingDef
            {
                id = "arnavut_kaldirimi",
                name = "Arnavut Kaldırımı",
                glbFile = null,
                footprintW = 1,
                footprintD = 1,
                scale = 1.0f,
                category = "road",
                waterborne = false,
                procedural = true,
                paintable = true,
                castShadow = false,
                hideNodePatterns = Array.Empty<string>(),
                description = "Geleneksel taş döşeli Arnavut kaldırımı yol/zemin karosu (1×1 hücre, 5×5 m)."
            }
        };

        private static readonly Dictionary<string, BuildingDef> ById = BuildLookup();

        private static Dictionary<string, BuildingDef> BuildLookup()
        {
            var dict = new Dictionary<string, BuildingDef>(All.Length, StringComparer.Ordinal);
            for (int i = 0; i < All.Length; i++)
            {
                dict[All[i].id] = All[i];
            }
            return dict;
        }

        public static bool TryGet(string id, out BuildingDef def)
        {
            if (string.IsNullOrEmpty(id))
            {
                def = null;
                return false;
            }
            return ById.TryGetValue(id, out def);
        }
    }
}
