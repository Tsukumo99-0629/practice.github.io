// 魔術師の「スパークリング・ポータル」風エフェクト。
// ・火花の輪（GPU上で計算。進行方向に伸びたストリークとして描画）
// ・輪の外側に回転するルーン状の紋様とグロー
// ・内側の円盤には「向こう側の世界」をレンダーターゲット経由で表示
import * as THREE from 'three';

const NOISE_GLSL = /* glsl */ `
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p){
  vec2 i = floor(p), f = fract(p);
  vec2 u = f*f*(3.0-2.0*f);
  return mix(mix(hash(i), hash(i+vec2(1,0)), u.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), u.x), u.y);
}
float fbm(vec2 p){ float v=0.0, a=0.5; for(int i=0;i<4;i++){ v+=a*vnoise(p); p*=2.03; a*=0.5; } return v; }
`;

export class Portal {
  constructor({ radius = 1.0, sparkCount = 3200 } = {}) {
    this.radius = radius;
    this.group = new THREE.Group();
    this.group.name = 'portal';
    this.aperture = 0; // 0=閉 1=全開
    this.target = 0;
    this.openT = 0;
    this.time = 0;
    this.omega = 2.6; // 回転速度 rad/s

    // ---- 向こう側を映す円盤 ----
    this.diskUniforms = {
      tOther: { value: null },
      uRes: { value: new THREE.Vector2(1, 1) },
      uTime: { value: 0 },
      uAperture: { value: 0 },
      uRadius: { value: radius },
    };
    this.disk = new THREE.Mesh(
      new THREE.CircleGeometry(radius * 1.12, 128),
      new THREE.ShaderMaterial({
        uniforms: this.diskUniforms,
        side: THREE.DoubleSide,
        vertexShader: /* glsl */ `
          varying vec2 vPos;
          void main(){ vPos = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
        fragmentShader: /* glsl */ `
          uniform sampler2D tOther; uniform vec2 uRes; uniform float uTime, uAperture, uRadius;
          varying vec2 vPos;
          ${NOISE_GLSL}
          void main(){
            float r = length(vPos) / uRadius;
            float a = atan(vPos.y, vPos.x);
            float n = fbm(vec2(a*2.5 - uTime*3.0, r*3.0 + uTime*0.7));
            float edge = uAperture * (0.97 + 0.07*n);
            if (r > edge) discard;
            vec2 uv = gl_FragCoord.xy / uRes;
            float rim = smoothstep(edge - 0.14, edge, r);
            vec2 dir = normalize(vPos + 1e-5);
            // 縁で空間が渦を巻いて歪む
            uv += vec2(-dir.y, dir.x) * rim * 0.012 * (0.5 + n);
            uv += dir * rim * 0.006 * sin(uTime*9.0 + a*6.0);
            vec3 col = texture2D(tOther, uv).rgb;
            vec3 fire = mix(vec3(1.0,0.35,0.05), vec3(1.0,0.8,0.35), n);
            col = mix(col, fire * 1.6, pow(rim, 3.0) * 0.8);
            // 開き始めは向こう側が揺らいでいる
            col = mix(fire*1.5, col, smoothstep(0.1, 0.6, uAperture));
            gl_FragColor = vec4(col, 1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      }),
    );
    this.disk.renderOrder = 1;
    this.group.add(this.disk);

    // ---- グロー＋ルーン紋様 ----
    this.fxUniforms = {
      uTime: { value: 0 },
      uAperture: { value: 0 },
      uRadius: { value: radius },
      uIntensity: { value: 1 },
    };
    const fxSize = radius * 3.2;
    this.fx = new THREE.Mesh(
      new THREE.PlaneGeometry(fxSize, fxSize),
      new THREE.ShaderMaterial({
        uniforms: this.fxUniforms,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        vertexShader: /* glsl */ `
          varying vec2 vPos;
          void main(){ vPos = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
        fragmentShader: /* glsl */ `
          uniform float uTime, uAperture, uRadius, uIntensity;
          varying vec2 vPos;
          ${NOISE_GLSL}
          float arcs(float a, float r, float r0, float r1, float segs, float speed, float duty){
            float inBand = smoothstep(r0, r0+0.004, r) * (1.0 - smoothstep(r1-0.004, r1, r));
            float s = fract((a / 6.28318) * segs + uTime * speed);
            return inBand * step(s, duty);
          }
          void main(){
            float R = uRadius * max(uAperture, 0.001);
            float r = length(vPos) / R;
            float a = atan(vPos.y, vPos.x);
            float n = fbm(vec2(a*4.0 + uTime*2.0, uTime*1.3));
            float ring = exp(-pow((r - 1.0) / (0.05 + 0.03*n), 2.0));
            float halo = exp(-abs(r - 1.0) * 7.0) * 0.12;
            // 回転する紋様（2重の円環＋目盛り）
            float g = 0.0;
            g += arcs(a, r, 1.06, 1.075, 24.0, 0.25, 0.7);
            g += arcs(a, r, 1.10, 1.115, 9.0, -0.15, 0.82);
            g += arcs(a, r, 1.13, 1.17, 72.0, 0.12, 0.18) * 0.8;
            g += arcs(-a, r, 0.90, 0.91, 36.0, 0.3, 0.5) * 0.35;
            float flicker = 0.75 + 0.25*sin(uTime*23.0 + a*3.0) * n;
            vec3 col = vec3(1.0, 0.45, 0.08) * (ring*0.75 + halo) + vec3(1.0, 0.62, 0.2) * g * 0.55 * flicker;
            col *= uIntensity * smoothstep(0.0, 0.15, uAperture);
            gl_FragColor = vec4(col, 1.0);
          }`,
      }),
    );
    this.fx.position.z = 0.002;
    this.fx.renderOrder = 2;
    this.group.add(this.fx);

    // ---- 火花（ストリーク） ----
    this.sparks = this._makeSparks(sparkCount);
    this.sparks.renderOrder = 3;
    this.group.add(this.sparks);

    // ---- 周囲を照らすオレンジの光（各ワールドのシーンに入れて使う） ----
    this.lightColor = new THREE.Color(1.0, 0.5, 0.15);
    this.lightIntensity = 0;
  }

  _makeSparks(count) {
    const corners = [0, -1, 0, 1, 1, -1, 1, 1];
    const pos = new Float32Array(count * 4 * 3);
    const corner = new Float32Array(count * 4 * 2);
    const seed = new Float32Array(count * 4 * 4);
    const index = [];
    for (let i = 0; i < count; i++) {
      const s = [Math.random(), Math.random(), Math.random(), Math.random()];
      for (let v = 0; v < 4; v++) {
        const k = i * 4 + v;
        corner[k * 2] = corners[v * 2];
        corner[k * 2 + 1] = corners[v * 2 + 1];
        seed.set(s, k * 4);
      }
      const b = i * 4;
      index.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('corner', new THREE.BufferAttribute(corner, 2));
    geo.setAttribute('seed', new THREE.BufferAttribute(seed, 4));
    geo.setIndex(index);
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), this.radius * 4);

    this.sparkUniforms = {
      uTime: { value: 0 },
      uRadius: { value: this.radius },
      uAperture: { value: 0 },
      uOmega: { value: this.omega },
      uViewport: { value: new THREE.Vector2(1, 1) },
      uWidth: { value: 2.2 },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.sparkUniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        attribute vec2 corner; attribute vec4 seed;
        uniform float uTime, uRadius, uAperture, uOmega, uWidth; uniform vec2 uViewport;
        varying float vAlpha; varying float vSide; varying float vHeat; varying float vAlong;
        vec3 posAt(float age, float tEmit, bool hug, float rr, float ang){
          vec2 dir = vec2(cos(ang), sin(ang));
          if (hug) {
            float a2 = ang - uOmega * age * (0.8 + 0.4*seed.x);
            float r2 = rr * (1.0 + age * (0.1 + 0.2*seed.z));
            return vec3(vec2(cos(a2), sin(a2)) * r2, (seed.x - 0.5) * 0.03);
          }
          vec2 tang = vec2(sin(ang), -cos(ang)); // 時計回りの接線
          float speed = uOmega * rr * mix(0.8, 1.7, seed.y);
          vec3 vel = vec3(tang * speed + dir * mix(0.05, 0.9, seed.z), (seed.x - 0.5) * 0.9);
          vec3 p = vec3(dir * rr, 0.0) + vel * age;
          p.y -= 4.2 * age * age;   // 重力で垂れ落ちる
          p.xy *= 1.0 - 0.15*age;   // 空気抵抗っぽく
          return p;
        }
        void main(){
          bool hug = seed.w < 0.62;
          float L = hug ? mix(0.18, 0.5, seed.x) : mix(0.35, 1.1, seed.x);
          float p = fract(uTime / L + seed.y * 7.13);
          float age = p * L;
          float tEmit = uTime - age;
          float ang = seed.z * 6.28318 - uOmega * tEmit;
          float ap = max(uAperture, 0.02);
          float rr = uRadius * ap * (1.0 + 0.035*sin(ang*5.0 + tEmit*4.0) + 0.02*sin(ang*13.0 - tEmit*7.0));
          float trail = hug ? 0.06 : 0.045;
          vec3 head = posAt(age, tEmit, hug, rr, ang);
          vec3 tail = posAt(max(age - trail, 0.0), tEmit, hug, rr, ang);
          vec4 ch = projectionMatrix * modelViewMatrix * vec4(head, 1.0);
          vec4 ct = projectionMatrix * modelViewMatrix * vec4(tail, 1.0);
          vec2 sh = ch.xy / ch.w * uViewport, st = ct.xy / ct.w * uViewport;
          vec2 d = sh - st; float len = length(d);
          d = len > 1e-4 ? d / len : vec2(1.0, 0.0);
          vec2 perp = vec2(-d.y, d.x);
          vec4 c = corner.x > 0.5 ? ch : ct;
          float w = uWidth * (hug ? 1.0 : 0.8) * (1.0 - p*0.6) * (0.6 + seed.x);
          vec2 off = perp * corner.y * w + d * (corner.x > 0.5 ? w : -w*0.3);
          c.xy += off / uViewport * c.w;
          gl_Position = c;
          vAlpha = (1.0 - p) * smoothstep(0.0, 0.06, p) * smoothstep(0.0, 0.08, uAperture) * (hug ? 0.9 : 1.0);
          vSide = corner.y; vAlong = corner.x; vHeat = p;
        }`,
      fragmentShader: /* glsl */ `
        varying float vAlpha; varying float vSide; varying float vHeat; varying float vAlong;
        void main(){
          float across = 1.0 - vSide*vSide;
          float a = vAlpha * across * mix(0.25, 1.0, vAlong);
          vec3 hot = vec3(1.0, 0.95, 0.75);
          vec3 warm = vec3(1.0, 0.5, 0.08);
          vec3 cool = vec3(0.8, 0.18, 0.02);
          vec3 col = vHeat < 0.4 ? mix(hot, warm, vHeat/0.4) : mix(warm, cool, (vHeat-0.4)/0.6);
          gl_FragColor = vec4(col * a * 1.5, 1.0);
        }`,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    return mesh;
  }

  /** カメラ前方にポータルを配置（床からの中心高さ centerY） */
  placeInFront(camPos, camQuat, distance = 1.8, centerY = null) {
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(camQuat);
    fwd.y = 0;
    if (fwd.lengthSq() < 1e-4) fwd.set(0, 0, -1);
    fwd.normalize();
    const p = camPos.clone().addScaledVector(fwd, distance);
    p.y = centerY ?? Math.max(this.radius + 0.08, camPos.y - 0.35);
    this.group.position.copy(p);
    // ポータルの +Z 面がユーザー側を向く
    this.group.rotation.set(0, Math.atan2(-fwd.x, -fwd.z), 0);
    this.group.updateMatrixWorld(true);
  }

  open() {
    this.target = 1;
    this.openT = 0;
  }
  close() {
    this.target = 0;
  }

  get isOpen() {
    return this.aperture > 0.02;
  }

  /** ワールド座標 → ポータルローカル座標（+Z が手前側） */
  toLocal(v, out = new THREE.Vector3()) {
    return this.group.worldToLocal(out.copy(v));
  }

  update(dt, renderer) {
    this.time += dt;
    if (this.target > this.aperture) {
      // 小さな火花から勢いよく広がり、少し行き過ぎて戻る
      this.openT += dt;
      const t = Math.min(this.openT / 2.2, 1);
      const ease = t < 0.15 ? t / 0.15 * 0.08 : 0.08 + 0.92 * (1 - Math.pow(1 - (t - 0.15) / 0.85, 3)) + Math.sin(t * Math.PI) * 0.06;
      this.aperture = Math.min(ease, 1.04);
      if (t >= 1) this.aperture = 1;
    } else if (this.target < this.aperture) {
      this.aperture = Math.max(0, this.aperture - dt * 1.2);
    }
    const wobble = 1 + 0.012 * Math.sin(this.time * 11) + 0.008 * Math.sin(this.time * 17.3);
    const ap = this.aperture * wobble;
    this.diskUniforms.uTime.value = this.time;
    this.diskUniforms.uAperture.value = ap;
    this.fxUniforms.uTime.value = this.time;
    this.fxUniforms.uAperture.value = ap;
    this.sparkUniforms.uTime.value = this.time;
    this.sparkUniforms.uAperture.value = ap;
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    this.diskUniforms.uRes.value.copy(size);
    this.sparkUniforms.uViewport.value.set(size.x / 2, size.y / 2);
    this.sparkUniforms.uWidth.value = 1.4 * renderer.getPixelRatio();
    this.disk.visible = this.aperture > 0.02;
    this.fx.visible = this.sparks.visible = this.aperture > 0.005;
    const flicker = 0.8 + 0.2 * Math.sin(this.time * 31) * Math.sin(this.time * 7.7);
    this.lightIntensity = 6 * Math.min(this.aperture, 1) * flicker;
  }
}
