// CGの教室（日本の学校）。外部モデルなしで手続き的に生成する。
// config.models.school に GLB を指定すると、そちらに差し替えられる。
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import * as TX from './textures.js';

const W = 9.2, D0 = -5.2, D1 = 6.2, H = 3.05; // 幅, 前壁z, 後壁z, 天井高

export class SchoolWorld {
  constructor(renderer, { model } = {}) {
    this.name = 'school';
    this.label = '学校';
    this.scene = new THREE.Scene();
    const pm = new THREE.PMREMGenerator(renderer);
    this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.45;
    this.scene.background = TX.skyGradient();
    this.scene.backgroundIntensity = 1.4;
    this.scene.fog = null;

    this.root = new THREE.Group();
    this.scene.add(this.root);
    this.portalLight = new THREE.PointLight(0xff8030, 0, 7, 1.6);
    this.scene.add(this.portalLight);

    this._lights();
    if (model) this._loadModel(model);
    else this._build();
    renderer.shadowMap.needsUpdate = true;
  }

  async _loadModel(url) {
    const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
    try {
      const gltf = await new GLTFLoader().loadAsync(url);
      gltf.scene.traverse((o) => {
        if (o.isMesh) o.castShadow = o.receiveShadow = true;
      });
      this.root.add(gltf.scene);
    } catch (e) {
      console.warn('学校モデルの読み込みに失敗したため手続き生成に切替', e);
      this._build();
    }
  }

  _lights() {
    const hemi = new THREE.HemisphereLight(0xdfe9ff, 0x7a6248, 0.55);
    this.scene.add(hemi);
    // 窓から差し込む太陽光（窓枠の影が床に落ちる）
    const sun = new THREE.DirectionalLight(0xfff1dc, 4.2);
    sun.position.set(-14, 9, -3.5);
    sun.target.position.set(0, 0, 0.5);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const sc = sun.shadow.camera;
    sc.left = -9; sc.right = 9; sc.top = 9; sc.bottom = -9; sc.near = 1; sc.far = 40;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.02;
    sun.shadow.radius = 3;
    this.scene.add(sun, sun.target);
    // 蛍光灯の光
    for (const [x, z] of [[-2.2, -2.5], [2.2, -2.5], [-2.2, 2.5], [2.2, 2.5]]) {
      const l = new THREE.PointLight(0xf4f8ff, 2.2, 9, 1.5);
      l.position.set(x, H - 0.25, z);
      this.scene.add(l);
    }
  }

  _build() {
    const R = this.root;
    const box = (w, h, d, mat, x, y, z, { cast = true, receive = true, parent = R } = {}) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, y, z);
      m.castShadow = cast;
      m.receiveShadow = receive;
      parent.add(m);
      return m;
    };
    const len = D1 - D0, cz = (D0 + D1) / 2;

    // ---- 床・天井 ----
    const fl = TX.woodFloor();
    fl.map.repeat.set(W / 2.4, len / 2.4);
    fl.roughnessMap.repeat.copy(fl.map.repeat);
    const floorMat = new THREE.MeshStandardMaterial({ map: fl.map, roughnessMap: fl.roughnessMap, roughness: 0.55, metalness: 0 });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, len), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.z = cz;
    floor.receiveShadow = true;
    R.add(floor);

    const ceilTex = TX.ceilingTiles();
    ceilTex.repeat.set(W / 0.6, len / 0.6);
    const ceil = new THREE.Mesh(new THREE.PlaneGeometry(W, len), new THREE.MeshStandardMaterial({ map: ceilTex, roughness: 0.95 }));
    ceil.rotation.x = Math.PI / 2;
    ceil.position.set(0, H, cz);
    R.add(ceil);

    // ---- 壁 ----
    const wallTex = TX.plaster('#ece7da');
    wallTex.repeat.set(3, 1.5);
    const wallMat = new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.92 });
    const panelTex = TX.woodPanel();
    panelTex.repeat.set(6, 1);
    const panelMat = new THREE.MeshStandardMaterial({ map: panelTex, roughness: 0.6 });
    const t = 0.15; // 壁厚
    const wainH = 0.9;

    // 前（黒板側）・後ろの壁
    for (const z of [D0 - t / 2, D1 + t / 2]) {
      box(W + t * 2, H - wainH, t, wallMat, 0, wainH + (H - wainH) / 2, z);
      box(W + t * 2, wainH, t, panelMat, 0, wainH / 2, z);
    }
    // 右壁（廊下側：扉）
    const xr = W / 2 + t / 2;
    const doorZ = [-3.6, 4.6];
    let zc = D0;
    const segs = [];
    for (const dz of doorZ) {
      segs.push([zc, dz - 0.5]);
      zc = dz + 0.5;
    }
    segs.push([zc, D1]);
    for (const [a, b] of segs) {
      box(t, H - wainH, b - a, wallMat, xr, wainH + (H - wainH) / 2, (a + b) / 2);
      box(t, wainH, b - a, panelMat, xr, wainH / 2, (a + b) / 2);
    }
    // 引き戸
    const doorMat = new THREE.MeshStandardMaterial({ color: 0xb89064, roughness: 0.55, map: panelTex });
    const glassMat = new THREE.MeshPhysicalMaterial({ color: 0xdfeaf0, roughness: 0.05, transmission: 0.0, transparent: true, opacity: 0.25, metalness: 0 });
    for (const dz of doorZ) {
      box(t, H - 2.0, 1.0, wallMat, xr, 2.0 + (H - 2.0) / 2, dz);
      const door = new THREE.Group();
      door.position.set(xr - 0.02, 0, dz);
      R.add(door);
      box(0.05, 2.0, 1.0, doorMat, 0, 1.0, 0, { parent: door });
      box(0.06, 0.5, 0.6, glassMat, 0, 1.55, 0, { parent: door, cast: false });
      box(0.07, 0.06, 0.04, new THREE.MeshStandardMaterial({ color: 0x888888, metalness: 0.9, roughness: 0.3 }), -0.04, 1.0, -0.4, { parent: door });
    }
    // 左壁（窓側）— 窓の穴を開けて組み立てる
    const xl = -W / 2 - t / 2;
    const winBottom = 0.95, winTop = 2.65;
    const wins = [[-4.4, -1.6], [-1.2, 1.6], [2.0, 4.8]];
    box(t, winBottom, len, panelMat, xl, winBottom / 2, cz);
    box(t, H - winTop, len, wallMat, xl, winTop + (H - winTop) / 2, cz);
    let wz = D0;
    for (const [a, b] of wins) {
      box(t, winTop - winBottom, a - wz, wallMat, xl, (winTop + winBottom) / 2, (wz + a) / 2);
      wz = b;
    }
    box(t, winTop - winBottom, D1 - wz, wallMat, xl, (winTop + winBottom) / 2, (wz + D1) / 2);
    // サッシ・ガラス
    const alu = new THREE.MeshStandardMaterial({ color: 0xb9bcc0, metalness: 0.85, roughness: 0.35 });
    const glass = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.02, transparent: true, opacity: 0.12, metalness: 0, envMapIntensity: 1.5 });
    for (const [a, b] of wins) {
      const wl = b - a, mid = (a + b) / 2, hh = winTop - winBottom, my = (winTop + winBottom) / 2;
      box(0.06, 0.05, wl, alu, xl, winBottom, mid);
      box(0.06, 0.05, wl, alu, xl, winTop, mid);
      box(0.06, 0.04, wl, alu, xl, winBottom + hh * 0.72, mid, { receive: false });
      for (let k = 0; k <= 2; k++) box(0.06, hh, 0.05, alu, xl, my, a + (wl * k) / 2);
      const g = new THREE.Mesh(new THREE.PlaneGeometry(wl, hh), glass);
      g.rotation.y = Math.PI / 2;
      g.position.set(xl, my, mid);
      R.add(g);
      // 窓台
      box(0.25, 0.04, wl + 0.1, new THREE.MeshStandardMaterial({ color: 0xd8d0c0, roughness: 0.5 }), xl + 0.15, winBottom - 0.02, mid);
    }
    // カーテン（両脇にまとめた状態）
    const curtainMat = new THREE.MeshStandardMaterial({ color: 0xefe6cf, roughness: 0.95, side: THREE.DoubleSide, map: TX.fabric([239, 230, 207], 5, 0) });
    for (const [a, b] of wins) {
      for (const cz2 of [a + 0.22, b - 0.22]) {
        const g = new THREE.PlaneGeometry(0.45, H - 0.2, 24, 1);
        const p = g.attributes.position;
        for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin(p.getX(i) * 40) * 0.05);
        g.computeVertexNormals();
        const c = new THREE.Mesh(g, curtainMat);
        c.rotation.y = Math.PI / 2;
        c.position.set(-W / 2 + 0.12, (H - 0.2) / 2 + 0.05, cz2);
        c.castShadow = true;
        R.add(c);
      }
    }
    // 外の景色（2階の教室から見下ろす校庭）
    const yard = new THREE.Mesh(new THREE.PlaneGeometry(120, 120), new THREE.MeshStandardMaterial({ color: 0xb59a74, roughness: 1, map: TX.noiseMap(3, 180, 40) }));
    yard.rotation.x = -Math.PI / 2;
    yard.position.set(-65, -4, 0);
    yard.receiveShadow = true;
    R.add(yard);
    const treeMat = new THREE.MeshStandardMaterial({ color: 0x3f6e3a, roughness: 1 });
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5b4330, roughness: 1 });
    const r = TX.rng(5);
    for (let i = 0; i < 16; i++) {
      const tx = -12 - r() * 40, tz = (r() - 0.5) * 60, s = 1.5 + r() * 2;
      const tr = new THREE.Mesh(new THREE.CylinderGeometry(0.15 * s, 0.2 * s, 2 * s, 6), trunkMat);
      tr.position.set(tx, -4 + s, tz);
      const cr = new THREE.Mesh(new THREE.IcosahedronGeometry(1.4 * s, 1), treeMat);
      cr.position.set(tx, -4 + 2.4 * s, tz);
      R.add(tr, cr);
    }

    // 巾木
    const baseMat = new THREE.MeshStandardMaterial({ color: 0x3b2c22, roughness: 0.6 });
    box(W, 0.08, 0.02, baseMat, 0, 0.04, D0 + 0.01, { cast: false });
    box(W, 0.08, 0.02, baseMat, 0, 0.04, D1 - 0.01, { cast: false });

    // ---- 黒板・教壇 ----
    const boardTex = TX.chalkboard([
      { text: 'ようこそ。', x: 140, y: 70, size: 110 },
      { text: 'ポータルをくぐると', x: 160, y: 220, size: 80 },
      { text: '別の世界へ行けます →', x: 160, y: 320, size: 80 },
    ]);
    const board = new THREE.Mesh(new THREE.PlaneGeometry(6.0, 1.25), new THREE.MeshStandardMaterial({ map: boardTex, roughness: 0.85 }));
    board.position.set(0, 1.55, D0 + 0.03);
    board.receiveShadow = true;
    R.add(board);
    const frameMat = new THREE.MeshStandardMaterial({ color: 0x8e9196, metalness: 0.7, roughness: 0.4 });
    box(6.12, 0.05, 0.05, frameMat, 0, 2.2, D0 + 0.04);
    box(6.12, 0.05, 0.05, frameMat, 0, 0.91, D0 + 0.04);
    box(0.05, 1.35, 0.05, frameMat, -3.04, 1.55, D0 + 0.04);
    box(0.05, 1.35, 0.05, frameMat, 3.04, 1.55, D0 + 0.04);
    box(6.0, 0.03, 0.14, frameMat, 0, 0.9, D0 + 0.1); // チョーク受け
    const chalkCols = [0xf7f7f0, 0xf2e04a, 0xe25b5b, 0x5aa6e0];
    chalkCols.forEach((c, i) => {
      const ch = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.07, 8), new THREE.MeshStandardMaterial({ color: c, roughness: 0.9 }));
      ch.rotation.z = Math.PI / 2;
      ch.rotation.y = (i - 1.5) * 0.2;
      ch.position.set(-1.6 + i * 0.12, 0.92, D0 + 0.11);
      R.add(ch);
    });
    const eraser = box(0.13, 0.03, 0.05, new THREE.MeshStandardMaterial({ color: 0x2b3f86, roughness: 0.9 }), 1.2, 0.93, D0 + 0.11);
    eraser.rotation.y = 0.1;

    // 教壇
    const platMat = new THREE.MeshStandardMaterial({ map: fl.map.clone(), roughness: 0.5 });
    platMat.map.repeat.set(3, 0.4);
    box(7.4, 0.18, 0.9, platMat, 0, 0.09, D0 + 0.45);
    // 教卓
    const lect = new THREE.Group();
    lect.position.set(2.9, 0.18, D0 + 1.4);
    R.add(lect);
    const lectMat = new THREE.MeshStandardMaterial({ color: 0x9a7149, roughness: 0.5, map: panelTex });
    box(1.1, 0.9, 0.6, lectMat, 0, 0.45, 0, { parent: lect });
    box(1.18, 0.04, 0.66, lectMat, 0, 0.92, 0, { parent: lect });
    // 出席簿
    box(0.24, 0.02, 0.32, new THREE.MeshStandardMaterial({ color: 0x1d3b6a, roughness: 0.7 }), -0.2, 0.95, 0, { parent: lect });

    // 時計（実時間で動く）
    const clock = new THREE.Group();
    clock.position.set(0, 2.62, D0 + 0.04);
    R.add(clock);
    const face = new THREE.Mesh(new THREE.CircleGeometry(0.17, 48), new THREE.MeshStandardMaterial({ map: TX.clockFace(), roughness: 0.3 }));
    face.position.z = 0.02;
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.175, 0.015, 12, 48), new THREE.MeshStandardMaterial({ color: 0x333333, metalness: 0.6, roughness: 0.3 }));
    rim.position.z = 0.02;
    clock.add(face, rim);
    const handMat = new THREE.MeshStandardMaterial({ color: 0x111111 });
    const mkHand = (l, w, z) => {
      const g = new THREE.BoxGeometry(w, l, 0.004);
      g.translate(0, l / 2 - 0.015, 0);
      const m = new THREE.Mesh(g, handMat);
      m.position.z = z;
      clock.add(m);
      return m;
    };
    this.hands = { h: mkHand(0.09, 0.012, 0.03), m: mkHand(0.135, 0.008, 0.034), s: mkHand(0.14, 0.003, 0.038) };
    this.hands.s.material = new THREE.MeshStandardMaterial({ color: 0xc02020 });

    // スピーカー
    box(0.35, 0.25, 0.15, new THREE.MeshStandardMaterial({ color: 0xe8e4da, roughness: 0.7 }), -3.9, 2.7, D0 + 0.08);

    // ---- 蛍光灯 ----
    const fixtureMat = new THREE.MeshStandardMaterial({ color: 0xf0f0f0, roughness: 0.4, metalness: 0.2 });
    const tubeMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xf4f8ff, emissiveIntensity: 3 });
    for (const x of [-2.2, 0, 2.2]) {
      for (const z of [-3.2, -0.6, 2.0, 4.6]) {
        box(0.32, 0.06, 1.3, fixtureMat, x, H - 0.03, z, { cast: false });
        for (const dx of [-0.07, 0.07]) {
          const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 1.2, 10), tubeMat);
          tube.rotation.x = Math.PI / 2;
          tube.position.set(x + dx, H - 0.075, z);
          R.add(tube);
        }
      }
    }

    // ---- 机と椅子（インスタンス描画） ----
    this._desks();

    // ---- 後ろ：ロッカー＆掲示板 ----
    const lockMat = new THREE.MeshStandardMaterial({ color: 0xc9a77d, roughness: 0.6, map: panelTex });
    const lock = new THREE.Group();
    lock.position.set(0, 0, D1 - 0.22);
    R.add(lock);
    box(8.6, 1.1, 0.42, lockMat, 0, 0.55, 0, { parent: lock });
    const cubbyMat = new THREE.MeshStandardMaterial({ color: 0x2a2018, roughness: 0.9 });
    const bagCols = [0x1c1c2a, 0x6b1f1f, 0x1f3b6b, 0x333333, 0x5a4630];
    for (let i = 0; i < 12; i++) {
      for (let j = 0; j < 3; j++) {
        const x = -4.0 + i * 0.73, y = 0.2 + j * 0.34;
        box(0.62, 0.28, 0.02, cubbyMat, x, y, -0.2, { parent: lock, cast: false });
        if (r() < 0.45) box(0.4 + r() * 0.15, 0.2, 0.3, new THREE.MeshStandardMaterial({ color: bagCols[(i + j) % 5], roughness: 0.8 }), x, y, -0.08, { parent: lock });
      }
    }
    const bb = new THREE.Mesh(new THREE.PlaneGeometry(6, 1.0), new THREE.MeshStandardMaterial({ map: TX.bulletinBoard(), roughness: 0.9 }));
    bb.rotation.y = Math.PI;
    bb.position.set(0, 1.9, D1 - 0.02);
    R.add(bb);

    // 側面の掲示（書道作品風）
    const r2 = TX.rng(17);
    for (let i = 0; i < 6; i++) {
      const p = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.9), new THREE.MeshStandardMaterial({ color: 0xf5f1e6, roughness: 0.95 }));
      p.rotation.y = -Math.PI / 2;
      p.position.set(W / 2 - 0.01, 2.2 + r2() * 0.04, -1.8 + i * 0.5);
      R.add(p);
      for (let k = 0; k < 3; k++) {
        const s = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.12), new THREE.MeshBasicMaterial({ color: 0x111111 }));
        s.rotation.y = -Math.PI / 2;
        s.position.set(W / 2 - 0.015, 2.45 - k * 0.24, -1.8 + i * 0.5);
        R.add(s);
      }
    }
  }

  _desks() {
    const R = this.root;
    const r = TX.rng(99);
    const cols = 6, rows = 5;
    const n = cols * rows;
    const topTex = TX.woodPanel(4);
    topTex.repeat.set(0.6, 1);
    const topMat = new THREE.MeshStandardMaterial({ map: topTex, color: 0xf1d6ae, roughness: 0.45 });
    const steel = new THREE.MeshStandardMaterial({ color: 0x8b9095, metalness: 0.85, roughness: 0.38 });
    const boxMat = new THREE.MeshStandardMaterial({ color: 0x6f7378, metalness: 0.6, roughness: 0.5 });
    const seatMat = new THREE.MeshStandardMaterial({ map: topTex, color: 0xe9c99c, roughness: 0.5 });

    const parts = {
      top: new THREE.InstancedMesh(new RoundedBoxGeometry(0.65, 0.025, 0.45, 2, 0.008), topMat, n),
      tray: new THREE.InstancedMesh(new THREE.BoxGeometry(0.58, 0.12, 0.38), boxMat, n),
      leg: new THREE.InstancedMesh(new THREE.CylinderGeometry(0.012, 0.012, 0.7, 8), steel, n * 4),
      seat: new THREE.InstancedMesh(new RoundedBoxGeometry(0.4, 0.02, 0.38, 2, 0.008), seatMat, n),
      back: new THREE.InstancedMesh(new RoundedBoxGeometry(0.38, 0.18, 0.02, 2, 0.008), seatMat, n),
      cleg: new THREE.InstancedMesh(new THREE.CylinderGeometry(0.011, 0.011, 0.42, 8), steel, n * 4),
      cpost: new THREE.InstancedMesh(new THREE.CylinderGeometry(0.011, 0.011, 0.38, 8), steel, n * 2),
    };
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3();
    const local = new THREE.Matrix4();
    let k = 0;
    for (let i = 0; i < cols; i++) {
      for (let j = 0; j < rows; j++, k++) {
        const x = -3.3 + i * 1.32 + (r() - 0.5) * 0.06;
        const z = 1.0 + j * 1.15 + (r() - 0.5) * 0.06;
        const yaw = (r() - 0.5) * 0.08;
        const base = new THREE.Matrix4().compose(new THREE.Vector3(x, 0, z), q.setFromEuler(new THREE.Euler(0, yaw, 0)), s);
        const set = (mesh, idx, lx, ly, lz, rx = 0) => {
          local.compose(p.set(lx, ly, lz), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, 0, 0)), s);
          mesh.setMatrixAt(idx, m.multiplyMatrices(base, local));
        };
        set(parts.top, k, 0, 0.72, 0);
        set(parts.tray, k, 0, 0.63, 0.01);
        [[-0.3, -0.2], [0.3, -0.2], [-0.3, 0.2], [0.3, 0.2]].forEach(([lx, lz], li) => set(parts.leg, k * 4 + li, lx, 0.35, lz));
        const pull = 0.38 + r() * 0.25;
        set(parts.seat, k, 0, 0.43, pull);
        set(parts.back, k, 0, 0.72, pull + 0.18, -0.08);
        [[-0.17, -0.16], [0.17, -0.16], [-0.17, 0.16], [0.17, 0.16]].forEach(([lx, lz], li) => set(parts.cleg, k * 4 + li, lx, 0.21, pull + lz));
        set(parts.cpost, k * 2, -0.17, 0.62, pull + 0.17);
        set(parts.cpost, k * 2 + 1, 0.17, 0.62, pull + 0.17);
      }
    }
    for (const mesh of Object.values(parts)) {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.instanceMatrix.needsUpdate = true;
      R.add(mesh);
    }
  }

  update(dt, ctx) {
    if (this.hands) {
      const d = new Date();
      const sec = d.getSeconds() + d.getMilliseconds() / 1000;
      const min = d.getMinutes() + sec / 60;
      const hr = (d.getHours() % 12) + min / 60;
      this.hands.s.rotation.z = -(sec / 60) * Math.PI * 2;
      this.hands.m.rotation.z = -(min / 60) * Math.PI * 2;
      this.hands.h.rotation.z = -(hr / 12) * Math.PI * 2;
    }
    const p = ctx.portal;
    this.portalLight.position.copy(p.group.position);
    this.portalLight.intensity = p.lightIntensity;
  }

  /** トラッキング座標 → このワールドでのカメラ位置 */
  cameraPosition(tracked) {
    return tracked;
  }
}
