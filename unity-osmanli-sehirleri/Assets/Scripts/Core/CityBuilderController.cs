using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.EventSystems;
using UnityEngine.Rendering;

namespace OsmanliSehirleri
{
    public enum BuilderTool
    {
        Place,
        Move,
        Delete
    }

    public enum StatusKind
    {
        Normal,
        Ok,
        Bad
    }

    /// <summary>
    /// SimCity-style interactive city builder controller:
    /// Place / Move / Delete tools (1/2/3), R rotate 90 deg, Esc cancel, Del delete hovered,
    /// Ctrl+Z undo, translucent green/red ghost preview, footprint quad highlight,
    /// and click-and-drag Bresenham painting for roads & erasing.
    /// </summary>
    public class CityBuilderController : MonoBehaviour
    {
        [Header("References")]
        public CityGrid cityGrid;
        public CityLoader cityLoader;
        public CityCameraController cameraController;
        public Camera mainCamera;

        public BuilderTool CurrentTool { get; private set; } = BuilderTool.Place;
        public string SelectedBuildingId { get; private set; } = "kiz_kulesi";
        public int CurrentRotation { get; private set; }
        public PlacedBuilding HoveredBuilding { get; private set; }

        public event Action<string, StatusKind> OnStatusChanged;
        public event Action OnSelectionChanged;

        private static readonly Color GhostOkColor = new Color(0.20f, 1.00f, 0.53f, 0.55f);
        private static readonly Color GhostBadColor = new Color(1.00f, 0.23f, 0.23f, 0.55f);
        private static readonly Color FootprintOkColor = new Color(0.20f, 1.00f, 0.53f, 0.40f);
        private static readonly Color FootprintBadColor = new Color(1.00f, 0.23f, 0.23f, 0.42f);
        private static readonly Color FootprintMoveColor = new Color(1.00f, 0.82f, 0.23f, 0.42f);

        private readonly Plane _groundPlane = new Plane(Vector3.up, Vector3.zero);
        private readonly Stack<UndoRecord> _undoStack = new Stack<UndoRecord>();

        private Material _ghostOkMat;
        private Material _ghostBadMat;
        private Material _footprintMat;

        private GameObject _ghostObj;
        private string _ghostType;
        private Renderer[] _ghostRenderers;
        private Vector2Int _ghostCell;
        private bool _ghostValid;

        private GameObject _footprintQuad;
        private PlacedBuilding _moving;
        private Vector3? _cursorWorld;

        private bool _isPainting;
        private Vector2Int? _lastPaintCell;

        private enum UndoKind { Place, Delete, Move }

        private struct UndoRecord
        {
            public UndoKind kind;
            public PlacedBuilding building;
            public string type;
            public int oldX;
            public int oldZ;
            public int oldRot;
        }

        private void Awake()
        {
            if (cityGrid == null) cityGrid = GetComponent<CityGrid>();
            if (cityLoader == null) cityLoader = GetComponent<CityLoader>();
            if (mainCamera == null) mainCamera = Camera.main;
            if (cameraController == null && mainCamera != null)
                cameraController = mainCamera.GetComponent<CityCameraController>();

            if (BuildingCatalog.All.Length > 0)
                SelectedBuildingId = BuildingCatalog.All[0].id;

            CreatePreviewResources();
        }

        private void OnEnable()
        {
            if (cityLoader != null)
                cityLoader.OnTemplatesReady += HandleTemplatesReady;
        }

        private void OnDisable()
        {
            if (cityLoader != null)
                cityLoader.OnTemplatesReady -= HandleTemplatesReady;
        }

        private void OnDestroy()
        {
            if (_ghostOkMat != null) Destroy(_ghostOkMat);
            if (_ghostBadMat != null) Destroy(_ghostBadMat);
            if (_footprintMat != null) Destroy(_footprintMat);
            if (_ghostObj != null) Destroy(_ghostObj);
            if (_footprintQuad != null) Destroy(_footprintQuad);
        }

        private void HandleTemplatesReady()
        {
            UpdatePreview();
        }

        private void Update()
        {
            if (cityLoader == null || !cityLoader.IsReady)
                return;

            if (cameraController != null && cameraController.IsFirstPerson)
            {
                StopPainting();
                ClearGhost();
                HoveredBuilding = null;
                return;
            }

            HandleHotkeys();

            bool overUI = EventSystem.current != null && EventSystem.current.IsPointerOverGameObject();
            if (overUI)
            {
                if (_isPainting && !Input.GetMouseButton(0))
                    StopPainting();
                return;
            }

            UpdateCursorWorld();
            UpdatePreview();
            HandlePointerInput();
        }

        private void HandleHotkeys()
        {
            bool ctrl = Input.GetKey(KeyCode.LeftControl) || Input.GetKey(KeyCode.RightControl) ||
                        Input.GetKey(KeyCode.LeftCommand) || Input.GetKey(KeyCode.RightCommand);

            if (ctrl && Input.GetKeyDown(KeyCode.Z))
            {
                Undo();
                return;
            }

            if (Input.GetKeyDown(KeyCode.R))
            {
                RotateSelection();
            }
            else if (Input.GetKeyDown(KeyCode.Escape))
            {
                CancelAction();
            }
            else if (Input.GetKeyDown(KeyCode.Alpha1))
            {
                SetTool(BuilderTool.Place);
            }
            else if (Input.GetKeyDown(KeyCode.Alpha2))
            {
                SetTool(BuilderTool.Move);
            }
            else if (Input.GetKeyDown(KeyCode.Alpha3))
            {
                SetTool(BuilderTool.Delete);
            }
            else if (Input.GetKeyDown(KeyCode.Delete) || Input.GetKeyDown(KeyCode.Backspace))
            {
                if (HoveredBuilding != null)
                {
                    DeleteBuildingWithUndo(HoveredBuilding);
                    HoveredBuilding = null;
                    UpdatePreview();
                }
            }
        }

        private void HandlePointerInput()
        {
            if (Input.GetMouseButtonDown(0))
            {
                if (_cursorWorld.HasValue && (IsPaintMode() || IsEraseMode()))
                {
                    _isPainting = true;
                    Vector2Int? cell = GetPaintTargetCell();
                    if (cell.HasValue)
                    {
                        PaintAtCell(cell.Value.x, cell.Value.y);
                        _lastPaintCell = cell.Value;
                        UpdatePreview();
                    }
                }
                else
                {
                    PerformSingleClick();
                }
            }
            else if (Input.GetMouseButton(0) && _isPainting)
            {
                if (!IsPaintMode() && !IsEraseMode())
                {
                    StopPainting();
                    return;
                }

                Vector2Int? cell = GetPaintTargetCell();
                if (!cell.HasValue) return;

                if (!_lastPaintCell.HasValue)
                {
                    PaintAtCell(cell.Value.x, cell.Value.y);
                    _lastPaintCell = cell.Value;
                    UpdatePreview();
                }
                else if (cell.Value != _lastPaintCell.Value)
                {
                    List<Vector2Int> steps = BresenhamCells(_lastPaintCell.Value.x, _lastPaintCell.Value.y, cell.Value.x, cell.Value.y);
                    for (int i = 0; i < steps.Count; i++)
                    {
                        PaintAtCell(steps[i].x, steps[i].y);
                    }
                    _lastPaintCell = cell.Value;
                    UpdatePreview();
                }
            }
            else if (Input.GetMouseButtonUp(0))
            {
                if (_isPainting)
                {
                    StopPainting();
                    UpdatePreview();
                }
            }
        }

        public void SetTool(BuilderTool tool)
        {
            StopPainting();
            if (_moving != null)
                CancelAction();

            CurrentTool = tool;
            OnSelectionChanged?.Invoke();
            UpdatePreview();
        }

        public void SelectBuilding(string buildingId)
        {
            if (!BuildingCatalog.TryGet(buildingId, out _)) return;

            StopPainting();
            if (_moving != null)
                CancelAction();

            SelectedBuildingId = buildingId;
            CurrentTool = BuilderTool.Place;
            OnSelectionChanged?.Invoke();
            UpdatePreview();
        }

        public void RotateSelection()
        {
            CurrentRotation = (CurrentRotation + 1) % 4;
            OnSelectionChanged?.Invoke();
            UpdatePreview();
        }

        public void CancelAction()
        {
            StopPainting();
            if (_moving != null)
            {
                bool wasRoad = _moving.type == RoadTileBuilder.RoadBuildingId;
                if (_moving.instance != null)
                    _moving.instance.SetActive(true);
                _moving = null;
                if (wasRoad && cityGrid != null)
                    RoadTileBuilder.SyncRoadNeighbors(cityGrid.Placed);
            }
            UpdatePreview();
        }

        public void ClearUndoHistory()
        {
            _undoStack.Clear();
        }

        public void Undo()
        {
            CancelAction();

            while (_undoStack.Count > 0)
            {
                UndoRecord rec = _undoStack.Pop();

                if (rec.kind == UndoKind.Place)
                {
                    if (rec.building != null && rec.building.instance != null)
                    {
                        cityLoader.RemoveBuilding(rec.building);
                        EmitStatus("Son yerleştirme geri alındı", StatusKind.Normal);
                        UpdatePreview();
                        return;
                    }
                }
                else if (rec.kind == UndoKind.Delete)
                {
                    if (cityGrid.IsValidPlacement(rec.type, rec.oldX, rec.oldZ, rec.oldRot))
                    {
                        cityLoader.SpawnBuilding(rec.type, rec.oldX, rec.oldZ, rec.oldRot);
                        EmitStatus("Silinen yapı geri yüklendi", StatusKind.Ok);
                        UpdatePreview();
                        return;
                    }
                }
                else if (rec.kind == UndoKind.Move)
                {
                    if (rec.building != null && rec.building.instance != null &&
                        cityGrid.IsValidPlacement(rec.building.type, rec.oldX, rec.oldZ, rec.oldRot, rec.building))
                    {
                        cityGrid.Move(rec.building, rec.oldX, rec.oldZ, rec.oldRot);
                        if (rec.building.type == RoadTileBuilder.RoadBuildingId)
                            RoadTileBuilder.SyncRoadNeighbors(cityGrid.Placed);
                        EmitStatus("Taşıma geri alındı", StatusKind.Normal);
                        UpdatePreview();
                        return;
                    }
                }
            }

            EmitStatus("Geri alınacak işlem yok", StatusKind.Normal);
        }

        private void PerformSingleClick()
        {
            if (!_cursorWorld.HasValue) return;

            if (CurrentTool == BuilderTool.Place)
            {
                UpdatePreview();
                if (_ghostObj != null && _ghostValid)
                {
                    PlacedBuilding spawned = cityLoader.SpawnBuilding(_ghostType, _ghostCell.x, _ghostCell.y, CurrentRotation);
                    if (spawned != null)
                    {
                        _undoStack.Push(new UndoRecord
                        {
                            kind = UndoKind.Place,
                            building = spawned,
                            type = spawned.type,
                            oldX = spawned.x,
                            oldZ = spawned.z,
                            oldRot = spawned.rot
                        });
                    }
                    UpdatePreview();
                }
            }
            else if (CurrentTool == BuilderTool.Delete)
            {
                if (HoveredBuilding != null)
                {
                    DeleteBuildingWithUndo(HoveredBuilding);
                    HoveredBuilding = null;
                    UpdatePreview();
                }
            }
            else if (CurrentTool == BuilderTool.Move)
            {
                if (_moving == null)
                {
                    if (HoveredBuilding != null)
                    {
                        _moving = HoveredBuilding;
                        CurrentRotation = _moving.rot;
                        if (_moving.instance != null)
                            _moving.instance.SetActive(false);

                        if (_moving.type == RoadTileBuilder.RoadBuildingId)
                            RoadTileBuilder.SyncRoadNeighbors(cityGrid.Placed, _moving);

                        UpdatePreview();
                    }
                }
                else
                {
                    UpdatePreview();
                    if (_ghostObj != null && _ghostValid)
                    {
                        int prevX = _moving.x;
                        int prevZ = _moving.z;
                        int prevRot = _moving.rot;
                        bool wasRoad = _moving.type == RoadTileBuilder.RoadBuildingId;

                        cityGrid.Move(_moving, _ghostCell.x, _ghostCell.y, CurrentRotation);
                        if (_moving.instance != null)
                            _moving.instance.SetActive(true);

                        _undoStack.Push(new UndoRecord
                        {
                            kind = UndoKind.Move,
                            building = _moving,
                            type = _moving.type,
                            oldX = prevX,
                            oldZ = prevZ,
                            oldRot = prevRot
                        });

                        _moving = null;
                        if (wasRoad)
                            RoadTileBuilder.SyncRoadNeighbors(cityGrid.Placed);

                        UpdatePreview();
                    }
                }
            }
        }

        private void DeleteBuildingWithUndo(PlacedBuilding rec)
        {
            if (rec == null) return;
            _undoStack.Push(new UndoRecord
            {
                kind = UndoKind.Delete,
                building = null,
                type = rec.type,
                oldX = rec.x,
                oldZ = rec.z,
                oldRot = rec.rot
            });
            cityLoader.RemoveBuilding(rec);
        }

        private bool IsPaintMode()
        {
            return CurrentTool == BuilderTool.Place &&
                   BuildingCatalog.TryGet(SelectedBuildingId, out BuildingDef def) &&
                   def.paintable;
        }

        private bool IsEraseMode()
        {
            return CurrentTool == BuilderTool.Delete;
        }

        private void StopPainting()
        {
            _isPainting = false;
            _lastPaintCell = null;
        }

        private Vector2Int? GetPaintTargetCell()
        {
            if (!_cursorWorld.HasValue) return null;
            if (IsPaintMode())
                return CityGrid.WorldToOriginCell(_cursorWorld.Value, SelectedBuildingId, CurrentRotation);
            return CityGrid.WorldToCell(_cursorWorld.Value);
        }

        private void PaintAtCell(int x, int z)
        {
            if (IsPaintMode())
            {
                if (cityGrid.IsValidPlacement(SelectedBuildingId, x, z, CurrentRotation))
                {
                    PlacedBuilding spawned = cityLoader.SpawnBuilding(SelectedBuildingId, x, z, CurrentRotation);
                    if (spawned != null)
                    {
                        _undoStack.Push(new UndoRecord
                        {
                            kind = UndoKind.Place,
                            building = spawned,
                            type = spawned.type,
                            oldX = spawned.x,
                            oldZ = spawned.z,
                            oldRot = spawned.rot
                        });
                    }
                }
            }
            else if (IsEraseMode())
            {
                PlacedBuilding rec = cityGrid.GetBuildingAtCell(x, z);
                if (rec != null)
                {
                    DeleteBuildingWithUndo(rec);
                }
            }
        }

        private static List<Vector2Int> BresenhamCells(int x0, int z0, int x1, int z1)
        {
            var cells = new List<Vector2Int>();
            int dx = Mathf.Abs(x1 - x0);
            int sx = x0 < x1 ? 1 : -1;
            int dz = Mathf.Abs(z1 - z0);
            int sz = z0 < z1 ? 1 : -1;
            int err = dx - dz;
            int x = x0;
            int z = z0;

            while (true)
            {
                cells.Add(new Vector2Int(x, z));
                if (x == x1 && z == z1) break;
                int e2 = 2 * err;
                if (e2 > -dz) { err -= dz; x += sx; }
                if (e2 < dx) { err += dx; z += sz; }
            }

            return cells;
        }

        private void UpdateCursorWorld()
        {
            if (mainCamera == null) mainCamera = Camera.main;
            if (mainCamera == null)
            {
                _cursorWorld = null;
                return;
            }

            Ray ray = mainCamera.ScreenPointToRay(Input.mousePosition);
            if (_groundPlane.Raycast(ray, out float enter) && enter > 0f && enter < 20000f)
            {
                _cursorWorld = ray.GetPoint(enter);
            }
            else
            {
                _cursorWorld = null;
            }
        }

        private void UpdatePreview()
        {
            HoveredBuilding = null;

            bool showGhost = _cursorWorld.HasValue &&
                             (CurrentTool == BuilderTool.Place || (CurrentTool == BuilderTool.Move && _moving != null));

            if (showGhost)
            {
                string activeType = _moving != null ? _moving.type : SelectedBuildingId;
                if (!EnsureGhost(activeType))
                {
                    ClearGhost();
                    return;
                }

                Vector2Int origin = CityGrid.WorldToOriginCell(_cursorWorld.Value, activeType, CurrentRotation);
                bool ok = cityGrid.IsValidPlacement(activeType, origin.x, origin.y, CurrentRotation, _moving);
                CityGrid.GetDimensions(activeType, CurrentRotation, out int w, out int d);

                CityGrid.ApplyTransform(_ghostObj.transform, activeType, origin.x, origin.y, CurrentRotation);

                Material mat = ok ? _ghostOkMat : _ghostBadMat;
                if (_ghostRenderers != null)
                {
                    for (int i = 0; i < _ghostRenderers.Length; i++)
                    {
                        Renderer r = _ghostRenderers[i];
                        if (r == null) continue;
                        Material[] mats = r.sharedMaterials;
                        bool changed = false;
                        for (int m = 0; m < mats.Length; m++)
                        {
                            if (mats[m] != mat)
                            {
                                mats[m] = mat;
                                changed = true;
                            }
                        }
                        if (changed)
                            r.sharedMaterials = mats;
                    }
                }

                ShowFootprint(origin.x, origin.y, w, d, ok ? FootprintOkColor : FootprintBadColor);

                _ghostCell = origin;
                _ghostValid = ok;

                string displayName = BuildingCatalog.TryGet(activeType, out BuildingDef def) ? def.name : activeType;
                EmitStatus(
                    ok ? $"{displayName} – yerleştirilebilir ({w}×{d})"
                       : $"{displayName} – geçersiz konum (çakışma/sınır)",
                    ok ? StatusKind.Ok : StatusKind.Bad);
                return;
            }

            ClearGhost();

            if (_cursorWorld.HasValue && (CurrentTool == BuilderTool.Delete || CurrentTool == BuilderTool.Move))
            {
                HoveredBuilding = cityGrid.GetBuildingAtWorldPos(_cursorWorld.Value);
                if (HoveredBuilding != null)
                {
                    CityGrid.GetDimensions(HoveredBuilding.type, HoveredBuilding.rot, out int w, out int d);
                    Color col = CurrentTool == BuilderTool.Delete ? FootprintBadColor : FootprintMoveColor;
                    ShowFootprint(HoveredBuilding.x, HoveredBuilding.z, w, d, col);

                    string displayName = BuildingCatalog.TryGet(HoveredBuilding.type, out BuildingDef def) ? def.name : HoveredBuilding.type;
                    string actionTxt = CurrentTool == BuilderTool.Delete ? "silmek için tıkla" : "taşımak için tıkla";
                    EmitStatus($"{displayName} – {actionTxt}", StatusKind.Normal);
                    return;
                }
            }

            EmitStatus(
                CurrentTool == BuilderTool.Place ? "Hazır" :
                CurrentTool == BuilderTool.Move ? "Taşımak için bir yapı seç" :
                "Silmek için bir yapı seç",
                StatusKind.Normal);
        }

        private bool EnsureGhost(string type)
        {
            if (_ghostObj != null && _ghostType == type)
                return true;

            ClearGhost();

            if (cityLoader == null || !cityLoader.HasTemplate(type))
                return false;

            _ghostObj = cityLoader.InstantiateTemplate(type, transform);
            if (_ghostObj == null)
                return false;

            _ghostObj.name = $"_Ghost_{type}";
            _ghostType = type;

            // Hide road curbs on ghost preview (matching city.js)
            RoadCurbMarker[] curbs = _ghostObj.GetComponentsInChildren<RoadCurbMarker>(true);
            for (int i = 0; i < curbs.Length; i++)
            {
                curbs[i].gameObject.SetActive(false);
            }

            var activeRenderers = new List<Renderer>();
            Renderer[] allRenderers = _ghostObj.GetComponentsInChildren<Renderer>(false);
            for (int i = 0; i < allRenderers.Length; i++)
            {
                Renderer r = allRenderers[i];
                r.shadowCastingMode = ShadowCastingMode.Off;
                r.receiveShadows = false;

                Material[] mats = new Material[r.sharedMaterials.Length];
                for (int m = 0; m < mats.Length; m++) mats[m] = _ghostOkMat;
                r.sharedMaterials = mats;
                activeRenderers.Add(r);
            }

            _ghostRenderers = activeRenderers.ToArray();
            return true;
        }

        private void ClearGhost()
        {
            if (_ghostObj != null)
            {
                Destroy(_ghostObj);
                _ghostObj = null;
                _ghostType = null;
                _ghostRenderers = null;
            }

            if (_footprintQuad != null)
                _footprintQuad.SetActive(false);
        }

        private void ShowFootprint(int x, int z, int w, int d, Color color)
        {
            if (_footprintQuad == null) return;
            _footprintQuad.SetActive(true);
            _footprintQuad.transform.position = CityGrid.CellToWorldCenter(x, z, w, d) + new Vector3(0f, 0.12f, 0f);
            _footprintQuad.transform.localScale = new Vector3(w * GridConfig.CellSize, d * GridConfig.CellSize, 1f);
            SetMaterialColor(_footprintMat, color);
        }

        private void CreatePreviewResources()
        {
            _ghostOkMat = CreateTransparentUnlitMaterial("Mat_GhostOk", GhostOkColor);
            _ghostBadMat = CreateTransparentUnlitMaterial("Mat_GhostBad", GhostBadColor);
            _footprintMat = CreateTransparentUnlitMaterial("Mat_Footprint", FootprintOkColor);

            _footprintQuad = GameObject.CreatePrimitive(PrimitiveType.Quad);
            _footprintQuad.name = "_FootprintHighlight";
            _footprintQuad.transform.SetParent(transform, false);
            _footprintQuad.transform.rotation = Quaternion.Euler(90f, 0f, 0f);
            Collider col = _footprintQuad.GetComponent<Collider>();
            if (col != null) Destroy(col);

            MeshRenderer mr = _footprintQuad.GetComponent<MeshRenderer>();
            mr.sharedMaterial = _footprintMat;
            mr.shadowCastingMode = ShadowCastingMode.Off;
            mr.receiveShadows = false;
            _footprintQuad.SetActive(false);
        }

        private static Material CreateTransparentUnlitMaterial(string name, Color color)
        {
            Shader shader = Shader.Find("Universal Render Pipeline/Unlit") ?? Shader.Find("Unlit/Color") ?? Shader.Find("Standard");
            var mat = new Material(shader) { name = name };

            // Configure URP Transparent surface
            if (mat.HasProperty("_Surface")) mat.SetFloat("_Surface", 1f);
            if (mat.HasProperty("_Blend")) mat.SetFloat("_Blend", 0f);
            if (mat.HasProperty("_SrcBlend")) mat.SetFloat("_SrcBlend", (float)BlendMode.SrcAlpha);
            if (mat.HasProperty("_DstBlend")) mat.SetFloat("_DstBlend", (float)BlendMode.OneMinusSrcAlpha);
            if (mat.HasProperty("_ZWrite")) mat.SetFloat("_ZWrite", 0f);
            mat.EnableKeyword("_SURFACE_TYPE_TRANSPARENT");
            mat.renderQueue = (int)RenderQueue.Transparent;

            SetMaterialColor(mat, color);
            return mat;
        }

        private static void SetMaterialColor(Material mat, Color color)
        {
            if (mat == null) return;
            if (mat.HasProperty("_BaseColor")) mat.SetColor("_BaseColor", color);
            if (mat.HasProperty("_Color")) mat.SetColor("_Color", color);
        }

        private void EmitStatus(string text, StatusKind kind)
        {
            OnStatusChanged?.Invoke(text, kind);
        }
    }
}
