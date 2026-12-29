# Kiz Kulesi (Sculta 3D) - Devir Dokumani

## Amac
Kiz Kulesi'nin gercekci, watertight 3D modeli (Sculta-Pipe) + gercekci Bogaz sahnesi iceren Three.js goruntuleyici.

## Dosyalar
- kiz_kulesi.pipe : Kiz Kulesi model kaynagi (Sculta-Pipe, Z-up). 48 kati parca + 499 instance.
- kiz_kulesi.glb / .stl / _blueprint.svg / preview_*.png : Kiz Kulesi ciktilari (GLB Y-up, on yuz +Z).
- topkapi_sarayi.pipe : Topkapi Sarayi Kulliyesi & Sarayburnu model kaynagi (Sculta-Pipe, Z-up). 101 kati parca + 556 instance (WT=ok NM=0). Bizans Deniz Surlari (almasik tugla kusakli, 18 burclu), Sarayburnu Feneri, Sur-i Sultani kara surlari, Bab-i Humayun, Alay Kosku, 1. Avlu & Aya Irini + Darphane, Babusselam, 2. Avlu (selvili yol, Matbah-i Amire 10 kubbe + 10 konik Mimar Sinan bacasi, Kubbealti, Dis Hazine, II. Mahmud donemi sutunlu Adalet Kulesi), Harem-i Humayun (payandali istinat duvarlari, Hunkar Sofasi, III. Murad Has Odasi, Cifte Kasirlar, kiremit catili daireler), Babussaade, 3. Avlu Enderun (Arz Odasi, III. Ahmed Kutuphanesi, Fatih Kosku, Hirka-i Saadet), 4. Avlu (Sofa-i Humayun, Bagdat Kosku, Revan Kosku, Iftariye Kameriyesi, Sofa Kosku, Hekimbasi Kulesi, Mecidiye Kosku) ve 170+ agacli Gulhane/Hasbahce korulugu.
- topkapi_sarayi.glb / .stl / _blueprint.svg / preview_topkapi_*.png : Topkapi Sarayi ciktilari.
- zeyrek_evi.pipe : Zeyrek Tarihi Ahsap Kose Evi model kaynagi (Sculta-Pipe, Z-up, tam 1:1 metrik olcek: taban ~6.3x5.8m, ust cumbalar ~6.7x6.9m, sacak 9.92m / 10.34m, mahya 11.92m, z=0.00m oturtma). 33 kati parca + 102 instance (WT=ok NM=0). Alttaki modern dukkan dahil edilmemis, ozgun ahsap konut girisi ve lokmali demir parmaklikli zemin kat olarak modellenmistir.
- zeyrek_evi.glb / .stl / _blueprint.svg / preview_zeyrek_*.png : Zeyrek Evi ciktilari (`street_cobble_apron` ve `street_stone_curb` ortak haritada istenirse gizlenebilir).
- safranbolu_konagi.pipe : Safranbolu Konagi model kaynagi (Sculta-Pipe, Z-up, 1:1 metrik olcek: zemin 12.3x10.15m, cumbalar 13.6x11.4m, sacak 15.3x13.1m, z=9.45m, mahya 12.15m, z=0.00m oturtma). 25 kati parca + 362 instance (WT=ok NM=0). Tas zemin/hatil, dikey ahsap citali on cephe, cift cumbali kirec sivali ust katlar, elibogrunde payandalar, acik kepenkli pencereler, genis sacak ve alaturka kiremit kirma cati (`garden_*` dugumleri sehir kurucuda gizlenir).
- safranbolu_konagi.glb / _blueprint.svg / preview_safranbolu_quad.png : Safranbolu Konagi ciktilari.
- ishak_pasa_sarayi.pipe : Ishak Pasa Sarayi (Dogubayazit) model kaynagi (Sculta-Pipe, Z-up, 1:1 metrik olcek: 115.75x49.50x42.65m, z=0.00m oturtma). 81 kati parca + 97 instance / 16 proto (WT=ok NM=0). Yuksek bal/hardal kesme tas istinat ve kale duvarlari, kose burclari ve payandalar, 1. avlu + anitsal dogu Tac Kapi ve giris merdivenleri, 2. avlu bolucu kapi, revakli Divan/Selamlik kanadi ve kucuk tonoz kubbeleri, kirmizi-terakota yumurta kubbeli cami ve 4 kose agirlik kulesi + ikiz kuleli ek yapi, 12 almasik kirmizi/krem tas bantli ince uzun minare, konik kulahli sekizgen turbe, kirmizi tas kaideli / krem ust katli / koyu arduvaz U-catili Harem kanadi ve konik kulahli Harem kulesi.
- ishak_pasa_sarayi.glb / _blueprint.svg / preview_ishakpasa_quad.png / preview_ishakpasa_left.png : Ishak Pasa Sarayi ciktilari (`hideNodes: []`, `buildings.js` footprint `24x10` hucre).
- izmir_saat_kulesi.pipe : Izmir Saat Kulesi (Konak Meydani, 1901) model kaynagi (Sculta-Pipe, Z-up, 1:1 metrik olcek: 9.80x9.80x25.00m, z=0.00m oturtma). 25 kati parca + 316 instance / 43 proto (WT=ok NM=0). 4 basamakli hacvari beyaz mermer kaide, 4 ana yonde ferforje demir kapilar, 4 capraz yonde 3 kemerli fiskiyeli/yalakli ve krem kalkertasi kubbeli sebil cesmeler, 24 kemerli gul rengi mermer sutunlu acik revak galerisi, baklava kafes kabartmali sekizgen govde (4 nis + 4 ay-yildiz madalyon), mukarnas konsollu 4 kadranli saat odasi, acik 8 kemerli fener, patineli yesil bakir kubbe ve bronz hilal alem.
- izmir_saat_kulesi.glb / _blueprint.svg / preview_izmir_quad.png / preview_izmir_front.png / preview_izmir_iso.png : Izmir Saat Kulesi ciktilari (`hideNodes: []`, `buildings.js` footprint `2x2` hucre).
- sultanahmet_camii.pipe : Sultanahmet Camii (Istanbul, 1609-1617) model kaynagi (Sculta-Pipe, Z-up, 1:1 metrik olcek: 69.20x126.22x63.97m, z=0.00m oturtma). 38 kati parca + 552 instance / 70 proto (WT=ok NM=0). Kademeli piramidal harim kutlesi ve kenetli kubbe sistemi (28 pencereli payandali kasnak uzerinde 25.5 m capli ana kubbe, capraz ucucu payandali 4 ana yarim kubbe, 12 eksedra ceyrek kubbe, 4 kose kubbesi, 4 sekizgen agirlik kulesi ve 8 dis payanda kulecigi), 6 ince yivli minare (4 harim kose minaresi 3'er serefeli 64.0 m + 2 avlu on kose minaresi 2'ser serefeli 47.6 m; toplam 16 serefe, 3 kademeli mukarnas korkuluklar, turkuaz cini yaka, kursun kulah ve altin alemler), 6 aciklikli cift katli dis yan galeriler (yan mahfil) ve alci sebekeli / almasik kemerli cok katli pencereler, 9x8 revakli ic avlu (gergi demirli 26 mermer sutun, 30 kucuk kursun kubbe, acik gecisli ve kanatlari acik tunc kapili 3 tac kapi, merkezde altigen kubbeli sadirvan) ve tam 9 aciklikli Son Cemaat Yeri cephesi (anitsal mukarnas kavsarali mermer Harim Cumle Kapisi / ic kapi, aralik kundekari ceviz-bronz cift kanat ve derin kapi araligi, 2 mermer mihrabiye, 2 yan kapi ve iki katli pencereler ile Meydan -> Avlu -> Harim kesintisiz gecis).
- sultanahmet_camii.glb / _blueprint.svg / preview_sultanahmet_quad.png / preview_sultanahmet_front.png / preview_sultanahmet_iso.png : Sultanahmet Camii ciktilari (`hideNodes: []`, `buildings.js` footprint `14x26` hucre).
- viewer.html : Kiz Kulesi Three.js goruntuleyici.
- topkapi.html : Topkapi Sarayi Kulliyesi icin ayri Three.js goruntuleyici.
- zeyrek.html : Zeyrek Evi icin ayri Three.js sokak goruntuleyici (Foto 1 ve Foto 2 birebir kamera acilari, ahsap lifi/kiremit/Arnavut kaldirimi dokulari, SSAO, HDRI).
- city.html / city.js / buildings.js / tiles.js : SimCity tarzinda sehir kurucu (`/city`) ve prosedurel Arnavut kaldirimi karo/bordur sistemi.
- server.mjs : Statik sunucu (port 8080; /, /city, /topkapi.html, /zeyrek.html).
- package.json : bagimliliklar (sculta-3d@0.4.6, three).

## Ortak Harita Olcek Kurali (Onemli)
- Tum yapilar ileride tek bir haritada birlestirilecegi icin **birebir gercek dunya metrik olceginde (`units("m")`, 1 birim = 1.0 metre)** ve taban kotu `z = 0.00` referansli modellenmelidir.
- Cevre zemin/su katmanlari (`bosphorus_*`, `street_cobble_apron`, `garden_*` vb.) ayri isimlendirilerek ortak haritada kolayca gizlenebilir tutulmalidir.

## Kurulum / Calistirma
    npm install
    node server.mjs            # http://localhost:8080 , /city , /topkapi.html , /zeyrek.html
Model yeniden uretme:
    npx sculta-3d eval --strict --scene --size 1400 --view quad --render preview_quad.png --out kiz_kulesi.glb --draw kiz_kulesi_blueprint.svg kiz_kulesi.pipe
    npx sculta-3d eval --strict --scene --size 1400 --view quad --render preview_topkapi_quad.png --out topkapi_sarayi.glb --draw topkapi_sarayi_blueprint.svg topkapi_sarayi.pipe
    npx sculta-3d eval --strict --scene --size 1400 --view quad --render preview_zeyrek_quad.png --out zeyrek_evi.glb --draw zeyrek_evi_blueprint.svg zeyrek_evi.pipe
    npx sculta-3d eval --strict --scene --size 1400 --view quad --render preview_safranbolu_quad.png --out safranbolu_konagi.glb --draw safranbolu_konagi_blueprint.svg safranbolu_konagi.pipe
    npx sculta-3d eval --strict --scene --size 1400 --view quad --render preview_ishakpasa_quad.png --out ishak_pasa_sarayi.glb --draw ishak_pasa_sarayi_blueprint.svg ishak_pasa_sarayi.pipe
    npx sculta-3d eval --strict --scene --size 1400 --view quad --render preview_izmir_quad.png --out izmir_saat_kulesi.glb --draw izmir_saat_kulesi_blueprint.svg izmir_saat_kulesi.pipe
    npx sculta-3d eval --strict --scene --size 1400 --view quad --render preview_sultanahmet_quad.png --out sultanahmet_camii.glb --draw sultanahmet_camii_blueprint.svg sultanahmet_camii.pipe
    npx sculta-3d eval --scene --out topkapi_sarayi.stl topkapi_sarayi.pipe
Hedef: WT=ok NM=0 (watertight, manifold).

## Sculta-Pipe tuzaklari
- ASCII disi karakter yok (yorumlarda bile); yorum '#'.
- def govdesi '=' ile ayni satirda baslar.
- List comprehension yalnizca range(...) kabul eder; '%' ve liste '+' birlestirmesi yok.
- Birlesen/temas eden tube'lar non-manifold yapar: tek bir tube([...]) polyline kullan.
- Cok kureli birlesimlere cut uygulama. inst(proto, at, rot, scale, name) ucuz; gecici parcalar '_' ile baslar.

## Durum
- Kiz Kulesi, Topkapi Sarayi, Zeyrek Evi, Safranbolu Konagi, Ishak Pasa Sarayi, Izmir Saat Kulesi ve Sultanahmet Camii modelleri tamam ve `--strict` (WT=ok NM=0) ile dogrulandi.
- Topkapi Sarayi ayri `topkapi.html` goruntuleyicisinde konumlandirildi; Kiz Kulesi (`viewer.html`) orijinal haliyle korunarak ustten gecis linki eklendi.
- Ishak Pasa Sarayi `/city` SimCity sehir kurucusuna `Saraylar` kategorisinde eklendi (`footprint: { w: 24, d: 10 }`, `scale: 1.0`).
- Izmir Saat Kulesi `/city` SimCity sehir kurucusuna `Simgeler` kategorisinde eklendi (`footprint: { w: 2, d: 2 }`, `scale: 1.0`).
- Sultanahmet Camii `/city` SimCity sehir kurucusuna `Camiler` kategorisinde eklendi (`footprint: { w: 14, d: 26 }`, `scale: 1.0`); v3 ile acik gecisli tac kapilar, tam Son Cemaat Yeri cephesi ve anitsal Harim Cumle Kapisi (ic kapi) eklendi.
- `Arnavut Kaldirimi` (`tiles.js` + `city.js`) 1024x1024 duzensiz Osmanli parke tasi PBR haritalari (`map`/`normalMap`/`roughnessMap`/`aoMap`), genis meydanlarda 5 m tekrari gideren world-space eskitme shader'i ve komsuya duyarli kesme kufeki bordur taslari (`syncRoadNeighbors`) ile iyilestirildi.

