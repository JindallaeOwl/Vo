import * as THREE from 'three';
import { getGlow, ground } from './world';
import { lerp, rng } from './util';

const V = () => new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
function normalAt(x: number, z: number) { const e = 0.15; return new THREE.Vector3(ground(x - e, z) - ground(x + e, z), 2 * e, ground(x, z - e) - ground(x, z + e)).normalize(); }

/** 눈 위 자국. 오래된 것부터 덮어쓴다 */
class Decals {
  mesh: THREE.InstancedMesh; i = 0; private m = new THREE.Matrix4();
  constructor(scene: THREE.Scene, private n: number, w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, opacity: number) {
    const c = document.createElement('canvas'); c.width = c.height = 16; draw(c.getContext('2d')!); const t = new THREE.CanvasTexture(c); t.magFilter = t.minFilter = THREE.NearestFilter; t.colorSpace = THREE.SRGBColorSpace;
    this.mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(w, h).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ map: t, transparent: true, opacity, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }), n);
    this.mesh.count = 0; this.mesh.frustumCulled = false; this.mesh.receiveShadow = true; this.mesh.renderOrder = -1; scene.add(this.mesh);
  }
  put(x: number, z: number, yaw: number, flip = 1) {
    const q = new THREE.Quaternion().setFromUnitVectors(up, normalAt(x, z)).multiply(new THREE.Quaternion().setFromAxisAngle(up, yaw));
    this.mesh.setMatrixAt(this.i, this.m.compose(new THREE.Vector3(x, ground(x, z) + 0.024, z), q, new THREE.Vector3(flip, 1, 1))); this.i = (this.i + 1) % this.n; this.mesh.count = Math.max(this.mesh.count, this.i || this.n); this.mesh.instanceMatrix.needsUpdate = true;
  }
}
interface Puff { s: THREE.Sprite; v: THREE.Vector3; t: number; life: number; a: number; b: number; o: number }
export class Fx {
  foot: Decals; tire: Decals; thin: Decals; old: Decals; private puffs: Puff[] = []; private k = 0; private r = rng(9);
  constructor(scene: THREE.Scene) {
    const boot = (g: CanvasRenderingContext2D) => { g.fillStyle = '#4c4d52'; g.fillRect(5, 1, 6, 1); g.fillRect(4, 2, 8, 7); g.fillRect(5, 9, 5, 1); g.fillRect(5, 11, 6, 4); g.fillStyle = '#38393e'; for (const y of [3, 5, 7, 12]) g.fillRect(5, y, 5, 1); };
    this.old = new Decals(scene, 700, 0.15, 0.3, boot, 0.55); this.foot = new Decals(scene, 500, 0.14, 0.27, boot, 0.8);
    this.tire = new Decals(scene, 1600, 0.17, 0.34, g => { g.fillStyle = '#5a5b60'; g.fillRect(1, 0, 14, 16); g.fillStyle = '#3f4045'; for (let y = 0; y < 16; y += 4) { g.fillRect(2, y, 5, 2); g.fillRect(9, y + 2, 5, 2); } }, 0.6);
    this.thin = new Decals(scene, 700, 0.055, 0.34, g => { g.fillStyle = '#55565b'; g.fillRect(0, 0, 16, 16); g.fillStyle = '#3f4045'; for (let y = 0; y < 16; y += 4) g.fillRect(3, y, 10, 2); }, 0.55);
    for (let i = 0; i < 80; i++) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: getGlow(), transparent: true, depthWrite: false, opacity: 0 })); s.visible = false; scene.add(s); this.puffs.push({ s, v: V(), t: 1, life: 1, a: 0, b: 0, o: 0 }); }
  }
  puff(p: THREE.Vector3, v: THREE.Vector3, life: number, a: number, b: number, o: number, color = '#d9dadd') { const q = this.puffs[(this.k = (this.k + 1) % this.puffs.length)]; q.s.position.copy(p); q.v.copy(v); q.t = 0; q.life = life; q.a = a; q.b = b; q.o = o; q.s.material.color.set(color); q.s.visible = true; }
  jit(n: number) { return new THREE.Vector3((this.r() - 0.5) * n, (this.r() - 0.5) * n, (this.r() - 0.5) * n); }
  update(dt: number) { for (const q of this.puffs) if (q.s.visible) { q.t += dt; const t = q.t / q.life; if (t >= 1) { q.s.visible = false; continue; } q.s.position.addScaledVector(q.v, dt); q.v.multiplyScalar(Math.exp(-1.3 * dt)); q.v.y += 0.05 * dt; q.v.x += 0.12 * dt; q.s.scale.setScalar(lerp(q.a, q.b, Math.sqrt(t))); q.s.material.opacity = q.o * Math.min(1, t * 8) * (1 - t); } }
}
