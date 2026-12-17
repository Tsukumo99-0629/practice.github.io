// 2D動画用の大劇場（CG）。ポータルを基準に配置し、スクリーンは前方（-Z）にある。
// ・スクリーンの映像の平均色で客席を照らす（RectAreaLight）
// ・映写室からの光線とホコリ
// ・近づくほど拡大（歩行量を増幅 walkScale）＋ピンチズーム
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import * as TX from './textures.js';

const SCREEN_Z = -17, SCREEN_BOTTOM = 1.4, SCREEN_W = 15;
const ROOM_W = 24, ROOM_H = 12, BACK_Z = 14;

export class TheaterWorld {
  constructor(renderer, { walkScale = 3.5, model } = {}) {
    RectAreaLightUniformsLib.init();
    this.name = 'theater';
    this.label = '劇場';
    this.walkScale = walkScale;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x020102);
    const pm = new THREE.PMREMGenerator(renderer);
    this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.04;
    this.root = new THREE.Group(); // ポータル基準のローカル座標
    this.scene.add(this.root);
    this.portalLight = new THREE.PointLight(0xff8030, 0, 6, 1.6);
    this.scene.add(this.portalLight);
    this.houseLights = [];
    this.screenColor = new THREE.Color(0.3, 0.3, 0.32);
    this.houseLevel = 1;
    this.aspect = 16 / 9;
    this._sampleCanvas = document.createElement('canvas');
    this._sampleCanvas.width = 16;
    this._sampleCanvas.height = 9;
    this._sampleCtx = this._sampleCanvas.getContext('2d', { willReadFrequently: true });
    this._sampleT = 0;
    this._build();
    if (model) this._loadModel(model);
  }

  async _loadModel(url) {
    const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
    try {
      const g = await new GLTFLoader().loadAsync(url);
      this.root.add(g.scene);
    } catch (e) {
      console.warn('劇場モデル読み込み失敗', e);
    }
  }

  _build() {
    const R = this.root;
    const add = (geo, mat, x, y, z) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      R.add(m);
      return m;
    };
    const len = BACK_Z - SCREEN_Z + 3, cz = (BACK_Z + SCREEN_Z - 3) / 2;

    // 床（カーペット）
    const cp = TX.carpet([34, 14, 22]);
    cp.repeat.set(ROOM_W / 1.5, len / 1.5);
    const carpetMat = new THREE.MeshStandardMaterial({ map: cp, roughness: 1 });
    const floor = add(new THREE.PlaneGeometry(ROOM_W, len), carpetMat, 0, 0, cz);
    floor.rotation.x = -Math.PI / 2;

    // 壁（吸音パネル）
    const ap = TX.acousticPanel();
    ap.repeat.set(len / 2, 3);
    const wallMat = new THREE.MeshStandardMaterial({ map: ap, roughness: 0.95 });
    for (const sx of [-1, 1]) {
      const w = add(new THREE.PlaneGeometry(len, ROOM_H), wallMat, sx * ROOM_W / 2, ROOM_H / 2, cz);
      w.rotation.y = -sx * Math.PI / 2;
    }
    const ap2 = ap.clone();
    ap2.repeat.set(ROOM_W / 2, 3);
    const back = add(new THREE.PlaneGeometry(ROOM_W, ROOM_H), new THREE.MeshStandardMaterial({ map: ap2, roughness: 0.95 }), 0, ROOM_H / 2, BACK_Z);
    back.rotation.y = Math.PI;
    const front = add(new THREE.PlaneGeometry(ROOM_W, ROOM_H), new THREE.MeshStandardMaterial({ color: 0x050505, roughness: 1 }), 0, ROOM_H / 2, SCREEN_Z - 1.2);
    // 天井
    const ceil = add(new THREE.PlaneGeometry(ROOM_W, len), new THREE.MeshStandardMaterial({ color: 0x0c0a0c, roughness: 1 }), 0, ROOM_H, cz);
    ceil.rotation.x = Math.PI / 2;
    // 天井のダウンライト（星のよう）
    const dl = new THREE.InstancedMesh(new THREE.CircleGeometry(0.06, 12), new THREE.MeshBasicMaterial({ color: 0xffe0b0 }), 60);
    const r = TX.rng(3);
    const m4 = new THREE.Matrix4();
    for (let i = 0; i < 60; i++) {
      m4.makeRotationX(Math.PI / 2).setPosition((r() - 0.5) * (ROOM_W - 2), ROOM_H - 0.01, SCREEN_Z + 2 + r() * (len - 6));
      dl.setMatrixAt(i, m4);
    }
    R.add(dl);
    this.downlights = dl;

    // ---- スクリーン ----
    this.screenMat = new THREE.MeshBasicMaterial({ color: 0x2a2a2c, toneMapped: false });
    this.screen = add(new THREE.PlaneGeometry(1, 1), this.screenMat, 0, 0, SCREEN_Z);
    this.mask = new THREE.Group(); // 黒いマスキング
    R.add(this.mask);
    const maskMat = new THREE.MeshStandardMaterial({ color: 0x020202, roughness: 1 });
    this.maskParts = [0, 1, 2, 3].map(() => {
      const mm = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), maskMat);
      this.mask.add(mm);
      return mm;
    });
    // ステージ
    const stage = add(new THREE.BoxGeometry(ROOM_W, 0.9, 2.2), new THREE.MeshStandardMaterial({ color: 0x120a0c, roughness: 0.8 }), 0, 0.45, SCREEN_Z + 0.6);
    stage.receiveShadow = true;
    // カーテン（ベルベット）
    const velvet = new THREE.MeshPhysicalMaterial({
      color: 0x7a0a14, roughness: 0.75, sheen: 1, sheenRoughness: 0.4, sheenColor: new THREE.Color(0xff5060),
      map: TX.fabric([140, 20, 30], 9, 0), side: THREE.DoubleSide,
    });
    const mkCurtain = (w, h) => {
      const g = new THREE.PlaneGeometry(w, h, 90, 20);
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), y = p.getY(i);
        const bunch = 1 + (1 - (y + h / 2) / h) * 0.6;
        p.setZ(i, Math.sin(x * 6.5) * 0.12 * bunch + Math.sin(x * 17 + y) * 0.02);
      }
      g.computeVertexNormals();
      return new THREE.Mesh(g, velvet);
    };
    this.curtains = [-1, 1].map((sx) => {
      const c = mkCurtain(4.2, ROOM_H - 0.5);
      c.position.set(0, (ROOM_H - 0.5) / 2 + 0.9, SCREEN_Z + 0.35);
      R.add(c);
      return { mesh: c, side: sx };
    });
    const valance = mkCurtain(ROOM_W, 1.6);
    valance.position.set(0, ROOM_H - 0.8, SCREEN_Z + 0.5);
    R.add(valance);

    // スクリーンからの照り返し
    this.screenLight = new THREE.RectAreaLight(0xffffff, 0, SCREEN_W, SCREEN_W / this.aspect);
    this.screenLight.position.set(0, 0, SCREEN_Z + 0.05);
    this.screenLight.lookAt(0, 0, 0);
    R.add(this.screenLight);

    // ---- 座席 ----
    this._seats();

    // ---- 壁のブラケット照明（客電） ----
    const sconceMat = new THREE.MeshStandardMaterial({ color: 0xffd9a0, emissive: 0xffb860, emissiveIntensity: 2 });
    this.sconceMat = sconceMat;
    for (const sx of [-1, 1]) {
      for (let z = SCREEN_Z + 4; z < BACK_Z - 1; z += 5) {
        const s = add(new THREE.SphereGeometry(0.18, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), sconceMat, sx * (ROOM_W / 2 - 0.1), 4.2, z);
        s.rotation.z = sx * Math.PI / 2;
        const l = new THREE.SpotLight(0xffc27a, 18, 9, 1.0, 0.8, 1.8);
        l.position.set(sx * (ROOM_W / 2 - 0.3), 4.0, z);
        l.target.position.set(sx * (ROOM_W / 2 - 1.0), 7.0, z);
        R.add(l, l.target);
        this.houseLights.push({ light: l, base: 18 });
      }
    }
    const fill = new THREE.HemisphereLight(0x6070a0, 0x200810, 0.5);
    this.scene.add(fill);
    this.houseLights.push({ light: fill, base: 0.5 });

    // 足元の誘導灯
    const stepMat = new THREE.MeshBasicMaterial({ color: 0xffb050 });
    for (let z = SCREEN_Z + 3; z < 3; z += 1.1) {
      for (const sx of [-1, 1]) add(new THREE.BoxGeometry(0.12, 0.03, 0.03), stepMat, sx * 1.85, 0.06, z);
    }
    // 非常口サイン
    const exitMat = new THREE.MeshBasicMaterial({ color: 0x20d060 });
    for (const sx of [-1, 1]) {
      const ex = add(new THREE.PlaneGeometry(0.8, 0.3), exitMat, sx * (ROOM_W / 2 - 0.02), 2.6, SCREEN_Z + 2);
      ex.rotation.y = -sx * Math.PI / 2;
    }

    // ---- 映写室の窓と光線 ----
    const booth = add(new THREE.PlaneGeometry(1.2, 0.7), new THREE.MeshBasicMaterial({ color: 0xfff6e0 }), 0, 7.6, BACK_Z - 0.02);
    booth.rotation.y = Math.PI;
    this.beamUniforms = { uTime: { value: 0 }, uStrength: { value: 0 }, uColor: { value: new THREE.Color(1, 1, 1) } };
    const beamGeo = new THREE.BufferGeometry();
    this.beamGeo = beamGeo;
    this.beam = new THREE.Mesh(
      beamGeo,
      new THREE.ShaderMaterial({
        uniforms: this.beamUniforms,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        vertexShader: /* glsl */ `varying float vT; varying vec3 vW; attribute float along;
          void main(){ vT = along; vW = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
        fragmentShader: /* glsl */ `uniform float uTime, uStrength; uniform vec3 uColor; varying float vT; varying vec3 vW;
          float h(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.233,37.719)))*43758.5453); }
          void main(){
            float n = 0.8 + 0.2*sin(vW.x*3.0 + uTime*0.7) * sin(vW.y*2.0 - uTime*0.5);
            float a = (1.0 - vT) * 0.06 * uStrength * n;
            gl_FragColor = vec4(uColor * a, 1.0);
          }`,
      }),
    );
    this.beam.frustumCulled = false;
    R.add(this.beam);
    // 光線中のホコリ
    const dustN = 900;
    const dpos = new Float32Array(dustN * 3);
    for (let i = 0; i < dustN; i++) {
      const t = Math.random();
      dpos[i * 3] = (Math.random() - 0.5) * 2;
      dpos[i * 3 + 1] = (Math.random() - 0.5) * 2;
      dpos[i * 3 + 2] = t;
    }
    const dg = new THREE.BufferGeometry();
    dg.setAttribute('position', new THREE.BufferAttribute(dpos, 3));
    this.dustUniforms = { uTime: { value: 0 }, uStrength: { value: 0 }, uA: { value: new THREE.Vector3() }, uB: { value: new THREE.Vector3() }, uHalf: { value: new THREE.Vector2() } };
    this.dust = new THREE.Points(
      dg,
      new THREE.ShaderMaterial({
        uniforms: this.dustUniforms,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        vertexShader: /* glsl */ `uniform float uTime; uniform vec3 uA, uB; uniform vec2 uHalf; varying float vA;
          void main(){
            float t = fract(position.z + uTime*0.004);
            vec2 q = position.xy + 0.05*vec2(sin(uTime*0.3+position.z*40.0), cos(uTime*0.25+position.x*30.0));
            vec3 p = mix(uA, uB, t) + vec3(q.x*uHalf.x*t, q.y*uHalf.y*t, 0.0);
            vec4 mv = modelViewMatrix * vec4(p,1.0);
            gl_Position = projectionMatrix * mv;
            gl_PointSize = 18.0 / -mv.z;
            vA = (1.0 - t*0.7) * (0.5 + 0.5*sin(uTime*2.0 + position.x*50.0));
          }`,
        fragmentShader: /* glsl */ `uniform float uStrength; varying float vA;
          void main(){ float d = length(gl_PointCoord-0.5); if(d>0.5) discard; gl_FragColor = vec4(vec3(1.0,0.95,0.85)*vA*uStrength*(1.0-d*2.0)*0.6,1.0); }`,
      }),
    );
    this.dust.frustumCulled = false;
    R.add(this.dust);

    this.setAspect(16 / 9);
  }

  _seats() {
    const R = this.root;
    const seatFab = new THREE.MeshPhysicalMaterial({ color: 0x8a1420, roughness: 0.8, sheen: 1, sheenColor: new THREE.Color(0xff6070), sheenRoughness: 0.5, map: TX.fabric([150, 25, 35], 13) });
    const armMat = new THREE.MeshStandardMaterial({ color: 0x1a1214, roughness: 0.5, metalness: 0.2 });
    const tierMat = new THREE.MeshStandardMaterial({ map: TX.carpet([30, 12, 20], 47), roughness: 1 });
    const positions = [];
    // 前方ブロック（平土間、中央通路あり）
    for (let row = 0; row < 8; row++) {
      const z = -3.0 - row * 1.15;
      for (let i = 0; i < 13; i++) {
        for (const sx of [-1, 1]) positions.push([sx * (2.2 + i * 0.62), 0, z]);
      }
    }
    // 後方（スタジアム形式の段床）
    for (let row = 0; row < 9; row++) {
      const z = 3.2 + row * 1.15, y = row * 0.36 + 0.36;
      const tier = new THREE.Mesh(new THREE.BoxGeometry(ROOM_W, y, 1.15), tierMat);
      tier.position.set(0, y / 2, z);
      R.add(tier);
      const edge = new THREE.Mesh(new THREE.BoxGeometry(ROOM_W, 0.02, 0.02), new THREE.MeshBasicMaterial({ color: 0x995522 }));
      edge.position.set(0, y + 0.01, z - 0.575);
      R.add(edge);
      for (let i = -17; i <= 17; i++) {
        if (Math.abs(i) < 1) continue;
        positions.push([i * 0.62, y, z + 0.15]);
      }
    }
    const n = positions.length;
    const cushion = new THREE.InstancedMesh(new RoundedBoxGeometry(0.54, 0.14, 0.5, 3, 0.05), seatFab, n);
    const backrest = new THREE.InstancedMesh(new RoundedBoxGeometry(0.54, 0.75, 0.14, 3, 0.06), seatFab, n);
    const arm = new THREE.InstancedMesh(new RoundedBoxGeometry(0.07, 0.62, 0.56, 2, 0.02), armMat, n);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(1, 1, 1);
    positions.forEach(([x, y, z], i) => {
      // 画面の方を少し向く
      const yaw = Math.atan2(x, z - SCREEN_Z) * 0.25;
      q.setFromEuler(new THREE.Euler(0, yaw, 0));
      const base = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q, s);
      cushion.setMatrixAt(i, m.multiplyMatrices(base, new THREE.Matrix4().makeTranslation(0, 0.45, -0.02)));
      backrest.setMatrixAt(i, m.multiplyMatrices(base, new THREE.Matrix4().makeRotationX(-0.18).setPosition(0, 0.82, 0.26)));
      arm.setMatrixAt(i, m.multiplyMatrices(base, new THREE.Matrix4().makeTranslation(0.31, 0.31, 0.02)));
    });
    for (const im of [cushion, backrest, arm]) {
      im.instanceMatrix.needsUpdate = true;
      R.add(im);
    }
  }

  setAspect(aspect) {
    this.aspect = aspect || 16 / 9;
    let w = SCREEN_W, h = w / this.aspect;
    if (h > 8.5) {
      h = 8.5;
      w = h * this.aspect;
    }
    const cy = SCREEN_BOTTOM + h / 2 + 0.2;
    this.screen.scale.set(w, h, 1);
    this.screen.position.set(0, cy, SCREEN_Z);
    this.screenSize = { w, h, cy };
    const [top, bot, l, rr] = this.maskParts;
    const bw = 0.5;
    top.scale.set(w + 2 * bw, bw, 1); top.position.set(0, cy + h / 2 + bw / 2, SCREEN_Z + 0.01);
    bot.scale.set(w + 2 * bw, bw, 1); bot.position.set(0, cy - h / 2 - bw / 2, SCREEN_Z + 0.01);
    l.scale.set(bw, h, 1); l.position.set(-w / 2 - bw / 2, cy, SCREEN_Z + 0.01);
    rr.scale.set(bw, h, 1); rr.position.set(w / 2 + bw / 2, cy, SCREEN_Z + 0.01);
    this.screenLight.width = w;
    this.screenLight.height = h;
    this.screenLight.position.set(0, cy, SCREEN_Z + 0.05);
    this.screenLight.lookAt(0, cy, 10);
    for (const c of this.curtains) c.mesh.position.x = c.side * (w / 2 + 2.3);
    // 映写光線（映写窓→スクリーン四隅のピラミッド）
    const A = new THREE.Vector3(0, 7.6, BACK_Z - 0.05);
    const corners = [[-w / 2, cy - h / 2], [w / 2, cy - h / 2], [w / 2, cy + h / 2], [-w / 2, cy + h / 2]].map(([x, y]) => new THREE.Vector3(x, y, SCREEN_Z + 0.02));
    const pos = [], along = [];
    for (let i = 0; i < 4; i++) {
      const a = corners[i], b = corners[(i + 1) % 4];
      pos.push(A.x, A.y, A.z, a.x, a.y, a.z, b.x, b.y, b.z);
      along.push(0, 1, 1);
    }
    this.beamGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    this.beamGeo.setAttribute('along', new THREE.Float32BufferAttribute(along, 1));
    this.dustUniforms.uA.value.copy(A);
    this.dustUniforms.uB.value.set(0, cy, SCREEN_Z);
    this.dustUniforms.uHalf.value.set(w / 2, h / 2);
  }

  setVideo(texture, video) {
    this.video = video;
    this.screenMat.map = texture;
    this.screenMat.color.set(texture ? 0xffffff : 0x2a2a2c);
    this.screenMat.needsUpdate = true;
  }

  /** トラッキング座標 → 劇場内のカメラ位置（ポータルの向こう側では歩幅を増幅） */
  cameraPosition(tracked, portal, out = new THREE.Vector3()) {
    const l = portal.toLocal(tracked, out);
    if (l.z < 0) {
      const k = THREE.MathUtils.smoothstep(-l.z, 0, 1.0);
      const s = 1 + (this.walkScale - 1) * k;
      l.z *= this.walkScale;
      l.x *= s;
    }
    return portal.group.localToWorld(l);
  }

  /** 画面までの距離（m） */
  distanceToScreen(camWorld) {
    const l = this.root.worldToLocal(camWorld.clone());
    return Math.abs(l.z - SCREEN_Z);
  }

  attachTo(portal) {
    // ポータル位置（床の高さ）を基準にする
    this.root.position.set(portal.group.position.x, 0, portal.group.position.z);
    this.root.rotation.copy(portal.group.rotation);
    this.root.updateMatrixWorld(true);
  }

  update(dt, ctx) {
    this.attachTo(ctx.portal);
    this.portalLight.position.copy(ctx.portal.group.position);
    this.portalLight.intensity = ctx.portal.lightIntensity * 0.7;

    const playing = ctx.video && !ctx.video.paused && ctx.video.readyState >= 2;
    this.houseLevel = THREE.MathUtils.damp(this.houseLevel, playing ? 0.12 : 1, 1.2, dt);
    for (const h of this.houseLights) h.light.intensity = h.base * this.houseLevel;
    this.sconceMat.emissiveIntensity = 0.3 + 2 * this.houseLevel;

    // スクリーン映像の平均色を取得して照り返しに使う
    this._sampleT -= dt;
    if (playing && this._sampleT <= 0) {
      this._sampleT = 0.12;
      try {
        this._sampleCtx.drawImage(ctx.video, 0, 0, 16, 9);
        const d = this._sampleCtx.getImageData(0, 0, 16, 9).data;
        let r = 0, g = 0, b = 0;
        for (let i = 0; i < d.length; i += 4) {
          r += d[i]; g += d[i + 1]; b += d[i + 2];
        }
        const n = (d.length / 4) * 255;
        this._target = new THREE.Color().setRGB(r / n, g / n, b / n, THREE.SRGBColorSpace);
      } catch {
        this._target = new THREE.Color(0.5, 0.5, 0.55);
      }
    }
    const tgt = playing ? this._target || this.screenColor : new THREE.Color(0.25, 0.25, 0.27);
    this.screenColor.lerp(tgt, 1 - Math.exp(-dt * 8));
    const lum = this.screenColor.r * 0.3 + this.screenColor.g * 0.59 + this.screenColor.b * 0.11;
    this.screenLight.color.copy(this.screenColor).multiplyScalar(1 / Math.max(lum, 0.05));
    this.screenLight.intensity = 7 * lum + 0.4;

    const beam = playing ? 1 : 0;
    this.beamUniforms.uStrength.value = THREE.MathUtils.damp(this.beamUniforms.uStrength.value, beam, 2, dt);
    this.beamUniforms.uTime.value += dt;
    this.beamUniforms.uColor.value.copy(this.screenColor).multiplyScalar(1.5).addScalar(0.3);
    this.dustUniforms.uTime.value += dt;
    this.dustUniforms.uStrength.value = this.beamUniforms.uStrength.value;
  }
}
