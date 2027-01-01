using System;
using System.Collections.Generic;
using UnityEngine;

namespace OsmanliSehirleri
{
    /// <summary>
    /// Runtime record for a building or road tile placed on the city grid.
    /// </summary>
    public class PlacedBuilding
    {
        public int uid;
        public string type;
        public int x;
        public int z;
        public int rot;
        public GameObject instance;
    }

    /// <summary>
    /// 160x160 city grid occupancy map, bounds & waterborne validation,
    /// rotated footprint math, cell <-> world XZ conversion (matching Three.js city.js),
    /// and JSON serialization compatible with sehir-baslangic.json.
    /// </summary>
    public class CityGrid : MonoBehaviour
    {
        /// <summary>
        /// Extra cell margin outside the 160x160 island allowed for waterborne structures (e.g. Kız Kulesi).
        /// Matches SEA_MARGIN = 40 in city.js.
        /// </summary>
        public const int SeaMargin = 40;

        private readonly List<PlacedBuilding> _placed = new List<PlacedBuilding>();
        private readonly Dictionary<Vector2Int, PlacedBuilding> _cellOccupancy = new Dictionary<Vector2Int, PlacedBuilding>();
        private int _nextUid = 1;

        public IReadOnlyList<PlacedBuilding> Placed => _placed;
        public int Count => _placed.Count;

        public event Action OnGridChanged;

        public static int NormalizeRot(int rot)
        {
            return ((rot % 4) + 4) % 4;
        }

        public static bool GetDimensions(string type, int rot, out int w, out int d)
        {
            if (!BuildingCatalog.TryGet(type, out BuildingDef def))
            {
                w = 1;
                d = 1;
                return false;
            }
            GetDimensions(def, rot, out w, out d);
            return true;
        }

        public static void GetDimensions(BuildingDef def, int rot, out int w, out int d)
        {
            int r = NormalizeRot(rot);
            if ((r & 1) == 1)
            {
                w = def.footprintD;
                d = def.footprintW;
            }
            else
            {
                w = def.footprintW;
                d = def.footprintD;
            }
        }

        public static bool IsInBounds(string type, int x, int z, int w, int d)
        {
            if (!BuildingCatalog.TryGet(type, out BuildingDef def))
                return false;

            if (def.waterborne)
            {
                return x >= -SeaMargin &&
                       z >= -SeaMargin &&
                       x + w <= GridConfig.Cols + SeaMargin &&
                       z + d <= GridConfig.Rows + SeaMargin;
            }

            return x >= 0 &&
                   z >= 0 &&
                   x + w <= GridConfig.Cols &&
                   z + d <= GridConfig.Rows;
        }

        public bool Overlaps(int x, int z, int w, int d, PlacedBuilding ignore = null)
        {
            for (int cx = x; cx < x + w; cx++)
            {
                for (int cz = z; cz < z + d; cz++)
                {
                    if (_cellOccupancy.TryGetValue(new Vector2Int(cx, cz), out PlacedBuilding existing))
                    {
                        if (existing != ignore)
                            return true;
                    }
                }
            }
            return false;
        }

        public bool IsValidPlacement(string type, int x, int z, int rot, PlacedBuilding ignore = null)
        {
            if (!GetDimensions(type, rot, out int w, out int d))
                return false;

            return IsInBounds(type, x, z, w, d) && !Overlaps(x, z, w, d, ignore);
        }

        /// <summary>
        /// Converts a grid origin (x, z) and rotated footprint (w, d) to world-space center on y = 0.
        /// Matches city.js: ((x + w / 2) * CELL, 0, (z + d / 2) * CELL).
        /// </summary>
        public static Vector3 CellToWorldCenter(int x, int z, int w, int d)
        {
            return new Vector3(
                (x + w * 0.5f) * GridConfig.CellSize,
                0f,
                (z + d * 0.5f) * GridConfig.CellSize
            );
        }

        /// <summary>
        /// Converts a world-space point to the building's top-left origin cell so the building centers on the cursor.
        /// Matches city.js originFor().
        /// </summary>
        public static Vector2Int WorldToOriginCell(Vector3 worldPos, string type, int rot)
        {
            GetDimensions(type, rot, out int w, out int d);
            int ox = Mathf.RoundToInt(worldPos.x / GridConfig.CellSize - w * 0.5f);
            int oz = Mathf.RoundToInt(worldPos.z / GridConfig.CellSize - d * 0.5f);
            return new Vector2Int(ox, oz);
        }

        /// <summary>
        /// Converts a world-space XZ point to the containing integer cell index.
        /// </summary>
        public static Vector2Int WorldToCell(Vector3 worldPos)
        {
            return new Vector2Int(
                Mathf.FloorToInt(worldPos.x / GridConfig.CellSize),
                Mathf.FloorToInt(worldPos.z / GridConfig.CellSize)
            );
        }

        /// <summary>
        /// Converts a quarter-turn rotation index (0..3) to Unity world rotation.
        /// Matches city.js rotation.y = -r * Math.PI / 2 so local edge i maps to world dir (i + r) % 4.
        /// </summary>
        public static Quaternion RotToQuaternion(int rot)
        {
            return Quaternion.Euler(0f, -NormalizeRot(rot) * 90f, 0f);
        }

        /// <summary>
        /// Positions and rotates a GameObject to match the given grid cell and rotation.
        /// </summary>
        public static void ApplyTransform(Transform target, string type, int x, int z, int rot)
        {
            if (target == null) return;
            GetDimensions(type, rot, out int w, out int d);
            target.position = CellToWorldCenter(x, z, w, d);
            target.rotation = RotToQuaternion(rot);
        }

        public PlacedBuilding GetBuildingAtCell(int cx, int cz)
        {
            _cellOccupancy.TryGetValue(new Vector2Int(cx, cz), out PlacedBuilding rec);
            return rec;
        }

        public PlacedBuilding GetBuildingAtWorldPos(Vector3 worldPos)
        {
            Vector2Int cell = WorldToCell(worldPos);
            return GetBuildingAtCell(cell.x, cell.y);
        }

        public PlacedBuilding Register(string type, int x, int z, int rot, GameObject instance)
        {
            int normRot = NormalizeRot(rot);
            var rec = new PlacedBuilding
            {
                uid = _nextUid++,
                type = type,
                x = x,
                z = z,
                rot = normRot,
                instance = instance
            };

            _placed.Add(rec);
            OccupyCells(rec);
            OnGridChanged?.Invoke();
            return rec;
        }

        public bool Unregister(PlacedBuilding rec)
        {
            if (rec == null) return false;
            if (!_placed.Remove(rec)) return false;

            ReleaseCells(rec);
            OnGridChanged?.Invoke();
            return true;
        }

        public void Move(PlacedBuilding rec, int newX, int newZ, int newRot)
        {
            if (rec == null) return;
            ReleaseCells(rec);
            rec.x = newX;
            rec.z = newZ;
            rec.rot = NormalizeRot(newRot);
            OccupyCells(rec);

            if (rec.instance != null)
            {
                ApplyTransform(rec.instance.transform, rec.type, rec.x, rec.z, rec.rot);
            }

            OnGridChanged?.Invoke();
        }

        public void Clear()
        {
            _placed.Clear();
            _cellOccupancy.Clear();
            OnGridChanged?.Invoke();
        }

        public CitySaveData ToSaveData()
        {
            var data = new CitySaveData
            {
                version = 1,
                grid = new GridMeta
                {
                    cols = GridConfig.Cols,
                    rows = GridConfig.Rows,
                    cellSize = GridConfig.CellSize
                },
                buildings = new List<PlacedBuildingRecord>(_placed.Count)
            };

            for (int i = 0; i < _placed.Count; i++)
            {
                PlacedBuilding p = _placed[i];
                data.buildings.Add(new PlacedBuildingRecord
                {
                    type = p.type,
                    x = p.x,
                    z = p.z,
                    rot = p.rot
                });
            }

            return data;
        }

        public string ToJson(bool prettyPrint = false)
        {
            return JsonUtility.ToJson(ToSaveData(), prettyPrint);
        }

        public static CitySaveData ParseSaveData(string json)
        {
            if (string.IsNullOrWhiteSpace(json))
                return null;

            return JsonUtility.FromJson<CitySaveData>(json);
        }

        private void OccupyCells(PlacedBuilding rec)
        {
            GetDimensions(rec.type, rec.rot, out int w, out int d);
            for (int cx = rec.x; cx < rec.x + w; cx++)
            {
                for (int cz = rec.z; cz < rec.z + d; cz++)
                {
                    _cellOccupancy[new Vector2Int(cx, cz)] = rec;
                }
            }
        }

        private void ReleaseCells(PlacedBuilding rec)
        {
            GetDimensions(rec.type, rec.rot, out int w, out int d);
            for (int cx = rec.x; cx < rec.x + w; cx++)
            {
                for (int cz = rec.z; cz < rec.z + d; cz++)
                {
                    var key = new Vector2Int(cx, cz);
                    if (_cellOccupancy.TryGetValue(key, out PlacedBuilding current) && current == rec)
                    {
                        _cellOccupancy.Remove(key);
                    }
                }
            }
        }
    }
}
