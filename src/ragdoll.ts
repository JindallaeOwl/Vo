import * as THREE from 'three';
import type { Animator } from './animator';
import type { BoneName } from './girl';
import { DIM } from './girl';
import { clamp, damp, smooth } from './util';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), Q = () => new THREE.Quaternion();
const X = V(1), Y = V(0, 1), G = 10.5;
const a1 = V(), a2 = V(), a3 = V(), a4 = V(), a5 = V(), a6 = V(), b1 = Q(), b2 = Q(), b3 = Q();

interface Body { n: BoneName; m: number; /** 뼈 기준 무게중심 */ com: THREE.Vector3; I: THREE.Vector3; x: THREE.Vector3; q: THREE.Quaternion; v: THREE.Vector3; w: THREE.Vector3; px: THREE.Vector3; pq: THREE.Quaternion; pts: { p: THREE.Vector3; r: number }[]; nor: THREE.Vector3; mu: number; touch: number }
type Range = [number, number];
/** x: 앞뒤 굽힘, y: 비틀기, z: 벌리기 */
interface Joint { a: Body; b: Body; pa: THREE.Vector3; pb: THREE.Vector3; x: Range; y: Range; z: Range; goal: THREE.Quaternion; k: number }
export interface Muscle { spine: number; neck: number; arm: [number, number]; elbow: number; hip: [number, number]; knee: number; /** 좌우 다리, 팔을 어긋나게 */ skew: number; k: number }
export interface Env { ground: (x: number, z: number) => number; push: (p: { x: number; z: number }, r: number) => number; mu: (x: number, z: number) => number }

const rotvec = (q: THREE.Quaternion, o: THREE.Vector3) => { const f = q.w < 0 ? -1 : 1, s = Math.hypot(q.x, q.y, q.z); return s < 1e-7 ? o.set(0, 0, 0) : o.set(q.x, q.y, q.z).multiplyScalar((f * 2 * Math.atan2(s, Math.abs(q.w))) / s); };
const turn = (q: THREE.Quaternion, r: THREE.Vector3) => { const l = r.length(); if (l > 1e-9) q.premultiply(b3.setFromAxisAngle(a6.copy(r).divideScalar(l), l)).normalize(); };

/** 몸을 덩어리와 관절로 나눠 실제로 떨어뜨리고 부딪히게 한다 (XPBD) */
export class Ragdoll {
  bodies: Body[] = []; private J: Joint[] = []; private by = {} as Record<string, Body>; private rel: Record<string, THREE.Quaternion> = {}; private aux: [BoneName, THREE.Quaternion][] = []; private age = 0; private quiet = 0; private wall = 0; /** 땅에 닿은 채 돌 때 줄어드는 정도 */ drag = 3.2; /** 마찰 배율 */ grip = 1;
  onHit?: (p: THREE.Vector3, v: number) => void; private cool = 0;
  constructor(private anim: Animator, private env: Env) {
    const P = (x: number, y: number, z: number, r: number) => ({ p: V(x, y, z), r }), bone = (n: BoneName) => anim.bone(n);
    const add = (n: BoneName, m: number, com: THREE.Vector3, len: number, rad: number, pts: { p: THREE.Vector3; r: number }[]) => { const t = (m * (3 * rad * rad + len * len)) / 12 + m * 0.0012, y = 0.5 * m * rad * rad + m * 0.0012; const b: Body = { n, m, com, I: V(t, y, t), x: V(), q: bone(n).getWorldQuaternion(Q()), v: V(), w: V(), px: V(), pq: Q(), pts, nor: V(0, 1, 0), mu: 0.6, touch: 0 }; this.bodies.push(b); this.by[n] = b; return b; };
    add('hips', 11, V(0, 0.02, 0), 0.2, 0.12, [P(0.075, -0.02, -0.03, 0.1), P(-0.075, -0.02, -0.03, 0.1)]);
    add('chest', 18, V(0, 0.03, -0.04), 0.3, 0.14, [P(0.075, 0.07, 0.01, 0.085), P(-0.075, 0.07, 0.01, 0.085), P(0, -0.06, 0.02, 0.1), P(0.13, 0.05, -0.17, 0.05), P(-0.13, 0.05, -0.17, 0.05), P(0.13, -0.19, -0.16, 0.05), P(-0.13, -0.19, -0.16, 0.05)]);
    add('head', 5, V(0, 0.1, 0), 0.2, 0.11, [P(0, 0.115, 0.005, 0.125), P(0, 0.05, 0.05, 0.075)]);
    for (const S of ['L', 'R'] as const) {
      add(`arm${S}`, 2.2, V(0, -DIM.arm / 2, 0), DIM.arm, 0.045, [P(0, -DIM.arm, 0, 0.05)]);
      add(`fore${S}`, 1.7, V(0, -DIM.fore * 0.55, 0), DIM.fore + 0.08, 0.04, [P(0, -DIM.fore - 0.04, 0, 0.035)]);
      add(`thigh${S}`, 6, V(0, -DIM.thigh * 0.45, 0), DIM.thigh, 0.065, [P(0, -DIM.thigh * 0.5, 0, 0.065), P(0, -DIM.thigh, 0.005, 0.055)]);
      add(`shin${S}`, 4, V(0, -DIM.shin * 0.6, 0.01), DIM.shin, 0.055, [P(0, -DIM.shin * 0.5, 0, 0.045), P(0, -DIM.shin - 0.03, -0.03, 0.05), P(0, -DIM.shin - 0.09, 0.055, 0.045)]);
    }
    const j = (a: BoneName, b: BoneName, pa: THREE.Vector3, pb: THREE.Vector3, x: Range, y: Range, z: Range) => this.J.push({ a: this.by[a], b: this.by[b], pa: pa.sub(this.by[a].com), pb: pb.sub(this.by[b].com), x, y, z, goal: Q(), k: 0 });
    const cy = bone('chest').position.y / 2, hy = bone('head').position.clone().multiplyScalar(0.5);
    j('hips', 'chest', V(0, bone('spine').position.y + cy, 0), V(0, -cy, 0), [-0.35, 1.05], [-0.5, 0.5], [-0.4, 0.4]);
    j('chest', 'head', bone('neck').position.clone().add(hy), hy.clone().negate(), [-0.55, 0.75], [-0.8, 0.8], [-0.45, 0.45]);
    for (const [S, s] of [['L', 1], ['R', -1]] as const) {
      const r = (a: number, b: number): Range => (s > 0 ? [a, b] : [-b, -a]);
      j('chest', `arm${S}`, bone(`clav${S}`).position.clone().add(bone(`arm${S}`).position), V(), [-2.7, 0.7], r(-0.7, 0.7), r(0.12, 1.45));
      j(`arm${S}`, `fore${S}`, V(0, -DIM.arm, 0), V(), [-2.35, -0.06], [-0.4, 0.4], [-0.06, 0.06]);
      j('hips', `thigh${S}`, bone(`thigh${S}`).position.clone(), V(), [-2.05, 0.35], r(-0.35, 0.5), r(-0.08, 0.6));
      j(`thigh${S}`, `shin${S}`, V(0, -DIM.thigh, 0), V(), [0.05, 2.4], [-0.08, 0.08], [-0.05, 0.05]);
    }
    // 골반에서부터 관절을 따라 자리를 잡아, 시작할 때 관절이 어긋나 튀지 않게 한다
    const h = this.by.hips; h.x.copy(h.com).applyQuaternion(h.q).add(bone('hips').getWorldPosition(V()));
    for (const c of this.J) c.b.x.copy(c.pa).applyQuaternion(c.a.q).add(c.a.x).sub(a1.copy(c.pb).applyQuaternion(c.b.q));
    for (const n of ['spine', 'neck', 'head', 'chest', 'clavL', 'clavR', 'handL', 'handR', 'footL', 'footR', 'toeL', 'toeR'] as BoneName[]) this.aux.push([n, bone(n).quaternion.clone()]);
  }
  center(o = V()) { let m = 0; o.set(0, 0, 0); for (const b of this.bodies) { o.addScaledVector(b.x, b.m); m += b.m; } return o.divideScalar(m); }
  speed() { let e = 0, m = 0; for (const b of this.bodies) { e += b.m * (b.v.lengthSq() + 0.02 * b.w.lengthSq()); m += b.m; } return Math.sqrt(e / m); }
  hip(o = V()) { const h = this.by.hips; return o.copy(h.com).negate().applyQuaternion(h.q).add(h.x); }
  axis(n: BoneName, d: THREE.Vector3) { return d.clone().applyQuaternion(this.by[n].q); }
  at(n: BoneName) { return this.by[n].x; }
  /** 몸 전체에 속도와 회전을 준다 */
  launch(vel: THREE.Vector3, spin: THREE.Vector3) { const c = this.center(); for (const b of this.bodies) { b.v.copy(vel).add(a1.copy(spin).cross(a2.copy(b.x).sub(c))); b.w.copy(spin); } }
  /** 가로로 누워 미끄러질 때 몸을 틀어 굴러가려는 힘. 진행 방향으로 통나무처럼 돈다 */
  logroll(k: number, dt: number) {
    const c = this.by.chest, ax = this.axis('chest', Y); if (Math.abs(ax.y) > 0.6 || (c.touch < 0.3 && this.by.hips.touch < 0.3)) return; const v = V(), o = this.center(); let m = 0; for (const b of this.bodies) { v.addScaledVector(b.v, b.m); m += b.m; } v.divideScalar(m).setY(0); const sp = v.length(); if (sp < 0.5) return;
    const want = V(0, 1, 0).cross(v).divideScalar(0.19), t = clamp(want.dot(ax), -9, 9), f = 1 - Math.exp(-k * dt), side = Math.abs(ax.dot(want.clone().normalize())), add = ax.clone().multiplyScalar((t - c.w.dot(ax)) * f * side), cr = ax.clone().setY(0).normalize().cross(v.clone().normalize()).y; add.y -= ((ax.x * v.x + ax.z * v.z) / sp) * Math.sign(cr || 1) * 22 * dt; // 진행 방향에 가로로 눕게 돌린다
    for (const b of this.bodies) { b.w.add(add); b.v.add(a1.copy(add).cross(a2.copy(b.x).sub(o))); }
  }
  flex(m: Muscle, dt: number) {
    const set = (i: number, x: number, y: number, z: number, k: number) => { const c = this.J[i]; b1.setFromAxisAngle(Y, y).multiply(b2.setFromAxisAngle(a1.set(0, 0, 1), z)).multiply(b2.setFromAxisAngle(X, x)); c.goal.slerp(b1, 1 - Math.exp(-14 * dt)); c.k = damp(c.k, k * m.k, 10, dt); };
    set(0, m.spine, 0, 0, 90); set(1, m.neck, 0, 0, 14);
    for (const [i, s] of [[2, 1], [6, -1]]) { set(i, m.arm[0] + s * m.skew * 0.35, 0, s * m.arm[1], 12); set(i + 1, m.elbow, 0, 0, 7); set(i + 2, m.hip[0] - s * m.skew * 0.4, 0, s * m.hip[1], 55); set(i + 3, m.knee - s * m.skew * 0.3, 0, 0, 32); }
  }
  private winv(b: Body, n: THREE.Vector3) { const l = a5.copy(n).applyQuaternion(b2.copy(b.q).conjugate()); return (l.x * l.x) / b.I.x + (l.y * l.y) / b.I.y + (l.z * l.z) / b.I.z; }
  private kick(b: Body, r: THREE.Vector3, p: THREE.Vector3, s: number) { b.x.addScaledVector(p, s / b.m); const l = a4.copy(r).cross(p).multiplyScalar(s); this.twist(b, l); }
  /** 각운동량만큼 돌린다 */
  private twist(b: Body, l: THREE.Vector3) { l.applyQuaternion(b2.copy(b.q).conjugate()); l.set(l.x / b.I.x, l.y / b.I.y, l.z / b.I.z).applyQuaternion(b.q); turn(b.q, l); }
  private bend(c: Joint, err: THREE.Vector3, soft: number) { const th = err.length(); if (th < 1e-6) return; const n = a3.copy(err).divideScalar(th).clone(), w = this.winv(c.a, n) + this.winv(c.b, n), l = th / (w + soft); this.twist(c.b, a4.copy(n).multiplyScalar(l)); this.twist(c.a, a4.copy(n).multiplyScalar(-l)); }
  step(dt: number) {
    this.age += dt; this.cool -= dt; const N = Math.max(4, Math.round(dt / 0.0018)), h = dt / N, env = this.env; let hit = 0, hitAt: Body | null = null;
    for (const b of this.bodies) { const e = 0.06, x = b.x.x, z = b.x.z; b.nor.set(env.ground(x - e, z) - env.ground(x + e, z), 2 * e, env.ground(x, z - e) - env.ground(x, z + e)); if (b.nor.y < 0.5 * b.nor.length()) b.nor.set(0, 1, 0); b.nor.normalize(); b.mu = env.mu(x, z) * this.grip; }
    for (let k = 0; k < N; k++) {
      for (const b of this.bodies) { b.px.copy(b.x); b.pq.copy(b.q); b.v.y -= G * h; b.x.addScaledVector(b.v, h); turn(b.q, a1.copy(b.w).multiplyScalar(h)); b.touch *= 0.98; }
      for (const c of this.J) {
        // 관절 각도: 한계를 넘으면 되돌리고, 근육은 목표 자세로 부드럽게 당긴다
        const rel = b1.copy(c.a.q).conjugate().multiply(c.b.q).clone(); if (rel.w < 0) rel.set(-rel.x, -rel.y, -rel.z, -rel.w);
        const tx = 2 * Math.atan2(rel.x, rel.w), tw = b2.setFromAxisAngle(X, tx).clone(), sw = rotvec(rel.clone().multiply(b3.copy(tw).conjugate()), a1), nx = clamp(tx, c.x[0], c.x[1]), ny = clamp(sw.y, c.y[0], c.y[1]), nz = clamp(sw.z, c.z[0], c.z[1]);
        if (nx !== tx || ny !== sw.y || nz !== sw.z) { const to = Q(); turn(to, a2.set(0, ny, nz)); to.multiply(b2.setFromAxisAngle(X, nx)); const e = rotvec(c.a.q.clone().multiply(to).multiply(b2.copy(c.b.q).conjugate()), V()); this.bend(c, e.clampLength(0, 4 * h + 0.02), 0.5 / (h * h) / 4000); }
        if (c.k > 0.01) { const e = rotvec(c.a.q.clone().multiply(c.goal).multiply(b2.copy(c.b.q).conjugate()), V()); this.bend(c, e.clampLength(0, 1.2), 1 / (c.k * h * h)); }
      }
      for (let it = 0; it < 2; it++) for (const c of this.J) {
        const ra = c.pa.clone().applyQuaternion(c.a.q), rb = c.pb.clone().applyQuaternion(c.b.q), d = ra.clone().add(c.a.x).sub(rb).sub(c.b.x), l = d.length(); if (l < 1e-7) continue; d.divideScalar(l);
        const w = 1 / c.a.m + 1 / c.b.m + this.winv(c.a, a1.copy(ra).cross(d)) + this.winv(c.b, a1.copy(rb).cross(d)), s = l / w; this.kick(c.a, ra, d, -s); this.kick(c.b, rb, d, s);
      }
      for (const b of this.bodies) for (const c of b.pts) {
        const r = a1.copy(c.p).sub(b.com).applyQuaternion(b.q).clone(), p = r.clone().add(b.x), pen = (env.ground(p.x, p.z) - p.y) * b.nor.y + c.r; if (pen <= 0) continue;
        const was = c.p.clone().sub(b.com).applyQuaternion(b.pq).add(b.px), mv = p.sub(was), into = Math.max(0, -mv.dot(b.nor)), fix = Math.min(pen, into + 1.2 * h); if (into / h > hit) { hit = into / h; hitAt = b; } b.touch = 1;
        const w = 1 / b.m + this.winv(b, a2.copy(r).cross(b.nor)); this.kick(b, r, b.nor, fix / w);
        const tv = mv.addScaledVector(b.nor, -mv.dot(b.nor)), tl = tv.length(); if (tl > 1e-8) { tv.divideScalar(tl); const wt = 1 / b.m + this.winv(b, a2.copy(r).cross(tv)); this.kick(b, r, tv, -Math.min(tl / wt, (b.mu * fix) / w)); }
      }
      for (const b of this.bodies) { b.v.copy(b.x).sub(b.px).divideScalar(h); rotvec(b1.copy(b.q).multiply(b2.copy(b.pq).conjugate()), b.w).divideScalar(h); b.w.multiplyScalar(Math.exp(-h * (0.4 + this.drag * b.touch))).clampLength(0, 22); b.v.clampLength(0, 14); }
      for (const c of this.J) { const d = a1.copy(c.b.w).sub(c.a.w), f = 1 - Math.exp(-h * 9), t = c.a.m / (c.a.m + c.b.m); c.b.w.addScaledVector(d, -f * t); c.a.w.addScaledVector(d, f * (1 - t)); }
    }
    // 벽과 물건
    for (const b of this.bodies) { const q = { x: b.x.x, z: b.x.z }; if (env.push(q, b.m > 4.5 ? 0.13 : 0.07) > 0) { const n = a1.set(q.x - b.x.x, 0, q.z - b.x.z), l = n.length(); if (l < 1e-5) continue; n.divideScalar(l); b.x.addScaledVector(n, Math.min(l, 0.05 + 2 * dt)); const vn = b.v.dot(n); if (vn < 0) { b.v.addScaledVector(n, -1.2 * vn); if (-vn > this.wall) this.wall = -vn; } } }
    if (this.wall > hit) hit = this.wall; this.wall = 0; if (hit > 1.3 && this.cool < 0) { this.cool = 0.13; this.onHit?.((hitAt ?? this.by.hips).x.clone(), hit); }
    this.quiet = this.speed() < 0.32 ? this.quiet + dt : 0;
  }
  get still() { return this.quiet > 0.3 || this.age > 5; }
  /** 계산한 몸을 뼈에 옮긴다. rootQ: 캐릭터 뿌리의 회전 */
  write(rootP: THREE.Vector3, rootQ: THREE.Quaternion) {
    const B = (n: BoneName) => this.anim.bone(n), k = smooth(0, 0.28, this.age), inv = rootQ.clone().invert(), I = Q(), rel = (a: string, b: string) => this.by[a].q.clone().conjugate().multiply(this.by[b].q);
    B('hips').position.copy(this.hip().sub(rootP).applyQuaternion(inv)); B('hips').quaternion.copy(inv).multiply(this.by.hips.q);
    const sp = I.clone().slerp(rel('hips', 'chest'), 0.5), nk = I.clone().slerp(rel('chest', 'head'), 0.5), want: Partial<Record<BoneName, THREE.Quaternion>> = { spine: sp, chest: sp, neck: nk, head: nk, footL: this.foot('shinL'), footR: this.foot('shinR'), handL: Q().setFromAxisAngle(X, -0.15), handR: Q().setFromAxisAngle(X, -0.15) };
    for (const [n, q0] of this.aux) B(n).quaternion.copy(q0).slerp(want[n] ?? I, k);
    for (const S of ['L', 'R'] as const) { const cq = B(`chest`).quaternion.clone().premultiply(B('spine').quaternion).premultiply(this.by.hips.q).multiply(B(`clav${S}`).quaternion); B(`arm${S}`).quaternion.copy(cq.invert()).multiply(this.by[`arm${S}`].q); B(`fore${S}`).quaternion.copy(rel(`arm${S}`, `fore${S}`)); B(`thigh${S}`).quaternion.copy(rel('hips', `thigh${S}`)); B(`shin${S}`).quaternion.copy(rel(`thigh${S}`, `shin${S}`)); }
  }
  /** 정강이 앞쪽이 바닥을 보면 발끝을 뻗는다 */
  private foot(n: BoneName) { return Q().setFromAxisAngle(X, 0.35 + 0.95 * smooth(0.1, 0.9, -this.axis(n, V(0, 0, 1)).y)); }
  /** 지금 뼈 자세에서 땅에 가장 깊이 묻힌 정도 */
  sunk() { let y = 0; for (const b of this.bodies) { const o = this.anim.bone(b.n); for (const c of b.pts) { o.localToWorld(a1.copy(c.p)); y = Math.max(y, this.env.ground(a1.x, a1.z) + c.r * 0.9 - a1.y); } } return y; }
}
