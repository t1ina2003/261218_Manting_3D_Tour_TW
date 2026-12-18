import * as THREE from 'three';

// 縵庭吾境 3D 多人參觀
// 建模：data/layout.json 參數化資料（與 blender/build_blender.py 共用同一份）→ Three.js 程序化建模
// 多人：GitHub Pages / Cloudflare 靜態前端 + Cloudflare Worker Durable Object WebSocket relay
const RELAY = 'wss://manting-3d-relay.t1ina2003.workers.dev';
const MAPS_URL = 'https://maps.app.goo.gl/iyzUUVoemajDfngb7?g_st=il';

const qs = new URLSearchParams(location.search);
const state = {
  unit: qs.get('unit') === 'A1' ? 'A1' : 'A3',
  room: (qs.get('room') || 'manting').slice(0, 32),
  name: localStorage.getItem('manting-nick') || '',
  entered: false,
  overview: false,
  yaw: Math.PI, pitch: -0.05,
  pos: new THREE.Vector3(4.4, 1.62, 6.6),
  layout: null,
  me: { id: null, color: '#a85b2a' },
  peers: new Map(), // id -> {name,color,unit,x,z,yaw,group,label,bubble,target}
};
if (!state.name) state.name = '訪客' + Math.floor(100 + Math.random() * 900);

const $ = id => document.getElementById(id);
const isTouch = matchMedia('(pointer:coarse)').matches;
if (isTouch) document.body.classList.add('touch');

// ---------- renderer / scene ----------
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;
$('scene').appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xcfe0e8);
scene.fog = new THREE.Fog(0xcfe0e8, 40, 140);
const camera = new THREE.PerspectiveCamera(68, innerWidth / innerHeight, 0.05, 300);

scene.add(new THREE.HemisphereLight(0xfff4e0, 0x8a97a3, 1.05));
const sun = new THREE.DirectionalLight(0xffe3b3, 2.4);
sun.position.set(18, 26, -14); // 北東向日照
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = -16; sun.shadow.camera.right = 16;
sun.shadow.camera.top = 16; sun.shadow.camera.bottom = -16;
sun.shadow.bias = -0.0004;
scene.add(sun);
const fill = new THREE.DirectionalLight(0xdfeaf5, 0.55);
fill.position.set(-12, 18, 16);
scene.add(fill);

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

// ---------- helpers ----------
const matCache = new Map();
function mat(color, rough = 0.85, metal = 0) {
  const k = color + rough + metal;
  if (!matCache.has(k)) matCache.set(k, new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal }));
  return matCache.get(k);
}
function box(parent, w, h, d, x, y, z, color, opts = {}) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), opts.material || mat(color, opts.rough ?? 0.85, opts.metal ?? 0));
  m.position.set(x, y, z);
  if (opts.rotY) m.rotation.y = opts.rotY;
  m.castShadow = opts.cast !== false;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}
function cyl(parent, r1, r2, h, x, y, z, color, seg = 20) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, h, seg), mat(color, 0.8));
  m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true;
  parent.add(m); return m;
}
function textSprite(text, { size = 44, fg = '#2b2118', bg = 'rgba(255,250,242,0.88)', pad = 16, scale = 1, depthTest = false } = {}) {
  const c = document.createElement('canvas'); const g = c.getContext('2d');
  g.font = `600 ${size}px "PingFang TC","Noto Sans TC",sans-serif`;
  const w = Math.ceil(g.measureText(text).width) + pad * 2;
  c.width = w; c.height = size + pad * 2;
  const g2 = c.getContext('2d');
  g2.fillStyle = bg;
  g2.beginPath(); g2.roundRect(0, 0, c.width, c.height, 18); g2.fill();
  g2.font = `600 ${size}px "PingFang TC","Noto Sans TC",sans-serif`;
  g2.fillStyle = fg; g2.textAlign = 'center'; g2.textBaseline = 'middle';
  g2.fillText(text, c.width / 2, c.height / 2 + 2);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest }));
  const h = 0.34 * scale; sp.scale.set(h * c.width / c.height, h, 1);
  sp.renderOrder = 10;
  return sp;
}
let toastTimer = 0;
function toast(text, ms = 4200) {
  const t = $('toast'); t.textContent = text; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}
function esc(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

// ---------- 周邊環境（香社一路在北、永翠路在東）----------
function buildEnvironment(cx, cz) {
  const g = new THREE.Group();
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(240, 240), mat(0xb9c4a8, 1));
  ground.rotation.x = -Math.PI / 2; ground.position.set(cx, -0.06, cz);
  ground.receiveShadow = true; g.add(ground);
  // 基地台座
  box(g, 30, 0.12, 26, cx, -0.03, cz, '#d8cfc0', { cast: false });
  // 道路
  const roadMat = mat(0x4a4d52, 0.95);
  const roadN = new THREE.Mesh(new THREE.PlaneGeometry(160, 9), roadMat);
  roadN.rotation.x = -Math.PI / 2; roadN.position.set(cx, -0.02, cz - 19); roadN.receiveShadow = true; g.add(roadN);
  const roadE = new THREE.Mesh(new THREE.PlaneGeometry(9, 160), roadMat);
  roadE.rotation.x = -Math.PI / 2; roadE.position.set(cx + 20, -0.02, cz); roadE.receiveShadow = true; g.add(roadE);
  for (let i = -8; i <= 8; i++) {
    box(g, 2.2, 0.02, 0.22, cx + i * 6, 0.0, cz - 19, '#f5eeda', { cast: false });
    box(g, 0.22, 0.02, 2.2, cx + 20, 0.0, cz + i * 6, '#f5eeda', { cast: false });
  }
  const s1 = textSprite('香社一路', { scale: 2.2 }); s1.position.set(cx - 6, 1.2, cz - 19); g.add(s1);
  const s2 = textSprite('永翠路', { scale: 2.2 }); s2.position.set(cx + 20, 1.2, cz + 6); g.add(s2);
  const north = textSprite('北 ↑', { scale: 1.6, bg: 'rgba(168,91,42,0.92)', fg: '#fff' });
  north.position.set(cx + 13, 2.2, cz - 13); g.add(north);
  // 公園綠地（西北）與行道樹
  box(g, 26, 0.1, 18, cx - 26, -0.02, cz - 8, '#8fb573', { cast: false });
  const tree = (x, z, s = 1) => {
    cyl(g, 0.09 * s, 0.13 * s, 1.4 * s, x, 0.7 * s, z, '#7a5a3a');
    const crown = new THREE.Mesh(new THREE.SphereGeometry(1.05 * s, 18, 14), mat(0x5d8a4a, 1));
    crown.position.set(x, 2.1 * s, z); crown.castShadow = true; g.add(crown);
  };
  [[-14, -14], [-8, -15], [2, -15], [10, -14.5], [15.5, -8], [15.5, 2], [15.5, 10], [-15, 6], [-13, 12], [8, 13]].forEach(([dx, dz]) => tree(cx + dx, cz + dz, 0.9 + Math.random() * 0.5));
  for (let i = 0; i < 14; i++) tree(cx - 36 + Math.random() * 22, cz - 15 + Math.random() * 15, 1 + Math.random() * 0.7);
  // 鄰棟量體（淡色，避免搶戲）
  const blocks = [[-30, -30, 16, 26, 14], [6, -34, 20, 34, 15], [34, -18, 15, 22, 16], [36, 14, 17, 30, 15], [-28, 22, 18, 18, 14], [4, 30, 22, 24, 14]];
  for (const [dx, dz, w, h, d] of blocks) {
    const b = box(g, w, h, d, cx + dx, h / 2 - 0.05, cz + dz, '#cfd6da', { rough: 1 });
    b.material = new THREE.MeshStandardMaterial({ color: 0xcfd6da, roughness: 1, transparent: true, opacity: 0.75 });
  }
  scene.add(g);
  return g;
}

// ---------- 家具建模（依 type 組合簡化但可辨識的形體）----------
function buildFurniture(parent, f) {
  const g = new THREE.Group();
  g.position.set(f.x, 0, f.z); g.rotation.y = -(f.rot || 0);
  const w = f.w || 1, d = f.d || 1, h = f.h || 0.6, c = f.color || '#cbb79a';
  const dark = '#6b4f35', white = '#f7f2e9', grey = '#9aa0a3';
  switch (f.type) {
    case 'bed': {
      box(g, w, 0.32, d, 0, 0.22, 0, dark);
      box(g, w * 0.96, 0.22, d * 0.94, 0, 0.48, 0, white);
      box(g, w * 0.96, 0.1, d * 0.55, 0, 0.56, d * 0.18, c);
      box(g, w, 0.95, 0.1, 0, 0.55, -d / 2 + 0.05, dark);
      box(g, w * 0.38, 0.13, 0.42, -w * 0.24, 0.63, -d / 2 + 0.42, '#ffffff');
      if (w > 1.2) box(g, w * 0.38, 0.13, 0.42, w * 0.24, 0.63, -d / 2 + 0.42, '#ffffff');
      break;
    }
    case 'sofa': {
      box(g, w, 0.42, d, 0, 0.3, 0, c);
      box(g, w, 0.55, 0.22, 0, 0.68, -d / 2 + 0.11, c);
      box(g, 0.22, 0.34, d, -w / 2 + 0.11, 0.62, 0, c);
      box(g, 0.22, 0.34, d, w / 2 - 0.11, 0.62, 0, c);
      box(g, w * 0.4, 0.14, d * 0.62, -w * 0.22, 0.56, 0.08, '#e8dcc8');
      box(g, w * 0.4, 0.14, d * 0.62, w * 0.22, 0.56, 0.08, '#e8dcc8');
      box(g, 0.36, 0.36, 0.14, -w * 0.32, 0.72, -d / 2 + 0.3, '#c97e4a');
      break;
    }
    case 'table': case 'island': {
      box(g, w, 0.07, d, 0, h - 0.035, 0, f.type === 'island' ? white : c);
      if (f.type === 'island') box(g, w * 0.92, h - 0.1, d * 0.86, 0, (h - 0.1) / 2, 0, '#8a6f52');
      else for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]])
        box(g, 0.07, h - 0.07, 0.07, sx * (w / 2 - 0.08), (h - 0.07) / 2, sz * (d / 2 - 0.08), dark);
      break;
    }
    case 'chair': {
      box(g, w, 0.06, d, 0, 0.45, 0, c);
      box(g, w, 0.5, 0.06, 0, 0.72, -d / 2 + 0.03, c);
      for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]])
        box(g, 0.045, 0.45, 0.045, sx * (w / 2 - 0.05), 0.225, sz * (d / 2 - 0.05), dark);
      break;
    }
    case 'desk': {
      box(g, w, 0.06, d, 0, h - 0.03, 0, c);
      box(g, 0.5, h - 0.06, d * 0.9, -w / 2 + 0.28, (h - 0.06) / 2, 0, '#a98a68');
      box(g, 0.06, h - 0.06, d * 0.9, w / 2 - 0.05, (h - 0.06) / 2, 0, dark);
      box(g, 0.55, 0.36, 0.04, 0, h + 0.28, -d / 2 + 0.12, '#2e3438', { rough: 0.4 });
      box(g, 0.44, 0.03, 0.16, 0, h + 0.02, 0.05, '#e6e0d4');
      break;
    }
    case 'wardrobe': case 'shelf': {
      box(g, w, h, d, 0, h / 2, 0, c);
      const n = Math.max(2, Math.round(w / 0.55));
      for (let i = 1; i < n; i++) box(g, 0.03, h * 0.92, 0.02, -w / 2 + (w / n) * i, h / 2, d / 2 + 0.005, dark, { cast: false });
      if (f.type === 'shelf') for (let i = 1; i < 4; i++) box(g, w * 0.94, 0.03, 0.02, 0, (h / 4) * i, d / 2 + 0.005, dark, { cast: false });
      break;
    }
    case 'counter': {
      box(g, w, h - 0.05, d, 0, (h - 0.05) / 2, 0, c);
      box(g, w + 0.04, 0.05, d + 0.04, 0, h - 0.025, 0, white);
      break;
    }
    case 'fridge': {
      box(g, w, h, d, 0, h / 2, 0, c, { rough: 0.35, metal: 0.35 });
      box(g, w * 0.92, 0.03, 0.02, 0, h * 0.66, d / 2 + 0.01, grey, { cast: false });
      box(g, 0.04, 0.5, 0.04, w / 2 - 0.1, h * 0.5, d / 2 + 0.03, grey);
      break;
    }
    case 'tv': {
      box(g, w * 1.15, 0.42, 0.42, 0, 0.21, 0, dark);
      box(g, w, h, 0.05, 0, 0.48 + h / 2, -0.05, '#16191c', { rough: 0.25 });
      box(g, w * 0.94, h * 0.9, 0.02, 0, 0.48 + h / 2, -0.015, '#39586e', { rough: 0.2, cast: false });
      break;
    }
    case 'bath': {
      box(g, w, h, d, 0, h / 2, 0, white, { rough: 0.3 });
      box(g, w * 0.82, 0.06, d * 0.8, 0, h - 0.02, 0, '#bcd8e2', { rough: 0.15, cast: false });
      break;
    }
    case 'toilet': {
      box(g, w, 0.62, 0.2, 0, 0.55, -d / 2 + 0.1, white, { rough: 0.3 });
      cyl(g, w * 0.42, w * 0.3, 0.4, 0, 0.2, 0.05, white);
      cyl(g, w * 0.46, w * 0.46, 0.07, 0, 0.43, 0.05, white);
      break;
    }
    case 'sink': {
      box(g, w, h - 0.08, d, 0, (h - 0.08) / 2, 0, c);
      box(g, w * 0.8, 0.1, d * 0.75, 0, h - 0.03, 0, white, { rough: 0.3 });
      cyl(g, 0.025, 0.025, 0.24, 0, h + 0.1, -d / 2 + 0.12, grey);
      box(g, w * 0.85, 0.7, 0.03, 0, h + 0.62, -d / 2 + 0.03, '#c4dbe4', { rough: 0.12, cast: false });
      break;
    }
    case 'shower': {
      box(g, w, 0.06, d, 0, 0.03, 0, '#cfd6d8');
      const glass = new THREE.MeshStandardMaterial({ color: 0xbfe0ea, transparent: true, opacity: 0.32, roughness: 0.1 });
      box(g, w, 2.05, 0.03, 0, 1.05, d / 2, '#bfe0ea', { material: glass, cast: false });
      box(g, 0.03, 2.05, d, w / 2, 1.05, 0, '#bfe0ea', { material: glass, cast: false });
      cyl(g, 0.11, 0.13, 0.04, -w / 2 + 0.25, 2.05, -d / 2 + 0.25, grey);
      break;
    }
    case 'washer': {
      box(g, w, h, d, 0, h / 2, 0, white, { rough: 0.4 });
      const ring = new THREE.Mesh(new THREE.TorusGeometry(Math.min(w, h) * 0.3, 0.035, 10, 28), mat(0x555c60, 0.4, 0.4));
      ring.position.set(0, h * 0.52, d / 2 + 0.01); g.add(ring);
      const port = new THREE.Mesh(new THREE.CircleGeometry(Math.min(w, h) * 0.28, 28),
        new THREE.MeshStandardMaterial({ color: 0x2c3e46, roughness: 0.15 }));
      port.position.set(0, h * 0.52, d / 2 + 0.012); g.add(port);
      break;
    }
    case 'stove': {
      box(g, w, h, d, 0, h / 2, 0, '#3a3f44', { rough: 0.35 });
      for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]])
        cyl(g, 0.09, 0.09, 0.02, sx * w * 0.24, h + 0.01, sz * d * 0.24, '#17191b');
      break;
    }
    case 'plant': {
      cyl(g, 0.2, 0.15, 0.34, 0, 0.17, 0, '#b06a42');
      cyl(g, 0.03, 0.04, 0.5, 0, 0.55, 0, '#6b4f35');
      const crown = new THREE.Mesh(new THREE.SphereGeometry(0.42, 16, 12), mat(0x5d8a4a, 1));
      crown.position.y = 1.05; crown.castShadow = true; g.add(crown);
      break;
    }
    case 'rug': {
      box(g, w, 0.025, d, 0, 0.015, 0, c, { cast: false, rough: 1 });
      box(g, w * 0.88, 0.028, d * 0.85, 0, 0.016, 0, '#e4d7c2', { cast: false, rough: 1 });
      break;
    }
    case 'door': {
      box(g, w, h, 0.05, w / 2, h / 2, 0, c);
      const knob = new THREE.Mesh(new THREE.SphereGeometry(0.04, 12, 10), mat(0xb08a4f, 0.3, 0.7));
      knob.position.set(w - 0.09, 1.02, 0.06); g.add(knob);
      g.rotation.y += 0.7; // 半開
      break;
    }
    default: box(g, w, h, d, 0, h / 2, 0, c);
  }
  parent.add(g);
  return g;
}

// ---------- 戶型建模 ----------
let unitGroup = null, wallsGroup = null, ceilingGroup = null, colliders = [], currentUnit = null;
const FLOOR_COLORS = { wood: '#c69a68', tile: '#ddd6c9', bath: '#8d979c', balcony: '#b7b0a4', rug: '#e0d2ba' };

function woodTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#c69a68'; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 4; i++) {
    g.fillStyle = ['#bd9160', '#cfa06e', '#c2955f', '#c99f6a'][i];
    g.fillRect(0, i * 64, 256, 64);
    g.fillStyle = 'rgba(90,60,30,0.35)'; g.fillRect(0, i * 64, 256, 2);
    g.fillRect(((i * 97) % 256), i * 64, 2, 64);
    g.strokeStyle = 'rgba(120,80,40,0.18)';
    for (let j = 0; j < 5; j++) { g.beginPath(); g.moveTo(0, i * 64 + 10 + j * 12); g.bezierCurveTo(80, i * 64 + 6 + j * 12, 170, i * 64 + 14 + j * 12, 256, i * 64 + 10 + j * 12); g.stroke(); }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const woodTex = woodTexture();

function buildUnit(key) {
  const u = state.layout.units[key];
  currentUnit = u;
  if (unitGroup) { scene.remove(unitGroup); }
  unitGroup = new THREE.Group(); wallsGroup = new THREE.Group(); ceilingGroup = new THREE.Group();
  colliders = [];
  const ceil = u.ceiling || 3.4;

  for (const f of u.floors) {
    let material;
    if (f.mat === 'wood') {
      const t = woodTex.clone(); t.needsUpdate = true; t.repeat.set(f.w / 1.6, f.d / 1.6);
      material = new THREE.MeshStandardMaterial({ map: t, roughness: 0.75 });
    } else material = mat(FLOOR_COLORS[f.mat] || '#ddd6c9', f.mat === 'bath' ? 0.45 : 0.9);
    const m = new THREE.Mesh(new THREE.BoxGeometry(f.w, 0.08, f.d), material);
    m.position.set(f.x + f.w / 2, -0.04, f.z + f.d / 2);
    m.receiveShadow = true; unitGroup.add(m);
    if (f.label) {
      const sp = textSprite(f.label, { scale: 0.7, depthTest: true });
      sp.position.set(f.x + f.w / 2, 2.55, f.z + f.d / 2);
      sp.material.opacity = 0.92; unitGroup.add(sp);
    }
  }

  const wallColor = '#f3ead9', extColor = '#e7dcc6';
  const glassMat = new THREE.MeshStandardMaterial({ color: 0xaed4e6, transparent: true, opacity: 0.3, roughness: 0.08, metalness: 0.1 });
  for (const wl of u.walls) {
    const dx = wl.x2 - wl.x1, dz = wl.z2 - wl.z1;
    const len = Math.hypot(dx, dz); if (len < 0.01) continue;
    const ang = Math.atan2(dz, dx);
    const t = wl.t || 0.12, h = wl.h || ceil;
    const seg = new THREE.Group();
    seg.position.set((wl.x1 + wl.x2) / 2, 0, (wl.z1 + wl.z2) / 2);
    seg.rotation.y = -ang;
    const kind = wl.kind || 'wall';
    if (kind === 'window') {
      box(seg, len, 0.9, t, 0, 0.45, 0, extColor);
      box(seg, len, h - 2.35, t, 0, (h + 2.35) / 2, 0, extColor);
      box(seg, len, 1.45, 0.04, 0, 1.625, 0, '#aed4e6', { material: glassMat, cast: false });
      const n = Math.max(1, Math.round(len / 1.1));
      for (let i = 0; i <= n; i++) box(seg, 0.07, 1.45, 0.09, -len / 2 + (len / n) * i, 1.625, 0, '#5a4a38');
      box(seg, len, 0.07, 0.09, 0, 2.35, 0, '#5a4a38');
      box(seg, len, 0.07, 0.09, 0, 0.9, 0, '#5a4a38');
    } else if (kind === 'glass') {
      box(seg, len, h - 0.15, 0.04, 0, (h - 0.15) / 2, 0, '#aed4e6', { material: glassMat, cast: false });
      box(seg, len, 0.15, t, 0, h - 0.075, 0, extColor);
      const n = Math.max(1, Math.round(len / 1.2));
      for (let i = 0; i <= n; i++) box(seg, 0.07, h - 0.15, 0.09, -len / 2 + (len / n) * i, (h - 0.15) / 2, 0, '#5a4a38');
    } else if (kind === 'low') {
      box(seg, len, h, t, 0, h / 2, 0, extColor);
      box(seg, len, 0.06, t + 0.08, 0, h + 0.03, 0, '#8a6f52');
    } else {
      box(seg, len, h, t, 0, h / 2, 0, t > 0.14 ? extColor : wallColor);
      box(seg, len, 0.12, t + 0.03, 0, 0.06, 0, '#a98a68', { cast: false }); // 踢腳板
    }
    wallsGroup.add(seg);
    colliders.push({ x1: wl.x1, z1: wl.z1, x2: wl.x2, z2: wl.z2, r: t / 2 });
  }
  // 天花梁（不封頂，保留採光與俯瞰）
  const beam = (x, z, w, d) => box(wallsGroup, w, 0.28, d, x, ceil - 0.14, z, '#e9dfca');
  beam(u.width / 2, 0.1, u.width, 0.2); beam(u.width / 2, u.depth - 0.1, u.width, 0.2);
  beam(0.1, u.depth / 2, 0.2, u.depth); beam(u.width - 0.1, u.depth / 2, 0.2, u.depth);
  unitGroup.add(wallsGroup);
  // 天花板：不投陰影（保留採光），俯瞰模式隱藏
  const ceilMesh = new THREE.Mesh(new THREE.BoxGeometry(u.width, 0.08, u.depth),
    new THREE.MeshStandardMaterial({ color: 0xf7f1e3, roughness: 0.95 }));
  ceilMesh.position.set(u.width / 2, ceil + 0.04, u.depth / 2);
  ceilingGroup.add(ceilMesh);
  const lampMat = new THREE.MeshStandardMaterial({ color: 0xfff2d0, emissive: 0xffdf9e, emissiveIntensity: 1.6 });
  for (const f of u.floors) {
    if (!f.label || f.mat === 'balcony') continue;
    const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.05, 20), lampMat);
    lamp.position.set(f.x + f.w / 2, ceil - 0.03, f.z + f.d / 2);
    ceilingGroup.add(lamp);
  }
  unitGroup.add(ceilingGroup);

  for (const f of u.furniture) {
    buildFurniture(unitGroup, f);
    if (!['rug', 'plant', 'door'].includes(f.type) && (f.h || 0) > 0.35) {
      const rot = Math.abs(Math.sin(f.rot || 0)) > 0.7;
      colliders.push({ box: true, x: f.x, z: f.z, hw: (rot ? f.d : f.w) / 2, hd: (rot ? f.w : f.d) / 2 });
    }
  }
  scene.add(unitGroup);
  sun.target.position.set(u.width / 2, 0, u.depth / 2); scene.add(sun.target);

  // tour chips
  $('tour').innerHTML = '';
  for (const t of (u.tour || [])) {
    const b = document.createElement('button');
    b.textContent = '📍 ' + t.label;
    b.onclick = () => { teleport(t.x, t.z, t.yaw); if (t.note) toast(t.label + '｜' + t.note); };
    $('tour').appendChild(b);
  }
  $('btnA3').classList.toggle('on', key === 'A3');
  $('btnA1').classList.toggle('on', key === 'A1');
  $('pickA3').classList.toggle('on', key === 'A3');
  $('pickA1').classList.toggle('on', key === 'A1');
  $('subtitle').textContent = `${u.name} ${u.ping}坪・${u.roomsText}｜房間 ${state.room}`;
  renderInfo();
}

function teleport(x, z, yaw) {
  state.pos.set(x, 1.62, z);
  if (typeof yaw === 'number') { state.yaw = yaw; state.pitch = -0.04; }
  state.overview = false; $('btnView').textContent = '俯瞰'; $('btnView').classList.remove('on');
}

function collide(p) {
  const R = 0.27;
  for (const c of colliders) {
    if (c.box) {
      const dx = p.x - c.x, dz = p.z - c.z;
      const px = c.hw + R - Math.abs(dx), pz = c.hd + R - Math.abs(dz);
      if (px > 0 && pz > 0) {
        if (px < pz) p.x = c.x + Math.sign(dx || 1) * (c.hw + R);
        else p.z = c.z + Math.sign(dz || 1) * (c.hd + R);
      }
    } else {
      const vx = c.x2 - c.x1, vz = c.z2 - c.z1;
      const L2 = vx * vx + vz * vz || 1e-6;
      let t = ((p.x - c.x1) * vx + (p.z - c.z1) * vz) / L2;
      t = Math.max(0, Math.min(1, t));
      const qx = c.x1 + vx * t, qz = c.z1 + vz * t;
      let dx = p.x - qx, dz = p.z - qz;
      const dist = Math.hypot(dx, dz), min = R + c.r;
      if (dist < min && dist > 1e-5) { p.x = qx + dx / dist * min; p.z = qz + dz / dist * min; }
      else if (dist <= 1e-5) { p.x += min; }
    }
  }
  if (currentUnit) {
    p.x = Math.max(-6, Math.min(currentUnit.width + 6, p.x));
    p.z = Math.max(-6, Math.min(currentUnit.depth + 6, p.z));
  }
}

// ---------- 操作 ----------
const keys = {};
addEventListener('keydown', e => { if (document.activeElement !== $('chatinput')) keys[e.key.toLowerCase()] = true; });
addEventListener('keyup', e => { keys[e.key.toLowerCase()] = false; });

let dragging = false, lastX = 0, lastY = 0;
const el = renderer.domElement;
el.addEventListener('pointerdown', e => { dragging = true; lastX = e.clientX; lastY = e.clientY; el.setPointerCapture(e.pointerId); });
el.addEventListener('pointermove', e => {
  if (!dragging) return;
  const dx = e.clientX - lastX, dy = e.clientY - lastY;
  lastX = e.clientX; lastY = e.clientY;
  if (state.overview) { ovYaw -= dx * 0.005; ovPitch = Math.max(0.25, Math.min(1.35, ovPitch + dy * 0.005)); }
  else {
    state.yaw -= dx * 0.0042;
    state.pitch = Math.max(-1.15, Math.min(1.15, state.pitch - dy * 0.0042));
  }
});
const endDrag = () => dragging = false;
el.addEventListener('pointerup', endDrag); el.addEventListener('pointercancel', endDrag);
let ovYaw = 0.6, ovPitch = 0.85, ovDist = 17;
el.addEventListener('wheel', e => { if (state.overview) ovDist = Math.max(8, Math.min(34, ovDist + e.deltaY * 0.02)); }, { passive: true });

// 手機搖桿
const joyVec = { x: 0, y: 0 };
{
  const joy = $('joy'), stick = $('stick');
  let jid = null;
  const setStick = (dx, dy) => { stick.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`; };
  joy.addEventListener('pointerdown', e => { jid = e.pointerId; joy.setPointerCapture(jid); move(e); });
  joy.addEventListener('pointermove', e => { if (e.pointerId === jid) move(e); });
  const release = e => { if (e.pointerId === jid) { jid = null; joyVec.x = joyVec.y = 0; setStick(0, 0); } };
  joy.addEventListener('pointerup', release); joy.addEventListener('pointercancel', release);
  function move(e) {
    const r = joy.getBoundingClientRect();
    let dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
    const m = Math.hypot(dx, dy), max = 36;
    if (m > max) { dx *= max / m; dy *= max / m; }
    joyVec.x = dx / max; joyVec.y = dy / max; setStick(dx, dy);
  }
}

function stepMovement(dt) {
  if (!state.entered || state.overview) return;
  let f = 0, s = 0;
  if (keys['w'] || keys['arrowup']) f += 1;
  if (keys['s'] || keys['arrowdown']) f -= 1;
  if (keys['a'] || keys['arrowleft']) s -= 1;
  if (keys['d'] || keys['arrowright']) s += 1;
  f += -joyVec.y; s += joyVec.x;
  const m = Math.hypot(f, s); if (m < 0.05) return;
  f /= Math.max(1, m); s /= Math.max(1, m);
  const speed = (keys['shift'] ? 4.8 : 2.6) * dt;
  const sin = Math.sin(state.yaw), cos = Math.cos(state.yaw);
  // yaw=PI 面向北(-z)
  state.pos.x += (-sin * f + cos * s) * speed;
  state.pos.z += (-cos * f - sin * s) * speed;
  collide(state.pos);
}

// ---------- 多人 ----------
let ws = null, wsRetry = 0, lastSent = 0;
function connect() {
  const url = `${RELAY}/room/${encodeURIComponent(state.room)}?name=${encodeURIComponent(state.name)}&unit=${state.unit}`;
  try { ws = new WebSocket(url); } catch { return scheduleReconnect(); }
  ws.onopen = () => { wsRetry = 0; $('presence').classList.add('online'); $('connText').textContent = `房間 ${state.room}・連線中`; };
  ws.onclose = () => { $('presence').classList.remove('online'); $('connText').textContent = '連線中斷，單人參觀（自動重連）'; scheduleReconnect(); };
  ws.onerror = () => { try { ws.close(); } catch {} };
  ws.onmessage = ev => {
    let m; try { m = JSON.parse(ev.data); } catch { return; }
    if (m.t === 'hello') {
      state.me.id = m.id; if (m.color) state.me.color = m.color;
      for (const p of (m.peers || [])) upsertPeer(p);
      renderPeers();
    } else if (m.t === 'join') { upsertPeer(m.peer); renderPeers(); sysMsg(`${m.peer.name} 進來一起逛了`); }
    else if (m.t === 'leave') { removePeer(m.id); renderPeers(); }
    else if (m.t === 'pos') { upsertPeer(m); }
    else if (m.t === 'chat') { chatMsg(m.name, m.text); bubble(m.id, m.text); }
  };
}
function scheduleReconnect() {
  wsRetry = Math.min(wsRetry + 1, 6);
  setTimeout(() => { if (!ws || ws.readyState > 1) connect(); }, 1200 * wsRetry);
}
function send(obj) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj)); }

function makeAvatar(color) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.21, 0.72, 6, 14), mat(color, 0.7));
  body.position.y = 0.82; body.castShadow = true; g.add(body);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.17, 18, 14), mat(0xf2c9a4, 0.65));
  head.position.y = 1.58; head.castShadow = true; g.add(head);
  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.175, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.45), mat(color, 0.7));
  cap.position.y = 1.61; g.add(cap);
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.16, 10), mat(color, 0.7));
  nose.rotation.x = -Math.PI / 2; nose.position.set(0, 1.56, -0.2); g.add(nose);
  return g;
}
function upsertPeer(p) {
  if (!p || p.id === state.me.id) return;
  let peer = state.peers.get(p.id);
  if (!peer) {
    peer = { id: p.id, name: p.name || '訪客', color: p.color || '#7a8a99', unit: p.unit || 'A3',
             x: p.x ?? 4, z: p.z ?? 4, yaw: p.yaw ?? Math.PI, group: makeAvatar(p.color || '#7a8a99'), bubbleUntil: 0 };
    peer.label = textSprite(peer.name, { scale: 0.8 });
    peer.label.position.y = 2.02; peer.group.add(peer.label);
    peer.group.position.set(peer.x, 0, peer.z);
    scene.add(peer.group);
    state.peers.set(p.id, peer);
  }
  if (p.name) peer.name = p.name;
  if (p.unit) peer.unit = p.unit;
  if (typeof p.x === 'number') { peer.tx = p.x; peer.tz = p.z; peer.tyaw = p.yaw; }
  peer.group.visible = peer.unit === state.unit;
}
function removePeer(id) {
  const peer = state.peers.get(id);
  if (peer) { scene.remove(peer.group); state.peers.delete(id); }
}
function bubble(id, text) {
  const peer = state.peers.get(id); if (!peer) return;
  if (peer.bubble) peer.group.remove(peer.bubble);
  peer.bubble = textSprite(text.slice(0, 24), { scale: 0.95, bg: 'rgba(43,33,24,0.85)', fg: '#fff7ea' });
  peer.bubble.position.y = 2.42; peer.group.add(peer.bubble);
  peer.bubbleUntil = performance.now() + 4200;
}
function renderPeers() {
  const list = [...state.peers.values()];
  $('connText').textContent = `房間 ${state.room}・${list.length + 1} 人參觀中`;
  $('peers').innerHTML =
    `<div class="peer"><i style="background:${esc(state.me.color)}"></i>${esc(state.name)}<small>（你・${state.unit}）</small></div>` +
    list.map(p => `<div class="peer" data-peer="${esc(p.id)}"><i style="background:${esc(p.color)}"></i>${esc(p.name)}<small>${esc(p.unit)}戶${p.unit !== state.unit ? '・點我過去' : ''}</small></div>`).join('');
  $('peers').querySelectorAll('[data-peer]').forEach(elm => elm.onclick = () => {
    const p = state.peers.get(elm.dataset.peer); if (!p) return;
    if (p.unit !== state.unit) switchUnit(p.unit, false);
    teleport(p.tx ?? p.x, (p.tz ?? p.z) + 0.8, p.tyaw ?? Math.PI);
    toast('來到 ' + p.name + ' 旁邊');
  });
}
function chatMsg(name, text) {
  const d = document.createElement('div'); d.className = 'msg';
  d.innerHTML = `<b>${esc(name)}</b> ${esc(text)}`;
  $('chatlog').appendChild(d);
  while ($('chatlog').children.length > 5) $('chatlog').firstChild.remove();
  setTimeout(() => { d.style.opacity = '0.55'; }, 9000);
}
function sysMsg(text) { chatMsg('🏠', text); }
function sendChat() {
  const inp = $('chatinput'); const text = inp.value.trim(); if (!text) return;
  inp.value = ''; inp.blur();
  chatMsg(state.name, text);
  send({ t: 'chat', text });
}
$('send').onclick = sendChat;
$('chatinput').addEventListener('keydown', e => { if (e.key === 'Enter') sendChat(); e.stopPropagation(); });

// ---------- 資訊面板 / 切換 / 邀請 ----------
function renderInfo() {
  const u = currentUnit; if (!u) return;
  const other = state.layout.units[state.unit === 'A3' ? 'A1' : 'A3'];
  $('info').innerHTML = `
    <h2>${esc(u.name)}・${u.ping} 坪</h2>
    <div>${esc(u.roomsText)}｜主建物 ${u.mainPing} 坪・陽台 ${u.balconyPing} 坪・公設 ${u.publicPing} 坪｜樓高約 3.4m</div>
    <table>
      <tr><th></th><th>${esc(u.name)}</th><th>${esc(other.name)}</th></tr>
      <tr><td>房屋總價（試算）</td><td><b>${u.priceWan.toLocaleString()} 萬</b></td><td>${other.priceWan.toLocaleString()} 萬</td></tr>
      <tr><td>訂簽 5%</td><td>${(u.priceWan * 0.05).toFixed(1)} 萬</td><td>${(other.priceWan * 0.05).toFixed(1)} 萬</td></tr>
      <tr><td>每期工程款 1.5%</td><td>${u.installmentWan} 萬</td><td>${other.installmentWan} 萬</td></tr>
      <tr><td>自備款 25%</td><td>${u.downWan} 萬</td><td>${other.downWan} 萬</td></tr>
    </table>
    <p style="opacity:.75;font-size:12px">價格為 6 樓、每坪 74.2 萬的個人試算（工程款 15% 分 10 期），非建商售價；不含裝潢、交易費用與緊急預備金。3D 尺寸依傢俱配置參考圖推估，實際以建商圖說與契約為準。</p>
    <p>📍 <a href="${MAPS_URL}" target="_blank" rel="noopener">Google 地圖看基地位置</a>（板橋永翠路 × 香社一路）</p>
    <p style="font-size:12.5px;opacity:.85">建模方式：格局先寫成參數化資料 layout.json，再由 Blender Python（bpy，Astra 式程式建模）產出可編輯 .blend/.glb，瀏覽器端用 Three.js 即時建模；多人連線走 Cloudflare Worker 即時 relay。</p>
    <img src="assets/plan-${state.unit.toLowerCase()}.jpg" alt="${esc(u.name)} 傢俱配置參考圖">
    <img src="assets/plan-floor.jpg" alt="標準層平面配置圖">`;
}
function switchUnit(key, moveToSpawn = true) {
  if (!state.layout?.units[key]) return;
  state.unit = key;
  buildUnit(key);
  const u = state.layout.units[key];
  if (moveToSpawn && u.spawn) teleport(u.spawn.x, u.spawn.z, u.spawn.yaw);
  for (const p of state.peers.values()) p.group.visible = p.unit === key;
  renderPeers();
  const url = new URL(location.href);
  url.searchParams.set('unit', key); url.searchParams.set('room', state.room);
  history.replaceState(null, '', url);
}
$('btnA3').onclick = () => switchUnit('A3');
$('btnA1').onclick = () => switchUnit('A1');
$('pickA3').onclick = () => switchUnit('A3');
$('pickA1').onclick = () => switchUnit('A1');
$('btnInfo').onclick = () => $('info').classList.toggle('show');
$('btnView').onclick = () => {
  state.overview = !state.overview;
  $('btnView').textContent = state.overview ? '第一人稱' : '俯瞰';
  $('btnView').classList.toggle('on', state.overview);
  if (state.overview) toast('俯瞰模式：拖曳旋轉、滾輪縮放；點下方看點回到室內');
};
$('btnInvite').onclick = async () => {
  const url = new URL(location.href);
  url.searchParams.set('room', state.room); url.searchParams.set('unit', state.unit);
  const text = `來跟我一起 3D 逛縵庭吾境 ${state.unit} 戶：${url.href}`;
  try {
    if (navigator.share) { await navigator.share({ title: '縵庭吾境 3D 多人參觀', text, url: url.href }); return; }
    await navigator.clipboard.writeText(text);
    toast('邀請連結已複製，傳給朋友就能進同一個房間一起逛');
  } catch { prompt('複製邀請連結：', url.href); }
};

// ---------- 進入 ----------
$('nick').value = state.name;
$('enter').onclick = () => {
  state.name = ($('nick').value.trim() || state.name).slice(0, 16);
  localStorage.setItem('manting-nick', state.name);
  state.entered = true;
  state.overview = false; $('btnView').textContent = '俯瞰'; $('btnView').classList.remove('on');
  $('start').style.display = 'none';
  connect();
  renderPeers();
  toast(`歡迎來到縵庭吾境 ${state.unit} 戶，${isTouch ? '左下搖桿移動、拖曳轉頭' : 'WASD 移動、拖曳轉頭'}`);
};

// ---------- 主迴圈 ----------
const clock = new THREE.Clock();
let wallScale = 1;
function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  stepMovement(dt);
  // 俯瞰時牆降到娃娃屋高度
  const targetScale = state.overview ? 0.3 : 1;
  wallScale += (targetScale - wallScale) * Math.min(1, dt * 6);
  if (wallsGroup) wallsGroup.scale.y = wallScale;
  if (ceilingGroup) ceilingGroup.visible = wallScale > 0.85;

  if (state.overview && currentUnit) {
    const cx = currentUnit.width / 2, cz = currentUnit.depth / 2;
    camera.position.set(
      cx + Math.sin(ovYaw) * Math.cos(ovPitch) * ovDist,
      Math.sin(ovPitch) * ovDist,
      cz + Math.cos(ovYaw) * Math.cos(ovPitch) * ovDist);
    camera.lookAt(cx, 0, cz);
  } else {
    camera.position.copy(state.pos);
    const dir = new THREE.Vector3(
      -Math.sin(state.yaw) * Math.cos(state.pitch),
      Math.sin(state.pitch),
      -Math.cos(state.yaw) * Math.cos(state.pitch));
    camera.lookAt(state.pos.clone().add(dir));
  }
  // peers 平滑移動
  const now = performance.now();
  for (const p of state.peers.values()) {
    if (typeof p.tx === 'number') {
      p.x += (p.tx - p.x) * Math.min(1, dt * 10);
      p.z += (p.tz - p.z) * Math.min(1, dt * 10);
      let dy = (p.tyaw ?? p.yaw) - p.yaw;
      while (dy > Math.PI) dy -= Math.PI * 2;
      while (dy < -Math.PI) dy += Math.PI * 2;
      p.yaw += dy * Math.min(1, dt * 10);
    }
    p.group.position.set(p.x, Math.abs(Math.sin(now * 0.006 + p.x)) * 0.02, p.z);
    p.group.rotation.y = p.yaw;
    if (p.bubble && now > p.bubbleUntil) { p.group.remove(p.bubble); p.bubble = null; }
  }
  // 送出自己的位置（10Hz）
  if (state.entered && now - lastSent > 100) {
    lastSent = now;
    send({ t: 'pos', unit: state.unit, x: +state.pos.x.toFixed(2), z: +state.pos.z.toFixed(2), yaw: +state.yaw.toFixed(3) });
  }
  renderer.render(scene, camera);
}

// ---------- init ----------
(async () => {
  try {
    const res = await fetch('data/layout.json');
    state.layout = await res.json();
  } catch (e) {
    toast('格局資料載入失敗，請重新整理', 8000);
    return;
  }
  const u = state.layout.units[state.unit];
  buildEnvironment(u.width / 2, u.depth / 2);
  buildUnit(state.unit);
  if (u.spawn) teleport(u.spawn.x, u.spawn.z, u.spawn.yaw);
  state.overview = false; $('btnView').textContent = '俯瞰'; $('btnView').classList.remove('on');
  animate();
})();
