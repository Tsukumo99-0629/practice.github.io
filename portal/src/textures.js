// 手続き的（プロシージャル）テクスチャ生成。外部画像なしでリアル寄りの質感を作る。
import * as THREE from 'three';

export function rng(seed = 1) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d', { willReadFrequently: true })];
}

export function toTexture(canvas, { repeat = [1, 1], srgb = true } = {}) {
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat[0], repeat[1]);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function grain(ctx, w, h, amount, r, mono = true) {
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (r() - 0.5) * amount;
    d[i] += n;
    d[i + 1] += mono ? n : (r() - 0.5) * amount;
    d[i + 2] += mono ? n : (r() - 0.5) * amount;
  }
  ctx.putImageData(img, 0, 0);
}

// 低周波のムラ（汚れ・日焼け）
function blotches(ctx, w, h, r, count, color, maxR, alpha) {
  for (let i = 0; i < count; i++) {
    const x = r() * w, y = r() * h, rad = maxR * (0.3 + r());
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, `rgba(${color},${alpha * r()})`);
    g.addColorStop(1, `rgba(${color},0)`);
    ctx.fillStyle = g;
    ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
}

/** 木のフローリング（学校の教室） */
export function woodFloor() {
  const S = 1024, r = rng(7);
  const [c, ctx] = makeCanvas(S, S);
  const [rc, rctx] = makeCanvas(S, S);
  rctx.fillStyle = '#9a9a9a';
  rctx.fillRect(0, 0, S, S);
  const plankH = 96;
  for (let y = 0; y < S; y += plankH) {
    let x = -Math.floor(r() * 400);
    while (x < S) {
      const len = 300 + r() * 500;
      const base = 150 + r() * 40;
      const hue = 28 + r() * 8;
      ctx.fillStyle = `hsl(${hue},${40 + r() * 15}%,${base / 4.2}%)`;
      ctx.fillRect(x, y, len, plankH);
      // 木目
      for (let k = 0; k < 40; k++) {
        const yy = y + r() * plankH;
        ctx.strokeStyle = `rgba(${60 + r() * 40},${35 + r() * 20},${15},${0.08 + r() * 0.12})`;
        ctx.lineWidth = 0.5 + r() * 2;
        ctx.beginPath();
        ctx.moveTo(x, yy);
        const amp = 2 + r() * 6, f = 0.005 + r() * 0.02, ph = r() * 6;
        for (let xx = 0; xx <= len; xx += 16) ctx.lineTo(x + xx, yy + Math.sin(xx * f + ph) * amp);
        ctx.stroke();
      }
      // 節
      if (r() < 0.3) {
        const kx = x + r() * len, ky = y + plankH * (0.3 + r() * 0.4);
        const g = ctx.createRadialGradient(kx, ky, 0, kx, ky, 10 + r() * 8);
        g.addColorStop(0, 'rgba(50,25,10,0.7)');
        g.addColorStop(1, 'rgba(50,25,10,0)');
        ctx.fillStyle = g;
        ctx.fillRect(kx - 20, ky - 20, 40, 40);
      }
      // 継ぎ目
      ctx.fillStyle = 'rgba(25,14,6,0.85)';
      ctx.fillRect(x, y, 2, plankH);
      rctx.fillStyle = '#e0e0e0';
      rctx.fillRect(x, y, 3, plankH);
      // ワックスのムラ（ラフネス）
      rctx.fillStyle = `rgba(${r() < 0.5 ? 70 : 130},${r() < 0.5 ? 70 : 130},${r() < 0.5 ? 70 : 130},0.25)`;
      rctx.fillRect(x, y, len, plankH);
      x += len;
    }
    ctx.fillStyle = 'rgba(25,14,6,0.9)';
    ctx.fillRect(0, y, S, 2);
    rctx.fillStyle = '#ececec';
    rctx.fillRect(0, y, S, 3);
  }
  blotches(ctx, S, S, r, 30, '255,230,190', 200, 0.08);
  blotches(ctx, S, S, r, 25, '30,20,10', 160, 0.1);
  grain(ctx, S, S, 14, r);
  grain(rctx, S, S, 40, r);
  return { map: toTexture(c), roughnessMap: toTexture(rc, { srgb: false }) };
}

/** 漆喰・塗装壁 */
export function plaster(color = '#e9e4d8', seed = 3) {
  const S = 512, r = rng(seed);
  const [c, ctx] = makeCanvas(S, S);
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, S, S);
  blotches(ctx, S, S, r, 40, '120,110,90', 120, 0.05);
  blotches(ctx, S, S, r, 30, '255,255,255', 100, 0.08);
  grain(ctx, S, S, 10, r);
  return toTexture(c);
}

/** 木の腰板パネル */
export function woodPanel(seed = 11) {
  const W = 1024, H = 256, r = rng(seed);
  const [c, ctx] = makeCanvas(W, H);
  ctx.fillStyle = '#8a6440';
  ctx.fillRect(0, 0, W, H);
  for (let x = 0; x < W; x += 64) {
    ctx.fillStyle = `hsl(30,${35 + r() * 10}%,${30 + r() * 8}%)`;
    ctx.fillRect(x, 0, 64, H);
    for (let k = 0; k < 14; k++) {
      const xx = x + r() * 64;
      ctx.strokeStyle = `rgba(50,30,10,${0.1 + r() * 0.15})`;
      ctx.lineWidth = 0.5 + r() * 1.5;
      ctx.beginPath();
      ctx.moveTo(xx, 0);
      for (let y = 0; y <= H; y += 16) ctx.lineTo(xx + Math.sin(y * 0.03 + k) * 2, y);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(20,10,5,0.8)';
    ctx.fillRect(x, 0, 2, H);
  }
  grain(ctx, W, H, 12, r);
  return toTexture(c);
}

/** 緑の黒板（チョーク文字入り） */
export function chalkboard(lines = []) {
  const W = 2048, H = 512, r = rng(21);
  const [c, ctx] = makeCanvas(W, H);
  ctx.fillStyle = '#1f3a2c';
  ctx.fillRect(0, 0, W, H);
  blotches(ctx, W, H, r, 60, '200,220,210', 220, 0.07); // 消し跡
  // 黒板消しの跡（横ストローク）
  for (let i = 0; i < 40; i++) {
    ctx.fillStyle = `rgba(210,230,220,${0.015 + r() * 0.03})`;
    const x = r() * W, y = r() * H;
    ctx.fillRect(x, y, 200 + r() * 300, 50 + r() * 30);
  }
  grain(ctx, W, H, 18, r);
  const font = '"Hiragino Maru Gothic ProN","Yu Gothic","Noto Sans JP","Meiryo",sans-serif';
  const chalk = (text, x, y, size, color = 'rgba(245,245,235,0.92)', align = 'left', vertical = false) => {
    ctx.save();
    ctx.font = `600 ${size}px ${font}`;
    ctx.textAlign = align;
    ctx.textBaseline = 'top';
    ctx.fillStyle = color;
    if (vertical) {
      [...text].forEach((ch, i) => ctx.fillText(ch, x, y + i * size * 1.05));
    } else {
      // かすれ感：少しずらして重ね描き
      for (let k = 0; k < 3; k++) {
        ctx.globalAlpha = 0.45;
        ctx.fillText(text, x + (r() - 0.5) * 2, y + (r() - 0.5) * 2);
      }
    }
    ctx.restore();
  };
  const now = new Date();
  const wd = '日月火水木金土'[now.getDay()];
  chalk(`${now.getMonth() + 1}月${now.getDate()}日(${wd})`, W - 90, 40, 64, undefined, 'left', true);
  chalk('日直', W - 190, 40, 52, undefined, 'left', true);
  lines.forEach((l, i) => chalk(l.text, l.x ?? 120, l.y ?? 80 + i * 110, l.size ?? 84, l.color));
  // チョークの粉による掠れ（細かい点）
  const img = ctx.getImageData(0, 0, W, H);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i] > 120 && r() < 0.18) {
      d[i] = 0x1f + 20;
      d[i + 1] = 0x3a + 20;
      d[i + 2] = 0x2c + 20;
    }
  }
  ctx.putImageData(img, 0, 0);
  return toTexture(c);
}

/** 天井の吸音ボード */
export function ceilingTiles() {
  const S = 512, r = rng(31);
  const [c, ctx] = makeCanvas(S, S);
  ctx.fillStyle = '#efefea';
  ctx.fillRect(0, 0, S, S);
  for (let i = 0; i < 2600; i++) {
    ctx.fillStyle = `rgba(90,90,85,${0.15 + r() * 0.3})`;
    ctx.beginPath();
    ctx.ellipse(r() * S, r() * S, 0.6 + r() * 1.5, 0.4 + r(), r() * 3, 0, 7);
    ctx.fill();
  }
  ctx.strokeStyle = 'rgba(140,140,130,0.9)';
  ctx.lineWidth = 3;
  ctx.strokeRect(0, 0, S, S);
  grain(ctx, S, S, 8, r);
  return toTexture(c);
}

/** 劇場のカーペット */
export function carpet(base = [38, 18, 26], seed = 41) {
  const S = 512, r = rng(seed);
  const [c, ctx] = makeCanvas(S, S);
  ctx.fillStyle = `rgb(${base})`;
  ctx.fillRect(0, 0, S, S);
  // 模様
  ctx.strokeStyle = 'rgba(180,140,60,0.18)';
  ctx.lineWidth = 3;
  for (let y = 0; y < S; y += 128) {
    for (let x = 0; x < S; x += 128) {
      ctx.beginPath();
      ctx.moveTo(x + 64, y + 16);
      ctx.lineTo(x + 112, y + 64);
      ctx.lineTo(x + 64, y + 112);
      ctx.lineTo(x + 16, y + 64);
      ctx.closePath();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x + 64, y + 64, 10, 0, 7);
      ctx.stroke();
    }
  }
  grain(ctx, S, S, 30, r, false);
  return toTexture(c);
}

/** ベルベット / ファブリック */
export function fabric(base = [120, 14, 22], seed = 51, pleats = 0) {
  const S = 256, r = rng(seed);
  const [c, ctx] = makeCanvas(S, S);
  ctx.fillStyle = `rgb(${base})`;
  ctx.fillRect(0, 0, S, S);
  if (pleats) {
    for (let x = 0; x < S; x++) {
      const v = Math.sin((x / S) * Math.PI * 2 * pleats);
      ctx.fillStyle = v > 0 ? `rgba(255,255,255,${v * 0.06})` : `rgba(0,0,0,${-v * 0.25})`;
      ctx.fillRect(x, 0, 1, S);
    }
  }
  // 織り目
  for (let y = 0; y < S; y += 2) {
    ctx.fillStyle = `rgba(0,0,0,${0.05 + r() * 0.05})`;
    ctx.fillRect(0, y, S, 1);
  }
  grain(ctx, S, S, 22, r);
  return toTexture(c);
}

/** 掲示板（コルク＋プリント） */
export function bulletinBoard() {
  const W = 1024, H = 512, r = rng(61);
  const [c, ctx] = makeCanvas(W, H);
  ctx.fillStyle = '#b48a5a';
  ctx.fillRect(0, 0, W, H);
  for (let i = 0; i < 9000; i++) {
    ctx.fillStyle = `rgba(${80 + r() * 60},${50 + r() * 40},${20},${0.35})`;
    ctx.fillRect(r() * W, r() * H, 2, 2);
  }
  const font = '"Hiragino Sans","Yu Gothic","Noto Sans JP",sans-serif';
  const papers = ['学級だより', '時間割', '保健だより', '図書室のお知らせ', '今月の目標', '給食献立表', '部活動'];
  for (let i = 0; i < 7; i++) {
    const w = 150 + r() * 90, h = 200 + r() * 80;
    const x = 30 + i * 140 + r() * 20, y = 40 + r() * 160;
    ctx.save();
    ctx.translate(x + w / 2, y + h / 2);
    ctx.rotate((r() - 0.5) * 0.08);
    ctx.shadowColor = 'rgba(0,0,0,0.35)';
    ctx.shadowBlur = 8;
    ctx.fillStyle = ['#fbfbf5', '#fff8d8', '#eaf4ff', '#fdecec'][i % 4];
    ctx.fillRect(-w / 2, -h / 2, w, h);
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#333';
    ctx.font = `bold 20px ${font}`;
    ctx.textAlign = 'center';
    ctx.fillText(papers[i], 0, -h / 2 + 30);
    ctx.fillStyle = 'rgba(60,60,60,0.45)';
    for (let k = 0; k < 9; k++) ctx.fillRect(-w / 2 + 14, -h / 2 + 50 + k * 16, (w - 28) * (0.5 + r() * 0.5), 5);
    ctx.fillStyle = ['#d33', '#36c', '#2a2', '#ec2'][i % 4];
    ctx.beginPath();
    ctx.arc(0, -h / 2 + 8, 7, 0, 7);
    ctx.fill();
    ctx.restore();
  }
  return toTexture(c);
}

/** 時計の文字盤 */
export function clockFace() {
  const S = 512;
  const [c, ctx] = makeCanvas(S, S);
  ctx.fillStyle = '#fafaf7';
  ctx.beginPath();
  ctx.arc(S / 2, S / 2, S / 2, 0, 7);
  ctx.fill();
  ctx.fillStyle = '#222';
  ctx.font = 'bold 54px Helvetica, Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let i = 1; i <= 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    ctx.fillText(String(i), S / 2 + Math.sin(a) * 190, S / 2 - Math.cos(a) * 190);
  }
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * Math.PI * 2;
    const l = i % 5 ? 10 : 22;
    ctx.fillRect(0, 0, 0, 0);
    ctx.save();
    ctx.translate(S / 2, S / 2);
    ctx.rotate(a);
    ctx.fillRect(-2, -240, 4, l);
    ctx.restore();
  }
  return toTexture(c);
}

/** 空のグラデーション（窓の外） */
export function skyGradient() {
  const W = 1024, H = 512, r = rng(71);
  const [c, ctx] = makeCanvas(W, H);
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#4f86c9');
  g.addColorStop(0.45, '#9cc3ea');
  g.addColorStop(0.5, '#dce9f2');
  g.addColorStop(0.52, '#8fa58a');
  g.addColorStop(1, '#5b6b4f');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  // 雲
  for (let i = 0; i < 40; i++) {
    const x = r() * W, y = H * (0.1 + r() * 0.3), rad = 20 + r() * 60;
    const gg = ctx.createRadialGradient(x, y, 0, x, y, rad);
    gg.addColorStop(0, 'rgba(255,255,255,0.7)');
    gg.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = gg;
    ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  // 遠くの街並み・山
  ctx.fillStyle = '#6d7f8c';
  ctx.beginPath();
  ctx.moveTo(0, H * 0.5);
  for (let x = 0; x <= W; x += 8) ctx.lineTo(x, H * 0.5 - 8 - Math.abs(Math.sin(x * 0.006)) * 30 - Math.sin(x * 0.03) * 4);
  ctx.lineTo(W, H * 0.5);
  ctx.fill();
  for (let i = 0; i < 70; i++) {
    const x = r() * W, w = 8 + r() * 26, h = 6 + r() * 30;
    ctx.fillStyle = `rgb(${150 + r() * 60},${150 + r() * 60},${160 + r() * 60})`;
    ctx.fillRect(x, H * 0.5 - h, w, h);
  }
  // 木々
  for (let i = 0; i < 160; i++) {
    const x = r() * W, y = H * 0.5 + r() * 12, rad = 6 + r() * 12;
    ctx.fillStyle = `rgb(${40 + r() * 30},${80 + r() * 40},${40 + r() * 20})`;
    ctx.beginPath();
    ctx.arc(x, y, rad, 0, 7);
    ctx.fill();
  }
  const t = toTexture(c);
  t.mapping = THREE.EquirectangularReflectionMapping;
  t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

/** 吸音パネル（劇場の壁） */
export function acousticPanel(seed = 81) {
  const S = 512, r = rng(seed);
  const [c, ctx] = makeCanvas(S, S);
  ctx.fillStyle = '#2a1f24';
  ctx.fillRect(0, 0, S, S);
  for (let x = 0; x < S; x += 128) {
    const g = ctx.createLinearGradient(x, 0, x + 128, 0);
    g.addColorStop(0, 'rgba(0,0,0,0.6)');
    g.addColorStop(0.08, 'rgba(255,255,255,0.05)');
    g.addColorStop(0.5, 'rgba(255,255,255,0.02)');
    g.addColorStop(0.92, 'rgba(0,0,0,0.1)');
    g.addColorStop(1, 'rgba(0,0,0,0.7)');
    ctx.fillStyle = g;
    ctx.fillRect(x, 0, 128, S);
  }
  grain(ctx, S, S, 16, r);
  return toTexture(c);
}

/** 汎用のラフネスノイズ */
export function noiseMap(seed = 91, base = 160, amount = 50) {
  const S = 256, r = rng(seed);
  const [c, ctx] = makeCanvas(S, S);
  ctx.fillStyle = `rgb(${base},${base},${base})`;
  ctx.fillRect(0, 0, S, S);
  grain(ctx, S, S, amount, r);
  return toTexture(c, { srgb: false });
}
