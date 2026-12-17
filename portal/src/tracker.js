// カメラ姿勢の取得。
//  xr8     : 8th Wall エンジン（SLAMで6DoF：実際に歩いて移動できる）
//  gyro    : ジャイロのみ（向きだけ。移動はジョイスティック）
//  desktop : マウスドラッグ＋WASD
import * as THREE from 'three';

export function isMobile() {
  return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent));
}

function waitForXR8(timeout = 15000) {
  return new Promise((resolve, reject) => {
    if (window.XR8) return resolve(window.XR8);
    const t = setTimeout(() => reject(new Error('8th Wall エンジンを読み込めませんでした')), timeout);
    window.addEventListener('xrloaded', () => {
      clearTimeout(t);
      resolve(window.XR8);
    }, { once: true });
  });
}

export class Tracker {
  constructor({ eyeHeight = 1.5 } = {}) {
    this.mode = 'none';
    this.eyeHeight = eyeHeight;
    this.position = new THREE.Vector3(0, eyeHeight, 0);
    this.quaternion = new THREE.Quaternion();
    this.projection = null; // 8th Wall のカメラ内部パラメータ（Matrix4）
    this.hasPose = false;
    this.status = '';
    this._yaw = 0;
    this._pitch = 0;
    this._keys = new Set();
    // センサーからの生の姿勢（ここから滑らかにして position/quaternion に反映）
    this._rawPos = this.position.clone();
    this._rawQuat = new THREE.Quaternion();
    this._fresh = true;
    this.smoothing = 1; // 0=なし 1=標準 2=強め
  }

  /** 揺れを抑えつつ、速い動きには遅れずに追従する（速度に応じて追従の速さを変える） */
  _smooth(dt) {
    if (this._fresh) {
      this.position.copy(this._rawPos);
      this.quaternion.copy(this._rawQuat);
      this._fresh = false;
      return;
    }
    const dp = this._rawPos.distanceTo(this.position);
    if (dp > 0.6) {
      // 再センタリングなどの大ジャンプは即座に反映
      this.position.copy(this._rawPos);
      this.quaternion.copy(this._rawQuat);
      return;
    }
    const k = this.smoothing;
    if (!k) {
      this.position.copy(this._rawPos);
      this.quaternion.copy(this._rawQuat);
      return;
    }
    const ang = this.quaternion.angleTo(this._rawQuat);
    const tp = (0.05 * k) / (1 + dp * 30);
    const tr = (0.045 * k) / (1 + ang * 10);
    this.position.lerp(this._rawPos, 1 - Math.exp(-dt / tp));
    this.quaternion.slerp(this._rawQuat, 1 - Math.exp(-dt / tr));
  }

  async startXR8(camCanvas) {
    const XR8 = await waitForXR8();
    const dpr = Math.min(window.devicePixelRatio, 2);
    const fit = () => {
      camCanvas.width = Math.round(window.innerWidth * dpr);
      camCanvas.height = Math.round(window.innerHeight * dpr);
    };
    fit();
    window.addEventListener('resize', fit);
    XR8.XrController.configure({ disableWorldTracking: false, scale: 'responsive' });
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('カメラの起動がタイムアウトしました')), 25000);
      const updateProj = (w, h) =>
        XR8.XrController.updateCameraProjectionMatrix({
          cam: { pixelRectWidth: w, pixelRectHeight: h, nearClipPlane: 0.02, farClipPlane: 400 },
          origin: { x: 0, y: this.eyeHeight, z: 0 },
          facing: { w: 1, x: 0, y: 0, z: 0 },
        });
      XR8.addCameraPipelineModules([
        XR8.GlTextureRenderer.pipelineModule(),
        XR8.XrController.pipelineModule(),
        {
          name: 'portal-tracker',
          onStart: ({ canvasWidth, canvasHeight }) => {
            updateProj(canvasWidth, canvasHeight);
            clearTimeout(timer);
            resolve();
          },
          onCanvasSizeChange: ({ canvasWidth, canvasHeight }) => updateProj(canvasWidth, canvasHeight),
          onUpdate: ({ processCpuResult }) => {
            const r = processCpuResult && processCpuResult.reality;
            if (!r) return;
            this._rawPos.set(r.position.x, r.position.y, r.position.z);
            this._rawQuat.set(r.rotation.x, r.rotation.y, r.rotation.z, r.rotation.w);
            if (r.intrinsics) (this.projection ||= new THREE.Matrix4()).fromArray(r.intrinsics);
            this.trackingStatus = r.trackingStatus;
            this.hasPose = true;
          },
          onCameraStatusChange: ({ status }) => {
            this.status = status;
            if (status === 'failed') {
              clearTimeout(timer);
              reject(new Error('カメラへのアクセスが拒否されました'));
            }
          },
          onException: (e) => {
            clearTimeout(timer);
            reject(e instanceof Error ? e : new Error(String(e)));
          },
        },
      ]);
      XR8.run({ canvas: camCanvas, allowedDevices: XR8.XrConfig.device().MOBILE });
    });
    this.mode = 'xr8';
    this.XR8 = XR8;
  }

  recenter() {
    if (this.mode === 'xr8') this.XR8.XrController.recenter();
    else {
      this.position.set(0, this.eyeHeight, 0);
      this._rawPos.copy(this.position);
      this._yawOffset = this._rawYaw ?? 0;
      this._yaw = 0;
    }
  }

  startGyro() {
    this.mode = 'gyro';
    const zee = new THREE.Vector3(0, 0, 1);
    const q1 = new THREE.Quaternion(-Math.sqrt(0.5), 0, 0, Math.sqrt(0.5));
    const euler = new THREE.Euler();
    const q0 = new THREE.Quaternion();
    const qYaw = new THREE.Quaternion();
    this._yawOffset = null;
    window.addEventListener('deviceorientation', (e) => {
      if (e.alpha == null) return;
      const d = Math.PI / 180;
      euler.set(e.beta * d, e.alpha * d, -e.gamma * d, 'YXZ');
      const q = new THREE.Quaternion().setFromEuler(euler).multiply(q1);
      const orient = (screen.orientation?.angle ?? window.orientation ?? 0) * d;
      q.multiply(q0.setFromAxisAngle(zee, -orient));
      // 起動時の向きを正面（-Z）にする
      const f = new THREE.Vector3(0, 0, -1).applyQuaternion(q);
      this._rawYaw = Math.atan2(-f.x, -f.z);
      if (this._yawOffset == null) this._yawOffset = this._rawYaw;
      qYaw.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -this._yawOffset);
      this._rawQuat.copy(qYaw.multiply(q));
      this.hasPose = true;
    });
    this.hasPose = true;
  }

  startDesktop(el) {
    this.mode = 'desktop';
    let drag = null;
    el.addEventListener('pointerdown', (e) => {
      if (e.target !== el) return;
      drag = { x: e.clientX, y: e.clientY };
    });
    window.addEventListener('pointerup', () => (drag = null));
    window.addEventListener('pointermove', (e) => {
      if (!drag) return;
      this._yaw += (e.clientX - drag.x) * 0.004;
      this._pitch = THREE.MathUtils.clamp(this._pitch + (e.clientY - drag.y) * 0.004, -1.4, 1.4);
      drag = { x: e.clientX, y: e.clientY };
    });
    window.addEventListener('keydown', (e) => this._keys.add(e.code));
    window.addEventListener('keyup', (e) => this._keys.delete(e.code));
    this.hasPose = true;
  }

  update(dt) {
    if (this.mode === 'xr8' || this.mode === 'gyro') this._smooth(dt);
    if (this.mode === 'desktop') {
      this.quaternion.setFromEuler(new THREE.Euler(this._pitch, this._yaw, 0, 'YXZ'));
      const k = this._keys, v = new THREE.Vector3();
      if (k.has('KeyW') || k.has('ArrowUp')) v.z -= 1;
      if (k.has('KeyS') || k.has('ArrowDown')) v.z += 1;
      if (k.has('KeyA') || k.has('ArrowLeft')) v.x -= 1;
      if (k.has('KeyD') || k.has('ArrowRight')) v.x += 1;
      if (v.lengthSq()) {
        v.normalize().multiplyScalar(1.4 * dt).applyEuler(new THREE.Euler(0, this._yaw, 0));
        this.position.add(v);
      }
    }
  }
}
