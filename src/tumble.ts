import * as THREE from 'three';
import type { AnimInput, Animator } from './animator';
import { DIM } from './girl';
import { TAU, clamp, lerp, smooth } from './util';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), Q = () => new THREE.Quaternion(), Y = V(0, 1, 0), FOOT = 0.45;

/** 킥보드에서 굴러떨어지기: 앞으로 튕겨 구르고, 주저앉아 머리를 흔들고, 일어난다 */
export class Tumble {
  t = 0; done = false; /** 골반 위치 */ c = V(); end = V(); private vy: number; private v: number; private roll: number; private turns: number; private f: THREE.Vector3; private r: THREE.Vector3; private from: Record<'footL' | 'footR' | 'handL' | 'handR', THREE.Vector3>; private sitY = 0;
  onHit?: (p: THREE.Vector3, v: number) => void;
  constructor(private anim: Animator, readonly yaw: number, speed: number, private side: number, private ground: (x: number, z: number) => number, private push: (p: THREE.Vector3) => void) {
    this.v = speed * 0.92; this.vy = 1 + speed * 0.12; this.turns = speed > 4.2 ? 2 : 1; this.roll = this.turns > 1 ? 1.5 : 1.1; this.f = V(Math.sin(yaw), 0, Math.cos(yaw)); this.r = V(Math.cos(yaw), 0, -Math.sin(yaw)); anim.bone('hips').getWorldPosition(this.c);
    const l = (n: 'footL' | 'footR' | 'handL' | 'handR') => { const d = anim.bone(n).getWorldPosition(V()).sub(this.c); return V(d.dot(this.r), d.y, d.dot(this.f)); }; this.from = { footL: l('footL'), footR: l('footR'), handL: l('handL'), handR: l('handR') };
  }
  private world(p: THREE.Vector3, up: THREE.Quaternion) { return V().addScaledVector(this.r, p.x).addScaledVector(Y, p.y).addScaledVector(this.f, p.z).applyQuaternion(up).add(this.c); }
  /** 지금 자세를 up만큼 돌렸을 때 골반이 있어야 할 최소 높이 */
  private rest(up: THREE.Quaternion) {
    const a = this.anim, root = a.bone('hips').parent!, inv = root.getWorldQuaternion(Q()).invert(), hip = a.bone('hips').getWorldPosition(V()), yq = Q().setFromAxisAngle(Y, this.yaw), pts: [THREE.Vector3, number][] = [[a.bone('head').localToWorld(V(0, 0.1, 0)), 0.14], [a.bone('chest').localToWorld(V(0, -0.05, -0.22)), 0.08], [hip.clone(), 0.12]];
    for (const n of ['shinL', 'shinR', 'footL', 'footR'] as const) pts.push([a.bone(n).getWorldPosition(V()), 0.06]); let y = -1e9;
    for (const [p, r] of pts) { p.sub(hip).applyQuaternion(inv).applyQuaternion(yq).applyQuaternion(up); y = Math.max(y, this.ground(this.c.x + p.x, this.c.z + p.z) + r - p.y); } return y;
  }
  step(dt: number): AnimInput {
    this.t += dt; const t = this.t, R = this.roll, u = clamp(t / R), w = u ** 1.25, sit = smooth(0.74, 1, u), up2 = clamp((t - R - 0.75) / 0.95), stand = up2 > 0, tuck = smooth(0, 0.2, t) * (1 - sit);
    // 회전: 어깨 쪽으로 비스듬히 구르다가 뒤로 살짝 기댄 채 앉는다
    let th = (this.turns * TAU - 0.32) * (1 - (1 - w) ** 1.5); if (stand) th = lerp(-0.32, 0.8, smooth(0, 0.42, up2)) * (1 - smooth(0.42, 1, up2));
    const up = Q().setFromAxisAngle(this.r, th).multiply(Q().setFromAxisAngle(this.f, this.side * 0.55 * Math.sin(Math.PI * u) * (stand ? 0 : 1)));
    if (!stand) {
      this.v *= Math.exp(-dt * lerp(0.5, 5, u)); if (u >= 1) this.v = 0; const x = this.c.x, z = this.c.z; this.c.addScaledVector(this.f, this.v * dt).addScaledVector(this.r, this.side * 1.9 * Math.exp(-3.2 * t) * (1 - sit) * dt); this.push(this.c); const go = Math.hypot(this.c.x - x, this.c.z - z) / Math.max(dt, 1e-4); if (go < this.v * 0.7) this.v = go;
      this.vy -= 13 * dt; this.c.y += this.vy * dt; const m = this.rest(up); if (this.c.y < m) { if (this.vy < -1.1) this.onHit?.(V(this.c.x, this.ground(this.c.x, this.c.z), this.c.z), -this.vy); this.c.y = u < 1 ? m : lerp(this.c.y, m, 0.5); this.vy = Math.max(0, this.vy * -0.22); } this.sitY = this.c.y; this.end.copy(this.c).addScaledVector(this.f, FOOT); this.end.y = this.ground(this.end.x, this.end.z);
    } else {
      const a = this.end.clone().addScaledVector(this.f, -FOOT), k = smooth(0, 0.55, up2), h = smooth(0.18, 0.95, up2); this.c.set(lerp(a.x, this.end.x, k), lerp(this.sitY, this.end.y + DIM.hipY, h), lerp(a.z, this.end.z, k)); if (up2 >= 1) this.done = true;
    }
    const goal = (n: 'footL' | 'footR' | 'handL' | 'handR', ball: THREE.Vector3) => { const p = this.from[n].clone().lerp(ball, smooth(0, 0.24, t)); return this.world(p, up); };
    const foot = (n: 'footL' | 'footR', s: number) => { const g = V().copy(this.end).addScaledVector(this.r, s * 0.1).addScaledVector(this.f, s * 0.022); g.y = this.ground(g.x, g.z) + DIM.ankle; return { pos: goal(n, V(s * 0.075, -0.36, 0.17)).lerp(g, sit), w: 1 }; };
    const dive = smooth(0, 0.16, t) * (1 - smooth(0.22, 0.42, t)), hb = (s: number) => V(s * 0.12, 0.2, 0.3).lerp(V(s * 0.15, 0.5, 0.34), dive), hw = 1 - smooth(0.35, 0.8, up2), head = this.anim.bone('head').localToWorld(V(-0.1, 0.13, 0.05)), floor = V().copy(this.c).addScaledVector(this.r, 0.27).addScaledVector(this.f, -0.06); floor.y = this.ground(floor.x, floor.z) + 0.05;
    const dizzy = sit * (1 - smooth(0, 0.3, up2)), sh = Math.sin(Math.max(0, t - R) * 13) * smooth(0, 0.15, t - R) * (1 - smooth(0.45, 0.75, t - R)), look = this.anim.bone('head').getWorldPosition(V()).addScaledVector(this.f, 1).addScaledVector(this.r, sh * 0.6); look.y -= 0.15;
    const pos = this.c.clone().sub(V(0, DIM.hipY, 0).applyQuaternion(up));
    return { pos, yaw: this.yaw, speed: 0, ground: this.ground, up, pose: { ride: 1, tumble: true, flat: sit, footL: foot('footL', 1), footR: foot('footR', -1), handL: { pos: goal('handL', hb(1)).lerp(floor, sit), w: hw }, handR: { pos: goal('handR', hb(-1)).lerp(head, sit), w: hw }, pitch: 0.75 * tuck + 0.4 * dizzy, nod: 0.8 * tuck, look: { pos: look, w: dizzy } } };
  }
}
