import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { jitter } from './psx';
import { buildBeyond } from './beyond';
import { TAU, clamp, damp, lerp, noise2, rng, smooth } from './util';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

// ───────────────────────── 텍스처
type Draw = (g: CanvasRenderingContext2D, r: () => number, s: number) => void;
function tex(s: number, seed: number, d: Draw) {
  const c = document.createElement('canvas'); c.width = c.height = s; d(c.getContext('2d')!, rng(seed), s);
  const t = new THREE.CanvasTexture(c); t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestMipmapLinearFilter; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; return t;
}
const grain = (g: CanvasRenderingContext2D, r: () => number, s: number, base: string, a: number, n = 0.5) => { g.fillStyle = base; g.fillRect(0, 0, s, s); for (let i = 0; i < s * s * n; i++) { g.fillStyle = r() < 0.5 ? `rgba(0,0,10,${a * r()})` : `rgba(255,255,255,${a * r()})`; g.fillRect((r() * s) | 0, (r() * s) | 0, r() < 0.2 ? 2 : 1, 1); } };
const TEX: Record<string, Draw> = {
  snow: (g, r, s) => grain(g, r, s, '#dcdcdd', 0.07),
  plaster: (g, r, s) => { grain(g, r, s, '#c9c1ae', 0.1); for (let i = 0; i < 9; i++) { g.fillStyle = `rgba(70,64,70,${0.1 + r() * 0.15})`; g.fillRect((r() * s) | 0, 0, 1 + ((r() * 2) | 0), (10 + r() * 34) | 0); } g.fillStyle = 'rgba(60,55,60,.35)'; g.fillRect(0, s - 7, s, 7); },
  wood: (g, r, s) => { grain(g, r, s, '#7a5b45', 0.1); for (let x = 0; x < s; x += 8) { g.fillStyle = 'rgba(20,10,10,.55)'; g.fillRect(x, 0, 1, s); g.fillStyle = `rgba(${r() < 0.5 ? '0,0,0' : '255,220,180'},.09)`; g.fillRect(x + 1, 0, 7, s); } },
  slate: (g, r, s) => { grain(g, r, s, '#5f6062', 0.1); for (let x = 0; x < s; x += 8) { g.fillStyle = 'rgba(10,14,30,.4)'; g.fillRect(x, 0, 3, s); g.fillStyle = 'rgba(230,240,255,.1)'; g.fillRect(x + 5, 0, 2, s); } },
  stone: (g, r, s) => { grain(g, r, s, '#48494b', 0.12); for (let y = 0, k = 0; y < s; y += 11, k++) for (let x = (k % 2) * -7; x < s; x += 14 + ((r() * 5) | 0)) { g.fillStyle = `rgba(${170 + r() * 50},${170 + r() * 40},${180 + r() * 40},${0.12 + r() * 0.26})`; g.fillRect(x + 1, y + 1, 12, 9); } },
  concrete: (g, r, s) => { grain(g, r, s, '#85868a', 0.12); g.fillStyle = 'rgba(20,20,30,.3)'; g.fillRect(0, s - 1, s, 1); },
  metal: (g, r, s) => grain(g, r, s, '#9aa2b0', 0.07),
  bark: (g, r, s) => { grain(g, r, s, '#4a3d3c', 0.14); for (let i = 0; i < 24; i++) { g.fillStyle = 'rgba(10,6,12,.4)'; g.fillRect((r() * s) | 0, (r() * s) | 0, 1, 6 + r() * 12); } },
  pine: (g, r, s) => { grain(g, r, s, '#23282a', 0.2, 0.9); },
  door: (g, r, s) => { grain(g, r, s, '#4e6a68', 0.07); g.strokeStyle = 'rgba(8,14,20,.6)'; g.strokeRect(3.5, 3.5, s - 7, s * 0.42); g.strokeRect(3.5, s * 0.54, s - 7, s * 0.4); g.fillStyle = '#d9c48c'; g.fillRect(s - 9, s * 0.48, 4, 3); },
  pane: (g, r, s) => { // 커튼과 창살
    g.fillStyle = '#ffdf9e'; g.fillRect(0, 0, s, s); for (let x = 0; x < s; x += 4) { g.fillStyle = `rgba(200,110,40,${0.1 + r() * 0.3})`; g.fillRect(x, 0, 2, s); }
    g.fillStyle = 'rgba(190,90,30,.35)'; g.fillRect(0, 0, 12, s); g.fillRect(s - 12, 0, 12, s); g.fillStyle = '#3a2a24'; g.fillRect(0, 0, s, 3); g.fillRect(0, s - 3, s, 3); g.fillRect(0, 0, 3, s); g.fillRect(s - 3, 0, 3, s); g.fillRect(s / 2 - 1, 0, 3, s); g.fillRect(0, s / 2 - 1, s, 2);
  },
  vend: (g, r, s) => {
    g.fillStyle = '#e8f4ff'; g.fillRect(0, 0, s, s); const cs = ['#d8483c', '#e9a23a', '#3f78b8', '#5aa06a', '#8a5a40', '#f0e6d0'];
    for (let y = 0; y < 3; y++) { g.fillStyle = '#9fb4c8'; g.fillRect(4, 18 + y * 18, s - 8, 2); for (let x = 0; x < 6; x++) { g.fillStyle = cs[(r() * 6) | 0]; g.fillRect(6 + x * 9, 7 + y * 18, 6, 11); g.fillStyle = 'rgba(255,255,255,.6)'; g.fillRect(7 + x * 9, 8 + y * 18, 1, 9); } }
  },
  ice: (g, r, s) => { grain(g, r, s, '#9fb0ba', 0.05); for (let i = 0; i < 9; i++) { let x = r() * s, y = r() * s; g.strokeStyle = `rgba(235,244,250,${0.25 + r() * 0.4})`; g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 4; k++) g.lineTo((x += (r() - 0.5) * 26), (y += (r() - 0.5) * 26)); g.stroke(); } for (let i = 0; i < 10; i++) { g.fillStyle = `rgba(230,234,238,${0.1 + r() * 0.2})`; g.fillRect((r() * s) | 0, (r() * s) | 0, 5 + r() * 12, 2 + r() * 4); } },
  sign: (g, r, s) => { grain(g, r, s, '#8a6a4e', 0.1); g.strokeStyle = 'rgba(30,18,12,.6)'; g.strokeRect(1.5, 1.5, s - 3, s - 3); g.fillStyle = '#f0dfae'; g.fillRect(12, 14, 18, 4); g.fillRect(19, 9, 4, 5); g.fillRect(13, 19, 3, 24); g.fillRect(26, 19, 3, 24); g.fillRect(12, 43, 18, 5); g.fillStyle = '#ffbe50'; g.fillRect(19, 26, 4, 13); g.fillStyle = '#f0dfae'; g.fillRect(36, 29, 14, 5); for (let i = 0; i < 9; i++) g.fillRect(48 + i, 23 + i, 1, 17 - i * 2); },
  signup: (g, r, s) => { grain(g, r, s, '#8a6a4e', 0.1); g.strokeStyle = 'rgba(30,18,12,.6)'; g.strokeRect(1.5, 1.5, s - 3, s - 3); g.fillStyle = '#f0dfae'; g.fillRect(12, 14, 18, 4); g.fillRect(19, 9, 4, 5); g.fillRect(13, 19, 3, 24); g.fillRect(26, 19, 3, 24); g.fillRect(12, 43, 18, 5); g.fillStyle = '#ffbe50'; g.fillRect(19, 26, 4, 13); g.fillStyle = '#f0dfae'; g.fillRect(43, 28, 5, 14); for (let i = 0; i < 9; i++) g.fillRect(37 + i, 27 - i, 17 - i * 2, 1); },
  stripe: (g, r, s) => { g.fillStyle = '#d9d4c8'; g.fillRect(0, 0, s, s); g.fillStyle = '#b8493a'; g.fillRect(0, 0, s / 2, s); },
};
const texCache: Record<string, THREE.Texture> = {};
export const getTex = (k: string) => (texCache[k] ??= tex(k === 'pine' || k === 'snow' ? 32 : 64, k.length * 77 + k.charCodeAt(0), TEX[k]));
const matCache: Record<string, THREE.MeshLambertMaterial> = {};
export const getMat = (k: string) => (matCache[k] ??= jitter(new THREE.MeshLambertMaterial({ map: getTex(k), vertexColors: true, flatShading: true })));

// ───────────────────────── 정적 메시 묶음
const col = new THREE.Color();
/** 면 방향에 맞춰 미터 단위로 UV를 다시 깐다 */
export function prep(geo: THREE.BufferGeometry, tint = '#ffffff', uvm = 1.4, m?: THREE.Matrix4, keepUv = false) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone(); g.computeVertexNormals(); const p = g.attributes.position, n = g.attributes.normal, uv = new Float32Array(p.count * 2), c = new Float32Array(p.count * 3); col.set(tint);
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i)); let u = p.getX(i), v = p.getY(i); if (ay > ax && ay > az) v = p.getZ(i); else if (ax > az) u = p.getZ(i);
    uv[i * 2] = u / uvm; uv[i * 2 + 1] = v / uvm; c.set([col.r, col.g, col.b], i * 3);
  }
  if (!keepUv) g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); if (!g.attributes.color) g.setAttribute('color', new THREE.BufferAttribute(c, 3)); if (m) g.applyMatrix4(m); for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) g.deleteAttribute(k); return g;
}
export const box = (w: number, h: number, d: number, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
export const cyl = (a: number, b: number, h: number, n: number, x = 0, y = 0, z = 0) => new THREE.CylinderGeometry(a, b, h, n).translate(x, y, z);
/** 박공지붕: 두께 있는 경사판 두 장. 살짝 처지고 둥근 눈 가장자리 */
export function roofGeo(w: number, d: number, rise: number, th: number, over: number, lift = 0) {
  const hx = d / 2 + over, L = w / 2 + over * 0.8, k = rise / (d / 2), g: THREE.BufferGeometry[] = [];
  for (const s of [1, -1]) { const sh = new THREE.Shape([[0, rise], [hx, rise - hx * k], [hx, rise - hx * k + th * 0.8], [hx * 0.93, rise - hx * 0.93 * k + th], [0, rise + th]].map(a => new THREE.Vector2(a[0], a[1] + lift))); const e = new THREE.ExtrudeGeometry(sh, { depth: L * 2, bevelEnabled: false }); e.translate(0, 0, -L); e.rotateY(s > 0 ? -Math.PI / 2 : Math.PI / 2); g.push(e); }
  return g;
}
export class Batch {
  m = new Map<string, THREE.BufferGeometry[]>();
  add(geo: THREE.BufferGeometry | THREE.BufferGeometry[], key: string, mat: THREE.Matrix4, tint = '#ffffff', uvm = 1.4, keepUv = false) {
    for (const g of Array.isArray(geo) ? geo : [geo]) { const p = prep(g, tint, uvm, mat, keepUv), ch = Math.floor(V().setFromMatrixPosition(mat).z / 22), k = `${key}|${ch}`; if (!this.m.has(k)) this.m.set(k, []); this.m.get(k)!.push(p); }
  }
  build(s: THREE.Object3D) { for (const [k, g] of this.m) { const me = new THREE.Mesh(mergeGeometries(g), getMat(k.split('|')[0])); me.castShadow = me.receiveShadow = true; me.matrixAutoUpdate = false; s.add(me); } }
}

// ───────────────────────── 지형
export const laneX = (z: number) => 2.2 * Math.sin(z * 0.055) + (z > 85 ? 12 * Math.sin((z - 85) * 0.032) * smooth(85, 115, z) * (1 - smooth(300, 335, z)) : 0);
export const roadY = (z: number) => 2.4 * smooth(-10, 44, z) + 0.12 * Math.sin(z * 0.3) * (1 - smooth(325, 335, z)) + 3 * smooth(128, 165, z) - 3 * smooth(172, 200, z) + 11 * smooth(255, 330, z);
export const slopeAt = (z: number) => Math.atan((laneX(z + 0.1) - laneX(z - 0.1)) / 0.2);
/** 터널 너머의 구역들 */
export const TUN = { z0: 55.5, z1: 85.5 }, LAKE = { x: laneX(220) + 26, z: 220, rx: 17, rz: 24, y: roadY(220) - 0.9 }, END = 361;
const span = (z: number, a: number, b: number, k = 9) => smooth(a - k, a, z) * (1 - smooth(b, b + k, z));
/** 길 가운데에서 갈 수 있는 거리. side +1은 +X쪽 */
export const edge = (side: number, z: number) => z < TUN.z1 ? 2.6 : lerp(2.6, 7, smooth(TUN.z1, 89, z)) + (side > 0 ? 13 * span(z, 106, 130) + 38 * span(z, 194, 246, 10) : 20 * span(z, 148, 174) + 3 * span(z, 106, 126)) + 8 * span(z, 334, 380);
const STAIR = { x0: 4.7, x1: 9.5, z0: 9.05, z1: 10.95, n: 16, y: roadY(10), rise: 2.4 }, TER = { x0: 9.5, x1: 19.4, z0: 3.6, z1: 16.4, y: roadY(10) + 2.4 };
export const LAMP = { x: 15.2, z: 10.2 };
const GX = 60, GZ0 = -58, GZ1 = 392;
function rawY(x: number, z: number) {
  if (x > TER.x0 - 0.3 && x < TER.x1 + 0.2 && z > TER.z0 - 0.3 && z < TER.z1 + 0.3) return TER.y - 0.03 + noise2(x, z) * 0.03;
  const d = Math.abs(x - laneX(z)), y = roadY(z), nearStair = Math.abs(z - 10) < 2.4 && x > 0, side = x > laneX(z) ? 1 : -1, open = smooth(292, 326, z), hill = Math.max(0, d - (z > 34 ? lerp(8, edge(side, z) - 0.8, smooth(86, 92, z)) : 16));
  let h = y + (nearStair ? 0 : 0.17 * smooth(2.5, 3.2, d) - 0.05 * smooth(3.3, 4.6, d)) + smooth(2.6, 4, d) * noise2(x * 0.6, z * 0.6) * 0.14 + (d < 2.6 ? noise2(x * 1.3, z * 0.4) * 0.05 : 0);
  const hh = hill ** 1.25 * 0.42 * (0.75 + 0.5 * noise2(x * 0.12, z * 0.12)); h += (z > 88 ? 15 * (1 - Math.exp(-hh / 15)) : hh) * (1 - open) - hill ** 1.15 * 0.5 * open; if (z < -34) h += (-34 - z) ** 1.2 * 0.3; if (z > 54) h += 8.5 * smooth(55.5, 61, z) * (1 - smooth(79, 85.5, z)) * smooth(3.1, 6.5, d);
  if (z > END) h -= (z - END) ** 1.2 * 0.5;
  if (z > 130 && z < 190 && side < 0) h += 2.2 * smooth(9, 19, d) * span(z, 148, 174); // 서낭당으로 오르는 비탈
  if (z > 185 && z < 256) { const dx = x - LAKE.x, dz = z - LAKE.z, e = Math.hypot(dx / LAKE.rx, dz / LAKE.rz); h = lerp(LAKE.y, h, smooth(1, 1.22, e)); h += 0.8 * (1 - smooth(2.6, 5.2, Math.hypot(dx, dz))); }
  if (nearStair && x > STAIR.x0 - 0.5 && x < STAIR.x1) h = y - 0.25; return h;
}
const NX = GX * 2 + 1, NZ = GZ1 - GZ0 + 1, H = new Float32Array(NX * NZ); for (let k = 0; k < NZ; k++) for (let i = 0; i < NX; i++) H[k * NX + i] = rawY(i - GX, k + GZ0);
export function terrain(x: number, z: number) { // 화면의 삼각형과 똑같은 높이
  const fx = clamp(x + GX, 0, NX - 1.001), fz = clamp(z - GZ0, 0, NZ - 1.001), i = Math.floor(fx), k = Math.floor(fz), u = fx - i, w = fz - k, a = H[k * NX + i], b = H[k * NX + i + 1], c = H[(k + 1) * NX + i], d = H[(k + 1) * NX + i + 1];
  return u + w < 1 ? a + (b - a) * u + (c - a) * w : d + (c - d) * (1 - u) + (b - d) * (1 - w);
}
export function ground(x: number, z: number) {
  if (z > STAIR.z0 && z < STAIR.z1 && x > STAIR.x0 && x < STAIR.x1) return STAIR.y + 0.04 + Math.ceil(((x - STAIR.x0) / (STAIR.x1 - STAIR.x0)) * STAIR.n) * (STAIR.rise / STAIR.n);
  if (x >= STAIR.x1 - 0.01 && x < TER.x1 && z > TER.z0 && z < TER.z1) return Math.max(terrain(x, z), TER.y - 0.03);
  return terrain(x, z);
}
/** 몸통 높이용: 계단을 경사로로 본다 */
export function groundSmooth(x: number, z: number) { if (z > STAIR.z0 && z < STAIR.z1 && x > STAIR.x0 - 0.15 && x < STAIR.x1) return Math.max(terrain(x, z), STAIR.y + 0.04 + clamp((x - STAIR.x0 + 0.15) / (STAIR.x1 - STAIR.x0)) * STAIR.rise); return ground(x, z); }
export const onIce = (x: number, z: number) => Math.hypot((x - LAKE.x) / LAKE.rx, (z - LAKE.z) / LAKE.rz) < 1.01 && Math.hypot(x - LAKE.x, z - LAKE.z) > 4.6;
export const inTunnel = (z: number) => z > TUN.z0 && z < TUN.z1;
export const isSnow = (x: number, z: number) => !inTunnel(z) && !onIce(x, z) && !(z > STAIR.z0 && z < STAIR.z1 && x > STAIR.x0 && x < STAIR.x1);

// ───────────────────────── 충돌
export interface Col { x: number; z: number; hw: number; hd: number; c: number; s: number; y0: number; y1: number; on: boolean; cam: boolean }
export const cols: Col[] = [];
export function addCol(x: number, z: number, hw: number, hd: number, ry = 0, y0 = -9, y1 = 99, cam = true) { const c: Col = { x, z, hw, hd, c: Math.cos(ry), s: Math.sin(ry), y0, y1, on: true, cam }; cols.push(c); return c; }
/** 원을 상자 밖으로 민다 */
export function push(p: { x: number; z: number }, r: number, skip?: Col) {
  let hit = 0;
  for (let it = 0; it < 2; it++) for (const c of cols) {
    if (!c.on || c === skip) continue; const dx = p.x - c.x, dz = p.z - c.z; if (Math.abs(dx) + Math.abs(dz) > c.hw + c.hd + r + 1) continue;
    const lx = dx * c.c - dz * c.s, lz = dx * c.s + dz * c.c, qx = clamp(lx, -c.hw, c.hw), qz = clamp(lz, -c.hd, c.hd); let ex = lx - qx, ez = lz - qz; const l = Math.hypot(ex, ez); let nx: number, nz: number, pen: number;
    if (l > 1e-5) { if (l >= r) continue; nx = ex / l; nz = ez / l; pen = r - l; } else { const ax = c.hw - Math.abs(lx), az = c.hd - Math.abs(lz); if (ax < az) { nx = Math.sign(lx) || 1; nz = 0; pen = ax + r; } else { nx = 0; nz = Math.sign(lz) || 1; pen = az + r; } }
    p.x += (nx * c.c + nz * c.s) * pen; p.z += (-nx * c.s + nz * c.c) * pen; hit = Math.max(hit, pen);
  }
  if (p.z > TUN.z0 - 0.5) { // 터널 너머는 구역 경계로 막는다
    const x0 = laneX(p.z), d = p.x - x0, sd = d > 0 ? 1 : -1, over = Math.abs(d) - (edge(sd, p.z) - r); if (over > 0) { p.x -= sd * over; hit = Math.max(hit, over); }
    if (p.z > END - r) { hit = Math.max(hit, p.z - END + r); p.z = END - r; }
  }
  return hit;
}
/** 카메라가 벽 앞에서 멈추는 비율 0..1 */
export function camHit(a: THREE.Vector3, b: THREE.Vector3, r: number, skip?: Col) {
  const n = 28; for (let i = 3; i <= n; i++) {
    const t = i / n, x = lerp(a.x, b.x, t), y = lerp(a.y, b.y, t), z = lerp(a.z, b.z, t); if (y < ground(x, z) + 0.18 || (inTunnel(z) && (Math.abs(x - laneX(z)) > 2.55 || y > roadY(z) + 3.9))) return (i - 1) / n;
    for (const c of cols) { if (!c.cam || c === skip || y < c.y0 || y > c.y1 + 0.1) continue; const dx = x - c.x, dz = z - c.z; if (Math.abs(dx * c.c - dz * c.s) < c.hw + r && Math.abs(dx * c.s + dz * c.c) < c.hd + r) return (i - 1) / n; }
  } return 1;
}

// ───────────────────────── 불빛
export interface Light { pos: THREE.Vector3; color: string; power: number; range: number; on: number; want: number; delay: number; flicker: number; glow?: THREE.Sprite; size: number; onLit?: () => void; k: number; grp: number }
export interface Lamp { i: number; x: number; z: number; ry: number; lit: boolean; group: THREE.Group; door: THREE.Group; swing: THREE.Group; flame: THREE.Mesh; light: Light; stand: THREE.Vector3; front: THREE.Vector3; latch: THREE.Object3D; pulse: THREE.MeshLambertMaterial; from: THREE.Vector3; at: THREE.Vector3 }
let glowTex: THREE.Texture;
export function getGlow() { return (glowTex ??= tex(64, 1, (g, _r, s) => { const a = g.createRadialGradient(s / 2, s / 2, 1, s / 2, s / 2, s / 2); a.addColorStop(0, 'rgba(255,255,255,1)'); a.addColorStop(0.15, 'rgba(255,255,255,.55)'); a.addColorStop(0.45, 'rgba(255,255,255,.14)'); a.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = a; g.fillRect(0, 0, s, s); })); }

export class World {
  scene = new THREE.Scene(); lights: Light[] = []; pool: THREE.PointLight[] = []; sun: THREE.DirectionalLight; hemi: THREE.HemisphereLight; smokes: { pos: THREE.Vector3; on: () => boolean; t: number }[] = [];
  lamps: Lamp[] = []; trails: [number, number][][] = []; grp = 0; vends: THREE.Vector3[] = []; snowmen: { g: THREE.Group; i: number }[] = [];
  gate!: { bar: THREE.Group; col: Col; open: number; want: number }; snowman!: THREE.Group; receiver!: THREE.Object3D; time = 0; private base = 1.75;
  private flakes!: THREE.Points; private fu = { uT: { value: 0 }, uC: { value: V() }, uW: { value: 0 }, uPx: { value: 1 }, uO: { value: 1 } };
  constructor() {
    const s = this.scene; s.background = new THREE.Color('#77787b'); s.fog = new THREE.FogExp2('#77787b', 0.025);
    s.add((this.hemi = new THREE.HemisphereLight('#d8dade', '#6f7074', 1.75))); this.sun = new THREE.DirectionalLight('#e6e6ea', 0.75); this.sun.castShadow = true; this.sun.shadow.mapSize.set(1024, 1024); Object.assign(this.sun.shadow.camera, { left: -17, right: 17, top: 17, bottom: -17, near: 1, far: 70 }); this.sun.shadow.bias = -0.0015; this.sun.shadow.normalBias = 0.03; s.add(this.sun, this.sun.target);
    for (let i = 0; i < 7; i++) { const p = new THREE.PointLight('#ffffff', 0, 12, 1.6); this.pool.push(p); s.add(p); }
    this.buildSky(); this.buildGround(); this.buildLamp(LAMP.x, LAMP.z, -Math.PI / 2, V(LAMP.x + 1.6, 2.7, LAMP.z + 2.3), V(4, -0.7, LAMP.z - 7)); this.buildVillage(); this.buildSnow();
  }
  light(pos: THREE.Vector3, color: string, power: number, range: number, on: boolean, size = 1.6, delay = 0, flicker = 0) {
    const g = new THREE.Sprite(new THREE.SpriteMaterial({ map: getGlow(), color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: true })); g.scale.setScalar(size); g.position.copy(pos); this.scene.add(g);
    const l: Light = { pos, color, power, range, on: on ? 1 : 0, want: on ? 1 : 0, delay, flicker, glow: g, size, k: on ? 1 : 0, grp: this.grp }; this.lights.push(l); return l;
  }
  private buildSky() {
    const m = new THREE.Mesh(new THREE.SphereGeometry(78, 24, 12), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false, uniforms: {}, vertexShader: 'varying vec3 p; void main(){p=normalize(position); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      // 멀리 겹친 산 능선
      fragmentShader: `varying vec3 p; float h(float n){return fract(sin(n)*43758.5);} float n1(float x){float i=floor(x),f=x-i;return mix(h(i),h(i+1.),f);}
      void main(){ vec3 q=normalize(p); float a=atan(q.x,q.z)*6.; vec3 lo=vec3(.184,.188,.198), hi=vec3(.25,.252,.262); vec3 c=mix(lo,hi,smoothstep(0.,.7,q.y));
      float r1=.13+.12*n1(a)+.03*n1(a*4.), r2=.07+.09*n1(a*1.6+9.)+.02*n1(a*6.); if(q.y<r1)c=mix(lo,vec3(.165,.169,.179),smoothstep(0.,.16,q.y)); if(q.y<r2)c=mix(lo,vec3(.135,.139,.149),smoothstep(0.,.12,q.y)); gl_FragColor=vec4(c,1.);}` }));
    m.renderOrder = -5; m.name = 'sky'; this.scene.add(m);
  }
  private buildGround() {
    const pos: number[] = [], c: number[] = [], uv: number[] = [], v = (i: number, k: number) => {
      const x = i - GX, z = k + GZ0, d = Math.abs(x - laneX(z)), t = d < 2.7 && z > -38 && z < 332 ? 1 - smooth(1.9, 2.7, d) : 0, rut = t * (1 - smooth(0.25, 0.6, Math.abs(d - 0.75))), n = noise2(x * 0.7, z * 0.7);
      pos.push(x, H[k * NX + i], z); uv.push(x / 2, z / 2); const b = lerp(0.97, 0.8, t * 0.6 + rut * 0.2) * lerp(0.92, 1.04, n); c.push(b * lerp(0.96, 0.98, t), b * 0.98, b * lerp(1.04, 1, t));
    };
    const soft = getTex('snow').clone(); soft.magFilter = THREE.LinearFilter; soft.needsUpdate = true; const gm = jitter(new THREE.MeshLambertMaterial({ map: soft, vertexColors: true }));
    const flush = () => {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.computeVertexNormals();
    { const nn: number[] = [], e = 0.8; for (let i = 0; i < pos.length; i += 3) { const x = pos[i], z = pos[i + 2], n = V(terrain(x - e, z) - terrain(x + e, z), e * 2, terrain(x, z - e) - terrain(x, z + e)).normalize(); nn.push(n.x, n.y, n.z); } g.setAttribute('normal', new THREE.Float32BufferAttribute(nn, 3)); }
    const m = new THREE.Mesh(g, gm); m.receiveShadow = true; m.matrixAutoUpdate = false; this.scene.add(m); pos.length = c.length = uv.length = 0; };
    for (let k = 0; k < NZ - 1; k++) { for (let i = 0; i < NX - 1; i++) { v(i, k); v(i, k + 1); v(i + 1, k); v(i + 1, k); v(i, k + 1); v(i + 1, k + 1); } if (k % 30 === 29 || k === NZ - 2) flush(); } this.buildRoad();
  }
  /** 바퀴에 닦여 아스팔트가 비치는 눈길 */
  private buildRoad() {
    const cv = document.createElement('canvas'); cv.width = 64; cv.height = 256; const g = cv.getContext('2d')!, im = g.createImageData(64, 256);
    for (let y = 0; y < 256; y++) for (let x = 0; x < 64; x++) {
      const u = (x + 0.5) / 32 - 1, yy = y / 256, wrap = (f: number, k: number) => lerp(noise2(x * f, yy * k), noise2(x * f, yy * k - k), smooth(0.8, 1, yy)), str = wrap(0.45, 5), fine = wrap(1.7, 22);
      const wheel = Math.exp(-(((Math.abs(Math.abs(u) - 0.4) - 0.0) / 0.17) ** 2)), mid = Math.exp(-((u / 0.2) ** 2)) * 0.32, a = clamp((wheel + mid) * (0.75 + str * 0.6) + (fine - 0.5) * 0.4 + 0.12) * (1 - smooth(0.7, 1, Math.abs(u) + (str - 0.5) * 0.25)), v = 52 + fine * 26 + (1 - wheel) * 30;
      im.data.set([v, v, v + 2, a * 235], (y * 64 + x) * 4);
    }
    g.putImageData(im, 0, 0); const t = new THREE.CanvasTexture(cv); t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    const pos: number[] = [], uv: number[] = [], nor: number[] = [], al: number[] = [], idx: number[] = [], N = 10, z0 = -48, z1 = 340; let row = 0;
    for (let z = z0; z <= z1; z += 0.5, row++) for (let i = 0; i <= N; i++) { const x = laneX(z) + (i / N - 0.5) * 5.6; pos.push(x, terrain(x, z) + 0.018, z); uv.push(i / N, z / 9); nor.push(0, 1, 0); al.push(1, 1, 1, 1 - smooth(322, 338, z)); if (row && i < N) { const a = row * (N + 1) + i, b = a - N - 1; idx.push(b, a, b + 1, b + 1, a, a + 1); } }
    const ge = new THREE.BufferGeometry(); ge.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); ge.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); ge.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); ge.setAttribute('color', new THREE.Float32BufferAttribute(al, 4)); ge.setIndex(idx);
    const m = new THREE.Mesh(ge, new THREE.MeshLambertMaterial({ map: t, vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })); m.receiveShadow = true; m.renderOrder = -2; this.scene.add(m);
  }
  private buildVillage() {
    const B = new Batch(), r = rng(42), S = this.scene, M = (x: number, y: number, z: number, ry = 0, sc = 1) => new THREE.Matrix4().compose(V(x, y, z), new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), ry), V(sc, sc, sc)), SN = '#f1f1f2';
    const slopeRy = slopeAt;

    // ── 집. 로컬 +Z가 골목 쪽 정면
    const house = (side: number, z: number, w: number, d: number, h: number, wall: string, tint: string, lit: number, opt: { shop?: boolean; chimney?: boolean; back?: number } = {}) => {
      const ry = slopeRy(z) - (side * Math.PI) / 2, off = 3.9 + (opt.back ?? 0) + d / 2, x = laneX(z) + side * off, y = Math.min(roadY(z - w / 2), roadY(z + w / 2)) + 0.05, m = M(x, y, z, ry), L = (lx: number, ly: number, lz: number) => V(lx, ly, lz).applyMatrix4(m);
      const rise = d * 0.27, roofT = ['#8a8b8f', '#8a4a3c', '#5a7063', '#77787c'][(r() * 4) | 0];
      B.add(box(w + 0.16, 0.8, d + 0.16, 0, -0.1, 0), 'concrete', m, '#8c90a0'); B.add(box(w, h, d, 0, 0.3 + h / 2, 0), wall, m, tint, 2.2);
      const tri = new THREE.ExtrudeGeometry(new THREE.Shape([new THREE.Vector2(-d / 2, 0), new THREE.Vector2(d / 2, 0), new THREE.Vector2(0, rise)]), { depth: w - 0.02, bevelEnabled: false }).translate(0, 0, -w / 2 + 0.01).rotateY(Math.PI / 2).translate(0, 0.3 + h, 0); B.add(tri, wall, m, tint, 2.2);
      const top = 0.3 + h, up = new THREE.Matrix4().makeTranslation(0, top, 0).premultiply(m); B.add(roofGeo(w, d, rise, 0.08, 0.5), 'slate', up, roofT); B.add(roofGeo(w - 0.05, d, rise, 0.2, 0.46, 0.08), 'snow', up, SN);
      const ey = top - 0.5 * 0.54, ez = d / 2 + 0.49; for (let i = 0; i < w * 2.2; i++) if (r() < 0.6) { const l = 0.1 + r() * 0.32; B.add(new THREE.ConeGeometry(0.025, l, 4).rotateX(Math.PI).translate(-w / 2 + (i / (w * 2.2)) * w, ey - l / 2 + 0.03, ez), 'snow', m, '#a9c4f0'); }
      // 문과 처마 밑
      const dx = (r() < 0.5 ? -1 : 1) * w * 0.27; B.add(box(1.12, 2.08, 0.08, dx, 1.36, d / 2 + 0.02), 'wood', m, '#6d5a50'); const dg = new THREE.PlaneGeometry(0.92, 1.95).translate(dx, 1.32, d / 2 + 0.07); B.add(dg, 'door', m, ['#ffffff', '#d99a80', '#9db0d8'][(r() * 3) | 0], 1, true);
      B.add(box(1.5, 0.22, 0.7, dx, 0.12, d / 2 + 0.38), 'concrete', m, '#9a9ca8'); B.add(box(1.3, 0.05, 0.4, dx, 0.25, d / 2 + 0.3), 'snow', m, SN); B.add(box(1.5, 0.07, 0.75, dx, 2.52, d / 2 + 0.36), 'slate', m, roofT); B.add(box(1.46, 0.1, 0.72, dx, 2.6, d / 2 + 0.36), 'snow', m, SN);
      // 창문
      const wins: THREE.BufferGeometry[] = [], win = (x: number, y: number, ww: number, wh: number, back = false) => { const zz = (d / 2 + 0.045) * (back ? -1 : 1), pz = zz + 0.03 * Math.sign(zz); const p = new THREE.PlaneGeometry(ww, wh); if (back) p.rotateY(Math.PI); wins.push(p.translate(x, y, pz)); B.add(box(ww + 0.16, wh + 0.16, 0.06, x, y, zz * 0.995 - Math.sign(zz) * 0.02), 'wood', m, '#54464a'); B.add(box(ww + 0.24, 0.07, 0.16, x, y - wh / 2 - 0.08, zz + 0.05 * Math.sign(zz)), 'snow', m, SN); };
      if (opt.shop) { win(-dx * 0.72, 1.5, 2.3, 1.35); B.add(new THREE.BoxGeometry(3.1, 0.05, 1.1).rotateX(0.32).translate(-dx * 0.72, 2.55, d / 2 + 0.52), 'stripe', m, '#ffffff', 0.62); B.add(new THREE.BoxGeometry(3.05, 0.08, 1.05).rotateX(0.32).translate(-dx * 0.72, 2.61, d / 2 + 0.52), 'snow', m, SN); } else { win(-dx * 0.55 + 0.1, 1.68, 1.25, 1.0); if (w > 6) win(-dx * 1.35, 1.68, 0.8, 0.8); }
      win(0, 1.7, 1.2, 0.9, true);
      const wm = jitter(new THREE.MeshBasicMaterial({ map: getTex('pane'), color: '#23262b' })), wg = mergeGeometries(wins); wg.applyMatrix4(m); S.add(new THREE.Mesh(wg, wm));
      if (lit >= 0) { const lt = this.light(L(opt.shop ? -dx * 0.72 : -dx * 0.55, 1.55, d / 2 + 0.75), '#ffab58', 5.5, 7.5, false, 3.2, lit); lt.onLit = () => {}; (lt as any).win = wm; }
      // 연통, 실외기, 가스통
      const cx = w / 2 + 0.18, cz = -d * 0.15; B.add(cyl(0.09, 0.09, 2.1, 6, cx, top + 0.1, cz), 'metal', m, '#7c7f8c'); B.add(cyl(0.15, 0.13, 0.12, 6, cx, top + 1.2, cz), 'metal', m, '#666a78'); if (opt.chimney) this.smokes.push({ pos: L(cx, top + 1.35, cz), on: () => true, t: r() * 2 }); else if (lit >= 0) { const li = this.lights[this.lights.length - 1]; this.smokes.push({ pos: L(cx, top + 1.35, cz), on: () => li.on > 0.5, t: r() * 2 }); }
      if (r() < 0.75) { const gx = -w / 2 + 0.55; B.add(box(0.8, 0.6, 0.32, gx, 0.62, d / 2 + 0.3), 'metal', m, '#c9ccd4'); B.add(cyl(0.21, 0.21, 0.02, 8).rotateX(Math.PI / 2).translate(gx - 0.1, 0.62, d / 2 + 0.47), 'metal', m, '#4a4e5c'); B.add(box(0.84, 0.09, 0.36, gx, 0.96, d / 2 + 0.3), 'snow', m, SN); }
      addCol(x, z, w / 2 + 0.08, d / 2 + 0.08, ry, y - 1, y + top + 0.2);
      return { m, L, d, w, ry, x, z, y, dx };
    };
    house(-1, -25, 7, 5.5, 2.6, 'plaster', '#b9b7b0', 9); house(-1, -15.5, 6.4, 5.2, 2.5, 'wood', '#8f5a4c', 7, { back: 0.5 }); const shop = house(-1, -5.6, 7.4, 5.6, 2.8, 'plaster', '#6f8a76', 4.6, { shop: true }); house(-1, 13.5, 7, 5.6, 2.6, 'plaster', '#a35f4c', 1.6); house(-1, 23.5, 6.6, 5.2, 2.6, 'wood', '#7d8a80', 3.2);
    house(1, -22.5, 7.2, 5.4, 2.7, 'wood', '#8c8480', 8.2); house(1, -12.5, 6.6, 5.4, 2.6, 'plaster', '#a9604e', 6, { chimney: true }); house(1, -2, 7, 5.2, 2.6, 'plaster', '#c2bfb4', 0.8, { back: 0.3 }); house(1, 22, 6.8, 5.4, 2.7, 'plaster', '#7f9684', 2.4);

    // ── 돌담
    const wall = (x0: number, z0: number, x1: number, z1: number, h: number, y0: number, y1: number, tint = '#c4c8d6') => { const l = Math.hypot(x1 - x0, z1 - z0), ry = Math.atan2(-(z1 - z0), x1 - x0), n = Math.max(1, Math.round(l / 1.6)); for (let i = 0; i < n; i++) { const t = (i + 0.5) / n, hh = h * (0.94 + r() * 0.12), m = M(lerp(x0, x1, t), lerp(y0, y1, t), lerp(z0, z1, t), ry); B.add(box(l / n + 0.02, hh + 0.5, 0.36, 0, hh / 2 - 0.25, 0), 'stone', m, tint, 1.5); B.add(box(l / n + 0.03, 0.14, 0.44, 0, hh + 0.05, 0), 'snow', m, SN); } addCol((x0 + x1) / 2, (z0 + z1) / 2, l / 2, 0.2, ry, Math.min(y0, y1) - 1, Math.max(y0, y1) + h, h > 1); };
    const lw = (side: number, za: number, zb: number, h = 1.1, off = 4.15) => { const n = Math.max(1, Math.round((zb - za) / 4)); for (let i = 0; i < n; i++) { const a = lerp(za, zb, i / n), b = lerp(za, zb, (i + 1) / n); wall(laneX(a) + side * off, a, laneX(b) + side * off, b, h, roadY(a), roadY(b)); } };
    lw(-1, -36, -28.4); lw(-1, -21.6, -18.6); lw(-1, -12.4, -9.2); lw(-1, -2, -0.2); lw(-1, 6.6, 10.1); lw(-1, 16.9, 20.3); lw(-1, 26.7, 34); lw(1, -36, -26); lw(1, -19, -15.7); lw(1, -9.3, -5.4); lw(1, 1.4, 8.7); lw(1, 11.3, 18.7); lw(1, 25.3, 34);
    lw(-1, 34, 56, 0.6, 3.9); lw(1, 34, 56, 0.6, 3.9);
    // 빈 마당
    const yx = laneX(3) - 4.1; wall(yx - 5.5, -2, yx - 5.5, 7.4, 1.5, roadY(0), roadY(6)); wall(yx - 5.5, 7.4, yx, 6.7, 1.3, roadY(7), roadY(7));
    // 계단과 축대
    const ry2 = STAIR.y + 0.04, run = (STAIR.x1 - STAIR.x0) / STAIR.n, rs = STAIR.rise / STAIR.n; for (let i = 0; i < STAIR.n; i++) { const m = M(STAIR.x0 + run * (i + 0.5), ry2, 10); B.add(box(run + 0.03, rs * (i + 1) + 0.6, 1.9, 0, (rs * (i + 1) - 0.6) / 2, 0), 'concrete', m, i % 2 ? '#a3a6b2' : '#b0b3be'); B.add(box(run * 0.45, 0.03, 1.9, run * 0.26, rs * (i + 1) - 0.005, 0), 'snow', m, SN); for (const e of [-0.78, 0.78]) B.add(box(run, 0.06, 0.3 + r() * 0.12, 0, rs * (i + 1) + 0.01, e), 'snow', m, SN); }
    for (const zz of [8.85, 11.15]) { const m = M(STAIR.x0, 0, zz), n = 8; for (let i = 0; i < n; i++) { const xx = ((i + 0.5) / n) * 4.8, yy = ry2 + ((i + 1) / n) * 2.4; B.add(box(0.62, yy + 0.35 - (ry2 - 1), 0.3, xx, (yy + 0.35 + ry2 - 1) / 2, 0), 'stone', m, '#c4c8d6', 1.5); B.add(box(0.64, 0.1, 0.36, xx, yy + 0.39, 0), 'snow', m, SN); } addCol(STAIR.x0 + 2.4, zz, 2.4, 0.16, 0, ry2 - 1, ry2 + 1.6, false); }
    // 손잡이
    for (let i = 0; i < 4; i++) B.add(cyl(0.025, 0.025, 1, 5, 0.3 + i * 1.4, ry2 + 0.75 + (0.3 + i * 1.4) * 0.5, 11.12), 'metal', M(STAIR.x0, 0, 0), '#6a7388'); B.add(cyl(0.028, 0.028, 5.1, 5).rotateZ(-Math.PI / 2 + 0.463).translate(STAIR.x0 + 2.4, ry2 + 2.5, 11.12), 'metal', M(0, 0, 0), '#7c869c');
    const rt = (x0: number, z0: number, x1: number, z1: number) => { const l = Math.hypot(x1 - x0, z1 - z0), ry = Math.atan2(-(z1 - z0), x1 - x0), m = M((x0 + x1) / 2, TER.y, (z0 + z1) / 2, ry); B.add(box(l + 0.4, 4.4, 0.45, 0, -1.6, 0), 'stone', m, '#a9aec0', 1.7); B.add(box(l + 0.42, 0.14, 0.52, 0, 0.64, 0), 'snow', m, SN); addCol((x0 + x1) / 2, (z0 + z1) / 2, l / 2 + 0.1, 0.26, ry, -9, TER.y + 0.7, false); };
    rt(9.4, 3.5, 9.4, 8.8); rt(9.4, 11.2, 9.4, 16.5); rt(9.4, 3.5, 19.6, 3.5); rt(9.4, 16.5, 19.6, 16.5); addCol(19.8, 10, 0.5, 7, 0, -9, 99, false);

    // ── 전봇대, 가로등, 전선
    const poles: [number, number, boolean][] = [[-29, 1, false], [-18, -1, true], [-7.6, 1, false], [5.2, -1, false], [17.6, 1, false], [29, -1, false], [41, 1, false]], tops: THREE.Vector3[] = [];
    poles.forEach(([z, s, on], i) => {
      const x = laneX(z) + s * 3.25, y = roadY(z), m = M(x, y, z, s > 0 ? Math.PI : 0); B.add(cyl(0.1, 0.15, 6.6, 7, 0, 3.2, 0), 'concrete', m, '#8f94a4'); B.add(box(0.1, 0.1, 1.5, 0, 6.1, 0), 'wood', m, '#5a4c4c'); B.add(box(0.12, 0.08, 1.52, 0, 6.18, 0), 'snow', m, SN); for (const e of [-0.6, 0, 0.6]) B.add(cyl(0.04, 0.05, 0.14, 5, 0, 6.26, e), 'metal', m, '#dfe3ee');
      B.add(cyl(0.03, 0.03, 1.1, 5).rotateZ(Math.PI / 2).translate(0.55, 4.72, 0), 'metal', m, '#7a8093'); B.add(cyl(0.07, 0.2, 0.16, 7, 1.05, 4.62, 0), 'metal', m, '#66707f'); if (i % 2 === 0) { B.add(cyl(0.2, 0.2, 0.55, 8, 0.3, 5.3, 0), 'metal', m, '#8a90a0'); B.add(cyl(0.21, 0.21, 0.07, 8, 0.3, 5.6, 0), 'snow', m, SN); }
      const p = V(1.05, 4.48, 0).applyMatrix4(m); this.light(p, '#ff9a42', 26, 13, on, 2.7, on ? 0 : [9.6, 0, 6.6, 0.4, 2, 3.8, 5][i], i === 1 ? 0.05 : 0); addCol(x, z, 0.15, 0.15, 0, y - 1, y + 6, false); tops.push(V(x, y + 6.3, z));
    });
    const wp: number[] = [], wire = (a: THREE.Vector3, b: THREE.Vector3, sag = 0.5) => { const n = 10; for (let i = 0; i < n; i++) for (const t of [i / n, (i + 1) / n]) { const q = a.clone().lerp(b, t); wp.push(q.x, q.y - Math.sin(Math.PI * t) * sag, q.z); } };
    for (let i = 0; i < tops.length - 1; i++) for (const e of [-0.6, 0, 0.6]) wire(tops[i].clone().add(V(0, 0, e)), tops[i + 1].clone().add(V(0, 0, e)), 0.55 + e * 0.1);
    { const m = M(12.2, TER.y, 14.9); B.add(cyl(0.08, 0.12, 5, 6, 0, 2.4, 0), 'wood', m, '#8a7468'); addCol(12.2, 14.9, 0.14, 0.14, 0, -9, 99, false); wire(tops[4], V(12.2, TER.y + 4.8, 14.9), 0.4); wire(V(12.2, TER.y + 4.8, 14.9), V(LAMP.x, TER.y + 2.1, LAMP.z), 0.25); }
    const wg = new THREE.BufferGeometry(); wg.setAttribute('position', new THREE.Float32BufferAttribute(wp, 3)); const wireMat = new THREE.LineBasicMaterial({ color: '#0c0c0e' }); S.add(new THREE.LineSegments(wg, wireMat));

    // ── 자판기
    { const m = shop.m.clone().multiply(new THREE.Matrix4().makeTranslation(shop.w / 2 - 0.55, 0.05, shop.d / 2 + 0.52)); B.add(box(0.95, 1.8, 0.72, 0, 1, 0), 'metal', m, '#c5524a'); B.add(box(0.97, 0.12, 0.74, 0, 1.96, 0), 'snow', m, SN); B.add(box(0.6, 0.2, 0.03, 0, 0.42, 0.365), 'metal', m, '#262a38');
      const f = new THREE.PlaneGeometry(0.8, 0.95).translate(0, 1.3, 0.37); f.applyMatrix4(m); S.add(new THREE.Mesh(f, jitter(new THREE.MeshBasicMaterial({ map: getTex('vend'), color: '#cfe4ff' })))); const p = V(0, 1.25, 0.75).applyMatrix4(m); this.light(p, '#bcd8ff', 7, 7, true, 2.2, 0, 0.04); const q = V(0, 0, 0).applyMatrix4(m); addCol(q.x, q.z, 0.5, 0.38, shop.ry, -9, q.y + 2); this.vends.push(p); }
    // ── 공중전화
    { const z = 7.9, x = laneX(z) - 3.35, y = roadY(z), m = M(x, y, z, Math.PI / 2 + 0.1); B.add(box(0.95, 0.12, 0.95, 0, 0.06, 0), 'concrete', m); for (const a of [-0.43, 0.43]) for (const b of [-0.43, 0.43]) B.add(box(0.07, 2.2, 0.07, a, 1.2, b), 'metal', m, '#5f8f96'); B.add(box(0.98, 0.14, 0.98, 0, 2.32, 0), 'metal', m, '#5f8f96'); B.add(box(0.96, 0.18, 0.96, 0, 2.46, 0), 'snow', m, SN); B.add(box(0.86, 0.7, 0.04, 0, 0.5, -0.43), 'metal', m, '#5f8f96'); for (const a of [-0.43, 0.43]) B.add(box(0.04, 0.7, 0.86, a, 0.5, 0), 'metal', m, '#5f8f96'); B.add(box(0.36, 0.5, 0.2, 0, 1.4, -0.32), 'metal', m, '#3e4656'); B.add(box(0.2, 0.14, 0.02, 0.04, 1.42, -0.21), 'metal', m, '#c8ccd4');
      const rc = new THREE.Group(); rc.position.copy(V(-0.24, 1.32, -0.24).applyMatrix4(m)); const cord = new THREE.Mesh(prep(cyl(0.008, 0.008, 0.5, 4, 0, -0.25, 0), '#1a1e2a'), getMat('metal')), hs = new THREE.Mesh(prep(box(0.05, 0.2, 0.06, 0, -0.58, 0), '#2a2f3e'), getMat('metal')); rc.add(cord, hs); S.add(rc); this.receiver = rc; this.light(V(0, 2.2, 0).applyMatrix4(m), '#c9f0df', 2.4, 4, true, 0.9, 0, 0.5); addCol(x, z, 0.5, 0.5, 0.1, y - 1, y + 2.5, false); }
    // ── 장독대, 눈사람 마당
    for (let i = 0; i < 7; i++) { const x = yx - 4.4 + (i % 4) * 0.72, z = 5.6 - Math.floor(i / 4) * 0.75, h = 0.45 + r() * 0.35, m = M(x, terrain(x, z), z); B.add(new THREE.LatheGeometry([[0.12, 0], [0.24, h * 0.35], [0.27, h * 0.62], [0.19, h * 0.95], [0.22, h]].map(a => new THREE.Vector2(a[0], a[1])), 9), 'metal', m, '#5a3b34'); B.add(cyl(0.16, 0.25, 0.13, 9, 0, h + 0.06, 0), 'snow', m, SN); addCol(x, z, 0.2, 0.2, 0, -9, 0, false); }
    { const g = new THREE.Group(), add = (geo: THREE.BufferGeometry, k: string, t: string) => { const me = new THREE.Mesh(prep(geo, t), getMat(k)); me.castShadow = me.receiveShadow = true; g.add(me); }; add(new THREE.IcosahedronGeometry(0.42, 1).translate(0, 0.36, 0), 'snow', SN); add(new THREE.IcosahedronGeometry(0.29, 1).translate(0, 0.94, 0), 'snow', SN); add(cyl(0.3, 0.3, 0.1, 9, 0, 0.72, 0), 'wood', '#c4564a'); add(box(0.12, 0.42, 0.06, 0.12, 0.56, 0.32), 'wood', '#c4564a'); for (const s of [-1, 1]) { add(box(0.045, 0.045, 0.03, s * 0.1, 1.0, 0.265), 'metal', '#10131c'); add(cyl(0.015, 0.02, 0.5, 4).rotateZ(s * -1.1).translate(s * 0.6, 0.82, 0), 'bark', '#ffffff'); } add(cyl(0.2, 0.24, 0.16, 8, 0, 1.24, 0), 'metal', '#7a8fae');
      const x = yx - 2.9, z = 2.2; g.position.set(x, terrain(x, z), z); g.rotation.y = 0.9; S.add(g); this.snowman = g; this.snowmen.push({ g, i: 0 }); addCol(x, z, 0.36, 0.36, 0, -9, 0, false); }
    // ── 잡동사니
    const crate = (x: number, z: number, s: number, ry: number, lift = 0) => { const m = M(x, terrain(x, z) + lift, z, ry); B.add(box(s, s * 0.72, s, 0, s * 0.36, 0), 'wood', m, '#c9a27e', 0.7); if (!lift) B.add(box(s * 1.02, 0.09, s * 1.02, 0, s * 0.74, 0), 'snow', m, SN); addCol(x, z, s / 2, s / 2, ry, -9, 0, false); };
    const p1 = shop.L(-shop.w / 2 + 0.6, 0, shop.d / 2 + 0.6); crate(p1.x, p1.z, 0.62, 0.2); crate(p1.x + 0.05, p1.z - 0.72, 0.55, 0.6); crate(laneX(-20) - 3.4, -20.1, 0.6, 0.4);
    { // 눈에 묻힌 자전거
      const z = -10.7, x = laneX(z) - 3.55, m = new THREE.Matrix4().makeRotationZ(-0.22).premultiply(M(x, roadY(z) + 0.1, z, slopeRy(z))); for (const e of [-0.5, 0.5]) { B.add(new THREE.TorusGeometry(0.31, 0.022, 4, 12).rotateY(Math.PI / 2).translate(0, 0.3, e), 'metal', m, '#2e3444'); } const bar = (a: number[], b: number[]) => { const A = V(a[0], a[1], a[2]), C = V(b[0], b[1], b[2]), l = A.distanceTo(C), g = cyl(0.02, 0.02, l, 4); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), C.clone().sub(A).normalize())); const c = A.lerp(C, 0.5); B.add(g.translate(c.x, c.y, c.z), 'metal', m, '#7fa0a8'); }; bar([0, 0.3, -0.5], [0, 0.72, -0.2]); bar([0, 0.72, -0.2], [0, 0.75, 0.35]); bar([0, 0.3, 0.5], [0, 0.95, 0.34]); bar([0, 0.28, 0], [0, 0.75, 0.35]); bar([0, 0.28, 0], [0, 0.85, -0.22]); bar([-0.22, 0.95, 0.32], [0.22, 0.95, 0.32]); B.add(box(0.12, 0.06, 0.24, 0, 0.88, -0.22), 'wood', m, '#4a3230'); B.add(box(0.12, 0.05, 0.22, 0, 0.93, -0.22), 'snow', m, SN); addCol(x, z, 0.2, 0.8, slopeRy(z), -9, 0, false); }
    { // 길모퉁이 반사경
      const z = 12.3, x = laneX(z) + 3.2, m = M(x, roadY(z), z, -2.2); B.add(cyl(0.04, 0.04, 2.6, 6, 0, 1.3, 0), 'metal', m, '#d8793c'); B.add(cyl(0.36, 0.36, 0.05, 12).rotateX(Math.PI / 2).translate(0, 2.6, 0.03), 'metal', m, '#d8793c'); B.add(cyl(0.3, 0.3, 0.06, 12).rotateX(Math.PI / 2).translate(0, 2.6, 0.05), 'metal', m, '#dbe6ff'); addCol(x, z, 0.1, 0.1, 0, -9, 0, false); }
    { // 얼어붙은 빨래
      const z0 = -0.8, m = M(yx - 2.6, roadY(0), z0); for (const e of [-1.7, 1.7]) B.add(cyl(0.035, 0.035, 1.9, 5, e, 0.95, 0), 'metal', m, '#6f7688'); B.add(box(3.4, 0.015, 0.015, 0, 1.82, 0), 'metal', m, '#c0c4d0'); [['#a9546a', 0.5, 0.75], ['#cfc7b4', 0.62, 0.95], ['#5c79a8', 0.34, 0.6]].forEach(([t, w, h], i) => B.add(new THREE.BoxGeometry(w as number, h as number, 0.02).rotateX(0.12 * (i - 1)).translate(-1 + i * 0.95, 1.8 - (h as number) / 2, 0), 'plaster', m, t as string)); }

    // ── 차단기, 터널
    { const z = 33.4, x = laneX(z), y = roadY(z), g = new THREE.Group(); g.position.set(x - 2.7, y + 1, z); const bar = new THREE.Mesh(prep(box(5.5, 0.12, 0.08, 2.75, 0, 0), '#ffffff', 1.1), getMat('stripe')), sn = new THREE.Mesh(prep(box(5.4, 0.05, 0.09, 2.75, 0.08, 0), SN), getMat('snow')); bar.castShadow = true; g.add(bar, sn); S.add(g); const m = M(x, y, z); B.add(box(0.34, 1.25, 0.34, -2.9, 0.55, 0), 'concrete', m, '#c9b25a'); B.add(box(0.2, 1.05, 0.2, 2.8, 0.5, 0), 'concrete', m, '#aeb2be'); this.gate = { bar: g, col: addCol(x, z, 3.6, 0.15, 0, -9, y + 1.1, false), open: 0, want: 0 }; addCol(x - 3.7, z, 0.8, 0.2, 0, -9, y + 1.1, false); addCol(x + 3.7, z, 0.8, 0.2, 0, -9, y + 1.1, false); wall(x - 4.4, z, x - 3, z, 1.1, y, y); wall(x + 3, z, x + 4.4, z, 1.1, y, y); }
    { const z = 55.5, x = laneX(z), y = roadY(z), m = M(x, y, z, Math.PI + slopeRy(z)); const sh = new THREE.Shape([[-6.5, -0.5], [6.5, -0.5], [6.5, 6.4], [-6.5, 6.4]].map(a => new THREE.Vector2(a[0], a[1]))), ho = new THREE.Path(); ho.moveTo(-2.7, -0.5); ho.lineTo(-2.7, 2.4); for (let i = 1; i < 9; i++) ho.lineTo(-2.7 * Math.cos((i / 9) * Math.PI), 2.4 + 2.2 * Math.sin((i / 9) * Math.PI)); ho.lineTo(2.7, 2.4); ho.lineTo(2.7, -0.5); sh.holes.push(ho);
      B.add(new THREE.ExtrudeGeometry(sh, { depth: 0.8, bevelEnabled: false }), 'concrete', m, '#8b90a2', 2.6); B.add(box(13.2, 0.35, 1.1, 0, 6.55, 0.3), 'snow', m, SN); this.light(V(0, 4.1, 0.95).applyMatrix4(m), '#ffb060', 26, 14, false, 3, 6.5); for (const e of [-1, 1]) { const c = V(e * 4.65, 0, 0.4).applyMatrix4(m); addCol(c.x, c.z, 1.85, 0.45, slopeRy(z) + Math.PI, -9, y + 6); } }
    // 마을 아래쪽 끝: 쓰러진 나무와 눈더미
    { const z = -34.6, x = laneX(z), y = roadY(z), m = M(x, y, z, 0.12); B.add(cyl(0.16, 0.3, 9, 7).rotateZ(Math.PI / 2 - 0.05).translate(0, 0.45, 0), 'bark', m); B.add(cyl(0.08, 0.2, 8.4, 5).rotateZ(Math.PI / 2 - 0.05).translate(0, 0.67, 0), 'snow', m, SN); for (let i = 0; i < 7; i++) B.add(cyl(0.02, 0.06, 1.2 + r(), 4).rotateZ((r() - 0.5) * 1.4).rotateY(r() * 6).translate(-3.6 + i * 0.7, 1, 0), 'bark', m); addCol(x, z, 5, 0.4, 0.12, -9, y + 0.8, false); }

    // ── 안개 속 복도식 아파트와 송신탑
    const apt = (x: number, z: number, w: number, fl: number, ry: number, tint: string) => { const y = terrain(x, z) - 2, h = fl * 2.7 + 2, m = M(x, y, z, ry); B.add(box(w, h, 7, 0, h / 2, 0), 'concrete', m, tint, 3); B.add(box(w + 0.3, 0.5, 7.3, 0, h + 0.2, 0), 'snow', m, SN); B.add(box(3, 3, 3.4, w * 0.2, h + 1.6, 0), 'concrete', m, tint, 3); for (let f = 0; f < fl; f++) { const fy = 2 + f * 2.7; for (const e of [-1, 1]) { B.add(box(w, 1.05, 0.5, 0, fy + 0.4, e * 3.7), 'concrete', m, '#c9c9cb', 3); for (let i = 0; i < w / 3 - 1; i++) B.add(box(1.7, 1.25, 0.06, -w / 2 + 2 + i * 3, fy + 1.65, e * 3.52), 'metal', m, r() < 0.2 ? '#54565c' : '#2b2d31'); } } };
    apt(-29, 16, 27, 8, Math.PI / 2 - 0.15, '#b5b3ae'); apt(-31, -14, 21, 9, Math.PI / 2 + 0.2, '#a9a7a4'); apt(30, -17, 24, 7, Math.PI / 2 + 0.1, '#a3685a');
    { const m = M(27, terrain(27, 30) - 0.5, 30); const leg = (a: THREE.Vector3, b: THREE.Vector3, w: number) => { const l = a.distanceTo(b), g = box(w, l, w); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), b.clone().sub(a).normalize())); const c = a.clone().lerp(b, 0.5); B.add(g.translate(c.x, c.y, c.z), 'metal', m, '#3a3b3f'); }; const at = (i: number, k: number) => { const q = lerp(2.6, 0.3, k / 7), c = [[1, 1], [1, -1], [-1, -1], [-1, 1]][i % 4]; return V(c[0] * q, k * 3.1, c[1] * q); }; for (let k = 0; k < 7; k++) for (let i = 0; i < 4; i++) { leg(at(i, k), at(i, k + 1), 0.16); leg(at(i, k), at(i + 1, k + 1), 0.08); leg(at(i, k + 1), at(i + 1, k + 1), 0.08); } this.light(V(27, terrain(27, 30) + 21.8, 30), '#ff4a3a', 0, 1, true, 3.5, 0, 0.6); }

    // ── 나무와 바위: 인스턴싱
    const pine: THREE.BufferGeometry[] = [], psn: THREE.BufferGeometry[] = []; for (let i = 0; i < 4; i++) { const y = 1.2 + i * 1.05, rr = 1.5 - i * 0.33; pine.push(prep(new THREE.ConeGeometry(rr, 2.1, 8).rotateY(i).translate(0, y + 0.8, 0))); psn.push(prep(new THREE.ConeGeometry(rr * 0.62, 1.05, 7).rotateY(i + 0.2).translate(0.08, y + 1.0, 0.05), SN)); }
    const trunk = prep(cyl(0.12, 0.2, 1.6, 6, 0, 0.6, 0)), spots: [number, number, number][] = [];
    for (let i = 0; i < 900 && spots.length < 300; i++) { const z = lerp(-56, 74, r()), side = r() < 0.5 ? -1 : 1, near = z > 35 || z < -36 ? 5.4 : side > 0 && z > 1 && z < 19 ? 19.5 : 12.6, x = laneX(z) + side * (near + r() ** 1.5 * 24); if (z > 53 && Math.abs(x - laneX(z)) < 9.5) continue; if (z < -36 && r() < 0.4) continue; if (spots.every(s => Math.hypot(s[0] - x, s[1] - z) > 1.7)) spots.push([x, z, 0.75 + r() * 0.7]); }
    for (let i = 0; i < 26; i++) { const z = -37 - r() * 14, x = laneX(z) + (r() - 0.5) * 9; spots.push([x, z, 0.8 + r() * 0.6]); }
    const inst = (g: THREE.BufferGeometry, k: string, f: (i: number) => THREE.Matrix4, n: number) => { const me = new THREE.InstancedMesh(g, getMat(k), n); for (let i = 0; i < n; i++) me.setMatrixAt(i, f(i)); me.castShadow = me.receiveShadow = true; me.frustumCulled = false; S.add(me); }, tm = (i: number) => M(spots[i][0], terrain(spots[i][0], spots[i][1]) - 0.15, spots[i][1], i * 1.7, spots[i][2]);
    inst(mergeGeometries(pine), 'pine', tm, spots.length); inst(mergeGeometries(psn), 'snow', tm, spots.length); inst(trunk, 'bark', tm, spots.length);
    // 잎 진 나무
    const bare = (x: number, z: number, sc: number, seed: number) => { const q = rng(seed), base = M(x, ground(x, z) - 0.1, z, seed, sc); const limb = (p: THREE.Vector3, d: THREE.Vector3, l: number, w: number, k: number) => { const e = p.clone().addScaledVector(d, l), g = cyl(w * 0.62, w, l, k > 1 ? 6 : 4, 0, l / 2, 0); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d)); B.add(g.translate(p.x, p.y, p.z), 'bark', base); if (d.y < 0.8 && k < 4) { const h = new THREE.BoxGeometry(w * 1.3, l * 0.9, w * 0.7).translate(0, l / 2, 0); h.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d)); B.add(h.translate(p.x, p.y + w * 0.9, p.z), 'snow', base, SN); } if (k > 0) for (let i = 0; i < (k > 2 ? 3 : 2); i++) limb(e, d.clone().multiplyScalar(0.8).add(V(q() - 0.5, q() * 0.45, q() - 0.5).multiplyScalar(1.5)).normalize(), l * (0.62 + q() * 0.16), w * 0.6, k - 1); }; limb(V(), V(0.08, 1, 0.05).normalize(), 1.7, 0.24, 4); addCol(x, z, 0.24, 0.24, 0, -9, 0, false); };
    bare(17.3, 12.6, 1.5, 5); bare(yx - 4.9, 0.1, 1.0, 12); bare(laneX(45) + 5, 45, 1.2, 8);
    for (let i = 0; i < 26; i++) { const z = lerp(-34, 54, r()), s = r() < 0.5 ? -1 : 1, x = laneX(z) + s * (3.35 + r() * 0.25); if (Math.abs(z - 10) < 2 && s > 0) continue; const k = 0.18 + r() * 0.3; B.add(new THREE.IcosahedronGeometry(k, 0).scale(1.3, 0.75, 1), 'snow', M(x, terrain(x, z), z, r() * 6), SN); }
    // 마루 위 밥상: 두 사람 몫
    { const m = M(12.4, TER.y - 0.02, 6.2, 0.3); B.add(box(2.4, 0.4, 1.7, 0, 0.2, 0), 'wood', m, '#a8846a'); B.add(box(2.42, 0.05, 0.35, 0, 0.42, -0.68), 'snow', m, SN); B.add(box(0.8, 0.05, 0.55, 0, 0.68, 0.05), 'wood', m, '#d09a6c', 0.6); for (const a of [-0.34, 0.34]) for (const b of [-0.2, 0.2]) B.add(box(0.05, 0.26, 0.05, a, 0.54, 0.05 + b), 'wood', m, '#7a5a48'); for (const a of [-0.22, 0.22]) { B.add(cyl(0.08, 0.05, 0.07, 8, a, 0.74, 0.05), 'metal', m, '#e8e2d4'); B.add(box(0.36, 0.05, 0.36, a * 3.8, 0.43, 0.05), 'plaster', m, a > 0 ? '#c4564a' : '#5c79a8'); } addCol(12.4, 6.2, 1.2, 0.85, 0.3, -9, 0, false); this.smokes.push({ pos: V(0.22, 0.8, 0.05).applyMatrix4(m), on: () => true, t: 0, }); this.steam = this.smokes[this.smokes.length - 1]; for (const e of [-1, 1]) for (const f of [-1, 1]) B.add(cyl(0.05, 0.05, 2.3, 5, e * 1.2, 1.15, f * 0.85), 'wood', m, '#7a5f52'); const up = new THREE.Matrix4().makeTranslation(0, 2.3, 0).premultiply(m); B.add(roofGeo(2.6, 1.9, 0.5, 0.06, 0.25), 'slate', up, '#7c8bb0'); B.add(roofGeo(2.55, 1.9, 0.5, 0.16, 0.22, 0.06), 'snow', up, SN); }
    buildBeyond(this, { B, M, house, wall, bare, r, slopeRy, wire: (a, b, sag) => { const q: number[] = [], n = 8; for (let i = 0; i < n; i++) for (const t of [i / n, (i + 1) / n]) { const c = a.clone().lerp(b, t); q.push(c.x, c.y - Math.sin(Math.PI * t) * sag, c.z); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(q, 3)); S.add(new THREE.LineSegments(g, wireMat)); } });
    B.build(S);
  }
  steam!: { pos: THREE.Vector3 };
  /** 정면은 로컬 +Z. from과 at은 켠 뒤 비추는 화면(y는 등불 바닥 기준) */
  buildLamp(x: number, z: number, ry: number, from: THREE.Vector3, at: THREE.Vector3) {
    const i = this.lamps.length, g = new THREE.Group(), y = ground(x, z), front = V(Math.sin(ry), 0, Math.cos(ry)); g.position.set(x, y, z); g.rotation.y = ry; this.grp = i;
    const pulse = getMat('metal').clone(); jitter(pulse); pulse.emissive = new THREE.Color('#ffb050'); pulse.emissiveIntensity = 0;
    const add = (o: THREE.Object3D, geo: THREE.BufferGeometry, k: string, t: string, mat?: THREE.Material) => { const m = new THREE.Mesh(prep(geo, t, 0.9), mat ?? getMat(k)); m.castShadow = m.receiveShadow = true; o.add(m); return m; };
    add(g, cyl(0.42, 0.55, 0.22, 7, 0, 0.08, -0.1), 'stone', '#c9cddb'); add(g, box(0.13, 2.05, 0.13, 0, 1.1, -0.18), 'wood', '#94705c'); add(g, cyl(0.01, 0.01, 0.24, 4, 0, 1.78, 0.2), 'metal', '#5a5f70'); add(g, box(0.1, 0.1, 0.52, 0, 1.92, 0.02), 'wood', '#94705c'); add(g, roofGeo(0.62, 0.72, 0.17, 0.04, 0.08)[0].translate(0, 2.05, 0), 'wood', '#6e5046'); add(g, roofGeo(0.62, 0.72, 0.17, 0.04, 0.08)[1].translate(0, 2.05, 0), 'wood', '#6e5046'); for (const e of roofGeo(0.6, 0.7, 0.17, 0.1, 0.08, 0.04)) add(g, e.translate(0, 2.05, 0), 'snow', '#f1f1f2');
    const sw = new THREE.Group(); sw.position.set(0, 1.68, 0.2); g.add(sw); add(sw, cyl(0.01, 0.01, 0.36, 4, 0, -0.18, 0), 'metal', '#5a5f70', pulse); add(sw, cyl(0.03, 0.17, 0.12, 6, 0, -0.4, 0), 'metal', '#8a5a40', pulse); add(sw, cyl(0.15, 0.15, 0.035, 6, 0, -0.86, 0), 'metal', '#8a5a40', pulse); for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU + Math.PI / 6; add(sw, box(0.018, 0.4, 0.018, Math.sin(a) * 0.14, -0.65, Math.cos(a) * 0.14), 'metal', '#8a5a40', pulse); } add(sw, cyl(0.035, 0.045, 0.1, 6, 0, -0.8, 0), 'metal', '#c9a86a');
    const door = new THREE.Group(); door.position.set(0.07, -0.65, 0.125); sw.add(door); add(door, box(0.14, 0.36, 0.012, -0.07, 0, 0), 'metal', '#a87a50', pulse); const latch = new THREE.Object3D(); latch.position.set(-0.12, 0, 0.03); add(latch as THREE.Group, box(0.02, 0.05, 0.03), 'metal', '#ffd27a', pulse); door.add(latch);
    const flame = new THREE.Mesh(new THREE.OctahedronGeometry(0.055, 0).scale(1, 1.7, 1).translate(0, -0.68, 0), new THREE.MeshBasicMaterial({ color: '#ffe2a0' })); flame.visible = false; sw.add(flame);
    this.scene.add(g); const light = this.light(V(x, y + 1.05, z).addScaledVector(front, 0.2), '#ffad4e', 34, 17, false, 5); addCol(x - front.x * 0.12, z - front.z * 0.12, 0.3, 0.3, ry, -9, 0, false); from.y += y; at.y += y;
    this.lamps.push({ i, x, z, ry, lit: false, group: g, door, swing: sw, flame, light, stand: V(x, 0, z).addScaledVector(front, 0.62), front, latch, pulse, from, at });
  }
  private buildSnow() {
    const n = 2600, p = new Float32Array(n * 3), a = new Float32Array(n), r = rng(3); for (let i = 0; i < n; i++) { p.set([r() * 26, r() * 13, r() * 26], i * 3); a[i] = r(); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('a', new THREE.BufferAttribute(a, 1));
    this.flakes = new THREE.Points(g, new THREE.ShaderMaterial({ uniforms: this.fu, transparent: true, depthWrite: false, vertexShader: `attribute float a; uniform float uT,uW,uPx,uO; uniform vec3 uC; varying float o; void main(){ vec3 p=position; p.y-=uT*(.75+a*.7); p.x+=sin(uT*.7+a*40.)*.35+uW*(.6+a*.5); p.z+=cos(uT*.55+a*70.)*.35; vec3 b=vec3(26.,13.,26.); p=mod(p-uC,b)-b*.5+uC; vec4 m=modelViewMatrix*vec4(p,1.); gl_Position=projectionMatrix*m; float d=-m.z; gl_PointSize=clamp((.02+.016*a)*uPx/d,1.,4.); o=smoothstep(13.,5.,d)*smoothstep(.4,1.4,d)*(.45+.5*a)*uO;}`, fragmentShader: 'varying float o; void main(){ gl_FragColor=vec4(vec3(.95),o);}' }));
    this.flakes.frustumCulled = false; this.flakes.renderOrder = 5; this.scene.add(this.flakes);
  }
  /** 등불이 켜지면 그 구역이 차례로 깨어난다 */
  wake(i: number, instant = false) {
    const q = this.lamps[i]; q.lit = true; q.flame.visible = true; q.light.delay = 0; for (const l of this.lights) if (l.grp === i) { l.want = 1; if (instant) { l.on = l.k = 1; l.delay = 0; } } if (instant) q.door.rotation.y = 1.9;
    if (i === 0) { this.gate.want = 1; this.gate.col.on = false; if (instant) this.gate.open = 1; }
    for (const m of this.snowmen) if (m.i === i) m.g.rotation.y = Math.atan2(q.x - m.g.position.x, q.z - m.g.position.z); // 눈사람이 이쪽을 보고 있다
  }
  get count() { return this.lamps.reduce((n, l) => n + (l.lit ? 1 : 0), 0); }
  update(dt: number, focus: THREE.Vector3, cam: THREE.PerspectiveCamera, near: number, nearI: number, h: number) {
    const tun = smooth(TUN.z0 - 1, TUN.z0 + 7, focus.z) * (1 - smooth(TUN.z1 - 7, TUN.z1 + 1, focus.z)); this.hemi.intensity = this.base * (1 - tun * 0.62); this.fu.uO.value = 1 - smooth(TUN.z0, TUN.z0 + 3, cam.position.z) * (1 - smooth(TUN.z1 - 3, TUN.z1, cam.position.z));
    this.time += dt; const T = this.time; this.fu.uT.value = T; this.fu.uW.value += dt * (0.5 + 0.4 * Math.sin(T * 0.13)); this.fu.uC.value.copy(cam.position); this.fu.uPx.value = h * 1.1;
    this.scene.getObjectByName('sky')!.position.copy(cam.position);
    const st = 34 / 1024, sx = Math.round(focus.x / st) * st, sz = Math.round(focus.z / st) * st; this.sun.target.position.set(sx, focus.y, sz); this.sun.position.set(sx - 13, focus.y + 27, sz - 15);
    for (const l of this.lights) {
      if (l.want && l.delay > 0) { l.delay -= dt; } else if (l.on !== l.want) { l.on = l.want ? Math.min(1, l.on + dt * 1.6) : 0; }
      let k = l.on; if (k > 0 && k < 1) k *= Math.sin(l.on * 38) > -0.2 ? 1 : 0.25; if (l.flicker && l.on) k *= Math.sin(T * 1.7 + l.pos.x) + Math.sin(T * 13.1) * 0.6 > 1.38 ? 1 - l.flicker * 1.5 : 1 - l.flicker * 0.2 * Math.random(); l.k = k;
      if (l === this.lamps[l.grp]?.light) l.k *= 0.92 + 0.08 * Math.sin(T * 9) * Math.sin(T * 5.3);
      l.glow!.visible = l.k > 0.01; const m = l.glow!.material; m.opacity = l.k * 0.8; const w = (l as any).win as THREE.MeshBasicMaterial | undefined; if (w) w.color.setRGB(lerp(0.05, 1.9, l.k), lerp(0.056, 1.4, l.k), lerp(0.066, 0.85, l.k)); const fc = (l as any).face as THREE.MeshBasicMaterial | undefined; if (fc) fc.color.setRGB(lerp(0.03, 0.62, l.k), lerp(0.036, 0.78, l.k), lerp(0.05, 1, l.k));
    }
    const on = this.lights.filter(l => l.k > 0.01).map(l => ({ l, d: Math.max(0.1, l.pos.distanceTo(focus) - l.range * 0.4) })).sort((a, b) => a.d - b.d), cut = on[this.pool.length]?.d ?? 1e9;
    this.pool.forEach((p, i) => { const o = on[i]; if (!o) { p.intensity = 0; return; } p.position.copy(o.l.pos); p.color.set(o.l.color); p.distance = o.l.range; p.intensity = o.l.power * o.l.k * (1 - smooth(cut * 0.75, cut, o.d)); });
    const gt = this.gate; gt.open = gt.want ? Math.min(1, gt.open + dt * 0.35) : 0; gt.bar.rotation.z = smooth(0, 1, gt.open) * 1.35;
    for (const la of this.lamps) { const k = la.i === nearI ? near : 0; la.swing.rotation.z = Math.sin(T * 1.3 + la.i) * 0.035 * (1 + k * 1.6); la.swing.rotation.x = Math.sin(T * 0.9 + la.i) * 0.02; la.pulse.emissiveIntensity = la.lit ? 0.35 : damp(la.pulse.emissiveIntensity, k * (0.22 + 0.2 * Math.sin(T * 4)), 6, dt); la.flame.scale.set(1, 1 + 0.12 * Math.sin(T * 17), 1); la.flame.rotation.y = T * 2; }
    this.receiver.rotation.x = Math.sin(T * 1.1) * 0.1;
  }
}
