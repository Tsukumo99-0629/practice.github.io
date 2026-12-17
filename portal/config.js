// ===== ポータル設定 =====
// Google Drive のフォルダに動画を入れるだけで、自動でリストに並びます。
window.PORTAL_CONFIG = {
  googleDrive: {
    // Google Cloud Console で作成した API キー（Drive API を有効化、HTTPリファラー制限推奨）
    apiKey: '',
    // フォルダURL https://drive.google.com/drive/folders/XXXXXXXX の XXXXXXXX 部分
    // ※フォルダは「リンクを知っている全員が閲覧可」にしてください
    folderId: '1tFCAia2SZ9TqmX7buZl2-wxbswiBomvW', // IMMERSIVE フォルダ
    recursive: true, // サブフォルダも読む
  },
  // 同梱動画（オフライン・パッケージ用）。videos/manifest.json に列挙
  localManifest: 'videos/manifest.json',

  portal: { radius: 0.85, distance: 3.0, openDelay: 1.5 }, // 半径・出現距離(m)・開くまでの秒数
  theater: { walkScale: 3.5 }, // 劇場内で1m歩くと何m進むか（近づくほど大きく見える）
  eyeHeight: 1.5,              // 目の高さ（m）

  useCompass: true,            // 360動画を実際の方位に合わせる
  useGeolocation: true,        // 現在地に近い動画を優先
  autoSelectNearest: true,
  nearestRadius: 3000,         // この距離(m)以内に撮影地がある動画を自動選択

  // この場所の半径(m)以内でだけ使える（離れると自動で終了）
  geofence: { enabled: true, name: '大阪府立八尾高校', lat: 34.62359, lng: 135.5951, radius: 400 },

  maxPixelRatio: 1.75,
  // さらに写実的にしたい場合は GLB モデルを指定（空なら手続き生成）
  models: { school: '', theater: '' },
};
