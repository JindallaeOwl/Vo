import * as THREE from 'three';
import { Col, addCol, box, cyl, getGlow, getMat, groundSmooth, laneX, prep, push } from './world';
import { jitter } from './psx';
import { Spring, clamp, damp, lerp } from './util';

const v3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), Y = v3(0, 1, 0);
export const SEAT = v3(0.33, -0.01, 0.82), STAND = v3(1.12, 0, 0.4);

/* 작은 흰색 경트럭. 앞은 +Z, 운전석은 왼쪽(+X) */
export class Truck {
  g = new THREE.Group(); pos = v3(); yaw = 0; v = 0; side = 0; steer = 0; tilt = new THREE.Quaternion(); door = new THREE.Group(); open = 0; wheel = new THREE.Group(); col: Col; engine = 0; braking = false; slip = 0; pulse = 0;
  spot: THREE.SpotLight; onTrack?: (x: number, z: number, yaw: number) => void; hit = 0;
  private wheels: { o: THREE.Group; s: THREE.Group; front: boolean }[] = []; private px = new Spring(0, 1.9, 0.35); private rz = new Spring(0, 1.8, 0.32); private y = new Spring(0, 3, 0.55); private pt = 0; private rl = 0; private dist = 0; private stuck = 0; private safe = v3(); private safeYaw = 0;
  private tail: THREE.MeshBasicMaterial; private head: THREE.MeshBasicMaterial; private cone: THREE.Mesh; private dome: THREE.PointLight; private flares: THREE.Sprite[] = []; private reds: THREE.Sprite[] = [];
  constructor(scene: THREE.Scene) {
    const g = this.g, add = (o: THREE.Object3D, geo: THREE.BufferGeometry, t: string, k = 'metal', m?: THREE.Material) => { const e = new THREE.Mesh(prep(geo, t), m ?? getMat(k)); e.castShadow = !m; e.receiveShadow = true; o.add(e); return e; };
    const W = '#e4e2dc', D = '#2b2c30', M = '#8a8b90';
    add(g, box(1.1, 0.14, 3.0, 0, 0.42, -0.05), D); add(g, box(1.38, 0.05, 1.2, 0, 0.5, 1.02), D);
    // 운전실: 유리 너머로 안이 보인다
    add(g, box(1.4, 0.56, 0.07, 0, 0.76, 1.63), W); add(g, box(1.3, 0.12, 0.05, 0, 0.44, 1.65), M); add(g, box(1.42, 0.16, 0.1, 0, 0.46, 1.67), D); add(g, box(1.3, 0.16, 0.2, 0, 0.96, 1.5), '#3a3b40');
    for (const s of [-1, 1]) { add(g, new THREE.BoxGeometry(0.07, 0.82, 0.08).rotateX(-0.2).translate(s * 0.665, 1.4, 1.53), W); add(g, box(0.07, 1.32, 0.12, s * 0.665, 1.14, 0.43), W); }
    add(g, box(1.4, 0.07, 1.12, 0, 1.82, 0.93), W); add(g, box(1.32, 0.13, 1.02, 0, 1.91, 0.92), '#f2f2f3', 'snow'); add(g, box(1.4, 0.62, 0.06, 0, 0.8, 0.4), W); add(g, box(1.4, 0.16, 0.06, 0, 1.73, 0.4), W);
    add(g, box(0.05, 0.6, 1.1, -0.68, 0.78, 0.98), W); add(g, box(0.05, 0.05, 1.08, -0.68, 1.09, 0.98), D);
    const glass = new THREE.MeshLambertMaterial({ color: '#20242a', transparent: true, opacity: 0.38, depthWrite: false, side: THREE.DoubleSide }), gl = (o: THREE.Object3D, geo: THREE.BufferGeometry) => { const m = new THREE.Mesh(geo, glass); m.renderOrder = 2; o.add(m); };
    gl(g, new THREE.PlaneGeometry(1.26, 0.8).rotateX(-0.2).translate(0, 1.4, 1.53)); gl(g, new THREE.PlaneGeometry(1.26, 0.56).translate(0, 1.38, 0.4)); gl(g, new THREE.PlaneGeometry(1.0, 0.68).rotateY(-Math.PI / 2).translate(-0.68, 1.44, 0.98));
    for (const s of [-1, 1]) add(g, new THREE.BoxGeometry(0.5, 0.02, 0.02).rotateZ(0.12).translate(s * 0.28, 1.06, 1.63), '#111114');
    add(g, box(1.2, 0.24, 0.5, 0, 0.66, 0.72), '#4b423c', 'wood'); add(g, box(0.5, 0.42, 0.1, -0.33, 1.0, 0.5), '#4b423c', 'wood');
    // 문
    this.door.position.set(0.69, 0, 1.47); g.add(this.door); const d = this.door; add(d, box(0.05, 0.6, 0.98, 0, 0.78, -0.5), W); add(d, box(0.05, 0.05, 0.98, 0, 1.09, -0.5), D); add(d, box(0.045, 0.7, 0.05, 0, 1.42, -0.965), W); add(d, box(0.045, 0.05, 0.86, 0, 1.76, -0.56), W); add(d, box(0.04, 0.04, 0.14, 0.03, 0.98, -0.86), D); gl(d, new THREE.PlaneGeometry(0.84, 0.64).rotateY(Math.PI / 2).translate(0, 1.43, -0.5));
    for (const s of [-1, 1]) { const o = s > 0 ? d : g, x = s > 0 ? 0.13 : -0.82, z = s > 0 ? -0.06 : 1.41; add(o, box(0.16, 0.03, 0.03, x - s * 0.04, 1.2, z), D); add(o, box(0.13, 0.2, 0.05, x + s * 0.04, 1.26, z), D); }
    // 짐칸과 종이 상자
    add(g, box(1.42, 0.07, 2.05, 0, 0.7, -0.68), M); add(g, box(1.3, 0.02, 1.95, 0, 0.745, -0.68), '#3a3a3d', 'wood'); for (const s of [-1, 1]) { add(g, box(0.05, 0.28, 2.05, s * 0.7, 0.86, -0.68), W); for (let i = 0; i < 5; i++) add(g, box(0.02, 0.2, 0.03, s * 0.73, 0.86, -1.5 + i * 0.41), M); } add(g, box(1.42, 0.28, 0.05, 0, 0.86, -1.7), W); add(g, box(1.42, 0.3, 0.05, 0, 0.87, 0.33), W);
    const bx = (x: number, y: number, z: number, w: number, h: number, l: number, ry: number) => { const o = new THREE.Group(); o.position.set(x, y, z); o.rotation.y = ry; g.add(o); add(o, box(w, h, l, 0, h / 2, 0), '#b98246', 'plaster'); add(o, box(0.07, 0.006, l + 0.004, 0, h, 0), '#dcc08c'); add(o, box(0.14, 0.09, 0.006, w * 0.22, h * 0.6, -l / 2), '#efe9dc'); }; bx(-0.3, 0.76, -0.1, 0.6, 0.42, 0.55, 0.04); bx(0.36, 0.76, -0.2, 0.5, 0.34, 0.5, -0.12); bx(-0.2, 1.18, -0.12, 0.42, 0.28, 0.4, 0.3);
    for (const [x, z, f] of [[0.6, 1.02, 1], [-0.6, 1.02, 1], [0.6, -1.08, 0], [-0.6, -1.08, 0]]) { const o = new THREE.Group(), s = new THREE.Group(); o.position.set(x, 0.27, z); g.add(o); o.add(s); add(s, cyl(0.27, 0.27, 0.17, 12).rotateZ(Math.PI / 2), '#1b1b1e'); add(s, cyl(0.15, 0.15, 0.18, 8).rotateZ(Math.PI / 2), '#a4a5aa'); add(s, box(0.185, 0.05, 0.2), '#5a5b60'); this.wheels.push({ o, s, front: !!f }); add(g, box(0.06, 0.05, 0.66, x * 1.13, 0.6, z), D); }
    add(g, box(0.42, 0.14, 0.01, 0, 0.55, -1.73), '#4c7a5a');
    this.wheel.position.set(SEAT.x, 1.07, 1.17); this.wheel.rotation.x = -0.95; g.add(this.wheel); add(this.wheel, new THREE.TorusGeometry(0.155, 0.014, 5, 14), '#17171a'); add(this.wheel, box(0.3, 0.03, 0.015), '#17171a'); add(this.wheel, box(0.05, 0.05, 0.02), '#17171a');
    this.head = new THREE.MeshBasicMaterial({ color: '#3a3a3a' }); this.tail = new THREE.MeshBasicMaterial({ color: '#4a1512' });
    for (const s of [-1, 1]) { const h = new THREE.Mesh(cyl(0.085, 0.085, 0.03, 8).rotateX(Math.PI / 2).translate(s * 0.52, 0.8, 1.675), this.head), t = new THREE.Mesh(box(0.2, 0.09, 0.03, s * 0.55, 0.6, -1.72), this.tail); g.add(h, t); const fl = (c: string, x: number, y: number, z: number, a: THREE.Sprite[]) => { const q = new THREE.Sprite(new THREE.SpriteMaterial({ map: getGlow(), color: c, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false })); q.position.set(x, y, z); q.visible = false; g.add(q); a.push(q); }; fl('#ffe9c0', s * 0.52, 0.8, 1.74, this.flares); fl('#ff3a28', s * 0.55, 0.6, -1.78, this.reds); }
    this.spot = new THREE.SpotLight('#ffe6bd', 0, 26, 0.62, 0.75, 1.3); this.spot.position.set(0, 0.95, 1.6); this.spot.target.position.set(0, -0.1, 8); g.add(this.spot, this.spot.target);
    const cg = new THREE.ConeGeometry(2.5, 7, 14, 1, true).translate(0, -3.5, 0).rotateX(-Math.PI / 2); this.cone = new THREE.Mesh(cg, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { k: { value: 0 } }, vertexShader: 'varying float z; void main(){ z=position.z/7.; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }', fragmentShader: 'varying float z; uniform float k; void main(){ gl_FragColor=vec4(vec3(1.,.88,.66),pow(1.-z,2.2)*.085*k); }' })); this.cone.position.set(0, 0.8, 1.68); this.cone.rotation.x = 0.05; g.add(this.cone);
    this.dome = new THREE.PointLight('#ffd9a0', 0, 2.4, 1.5); this.dome.position.set(0, 1.68, 0.95); g.add(this.dome); jitter(this.head); jitter(this.tail);
    scene.add(g); this.col = addCol(0, 0, 0.74, 1.74, 0, -9, 99, false); this.place(laneX(-24) - 1.35, -24, 0.02);
  }
  place(x: number, z: number, yaw: number) { this.pos.set(x, groundSmooth(x, z), z); this.y.x = this.pos.y; this.y.v = 0; this.yaw = yaw; this.v = this.side = 0; this.safe.copy(this.pos); this.safeYaw = yaw; this.sync(0); }
  world(p: THREE.Vector3) { return p.clone().applyMatrix4(this.g.matrixWorld); }
  update(dt: number, gas: number, turn: number, on: boolean) {
    this.engine = damp(this.engine, on ? 1 : 0, 3, dt); const max = 9.5, back = -3.2; this.braking = on && ((gas < 0 && this.v > 0.4) || (gas > 0 && this.v < -0.4));
    if (this.braking) this.v -= Math.sign(this.v) * Math.min(Math.abs(this.v), 9 * dt); else if (gas) { const t = gas > 0 ? max : back; this.v += (t - this.v) * (1 - Math.exp(-dt * (gas > 0 ? 0.55 : 0.9))); } else this.v *= Math.exp(-(on ? 0.7 : 5) * dt); if (!gas && Math.abs(this.v) < 0.05) this.v = 0;
    this.steer = damp(this.steer, turn * lerp(0.56, 0.24, clamp(Math.abs(this.v) / max)), turn ? 5 : 7, dt);
    const rate = (this.v * Math.tan(this.steer)) / 2.1; this.yaw += rate * dt;
    // 눈길: 뒤가 살짝 흐른다
    this.side += -rate * this.v * 0.34 * dt * 2.2; this.side *= Math.exp(-(this.braking ? 2.2 : 3.6) * dt); this.side = clamp(this.side, -2.2, 2.2); this.slip = Math.abs(this.side) + (this.braking ? Math.abs(this.v) * 0.2 : 0);
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw), vx = s * this.v + c * this.side, vz = c * this.v - s * this.side; this.pos.x += vx * dt; this.pos.z += vz * dt;
    // 충돌: 앞, 가운데, 뒤 세 원
    this.hit = 0; for (const o of [1.05, 0, -1.05]) { const p = { x: this.pos.x + s * o, z: this.pos.z + c * o }, x0 = p.x, z0 = p.z; const pen = push(p, 0.76, this.col); if (pen > 1e-4) { const dx = p.x - x0, dz = p.z - z0; this.pos.x += dx; this.pos.z += dz; this.yaw += clamp((dx * c - dz * s) * o * 0.35, -0.05, 0.05); const l = Math.hypot(dx, dz), into = -(vx * dx + vz * dz) / l; if (into > 0.2) { this.hit = Math.max(this.hit, into); this.v *= Math.exp(-into * 0.35); this.side *= 0.5; } } }
    if (on && gas && Math.abs(this.v) < 0.35) this.stuck += dt; else { this.stuck = Math.max(0, this.stuck - dt * 2); if (!this.hit && Math.abs(this.v) > 2) { this.safe.copy(this.pos); this.safeYaw = this.yaw; } }
    if (this.stuck > 3.5) { this.place(this.safe.x, this.safe.z, this.safeYaw); this.stuck = 0; }
    this.dist += Math.hypot(vx, vz) * dt; if (this.dist > 0.3) { this.dist = 0; for (const e of [-0.6, 0.6]) this.onTrack?.(this.pos.x + c * e - s * 1.08, this.pos.z - s * e - c * 1.08, Math.atan2(vx, vz)); }
    for (const w of this.wheels) { w.s.rotation.x += (this.v / 0.27) * dt; if (w.front) w.o.rotation.y = this.steer; } this.wheel.rotation.z = -this.steer * 1.5;
    this.px.step(clamp(-(this.braking ? -Math.sign(this.v) : gas * (1 - Math.abs(this.v) / max)) * 0.03, -0.05, 0.05) + Math.sin(performance.now() * 0.05) * 0.0006 * this.engine, dt); this.rz.step(clamp(rate * this.v * 0.012, -0.075, 0.075), dt); this.sync(dt);
  }
  private sync(dt: number) {
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw), h = (lx: number, lz: number) => groundSmooth(this.pos.x + c * lx + s * lz, this.pos.z - s * lx + c * lz), a = h(0.6, 1.02), b = h(-0.6, 1.02), d = h(0.6, -1.08), e = h(-0.6, -1.08);
    const y = (a + b + d + e) / 4; if (dt) this.y.step(y, dt); else this.y.x = y; this.pos.y = this.y.x; const p = -Math.atan((a + b - d - e) / 4.2), r = Math.atan((a + d - b - e) / 2.4); this.pt = dt ? damp(this.pt, p, 12, dt) : p; this.rl = dt ? damp(this.rl, r, 12, dt) : r;
    const loc = new THREE.Quaternion().setFromEuler(new THREE.Euler(this.pt + this.px.x, 0, this.rl + this.rz.x)), q = new THREE.Quaternion().setFromAxisAngle(Y, this.yaw); this.tilt.copy(q).multiply(loc).multiply(q.clone().invert()); this.g.position.copy(this.pos); this.g.quaternion.copy(q).multiply(loc); this.door.rotation.y = -this.open * 1.15; this.g.updateMatrixWorld(true);
    Object.assign(this.col, { x: this.pos.x, z: this.pos.z, c, s });
    const k = this.engine; this.head.color.setRGB(lerp(0.1, 3, k), lerp(0.1, 2.6, k), lerp(0.1, 1.9, k)); const t = this.braking ? 1 : 0.45 * k + this.pulse * 0.5; this.tail.color.setRGB(0.12 + t * 2, 0.02 + t * 0.12, 0.015 + t * 0.08); this.spot.intensity = 70 * k; (this.cone.material as THREE.ShaderMaterial).uniforms.k.value = k; this.cone.visible = k > 0.02; this.dome.intensity = Math.max(this.open, this.pulse * 0.6) * 2.2;
    for (const f of this.flares) { f.visible = k > 0.02; f.scale.setScalar(0.9 * k + 0.01); } for (const f of this.reds) { f.visible = t > 0.02; f.scale.setScalar(0.25 + t * 0.6); f.material.opacity = Math.min(1, t); }
  }
}
