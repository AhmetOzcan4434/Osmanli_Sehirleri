// Yapi katalogu (registry). Yeni yapi eklemek icin CATALOG'a bir giris eklemek yeterlidir.
// Alanlar README.md icinde belgelenmistir.
export const GRID = { cellSize: 5, cols: 160, rows: 160 }; // cellSize: metre / hucre (tum yapilar 1:1 olcek, scale: 1)

export const CATEGORIES = {
  landmark: { name: 'Simgeler', icon: '🏛️' },
  house:    { name: 'Konutlar', icon: '🏠' },
  palace:   { name: 'Saraylar', icon: '🕌' },
  mosque:   { name: 'Camiler', icon: '🕌' },
  road:     { name: 'Yollar & Zemin', icon: '🪨' },
};

export const CATALOG = [
  {
    id: 'kiz_kulesi',
    name: 'Kız Kulesi',
    glb: 'kiz_kulesi.glb',
    footprint: { w: 8, d: 7 },   // hucre cinsinden (x, z)
    scale: 1.0,                  // glb'ye uygulanan olcek
    icon: '🗼',
    category: 'landmark',
    waterborne: true,            // ada disina (denize) da yerlestirilebilir
    hideNodes: ['^bosphorus_'],  // glb icindeki gizlenecek node adlari (regex)
    description: 'Üsküdar açıklarındaki ikonik kule.',
  },
  {
    id: 'zeyrek_evi',
    name: 'Zeyrek Evi',
    glb: 'zeyrek_evi.glb',
    footprint: { w: 2, d: 2 },
    scale: 1.0,
    icon: '🏠',
    category: 'house',
    hideNodes: ['^street_cobble_apron$', '^street_stone_curb$'],
    description: 'Tarihi ahşap köşk (cumbalı Osmanlı evi).',
  },
  {
    id: 'safranbolu_konagi',
    name: 'Safranbolu Konağı',
    glb: 'safranbolu_konagi.glb',
    footprint: { w: 4, d: 4 },
    scale: 1.0,
    icon: '🏡',
    category: 'house',
    hideNodes: ['^garden_'],
    description: 'Çift cumbalı, payandalı ve alaturka kiremit çatılı tarihi Safranbolu konağı.',
  },
  {
    id: 'topkapi_sarayi',
    name: 'Topkapı Sarayı',
    glb: 'topkapi_sarayi.glb',
    footprint: { w: 50, d: 28 },
    scale: 1.0,
    icon: '🏰',
    category: 'palace',
    hideNodes: [],
    description: 'Sarayburnu\'ndaki saray külliyesi (avlular, harem, sur).',
  },
  {
    id: 'ishak_pasa_sarayi',
    name: 'İshak Paşa Sarayı',
    glb: 'ishak_pasa_sarayi.glb',
    footprint: { w: 24, d: 10 },
    scale: 1.0,
    icon: '🕌',
    category: 'palace',
    hideNodes: [],
    description: 'Doğubayazıt\'taki iki avlulu, taç kapılı, almaşık minareli ve konik külahlı türbeli tarihi saray külliyesi.',
  },
  {
    id: 'izmir_saat_kulesi',
    name: 'İzmir Saat Kulesi',
    glb: 'izmir_saat_kulesi.glb',
    footprint: { w: 2, d: 2 },
    scale: 1.0,
    icon: '🕰️',
    category: 'landmark',
    hideNodes: [],
    description: 'Konak Meydanı\'ndaki 25 m yüksekliğinde, dört çeşmeli mermer kaideli, revaklı ve sekizgen gövdeli tarihi saat kulesi.',
  },
  {
    id: 'sultanahmet_camii',
    name: 'Sultanahmet Camii',
    glb: 'sultanahmet_camii.glb',
    footprint: { w: 14, d: 26 },
    scale: 1.0,
    icon: '🕌',
    category: 'mosque',
    hideNodes: [],
    description: 'İstanbul\'daki altı minareli (16 şerefeli), kademeli kubbeli, 30 kubbeli revaklı avlulu ve altıgen şadırvanlı tarihi selatin camii.',
  },
  {
    id: 'arnavut_kaldirimi',
    name: 'Arnavut Kaldırımı',
    procedural: 'arnavut_kaldirimi',
    footprint: { w: 1, d: 1 },
    scale: 1.0,
    castShadow: false,
    paintable: true,
    icon: '🪨',
    category: 'road',
    hideNodes: [],
    description: 'Geleneksel taş döşeli Arnavut kaldırımı yol/zemin karosu (1×1 hücre, 5×5 m).',
  },
];
