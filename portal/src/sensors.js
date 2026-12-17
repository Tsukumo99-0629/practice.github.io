// 端末センサー：コンパス（方位）と位置情報
import * as THREE from 'three';

/** iOS 13+ のモーションセンサー許可（ユーザー操作の中で呼ぶ） */
export async function requestMotionPermission() {
  const reqs = [];
  if (typeof DeviceOrientationEvent !== 'undefined' && DeviceOrientationEvent.requestPermission) reqs.push(DeviceOrientationEvent.requestPermission());
  if (typeof DeviceMotionEvent !== 'undefined' && DeviceMotionEvent.requestPermission) reqs.push(DeviceMotionEvent.requestPermission());
  try {
    const r = await Promise.all(reqs);
    return r.every((x) => x === 'granted');
  } catch {
    return false;
  }
}

/**
 * 背面カメラが向いている方位（北=0, 東=90）を推定する。
 * トラッキング座標系の「北」の向き（northYaw）は、カメラのヨー角と方位の差から平滑化して求める。
 */
export class Compass {
  constructor() {
    this.heading = null;
    this.valid = false;
    this.northYaw = 0;
    this._s = 0;
    this._c = 0;
    this._w = 0;
    this._onAbs = (e) => this._fromEuler(e, true);
    this._onRel = (e) => {
      if (typeof e.webkitCompassHeading === 'number' && !Number.isNaN(e.webkitCompassHeading)) {
        // iOS：端末を立てて持つと背面カメラ方向の方位になる
        this.heading = e.webkitCompassHeading;
        this.accuracy = e.webkitCompassAccuracy;
      } else if (e.absolute) this._fromEuler(e, true);
    };
  }

  start() {
    window.addEventListener('deviceorientationabsolute', this._onAbs);
    window.addEventListener('deviceorientation', this._onRel);
  }

  _fromEuler(e, absolute) {
    if (!absolute || e.alpha == null) return;
    const d = Math.PI / 180;
    const a = e.alpha * d, b = e.beta * d, g = e.gamma * d;
    const ca = Math.cos(a), sa = Math.sin(a), sb = Math.sin(b), cg = Math.cos(g), sg = Math.sin(g);
    // 端末の -Z（背面カメラ）を地球座標(東,北)に射影
    const east = -ca * sg - sa * sb * cg;
    const north = -sa * sg + ca * sb * cg;
    if (Math.hypot(east, north) < 0.2) return; // 真上/真下を向いている
    this.heading = ((Math.atan2(east, north) / d) + 360) % 360;
  }

  /** トラッキング中のカメラ姿勢と組み合わせて北の向きを更新 */
  update(camQuat, dt) {
    if (this.heading == null) return;
    const f = new THREE.Vector3(0, 0, -1).applyQuaternion(camQuat);
    const horiz = Math.hypot(f.x, f.z);
    if (horiz < 0.5) return;
    const camYaw = Math.atan2(-f.x, -f.z);
    const ny = camYaw + THREE.MathUtils.degToRad(this.heading);
    const k = Math.min(1, dt * 0.8) * horiz;
    this._s += (Math.sin(ny) - this._s) * k;
    this._c += (Math.cos(ny) - this._c) * k;
    this._w = Math.min(1, this._w + dt * 0.5);
    if (Math.hypot(this._s, this._c) > 0.3) {
      this.northYaw = Math.atan2(this._s, this._c);
      this.valid = this._w > 0.5;
    }
  }
}

export class GeoTracker {
  constructor() {
    this.position = null;
    this.listeners = [];
  }
  start() {
    if (!navigator.geolocation) return;
    navigator.geolocation.watchPosition(
      (p) => {
        this.position = { lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy };
        this.listeners.forEach((f) => f(this.position));
      },
      (err) => console.warn('位置情報エラー', err.message),
      { enableHighAccuracy: true, maximumAge: 10000, timeout: 20000 },
    );
  }
  onChange(f) {
    this.listeners.push(f);
  }
}
