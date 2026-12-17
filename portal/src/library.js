// 動画ライブラリ：Google Drive のフォルダと、同梱の videos/manifest.json から動画を自動で集める。
//
// 種別（360 / 2D）の判定の優先順：
//   1) portal.json（Drive フォルダ内 or manifest）の指定
//   2) Drive の「説明」欄に書いた key=value（例: type=360 heading=120 lat=35.68 lng=139.76）
//   3) ファイル名（_360 / 360 / equirect / vr → 360、_tb / _sbs → ステレオ360）
//   4) 解像度の縦横比（2:1 なら 360）— 読み込み後に再判定もする

const DRIVE = 'https://www.googleapis.com/drive/v3/files';

export function parseTags(text = '') {
  const out = {};
  if (!text) return out;
  const t = text.trim();
  if (t.startsWith('{')) {
    try {
      return JSON.parse(t);
    } catch { /* fallthrough */ }
  }
  for (const m of t.matchAll(/([a-zA-Z_]+)\s*[=:]\s*([^\s,;]+)/g)) out[m[1].toLowerCase()] = m[2];
  return out;
}

export function guessType(name = '', width, height) {
  const n = name.toLowerCase();
  if (/(^|[^a-z])(tb|ou|360tb|3dv)([^a-z]|$)/.test(n)) return { type: '360', layout: 'tb' };
  if (/(^|[^a-z])(sbs|lr|3dh)([^a-z]|$)/.test(n) && /360|vr/.test(n)) return { type: '360', layout: 'sbs' };
  if (/360|equirect|equi|vr|pano|insta360|theta|gopro.?max/.test(n)) return { type: '360', layout: 'mono' };
  if (/(^|[^a-z0-9])2d([^a-z]|$)|flat/.test(n)) return { type: '2d' };
  if (width && height) {
    const r = width / height;
    if (Math.abs(r - 2) < 0.06) return { type: '360', layout: 'mono' };
    if (Math.abs(r - 1) < 0.02 && width >= 2880) return { type: '360', layout: 'tb' };
    return { type: '2d' };
  }
  return { type: null };
}

function normalize(v) {
  const num = (x) => (x === undefined || x === null || x === '' ? null : Number(x));
  let type = v.type ? String(v.type).toLowerCase() : null;
  if (type === '2d' || type === 'flat') type = '2d';
  else if (type && type.includes('360')) type = '360';
  else type = null;
  return {
    id: v.id || v.src,
    title: v.title || (v.name || v.src || '').replace(/\.[^.]+$/, ''),
    name: v.name || v.src,
    src: v.src,
    type,
    layout: v.layout || null,
    lat: num(v.lat),
    lng: num(v.lng ?? v.lon),
    heading: num(v.heading),
    width: num(v.width),
    height: num(v.height),
    thumbnail: v.thumbnail || null,
    source: v.source || 'local',
  };
}

async function driveList(apiKey, folderId, recursive, depth = 0) {
  const files = [];
  let pageToken = '';
  do {
    const q = encodeURIComponent(`'${folderId}' in parents and trashed = false`);
    const fields = encodeURIComponent('nextPageToken,files(id,name,mimeType,size,description,thumbnailLink,videoMediaMetadata,shortcutDetails)');
    const url = `${DRIVE}?q=${q}&fields=${fields}&pageSize=1000&orderBy=name&supportsAllDrives=true&includeItemsFromAllDrives=true&key=${apiKey}${pageToken ? `&pageToken=${pageToken}` : ''}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Google Drive API ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const json = await res.json();
    for (const f of json.files || []) {
      if (f.mimeType === 'application/vnd.google-apps.shortcut' && f.shortcutDetails) {
        f.id = f.shortcutDetails.targetId;
        f.mimeType = f.shortcutDetails.targetMimeType;
      }
      if (f.mimeType === 'application/vnd.google-apps.folder') {
        if (recursive && depth < 3) files.push(...(await driveList(apiKey, f.id, recursive, depth + 1)));
      } else files.push(f);
    }
    pageToken = json.nextPageToken;
  } while (pageToken);
  return files;
}

export async function loadLibrary(cfg, log = () => {}) {
  const videos = [];
  const errors = [];

  // ---- 同梱（ローカル）動画 ----
  if (cfg.localManifest) {
    try {
      const res = await fetch(cfg.localManifest, { cache: 'no-cache' });
      if (res.ok) {
        const json = await res.json();
        const base = new URL(cfg.localManifest, location.href);
        for (const v of json.videos || []) {
          videos.push(normalize({ ...v, src: new URL(v.src, base).href, source: 'local' }));
        }
        log(`同梱動画 ${json.videos?.length || 0} 件`);
      }
    } catch (e) {
      errors.push(`manifest: ${e.message}`);
    }
  }

  // ---- Google Drive ----
  const gd = cfg.googleDrive || {};
  if (gd.apiKey && gd.folderId) {
    try {
      log('Google Drive を読み込み中…');
      const files = await driveList(gd.apiKey, gd.folderId, gd.recursive);
      const media = (id) => `${DRIVE}/${id}?alt=media&supportsAllDrives=true&key=${gd.apiKey}`;
      // フォルダ内の portal.json で個別設定
      let meta = {};
      const metaFile = files.find((f) => /^(portal|videos|config)\.json$/i.test(f.name));
      if (metaFile) {
        try {
          const j = await (await fetch(media(metaFile.id))).json();
          meta = j.videos || j;
        } catch (e) {
          errors.push(`portal.json: ${e.message}`);
        }
      }
      let n = 0;
      for (const f of files) {
        if (!f.mimeType?.startsWith('video/')) continue;
        const m = { ...parseTags(f.description), ...(meta[f.name] || meta[f.id] || {}) };
        const vm = f.videoMediaMetadata || {};
        const v = normalize({
          id: f.id,
          name: f.name,
          title: m.title,
          src: media(f.id),
          type: m.type,
          layout: m.layout,
          lat: m.lat,
          lng: m.lng ?? m.lon,
          heading: m.heading,
          width: vm.width,
          height: vm.height,
          thumbnail: f.thumbnailLink,
          source: 'drive',
        });
        videos.push(v);
        n++;
      }
      log(`Google Drive から ${n} 件`);
    } catch (e) {
      errors.push(e.message);
      log('Google Drive の読み込みに失敗：' + e.message);
    }
  }

  for (const v of videos) {
    if (!v.type) {
      const g = guessType(v.name, v.width, v.height);
      v.type = g.type;
      v.layout = v.layout || g.layout || null;
    } else if (v.type === '360' && !v.layout) {
      v.layout = guessType(v.name).layout || 'mono';
    }
  }
  return { videos, errors };
}

/** 緯度経度の距離（m） */
export function distanceMeters(a, b) {
  const R = 6371000, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

/** a から b への方位（度） */
export function bearing(a, b) {
  const rad = Math.PI / 180;
  const y = Math.sin((b.lng - a.lng) * rad) * Math.cos(b.lat * rad);
  const x = Math.cos(a.lat * rad) * Math.sin(b.lat * rad) - Math.sin(a.lat * rad) * Math.cos(b.lat * rad) * Math.cos((b.lng - a.lng) * rad);
  return (Math.atan2(y, x) / rad + 360) % 360;
}
