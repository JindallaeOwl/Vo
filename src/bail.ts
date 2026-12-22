import * as THREE from 'three';
import type { AnimInput, Animator } from './animator';
import type { BoneName } from './girl';
import { DIM } from './girl';
import { TAU, clamp, curve, damp, lerp, smooth } from './util';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), Q = () => new THREE.Quaternion();
const X = V(1), Y = V(0, 1), Z = V(0, 0, 1), G = 10.5, tmp = V();
export type Bail = 'step' | 'roll' | 'side' | 'slide';
export interface Env { ground: (x: number, z: number) => number; push: (p: { x: number; z: number }, r: number) => number; ice: (x: number, z: number) => boolean }

/** 자세 하나. 각도는 라디안, 팔다리는 앞이 음수 */
interface Key { /** 언제 */ t: number; /** 몸 전체가 구른 각도 */ th: number; /** 앞으로 숙임 */ pitch?: number; /** 어깨 쪽으로 기울임 */ lean?: number; tw?: number; sp: number; nk: number; aL: [number, number, number]; aR: [number, number, number]; lL: [number, number]; lR: [number, number]; open?: number; /** 가까운 다리를 바깥으로 돌려 눕히는 정도 */ out?: number; /** 발바닥이 땅을 향하는 정도 */ flat: number }
const CH = ['th', 'pitch', 'lean', 'tw', 'sp', 'nk', 'aL0', 'aL1', 'aL2', 'aR0', 'aR1', 'aR2', 'lL0', 'lL1', 'lR0', 'lR1', 'open', 'out', 'flat'] as const;
type Pose = Record<(typeof CH)[number], number>;
const flatten = (k: Key): Pose => ({ th: k.th, pitch: k.pitch ?? 0, lean: k.lean ?? 0, tw: k.tw ?? 0, sp: k.sp, nk: k.nk, aL0: k.aL[0], aL1: k.aL[1], aL2: k.aL[2], aR0: k.aR[0], aR1: k.aR[1], aR2: k.aR[2], lL0: k.lL[0], lL1: k.lL[1], lR0: k.lR[0], lR1: k.lR[1], open: k.open ?? 0.1, out: k.out ?? 0, flat: k.flat });
const track = (...ks: Key[]) => { const f = ks.map(flatten), c = Object.fromEntries(CH.map(n => [n, curve(...ks.map((k, i) => [k.t, f[i][n]] as [number, number]))])) as Record<string, (t: number) => number>; return (t: number) => Object.fromEntries(CH.map(n => [n, c[n](t)])) as Pose; };

// 왼쪽 어깨로 구르는 모양을 기준으로 만든다. 오른쪽은 좌우를 바꿔 쓴다
const LAND: Key = { t: 0, th: 0.32, sp: 0.35, nk: -0.05, aL: [-0.7, 0.45, -0.7], aR: [-0.5, 0.55, -0.7], lL: [-1.15, 1.35], lR: [-0.75, 1.25], flat: 1 };
/** 발판을 차고 몸을 띄운다 */
const LEAP = track({ t: 0, th: 0.12, sp: 0.3, nk: 0, aL: [-0.8, 0.3, -0.9], aR: [-0.8, 0.3, -0.9], lL: [-0.75, 1.25], lR: [-0.75, 1.25], flat: 1 }, { t: 0.3, th: 0.16, sp: 0.02, nk: -0.05, aL: [-1.5, 0.75, -0.5], aR: [-1, 0.85, -0.5], lL: [-0.75, 0.9], lR: [0.15, 0.5], flat: 0.2 }, { t: 0.65, th: 0.18, sp: 0.15, nk: 0.05, aL: [-1.1, 0.85, -0.55], aR: [-0.8, 0.9, -0.55], lL: [-1.1, 1.05], lR: [-0.5, 1.15], flat: 0.7 }, { t: 1, th: 0.25, sp: 0.25, nk: 0, aL: [-0.8, 0.6, -0.6], aR: [-0.6, 0.7, -0.6], lL: [-0.75, 0.7], lR: [-0.35, 0.65], flat: 1 });
const UP: Key = { t: 1, th: TAU + 0.36, sp: 0.22, nk: -0.12, aL: [-0.15, 0.25, -1.1], aR: [-0.7, 0.25, -1.2], lL: [-0.95, 1.05], lR: [-0.05, 0.75], flat: 1 };
/** 앞구르기: 손 → 어깨 → 등 → 엉덩이 → 발 */
const ROLL = track(LAND,
  { t: 0.17, th: 1.05, lean: 0.15, tw: 0.2, sp: 0.75, nk: 0.35, aL: [-1.9, 0.35, -0.75], aR: [-2.2, 0.3, -0.35], lL: [-1.35, 1.35], lR: [-0.95, 1.05], flat: 0.7 },
  { t: 0.34, th: 2.35, lean: 0.55, tw: 0.4, sp: 0.95, nk: 0.8, aL: [-1.5, 0.3, -1.5], aR: [-1.7, 0.4, -0.9], lL: [-1.5, 1.35], lR: [-1.15, 1], flat: 0 },
  { t: 0.53, th: 3.85, lean: 0.4, tw: 0.3, sp: 0.95, nk: 0.8, aL: [-1.1, 0.25, -1.8], aR: [-1.1, 0.35, -1.5], lL: [-1.95, 2.05], lR: [-1.75, 1.75], flat: 0 },
  { t: 0.7, th: 5.1, lean: 0.15, tw: 0.1, sp: 0.85, nk: 0.55, aL: [-1.1, 0.25, -1.2], aR: [-1.1, 0.3, -1.1], lL: [-1.95, 2.25], lR: [-1.95, 2.3], flat: 0.5 },
  { t: 0.85, th: TAU + 0.05, sp: 0.7, nk: 0.05, aL: [-1.15, 0.3, -0.7], aR: [-0.9, 0.35, -0.8], lL: [-1.8, 1.95], lR: [-1.35, 2.15], flat: 1 }, UP);
/** 옆구르기: 몸을 말고 어깨 → 등 → 반대쪽 어깨 → 무릎 */
const SIDE = track({ ...LAND, th: 0, pitch: 0.32 },
  { t: 0.17, th: 0.6, pitch: 0.6, sp: 0.8, nk: 0.45, aL: [-1.3, 0.35, -1.1], aR: [-1.1, 0.2, -1.8], lL: [-1.7, 1.95], lR: [-1.6, 1.9], flat: 0.5 },
  { t: 0.34, th: 1.75, pitch: 0.45, sp: 0.9, nk: 0.65, aL: [-1.1, 0.15, -2.1], aR: [-1.1, 0.15, -2.1], lL: [-1.85, 2.1], lR: [-1.8, 2.05], flat: 0 },
  { t: 0.52, th: 3.14, pitch: 0.2, sp: 0.85, nk: 0.7, aL: [-1.1, 0.15, -2.1], aR: [-1.1, 0.15, -2.1], lL: [-1.85, 2.1], lR: [-1.85, 2.1], flat: 0 },
  { t: 0.7, th: 4.55, pitch: 0.4, sp: 0.85, nk: 0.55, aL: [-1.1, 0.2, -1.9], aR: [-1.4, 0.4, -1], lL: [-1.8, 2.1], lR: [-1.8, 2], flat: 0.2 },
  { t: 0.86, th: 5.85, pitch: 0.55, sp: 0.65, nk: 0.05, aL: [-1, 0.3, -0.9], aR: [-1.1, 0.5, -0.5], lL: [-1.55, 1.95], lR: [-1.55, 1.75], flat: 1 }, { ...UP, th: TAU, pitch: 0.36 });
/** 발부터 미끄러지기: 한 다리는 뻗고 한 다리는 접고, 손으로 짚는다 */
const SLIDE = track({ ...LAND, th: 0.1 },
  { t: 0.24, th: -0.45, lean: 0.25, sp: 0.4, nk: 0.15, aL: [0.35, 0.75, -0.5], aR: [-1, 0.9, -0.6], lL: [-1.25, 1.95], lR: [-1.35, 0.7], out: 0.75, flat: 0.4 },
  { t: 0.42, th: -0.68, lean: 0.34, sp: 0.42, nk: 0.35, aL: [0.75, 0.6, -0.35], aR: [-1.15, 0.95, -0.55], lL: [-0.85, 2], lR: [-0.95, 0.25], out: 1.3, flat: 0 },
  { t: 0.62, th: -0.6, lean: 0.3, sp: 0.45, nk: 0.3, aL: [0.7, 0.6, -0.4], aR: [-1.05, 0.9, -0.6], lL: [-0.92, 2], lR: [-1, 0.3], out: 1.3, flat: 0 },
  { t: 0.82, th: 0.25, lean: 0.08, sp: 0.6, nk: 0, aL: [-0.5, 0.45, -0.5], aR: [-1.3, 0.5, -0.6], lL: [-1.2, 2.1], lR: [-1.75, 1.75], out: 0.25, flat: 1 }, { ...UP, th: 0.36, lL: [-0.05, 0.75], lR: [-0.95, 1.05] });

/** 땅에 닿을 수 있는 곳: 뼈, 뼈 기준 위치, 두께 */
const PTS: [BoneName, THREE.Vector3, number][] = [['hips', V(0.075, -0.02, -0.03), 0.095], ['hips', V(-0.075, -0.02, -0.03), 0.095], ['chest', V(0.085, 0.07, 0), 0.08], ['chest', V(-0.085, 0.07, 0), 0.08], ['chest', V(0.1, 0.05, -0.17), 0.05], ['chest', V(-0.1, 0.05, -0.17), 0.05], ['chest', V(0.1, -0.19, -0.16), 0.05], ['chest', V(-0.1, -0.19, -0.16), 0.05], ['head', V(0, 0.115, 0.005), 0.12]];
for (const S of ['L', 'R'] as const) PTS.push([`fore${S}`, V(), 0.045], [`hand${S}`, V(0, -0.045, 0), 0.03], [`shin${S}`, V(0, 0, 0.005), 0.055], [`foot${S}`, V(0, -DIM.ankle, DIM.heel), 0], [`foot${S}`, V(0, -DIM.ankle, DIM.ball + 0.03), 0]);

/** 달리는 킥보드에서 스스로 뛰어내린다. 착지한 힘으로 구르거나 미끄러지고, 그대로 일어나 달려 나간다 */
export class BailOut {
  t = 0; done = false; /** 골반 위치 */ c = V(); yaw: number; /** 남은 속도 */ v: number; phase: 'push' | 'air' | 'ground' = 'push'; p = 0;
  onHit?: (p: THREE.Vector3, v: number) => void;
  private gv = 0; private vy = 0; private vs: number; private dir: number; private yaw0: number; private air = 0; private flight = 0.4; private m: 1 | -1; private rel: THREE.Vector3[] = []; private beat = 0; private y0 = 0; private spin = 0; private lag = 0;
  static last: Bail | null = null;
  static pick(speed: number, steer: number, braking: boolean, ice: boolean): Bail {
    if (speed < 3.1) return (BailOut.last = 'step'); const w: Record<string, number> = { roll: 1, side: 0.6, slide: 0.5 }; if (Math.abs(steer) > 0.16) w.side += 4; if (braking) w.slide += 1.5; if (ice) w.slide += 6;
    if (BailOut.last && w[BailOut.last]) w[BailOut.last] *= 0.3; let x = Math.random() * (w.roll + w.side + w.slide), out: Bail = 'roll'; for (const k in w) { x -= w[k]; if (x <= 0) { out = k as Bail; break; } } return (BailOut.last = out);
  }
  /** side: 뛰어내리는 쪽(왼쪽 +1) */
  constructor(private anim: Animator, yaw: number, speed: number, private side: number, private env: Env, readonly kind: Bail, private carry: () => THREE.Vector3) {
    this.yaw = this.yaw0 = yaw; this.v = speed; this.vs = side * 1.5; this.dir = yaw + side * (kind === 'side' ? 0.4 : 0.12); this.m = side > 0 ? 1 : -1; anim.bone('hips').getWorldPosition(this.c); this.y0 = this.c.y - carry().y;
    if (kind === 'side') this.spin = -side * 1.15; // 몸을 옆으로 돌려 어깨부터 구른다
  }
  private floor(x: number, z: number) { return this.env.ground(x, z); }
  /** 자세를 뼈에 옮긴다. 골반은 this.c에 둔다 */
  private write(k: Pose, axis: THREE.Vector3) {
    const B = (n: BoneName) => this.anim.bone(n), m = this.m, root = B('hips').parent!, inv = root.quaternion.clone().invert(), yq = Q().setFromAxisAngle(Y, this.yaw), ex = (x: number, y: number, z: number) => Q().setFromAxisAngle(Y, y).multiply(Q().setFromAxisAngle(Z, z)).multiply(Q().setFromAxisAngle(X, x));
    const hq = yq.clone().multiply(Q().setFromAxisAngle(axis, k.th * (axis === X ? 1 : -this.m))).multiply(Q().setFromAxisAngle(X, k.pitch)).multiply(Q().setFromAxisAngle(Z, -m * k.lean)).multiply(Q().setFromAxisAngle(Y, -m * k.tw));
    B('hips').quaternion.copy(inv).multiply(hq); B('hips').position.copy(this.c).sub(root.position).applyQuaternion(inv); for (const n of ['spine', 'chest'] as const) B(n).quaternion.setFromAxisAngle(X, k.sp / 2); for (const n of ['neck', 'head'] as const) B(n).quaternion.setFromAxisAngle(X, k.nk / 2);
    for (const [S, s] of [['L', 1], ['R', -1]] as const) {
      const near = s === m, a = near ? [k.aL0, k.aL1, k.aL2] : [k.aR0, k.aR1, k.aR2], l = near ? [k.lL0, k.lL1] : [k.lR0, k.lR1];
      B(`clav${S}`).quaternion.identity(); B(`arm${S}`).quaternion.copy(ex(a[0], 0, s * a[1])); B(`fore${S}`).quaternion.copy(ex(a[2], -s * 0.2, 0)); B(`hand${S}`).quaternion.copy(ex(-0.15, 0, 0)); B(`thigh${S}`).quaternion.copy(ex(l[0], 0, s * k.open)); if (near && k.out) B(`thigh${S}`).quaternion.multiply(Q().setFromAxisAngle(Y, s * k.out)); B(`shin${S}`).quaternion.copy(ex(l[1], 0, 0)); B(`toe${S}`).quaternion.identity();
      const sq = hq.clone().multiply(B(`thigh${S}`).quaternion).multiply(B(`shin${S}`).quaternion), rest = ex(0.45, 0, 0), flat = sq.invert().multiply(Q().setFromAxisAngle(Y, this.yaw + s * 0.12)); B(`foot${S}`).quaternion.copy(rest).slerp(flat, clamp(k.flat));
    }
    root.updateMatrixWorld(true);
  }
  /** 땅까지의 가장 짧은 거리와 그 지점 */
  private touch() { let y = 1e9, i0 = 0; const rel = PTS.map(([n, o], i) => { const p = this.anim.bone(n).localToWorld(tmp.copy(o)).clone(), d = p.y - PTS[i][2] - this.floor(p.x, p.z); if (d < y) { y = d; i0 = i; } return p.sub(this.c); }); return { y, i: i0, rel }; }
  private move(x: number, z: number, dt: number) { this.c.x += x; this.c.z += z; const o = { x: this.c.x, z: this.c.z }; if (this.env.push(o, 0.28) > 0) { this.c.x = o.x; this.c.z = o.z; this.v = Math.max(0.6, this.v * Math.exp(-7 * dt)); } }
  step(dt: number): AnimInput { this.t += dt; const root = this.anim.bone('hips').parent!; return { pos: V(this.c.x, this.floor(this.c.x, this.c.z), this.c.z), yaw: this.yaw0, speed: 0, ground: this.env.ground, pose: { ride: 1, tumble: true, over: () => { root.updateMatrixWorld(true); this.solve(dt); } } }; }
  private solve(dt: number) {
    const f = V(Math.sin(this.dir), 0, Math.cos(this.dir)), r = V(Math.cos(this.yaw0), 0, -Math.sin(this.yaw0));
    if (this.phase === 'push') { // 발판 위에서 무릎을 굽혔다 찬다
      const k = clamp(this.t / 0.13), o = this.carry(); this.c.set(lerp(this.c.x, o.x, 0.6), o.y + this.y0 - 0.13 * Math.sin((k * Math.PI) / 2), lerp(this.c.z, o.z, 0.6)); this.write(LEAP(0), X); if (k >= 1) { this.phase = 'air'; this.vy = 1.9 + this.v * 0.05; this.flight = (this.vy + Math.sqrt(this.vy ** 2 + 2 * G * 0.24)) / G; } return;
    }
    if (this.phase === 'air') {
      this.air += dt; const k = clamp(this.air / this.flight); this.vy -= G * dt; this.c.y += this.vy * dt; this.move((f.x * this.v + r.x * this.vs) * dt, (f.z * this.v + r.z * this.vs) * dt, dt); this.yaw = this.yaw0 + (this.dir - this.yaw0 + this.spin) * smooth(0.1, 1, k); this.write(LEAP(k), X); const g = this.touch();
      if (g.y <= 0 && this.vy < 0) { this.c.y -= g.y; this.write(LEAP(k), X); this.phase = 'ground'; this.gv = this.v; this.onHit?.(V(this.c.x, this.floor(this.c.x, this.c.z), this.c.z), 1.6); this.rel = this.touch().rel; this.lag = 1; if (this.kind === 'step') { this.v *= 0.9; this.done = true; } } return;
    }
    // 땅: 닿은 점이 제자리에 있도록 몸을 옮긴다. 그래서 헛돌거나 떠서 돌지 않는다
    const slide = this.kind === 'slide', ice = this.env.ice(this.c.x, this.c.z), T = slide ? 1.15 : clamp(1.14 - this.v * 0.045, 0.8, 1); let rate = 1 / T;
    if (slide && this.p > 0.42 && this.p < 0.62) rate *= clamp(1.5 - this.v * 0.17, 0.45, 1.2); this.p = Math.min(1, this.p + rate * dt); const p = this.p, axis = this.kind === 'side' ? Z : X, at = (q: number, l: number) => { const key = slide ? SLIDE(q) : this.kind === 'side' ? SIDE(q) : ROLL(q); if (l > 0) { const land = LEAP(1), w = l * l; for (const n of CH) key[n] = lerp(key[n], n === 'th' && this.kind === 'side' ? 0 : n === 'pitch' && this.kind === 'side' ? land.th : land[n], w); } return key; };
    const dl = dt / 0.16, dp = rate * dt; this.lag -= dl;
    // 앞뒤 몇 프레임의 높이를 함께 봐서, 엉덩이에서 발로 옮겨 디딜 때 몸이 튀지 않게 한다
    const hs: number[] = [], y0 = this.c.y; for (let j = -4; j <= 4; j++) { this.write(at(clamp(p + j * dp), Math.min(1, this.lag - j * dl)), axis); hs.push(y0 - this.touch().y); } const W = [1, 2, 3, 4, 5, 4, 3, 2, 1]; let high = 0; W.forEach((w, i) => (high += (hs[i] * w) / 25)); const key = at(p, this.lag);
    if (this.kind === 'side') this.yaw = this.yaw0 + this.dir - this.yaw0 + this.spin * (1 - smooth(0.72, 1, p));
    this.write(key, axis); const g = this.touch(), d = tmp.set(0, 0, 0); let n = 0; const old = this.rel; g.rel.forEach((q, i) => { const w = Math.max(0, 0.03 - (q.y - g.rel[g.i].y + PTS[g.i][2] - PTS[i][2])) / 0.03; if (w > 0 && old[i]) { d.addScaledVector(old[i], w).addScaledVector(q, -w); n += w; } }); if (n) d.divideScalar(n);
    this.v = Math.max(1.5, this.v - (slide ? (ice ? 1.2 : 3.4) : 2.1) * dt); const free = slide ? 1 - smooth(0.7, 0.95, p) * 0.6 : 0.45, hold = d.x * f.x + d.z * f.z, go = (this.gv = damp(this.gv, lerp(clamp(hold / dt, 0, 7), this.v, free), 13, dt)) * dt; this.vs *= Math.exp(-6 * dt); this.move(f.x * go + r.x * this.vs * dt, f.z * go + r.z * this.vs * dt, dt);
    this.rel = g.rel; const want = Math.max(high, hs[4] - 0.025) + this.floor(this.c.x, this.c.z) - this.floor(this.c.x - f.x * go, this.c.z - f.z * go); const e = want - this.c.y, A = 165, vt = Math.sign(e) * Math.min(Math.abs(e) / dt, Math.sqrt(2 * A * Math.abs(e))); this.vy += clamp(vt - this.vy, -A * dt, A * dt); this.c.y += this.vy * dt; this.write(key, axis); // 충격을 두세 프레임에 나눠 받는다
    const part = Math.floor(p * 6); if (part > this.beat && part < 5) { this.beat = part; this.onHit?.(V(this.c.x, this.floor(this.c.x, this.c.z), this.c.z), part === 2 ? 1.5 : 0.7); }
    if (p >= 1) { this.v = Math.min(this.gv, 3.6); this.done = true; }
  }
}
