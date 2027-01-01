using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.EventSystems;
using UnityEngine.UI;

namespace OsmanliSehirleri
{
    /// <summary>
    /// Programmatic Turkish uGUI HUD & Sidebar for Osmanlı Şehirleri.
    /// Builds itself completely at runtime without requiring hand-wired prefabs or TMP Essential Resources.
    /// Matches city.html layout and Ottoman navy/teal styling, plus Night lighting & First-Person walk controls.
    /// </summary>
    public class CityUIController : MonoBehaviour
    {
        [Header("Scene References")]
        public CityGrid cityGrid;
        public CityLoader cityLoader;
        public CityBuilderController builderController;
        public CityCameraController cameraController;
        public AtmosphereController atmosphereController;

        // Palette colors matching city.html
        private static readonly Color BgSidebar = new Color(0.063f, 0.122f, 0.200f, 0.96f);     // #101f33
        private static readonly Color BgHeader = new Color(0.039f, 0.086f, 0.149f, 0.98f);      // #0a1626
        private static readonly Color BgHudPill = new Color(0.039f, 0.086f, 0.149f, 0.84f);     // rgba(10,22,38,.84)
        private static readonly Color BgCard = new Color(0.090f, 0.188f, 0.302f, 1.0f);         // #17304d
        private static readonly Color BgButton = new Color(0.114f, 0.239f, 0.388f, 1.0f);       // #1d3d63
        private static readonly Color BgActive = new Color(0.165f, 0.561f, 0.525f, 1.0f);       // #2a8f86
        private static readonly Color BorderActive = new Color(0.310f, 0.820f, 0.773f, 1.0f);   // #4fd1c5
        private static readonly Color TextPrimary = new Color(0.933f, 0.953f, 0.973f, 1.0f);    // #eef3f8
        private static readonly Color TextMuted = new Color(0.498f, 0.639f, 0.780f, 1.0f);      // #7fa3c7
        private static readonly Color TextOk = new Color(0.486f, 0.941f, 0.659f, 1.0f);         // #7cf0a8
        private static readonly Color TextBad = new Color(1.000f, 0.482f, 0.482f, 1.0f);        // #ff7b7b

        private static readonly Dictionary<string, string> CategoryLabels = new Dictionary<string, string>(StringComparer.Ordinal)
        {
            { "landmark", "SİMGELER" },
            { "house", "KONUTLAR" },
            { "palace", "SARAYLAR" },
            { "mosque", "CAMİLER" },
            { "road", "YOLLAR & ZEMİN" }
        };

        private Font _font;
        private Text _statusText;
        private Text _countText;
        private Text _loadingText;
        private GameObject _loadingOverlay;

        private readonly Dictionary<BuilderTool, Image> _toolBtnBgs = new Dictionary<BuilderTool, Image>();
        private readonly Dictionary<string, Image> _paletteCardBgs = new Dictionary<string, Image>(StringComparer.Ordinal);
        private readonly Dictionary<AtmosphereController.LightingPreset, Image> _lightBtnBgs =
            new Dictionary<AtmosphereController.LightingPreset, Image>();
        private Image _walkBtnBg;

        private void Awake()
        {
            if (cityGrid == null) cityGrid = GetComponent<CityGrid>();
            if (cityLoader == null) cityLoader = GetComponent<CityLoader>();
            if (builderController == null) builderController = GetComponent<CityBuilderController>();
            if (cameraController == null) cameraController = FindObjectOfType<CityCameraController>();
            if (atmosphereController == null) atmosphereController = FindObjectOfType<AtmosphereController>();

            _font = ResolveBuiltinFont();
            EnsureEventSystem();
            BuildUI();
        }

        private void OnEnable()
        {
            if (cityGrid != null) cityGrid.OnGridChanged += RefreshCount;
            if (cityLoader != null)
            {
                cityLoader.OnLoadProgress += HandleLoadProgress;
                cityLoader.OnTemplatesReady += HandleTemplatesReady;
                cityLoader.OnStatusMessage += HandleLoaderStatus;
            }
            if (builderController != null)
            {
                builderController.OnStatusChanged += HandleBuilderStatus;
                builderController.OnSelectionChanged += RefreshToolAndPaletteHighlight;
            }
            if (cameraController != null)
            {
                cameraController.OnFirstPersonChanged += HandleFirstPersonChanged;
            }
        }

        private void OnDisable()
        {
            if (cityGrid != null) cityGrid.OnGridChanged -= RefreshCount;
            if (cityLoader != null)
            {
                cityLoader.OnLoadProgress -= HandleLoadProgress;
                cityLoader.OnTemplatesReady -= HandleTemplatesReady;
                cityLoader.OnStatusMessage -= HandleLoaderStatus;
            }
            if (builderController != null)
            {
                builderController.OnStatusChanged -= HandleBuilderStatus;
                builderController.OnSelectionChanged -= RefreshToolAndPaletteHighlight;
            }
            if (cameraController != null)
            {
                cameraController.OnFirstPersonChanged -= HandleFirstPersonChanged;
            }
        }

        private void Start()
        {
            RefreshCount();
            RefreshToolAndPaletteHighlight();
            RefreshLightingHighlight(atmosphereController != null
                ? atmosphereController.CurrentPreset
                : AtmosphereController.LightingPreset.Day);

            if (cityLoader != null && cityLoader.IsReady && _loadingOverlay != null)
                _loadingOverlay.SetActive(false);
        }

        private static Font ResolveBuiltinFont()
        {
            Font f = Resources.GetBuiltinResource<Font>("LegacyRuntime.ttf");
            if (f != null) return f;
            f = Resources.GetBuiltinResource<Font>("Arial.ttf");
            if (f != null) return f;
            return Font.CreateDynamicFontFromOSFont("Arial", 14);
        }

        private static void EnsureEventSystem()
        {
            if (FindObjectOfType<EventSystem>() != null) return;
            var esGo = new GameObject("EventSystem");
            esGo.AddComponent<EventSystem>();
            esGo.AddComponent<StandaloneInputModule>();
        }

        private void BuildUI()
        {
            var canvasGo = new GameObject("OsmanliCityHUD");
            canvasGo.transform.SetParent(transform, false);

            var canvas = canvasGo.AddComponent<Canvas>();
            canvas.renderMode = RenderMode.ScreenSpaceOverlay;
            canvas.sortingOrder = 10;

            var scaler = canvasGo.AddComponent<CanvasScaler>();
            scaler.uiScaleMode = CanvasScaler.ScaleMode.ScaleWithScreenSize;
            scaler.referenceResolution = new Vector2(1600f, 900f);
            scaler.screenMatchMode = CanvasScaler.ScreenMatchMode.MatchWidthOrHeight;
            scaler.matchWidthOrHeight = 0.5f;

            canvasGo.AddComponent<GraphicRaycaster>();

            BuildSidebar(canvasGo.transform);
            BuildTopHud(canvasGo.transform);
            BuildHelpBar(canvasGo.transform);
            BuildLoadingOverlay(canvasGo.transform);
        }

        private void BuildSidebar(Transform parent)
        {
            const float sidebarWidth = 286f;

            GameObject sidePanel = CreatePanel("Sidebar", parent, BgSidebar);
            RectTransform sideRt = sidePanel.GetComponent<RectTransform>();
            sideRt.anchorMin = new Vector2(0f, 0f);
            sideRt.anchorMax = new Vector2(0f, 1f);
            sideRt.pivot = new Vector2(0f, 0.5f);
            sideRt.offsetMin = Vector2.zero;
            sideRt.offsetMax = new Vector2(sidebarWidth, 0f);

            // Header bar
            GameObject header = CreatePanel("Header", sidePanel.transform, BgHeader);
            RectTransform hRt = header.GetComponent<RectTransform>();
            hRt.anchorMin = new Vector2(0f, 1f);
            hRt.anchorMax = new Vector2(1f, 1f);
            hRt.pivot = new Vector2(0.5f, 1f);
            hRt.sizeDelta = new Vector2(0f, 48f);
            hRt.anchoredPosition = Vector2.zero;

            Text title = CreateText("Title", header.transform, "Osmanlı Şehirleri", 17, FontStyle.Bold, TextPrimary, TextAnchor.MiddleLeft);
            RectTransform tRt = title.GetComponent<RectTransform>();
            tRt.anchorMin = Vector2.zero;
            tRt.anchorMax = Vector2.one;
            tRt.offsetMin = new Vector2(14f, 0f);
            tRt.offsetMax = new Vector2(-10f, 0f);

            // ScrollRect for sidebar body
            var scrollGo = new GameObject("ScrollView");
            scrollGo.transform.SetParent(sidePanel.transform, false);
            RectTransform scrollRt = scrollGo.AddComponent<RectTransform>();
            scrollRt.anchorMin = Vector2.zero;
            scrollRt.anchorMax = Vector2.one;
            scrollRt.offsetMin = Vector2.zero;
            scrollRt.offsetMax = new Vector2(0f, -48f);

            var scrollImg = scrollGo.AddComponent<Image>();
            scrollImg.color = Color.clear;
            scrollGo.AddComponent<RectMask2D>();

            var scroll = scrollGo.AddComponent<ScrollRect>();
            scroll.horizontal = false;
            scroll.vertical = true;
            scroll.scrollSensitivity = 28f;
            scroll.movementType = ScrollRect.MovementType.Clamped;

            var contentGo = new GameObject("Content");
            contentGo.transform.SetParent(scrollGo.transform, false);
            RectTransform contentRt = contentGo.AddComponent<RectTransform>();
            contentRt.anchorMin = new Vector2(0f, 1f);
            contentRt.anchorMax = new Vector2(1f, 1f);
            contentRt.pivot = new Vector2(0.5f, 1f);
            contentRt.anchoredPosition = Vector2.zero;
            contentRt.sizeDelta = Vector2.zero;

            var vlg = contentGo.AddComponent<VerticalLayoutGroup>();
            vlg.padding = new RectOffset(12, 12, 8, 16);
            vlg.spacing = 6f;
            vlg.childControlWidth = true;
            vlg.childControlHeight = true;
            vlg.childForceExpandWidth = true;
            vlg.childForceExpandHeight = false;

            var fitter = contentGo.AddComponent<ContentSizeFitter>();
            fitter.verticalFit = ContentSizeFitter.FitMode.PreferredSize;

            scroll.content = contentRt;

            // 1. ARAÇLAR
            CreateSectionHeading(contentGo.transform, "ARAÇLAR");
            Transform toolsRow = CreateHorizontalRow("ToolsRow", contentGo.transform, 34f, 4f);
            _toolBtnBgs[BuilderTool.Place] = CreateActionButton(toolsRow, "Yerleştir", () => builderController?.SetTool(BuilderTool.Place));
            _toolBtnBgs[BuilderTool.Move] = CreateActionButton(toolsRow, "Taşı", () => builderController?.SetTool(BuilderTool.Move));
            _toolBtnBgs[BuilderTool.Delete] = CreateActionButton(toolsRow, "Sil", () => builderController?.SetTool(BuilderTool.Delete));

            // 2. YAPI PALETİ (by category)
            var seenCategories = new List<string>();
            for (int i = 0; i < BuildingCatalog.All.Length; i++)
            {
                string cat = BuildingCatalog.All[i].category;
                if (!seenCategories.Contains(cat))
                    seenCategories.Add(cat);
            }

            for (int c = 0; c < seenCategories.Count; c++)
            {
                string cat = seenCategories[c];
                string catTitle = CategoryLabels.TryGetValue(cat, out string label) ? label : cat.ToUpperInvariant();
                CreateSectionHeading(contentGo.transform, catTitle);

                var defsInCat = new List<BuildingDef>();
                for (int i = 0; i < BuildingCatalog.All.Length; i++)
                {
                    if (BuildingCatalog.All[i].category == cat)
                        defsInCat.Add(BuildingCatalog.All[i]);
                }

                for (int i = 0; i < defsInCat.Count; i += 2)
                {
                    Transform pairRow = CreateHorizontalRow($"PalRow_{cat}_{i}", contentGo.transform, 52f, 6f);
                    CreatePaletteCard(pairRow, defsInCat[i]);
                    if (i + 1 < defsInCat.Count)
                    {
                        CreatePaletteCard(pairRow, defsInCat[i + 1]);
                    }
                    else
                    {
                        // Invisible spacer so single item keeps half-width alignment
                        var spacer = new GameObject("Spacer");
                        spacer.transform.SetParent(pairRow, false);
                        spacer.AddComponent<LayoutElement>().flexibleWidth = 1f;
                    }
                }
            }

            // 3. IŞIK (Gündüz / Altın / Akşam / Gece)
            CreateSectionHeading(contentGo.transform, "IŞIK");
            Transform lightRow1 = CreateHorizontalRow("LightRow1", contentGo.transform, 34f, 4f);
            _lightBtnBgs[AtmosphereController.LightingPreset.Day] =
                CreateActionButton(lightRow1, "Gündüz", () => SetLighting(AtmosphereController.LightingPreset.Day));
            _lightBtnBgs[AtmosphereController.LightingPreset.GoldenHour] =
                CreateActionButton(lightRow1, "Altın", () => SetLighting(AtmosphereController.LightingPreset.GoldenHour));

            Transform lightRow2 = CreateHorizontalRow("LightRow2", contentGo.transform, 34f, 4f);
            _lightBtnBgs[AtmosphereController.LightingPreset.Dusk] =
                CreateActionButton(lightRow2, "Akşam", () => SetLighting(AtmosphereController.LightingPreset.Dusk));
            _lightBtnBgs[AtmosphereController.LightingPreset.Night] =
                CreateActionButton(lightRow2, "Gece", () => SetLighting(AtmosphereController.LightingPreset.Night));

            // 4. KAMERA (İzometrik / Göz Hizası / Yürüyüş)
            CreateSectionHeading(contentGo.transform, "KAMERA");
            Transform camRow1 = CreateHorizontalRow("CamRow1", contentGo.transform, 34f, 4f);
            CreateActionButton(camRow1, "İzometrik", () => cameraController?.SetIsometricView());
            CreateActionButton(camRow1, "Göz Hizası", () => cameraController?.SetEyeLevelView(builderController?.HoveredBuilding));

            Transform camRow2 = CreateHorizontalRow("CamRow2", contentGo.transform, 34f, 4f);
            _walkBtnBg = CreateActionButton(camRow2, "Yürüyüş (F)", () => cameraController?.ToggleFirstPerson());

            // 5. ŞEHİR
            CreateSectionHeading(contentGo.transform, "ŞEHİR");
            Transform cityRow1 = CreateHorizontalRow("CityRow1", contentGo.transform, 34f, 4f);
            CreateActionButton(cityRow1, "Örnek Şehir", async () =>
            {
                if (cityLoader != null)
                {
                    builderController?.ClearUndoHistory();
                    await cityLoader.LoadDefaultCityAsync();
                }
            });

            Transform cityRow2 = CreateHorizontalRow("CityRow2", contentGo.transform, 34f, 4f);
            CreateActionButton(cityRow2, "Kaydet", () => cityLoader?.SaveToPlayerPrefs());
            CreateActionButton(cityRow2, "Yükle", () =>
            {
                builderController?.ClearUndoHistory();
                cityLoader?.LoadFromPlayerPrefs();
            });

            Transform cityRow3 = CreateHorizontalRow("CityRow3", contentGo.transform, 34f, 4f);
            CreateActionButton(cityRow3, "JSON İndir", () => cityLoader?.ExportJsonToFile());
            CreateActionButton(cityRow3, "JSON Aç", () =>
            {
                builderController?.ClearUndoHistory();
                cityLoader?.ImportJsonFromFile();
            });

            Transform cityRow4 = CreateHorizontalRow("CityRow4", contentGo.transform, 34f, 4f);
            CreateActionButton(cityRow4, "Temizle", () =>
            {
                builderController?.CancelAction();
                builderController?.ClearUndoHistory();
                cityLoader?.ClearAllBuildings();
                SetStatus("Şehir temizlendi", StatusKind.Normal);
            });
        }

        private void BuildTopHud(Transform parent)
        {
            // Status pill (top-left of viewport, right of sidebar)
            GameObject statusPill = CreatePanel("StatusPill", parent, BgHudPill);
            RectTransform sRt = statusPill.GetComponent<RectTransform>();
            sRt.anchorMin = new Vector2(0f, 1f);
            sRt.anchorMax = new Vector2(0f, 1f);
            sRt.pivot = new Vector2(0f, 1f);
            sRt.anchoredPosition = new Vector2(298f, -12f);
            sRt.sizeDelta = new Vector2(440f, 36f);

            _statusText = CreateText("StatusText", statusPill.transform, "Hazır", 13, FontStyle.Normal, TextPrimary, TextAnchor.MiddleLeft);
            RectTransform stRt = _statusText.GetComponent<RectTransform>();
            stRt.anchorMin = Vector2.zero;
            stRt.anchorMax = Vector2.one;
            stRt.offsetMin = new Vector2(12f, 0f);
            stRt.offsetMax = new Vector2(-12f, 0f);

            // Count pill (top-right)
            GameObject countPill = CreatePanel("CountPill", parent, BgHudPill);
            RectTransform cRt = countPill.GetComponent<RectTransform>();
            cRt.anchorMin = new Vector2(1f, 1f);
            cRt.anchorMax = new Vector2(1f, 1f);
            cRt.pivot = new Vector2(1f, 1f);
            cRt.anchoredPosition = new Vector2(-12f, -12f);
            cRt.sizeDelta = new Vector2(165f, 36f);

            _countText = CreateText("CountText", countPill.transform, "Yapı sayısı: 0", 13, FontStyle.Bold, TextPrimary, TextAnchor.MiddleCenter);
            StretchFill(_countText.GetComponent<RectTransform>());
        }

        private void BuildHelpBar(Transform parent)
        {
            GameObject helpPill = CreatePanel("HelpPill", parent, BgHudPill);
            RectTransform hRt = helpPill.GetComponent<RectTransform>();
            hRt.anchorMin = new Vector2(0f, 0f);
            hRt.anchorMax = new Vector2(0f, 0f);
            hRt.pivot = new Vector2(0f, 0f);
            hRt.anchoredPosition = new Vector2(298f, 12f);
            hRt.sizeDelta = new Vector2(690f, 46f);

            string helpStr =
                "Tıkla / Sürükle: Yerleştir (yol & sil: basılı tut) · R: Döndür · Ctrl+Z: Geri Al · Esc: İptal · Del: Sil · F: Yürüyüş\n" +
                "Sağ Tuş: Döndür · Orta Tuş / WASD / Oklar: Kaydır · Tekerlek: İmlece Yakınlaştır";

            Text helpText = CreateText("HelpText", helpPill.transform, helpStr, 11, FontStyle.Normal, TextMuted, TextAnchor.MiddleLeft);
            RectTransform tRt = helpText.GetComponent<RectTransform>();
            tRt.anchorMin = Vector2.zero;
            tRt.anchorMax = Vector2.one;
            tRt.offsetMin = new Vector2(12f, 4f);
            tRt.offsetMax = new Vector2(-12f, -4f);
        }

        private void BuildLoadingOverlay(Transform parent)
        {
            _loadingOverlay = CreatePanel("LoadingOverlay", parent, new Color(0.043f, 0.102f, 0.169f, 0.94f));
            StretchFill(_loadingOverlay.GetComponent<RectTransform>());

            _loadingText = CreateText("LoadingText", _loadingOverlay.transform, "Modeller yükleniyor...", 20, FontStyle.Bold, TextPrimary, TextAnchor.MiddleCenter);
            StretchFill(_loadingText.GetComponent<RectTransform>());
        }

        private void CreateSectionHeading(Transform parent, string title)
        {
            var go = new GameObject("Section_" + title);
            go.transform.SetParent(parent, false);
            go.AddComponent<LayoutElement>().preferredHeight = 20f;

            Text txt = CreateText("Label", go.transform, title, 11, FontStyle.Bold, TextMuted, TextAnchor.LowerLeft);
            StretchFill(txt.GetComponent<RectTransform>());
        }

        private Transform CreateHorizontalRow(string name, Transform parent, float height, float spacing)
        {
            var row = new GameObject(name);
            row.transform.SetParent(parent, false);
            var le = row.AddComponent<LayoutElement>();
            le.preferredHeight = height;

            var hlg = row.AddComponent<HorizontalLayoutGroup>();
            hlg.spacing = spacing;
            hlg.childControlWidth = true;
            hlg.childControlHeight = true;
            hlg.childForceExpandWidth = true;
            hlg.childForceExpandHeight = true;

            return row.transform;
        }

        private Image CreateActionButton(Transform parent, string label, Action onClick)
        {
            var go = new GameObject("Btn_" + label);
            go.transform.SetParent(parent, false);

            var img = go.AddComponent<Image>();
            img.color = BgButton;

            var btn = go.AddComponent<Button>();
            btn.targetGraphic = img;
            btn.onClick.AddListener(() => onClick?.Invoke());

            Text txt = CreateText("Text", go.transform, label, 12, FontStyle.Bold, TextPrimary, TextAnchor.MiddleCenter);
            StretchFill(txt.GetComponent<RectTransform>());

            return img;
        }

        private void CreatePaletteCard(Transform parent, BuildingDef def)
        {
            var go = new GameObject("Card_" + def.id);
            go.transform.SetParent(parent, false);

            var img = go.AddComponent<Image>();
            img.color = BgCard;

            var btn = go.AddComponent<Button>();
            btn.targetGraphic = img;
            string capturedId = def.id;
            btn.onClick.AddListener(() => builderController?.SelectBuilding(capturedId));

            var vlg = go.AddComponent<VerticalLayoutGroup>();
            vlg.padding = new RectOffset(4, 4, 4, 4);
            vlg.spacing = 2f;
            vlg.childAlignment = TextAnchor.MiddleCenter;
            vlg.childControlWidth = true;
            vlg.childControlHeight = true;

            Text nameTxt = CreateText("Name", go.transform, def.name, 12, FontStyle.Bold, TextPrimary, TextAnchor.MiddleCenter);
            nameTxt.resizeTextForBestFit = true;
            nameTxt.resizeTextMinSize = 9;
            nameTxt.resizeTextMaxSize = 12;

            CreateText("Footprint", go.transform, $"{def.footprintW}×{def.footprintD} hücre", 10, FontStyle.Normal, TextMuted, TextAnchor.MiddleCenter);

            _paletteCardBgs[def.id] = img;
        }

        private GameObject CreatePanel(string name, Transform parent, Color color)
        {
            var go = new GameObject(name);
            go.transform.SetParent(parent, false);
            var img = go.AddComponent<Image>();
            img.color = color;
            return go;
        }

        private Text CreateText(string name, Transform parent, string content, int fontSize, FontStyle style, Color color, TextAnchor align)
        {
            var go = new GameObject(name);
            go.transform.SetParent(parent, false);
            var txt = go.AddComponent<Text>();
            txt.font = _font;
            txt.text = content;
            txt.fontSize = fontSize;
            txt.fontStyle = style;
            txt.color = color;
            txt.alignment = align;
            txt.horizontalOverflow = HorizontalWrapMode.Wrap;
            txt.verticalOverflow = VerticalWrapMode.Truncate;
            return txt;
        }

        private static void StretchFill(RectTransform rt)
        {
            rt.anchorMin = Vector2.zero;
            rt.anchorMax = Vector2.one;
            rt.offsetMin = Vector2.zero;
            rt.offsetMax = Vector2.zero;
        }

        private void SetLighting(AtmosphereController.LightingPreset preset)
        {
            if (atmosphereController == null)
                atmosphereController = FindObjectOfType<AtmosphereController>();

            if (atmosphereController != null)
            {
                atmosphereController.autoCycle = false;
                atmosphereController.SetPreset(preset);
            }

            RefreshLightingHighlight(preset);
        }

        private void RefreshLightingHighlight(AtmosphereController.LightingPreset active)
        {
            foreach (var kv in _lightBtnBgs)
            {
                if (kv.Value != null)
                    kv.Value.color = kv.Key == active ? BgActive : BgButton;
            }
        }

        private void RefreshToolAndPaletteHighlight()
        {
            if (builderController == null) return;

            foreach (var kv in _toolBtnBgs)
            {
                if (kv.Value != null)
                    kv.Value.color = kv.Key == builderController.CurrentTool ? BgActive : BgButton;
            }

            foreach (var kv in _paletteCardBgs)
            {
                if (kv.Value != null)
                    kv.Value.color = kv.Key == builderController.SelectedBuildingId ? BorderActive * 0.55f : BgCard;
            }
        }

        private void RefreshCount()
        {
            if (_countText != null && cityGrid != null)
                _countText.text = $"Yapı sayısı: {cityGrid.Count}";
        }

        private void HandleLoadProgress(string msg)
        {
            if (_loadingText != null)
                _loadingText.text = msg;
        }

        private void HandleTemplatesReady()
        {
            if (_loadingOverlay != null)
                _loadingOverlay.SetActive(false);
        }

        private void HandleLoaderStatus(string msg, bool isError)
        {
            SetStatus(msg, isError ? StatusKind.Bad : StatusKind.Normal);
        }

        private void HandleBuilderStatus(string msg, StatusKind kind)
        {
            SetStatus(msg, kind);
        }

        private void HandleFirstPersonChanged(bool isFp)
        {
            if (_walkBtnBg != null)
                _walkBtnBg.color = isFp ? BgActive : BgButton;

            SetStatus(
                isFp ? "Yürüyüş Modu aktif (WASD yürü, Shift koş, Fare bak, F/Esc çık)"
                     : "Kuşbakışı moda dönüldü",
                StatusKind.Normal);
        }

        private void SetStatus(string text, StatusKind kind)
        {
            if (_statusText == null) return;
            _statusText.text = text;
            _statusText.color = kind == StatusKind.Ok ? TextOk : kind == StatusKind.Bad ? TextBad : TextPrimary;
        }
    }
}
