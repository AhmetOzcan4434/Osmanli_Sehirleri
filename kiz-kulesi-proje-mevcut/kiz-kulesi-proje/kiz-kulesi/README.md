# Şehir Kurucu (SimCity tarzı)

Kız Kulesi, Zeyrek Evi ve Topkapı Sarayı `.glb` modellerini grid haritaya sürükle-bırak ile yerleştirerek şehir kur.

## Çalıştırma
```
npm install
node server.mjs          # PORT=8080 varsayılan (PORT env ile değişir)
```
Tarayıcıda `http://localhost:8080/city` (veya `/city.html`). Eski görüntüleyiciler (`/`, `/topkapi.html`, `/zeyrek.html`) aynen duruyor.

## Kullanım
- Soldaki paletten bir yapıyı haritaya **sürükle-bırak** et ya da karta tıklayıp haritaya tıkla.
- Yeşil önizleme = geçerli, kırmızı = çakışma/harita dışı. Yapılar grid'e oturur.
- **R**: 90° döndür · **Esc**: iptal · **1/2/3**: Yerleştir/Taşı/Sil araçları · **Del**: üzerindeki yapıyı sil.
- Taşı: yapıya tıkla, yeni konuma tıkla. Sil: yapıya tıkla.
- Kamera: sağ tuş döndür, orta tuş / ok tuşları kaydır, tekerlek yakınlaştır, "İzometrik kamera" sıfırlar.
- **Kaydet/Yükle**: `localStorage`. **JSON indir / JSON aç**: dosyaya/dosyadan. Sayfa açılışında kayıt otomatik yüklenir.

## Dosyalar
- `buildings.js` – **yapı kataloğu** ve grid ayarları (tek düzenlenecek yer)
- `city.html`, `city.js` – oyun

## Yeni yapı ekleme (sadece katalog girişi)
1. `.glb` dosyasını proje köküne koy (sunucu kökten servis eder).
2. `buildings.js` içindeki `CATALOG` dizisine giriş ekle:

```js
{
  id: 'ayasofya',            // benzersiz anahtar (kayıt dosyalarında kullanılır, sonradan değiştirme)
  name: 'Ayasofya',          // palette görünen ad
  glb: 'ayasofya.glb',       // kök dizine göre yol
  footprint: { w: 8, d: 8 }, // ayak izi: hücre cinsinden (x genişlik, z derinlik)
  scale: 0.5,                // modele uygulanan ölçek (1 birim = 1 m varsayımı)
  icon: '🕌',                // palet ikonu (emoji)
  category: 'landmark',      // CATEGORIES anahtarı (yoksa kendi başlığıyla gösterilir)
  hideNodes: ['^water_'],    // opsiyonel: gizlenecek glb node adları (regex), zemin/su katmanları için
  description: 'Tooltip metni' // opsiyonel
}
```
Yeni kategori için `CATEGORIES` içine `{ anahtar: { name, icon } }` ekle.

Notlar:
- Model otomatik olarak XZ'de ortalanır ve tabanı `y=0`'a oturtulur; ölçeklenmiş boyut `footprint × cellSize` içine sığmalıdır (`GRID.cellSize` = 4 m/hücre).
- Harita boyutu `GRID.cols/rows`. Kayıt dosyası: `{version, grid, buildings:[{type,x,z,rot}]}`; bilinmeyen `type` veya geçersiz yerleşimler yüklemede atlanır.
