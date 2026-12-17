import * as THREE from 'three';
import { Portal } from './portal.js';
import { SchoolWorld } from './school.js';
import { TheaterWorld } from './theater.js';
import { World360 } from './world360.js';
import { loadLibrary, guessType, distanceMeters } from './library.js';
import { Compass, GeoTracker, requestMotionPermission } from './sensors.js';
import { Tracker, isMobile } from './tracker.js';
import { AudioEngine } from './audio.js';

const CFG = Object.assign(
  {
    googleDrive: { apiKey: '', folderId: '', recursive: true },
    localManifest: 'videos/manifest.json',
    portal: { radius: 0.85, distance: 3.0, openDelay: 1.5 },
    theater: { walkScale: 3.5 },
    eyeHeight: 1.5,
    useCompass: true,
    useGeolocation: true,
    autoSelectNearest: true,
    nearestRadius: 3000,
    maxPixelRatio: 1.75,
    models: { school: '', theater: '' },
    geofence: { enabled: true, name: '大阪府立八尾高校', lat: 34.62359, lng: 135.5951, radius: 400 },
  },
  window.PORTAL_CONFIG || {},
);

const $ = (s) => document.querySelector(s);
const ui = {
  overlay: $('#start'),
  startBtn: $('#startBtn'),
  status: $('#status'),
  hud: $('#hud'),
  place: $('#placeLabel'),
  hint: $('#hint'),
  list: $('#videoList'),
  compass: $('#compass'),
  needle: $('#needle'),
  arrow: $('#portalArrow'),
  play: $('#btnPlay'),
  mute: $('#btnMute'),
  summon: $('#btnSummon'),
  back: $('#btnBack'),
  joy: $('#joystick'),
  knob: $('#knob'),
  badge: $('#poweredBy'),
  modeLabel: $('#modeLabel'),
  lock: $('#lock'),
  lockMsg: $('#lockMsg'),
};
const setStatus = (t) => (ui.status.textContent = t);

// ---------- レンダラー ----------
const canvas = $('#scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, CFG.maxPixelRatio));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.shadowMap.autoUpdate = false;

const camera = new THREE.PerspectiveCamera(68, window.innerWidth / window.innerHeight, 0.02, 400);
const size = renderer.getDrawingBufferSize(new THREE.Vector2());
// ポータルの向こう側は少し低い解像度で十分（負荷を大きく減らせる）
const RT_SCALE = 0.6;
const rt = new THREE.WebGLRenderTarget(Math.round(size.x * RT_SCALE), Math.round(size.y * RT_SCALE), { type: THREE.HalfFloatType, depthBuffer: true });
function resizeAll() {
  renderer.setSize(window.innerWidth, window.innerHeight);
  camera.aspect = window.innerWidth / window.innerHeight;
  const s = renderer.getDrawingBufferSize(new THREE.Vector2());
  rt.setSize(Math.round(s.x * RT_SCALE), Math.round(s.y * RT_SCALE));
}
// フレームレートを見て解像度を自動調整（カクつき防止）
let pixelRatio = Math.min(window.devicePixelRatio, CFG.maxPixelRatio);
let perfT = 0, perfFrames = 0;
function adaptQuality(dt) {
  perfT += dt;
  perfFrames++;
  if (perfT < 1.5) return;
  const fps = perfFrames / perfT;
  perfT = 0;
  perfFrames = 0;
  const max = Math.min(window.devicePixelRatio, CFG.maxPixelRatio);
  let next = pixelRatio;
  if (fps < 40 && pixelRatio > 0.9) next = Math.max(0.9, pixelRatio - 0.25);
  else if (fps > 56 && pixelRatio < max) next = Math.min(max, pixelRatio + 0.125);
  if (next !== pixelRatio) {
    pixelRatio = next;
    renderer.setPixelRatio(pixelRatio);
    resizeAll();
  }
}
const portalSphere = new THREE.Sphere();
const frustum = new THREE.Frustum();
const projView = new THREE.Matrix4();

window.addEventListener('resize', () => resizeAll());

// ---------- ワールド ----------
const portal = new Portal({ radius: CFG.portal.radius });
const portalScene = new THREE.Scene();
portalScene.add(portal.group);
const school = new SchoolWorld(renderer, { model: CFG.models.school });
const theater = new TheaterWorld(renderer, { walkScale: CFG.theater.walkScale, model: CFG.models.theater });
const world360 = new World360();
world360.useCompass = CFG.useCompass;
let current = school;
let destination = theater;
let shadowFrames = 4;

// ---------- 動画 ----------
const video = document.createElement('video');
video.crossOrigin = 'anonymous';
video.playsInline = true;
video.setAttribute('playsinline', '');
video.setAttribute('webkit-playsinline', '');
video.loop = true;
video.preload = 'auto';
const videoTex = new THREE.VideoTexture(video);
videoTex.colorSpace = THREE.SRGBColorSpace;
videoTex.minFilter = THREE.LinearFilter;
videoTex.generateMipmaps = false;
let library = [];
let selected = null;
let started = false;
let muted = false;

// ---------- センサー・音 ----------
const tracker = new Tracker({ eyeHeight: CFG.eyeHeight });
const compass = new Compass();
const geo = new GeoTracker();
const audio = new AudioEngine();

// ジョイスティックによる仮想移動（狭い部屋でも奥まで行けるように）
const joyOffset = new THREE.Vector3();
const joyVec = new THREE.Vector2();
let zoom = 1;

// ================= 動画の選択 =================
function renderList() {
  ui.list.innerHTML = '';
  if (!library.length) {
    ui.list.innerHTML = '<div class="empty">動画がありません。config.js に Google Drive のフォルダを設定してください。</div>';
    return;
  }
  const here = geo.position;
  for (const v of library) {
    const b = document.createElement('button');
    b.className = 'chip' + (v === selected ? ' active' : '');
    const badge = v.type === '360' ? '360°' : v.type === '2d' ? '2D' : '…';
    let dist = '';
    if (here && v.lat != null && v.lng != null) {
      const m = distanceMeters(here, v);
      dist = m < 1000 ? `${Math.round(m)}m` : `${(m / 1000).toFixed(1)}km`;
    }
    b.innerHTML = `<span class="badge b${v.type || 'x'}">${badge}</span><span class="t">${escapeHtml(v.title)}</span>${dist ? `<span class="d">📍${dist}</span>` : ''}`;
    b.onclick = () => selectVideo(v, true);
    ui.list.appendChild(b);
  }
}
const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function applyVideoType(v) {
  if (v.type === '360') {
    world360.setVideo(videoTex, { layout: v.layout || 'mono', heading: v.heading });
    destination = world360;
  } else {
    theater.setVideo(videoTex, video);
    destination = theater;
  }
  // 既に向こう側にいる場合は、そのまま新しい世界へ
  if (current !== school && current !== destination) {
    current = destination;
    audio.whoosh(0.6);
  }
  updatePlaceLabel();
}

function selectVideo(v, userAction = false) {
  selected = v;
  renderList();
  video.src = v.src;
  video.load();
  if (v.type) applyVideoType(v);
  const onMeta = () => {
    const w = video.videoWidth, h = video.videoHeight;
    if (w && h) {
      theater.setAspect(w / h);
      // 種別不明なら解像度から判定
      if (!v.type) {
        const g = guessType(v.name, w, h);
        v.type = g.type || '2d';
        v.layout = v.layout || g.layout;
        applyVideoType(v);
        renderList();
      }
    }
  };
  video.addEventListener('loadedmetadata', onMeta, { once: true });
  video.addEventListener('error', () => setStatus(`動画を読み込めません：${v.title}（共有設定・CORSを確認）`), { once: true });
  if (started || userAction) {
    const p = video.play();
    p && p.catch(() => {
      // 自動再生がブロックされたらミュートで再生
      video.muted = true;
      video.play().catch(() => {});
    });
  }
  ui.play.textContent = '⏸';
}

function pickInitialVideo() {
  if (!library.length) return null;
  const here = geo.position;
  if (CFG.autoSelectNearest && here) {
    let best = null, bd = Infinity;
    for (const v of library) {
      if (v.lat == null || v.lng == null) continue;
      const d = distanceMeters(here, v);
      if (d < bd) {
        bd = d;
        best = v;
      }
    }
    if (best && bd <= CFG.nearestRadius) return best;
  }
  return library[0];
}

// ================= 起動 =================
// ---- ジオフェンス：指定した場所の近くでだけ使えるようにする ----
const fence = CFG.geofence || {};
let fenceOK = !fence.enabled;
let outsideCount = 0;
function fenceDistance(p) {
  return distanceMeters(p, fence);
}
function insideFence(p) {
  // GPS の誤差（最大150m）は利用者に有利に見る
  return fenceDistance(p) - Math.min(p.accuracy || 0, 150) <= fence.radius;
}
function lock(msg) {
  fenceOK = false;
  video.pause();
  video.removeAttribute('src');
  video.load();
  library = [];
  renderList();
  started = false;
  ui.lockMsg.textContent = msg;
  ui.lock.hidden = false;
  ui.overlay.classList.add('hide');
}
function checkLocation() {
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve({ ok: false, msg: 'この端末では位置情報が使えないため、利用できません。' });
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const p = { lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy };
        geo.position = p;
        if (insideFence(p)) resolve({ ok: true });
        else {
          const d = fenceDistance(p);
          resolve({ ok: false, msg: `この体験は${fence.name}の敷地内でのみ利用できます。（現在地から約${d < 1000 ? Math.round(d) + 'm' : (d / 1000).toFixed(1) + 'km'}）` });
        }
      },
      (err) => resolve({ ok: false, msg: err.code === 1 ? '位置情報の利用が許可されていません。ブラウザの設定で位置情報を許可してから、もう一度開いてください。' : '現在地を取得できませんでした。屋外や窓際で、もう一度お試しください。' }),
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 },
    );
  });
}
function watchFence() {
  geo.onChange((p) => {
    if (!fenceOK) return;
    if (insideFence(p)) outsideCount = 0;
    else if (++outsideCount >= 2) lock(`${fence.name}の敷地を離れたため、終了しました。`);
  });
  geo.start();
}

ui.startBtn.disabled = false;
if (fence.enabled) {
  ui.startBtn.textContent = '現在地を確認する';
  setStatus(`${fence.name}の敷地内でのみ利用できます`);
  ui.startBtn.addEventListener('click', async (e) => {
    if (fenceOK) return;
    e.stopImmediatePropagation();
    ui.startBtn.disabled = true;
    setStatus('現在地を確認中…');
    const r = await checkLocation();
    if (!r.ok) return lock(r.msg);
    fenceOK = true;
    watchFence();
    await boot();
    ui.startBtn.textContent = 'はじめる';
  }, { capture: true });
}

async function boot() {
  setStatus('動画ライブラリを読み込み中…');
  const { videos, errors } = await loadLibrary(CFG, setStatus);
  library = videos;
  if (CFG.useGeolocation && library.some((v) => v.lat != null)) {
    // 位置情報で近い順に並べ替え
    geo.onChange(() => {
      library.sort((a, b) => dist(a) - dist(b));
      renderList();
    });
  }
  renderList();
  setStatus(errors.length ? `⚠ ${errors.join(' / ')}` : `${library.length} 本の動画を見つけました`);
  ui.startBtn.disabled = false;
}
const dist = (v) => (geo.position && v.lat != null ? distanceMeters(geo.position, v) : 1e12);

ui.startBtn.addEventListener('click', async () => {
  ui.startBtn.disabled = true;
  audio.init();
  audio.resume();
  audio.attachVideo(video);
  const motionOK = await requestMotionPermission();
  if (CFG.useCompass) compass.start();
  if (CFG.useGeolocation && !fence.enabled) geo.start();
  const first = pickInitialVideo();
  if (first) selectVideo(first, true);
  started = true;

  const useXR = isMobile() && !new URLSearchParams(location.search).has('noar');
  if (useXR) {
    setStatus('カメラを起動中…（周りを映すようにゆっくり動かしてください）');
    try {
      await tracker.startXR8($('#camerafeed'));
      ui.badge.hidden = false;
    } catch (e) {
      console.warn(e);
      setStatus('ARトラッキングが使えないため、ジャイロモードで起動します：' + e.message);
      tracker.startGyro();
    }
  } else if (isMobile() && motionOK !== false) {
    tracker.startGyro();
  } else {
    tracker.startDesktop(canvas);
  }
  document.body.classList.add('running', `mode-${tracker.mode}`);
  ui.modeLabel.textContent = { xr8: 'AR（歩いて移動）', gyro: 'ジャイロ（スティックで移動）', desktop: 'PC（ドラッグ＋WASD）' }[tracker.mode];
  ui.overlay.classList.add('hide');
  openPortalSoon();
});

function openPortalSoon() {
  setTimeout(() => {
    summonPortal();
  }, CFG.portal.openDelay * 1000);
}

function summonPortal() {
  const pos = trackedPos();
  portal.placeInFront(pos, tracker.quaternion, CFG.portal.distance);
  portal.aperture = 0;
  portal.open();
  lastSide = 1;
  audio.whoosh(1);
  ui.hint.textContent = 'ポータルが開きました。スマホを持ったまま、輪の中を通り抜けてください';
  ui.hint.classList.add('show');
  setTimeout(() => ui.hint.classList.remove('show'), 6000);
}

// ================= UI =================
ui.play.onclick = () => {
  if (video.paused) {
    video.play();
    ui.play.textContent = '⏸';
  } else {
    video.pause();
    ui.play.textContent = '▶';
  }
};
ui.mute.onclick = () => {
  muted = !muted;
  // WebAudio 経由ならゲインで、そうでなければ要素で消音
  video.muted = audio.videoGain ? false : muted;
  ui.mute.textContent = muted ? '🔇' : '🔊';
};
ui.summon.onclick = () => summonPortal();
ui.back.onclick = () => {
  if (current !== school) {
    current = school;
    audio.whoosh(0.7);
    updatePlaceLabel();
  }
};
function updatePlaceLabel() {
  ui.place.textContent = current === school ? '🏫 学校' : current === theater ? '🎬 劇場' : '🌐 360°';
  document.body.dataset.world = current.name;
  ui.back.hidden = current === school;
}

// ピンチズーム（劇場・360のみ）
const pointers = new Map();
let pinch0 = null;
canvas.addEventListener('pointerdown', (e) => pointers.set(e.pointerId, e));
canvas.addEventListener('pointermove', (e) => {
  if (!pointers.has(e.pointerId)) return;
  pointers.set(e.pointerId, e);
  if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    const d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
    if (pinch0 == null) pinch0 = { d, z: zoom };
    zoom = THREE.MathUtils.clamp((pinch0.z * d) / pinch0.d, 1, 4);
  }
});
const endPointer = (e) => {
  pointers.delete(e.pointerId);
  if (pointers.size < 2) pinch0 = null;
};
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);
canvas.addEventListener('wheel', (e) => {
  zoom = THREE.MathUtils.clamp(zoom * Math.exp(-e.deltaY * 0.001), 1, 4);
});

// ジョイスティック
{
  let id = null, cx = 0, cy = 0;
  ui.joy.addEventListener('pointerdown', (e) => {
    id = e.pointerId;
    const r = ui.joy.getBoundingClientRect();
    cx = r.left + r.width / 2;
    cy = r.top + r.height / 2;
    ui.joy.setPointerCapture(id);
  });
  ui.joy.addEventListener('pointermove', (e) => {
    if (e.pointerId !== id) return;
    const dx = e.clientX - cx, dy = e.clientY - cy;
    const m = Math.min(1, Math.hypot(dx, dy) / 45);
    const a = Math.atan2(dy, dx);
    joyVec.set(Math.cos(a) * m, Math.sin(a) * m);
    ui.knob.style.transform = `translate(${joyVec.x * 40}px, ${joyVec.y * 40}px)`;
  });
  const up = () => {
    id = null;
    joyVec.set(0, 0);
    ui.knob.style.transform = '';
  };
  ui.joy.addEventListener('pointerup', up);
  ui.joy.addEventListener('pointercancel', up);
}

// ================= メインループ =================
const tmpV = new THREE.Vector3();
const local = new THREE.Vector3();
let lastSide = 1;
let lastT = performance.now();

function trackedPos(out = new THREE.Vector3()) {
  return out.copy(tracker.position).add(joyOffset);
}

const camOut = new THREE.Vector3();
const ctx = { portal, video, compass, cameraPos: new THREE.Vector3() };

function setCamera(world) {
  camera.position.copy(world.cameraPosition(trackedPos(tmpV), portal, camOut));
  camera.quaternion.copy(tracker.quaternion);
  camera.updateMatrixWorld();
  ctx.cameraPos.copy(camera.position);
}

function updateProjection() {
  const z = current === school ? 1 : zoom;
  if (tracker.projection) camera.projectionMatrix.copy(tracker.projection);
  else {
    camera.fov = 68;
    camera.updateProjectionMatrix();
  }
  camera.projectionMatrix.elements[0] *= z;
  camera.projectionMatrix.elements[5] *= z;
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
}

function render(world, target) {
  if (world === school && shadowFrames > 0) {
    renderer.shadowMap.needsUpdate = true;
    shadowFrames--;
  }
  renderer.setRenderTarget(target);
  renderer.render(world.scene, camera);
}

function frame() {
  const now = performance.now();
  const dt = Math.min((now - lastT) / 1000, 0.1);
  lastT = now;
  if (started) adaptQuality(dt);
  tracker.update(dt);

  // ジョイスティック移動（カメラの向き基準）
  if (joyVec.lengthSq() > 0.001) {
    const f = new THREE.Vector3(0, 0, -1).applyQuaternion(tracker.quaternion);
    const yaw = Math.atan2(-f.x, -f.z);
    const mv = new THREE.Vector3(joyVec.x, 0, joyVec.y).multiplyScalar(1.5 * dt).applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    joyOffset.add(mv);
  }

  compass.update(tracker.quaternion, dt);
  portal.update(dt, renderer);
  updateProjection();

  // ---- ポータル通過判定 ----
  portal.toLocal(trackedPos(tmpV), local);
  const lateral = Math.hypot(local.x, local.y);
  const inside = lateral < portal.radius * portal.aperture * 0.98;
  const side = local.z >= 0 ? 1 : -1;
  if (portal.isOpen && side !== lastSide && inside && destination) {
    current = current === school ? destination : school;
    audio.whoosh(0.9);
    if (navigator.vibrate) navigator.vibrate(40);
    updatePlaceLabel();
  }
  lastSide = side;

  const other = current === school ? destination : school;

  // ---- 向こう側をレンダーターゲットへ ----
  // ポータルが画面に映っている時だけ向こう側を描く
  setCamera(current);
  projView.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  frustum.setFromProjectionMatrix(projView);
  portalSphere.set(portal.group.position, portal.radius * 1.3);
  const portalVisible = frustum.intersectsSphere(portalSphere);
  if (portal.isOpen && other && portalVisible) {
    setCamera(other);
    other.update(dt, ctx);
    render(other, rt);
    portal.diskUniforms.tOther.value = rt.texture;
  }

  // ---- 現在の世界 → その上にポータル（深度テストで机などに隠れる） ----
  setCamera(current);
  current.update(dt, ctx);
  render(current, null);
  if (portal.isOpen || portal.target > 0) {
    renderer.autoClear = false;
    renderer.render(portalScene, camera);
    renderer.autoClear = true;
  }

  // ---- 音 ----
  const camP = trackedPos(tmpV);
  const dPortal = camP.distanceTo(portal.group.position);
  const portalLevel = Math.min(1, portal.aperture) * Math.min(1, 1.6 / Math.max(dPortal, 0.3));
  let vGain = 0, pan = 0;
  if (!muted) {
    if (current === school) {
      // 学校にいる時はポータル越しにうっすら聞こえる
      vGain = 0.5 * portalLevel * (destination ? 1 : 0);
    } else if (current === theater) {
      setCamera(theater);
      const ds = theater.distanceToScreen(camera.position.clone());
      vGain = THREE.MathUtils.clamp(1.6 / Math.max(ds / 6, 0.6), 0.35, 1.3);
    } else vGain = 1;
  }
  audio.update(started ? portalLevel : 0, { gain: vGain, pan });

  updateHud();
  requestAnimationFrame(frame);
}

function updateHud() {
  const f = new THREE.Vector3(0, 0, -1).applyQuaternion(tracker.quaternion);
  const camYaw = Math.atan2(-f.x, -f.z);
  // コンパス（北の向き）
  if (compass.valid) {
    ui.compass.hidden = false;
    const rel = compass.northYaw - camYaw; // 正 = 左
    ui.needle.style.transform = `rotate(${-rel}rad)`;
  } else ui.compass.hidden = true;
  // 向こう側の世界でポータルが画面外にある時は方向を示す
  if (current !== school && portal.isOpen) {
    const p = portal.group.position.clone();
    setCamera(current);
    const v = p.clone().project(camera);
    const off = v.z > 1 || Math.abs(v.x) > 1 || Math.abs(v.y) > 1;
    ui.arrow.hidden = !off;
    if (off) {
      const to = portal.group.position.clone().sub(trackedPos());
      const yawTo = Math.atan2(-to.x, -to.z);
      let rel = yawTo - camYaw;
      rel = Math.atan2(Math.sin(rel), Math.cos(rel));
      ui.arrow.style.transform = `translate(-50%,-50%) rotate(${-rel}rad)`;
    }
  } else ui.arrow.hidden = true;
}

updatePlaceLabel();
requestAnimationFrame(frame);
if (!fence.enabled) boot();

// デバッグ用
window.__portal = { teleport: (x, y, z) => { tracker.position.set(x, y, z); joyOffset.set(0, 0, 0); lastSide = portal.toLocal(new THREE.Vector3(x, y, z)).z >= 0 ? 1 : -1; }, setWorld: (n) => { current = { school, theater, '360': world360 }[n]; updatePlaceLabel(); }, portal, tracker, school, theater, world360, get current() { return current; }, selectVideo, library: () => library, summonPortal, joyOffset };
