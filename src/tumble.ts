import * as THREE from 'three';
import type { AnimInput, Animator } from './animator';
import type { BoneName } from './girl';
import { DIM } from './girl';
import { Env, Muscle, Ragdoll } from './ragdoll';
import { clamp, lerp, smooth } from './util';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), Q = () => new THREE.Quaternion(), Y = V(0, 1, 0), FOOT = 0.45;
export type Fall = 'roll' | 'side' | 'back' | 'trip' | 'dive';
const KEEP: BoneName[] = ['hips', 'spine', 'chest', 'neck', 'head', 'clavL', 'armL', 'foreL', 'handL', 'clavR', 'armR', 'foreR', 'handR', 'thighL', 'shinL', 'footL', 'toeL', 'thighR', 'shinR', 'footR', 'toeR'];

const BRACE: Muscle = { spine: 0.15, neck: -0.1, arm: [-1.7, 0.45], elbow: -0.6, hip: [-0.6, 0.15], knee: 0.9, skew: 0.5, k: 1 };
const HOLD: Record<Fall, Muscle> = {
  roll: { spine: 0.85, neck: 0.65, arm: [-1.1, 0.25], elbow: -1.9, hip: [-1.7, 0.12], knee: 2, skew: 0.25, k: 1.3 },
  side: { spine: 0.12, neck: 0.25, arm: [-0.75, 0.16], elbow: -2.1, hip: [-0.25, 0.04], knee: 0.45, skew: 0.25, k: 1.5 },
  back: { spine: 0.05, neck: 0.45, arm: [0.4, 0.8], elbow: -0.4, hip: [-0.55, 0.25], knee: 0.7, skew: 0.5, k: 1.2 },
  trip: { spine: 0.1, neck: -0.35, arm: [-1.5, 0.4], elbow: -0.9, hip: [-0.5, 0.15], knee: 1.1, skew: 0.8, k: 0.9 },
  dive: { spine: -0.1, neck: -0.45, arm: [-2.4, 0.4], elbow: -0.5, hip: [0, 0.15], knee: 0.35, skew: 0.5, k: 0.9 },
};
const LIMP: Muscle = { spine: 0.15, neck: 0.1, arm: [-0.5, 0.45], elbow: -0.7, hip: [-0.35, 0.15], knee: 0.6, skew: 0.6, k: 0.22 };
/** 등으로 누웠을 때: 팔을 벌리고 무릎을 세운다 */
const FLAT: Muscle = { spine: 0.1, neck: 0.35, arm: [-0.1, 1.05], elbow: -0.5, hip: [-0.75, 0.2], knee: 1.2, skew: 0.3, k: 0.55 };
const mixM = (a: Muscle, b: Muscle, t: number): Muscle => ({ spine: lerp(a.spine, b.spine, t), neck: lerp(a.neck, b.neck, t), arm: [lerp(a.arm[0], b.arm[0], t), lerp(a.arm[1], b.arm[1], t)], elbow: lerp(a.elbow, b.elbow, t), hip: [lerp(a.hip[0], b.hip[0], t), lerp(a.hip[1], b.hip[1], t)], knee: lerp(a.knee, b.knee, t), skew: lerp(a.skew, b.skew, t), k: lerp(a.k, b.k, t) });

/** 킥보드에서 떨어지기: 몸은 물리로 구르고, 멈춘 자세에 맞춰 일어난다 */
export class Tumble {
  t = 0; done = false; /** 골반 위치 */ c = V(); end = V(); yaw: number; rag: Ragdoll; up: 'sit' | 'prone' | null = null; private u = 0; private snap: THREE.Quaternion[] = []; private hip0 = V(); private f = V(); private r = V(); private skew: number;
  static last: Fall | null = null;
  /** 상황에 맞는 떨어지는 방식. 같은 것이 연달아 나오지 않게 한다 */
  static pick(speed: number, steer: number, braking: boolean, ice: boolean): Fall {
    const w: Record<Fall, number> = { roll: 1.1, side: 0.8, back: 0.45, trip: 0.2, dive: 0.7 }; if (speed < 3.4) { w.trip = 2.6; w.roll = 0.15; w.dive = 0.1; w.back = 1; w.side = 0.6; } if (Math.abs(steer) > 0.16) { w.side += 5; w.back *= 0.4; } if (braking) { w.roll += 3; w.dive += 1.5; w.back = 0; } if (ice) { w.back += 3; w.dive += 1.5; w.roll *= 0.4; }
    if (Tumble.last) w[Tumble.last] *= 0.25; let s = 0; for (const k in w) s += w[k as Fall]; let x = Math.random() * s, out: Fall = 'roll'; for (const k in w) { x -= w[k as Fall]; if (x <= 0) { out = k as Fall; break; } } return (Tumble.last = out);
  }
  constructor(private anim: Animator, yaw: number, speed: number, side: number, private env: Env, readonly kind: Fall) {
    this.yaw = yaw; const f = V(Math.sin(yaw), 0, Math.cos(yaw)), r = V(Math.cos(yaw), 0, -Math.sin(yaw)), R = (a: number) => (Math.random() * 2 - 1) * a, s = side, v = speed; this.skew = Math.random() < 0.5 ? 1 : -1; this.rag = new Ragdoll(anim, env); this.rag.hip(this.c);
    // 앞으로, 위로, 옆으로 튕기는 속도와 도는 속도(앞으로 / 옆으로 / 비틀림)
    const L: Record<Fall, [number, number, number, number, number, number]> = {
      roll: [v * 0.86, 0.35 + v * 0.05, 0.8, 3 + v * 0.3, 0.9, 0.7], side: [v * 0.92, 0.25 + v * 0.03, 1.5, 0.7, 2.9 + v * 0.06, 0], back: [v * 0.72, 0.4, 0.7, -3.4 - v * 0.22, 0.5, 0.5], trip: [v * 0.8, 0.4, 0.8, 2.6 + v * 0.2, 0.6, 0.6], dive: [v * 0.95, 0.6 + v * 0.05, 0.7, 2.1 + v * 0.1, 0.4, 0.4] };
    const [a, b, c, wp, wr, wy] = L[kind]; this.rag.launch(f.clone().multiplyScalar(a).addScaledVector(Y, b * (1 + R(0.15))).addScaledVector(r, s * c * (1 + R(0.25))), r.clone().multiplyScalar(wp * (1 + R(0.15))).addScaledVector(f, -s * wr * (1 + R(0.3))).addScaledVector(Y, s * wy + R(0.7)));
  }
  set onHit(f: (p: THREE.Vector3, v: number) => void) { this.rag.onHit = f; }
  private floor(p: THREE.Vector3, h: number) { p.y = this.env.ground(p.x, p.z) + h; return p; }
  step(dt: number): AnimInput {
    this.t += dt; const t = this.t, root = this.anim.bone('hips').parent!;
    if (!this.up) {
      const hold = HOLD[this.kind], go = this.rag.speed(), m = mixM(mixM(BRACE, hold, this.kind === 'back' ? 1 : smooth(0.12, 0.34, t)), mixM(LIMP, FLAT, smooth(-0.1, 0.5, this.rag.axis('hips', V(0, 0, 1)).y)), smooth(1.9, 0.5, go) * smooth(0.5, 0.8, t) || (go < 0.5 && t > 0.8 ? 1 : 0)); m.skew *= this.skew; if (this.kind === 'side') { const fast = smooth(0.7, 1.8, go); this.rag.drag = lerp(3.2, 0.4, fast); this.rag.grip = lerp(1, 0.52, fast); this.rag.logroll(10, dt); } else if (this.kind === 'dive') this.rag.grip = lerp(1, 0.55, smooth(0.7, 2, go)); this.rag.flex(m, dt); this.rag.step(dt); this.rag.hip(this.c);
      if (this.rag.still) this.rise();
      return { pos: this.floor(this.c.clone(), 0), yaw: this.yaw, speed: 0, ground: this.env.ground, pose: { ride: 1, tumble: true, over: () => this.rag.write(root.position, root.quaternion) } };
    }
    this.u += dt; const pose = this.up === 'sit' ? this.sitUp(this.u) : this.pushUp(this.u), k = smooth(0, this.up === 'sit' ? 0.85 : 0.7, this.u);
    pose.pose!.over = () => {
      if (k < 1) KEEP.forEach((n, i) => { const b = this.anim.bone(n), a = this.snap[i]; if (n === 'hips') { const inv = root.quaternion.clone().invert(); b.quaternion.copy(inv.clone().multiply(a).slerp(b.quaternion, k)); const w = this.hip0.clone().sub(root.position).applyQuaternion(inv); b.position.lerp(w, 1 - k); } else b.quaternion.copy(a.clone().slerp(b.quaternion, k)); });
      root.updateMatrixWorld(true); const s = this.rag.sunk() * (1 - smooth(1.2, 1.7, this.u)); if (s > 0) { this.anim.bone('hips').position.add(V(0, s, 0).applyQuaternion(root.quaternion.clone().invert())); root.updateMatrixWorld(true); }
    };
    return pose;
  }
  /** 멈춘 자세를 보고 일어나는 방법과 바라볼 쪽을 정한다 */
  private rise() {
    const g = this.rag, face = 0.4 * g.axis('chest', V(0, 0, 1)).y + g.axis('hips', V(0, 0, 1)).y, d = g.at('head').clone().sub(g.hip()).setY(0); this.up = face > -0.25 ? 'sit' : 'prone'; if (this.up === 'sit') d.negate(); if (d.lengthSq() < 0.01) d.copy(g.axis('hips', V(0, 0, 1))).setY(0);
    this.yaw = Math.atan2(d.x, d.z); this.f.set(Math.sin(this.yaw), 0, Math.cos(this.yaw)); this.r.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw)); this.snap = KEEP.map(n => (n === 'hips' ? this.anim.bone(n).getWorldQuaternion(Q()) : this.anim.bone(n).quaternion.clone())); this.anim.bone('hips').getWorldPosition(this.hip0); this.c.copy(this.hip0);
    this.end.copy(this.hip0).addScaledVector(this.f, this.up === 'sit' ? FOOT : 0.12); const e = { x: this.end.x, z: this.end.z }; this.env.push(e, 0.27); this.end.set(e.x, 0, e.z); this.floor(this.end, 0);
  }
  private at(x: number, y: number, z: number, o = this.end) { return this.floor(V().copy(o).addScaledVector(this.r, x).addScaledVector(this.f, z), y); }
  private out(up: THREE.Quaternion, pose: AnimInput['pose']): AnimInput { return { pos: this.c.clone().sub(V(0, DIM.hipY, 0).applyQuaternion(up)), yaw: this.yaw, speed: 0, ground: this.env.ground, up, pose: { ride: 1, tumble: true, ...pose } }; }
  /** 등으로 누웠을 때: 윗몸을 일으켜 앉고, 머리를 흔들고, 일어선다 */
  private sitUp(u: number) {
    const A = 1.35, k = clamp((u - A) / 0.95), th = u < A ? -0.32 : lerp(-0.32, 0.8, smooth(0, 0.42, k)) * (1 - smooth(0.42, 1, k)), up = Q().setFromAxisAngle(this.r, th), m = smooth(0, 0.55, k), h = smooth(0.18, 0.95, k), seat = this.at(0, 0.13, -FOOT);
    this.c.set(lerp(seat.x, this.end.x, m), lerp(seat.y, this.end.y + DIM.hipY, h), lerp(seat.z, this.end.z, m)); if (k >= 1) this.done = true;
    const hw = 1 - smooth(0.35, 0.8, k), dz = smooth(0.4, 0.8, u) * (1 - smooth(0, 0.3, k)), sh = Math.sin(Math.max(0, u - 0.75) * 13) * smooth(0.75, 0.9, u) * (1 - smooth(1.15, 1.4, u)), look = this.anim.bone('head').getWorldPosition(V()).addScaledVector(this.f, 1).addScaledVector(this.r, sh * 0.6); look.y -= 0.15;
    const s = this.skew, prop = this.floor(this.c.clone().addScaledVector(this.r, 0.27 * s).addScaledVector(this.f, -0.06), 0.05), head = this.anim.bone('head').localToWorld(V(-0.1 * s, 0.13, 0.05)), a = { pos: prop, w: hw }, b = { pos: head, w: hw };
    return this.out(up, { flat: 1, footL: { pos: this.at(0.1, DIM.ankle, 0.022), w: 1 }, footR: { pos: this.at(-0.1, DIM.ankle, -0.022), w: 1 }, handL: s > 0 ? a : b, handR: s > 0 ? b : a, pitch: 0.4 * dz, look: { pos: look, w: dz } });
  }
  /** 엎드렸을 때: 손으로 밀어 네발로 엎드리고, 한 발씩 디디며 일어선다 */
  private pushUp(u: number) {
    const four = smooth(0.1, 0.75, u), step = smooth(0.95, 1.4, u), rise = smooth(1.3, 2.05, u), s = this.skew, th = lerp(lerp(1.4, 1.2, four), 0.75, step) * (1 - rise), up = Q().setFromAxisAngle(this.r, th), knee = DIM.thigh + 0.05; if (u >= 2.1) this.done = true;
    const b = this.at(0, 0, -0.12 - 0.05 * four), h = lerp(lerp(0.14, knee * 0.93, four), knee * 1.08, step); this.c.set(lerp(b.x, this.end.x, rise), lerp(b.y + h, this.end.y + DIM.hipY, rise), lerp(b.z, this.end.z, rise));
    const foot = (n: number) => { const lead = n === s, k = lead ? step : smooth(1.4, 1.95, u), p = this.at(n * 0.1, 0.075, -0.14 - DIM.shin * lerp(1.2, 0.98, four)), g = this.at(n * 0.1, DIM.ankle, n * 0.022); p.lerp(g, k); p.y += Math.sin(Math.PI * k) * 0.07; return { pos: p, w: 1 }; };
    const hw = 1 - smooth(1.45, 1.9, u), hand = (n: number) => { const p = this.at(n * 0.17, 0.045, 0.3), kn = this.anim.bone(s > 0 ? 'shinL' : 'shinR').getWorldPosition(V()).addScaledVector(Y, 0.06); if (n === s) p.lerp(kn, smooth(1, 1.4, u)); return { pos: p, w: hw }; }, sh = Math.sin(Math.max(0, u - 0.6) * 12) * smooth(0.6, 0.7, u) * (1 - smooth(0.85, 1.05, u)), look = this.anim.bone('head').getWorldPosition(V()).addScaledVector(this.f, 1).addScaledVector(this.r, sh * 0.5); look.y -= lerp(0.6, 0.1, rise);
    return this.out(up, { flat: lerp(0, 1, smooth(1, 1.7, u)), footL: foot(1), footR: foot(-1), handL: hand(1), handR: hand(-1), pitch: 0.15 * (1 - rise), look: { pos: look, w: 0.8 * (1 - rise) } });
  }
}
