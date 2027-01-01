using System;
using System.Collections.Generic;

namespace OsmanliSehirleri
{
    [Serializable]
    public class PlacedBuildingRecord
    {
        public string type;
        public int x;
        public int z;
        public int rot;
    }

    [Serializable]
    public class GridMeta
    {
        public int cols = GridConfig.Cols;
        public int rows = GridConfig.Rows;
        public float cellSize = GridConfig.CellSize;
    }

    [Serializable]
    public class CitySaveData
    {
        public int version = 1;
        public GridMeta grid = new GridMeta();
        public List<PlacedBuildingRecord> buildings = new List<PlacedBuildingRecord>();
    }
}
