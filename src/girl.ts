import * as THREE from 'three';
import { TAU, clamp, lerp, rng, smooth } from './util';

/* 주인공. 앞은 +Z, 캐릭터의 왼쪽은 +X. 키 약 1.65m, 약 5등신.
   손으로 짠 로우폴리 메시다. 단면 고리를 이어 만들고, 후드티 밑단 → 바지 → 다리 → 부츠,
   소매 → 손, 옷깃 → 목 → 머리가 같은 선을 공유하며 끊김 없이 이어진다.
   팔꿈치, 무릎, 발목에는 고리를 세 줄씩 넣어 그 선을 따라 꺾인다. */

export type BoneName =
  | 'hips' | 'spine' | 'chest' | 'neck' | 'head' | 'bag' | 'hood' | 'hair' | 'key'
  | 'strapL' | 'strapR' | 'sideL' | 'sideR' | 'tailL' | 'tailR' | 'tipL' | 'tipR' | 'cordL' | 'cordR' | 'zipA' | 'zipB'
  | 'clavL' | 'armL' | 'foreL' | 'handL' | 'clavR' | 'armR' | 'foreR' | 'handR'
  | 'thighL' | 'shinL' | 'footL' | 'toeL' | 'thighR' | 'shinR' | 'footR' | 'toeR';
export type Bones = Record<BoneName, THREE.Bone>;

/** 빚을 때의 치수. 다 만든 뒤 SC배로 줄인다 */
const SC = 0.92, D0 = { hipY: 1.021, hipX: 0.073, hipDrop: 0.03, thigh: 0.4, shin: 0.501, ankle: 0.09, ball: 0.093, heel: -0.06, arm: 0.18, fore: 0.16, armBind: 0.6 };
export const DIM = Object.fromEntries(Object.entries(D0).map(([k, v]) => [k, k === 'armBind' ? v : v * SC])) as typeof D0;


type W = [BoneName, number][];
type P3 = { x: number; y: number; z: number };

/** 상체는 다리 길이만큼 들어 올린 좌표에 놓인다 */
const U = 0.411, SH = { x: 0.105, y: 0.898 }, AX = Math.sin(D0.armBind), AY = -Math.cos(D0.armBind);

// ───────────── 텍스처: 옷 주름, 머릿결, 부츠 띠를 붓으로 그린다
const AT = 512;
interface Reg { x: number; y: number; w: number; h: number; x0: number; y0: number; sx: number; sy: number }
const R = (x: number, y: number, w: number, h: number, x0: number, y0: number, sx: number, sy: number): Reg => ({ x, y, w, h, x0, y0, sx, sy });
const FACE = R(0, 0, 256, 256, -0.13, 1.35, 0.26, 0.34), SLEEVE = R(256, 0, 128, 192, 0, 0, 1, -0.38), PLAIN = R(392, 8, 80, 80, -0.5, 2, 1, 2), HAIR_T = R(392, 100, 112, 150, 0, 1, 1, 1);
const CLOTH = R(0, 256, 256, 192, -0.18, 0.96, 0.36, 0.48), SHORT = R(256, 256, 192, 112, -0.2, 0.94, 0.4, 0.185), BOOT_T = R(256, 376, 128, 130, -0.07, 0.36, 0.14, 0.36), BAG_T = R(390, 376, 118, 130, -0.15, 0.89, 0.3, 0.34), LABEL = R(480, 8, 28, 18, 0, 1, 1, 1);
const uvOf = (r: Reg, x: number, y: number): [number, number] => [(r.x + 1 + clamp((x - r.x0) / r.sx) * (r.w - 2)) / AT, 1 - (r.y + 1 + clamp((r.y0 - y) / r.sy) * (r.h - 2)) / AT];
function drawAtlas() {
  const cv = document.createElement('canvas'); cv.width = cv.height = AT; const g = cv.getContext('2d')!, r = rng(7); g.fillStyle = '#fff'; g.fillRect(0, 0, AT, AT); g.lineCap = g.lineJoin = 'round';
  const inside = (q: Reg, f: () => void) => { g.save(); g.beginPath(); g.rect(q.x, q.y, q.w, q.h); g.clip(); f(); g.restore(); };
  const line = (q: Reg, pts: number[][], c: string, w: number) => { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); pts.forEach(([x, y], i) => { const a = q.x + ((x - q.x0) / q.sx) * q.w, b = q.y + ((q.y0 - y) / q.sy) * q.h; if (i) g.lineTo(a, b); else g.moveTo(a, b); }); g.stroke(); };
  /** 가장자리가 번지는 붓 */
  const soft = (q: Reg, pts: number[][], c: string, w: number) => { const a = +c.match(/([\d.]+)\)$/)![1]; for (const k of [1.7, 1.25, 0.8, 0.4]) line(q, pts, c.replace(/[\d.]+\)$/, `${a * 0.36})`), w * k); };
  /** 천 주름: 뿌리가 굵고 끝으로 갈수록 사라진다. 바로 아래에 밝은 결이 따라붙는다 */
  const fold = (q: Reg, x0: number, y0: number, x1: number, y1: number, w: number, a: number, c = '62,62,84') => { const X = (x: number) => q.x + ((x - q.x0) / q.sx) * q.w, Y = (y: number) => q.y + ((q.y0 - y) / q.sy) * q.h, ax = X(x0), ay = Y(y0), bx = X(x1), by = Y(y1), l = Math.hypot(bx - ax, by - ay) || 1, nx = -(by - ay) / l, ny = (bx - ax) / l;
    for (const [k, col, o] of [[1.5, `rgba(${c},${a * 0.3})`, 0], [1, `rgba(${c},${a * 0.35})`, 0], [0.5, `rgba(${c},${a * 0.45})`, 0], [0.7, `rgba(255,255,255,${a * 0.5})`, w * 1.15]] as [number, string, number][]) { g.fillStyle = col; g.beginPath(); g.moveTo(ax + nx * (w * k + o), ay + ny * (w * k + o)); g.quadraticCurveTo((ax + bx) / 2 + nx * (w * k * 0.9 + o), (ay + by) / 2 + ny * (w * k * 0.9 + o), bx + nx * o * 0.4, by + ny * o * 0.4); g.quadraticCurveTo((ax + bx) / 2 + nx * (o - w * k * 0.2), (ay + by) / 2 + ny * (o - w * k * 0.2), ax + nx * (o - w * k), ay + ny * (o - w * k)); g.fill(); } };
  const fade = (q: Reg, t0: number, t1: number, c: string) => { const d = g.createLinearGradient(0, q.y + q.h * t0, 0, q.y + q.h * t1); d.addColorStop(0, c); d.addColorStop(1, c.replace(/[\d.]+\)$/, '0)')); g.fillStyle = d; g.fillRect(q.x, q.y + q.h * Math.min(t0, t1), q.w, q.h * Math.abs(t1 - t0)); };
  const ink = (a: number) => `rgba(62,62,84,${a})`;
  for (const q of [CLOTH, SHORT, SLEEVE]) for (let i = 0; i < q.w * q.h * 0.12; i++) { g.fillStyle = `rgba(50,40,40,${r() * 0.06})`; g.fillRect(q.x + ((r() * q.w) | 0), q.y + ((r() * q.h) | 0), 1, 1); }
  inside(FACE, () => { fade(FACE, 0.46, 0.7, 'rgba(150,90,100,.32)'); fade(FACE, 1, 0.84, 'rgba(150,100,130,.3)'); g.fillStyle = 'rgba(150,90,100,.32)'; g.fillRect(FACE.x, FACE.y, FACE.w, FACE.h * 0.46); });
  inside(CLOTH, () => {
    const q = CLOTH; fade(q, 0.95, 0.76, ink(0.26)); // 겨드랑이에서 당겨지고, 밑단 위로 천이 고인다
    for (const [a, b, c, d, w, k] of [[0.135, 0.775, 0.05, 0.735, 5, 0.3], [0.15, 0.745, 0.085, 0.665, 4.5, 0.24], [-0.135, 0.78, -0.04, 0.755, 5, 0.28], [-0.15, 0.74, -0.1, 0.65, 4.5, 0.26], [0.17, 0.555, 0.11, 0.6, 6, 0.3], [0.13, 0.538, 0.105, 0.585, 4.5, 0.22], [-0.17, 0.56, -0.105, 0.612, 6, 0.3], [-0.12, 0.537, -0.1, 0.575, 4.5, 0.22], [0.02, 0.538, 0.035, 0.578, 4, 0.2], [-0.045, 0.538, -0.03, 0.572, 4, 0.2], [0.06, 0.9, 0.09, 0.83, 4, 0.18], [-0.06, 0.9, -0.085, 0.82, 4, 0.18], [0.01, 0.89, 0.02, 0.8, 4, 0.12]]) fold(q, a, b, c, d, w, k);
    for (const k of [-1, 1]) { line(q, [[k * 0.058, 0.675], [k * 0.076, 0.645], [k * 0.094, 0.59]], ink(0.42), 2); soft(q, [[k * 0.064, 0.672], [k * 0.083, 0.645], [k * 0.102, 0.59]], ink(0.2), 6); }
    line(q, [[-0.058, 0.675], [0.058, 0.675]], ink(0.4), 2); line(q, [[-0.2, 0.528], [0.2, 0.528]], ink(0.4), 3); for (let x = -0.18; x < 0.18; x += 0.0085) line(q, [[x, 0.52], [x, 0.48]], ink(0.26), 2);
  });
  inside(SLEEVE, () => { // 세로축은 어깨에서 손목까지의 거리
    const q = SLEEVE; // 0과 1은 위아래로 마주 보는 솔기라, 주름을 그 사이에만 둔다
    for (const [a, b, c, d, w, k] of [[0.12, 0.16, 0.5, 0.135, 6, 0.26], [0.85, 0.175, 0.4, 0.185, 7, 0.32], [0.88, 0.2, 0.5, 0.222, 6, 0.28], [0.2, 0.205, 0.45, 0.24, 5, 0.18], [0.9, 0.29, 0.45, 0.262, 8, 0.3], [0.7, 0.318, 0.55, 0.285, 6, 0.28], [0.3, 0.32, 0.38, 0.28, 6, 0.24], [0.1, 0.318, 0.2, 0.285, 5, 0.2]]) fold(q, a, b, c, d, w, k);
    fade(q, 0.86, 0.74, ink(0.34)); for (let x = 0; x < 1; x += 0.055) line(q, [[x, 0.338], [x, 0.38]], ink(0.3), 2.2); });
  inside(SHORT, () => { const q = SHORT; for (const [a, b, c, d, w, k] of [[0.012, 0.845, 0.075, 0.862, 5, 0.6], [-0.012, 0.845, -0.07, 0.868, 5, 0.6], [0.015, 0.83, 0.06, 0.828, 4, 0.5], [-0.015, 0.83, -0.065, 0.826, 4, 0.5], [0.05, 0.915, 0.075, 0.865, 5, 0.4], [-0.055, 0.915, -0.07, 0.87, 5, 0.4], [0.13, 0.9, 0.11, 0.845, 5, 0.4], [-0.13, 0.9, -0.105, 0.85, 5, 0.4], [0.12, 0.79, 0.1, 0.835, 4, 0.4], [-0.045, 0.79, -0.06, 0.832, 4, 0.4], [0.05, 0.79, 0.045, 0.825, 4, 0.35]]) fold(q, a, b, c, d, w, k * 0.7, '0,0,0'); line(q, [[-0.2, 0.7835], [0.2, 0.7835]], 'rgba(0,0,0,.4)', 1.6); });
  inside(BOOT_T, () => { const q = BOOT_T; for (const y of [0.29, 0.235, 0.175]) { const arc = (o: number) => [[-0.07, y - 0.012 + o], [-0.03, y + o], [0.03, y + o], [0.07, y - 0.012 + o]]; soft(q, arc(-0.008), 'rgba(110,112,140,.22)', 8); line(q, arc(0), 'rgba(96,98,124,.34)', 2); } line(q, [[-0.07, 0.085], [-0.03, 0.102], [0.03, 0.102], [0.07, 0.085]], 'rgba(96,98,124,.4)', 2); fade(q, 1, 0.86, 'rgba(110,112,140,.35)'); });
  inside(BAG_T, () => { // 거친 나일론: 굵은 점 무늬에 박음질과 접힌 자국
    const q = BAG_T; g.fillStyle = '#c9c9d2'; g.fillRect(q.x, q.y, q.w, q.h); for (let y = 0; y < q.h; y += 2) for (let x = 0; x < q.w; x += 2) { const v = r(); g.fillStyle = v < 0.5 ? `rgba(0,0,0,${v * 0.34})` : `rgba(255,255,255,${(v - 0.5) * 0.36})`; g.fillRect(q.x + x, q.y + y, 2, 2); }
    for (const [a, b, c, d, w, k] of [[-0.13, 0.6, -0.05, 0.63, 6, 0.5], [0.13, 0.62, 0.06, 0.66, 6, 0.5], [0.12, 0.75, 0.04, 0.735, 5, 0.4], [-0.12, 0.78, -0.05, 0.745, 5, 0.4], [-0.09, 0.71, -0.06, 0.64, 4, 0.35], [0.03, 0.58, 0.04, 0.65, 4, 0.35]]) fold(q, a, b, c, d, w, k, '0,0,0'); fade(q, 1, 0.6, 'rgba(0,0,0,.3)'); fade(q, 0, 0.3, 'rgba(255,255,255,.35)'); });
  inside(LABEL, () => { const q = LABEL; g.fillStyle = '#4b423f'; g.fillRect(q.x, q.y, q.w, q.h); g.strokeStyle = '#8d8078'; g.lineWidth = 1; g.strokeRect(q.x + 2.5, q.y + 2.5, q.w - 5, q.h - 5); g.fillStyle = '#b5a89d'; for (const [x, y, w] of [[7, 7, 14], [9, 11, 10]]) g.fillRect(q.x + x, q.y + y, w, 1.4); });
  inside(HAIR_T, () => { // 굵은 붓으로 결을 넣고 윗머리에 윤기 띠를 두른다
    const q = HAIR_T; for (let i = 0; i < 90; i++) { const x = r(), y = 1 - r() * 0.7, l = 0.3 + r() * 0.5; line(q, [[x, y], [x + (r() - 0.5) * 0.03, y - l]], r() < 0.6 ? `rgba(18,10,22,${0.1 + r() * 0.12})` : `rgba(255,240,245,${0.08 + r() * 0.14})`, 1 + r() * 2.6); }
    for (let x = 0; x < 1; x += 0.06) line(q, [[x, 0.7 + r() * 0.03], [x + 0.012, 0.6 - r() * 0.05]], 'rgba(255,236,240,.2)', 3.5); fade(q, 0, 0.22, 'rgba(18,10,22,.35)'); });
  return cv;
}

type C3 = [number, number, number];
const rgb = (h: string): C3 => { const c = new THREE.Color(h); return [c.r, c.g, c.b]; }, mul = (c: C3, k: number): C3 => [c[0] * k, c[1] * k, c[2] * k], mix = (a: C3, c: C3, t: number): C3 => [lerp(a[0], c[0], t), lerp(a[1], c[1], t), lerp(a[2], c[2], t)];
interface Vert { p: THREE.Vector3; uv: [number, number]; c: C3; w: W }
type Ring = Vert[];
const V3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
/** 고리를 이어 면을 만들고, 마지막에 각이 완만한 이웃 면끼리만 음영을 부드럽게 잇는다 */
class Poly {
  tris: [Vert, Vert, Vert][] = [];
  /** 고리들을 차례로 잇는다. 방향은 가장 넓은 구간을 보고 바깥쪽으로 맞춘다. 돌려주는 값은 추가된 면 */
  chain(rings: Ring[], o: { skip?: (seg: number, j: number) => boolean; open?: boolean; inward?: boolean } = {}) {
    const out: [Vert, Vert, Vert][] = []; let vote = 0; const mid = (r: Ring) => r.reduce((a, v) => a.add(v.p), V3(0, 0, 0)).divideScalar(r.length);
    for (let i = 0; i + 1 < rings.length; i++) {
      const A = rings[i], B = rings[i + 1], n = A.length, c = mid(A).lerp(mid(B), 0.5); for (let j = 0; j < (o.open ? n - 1 : n); j++) {
        const k = (j + 1) % n, q = [A[j], A[k], B[k], B[j]], d1 = q[0].p.distanceToSquared(q[2].p), d2 = q[1].p.distanceToSquared(q[3].p), t: [Vert, Vert, Vert][] = d1 <= d2 ? [[q[0], q[1], q[2]], [q[0], q[2], q[3]]] : [[q[1], q[2], q[3]], [q[1], q[3], q[0]]];
        for (const f of t) { const m = nrm(f), a = m.length(); if (a < 1e-9) continue; vote += m.dot(f[0].p.clone().add(f[1].p).add(f[2].p).divideScalar(3).sub(c)); if (!o.skip?.(i, j)) out.push(f); }
      }
    }
    if (vote < 0 !== !!o.inward) for (const f of out) [f[1], f[2]] = [f[2], f[1]]; this.tris.push(...out); return out;
  }
  geometry(order: BoneName[]) {
    const key = (p: THREE.Vector3) => `${Math.round(p.x * 5e3)},${Math.round(p.y * 5e3)},${Math.round(p.z * 5e3)}`, at = new Map<string, THREE.Vector3[]>(), N = this.tris.map(nrm);
    this.tris.forEach((f, i) => f.forEach(v => { const k = key(v.p); (at.get(k) ?? at.set(k, []).get(k)!).push(N[i]); }));
    const pos: number[] = [], nor: number[] = [], uv: number[] = [], col: number[] = [], si: number[] = [], sw: number[] = [];
    this.tris.forEach((f, i) => { const u = N[i].clone().normalize(); for (const v of f) {
      const n = V3(0, 0, 0); for (const m of at.get(key(v.p))!) if (m.dot(u) > 0.6 * m.length()) n.add(m); n.normalize().lerp(u, 0.22).normalize();
      pos.push(v.p.x * SC, v.p.y * SC, v.p.z * SC); nor.push(n.x, n.y, n.z); uv.push(...v.uv); col.push(...v.c);
      const w = v.w.filter(a => a[1] > 0.002).sort((a, b) => b[1] - a[1]).slice(0, 4), sum = w.reduce((a, b) => a + b[1], 0); for (let q = 0; q < 4; q++) { si.push(w[q] ? order.indexOf(w[q][0]) : 0); sw.push(w[q] ? w[q][1] / sum : 0); }
    } });
    const geo = new THREE.BufferGeometry(), F = (a: number[], n: number) => new THREE.Float32BufferAttribute(a, n);
    geo.setAttribute('position', F(pos, 3)); geo.setAttribute('normal', F(nor, 3)); geo.setAttribute('uv', F(uv, 2)); geo.setAttribute('color', F(col, 3)); geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4)); geo.setAttribute('skinWeight', F(sw, 4)); return geo;
  }
}
/** 머리와 머리카락은 턱 밑을 기준으로 함께 줄인다 */
const HEAD = 0.85, small = (p: THREE.Vector3) => { const y = 1.02 + U; return p.set(p.x * HEAD, y + (p.y - y) * HEAD, p.z * HEAD); };
const nrm = (f: [Vert, Vert, Vert]) => f[1].p.clone().sub(f[0].p).cross(f[2].p.clone().sub(f[0].p));
const blend = (vs: Vert[], ks: number[]): W => { const m = new Map<BoneName, number>(); vs.forEach((v, i) => { const s = v.w.reduce((a, b) => a + b[1], 0); for (const [n, w] of v.w) m.set(n, (m.get(n) ?? 0) + (w / s) * ks[i]); }); return [...m]; };

// ───────────── 가중치
const wTorso = (x: number, y: number): W => { const ch = smooth(0.66, 0.83, y), sp = (1 - ch) * smooth(0.56, 0.7, y), hp = 1 - ch - sp, l = smooth(-0.09, 0.09, x), th = 0.4 * smooth(0.6, 0.5, y); return [['chest', ch], ['spine', sp], ['hips', hp * (1 - th)], ['thighL', hp * th * l], ['thighR', hp * th * (1 - l)]]; };
const wShorts = (x: number, y: number): W => { const k = smooth(0.945, 0.815, y), l = smooth(-0.03, 0.03, x); return [['hips', 1 - k], ['thighL', k * l], ['thighR', k * (1 - l)]]; };

const GREY = rgb('#9fa1aa'), BLACK = rgb('#303037'), SKIN = rgb('#f6d3c0'), WARM = rgb('#e79a86'), HAIR = rgb('#51474f'), TIP = rgb('#7d6b73'), BAG = rgb('#4a4a53'), WEB = rgb('#33333a'), BOOT = rgb('#efeded'), SOLE = rgb('#8f909a'), DARK = 0.42;

function body(m: Poly) {
  const N = 12, cloth = (x: number, y: number, z: number, k: number, w: W): Vert => ({ p: V3(x, y + U, z), uv: uvOf(CLOTH, x, y), c: mul(GREY, k), w });
  /** 몸통 고리: 0번이 앞, 3번이 왼쪽, 6번이 뒤 */
  const ring = (y: number, rx: number, rf: number, rb: number, k = 1, f?: (v: Vert, a: number) => void): Ring => Array.from({ length: N }, (_, i) => { const a = (i / N) * TAU, s = Math.sin(a), c = Math.cos(a), v = cloth(s * rx, y, c * (c > 0 ? rf : rb), k, wTorso(s * rx, y)); f?.(v, a); return v; });
  /** 천이 접히고 늘어진 자국: 고리마다 다르게 들고 난다 */
  const cloth2 = (k: number, sag = 0) => (v: Vert, a: number) => { const n = Math.sin(a * 3 + v.p.y * 31) * 0.6 + Math.sin(a * 5 - v.p.y * 47 + 1.3) * 0.4; v.p.x *= 1 + k * n; v.p.z *= 1 + k * n; v.p.y += sag * Math.sin(a + 0.5) + sag * 0.7 * Math.sin(a * 2 + 1); v.c = mul(v.c, 1 + n * 0.05); };
  const recolor = (r: Ring, f: (v: Vert) => Partial<Vert>): Ring => r.map(v => ({ ...v, p: v.p.clone(), ...f(v) }));
  const hood = (dy: number, dz: number, w: number, open = 0) => (v: Vert, a: number) => { const b = clamp(-Math.cos(a)) ** 0.8; v.p.y -= open * clamp(Math.cos(a)); // 앞은 낮게 벌어지고 뒤로 늘어진다
    v.p.y -= dy * b; v.p.z -= dz * b; v.w = [['chest', 1 - w * b], ['hood', w * b]]; };
  const shoulder = (k: number) => (v: Vert, a: number) => { const s = Math.abs(Math.sin(a)); if (s > 0.8) v.w = [['chest', 1 - k * s], [v.p.x > 0 ? 'armL' : 'armR', k * s]]; };
  const T = [ring(0.492, 0.138, 0.12, 0.118, 0.9, cloth2(0.012, 0.009)), ring(0.52, 0.146, 0.128, 0.125, 0.96, cloth2(0.02, 0.009)), ring(0.543, 0.172, 0.152, 0.146, 0.94, cloth2(0.045, 0.012)), ring(0.585, 0.178, 0.157, 0.15, 1, cloth2(0.05, 0.006)), ring(0.64, 0.168, 0.145, 0.142, 1, cloth2(0.035)), ring(0.705, 0.152, 0.13, 0.128, 0.98, cloth2(0.03)), ring(0.768, 0.134, 0.12, 0.112, 0.94, shoulder(0.12)), ring(0.845, 0.124, 0.108, 0.102, 1, shoulder(0.3)), ring(0.914, 0.098, 0.078, 0.088, 1, shoulder(0.4)),
    ring(0.934, 0.08, 0.076, 0.076, 0.72, hood(0.045, 0.045, 0.5)), ring(0.95, 0.1, 0.094, 0.088, 0.96, hood(0.085, 0.112, 0.85, 0.022)), ring(0.98, 0.094, 0.09, 0.086, 1, hood(0.03, 0.105, 0.85, 0.04)), ring(0.99, 0.072, 0.07, 0.062, 0.92, hood(0.034, 0.06, 0.7, 0.046)), ring(0.965, 0.048, 0.048, 0.048, DARK, hood(0.01, 0.005, 0.2, 0.026))];
  const hole = (i: number, j: number) => (i === 6 || i === 7) && (j === 2 || j === 3 || j === 8 || j === 9); const garment = [...m.chain(T, { skip: hole })];
  // ── 옷깃 → 목 → 턱 → 머리
  const wNeck: W = [['neck', 0.6], ['chest', 0.4]], skin = (y: number, zc: number, rx: number, rf: number, rb: number, k: number, w: W): Ring => Array.from({ length: N }, (_, i) => { const a = (i / N) * TAU, x = Math.sin(a) * rx, c = Math.cos(a); const p = V3(x, y + U, zc + c * (c > 0 ? rf : rb)); return { p: y > 1.02 ? small(p) : p, uv: uvOf(FACE, x, y), c: mul(SKIN, k), w }; }), H: W = [['head', 1]];
  m.chain([T[13], skin(0.938, 0, 0.034, 0.034, 0.034, 0.62, wNeck), skin(1.008, 0.002, 0.031, 0.031, 0.033, 0.72, [['neck', 0.6], ['head', 0.4]]), skin(1.03, 0.03, 0.036, 0.05, 0.055, 0.86, H), skin(1.052, 0.022, 0.07, 0.083, 0.08, 0.98, H), skin(1.095, 0.01, 0.103, 0.114, 0.1, 1, H), skin(1.16, 0.004, 0.116, 0.126, 0.11, 1, H), skin(1.24, 0, 0.114, 0.12, 0.11, 0.9, H), skin(1.31, -0.004, 0.07, 0.075, 0.075, 0.7, H), skin(1.33, -0.004, 0, 0, 0, 0.7, H)]);

  for (const s of [1, -1]) {
    const S = s > 0 ? 'L' : 'R', at = (k: number) => (s > 0 ? k : (N - k) % N);
    // ── 소매: 몸통의 구멍 여덟 점에서 그대로 뻗어 나와 손까지 이어진다
    const M = 8, arm = (a: number, ru: number, rz: number, skew: number, make: (p: THREE.Vector3, th: number, a: number) => Omit<Vert, 'p'>): Ring => Array.from({ length: M }, (_, j) => { const th = (j / M) * TAU, d = a + skew * Math.cos(th), wr = clamp((a - 0.13) / 0.05) * clamp((0.325 - a) / 0.02), n = wr * (Math.sin(th * 2 + a * 70) * 0.6 + Math.sin(th * 3 - a * 95) * 0.4), dr = wr * clamp(-Math.cos(th)) * smooth(0.18, 0.29, a) * 0.02, u = Math.cos(th) * ru * (1 + n * 0.07) - dr, p = V3(s * (SH.x + d * AX - u * AY), SH.y + d * AY + u * AX + U, Math.sin(th) * rz * (1 + n * 0.07)); return { p, ...make(p, th, d) }; });
    const wArm = (d: number, k = 0): W => { const f = smooth(0.12, 0.24, d), h = smooth(0.31, 0.37, d); return [['chest', k], [`arm${S}`, (1 - k) * (1 - f)], [`fore${S}`, (1 - k) * f * (1 - h)], [`hand${S}`, (1 - k) * f * h]]; };
    const sl = (k = 1, c = 0) => (_: THREE.Vector3, th: number, d: number): Omit<Vert, 'p'> => ({ uv: uvOf(SLEEVE, 1 - Math.abs(th / Math.PI - 1), d), c: mul(GREY, k * (Math.cos(th) < -0.5 ? 0.88 : 1)), w: wArm(d, c * (Math.cos(th) < 0 ? 1.6 : 1)) });
    const start = [[8, 3], [8, 2], [7, 2], [6, 2], [6, 3], [6, 4], [7, 4], [8, 4]].map(([r, k]) => T[r][at(k)]).map(v => ({ ...v, uv: uvOf(SLEEVE, 0.3, 0.03) }));
    const cuff = arm(0.366, 0.035, 0.037, 0, sl(0.9)), sk = (k: number) => (_: THREE.Vector3, _t: number, d: number): Omit<Vert, 'p'> => ({ uv: uvOf(PLAIN, 0, 1), c: mix(mul(SKIN, k), WARM, 0.35 * smooth(0.4, 0.46, d)), w: [[`hand${S}`, smooth(0.31, 0.37, d)], [`fore${S}`, 1 - smooth(0.31, 0.37, d)]] });
    garment.push(...m.chain([start, arm(0.112, 0.057, 0.06, -0.046, sl(1, 0.18)), arm(0.15, 0.06, 0.063, -0.016, sl()), arm(0.18, 0.063, 0.065, 0, sl(0.97)), arm(0.212, 0.067, 0.069, 0.004, sl()), arm(0.242, 0.065, 0.067, 0.004, sl(0.95)), arm(0.275, 0.074, 0.076, 0, sl()), arm(0.308, 0.07, 0.072, 0, sl(0.96)), arm(0.33, 0.041, 0.043, 0, sl(0.8)), cuff, arm(0.36, 0.024, 0.026, 0, (p, th, d) => ({ ...sl(DARK)(p, th, d) }))]));
    const h1 = arm(0.385, 0.02, 0.031, 0, sk(1)), h2 = arm(0.418, 0.022, 0.039, 0, sk(1)); // 손: 엄지만 따로 뺀 벙어리장갑 모양
    m.chain([arm(0.36, 0.021, 0.024, 0, sk(0.66)), h1, h2, arm(0.455, 0.019, 0.037, 0, sk(1)), arm(0.482, 0.014, 0.029, 0, sk(1)), arm(0.49, 0, 0, 0, sk(1))], { skip: (i, j) => i === 1 && (j === 1 || j === 2) });
    const root = [h1[1], h1[2], h1[3], h2[3], h2[2], h2[1]], tipAt = (a: number, z: number, u: number) => V3(s * (SH.x + a * AX - u * AY), SH.y + a * AY + u * AX + U, z), tip = root.map((v, i) => ({ ...v, c: mix(SKIN, WARM, 0.3), p: tipAt(i < 3 ? 0.43 : 0.446, i === 1 || i === 4 ? 0.053 : 0.046, [0.007, 0, -0.007, -0.007, 0, 0.007][i]) }));
    m.chain([root, tip, tip.map(v => ({ ...v, p: tipAt(0.45, 0.05, 0) }))]);
  }

  // ── 밑단 안쪽 → 허리 → 바지. 가랑이에서 두 갈래로 나뉜다
  const under = recolor(T[0], v => ({ c: mul(GREY, DARK), p: V3(v.p.x * 0.9, v.p.y + 0.014, v.p.z * 0.9) })); m.chain([T[0], under]);
  const pants = (y: number, rx: number, rf: number, rb: number, k = 1): Ring => Array.from({ length: N }, (_, i) => { const a = (i / N) * TAU, x = Math.sin(a) * rx, c = Math.cos(a); return { p: V3(x, y, c * (c > 0 ? rf : rb)), uv: uvOf(SHORT, x, y), c: mul(BLACK, k), w: wShorts(x, y) }; });
  const waist = recolor(under, v => ({ c: mul(BLACK, 0.6), uv: uvOf(SHORT, v.p.x, v.p.y), w: wShorts(v.p.x, v.p.y) })), P = [waist, pants(0.897, 0.136, 0.112, 0.116, 0.8), pants(0.862, 0.149, 0.119, 0.128)]; const shorts = [...m.chain(P)];
  const crotch: Vert = { p: V3(0, 0.826, -0.004), uv: uvOf(SHORT, 0, 0.826), c: mul(BLACK, 0.6), w: [['hips', 0.6], ['thighL', 0.2], ['thighR', 0.2]] };
  for (const s of [1, -1]) {
    const S = s > 0 ? 'L' : 'R', at = (k: number) => (s > 0 ? k : (N - k) % N), X = D0.hipX + 0.004, thigh: W = [[`thigh${S}`, 1]];
    /** 다리 고리: 0 앞안쪽, 1 앞, 3 바깥, 5 뒤, 7 안쪽 */
    const leg = (y: number, cx: number, rx: number, rf: number, rb: number, box: number, f: (x: number, z: number, y: number) => Omit<Vert, 'p'>): Ring => Array.from({ length: 8 }, (_, j) => { const a = Math.PI / 2 + ((j - 3) / 8) * TAU, d = j % 2 ? 1 : lerp(1, 1.22, box), x = Math.sin(a) * rx * d, z = Math.cos(a) * (Math.cos(a) > 0 ? rf : rb) * d; return { p: V3(s * (cx + x), y, z), ...f(x, z, y) }; });
    const cl = (k: number) => (x: number, _z: number, y: number): Omit<Vert, 'p'> => ({ uv: uvOf(SHORT, s * (0.083 + x), y), c: mul(BLACK, k), w: thigh });
    const top = [0, 1, 2, 3, 4, 5, 6].map(k => P[2][at(k)]).concat(crotch), fray = (g: Ring, k: number): Ring => g.map((v, j) => ({ ...v, c: mul(v.c, 1 + 0.1 * Math.sin(j * 2.4 + s)), p: V3(v.p.x, v.p.y + k * (Math.sin(j * 1.9 + s * 1.2) * 0.6 + [-0.5, -0.1, 0.3, 0.8, 0.3, -0.4, -0.7, -0.9][j]), v.p.z * (1 + k * 6 * Math.sin(j * 2.7 + s))) })), hem = fray(leg(0.768, 0.083, 0.078, 0.1, 0.106, 0.1, cl(0.95)), 0.0045);
    shorts.push(...m.chain([top, fray(leg(0.832, 0.081, 0.077, 0.111, 0.12, 0.1, cl(1.03)), 0.003), fray(leg(0.786, 0.083, 0.0795, 0.105, 0.112, 0.1, cl(1)), 0.005), hem, leg(0.778, X, 0.06, 0.064, 0.065, 0, cl(0.35))]));
    // ── 바지 속 → 다리 → 부츠. 무릎에 세 줄
    const wLeg = (y: number): W => { const k = smooth(0.648, 0.534, y); return [[`thigh${S}`, 1 - k], [`shin${S}`, k]]; };
    const sk = (k = 1, knee = 0) => (_x: number, z: number, y: number): Omit<Vert, 'p'> => ({ uv: uvOf(PLAIN, 0, 1), c: mul(mix(SKIN, WARM, z > 0.02 ? knee : 0), k), w: wLeg(y) });
    m.chain([leg(0.778, X, 0.06, 0.064, 0.065, 0, sk(0.6)), leg(0.745, X, 0.058, 0.062, 0.062, 0, sk(0.92)), leg(0.7, X, 0.055, 0.058, 0.058, 0, sk()), leg(0.632, X, 0.048, 0.053, 0.05, 0, sk()), leg(0.591, X, 0.046, 0.056, 0.045, 0, sk(1, 0.32)), leg(0.55, X, 0.042, 0.047, 0.046, 0, sk(1, 0.12)), leg(0.47, X, 0.043, 0.04, 0.053, 0, sk()), leg(0.39, X, 0.036, 0.034, 0.043, 0, sk()), leg(0.348, X, 0.033, 0.033, 0.037, 0, sk(0.8))]);
    const wBoot = (y: number, z: number): W => { const k = smooth(0.185, 0.085, y - Math.max(0, z - 0.05) * 0.8), t = k * smooth(0.07, 0.11, z); return [[`shin${S}`, 1 - k], [`foot${S}`, k - t], [`toe${S}`, t]]; };
    const bt = (c: C3, k = 1, uy = 0) => (x: number, z: number, y: number): Omit<Vert, 'p'> => ({ uv: uvOf(BOOT_T, x, uy || y + Math.max(0, z - 0.05) * 0.1), c: mul(c, k), w: wBoot(y, z) }), inner = leg(0.348, X, 0.033, 0.033, 0.037, 0, bt(BOOT, 0.5, 0.34));
    m.chain([inner, leg(0.348, X, 0.043, 0.043, 0.047, 0, bt(BOOT)), leg(0.28, X, 0.05, 0.049, 0.055, 0, bt(BOOT)), leg(0.2, X, 0.056, 0.055, 0.061, 0.1, bt(BOOT)), leg(0.155, X, 0.058, 0.064, 0.063, 0.15, bt(BOOT)), leg(0.122, X, 0.059, 0.094, 0.064, 0.25, bt(BOOT)), leg(0.088, X, 0.061, 0.14, 0.067, 0.4, bt(BOOT)), leg(0.046, X, 0.058, 0.158, 0.068, 0.55, bt(BOOT)), leg(0.02, X, 0.052, 0.148, 0.064, 0.55, bt(BOOT, 0.95))]);
    m.chain([leg(0.02, X, 0.052, 0.148, 0.064, 0.55, bt(SOLE, 1, 0.12)), leg(0, X, 0.049, 0.14, 0.06, 0.55, bt(SOLE, 0.9, 0.12)), leg(0, X, 0, 0, 0, 0, bt(SOLE, 0.5, 0.12))]);
  }
  return { garment, shorts };
}

/* ── 머리카락: 큰 면으로 된 덩어리. 열여섯 줄로 흘러내리다 끝이 뾰족하게 갈라진다 */
function hair(m: Poly) {
  const N = 16, r = rng(5), col = (t: number, k = 1): C3 => mul(mix(HAIR, TIP, clamp(t * 1.2 - 0.45) * 0.7), k), wH = (y: number, a: number): W => { const h = 0.85 * smooth(1.19, 1.02, y) * smooth(0.55, -0.3, Math.cos(a)); return [['hair', h], ['head', 1 - h]]; };
  const hemOf = (k: number) => [1.178, 1.172, 1.162, 1.07, 1.052, 1.03, 1.02, 1.012, 1.008][k], tipOf = (k: number) => [1.142, 1.13, 1.062, 0.985, 1.0, 0.965, 0.955, 0.945][k];
  const at = (a: number, y: number, t: number, out = 0, k = 1): Vert => {
    const h = clamp((1.386 - y) / 0.16), rad = Math.sqrt(1 - (1 - h) ** 2), below = clamp((1.226 - y) / 0.25), sx = (0.148 - 0.012 * below + out) * rad, sz = (0.156 - 0.02 * below + out) * rad, c = Math.cos(a);
    return { p: small(V3(Math.sin(a) * sx, y + U, -0.01 + c * sz)), uv: uvOf(HAIR_T, Math.abs(((a / Math.PI + 1) % 2) - 1) * 0.98 + 0.01, 1 - t), c: col(t, k), w: wH(y, a) };
  };
  const row = (f: (k: number) => number, t: number, out: number | ((i: number) => number), k = 1): Ring => Array.from({ length: N }, (_, i) => { const q = Math.min(i, N - i); return at((i / N) * TAU + (i % 2 ? 0.05 : -0.03), f(q), t, typeof out === 'number' ? out : out(i), k); });
  const bump = (i: number) => (i % 2 ? 0.006 : -0.003), hem = row(hemOf, 0.86, bump), rows = [row(() => 1.386, 0, 0), row(() => 1.362, 0.12, 0), row(() => 1.306, 0.32, bump), row(() => 1.232, 0.5, bump), row(k => lerp(1.232, hemOf(k), 0.55), 0.68, bump), hem]; m.chain(rows);
  // 안쪽 면: 끝이 갈라진 틈으로 속이 비지 않게 한다
  const inn = (g: Ring, k: number): Ring => g.map(v => ({ ...v, c: mul(v.c, k), p: V3(v.p.x * 0.93, v.p.y, (v.p.z + 0.01) * 0.93 - 0.01) })); m.chain([inn(rows[3], 0.4), inn(rows[4], 0.42), hem.map(v => ({ ...v, c: mul(v.c, 0.45) }))], { inward: true });
  const both = (a: Vert, b: Vert, c: Vert, k = 0.5) => { const f: [Vert, Vert, Vert] = [a, b, c], cen = a.p.clone().add(b.p).add(c.p).divideScalar(3), out = V3(cen.x, 0, cen.z + 0.01); if (nrm(f).dot(out) < 0) [f[1], f[2]] = [f[2], f[1]]; const d = (v: Vert): Vert => ({ ...v, p: v.p.clone().sub(out.clone().setLength(0.003)), c: mul(v.c, k) }); m.tris.push(f, [d(f[0]), d(f[2]), d(f[1])]); };
  for (let i = 0; i < N; i++) { const j = (i + 1) % N, q = Math.min(i, N - 1 - i), a = ((i + 0.5 + (i % 2 ? 0.22 : -0.18)) / N) * TAU, y = tipOf(q) + (r() - 0.5) * 0.014; both(hem[i], hem[j], at(a, y, 1, q > 3 ? 0.012 : 0.004)); }
  /** 겉에 얹은 큰 가닥. 가운데가 솟은 세 줄 띠가 끝에서 한 점으로 모인다 */
  const lock = (a0: number, a1: number, y0: number, y1: number, w: number, out: number, flick: number, k = 1.05) => {
    const n = 4, rows: Vert[][] = []; for (let i = 0; i <= n; i++) { const t = i / n, a = lerp(a0, a1, t * t * (3 - 2 * t)), y = lerp(y0, y1, t), ww = w * [0.35, 0.95, 1, 0.72, 0][i], o = lerp(0.002, out, Math.min(1, t * 2)) + flick * t ** 3; rows.push([at(a - ww, y, 0.1 + t * 0.9, o - 0.006, k * 0.9), at(a, y - 0.004, 0.1 + t * 0.9, o + 0.009 * (1 - t), k * 1.06), at(a + ww, y, 0.1 + t * 0.9, o - 0.006, k * 0.9)]); }
    for (let i = 0; i < n; i++) for (let j = 0; j < 2; j++) { const [A, B, D, E] = [rows[i][j], rows[i][j + 1], rows[i + 1][j], rows[i + 1][j + 1]]; if (i < n - 1) { both(A, B, E); both(A, E, D); } else both(A, B, D); }
  };
  // 가르마에서 갈라진 앞머리, 얼굴 옆 긴 가닥, 뒤로 뻗친 끝
  for (const q of [[0.3, 0.02, 1.35, 1.135, 0.2, 0.011, 0], [0.24, -0.42, 1.352, 1.115, 0.24, 0.013, 0], [0.4, 0.62, 1.35, 1.11, 0.21, 0.013, 0.002], [0.5, 1.0, 1.34, 0.98, 0.2, 0.014, 0.004], [0.1, -0.86, 1.345, 1.03, 0.22, 0.014, 0.002], [-0.5, -1.12, 1.33, 0.975, 0.2, 0.013, 0.004],
    [1.5, 1.72, 1.32, 1.0, 0.24, 0.01, 0.03], [-1.5, -1.75, 1.32, 0.99, 0.24, 0.01, 0.032], [2.1, 2.2, 1.31, 0.955, 0.25, 0.01, 0.028], [-2.1, -2.25, 1.31, 0.96, 0.25, 0.01, 0.026], [2.75, 2.7, 1.31, 0.94, 0.24, 0.009, 0.016], [-2.8, -2.85, 1.31, 0.935, 0.25, 0.009, 0.014]]) lock(q[0], q[1], q[2], q[3], q[4], q[5], q[6]);
}

/** 검은 책가방, 몸에서 떨어져 흔들리는 끈들, 인형 고리, 바지 옆줄 */
function gear(m: Poly, garment: [Vert, Vert, Vert][], shorts: [Vert, Vert, Vert][], place: (n: BoneName, p: THREE.Vector3) => void) {
  type Q = [number, number, number]; const WB: W = [['bag', 1]], B = (x: number, y: number, z: number, c: C3, w: W = WB, reg = BAG_T): Vert => ({ p: V3(x, y + U, z), uv: reg === PLAIN ? uvOf(PLAIN, 0, 1) : uvOf(reg, x, y), c, w });
  /** 가방 길이: 윗면은 그대로 두고 아래로 늘인다 */
  const long = (y: number) => 0.875 - (0.872 - y) * 1.19;
  /** 모서리를 깎은 네모 고리 */
  const box = (y: number, w: number, d: number, zc: number, c: C3, x0 = 0): Ring => [[-0.76, 1], [0.76, 1], [1, 0.45], [1, -0.45], [0.76, -1], [-0.76, -1], [-1, -0.45], [-1, 0.45]].map(([x, z]) => { const v = B(x0 + x * w, y, zc + z * d, c); v.p.y = long(y) + U; return v; });
  const K = (k: number) => mul(BAG, k), shell = (z: number, d: number, k: number, top: number, w: number) => m.chain([[0.56, 0, 0, 0.5], [0.56, 0.1, 0.72, 0.5], [0.578, 0.128, 1, 0.8], [0.655, 0.137, 1.06, 0.95], [0.755, 0.134, 1, 1], [0.812, 0.121, 0.92, 1.08], [0.846, 0.096, 0.8, 1.16], [0.866, 0.06, 0.62, 1.25], [0.872, 0, 0, 1.25]].map(([y, x, e, c]) => box(0.56 + (y - 0.56) * top, x * w, d * e, z, K(c * k))));
  // 등판 칸, 뒤 칸, 앞주머니와 덮개, 옆 그물 주머니
  shell(-0.196, 0.046, 0.86, 1, 1); shell(-0.262, 0.036, 1, 0.955, 0.955);
  m.chain([box(0.578, 0, 0, -0.304, K(0.5)), box(0.578, 0.1, 0.014, -0.304, K(0.55)), box(0.592, 0.113, 0.022, -0.304, K(0.95)), box(0.66, 0.117, 0.024, -0.304, K(1.05)), box(0.69, 0.114, 0.018, -0.302, K(1.05))]);
  m.chain([box(0.684, 0.112, 0.018, -0.302, K(0.35)), box(0.68, 0.12, 0.027, -0.302, K(1.25)), box(0.704, 0.119, 0.024, -0.3, K(1.15)), box(0.716, 0.108, 0.008, -0.294, K(1.3)), box(0.716, 0, 0, -0.294, K(1.3))]);
  for (const s of [1, -1]) m.chain([box(0.576, 0, 0, -0.21, K(0.5), s * 0.134), box(0.576, 0.012, 0.036, -0.21, K(0.5), s * 0.134), box(0.6, 0.02, 0.046, -0.21, K(0.72), s * 0.136), box(0.662, 0.022, 0.05, -0.21, K(0.8), s * 0.138), box(0.67, 0.018, 0.046, -0.21, K(1.35), s * 0.137), box(0.664, 0.004, 0.03, -0.21, K(0.3), s * 0.137)]);

  /** 납작한 끈. 점마다 자리, 바깥 방향, 가중치를 받는다 */
  const band = (pts: { p: THREE.Vector3; n: THREE.Vector3; w: W; hw: number }[], th: number, c: C3 | ((i: number) => C3)) => {
    const rows = pts.map((q, i) => { const t = pts[Math.min(pts.length - 1, i + 1)].p.clone().sub(pts[Math.max(0, i - 1)].p).normalize(), sd = t.clone().cross(q.n).normalize(), up = sd.clone().cross(t).normalize(), col = typeof c === 'function' ? c(i) : c; return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]): Vert => ({ p: q.p.clone().addScaledVector(sd, a * q.hw).addScaledVector(up, b * th), uv: uvOf(BAG_T, a * 0.05, 0.6 + (i % 6) * 0.04), c: mul(col, b * up.dot(q.n) > 0 ? 1.15 : 0.6), w: q.w })); });
    const cap = (g: Ring): Ring => { const mid = g.reduce((a, v) => a.add(v.p), V3(0, 0, 0)).divideScalar(4); return g.map(v => ({ ...v, p: mid.clone() })); }; m.chain([cap(rows[0]), ...rows, cap(rows[rows.length - 1])]);
  };
  const line3 = (a: Q[], n: number, f: (p: THREE.Vector3, t: number) => { n: Q; w: W; hw: number }) => { const cv = new THREE.CatmullRomCurve3(a.map(q => V3(q[0], q[1] + U, q[2]))); return Array.from({ length: n + 1 }, (_, i) => { const p = cv.getPoint(i / n), o = f(p, i / n); return { p, n: V3(...o.n).normalize(), w: o.w, hw: o.hw }; }); };
  // 지퍼 자국과 위 손잡이, 이름표, 옆 꼬리표
  band(line3([[-0.118, 0.7, -0.286], [-0.12, 0.76, -0.287], [-0.1, 0.812, -0.284], [-0.055, 0.842, -0.28], [0, 0.85, -0.278], [0.055, 0.842, -0.28], [0.1, 0.812, -0.284], [0.12, 0.76, -0.287], [0.118, 0.7, -0.286]].map(([x, y, z]): Q => [x, long(y), z]), 14, () => ({ n: [0, 0.25, -1], w: WB, hw: 0.0045 })), 0.004, rgb('#1d1d21'));
  band(line3([[-0.036, 0.858, -0.205], [-0.03, 0.888, -0.207], [0, 0.9, -0.208], [0.03, 0.888, -0.207], [0.036, 0.858, -0.205]], 6, p => ({ n: [p.x * 12, 1, 0], w: WB, hw: 0.011 })), 0.005, WEB);
  const quad = (x: number, y: number, z: number, w: number, h: number, c: C3, reg: Reg) => { const v = [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([a, b]): Vert => ({ p: V3(x + a * w, y + b * h + U, z), uv: uvOf(reg, (1 - a) / 2, (1 + b) / 2), c, w: WB })); m.tris.push(...([[v[0], v[2], v[1]], [v[0], v[3], v[2]]] as [Vert, Vert, Vert][]).map(f => (nrm(f).z > 0 ? [f[0], f[2], f[1]] : f) as [Vert, Vert, Vert])); };
  quad(0, long(0.775), -0.3035, 0.034, 0.0165, rgb('#ffffff'), LABEL); m.chain([box(0.688, 0.002, 0.009, -0.225, rgb('#ffffff'), -0.161), box(0.655, 0.002, 0.009, -0.225, rgb('#ffffff'), -0.162), box(0.655, 0, 0, -0.225, rgb('#ffffff'), -0.162)].map(g => g.map(v => ({ ...v, uv: uvOf(PLAIN, 0, 1) }))));
  for (const [n, x, y, z] of ([['zipA', -0.085, 0.708, -0.33], ['zipB', -0.108, 0.795, -0.303]] as [BoneName, number, number, number][]).map(([n, x, y, z]) => [n, x, long(y), z] as [BoneName, number, number, number])) { place(n, V3(x, y + U, z)); band(line3([[x, y, z], [x, y - 0.018, z - 0.001], [x, y - 0.042, z - 0.001]], 3, (_, t) => ({ n: [0, 0, -1], w: [[n, 1]], hw: t < 0.4 ? 0.003 : 0.0055 })), 0.003, i => (i < 1 ? rgb('#9a9aa4') : rgb('#5c5c66'))); }

  { // ── 원숭이 인형: 고리에 매달려 통째로 달랑거린다
    const X = 0.13, Y = long(0.79), Z = -0.268, w: W = [['key', 1]]; place('key', V3(X, Y + U, Z)); const FUR = rgb('#2c2a2e'), FACE_C = rgb('#d9c3a4');
    const blob = (x: number, y: number, z: number, a: number, b: number, c: number, col: C3, n = 6) => m.chain([[1, 0], [0.6, 0.8], [-0.15, 1], [-0.75, 0.66], [-1, 0]].map(([h, k]) => Array.from({ length: n }, (_, i): Vert => { const t = (i / n) * TAU; return B(X + x + Math.sin(t) * a * k, Y + y + h * b, Z + z + Math.cos(t) * c * k, mul(col, 1 + h * 0.12), w, PLAIN); })));
    const limb = (a: Q, b: Q, k: number, col = FUR) => { const A = V3(X + a[0], Y + a[1] + U, Z + a[2]), D = V3(X + b[0], Y + b[1] + U, Z + b[2]), t = D.clone().sub(A).normalize(), e = t.clone().cross(V3(0, 0, 1)).normalize(), f = t.clone().cross(e), ring = (o: THREE.Vector3, q: number, cc: C3): Ring => [0, 1, 2, 3].map(i => { const h = (i / 4) * TAU; return { p: o.clone().addScaledVector(e, Math.cos(h) * q).addScaledVector(f, Math.sin(h) * q), uv: uvOf(PLAIN, 0, 1), c: cc, w }; }); m.chain([ring(A, k * 0.8, col), ring(D, k, col), ring(D, k, FACE_C), ring(D.clone().addScaledVector(t, k * 1.1), k * 0.7, FACE_C), ring(D.clone().addScaledVector(t, k * 1.2), 0, FACE_C)]); };
    limb([0, 0.004, 0], [0, -0.014, 0], 0.0028, rgb('#a9a9b2')); blob(0, -0.034, 0, 0.022, 0.0215, 0.019, FUR); blob(0, -0.038, -0.013, 0.0155, 0.0135, 0.01, FACE_C); blob(0.0225, -0.032, 0, 0.0075, 0.0085, 0.005, FACE_C, 4); blob(-0.0225, -0.032, 0, 0.0075, 0.0085, 0.005, FACE_C, 4);
    for (const s of [1, -1]) { blob(s * 0.0062, -0.0335, -0.0225, 0.0024, 0.003, 0.002, rgb('#17161a'), 4); limb([s * 0.012, -0.06, 0], [s * 0.031, -0.076, -0.006], 0.0066); limb([s * 0.008, -0.082, 0], [s * 0.017, -0.102, -0.01], 0.0072); } blob(0, -0.07, 0, 0.017, 0.02, 0.0145, FUR);
  }

  /** 옷의 폴리곤에 광선을 쏴서 닿은 자리와 그 면의 가중치를 얻는다 */
  const ray = new THREE.Ray(), hit = V3(0, 0, 0), stick = (faces: [Vert, Vert, Vert][], p: THREE.Vector3, n: THREE.Vector3, off: number): { p: THREE.Vector3; w: W } => {
    ray.origin.copy(p).addScaledVector(n, 0.25); ray.direction.copy(n).negate(); let best = 9, out = { p: p.clone(), w: [['chest', 1]] as W };
    for (const f of faces) if (ray.intersectTriangle(f[0].p, f[1].p, f[2].p, true, hit)) { const d = hit.distanceTo(ray.origin); if (d < best) { best = d; const b = THREE.Triangle.getBarycoord(hit, f[0].p, f[1].p, f[2].p, V3(0, 0, 0)) ?? V3(1, 0, 0); out = { p: hit.clone().addScaledVector(n, off), w: blend(f, [b.x, b.y, b.z]) }; } } return out;
  };
  const both = (a: W, b: W, k: number): W => { const o = new Map<BoneName, number>(); for (const [w, q] of [[a, 1 - k], [b, k]] as [W, number][]) for (const [n, v] of w) o.set(n, (o.get(n) ?? 0) + v * q); return [...o]; };
  /** 옷에서 off만큼 띄운 길. free가 1이면 몸이 아니라 끈의 뼈를 따른다 */
  const path = (faces: [Vert, Vert, Vert][], pts: number[][], seg: number, f: (t: number) => { off: number; hw: number; w: (skin: W) => W }) => {
    const pos = new THREE.CatmullRomCurve3(pts.map(q => V3(q[0], q[1] + U, q[2]))), nor = new THREE.CatmullRomCurve3(pts.map(q => V3(q[3], q[4], q[5]))); return Array.from({ length: seg + 1 }, (_, i) => { const t = i / seg, n = nor.getPoint(t).normalize(), o = f(t), h = stick(faces, pos.getPoint(t), n, o.off); return { p: h.p, n, w: o.w(h.w), hw: o.hw }; });
  };
  const torso = garment.filter(f => f.every(v => Math.abs(v.p.x) < 0.2 && v.p.y < U + 0.93));
  for (const s of [1, -1]) {
    const S = s > 0 ? 'L' : 'R', strap: W = [[`strap${S}`, 1]], side: W = [[`side${S}`, 1]], tail: W = [[`tail${S}`, 1]], tip: W = [[`tip${S}`, 1]];
    // 도톰한 어깨끈: 어깨에서는 얹혀 있고 가슴으로 내려올수록 몸에서 뜬다
    const pad = path(torso, [[s * 0.06, 0.84, -0.14, 0, 0.1, -1], [s * 0.066, 0.9, -0.09, 0, 0.7, -0.8], [s * 0.071, 0.93, -0.02, 0, 1, 0.1], [s * 0.076, 0.9, 0.06, 0, 0.7, 0.9], [s * 0.08, 0.84, 0.1, 0, 0.1, 1], [s * 0.086, 0.775, 0.12, s * 0.1, 0, 1], [s * 0.098, 0.715, 0.12, s * 0.3, 0, 1]], 11, t => ({ off: lerp(0.009, 0.03, smooth(0.4, 0.9, t)), hw: lerp(0.0185, 0.015, smooth(0.7, 1, t)), w: k => both(both(k, WB, smooth(0.16, 0, t) * 0.9), strap, smooth(0.4, 0.9, t) * 0.92) }));
    pad[0] = { ...pad[0], p: V3(s * 0.058, 0.858 + U, -0.15), n: V3(0, 0.85, -0.5).normalize(), w: both([['chest', 1]], WB, 0.8) }; pad.unshift({ p: V3(s * 0.052, 0.838 + U, -0.186), n: V3(0, 0.85, -0.5).normalize(), w: WB, hw: 0.0185 }); // 뒤쪽 끝은 가방 등판에 박음질
    band(pad, 0.0055, i => mul(WEB, i > 10 ? 0.85 : 1.1)); const end = pad[pad.length - 1], out = end.n; place(`strap${S}`, end.p); place(`tail${S}`, end.p);
    // 얇은 조절 끈: 겨드랑이 아래로 떠서 가방 밑까지 이어진다
    const low = path(torso, [[s * 0.098, 0.715, 0.12, s * 0.3, 0, 1], [s * 0.13, 0.68, 0.09, s * 0.7, 0, 0.8], [s * 0.16, 0.65, 0.03, s, 0, 0.3], [s * 0.165, 0.628, -0.04, s, 0, -0.2], [s * 0.15, 0.605, -0.11, s, 0, -0.5]], 8, t => ({ off: lerp(0.028, 0.017, smooth(0, 0.5, t)), hw: 0.0068, w: k => both(both(strap, both(k, side, 0.75), smooth(0, 0.35, t)), WB, smooth(0.62, 1, t)) }));
    low.push({ p: V3(s * 0.124, long(0.61) + U, -0.185), n: V3(s, 0, -0.2).normalize(), w: WB, hw: 0.0068 }); band(low, 0.0028, mul(WEB, 0.9)); place(`side${S}`, low[4].p);
    // 버클과 늘어진 끈 꼬리
    band([-0.008, 0.008].map(d => ({ p: end.p.clone().add(V3(0, d, 0)).addScaledVector(out, 0.005), n: out, w: strap, hw: 0.0135 })), 0.0045, rgb('#5a5a64'));
    const T = [0, 0.03, 0.058, 0.09, 0.118].map((d, i) => ({ p: end.p.clone().add(V3(s * 0.002 * i, -d, 0)).addScaledVector(out, 0.007 + d * 0.16), n: out, w: [tail, tail, both(tail, tip, 0.5), tip, tip][i], hw: i === 4 ? 0.0078 : 0.0064 })); place(`tip${S}`, T[2].p); band(T, 0.0024, i => mul(WEB, i > 3 ? 1.5 : 1.05));
    // 후드 끈: 목에서 늘어져 걸을 때마다 흔들린다
    const cord: W = [[`cord${S}`, 1]], L = s > 0 ? 0.105 : 0.125, c0 = stick(torso, V3(s * 0.034, 0.915 + U, 0.08), V3(0, 0, 1), 0.009); place(`cord${S}`, c0.p);
    band([0, 0.03, 0.065, L - 0.02, L - 0.018, L].map((d, i) => { const q = V3(c0.p.x + s * d * 0.04, c0.p.y - d, 0), h = stick(torso, q, V3(0, 0, 1), 0.014); return { p: V3(q.x, q.y, Math.max(h.p.z, c0.p.z + d * 0.2)), n: V3(0, 0, 1), w: i ? cord : c0.w, hw: i > 3 ? 0.0062 : 0.0042 }; }), 0.0032, i => (i > 3 ? rgb('#c9c4b8') : rgb('#33333b')));
    for (const q of [-0.014, 0.014]) { const g = path(shorts, [[s * 0.15, 0.908 - U, q, s, 0, 0], [s * 0.15, 0.85 - U, q, s, 0, 0], [s * 0.16, 0.777 - U, q, s, 0, 0]], 5, () => ({ off: 0.0015, hw: 0.0055, w: k => k })); band(g, 0.0015, rgb('#ffffff')); }
  }
}

export interface Girl { root: THREE.Group; mesh: THREE.SkinnedMesh; bones: Bones }

export function createGirl(): Girl {
  const bones = {} as Bones, order: BoneName[] = [];
  const bone = (n: BoneName, parent: BoneName | null, x: number, y: number, z: number, rz = 0) => {
    const o = new THREE.Bone(); o.name = n; o.position.set(x * SC, y * SC, z * SC); o.rotation.z = rz; bones[n] = o; order.push(n); if (parent) bones[parent].add(o);
  };
  const D = D0;
  bone('hips', null, 0, D.hipY, 0); bone('spine', 'hips', 0, 0.08, 0); bone('chest', 'spine', 0, 0.11, 0);
  bone('neck', 'chest', 0, 0.145, -0.005); bone('head', 'neck', 0, 0.04, 0.005);
  bone('bag', 'chest', 0, 0.07, -0.12); bone('hood', 'chest', 0, 0.13, -0.07); bone('hair', 'head', 0, 0.142, -0.045); bone('key', 'bag', 0, 0, 0); bone('zipA', 'bag', 0, 0, 0); bone('zipB', 'bag', 0, 0, 0);
  for (const S of ['L', 'R'] as const) { bone(`strap${S}`, 'chest', 0, 0, 0); bone(`side${S}`, 'chest', 0, 0, 0); bone(`tail${S}`, `strap${S}`, 0, 0, 0); bone(`tip${S}`, `tail${S}`, 0, 0, 0); bone(`cord${S}`, 'chest', 0, 0, 0); } // 자리는 모양을 만든 뒤에 정한다
  for (const [S, s] of [['L', 1], ['R', -1]] as const) {
    bone(`clav${S}`, 'chest', s * 0.03, 0.11, 0); bone(`arm${S}`, `clav${S}`, s * 0.075, -0.012, 0, s * D.armBind);
    bone(`fore${S}`, `arm${S}`, 0, -D.arm, 0); bone(`hand${S}`, `fore${S}`, 0, -D.fore, 0);
    bone(`thigh${S}`, 'hips', s * D.hipX, -D.hipDrop, 0); bone(`shin${S}`, `thigh${S}`, 0, -D.thigh, 0);
    bone(`foot${S}`, `shin${S}`, 0, -D.shin, 0); bone(`toe${S}`, `foot${S}`, 0, -0.05, D.ball);
  }
  const root = new THREE.Group(); root.add(bones.hips); root.updateMatrixWorld(true);
  const m = new Poly(), { garment, shorts } = body(m); hair(m); gear(m, garment, shorts, (n, p) => { const o = bones[n]; o.position.copy(o.parent!.worldToLocal(p.clone().multiplyScalar(SC))); o.updateMatrixWorld(true); });
  const tex = new THREE.CanvasTexture(drawAtlas()); tex.magFilter = tex.minFilter = THREE.LinearFilter; tex.generateMipmaps = false; tex.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.SkinnedMesh(m.geometry(order), new THREE.MeshLambertMaterial({ map: tex, vertexColors: true })); mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false;
  root.add(mesh); mesh.bind(new THREE.Skeleton(order.map(n => bones[n]))); return { root, mesh, bones };
}
