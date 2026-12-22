import * as THREE from 'three';
import { Col, Light, World, addCol, box, cyl, getMat, groundSmooth, onIce, prep, push } from './world';
import { TAU, clamp, damp, lerp, smooth } from './util';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), Y = V(0, 1, 0);
/** 발판 높이, 앞뒤 바퀴 자리 */
export const DECK = 0.158; const R = 0.125, FZ = 0.5, BZ = -0.47, TILT = 0.157, UP = 0.07;

/* 전동 킥보드. 앞은 +Z */
export class Scooter {
  g = new THREE.Group(); pos = V(); yaw = 0; v = 0; side = 0; steer = 0; roll = 0; pitch = 0; tilt = new THREE.Quaternion(); col: Col; on = 0; pulse = 0; hit = 0; braking = false; kick = -1; stand = 1; /** 넘어진 쪽(왼쪽 +1), 0이면 서 있음 */ dn = 0; fallen = 0; /** 가감속에 따른 상체 기울기 */ lean = 0; private fv = 0;
  onTrack?: (x: number, z: number, yaw: number) => void; private bar = new THREE.Group(); private wheels: THREE.Group[] = []; private leg = new THREE.Group(); private tail = new THREE.MeshBasicMaterial({ color: '#3a1210' }); private screen = new THREE.MeshBasicMaterial({ color: '#101215' }); private light: Light; private dist = 0;
  constructor(W: World) {
    const D = '#6b6c73', K = '#2c2d32', O = '#f09a34', add = (o: THREE.Object3D, geo: THREE.BufferGeometry, t: string, mat?: THREE.Material) => { const m = new THREE.Mesh(prep(geo, t), mat ?? getMat('metal')); m.castShadow = !mat; m.receiveShadow = true; o.add(m); return m; };
    const rod = (o: THREE.Object3D, a: number[], b: number[], w: number, t: string, n = 6) => { const A = V(...a), C = V(...b), g = cyl(w, w, A.distanceTo(C), n); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(Y, C.clone().sub(A).normalize())); const c = A.lerp(C, 0.5); add(o, g.translate(c.x, c.y, c.z), t); };
    const g = this.g;
    // 발판: 앞뒤가 좁아지는 도톰한 판, 위에 고무 깔개
    const sh = new THREE.Shape([[-0.07, -0.36], [0.07, -0.36], [0.1, -0.29], [0.1, 0.22], [0.06, 0.32], [-0.06, 0.32], [-0.1, 0.22], [-0.1, -0.29]].map(a => new THREE.Vector2(a[0], -a[1]))); const slab = (k: number, y0: number, h: number) => new THREE.ExtrudeGeometry(sh, { depth: h, bevelEnabled: false }).rotateX(-Math.PI / 2).scale(k, 1, k).translate(0, y0, 0);
    add(g, slab(0.93, 0.078, 0.022), K); add(g, slab(1, 0.1, 0.046), D); add(g, slab(0.88, 0.146, 0.012), '#3a3b41'); add(g, box(0.07, 0.004, 0.022, 0, 0.159, 0.17), O); for (const s of [-1, 1]) add(g, box(0.004, 0.016, 0.07, s * 0.1, 0.122, -0.2), O);
    // 발판에서 솟은 목
    add(g, new THREE.BoxGeometry(0.085, 0.07, 0.24).rotateX(-0.72).translate(0, 0.205, 0.36), D); add(g, new THREE.BoxGeometry(0.075, 0.15, 0.085).rotateX(-TILT).translate(0, 0.33, 0.462), D);
    // 뒷바퀴 덮개: 부채꼴로 둘러싼 조각들
    const fender = (o: THREE.Object3D, y: number, z: number, a0: number, a1: number, n: number, w: number) => { for (let i = 0; i < n; i++) { const a = lerp(a0, a1, (i + 0.5) / n), l = ((a1 - a0) / n) * 0.155 * 1.12; add(o, new THREE.BoxGeometry(w, 0.018, l).translate(0, 0.152, 0).rotateX(a).translate(0, y, z), D); } }; fender(g, R, BZ, -1.75, 1.15, 7, 0.1); for (const s of [-1, 1]) add(g, new THREE.BoxGeometry(0.018, 0.05, 0.2).translate(s * 0.052, 0.12, BZ + 0.09), D); add(g, box(0.05, 0.028, 0.012, 0, 0.215, BZ - 0.135), '#ffffff', this.tail);
    const wheel = (o: THREE.Object3D, y: number, z: number) => { const w = new THREE.Group(); w.position.set(0, y, z); o.add(w); add(w, new THREE.TorusGeometry(R - 0.026, 0.026, 6, 16).rotateY(Math.PI / 2), '#232327'); add(w, cyl(R - 0.03, R - 0.03, 0.03, 12).rotateZ(Math.PI / 2), '#3d3e44'); add(w, cyl(0.045, 0.045, 0.062, 8).rotateZ(Math.PI / 2), D); for (const s of [-1, 1]) add(w, new THREE.TorusGeometry(R - 0.043, 0.0045, 4, 16).rotateY(Math.PI / 2).translate(s * 0.021, 0, 0), O); for (let i = 0; i < 5; i++) add(w, box(0.036, 0.05, 0.012).translate(0, 0.06, 0).rotateX((i / 5) * TAU), '#55565c'); this.wheels.push(w); }; wheel(g, R, BZ);
    // 조향부: 뒤로 살짝 누운 축을 따라 돈다
    const t = new THREE.Group(); t.position.set(0, R, FZ); t.rotation.x = -TILT; g.add(t); t.add(this.bar); const b = this.bar; wheel(b, 0, 0);
    for (const s of [-1, 1]) { rod(b, [s * 0.046, 0, 0], [s * 0.046, 0.16, 0], 0.014, D); add(b, box(0.012, 0.05, 0.026, s * 0.06, 0.02, 0), O); } fender(b, 0, 0, -0.75, 1, 5, 0.085); add(b, box(0.115, 0.045, 0.06, 0, 0.17, 0), D);
    rod(b, [0, 0.17, 0], [0, 0.86, 0], 0.021, '#34353a', 8); add(b, box(0.062, 0.1, 0.07, 0, 0.3, 0), K); add(b, box(0.03, 0.09, 0.02, 0, 0.31, -0.042), D); add(b, box(0.055, 0.05, 0.05, 0, 0.87, 0), K);
    rod(b, [-0.23, 0.9, -0.005], [0.23, 0.9, -0.005], 0.0125, '#34353a'); for (const s of [-1, 1]) rod(b, [s * 0.135, 0.9, -0.005], [s * 0.24, 0.9, -0.005], 0.0185, '#77787e', 7);
    add(b, new THREE.BoxGeometry(0.07, 0.022, 0.085).rotateX(0.35).translate(0, 0.915, -0.012), K); add(b, new THREE.BoxGeometry(0.05, 0.004, 0.05).rotateX(0.35).translate(0, 0.928, -0.016), '#ffffff', this.screen); rod(b, [0.12, 0.895, 0.012], [0.21, 0.885, 0.045], 0.005, K, 4); add(b, box(0.03, 0.022, 0.035, 0.115, 0.897, 0.005), K); // 브레이크 레버
    add(b, box(0.05, 0.035, 0.03, 0, 0.8, 0.03), K); const lens = add(b, box(0.036, 0.022, 0.006, 0, 0.8, 0.047), '#ffffff', new THREE.MeshBasicMaterial({ color: '#d8dade' })); lens.castShadow = false;
    { const p = [[0.11, 0.9, 0.02], [0.075, 0.8, 0.075], [0.035, 0.66, 0.07], [0.028, 0.5, 0.035], [0.04, 0.34, 0.05], [0.055, 0.2, 0.045], [0.052, 0.05, 0.02]]; for (let i = 1; i < p.length; i++) rod(b, p[i - 1], p[i], 0.0045, K, 4); } // 브레이크 선
    // 손잡이 쪽만 키에 맞춰 올린다
    for (const m of b.children) if (m instanceof THREE.Mesh) { const p = m.geometry.attributes.position; for (let i = 0; i < p.count; i++) if (p.getY(i) > 0.6) p.setY(i, p.getY(i) + UP); }
    this.leg.position.set(0.075, 0.09, 0.05); g.add(this.leg); rod(this.leg, [0, 0, 0], [0.05, -0.095, -0.03], 0.008, K, 5);
    W.scene.add(g); this.col = addCol(0, 0, 0.12, 0.58, 0, -9, 0, false); W.grp = -1; this.light = W.light(V(), '#fff0d2', 9, 8, false, 0.7); W.grp = 0;
  }
  place(x: number, z: number, yaw: number) { this.pos.set(x, groundSmooth(x, z), z); this.yaw = yaw; this.v = this.side = this.steer = this.dn = this.fallen = 0; this.sync(0); }
  /** 옆으로 넘어지며 미끄러진다 */
  drop(side: number) { this.dn = side; this.fallen = 0; this.fv = 0.6; this.kick = -1; }
  world(p: THREE.Vector3) { return p.applyMatrix4(this.g.matrixWorld); }
  /** 왼손(+1), 오른손(-1)이 쥐는 자리 */
  grip(s: number) { return this.bar.localToWorld(V(s * 0.185, 0.905 + UP, -0.012)); }
  update(dt: number, gas: number, turn: number, riding: boolean) {
    this.on = damp(this.on, riding ? 1 : 0, 6, dt); this.light.want = riding ? 1 : 0; this.stand = damp(this.stand, riding ? 0 : 1, 9, dt); const slide = !riding && this.dn !== 0, max = 7, ice = onIce(this.pos.x, this.pos.z); this.braking = riding && ((gas < 0 && this.v > 0.3) || (gas > 0 && this.v < -0.2)); this.hit = 0;
    if (riding && gas > 0 && this.v < 0.5 && this.v > -0.1 && this.kick < 0) this.kick = 0; if (this.kick >= 0) { this.kick += dt / 0.72; if (this.kick >= 1 || !riding) this.kick = -1; }
    if (this.braking) this.v -= Math.sign(this.v) * Math.min(Math.abs(this.v), (ice ? 2.6 : 7) * dt); else if (gas && riding) { const push = this.kick >= 0 ? smooth(0.2, 0.45, this.kick) : 1; this.v += ((gas > 0 ? max : -1.1) - this.v) * (1 - Math.exp(-dt * (gas > 0 ? 0.75 : 2) * push)); } else if (slide) { this.v -= Math.sign(this.v) * Math.min(Math.abs(this.v), (ice ? 1.5 : 4.2) * dt); this.yaw += this.dn * this.v * 0.22 * dt; } else this.v *= Math.exp(-(riding ? 0.55 : 6) * dt); if (!gas && Math.abs(this.v) < 0.06) this.v = 0;
    const f = clamp(Math.abs(this.v) / max); this.steer = damp(this.steer, turn * lerp(0.6, 0.17, Math.sqrt(f)), turn ? 6 : 8, dt); const rate = (this.v * Math.tan(this.steer)) / 0.97; this.yaw += rate * dt;
    this.side += -rate * this.v * (ice ? 0.7 : 0.16) * dt; this.side = clamp(this.side * Math.exp(-(ice ? 1.3 : 6) * dt), -2, 2);
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw), vx = s * this.v + c * this.side, vz = c * this.v - s * this.side; if (riding || slide) { this.pos.x += vx * dt; this.pos.z += vz * dt; }
    if (riding || (slide && this.v)) for (const o of [0.42, -0.35]) { const p = { x: this.pos.x + s * o, z: this.pos.z + c * o }, x0 = p.x, z0 = p.z; if (push(p, 0.24, this.col) > 1e-4) { const dx = p.x - x0, dz = p.z - z0, l = Math.hypot(dx, dz); this.pos.x += dx; this.pos.z += dz; this.yaw += clamp((dx * c - dz * s) * o * 0.9, -0.06, 0.06); const into = l > 1e-6 ? -(vx * dx + vz * dz) / l : 0; if (into > 0.15) { this.hit = Math.max(this.hit, into); this.v *= Math.exp(-into * 0.4); this.side *= 0.4; } } }
    this.lean = damp(this.lean, this.braking ? -0.05 : 0.04 * clamp(this.v / 5), 9, dt);
    this.roll = damp(this.roll, riding ? clamp(-rate * this.v * 0.075, -0.3, 0.3) : -0.11 * this.stand, 7, dt); if (slide && this.fv) { this.fv += 11 * (0.12 + this.fallen) * dt; this.fallen += this.fv * dt; if (this.fallen >= 1) { this.fallen = 1; this.fv = 0; this.hit = 2; } } if (this.dn) this.roll = lerp(-0.11, -this.dn * 1.41, this.fallen); this.dist += Math.hypot(vx, vz) * dt; if (riding && this.dist > 0.3) { this.dist = 0; this.onTrack?.(this.pos.x + s * BZ, this.pos.z + c * BZ, Math.atan2(vx, vz)); }
    for (const w of this.wheels) w.rotation.x += (this.v / R) * dt; this.sync(dt);
  }
  private sync(dt: number) {
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw), a = groundSmooth(this.pos.x + s * FZ, this.pos.z + c * FZ), b = groundSmooth(this.pos.x + s * BZ, this.pos.z + c * BZ), y = lerp(b, a, -BZ / (FZ - BZ)), p = -Math.atan((a - b) / (FZ - BZ));
    this.pos.y = dt ? damp(this.pos.y, y, 22, dt) : y; this.pitch = dt ? damp(this.pitch, p, 14, dt) : p; const q = new THREE.Quaternion().setFromAxisAngle(Y, this.yaw), loc = new THREE.Quaternion().setFromEuler(new THREE.Euler(this.pitch, 0, this.roll)); this.tilt.copy(q).multiply(loc).multiply(q.clone().invert()); this.g.position.copy(this.pos); this.g.position.y += 0.09 * this.fallen; this.g.quaternion.copy(q).multiply(loc); this.bar.rotation.y = this.steer * 0.65; this.leg.rotation.x = (1 - this.stand) * 1.45; this.g.updateMatrixWorld(true);
    Object.assign(this.col, { x: this.pos.x, z: this.pos.z, c, s }); const t = Math.max(this.braking ? 1 : 0.4 * this.on, this.pulse * 0.8); this.tail.color.setRGB(0.05 + t * 2, 0.012 + t * 0.12, 0.01 + t * 0.08); const k = Math.max(this.on, this.pulse * 0.6); this.screen.color.setRGB(0.02 + k * 0.7, 0.025 + k * 0.95, 0.03 + k * 1.1); this.light.pos.copy(this.world(V(0, 0.75, 1.9))); this.light.glow!.position.copy(this.bar.localToWorld(V(0, 0.8 + UP, 0.07)));
  }
}
