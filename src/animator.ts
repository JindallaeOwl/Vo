import * as THREE from 'three';
import { Bones, BoneName, DIM, Girl } from './girl';
import { Spring, TAU, angDiff, clamp, curve, damp, ease, frac, lerp, smooth } from './util';

/* 모든 동작을 매 프레임 계산한다.
   발 궤적을 먼저 정하고 → 골반 높이 → 다리 IK → 상체 → 팔 → 흔들리는 부속 순서. */

export interface GaitParams { stride: number; duty: number; front: number; bob: number; drop: number; sway: number; hipYaw: number; hipRoll: number; lean: number; arm: number; elbow: number; twist: number; feetX: number }
/** 테스트 화면(#studio)의 슬라이더가 바꾸는 값 */
export const TUNE: { walk: GaitParams; run: GaitParams; sprint: GaitParams } = {
  walk: { stride: 1.37, duty: 0.53, front: 0.42, bob: 0.021, drop: 0.04, sway: 0.02, hipYaw: 0.11, hipRoll: 0.035, lean: 0.05, arm: 0.37, elbow: 0.41, twist: 0.2, feetX: 0.076 },
  run: { stride: 2.6, duty: 0.25, front: 0.35, bob: 0.042, drop: 0.045, sway: 0.016, hipYaw: 0.12, hipRoll: 0.07, lean: 0.2, arm: 0.78, elbow: 1.7, twist: 0.21, feetX: 0.066 },
  sprint: { stride: 3.35, duty: 0.205, front: 0.35, bob: 0.042, drop: 0.052, sway: 0.014, hipYaw: 0.12, hipRoll: 0.07, lean: 0.36, arm: 1.05, elbow: 1.62, twist: 0.2, feetX: 0.05 },
};
const K = {
  walk: { pitchSt: curve([0, 0.26], [0.12, 0], [0.48, 0], [0.67, -0.33], [0.85, -0.66], [1, -0.78]), pitchSw: curve([0, -0.78], [0.12, -0.72], [0.28, -0.34], [0.42, 0.02], [0.58, 0.22], [1, 0.26]), y: curve([0, 0], [0.08, 0.03], [0.22, 0.115], [0.36, 0.09], [0.56, 0.038], [0.84, 0.026], [0.96, 0.004], [1, 0]) },
  run: { pitchSt: curve([0, 0.1], [0.18, 0], [0.38, -0.08], [0.65, -0.5], [1, -1.2]), pitchSw: curve([0, -1.2], [0.1, -1.44], [0.22, -1.5], [0.36, -1.08], [0.5, -0.36], [0.64, 0.18], [0.78, 0.26], [1, 0.1]), y: curve([0, 0], [0.06, 0.045], [0.22, 0.27], [0.36, 0.2], [0.52, 0.085], [0.7, 0.06], [0.87, 0.035], [0.97, 0.005], [1, 0]) },
  sprint: { pitchSt: curve([0, 0.08], [0.14, 0], [0.32, -0.08], [0.65, -0.6], [1, -1.28]), pitchSw: curve([0, -1.28], [0.12, -1.5], [0.24, -1.52], [0.38, -1.05], [0.52, -0.36], [0.66, 0.18], [0.8, 0.26], [1, 0.08]), y: curve([0, 0], [0.06, 0.05], [0.22, 0.3], [0.36, 0.23], [0.52, 0.11], [0.7, 0.07], [0.86, 0.04], [0.97, 0.006], [1, 0]) },
};

/** 공중에서 발이 나가는 길. 양 끝의 속도(m)를 땅에 붙은 발과 맞춰서 떼고 디딜 때 튀지 않는다 */
const swingZ = (s: number, m: number) => s * s * (3 - 2 * s) + m * s * (1 - s) * (1 - 2 * s);

export interface HandGoal { pos: THREE.Vector3; w: number }
export interface Pose { // 상호작용, 운전용 덮어쓰기
  handL?: HandGoal; handR?: HandGoal; footL?: HandGoal; footR?: HandGoal; look?: { pos: THREE.Vector3; w: number }; sit?: number; /** 킥보드 위에 선 정도 */ ride?: number; /** 구르는 중: 골반을 땅에 맞추지 않는다 */ tumble?: boolean; /** 다 계산한 뒤 뼈를 직접 덮어쓴다(물리) */ over?: () => void; /** 몸이 기울어도 발바닥은 수평 */ flat?: number; nod?: number; pitch?: number; crouch?: number;
}
export interface AnimInput { pos: THREE.Vector3; yaw: number; speed: number; ground: (x: number, z: number) => number; up?: THREE.Quaternion; pose?: Pose; idleGestures?: boolean }

interface Foot { s: number; n: 'L' | 'R'; base: THREE.Vector3; yaw: number; pitch: number; off: THREE.Vector3; stance: boolean; contact: number; from: THREE.Vector3; fromYaw: number; step: number; liftY: number; airY: number; toe: number; /** 공중에 뜬 지 얼마나 됐나 0~1 */ air: number; /** 발을 뗀 순간의 주기. 뜬 동안에는 걸음새가 바뀌어도 진행이 건너뛰지 않는다 */ D: number; vy: number }

const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0);
const v = () => new THREE.Vector3(), q = () => new THREE.Quaternion();
const t1 = v(), t2 = v(), t3 = v(), q1 = q(), q2 = q(), m1 = new THREE.Matrix4(), eul = new THREE.Euler();

/** 관절 둘을 목표점까지 굽힌다. sign: 무릎 +1, 팔꿈치 -1 */
function ik2(a: THREE.Bone, b: THREE.Bone, l1: number, l2: number, target: THREE.Vector3, pole: THREE.Vector3, sign: number, weight = 1) {
  a.parent!.updateWorldMatrix(false, false);
  const p0 = a.getWorldPosition(v()), dir = target.clone().sub(p0), L = l1 + l2, sf = L * 0.025; let d = clamp(dir.length(), 0.05, 9); if (sign > 0 && d > L - sf) d = L - sf * Math.exp((L - sf - d) / sf); d = Math.min(d, L * 0.999); dir.normalize(); // 거의 펴진 무릎은 서서히 멈춘다
  const n = pole.clone().cross(dir).normalize(), pp = dir.clone().cross(n).normalize();
  const ca = clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1), sa = Math.sqrt(1 - ca * ca);
  const d1 = dir.clone().multiplyScalar(ca).addScaledVector(pp, sa), mid = p0.clone().addScaledVector(d1, l1), d2 = p0.clone().addScaledVector(dir, d).sub(mid).normalize();
  const xa = n.multiplyScalar(sign), qw = (d: THREE.Vector3) => { const y = d.clone().negate(), z = xa.clone().cross(y).normalize(); return q().setFromRotationMatrix(m1.makeBasis(xa, y, z)); };
  const wa = qw(d1), wb = qw(d2), pq = a.parent!.getWorldQuaternion(q()).invert(), la = pq.multiply(wa), lb = wa.clone().invert().multiply(wb);
  if (weight >= 0.999) { a.quaternion.copy(la); b.quaternion.copy(lb); } else { a.quaternion.slerp(la, weight); b.quaternion.slerp(lb, weight); }
  a.updateWorldMatrix(false, true);
}

/** 자세가 한 프레임에 튀면 그 차이를 떠안고, 하던 속도에서 이어서 부드럽게 풀어 준다 */
class Ease {
  private out = q(); private prev = q(); private last = v(); private x = v(); private vx = v(); private init = false;
  constructor(private b: THREE.Bone, private limit: number) {}
  private static vec(a: THREE.Quaternion, o: THREE.Vector3) { if (a.w < 0) a.set(-a.x, -a.y, -a.z, -a.w); const s = Math.hypot(a.x, a.y, a.z); return s < 1e-6 ? o.set(0, 0, 0) : o.set(a.x, a.y, a.z).multiplyScalar((2 * Math.atan2(s, a.w)) / s); }
  private static quat(x: THREE.Vector3, o: THREE.Quaternion) { const l = x.length(); return l < 1e-6 ? o.identity() : o.setFromAxisAngle(t1.copy(x).divideScalar(l), l); }
  /** 다른 곳에서 정한 자세를 그대로 받아들이고, 다음에 이어 갈 속도만 기억한다 */
  sync(dt: number) { const n = this.b.quaternion; if (this.init) Ease.vec(this.out.clone().invert().multiply(n), this.last).divideScalar(dt).clampLength(0, 8); this.out.copy(n); this.prev.copy(n); this.x.set(0, 0, 0); this.vx.set(0, 0, 0); this.init = true; }
  step(dt: number) {
    const b = this.b, want = b.quaternion.clone(), w = 15; if (!this.init) { this.out.copy(want); this.prev.copy(want); this.init = true; return; }
    const wv = Ease.vec(this.prev.invert().multiply(want), v()).divideScalar(dt); this.prev.copy(want);
    const a = this.vx.clone().multiplyScalar(-2 * w).addScaledVector(this.x, -w * w); this.vx.addScaledVector(a, dt); this.x.addScaledVector(this.vx, dt);
    const d = Ease.vec(this.out.clone().invert().multiply(want.clone().multiply(Ease.quat(this.x, q()))), v()).divideScalar(dt), dv = d.clone().sub(this.last), max = this.limit * 60 * 60 * dt;
    if (dv.length() > max) { d.copy(this.last).add(dv.setLength(max)); this.out.multiply(Ease.quat(t2.copy(d).multiplyScalar(dt), q())).normalize(); Ease.vec(want.clone().invert().multiply(this.out), this.x); this.vx.copy(d).sub(wv).clampLength(0, 12); }
    else this.out.copy(want).multiply(Ease.quat(this.x, q())).normalize();
    this.last.copy(d); b.quaternion.copy(this.out);
  }
}

/** 끝점 하나를 스프링으로 끌고 다니는 부속(가방, 후드, 머리카락, 키링) */
class Dangle {
  tip = v(); vel = v(); prev = v(); init = false;
  constructor(private b: THREE.Bone, private rest: THREE.Vector3, private freq: number, private z: number, private max: number, private grav: number, private wall: -1 | 0 | 1 = 0) {}
  reset() { this.init = false; }
  step(dt: number) {
    const b = this.b; b.quaternion.identity(); b.updateWorldMatrix(true, false);
    const piv = b.getWorldPosition(v()), goal = this.rest.clone().applyMatrix4(b.matrixWorld);
    if (!this.init || this.prev.distanceTo(piv) > 1) { this.tip.copy(goal); this.vel.set(0, 0, 0); this.prev.copy(piv); this.init = true; }
    const pv = piv.clone().sub(this.prev).divideScalar(Math.max(dt, 1e-4)); this.prev.copy(piv);
    goal.y -= this.grav; const w = this.freq * TAU, n = Math.max(1, Math.ceil(dt * 120)), h = dt / n, len = this.rest.length();
    for (let i = 0; i < n; i++) {
      this.vel.addScaledVector(t1.copy(goal).sub(this.tip), w * w * h); this.vel.addScaledVector(t1.copy(this.vel).sub(pv), -Math.min(1, 2 * this.z * w * h)); this.tip.addScaledVector(this.vel, h);
    }
    const inv = b.getWorldQuaternion(q()).invert(), rd = this.rest.clone().normalize(), dir = this.tip.clone().sub(piv).applyQuaternion(inv).normalize();
    if (this.wall && (dir.z - rd.z) * this.wall > 0) dir.z = rd.z, dir.normalize(); // 몸 쪽으로는 넘어가지 않는다
    const a = rd.angleTo(dir); q1.setFromUnitVectors(rd, dir); if (a > this.max) q1.slerp(q2.identity(), 1 - this.max / a);
    b.quaternion.copy(q1); this.tip.copy(rd.applyQuaternion(b.getWorldQuaternion(q2)).multiplyScalar(len).add(piv).lerp(this.tip, a > this.max ? 0 : 1)); b.updateWorldMatrix(false, true);
  }
}

/** 제자리에서 살짝 밀려났다 돌아오는 뼈. 몸의 속도 변화에 뒤처지면서 들썩인다 */
class Loose {
  pos = v(); vel = v(); prev = v(); init = false; private home: THREE.Vector3;
  constructor(private b: THREE.Bone, private freq: number, private z: number, private gain: THREE.Vector3, private lo: THREE.Vector3, private hi: THREE.Vector3) { this.home = b.position.clone(); }
  reset() { this.init = false; }
  step(dt: number) {
    const b = this.b, par = b.parent!; par.updateWorldMatrix(true, false); const goal = this.home.clone().applyMatrix4(par.matrixWorld);
    if (!this.init || this.prev.distanceTo(goal) > 1) { this.pos.copy(goal); this.vel.set(0, 0, 0); this.prev.copy(goal); this.init = true; }
    const gv = goal.clone().sub(this.prev).divideScalar(Math.max(dt, 1e-4)), from = this.prev.clone(); this.prev.copy(goal); const w = this.freq * TAU, n = Math.max(1, Math.ceil(dt * 120)), h = dt / n;
    for (let i = 0; i < n; i++) { t1.copy(from).lerp(goal, (i + 1) / n).sub(this.pos); this.vel.addScaledVector(t1, w * w * h).addScaledVector(t1.copy(this.vel).sub(gv), -Math.min(1, 2 * this.z * w * h)); this.pos.addScaledVector(this.vel, h); }
    const o = this.pos.clone().sub(goal).applyQuaternion(par.getWorldQuaternion(q()).invert()).multiply(this.gain), lim = (x: number, a: number, c: number) => { const m = x < 0 ? -a : c; return m <= 0 ? 0 : m * Math.tanh(x / m); };
    b.position.set(this.home.x + lim(o.x, this.lo.x, this.hi.x), this.home.y + lim(o.y, this.lo.y, this.hi.y), this.home.z + lim(o.z, this.lo.z, this.hi.z)); b.updateWorldMatrix(false, true);
  }
}

type Gesture = 'breath' | 'strap' | 'look';

export class Animator {
  phase = 0; g = 0; r = 0; /** 전력 질주 정도 */ q = 0; moving = false; time = 0; feet: [Foot, Foot];
  onStep?: (f: { pos: THREE.Vector3; yaw: number; run: number; side: number }) => void;
  onBreath?: (pos: THREE.Vector3, dir: THREE.Vector3, strength: number) => void;
  private lean = new Spring(0, 1.7, 0.45); private follow = new Spring(0, 2.1, 0.4); private roll = new Spring(0, 1.8, 0.7); private pelvis = new Spring(0, 9, 1); private rootY = 0;
  private lastSpeed = 0; private steep = 0; private lastYaw = 0; private headYaw = 0; private headPitch = 0; private first = true;
  private idleT = 0; private gest: Gesture | null = null; private gestT = 0; private gestN = 0; private breathT = 1; private puffed = false;
  private ease: Ease[] = [];
  private dang: (Dangle | Loose)[]; private b: Bones;
  constructor(public girl: Girl) {
    this.b = girl.bones;
    const f = (s: number, n: 'L' | 'R'): Foot => ({ s, n, base: v(), yaw: 0, pitch: 0, off: v(), stance: true, contact: 1, from: v(), fromYaw: 0, step: -1, liftY: 0, airY: 0, toe: 0, air: 0, D: 0.6, vy: 0 });
    this.feet = [f(1, 'L'), f(-1, 'R')];
    const B = this.b, V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
    this.ease = (['spine', 'chest', 'neck', 'head', 'clavL', 'armL', 'foreL', 'handL', 'clavR', 'armR', 'foreR', 'handR'] as const).map(n => new Ease(B[n], 0.075));
    this.dang = [new Loose(B.bag, 3.4, 0.4, V(0.3, 0.5, 0.3), V(-0.006, -0.02, -0.014), V(0.006, 0.026, 0)), new Dangle(B.bag, V(0, -0.3, -0.08), 3.6, 0.36, 0.22, 0, 1), new Dangle(B.hood, V(0, -0.05, -0.1), 4.5, 0.35, 0.3, 0), new Dangle(B.hair, V(0, -0.16, -0.04), 3.4, 0.35, 0.34, 0),
      new Dangle(B.key, V(0, -0.08, -0.012), 2.5, 0.13, 0.75, 0.02, 1), new Dangle(B.zipA, V(0, -0.05, -0.004), 3.6, 0.12, 0.8, 0.01, 1), new Dangle(B.zipB, V(0, -0.05, -0.004), 3.9, 0.12, 0.8, 0.01, 1)];
    for (const [n, s] of [['L', 1], ['R', -1]] as const) {
      const out = (a: number, b: number) => (s > 0 ? [a, b] : [b, a]), [x0, x1] = out(-0.002, 0.016); // 몸 쪽으로는 거의 못 들어온다
      this.dang.push(new Loose(B[`strap${n}`], 3.8 + s * 0.15, 0.32, V(0.4, 0.45, 0.8), V(-0.007, -0.016, -0.004), V(0.007, 0.02, 0.02)), new Loose(B[`side${n}`], 3.2 + s * 0.2, 0.3, V(0.7, 0.5, 0.5), V(x0, -0.02, -0.008), V(x1, 0.02, 0.008)),
        new Dangle(B[`tail${n}`], V(0, -0.055, 0.006), 3.3 + s * 0.12, 0.3, 0.5, 0.012, -1), new Dangle(B[`tip${n}`], V(0, -0.055, 0.004), 3.8, 0.24, 0.6, 0.012, -1), new Dangle(B[`cord${n}`], V(0, -0.1, 0.012), 2.7 - s * 0.14, 0.2, 0.55, 0.01, -1));
    }
  }
  /** 순간 이동 뒤 발과 부속을 제자리로 */
  reset(i: AnimInput) { for (const f of this.feet) { const p = this.rest(f, i); f.base.copy(p); f.yaw = i.yaw + f.s * 0.14; f.off.set(0, 0, 0); f.step = -1; f.pitch = 0; } this.rootY = i.pos.y; this.lastYaw = i.yaw; this.lastSpeed = i.speed; this.moving = false; this.dang.forEach(d => d.reset()); this.first = false; }
  private loc(i: AnimInput, x: number, z: number, o = v()) { const s = Math.sin(i.yaw), c = Math.cos(i.yaw); return o.set(i.pos.x + x * c + z * s, 0, i.pos.z - x * s + z * c); }
  private rest(f: Foot, i: AnimInput) { const p = this.loc(i, f.s * 0.1, f.s * 0.022); p.y = i.ground(p.x, p.z); return p; }
  private from: [BoneName, THREE.Quaternion][] = []; private fromP = v(); private fromY: number | null = null; private fadeT = 0; private fadeD = 0;
  /** 지금 자세를 기억해 두고 sec초에 걸쳐 새 동작으로 넘어간다 */
  fade(sec: number) { this.fromY = this.b.hips.parent!.position.y;  this.from = (['hips', 'spine', 'chest', 'neck', 'head', 'clavL', 'armL', 'foreL', 'handL', 'clavR', 'armR', 'foreR', 'handR', 'thighL', 'shinL', 'footL', 'toeL', 'thighR', 'shinR', 'footR', 'toeR'] as const).map(n => [n, n === 'hips' ? this.b[n].getWorldQuaternion(q()) : this.b[n].quaternion.clone()]); this.fromP.copy(this.b.hips.position); this.fadeT = 0; this.fadeD = sec; for (const f of this.feet) { this.b[`foot${f.n}`].getWorldPosition(f.base); f.base.y -= DIM.ankle; } }
  cancelGesture() { this.idleT = 0; this.gest = null; }

  update(i: AnimInput, dt: number) {
    if (dt <= 0) return; if (this.first) this.reset(i);
    this.time += dt; const b = this.b, pose = i.pose ?? {}, sit = pose.sit ?? 0, ride = pose.ride ?? 0;
    const sp = i.speed, acc = clamp((sp - this.lastSpeed) / dt, -14, 14), yr = clamp(angDiff(this.lastYaw, i.yaw) / dt, -9, 9); this.lastSpeed = sp; this.lastYaw = i.yaw;

    // ── 걸음 주기: 실제 이동 거리로만 진행
    const was = this.moving; this.moving = sp > (was ? 0.12 : 0.2) && sit < 0.01 && !ride;
    this.g = damp(this.g, this.moving ? smooth(0.05, 0.9, sp) : 0, this.moving ? 11 : 9, dt); this.r = damp(this.r, smooth(1.9, 3.1, sp), 9, dt); this.q = damp(this.q, smooth(4.9, 6.2, sp), 8, dt);
    const g = this.g, r = this.r, Q = this.q, A = { ...TUNE.walk }, B = { ...TUNE.run }; for (const k in B) { const n = k as keyof GaitParams; B[n] = lerp(TUNE.run[n], TUNE.sprint[n], Q); }
    // 계단과 비탈에서는 보폭을 줄이고 발을 더 오래 딛는다
    const ga = this.loc(i, 0, 0.45, t1), gh = i.ground(ga.x, ga.z), gb = this.loc(i, 0, -0.3, t1); this.steep = damp(this.steep, smooth(0.08, 0.3, Math.abs(gh - i.ground(gb.x, gb.z)) / 0.75), 7, dt);
    A.stride = lerp(A.stride, 1.22, this.steep); A.duty = lerp(A.duty, 0.6, this.steep); A.bob = lerp(A.bob, 0.011, this.steep); A.drop = lerp(A.drop, 0.02, this.steep);
    const KR = (k: 'pitchSt' | 'pitchSw' | 'y', s: number) => lerp(K.run[k](s), K.sprint[k](s), Q), mix = (k: keyof GaitParams) => lerp(A[k], B[k], r);
    const stride = lerp(A.stride * (0.62 + 0.38 * clamp(sp / 1.4, 0, 1.4)), B.stride * (0.6 + 0.4 * clamp(sp / 3.6, 0, 1.3)), r), D = mix('duty'), front = D * stride * mix('front');
    if (this.moving && !was) { // 뒤에 있는 발부터 내딛는다
      const fz = this.feet.map(f => (f.base.x - i.pos.x) * Math.sin(i.yaw) + (f.base.z - i.pos.z) * Math.cos(i.yaw)); this.phase = fz[0] <= fz[1] ? D : frac(D + 0.5);
    }
    if (this.moving) this.phase = frac(this.phase + (sp * dt) / stride);

    for (const f of this.feet) {
      if (this.moving) {
        const p = frac(this.phase + (f.s > 0 ? 0 : 0.5)), st = p < (!was || f.stance ? D : f.D); if (st) f.D = D; else if (!was || f.stance) f.D = Math.min(p, was ? f.D : D);
        const fd = f.D, s = st ? p / D : (p - fd) / (1 - fd), back = front - fd * stride;
        const z = st ? front - s * D * stride : lerp(back, front, swingZ(s + lerp(0.3, 0.14, r) * s * (1 - s), -((1 - fd) / fd) * lerp(0.6, 0.5, r)));
        const ideal = this.loc(i, f.s * mix('feetX'), z, t1);
        if (!was) { f.off.copy(f.base).sub(ideal); f.stance = false; f.liftY = f.base.y; f.airY = NaN; f.step = -1; if (st) f.stance = true; }
        else if (st && !f.stance) { f.stance = true; f.liftY = i.ground(f.base.x, f.base.z); this.onStep?.({ pos: f.base.clone().setY(f.liftY), yaw: f.yaw, run: r, side: f.s }); }
        else if (!st && f.stance) { f.stance = false; f.liftY = f.base.y; f.off.copy(f.base).sub(ideal); f.airY = NaN; } // 딛는 비율이 바뀌어 중간부터 뜨더라도 있던 자리에서 이어진다
        f.air = st ? 0 : s;
        const pitch = st ? lerp(K.walk.pitchSt(s), KR('pitchSt', s), r) : lerp(K.walk.pitchSw(s), KR('pitchSw', s), r);
        f.pitch = damp(f.pitch, pitch * smooth(0, 0.6, g), 40, dt);
        if (st) { // 디딘 발은 세상에 고정
          f.off.x = f.base.x - ideal.x; f.off.z = f.base.z - ideal.z; const l = Math.hypot(f.off.x, f.off.z), lim = 0.16; if (l > lim) { const k = lerp(1, lim / l, 1 - Math.exp(-14 * dt)); f.off.x *= k; f.off.z *= k; f.base.x = ideal.x + f.off.x; f.base.z = ideal.z + f.off.z; }
          f.base.y = damp(f.base.y, i.ground(f.base.x, f.base.z), 30, dt); f.contact = 1; { const e = angDiff(i.yaw, f.yaw), m = 0.7; if (Math.abs(e) > m) f.yaw -= (e - Math.sign(e) * m) * (1 - Math.exp(-13 * dt)); } // 몸이 많이 돌면 디딘 발도 비벼 돈다
        } else {
          const k = Math.exp(-dt * (lerp(9, 16, r) * (0.4 + 1.6 * s) + 16 * smooth(0.65, 1, s))); f.off.multiplyScalar(k); f.base.x = ideal.x + f.off.x; f.base.z = ideal.z + f.off.z;
          const land = this.loc(i, f.s * mix('feetX'), front + (1 - s) * (1 - fd) * stride, t2), gy = i.ground(land.x, land.z), climb = Math.abs(gy - f.liftY);
          const lift = lerp(K.walk.y(s), KR('y', s), r) * smooth(0.1, 0.7, g) + Math.sin(Math.PI * s) * climb * 0.45, want = lerp(f.liftY, gy, smooth(0.05, 0.75, s)) + lift;
          // 뛸 때는 디딜 곳이 아니라 지금 지나는 땅을 따라간다(오르막에서 무릎이 치솟지 않게). 앞뒤 한 뼘을 평균 내서 계단도 비탈처럼 넘는다
          const here = i.ground(f.base.x, f.base.z); let near = 0, lo = 1e9, hi = -1e9; for (let j = -4; j <= 4; j++) { const o = 0.03 + j * 0.036, h = i.ground(f.base.x + Math.sin(i.yaw) * o, f.base.z + Math.cos(i.yaw) * o); near += h / 9; lo = Math.min(lo, h); hi = Math.max(hi, h); }
          near += clamp((hi - lo - 0.06) * 0.8, 0, 0.075); // 계단이면 턱 모서리 위로
          const follow = lerp(lerp(f.liftY, near, smooth(0, 0.25, s)), gy, smooth(0.78, 1, s)) + KR('y', s) * smooth(0.1, 0.7, g);
          const y = lerp(want, follow, r); if (Number.isNaN(f.airY)) { f.airY = f.base.y - y; f.vy = 0; } f.airY *= Math.exp(-13 * dt);
          const vy = (Math.max(y + f.airY, here + 0.004) - f.base.y) / dt, dv = vy - f.vy, lim = 150 * dt; f.vy += clamp(dv, -lim, lim); f.base.y += f.vy * dt; if (Math.abs(dv) > lim) f.airY = f.base.y - y;
          if (f.base.y < here - 0.03) { f.base.y = here - 0.03; f.airY = f.base.y - y; } f.contact = 0; f.yaw += angDiff(f.yaw, i.yaw + f.s * 0.07) * (1 - Math.exp(-16 * dt));
        }
      } else if (ride) { f.yaw += angDiff(f.yaw, i.yaw + f.s * 0.14) * (1 - Math.exp(-12 * dt)); f.pitch = damp(f.pitch, 0, 12, dt); f.toe = damp(f.toe, 0, 12, dt); f.step = -1; }
      else if (sit > 0) f.yaw += angDiff(f.yaw, i.yaw + f.s * 0.14) * (1 - Math.exp(-12 * dt));
      if (!this.moving && !ride && sit < 0.01) {
        // ── 멈춤: 어긋난 발을 한 발씩 옮겨 딛는다
        const goal = this.rest(f, i), o = this.feet[f.s > 0 ? 1 : 0], gyaw = i.yaw + f.s * 0.14;
        if (was) { f.step = f.stance ? -1 : 0; f.from.copy(f.base); f.fromYaw = f.yaw; f.airY = f.base.y - i.ground(f.base.x, f.base.z); }
        const err = Math.hypot(goal.x - f.base.x, goal.z - f.base.z) + Math.abs(angDiff(f.yaw, gyaw)) * 0.18, oe = o.base.clone().sub(this.rest(o, i)).setY(0).length();
        if (f.step < 0 && o.step < 0 && err > 0.085 && err >= oe * 0.8) { f.step = 0; f.from.copy(f.base); f.fromYaw = f.yaw; f.airY = 0; }
        if (f.step >= 0) {
          f.step += dt / 0.27; const e = ease(clamp(f.step)); f.base.lerpVectors(f.from, goal, e); f.yaw = f.fromYaw + angDiff(f.fromYaw, gyaw) * e; f.base.y += Math.sin(Math.PI * clamp(f.step)) * 0.04;
          f.pitch = damp(f.pitch, -0.35 * Math.sin(Math.PI * clamp(f.step)), 25, dt); f.contact = 0;
          if (f.step >= 1) { f.step = -1; f.contact = 1; f.stance = true; f.base.y = goal.y; this.onStep?.({ pos: f.base.clone(), yaw: f.yaw, run: 0, side: f.s }); }
        } else { f.pitch = damp(f.pitch, 0, 14, dt); f.base.y = damp(f.base.y, i.ground(f.base.x, f.base.z), 20, dt); }
      }
    }

    // ── 대기 몸짓
    const idle = 1 - smooth(0, 0.35, g), T = this.time;
    if (!this.moving && sit < 0.01 && i.idleGestures !== false && !pose.handL && !pose.handR) this.idleT += dt; else this.cancelGesture();
    if (!this.gest && this.idleT > 5) { this.gest = (['breath', 'look', 'strap'] as Gesture[])[this.gestN++ % 3]; this.gestT = 0; this.puffed = false; }
    const gl = this.gest === 'look' ? 5 : this.gest === 'strap' ? 2.6 : 3.8; let gw = 0;
    if (this.gest) { this.gestT += dt; gw = smooth(0, 0.65, this.gestT) * (1 - smooth(gl - 0.75, gl, this.gestT)); if (this.gestT > gl) { this.gest = null; this.idleT = 0; gw = 0; } }
    const blow = this.gest === 'breath' ? gw : 0, strap = this.gest === 'strap' ? gw : 0, lookA = this.gest === 'look' ? gw : 0;

    // ── 골반
    const ph = this.phase * TAU, c1 = (lag: number) => Math.cos(ph - lag * TAU), c2 = (lag: number) => Math.cos(2 * (ph - lag * TAU));
    const bob = g * lerp(-A.bob * c2(0.05), -B.bob * c2(0.1), r), shift = idle * Math.sin(T * 0.55), breathe = Math.sin(T * lerp(1.7, 5, r * g));
    const lean = this.lean.step(clamp(acc * 0.013, -0.13, 0.16), dt), follow = this.follow.step(clamp(-acc * 0.016, -0.14, 0.2), dt), roll = this.roll.step(clamp(-yr * sp * 0.026, -0.24, 0.24), dt);
    this.rootY = sit > 0 || ride > 0 ? i.pos.y : damp(this.rootY, i.pos.y, 13, dt); if (Math.abs(this.rootY - i.pos.y) > 0.6) this.rootY = i.pos.y;
    const root = this.girl.root; root.position.set(i.pos.x, this.rootY, i.pos.z); root.quaternion.setFromAxisAngle(Y, i.yaw); if (i.up) root.quaternion.premultiply(i.up);
    let py = -0.004 * (1 - g) - mix('drop') * g + bob - (pose.crouch ?? 0);
    const leanP = g * mix('lean') + lean;
    b.hips.position.set(g * mix('sway') * c1(0.3) + shift * 0.016, DIM.hipY + py, leanP * 0.05);
    b.hips.quaternion.setFromEuler(eul.set(leanP * 0.55 + sit * -0.12, -g * mix('hipYaw') * c1(0.0), g * mix('hipRoll') * c1(0.22) + roll * 0.4 + shift * 0.03, 'YXZ'));
    root.updateMatrixWorld(true);

    // 디딘 발이 닿을 만큼 골반을 낮춘다
    const ank = this.feet.map(f => {
      const piv = f.pitch < 0 ? DIM.ball : DIM.heel, fy = q().setFromAxisAngle(Y, f.yaw), a = new THREE.Vector3(0, DIM.ankle, -piv).applyAxisAngle(X, -f.pitch); a.z += piv; a.applyQuaternion(fy).add(f.base);
      const o = f.s > 0 ? pose.footL : pose.footR; if (o) a.lerp(t3.copy(o.pos), o.w); return a;
    });
    if (sit < 0.5 && !pose.tumble) {
      let need = 0; const L = (DIM.thigh + DIM.shin) * 0.992;
      this.feet.forEach((f, k) => { const h = b[`thigh${f.n}`].getWorldPosition(t1), dx = Math.hypot(ank[k].x - h.x, ank[k].z - h.z), max = ank[k].y + Math.sqrt(Math.max(0.05, L * L - dx * dx)); need = Math.min(need, (max - h.y) * (f.contact ? 1 : 1 - Math.max(r, smooth(1.9, 3.1, sp)) * g * smooth(0, lerp(0.14, 0.32, r), f.air))); }); // 뛸 때 공중의 발은 골반을 끌어내리지 않는다
      const drop = Math.max(this.pelvis.step(clamp(need, lerp(-0.3, -0.12, r * g), 0), dt), -0.32) * (1 - sit * 2); b.hips.position.y += Math.min(0, drop); root.updateMatrixWorld(true);
    }
    // ── 다리
    this.feet.forEach((f, k) => {
      const fwd = t3.set(Math.sin(lerp(i.yaw, f.yaw, 0) + f.s * 0.1), 0, Math.cos(i.yaw + f.s * 0.1)).clone(); if (i.up) fwd.applyQuaternion(pose.flat ? q1.copy(i.up).slerp(q2.identity(), pose.flat) : i.up); if (pose.flat) fwd.addScaledVector(Y, pose.flat * 0.5).normalize(); if (sit) fwd.addScaledVector(Y, sit * 1.2).normalize();
      ik2(b[`thigh${f.n}`], b[`shin${f.n}`], DIM.thigh, DIM.shin, ank[k], fwd, 1);
      const foot = b[`foot${f.n}`], sl = sit > 0 || ride ? 0 : (i.ground(f.base.x + Math.sin(f.yaw) * 0.12, f.base.z + Math.cos(f.yaw) * 0.12) - i.ground(f.base.x - Math.sin(f.yaw) * 0.08, f.base.z - Math.cos(f.yaw) * 0.08)) / 0.2;
      const slope = Math.abs(sl) > 0.45 ? 0 : Math.atan(sl) * f.contact, fw = lerp(1, 0, 0), yaw = sit > 0 ? lerp(f.yaw, i.yaw + f.s * 0.1, sit) : pose.tumble ? i.yaw + f.s * 0.14 : ride ? f.yaw + angDiff(f.yaw, i.yaw + (f.s > 0 ? 0.06 : -0.5)) * ride : f.yaw;
      const want = q().setFromAxisAngle(Y, yaw).multiply(q2.setFromAxisAngle(X, -(f.pitch * fw + slope) * (1 - sit) - 0.45 * sit)); if (i.up) want.premultiply(pose.flat ? q1.copy(i.up).slerp(q2.identity(), pose.flat) : i.up);
      foot.quaternion.copy(b[`shin${f.n}`].getWorldQuaternion(q()).invert().multiply(want));
      b[`toe${f.n}`].quaternion.setFromAxisAngle(X, (f.toe = damp(f.toe, f.pitch < 0 ? f.pitch * (f.contact ? 0.92 : lerp(0.35, 0.16, r)) : 0, 28, dt)) * (1 - sit));
    });

    // ── 상체: 골반 → 척추 → 가슴 → 머리 순으로 시차
    const tw = g * mix('twist'), sy = 0.45 * (tw + g * mix('hipYaw')) * c1(lerp(0.03, -0.02, r)), cy = 0.6 * (tw + g * mix('hipYaw')) * c1(lerp(0.06, -0.02, r));
    const br = breathe * lerp(0.012, 0.02, r * g), lookS = lookA * (Math.sin(clamp((this.gestT - 0.5) / 3.6) * TAU) * 0.95);
    b.spine.quaternion.setFromEuler(eul.set(leanP * 0.3 + follow * 0.35 - 0.02 + sit * 0.06 + g * 0.018 * c2(0.1) + blow * 0.06, sy + lookS * 0.12, -g * mix('hipRoll') * 0.6 * c1(0.25) + roll * 0.3 - shift * 0.03, 'YXZ'));
    b.chest.quaternion.setFromEuler(eul.set(leanP * 0.2 + follow * 0.65 + 0.04 - br + g * 0.02 * c2(0.16) + blow * 0.08 + (pose.pitch ?? 0), cy + lookS * 0.22, -g * mix('hipRoll') * 0.55 * c1(0.28) + roll * 0.25 - shift * 0.012, 'YXZ'));
    b.neck.quaternion.identity(); b.head.quaternion.identity(); root.updateMatrixWorld(true);
    // 머리는 시선을 안정시키고, 도는 방향을 먼저 본다
    let hy = clamp(yr * 0.06, -0.4, 0.4) + lookS * 0.75, hp = 0.02 + blow * 0.3 + strap * 0.12 + (pose.nod ?? 0);
    if (pose.look && pose.look.w > 0) {
      const d = t1.copy(pose.look.pos).sub(b.head.getWorldPosition(t2)); if (i.up) d.applyQuaternion(q1.copy(i.up).invert());
      hy = lerp(hy, clamp(angDiff(i.yaw, Math.atan2(d.x, d.z)), -1.1, 1.1), pose.look.w); hp = lerp(hp, clamp(-Math.atan2(d.y, Math.hypot(d.x, d.z)), -0.5, 0.6), pose.look.w);
    }
    this.headYaw = damp(this.headYaw, hy, 8, dt); this.headPitch = damp(this.headPitch, hp, 8, dt);
    const stable = q().setFromAxisAngle(Y, i.yaw + this.headYaw).multiply(q1.setFromAxisAngle(X, this.headPitch + leanP * 0.15 + follow * 0.3 + g * lerp(0.012, 0.03, r) * c2(0.22))).multiply(q2.setFromAxisAngle(new THREE.Vector3(0, 0, 1), roll * 0.45 + shift * 0.02)); if (i.up) stable.premultiply(i.up);
    const loc = b.neck.getWorldQuaternion(q()).invert().multiply(stable); b.neck.quaternion.slerp(loc, 0.4); b.neck.updateWorldMatrix(false, true); b.head.quaternion.copy(b.neck.getWorldQuaternion(q()).invert().multiply(stable)); b.head.updateWorldMatrix(false, true);

    // ── 팔: 어깨 → 팔꿈치 → 손목 순으로 늦게 따라온다
    for (const [S, s] of [['L', 1], ['R', -1]] as const) {
      const sw = s * c1(lerp(0.05, -0.14, r)), lagE = -s * c1(lerp(0.1, -0.1, r)), lagH = -s * c1(lerp(0.19, 0, r)), am = g * mix('arm');
      b[`clav${S}`].quaternion.setFromEuler(eul.set(0, -am * 0.16 * -sw * s * -1, s * (0.03 * breathe * idle + 0.05 * r * g), 'YXZ'));
      const pitch = am * sw + lerp(0.03, 0.1, r) * g - follow * 0.7 - lean * 0.4 - 0.05 * idle + 0.012 * breathe * idle, ab = lerp(0.24, 0.3, r * g) + Math.abs(roll) * 0.25 + 0.012 * breathe;
      b[`arm${S}`].quaternion.setFromEuler(eul.set(pitch, -s * r * g * 0.3, s * ab, 'XYZ'));
      const fl = lerp(0.24, lerp(A.elbow + 0.1 * lagE, B.elbow + 0.18 * lagE, r), g) + follow * 0.4;
      b[`fore${S}`].quaternion.setFromEuler(eul.set(-fl, -s * lerp(0.1, 0.3, r * g), 0, 'YXZ'));
      b[`hand${S}`].quaternion.setFromEuler(eul.set(-0.12 - g * lerp(0.14, 0.1, r) * lagH, 0, -s * 0.06, 'XYZ'));
      b[`clav${S}`].updateWorldMatrix(false, true);
      const chest = b.chest.matrixWorld, pole = new THREE.Vector3(s * 0.75, -1, -0.45).transformDirection(chest);
      const goal = (x: number, y: number, z: number) => new THREE.Vector3(x * s, y, z).applyMatrix4(chest);
      const rub = Math.sin(T * 9) * 0.008;
      if (blow > 0) ik2(b[`arm${S}`], b[`fore${S}`], DIM.arm, DIM.fore, goal(0.046, 0.09 + rub * s, 0.205), pole, -1, blow);
      if (strap > 0) ik2(b[`arm${S}`], b[`fore${S}`], DIM.arm, DIM.fore, goal(0.115, 0.02 + 0.02 * Math.sin(clamp((this.gestT - 0.7) / 1.1) * Math.PI), 0.145), pole, -1, strap);
      if (blow > 0) b[`hand${S}`].quaternion.slerp(q1.setFromEuler(eul.set(-0.2, 0, s * 0.35)), blow);
      const h = S === 'L' ? pose.handL : pose.handR;
      if (h && h.w > 0) { // 목표는 손바닥 위치, IK는 손목 위치
        const shd = b[`arm${S}`].getWorldPosition(v()), d = h.pos.clone().sub(shd).normalize(); ik2(b[`arm${S}`], b[`fore${S}`], DIM.arm, DIM.fore, h.pos.clone().addScaledVector(d, -0.075), pole, -1, h.w); b[`hand${S}`].quaternion.slerp(q1.identity(), h.w);
      }
    }
    if (pose.over) pose.over();
    if (this.fadeT < this.fadeD) { // 바로 전 자세에서 지금 자세로 넘어간다
      if (this.fromY !== null) { this.fromP.y += this.fromY - root.position.y; this.fromY = null; } this.fadeT += dt; const k = smooth(0, 1, this.fadeT / this.fadeD), inv = root.quaternion.clone().invert(); for (const [n, a] of this.from) { const o = b[n]; if (n === 'hips') { o.quaternion.copy(inv.clone().multiply(a.clone().slerp(root.quaternion.clone().multiply(o.quaternion), k))); o.position.lerp(this.fromP, 1 - k); } else o.quaternion.copy(a.clone().slerp(o.quaternion, k)); }
      for (const e of this.ease) e.sync(dt);
    } else if (pose.over) for (const e of this.ease) e.sync(dt); else for (const e of this.ease) e.step(dt);
    root.updateMatrixWorld(true);
    for (const d of this.dang) d.step(dt);

    // ── 입김
    
    this.breathT -= dt; const mouth = () => new THREE.Vector3(0, 0.05, 0.125).applyMatrix4(b.head.matrixWorld), fw = () => new THREE.Vector3(0, 0, 1).transformDirection(b.head.matrixWorld);
    if (this.breathT < 0 && sit < 0.5) { this.breathT = lerp(3.1, 0.95 - 0.3 * Q, r * g); this.onBreath?.(mouth(), fw(), lerp(0.6, 0.9, r)); }
    if (blow > 0.9 && !this.puffed && this.gestT > 1.3) { this.puffed = true; this.onBreath?.(mouth(), fw(), 1.4); }
  }
  bone(n: BoneName) { return this.b[n]; }
}
