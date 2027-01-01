# Osmanlı Şehirleri — Unity (URP) Kurulum ve Kullanım Rehberi

Bu proje, **Osmanlı Şehirleri** 3B şehir kurma uygulamasının **Unity Universal Render Pipeline (URP)** sürümüdür. Tüm 7 tarihi Osmanlı `.glb` modeli, başlangıç şehir düzeni (`sehir-baslangic.json`), prosedürel PBR dokular, özel URP HLSL shader'lar (Boğaz suyu, anti-aliased ızgaralı çayır zemini, Arnavut kaldırımı), dinamik atmosfer/gece kandil aydınlatması ve birinci şahıs yürüyüş modu tek bir Unity projesinde bir araya getirilmiştir.

---

## 1. Gereksinimler

- **Unity Hub** (güncel sürüm)
- **Unity 2022.3 LTS** (önerilen: `2022.3.40f1` veya üstü — Unity 6 URP ile de uyumludur)
- İlk açılışta paketlerin indirilmesi için internet bağlantısı (`com.unity.render-pipelines.universal` ve `com.atteneder.gltfast` otomatik kurulur)
- *(İsteğe bağlı)* Prosedürel PBR dokuları yeniden üretmek isterseniz **Node.js 18+** (`Tools/export-pbr-textures.mjs` — dokular projede hazır olarak gelir)

---

## 2. Projeyi Unity Hub ile Açma

1. **Unity Hub** uygulamasını açın.
2. **Projects** sekmesinde sağ üstteki **Add -> Add project from disk** seçeneğine tıklayın.
3. Bu klasörü seçin:
   ```text
   unity-osmanli-sehirleri
   ```
4. Unity Hub projeyi listeye ekledikten sonra projeye tıklayıp açın.
5. İlk açılışta Unity, `Packages/manifest.json` içindeki paketleri (**URP**, **glTFast**, **TextMeshPro**, **uGUI**) otomatik olarak indirip derleyecektir. Sağ alttaki ilerleme çubuğunun bitmesini bekleyin (genellikle 1–2 dakika sürer).

> **Not:** `ProjectSettings/ProjectVersion.txt` dosyası `2022.3.40f1` olarak ayarlıdır. Bilgisayarınızda farklı bir `2022.3.x` LTS veya Unity 6 sürümü kuruluysa Unity Hub'dan mevcut sürümünüzle açabilirsiniz.

---

## 3. Tek Tıkla Sahneyi Otomatik Kurma

Paketler yüklendikten ve Unity Editor hazır olduktan sonra:

1. Üst menü çubuğundan şu komuta tıklayın:
   ```text
   Osmanlı Şehirleri -> Sahneyi Otomatik Kur
   ```
2. Bu komut `Assets/Scenes/OsmanliSehri.unity` sahnesini otomatik olarak oluşturur ve şunları sahneye yerleştirir:
   - **Yönlü Güneş Işığı** ve **AtmosphereController** (Gündüz / Altın Saat / Akşam / Gece + isteğe bağlı otomatik gün döngüsü)
   - **NightLightingController** (akşam/gece pencere ışıkları ve cami/anıt kandilleri)
   - **800×800 m Çayır Zemin** (`OsmanliSehirleri/OsmanliGroundGrid` shader'ı — 5 m hücre / 40 m ana blok çizgileri)
   - **Boğaz Suyu** (`OsmanliSehirleri/OsmanliWater` shader'ı — animasyonlu dalga normalleri, Fresnel gökyüzü yansıması ve kıyı köpüğü)
   - **Main Camera** + **CityCameraController** (İzometrik, Göz Hizası ve Birinci Şahıs Yürüyüş kamerası)
   - **CityManager** (`CityGrid`, `CityLoader`, `CityBuilderController`, `CityUIController`)
3. Ardından Unity Editor'ün üst ortasındaki **Play (▶)** düğmesine basın!

Oyun başladığında `Assets/StreamingAssets/Models/` içindeki tüm `.glb` yapılar `glTFast` ile yüklenir, `PbrMaterialEnricher` ile PBR materyalleri zenginleştirilir ve `Assets/StreamingAssets/sehir-baslangic.json` dosyasındaki örnek Osmanlı şehri otomatik olarak kurulur.

---

## 4. Kontroller ve Kısayollar

### Şehir Kurma Araçları
| Tuş / İşlem | Açıklama |
| :--- | :--- |
| **`1`** | **Yerleştir** aracı (seçili yapıyı veya yolu yerleştirir) |
| **`2`** | **Taşı** aracı (mevcut bir yapıyı seçip yeni konuma taşır) |
| **`3`** | **Sil** aracı (üzerine gelinen yapıyı veya sürükleyerek yolları siler) |
| **`Sol Tık`** | Yapı yerleştir / seç / sil (Arnavut Kaldırımı seçiliyken basılı tutup sürükleyerek yol boyanabilir) |
| **`R`** | Seçili yapıyı saat yönünde **90° döndürür** |
| **`Esc`** | Aktif taşıma veya yerleştirme işlemini iptal eder |
| **`Del` / `Delete`** | İmlecin üzerindeki yapıyı hızlıca siler |
| **`Ctrl + Z`** | Son yerleştirme / taşıma / silme işlemini geri alır (**Geri Al / Undo**) |

### Kamera Kontrolleri
| Tuş / İşlem | Açıklama |
| :--- | :--- |
| **`Sağ Tık + Sürükle`** | Kamerayı hedef etrafında döndürür (**Orbit**) |
| **`Orta Tık + Sürükle`** | Haritada kaydırma (**Pan**) |
| **`W A S D` veya `Ok Tuşları`** | Haritada kaydırma (Yürüyüş modunda ileri/geri/yana yürüme; **`Shift`** ile koşma) |
| **`Fare Tekerleği`** | İmleç noktasına doğru yakınlaştırma / uzaklaştırma (**Zoom**) |
| **`F`** | **Birinci Şahıs Yürüyüş Modu (First-Person Walk)** aç/kapa — Osmanlı sokaklarında insan gözü hizasında yürüyün! (**`Shift`** koşma, **`F`** veya **`Esc`** çıkış) |

### Arayüz (HUD) Düğmeleri
Sol panelden şu işlemlere tek tıkla ulaşabilirsiniz:
- **Araçlar:** Yerleştir / Taşı / Sil
- **Yapı Paleti:** Kategorilere göre tüm yapılar (Sultanahmet Camii, Topkapı Sarayı, Kız Kulesi, İshak Paşa Sarayı, İzmir Saat Kulesi, Zeyrek Evi, Safranbolu Konağı ve Arnavut Kaldırımı)
- **Kamera Ön Ayarları:** İzometrik / Göz Hizası / Yürüyüş (`F`)
- **Şehir İşlemleri:** Örnek Şehir / Kaydet / Yükle / JSON İndir / JSON Aç / Temizle

---

## 5. Işık, Atmosfer ve Gece Modu

Sol paneldeki ışık düğmeleri `AtmosphereController` üzerinden yumuşak geçişlerle sahneyi günceller:

- **Gündüz (`Day`):** Parlak Anadolu güneşi, turkuaz-lacivert Boğaz suları ve net gölgeler.
- **Altın Saat (`GoldenHour`):** Alçak sıcak güneş açısı, kehribar ufuk sisi ve uzun dramatik gölgeler.
- **Akşam (`Dusk`):** Alacakaranlık gökyüzü, ilk yanan pencere ışıkları ve sakinleşen Boğaz yansımaları.
- **Gece (`Night`):** Ay ışığı altında koyu lacivert Boğaz, binalarda sıcak parlayan pencereler ve tarihi anıt/camilerde (`Sultanahmet Camii`, `Kız Kulesi`, `Topkapı Sarayı`, `İzmir Saat Kulesi`, `İshak Paşa Sarayı`) titreyen kandil / fener ışıkları!

> **İpucu:** Inspector'da `AtmosphereController` bileşenindeki **`Auto Cycle`** kutucuğunu işaretlerseniz şehir sürekli olarak Gündüz → Altın Saat → Akşam → Gece döngüsünde akacaktır.

---

## 6. Özel URP Shader'lar ve PBR Dokular

Proje üç özel URP HLSL shader içerir (`Assets/Shaders/`):
- `OsmanliSehirleri/OsmanliWater` — Çok katmanlı Gerstner/FBM dalga normalleri, Fresnel gökyüzü yansıması, güneş/ay parıltısı ve 800×800 m ada çevresinde animasyonlu kıyı köpüğü.
- `OsmanliSehirleri/OsmanliGroundGrid` — `fwidth` tabanlı moiré yapmayan 5 m / 40 m ızgara çizgileri, FBM çayır varyasyonu ve kıyı toprak geçişi.
- `OsmanliSehirleri/ArnavutKaldirimi` — 5 m karo tekrarını kıran dünya uzayı aşınma/yosun varyasyonu ve gelecekteki yağmur modu için `_Wetness` ıslaklık parametresi.

Hazır PBR dokuları `Assets/Textures/PBR/` klasöründe bulunur. Gerekirse şu komutla yeniden üretebilirsiniz:
```bash
node Tools/export-pbr-textures.mjs
```

---

## 7. Sık Karşılaşılan Durumlar

- **Modeller pembe görünüyorsa:** `Edit -> Project Settings -> Graphics` ve `Quality` altında aktif bir **URP Asset** atandığından emin olun (Unity 2022.3 URP şablonuyla veya `Osmanlı Şehirleri -> Sahneyi Otomatik Kur` çalıştırıldığında uyumlu şekilde çalışır).
- **`glTFast` paketi indirilmiyorsa:** Bilgisayarınızda `git` kurulu olduğundan emin olun (`Packages/manifest.json` içinde `com.atteneder.gltfast` git URL'si kullanılır).
- **Normal haritalar düz görünüyorsa:** `Assets/Textures/PBR/*_normal.png` dosyalarının Inspector'da **Texture Type: Normal map** olarak işaretlenmesi kabartma derinliğini artırır.
