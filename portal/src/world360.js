// 360度動画ワールド。カメラ中心の全天球に動画を貼る。
// 方位（コンパス）に合わせて、動画の「正面」が実世界の撮影方位を向くように回転させる。
import * as THREE from 'three';

export class World360 {
  constructor() {
    this.name = '360';
    this.label = '360°';
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x000000);
    const geo = new THREE.SphereGeometry(60, 96, 64);
    geo.scale(-1, 1, 1);
    this.uniforms = {
      map: { value: null },
      uLayout: { value: 0 }, // 0=mono 1=上下ステレオ(上=左目) 2=左右ステレオ
      uFade: { value: 0 },
    };
    this.mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D map; uniform int uLayout; uniform float uFade; varying vec2 vUv;
        void main(){
          vec2 uv = vUv;
          if (uLayout == 1) uv.y = 0.5 + uv.y * 0.5;
          else if (uLayout == 2) uv.x = uv.x * 0.5;
          vec3 c = texture2D(map, uv).rgb;
          gl_FragColor = vec4(c * uFade, 1.0);
          #include <colorspace_fragment>
        }`,
      depthWrite: false,
    });
    this.sphere = new THREE.Mesh(geo, this.mat);
    this.sphere.renderOrder = -1;
    this.scene.add(this.sphere);
    this.northYaw = 0;
    this.videoHeading = null; // 動画の正面が向いていた方位（度、北=0 東=90）
    this.useCompass = true;
  }

  /** heading: 撮影時に動画の正面が向いていた方位（度）。不明なら null → ポータルの奥方向を正面にする */
  setVideo(texture, { layout = 'mono', heading = null } = {}) {
    this.uniforms.map.value = texture;
    this.uniforms.uLayout.value = { mono: 0, tb: 1, sbs: 2 }[layout] ?? 0;
    this.videoHeading = heading;
  }

  cameraPosition(tracked) {
    return tracked;
  }

  update(dt, ctx) {
    this.sphere.position.copy(ctx.cameraPos);
    const ready = ctx.video && ctx.video.readyState >= 2;
    this.uniforms.uFade.value = THREE.MathUtils.damp(this.uniforms.uFade.value, ready ? 1 : 0.15, 3, dt);
    // 動画の正面(u=0.5)は球の -X 方向 → 目標のヨー角に合わせる
    let targetYaw = ctx.portal.group.rotation.y; // 既定：ポータルの奥が動画の正面
    if (this.useCompass && this.videoHeading != null && ctx.compass && ctx.compass.valid) {
      targetYaw = ctx.compass.northYaw - THREE.MathUtils.degToRad(this.videoHeading);
    }
    this.sphere.rotation.y = targetYaw - Math.PI / 2;
  }
}
