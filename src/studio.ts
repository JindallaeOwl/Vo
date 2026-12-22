import * as THREE from 'three';
import { Animator, GaitParams, TUNE } from './animator';
import { createGirl } from './girl';
import { Psx } from './psx';
import { damp, dampAng } from './util';

/* 캐릭터 테스트 화면: 주소 끝에 #studio */
export function startStudio(canvas: HTMLCanvasElement) {
  const psx = new Psx(canvas), scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(32, 1, 0.1, 60); scene.background = new THREE.Color('#7c7d80');
  scene.add(new THREE.HemisphereLight('#e4e6ea', '#66666c', 2.2)); const sun = new THREE.DirectionalLight('#fff0d8', 2.4); sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024); Object.assign(sun.shadow.camera, { left: -2, right: 2, top: 2, bottom: -2 }); sun.shadow.normalBias = 0.02; scene.add(sun, sun.target);
  const gc = document.createElement('canvas'); gc.width = gc.height = 32; const gx = gc.getContext('2d')!; gx.fillStyle = '#a2a3a6'; gx.fillRect(0, 0, 32, 32); gx.fillStyle = '#8e8f93'; gx.fillRect(0, 0, 16, 16); gx.fillRect(16, 16, 16, 16);
  const gt = new THREE.CanvasTexture(gc); gt.magFilter = THREE.NearestFilter; gt.wrapS = gt.wrapT = THREE.RepeatWrapping; gt.repeat.set(200, 200); gt.colorSpace = THREE.SRGBColorSpace;
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), new THREE.MeshLambertMaterial({ map: gt })); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
  const girl = createGirl(), anim = new Animator(girl); scene.add(girl.root);
  const st = { mode: '대기', speed: 0, want: 0, slow: 1, circle: false, view: 0.6, pitch: 0.12, dist: 4.2, yaw: 0, pos: new THREE.Vector3(), freeze: false };
  const step = (dt: number) => { st.speed = damp(st.speed, st.want, 7, dt); if (st.circle) st.yaw += dt * Math.min(1.6, st.speed); st.pos.x += Math.sin(st.yaw) * st.speed * dt; st.pos.z += Math.cos(st.yaw) * st.speed * dt; anim.update({ pos: st.pos, yaw: st.yaw, speed: st.speed, ground: () => 0 }, dt); };
  const draw = () => { const a = st.view + (st.circle ? 0 : st.yaw); cam.position.set(st.pos.x + Math.sin(a) * st.dist * Math.cos(st.pitch), 0.84 + Math.sin(st.pitch) * st.dist, st.pos.z + Math.cos(a) * st.dist * Math.cos(st.pitch)); cam.lookAt(st.pos.x, 0.82, st.pos.z); sun.position.set(st.pos.x + 2, 4, st.pos.z + 2.5); sun.target.position.copy(st.pos); psx.render(scene, cam); };

  const ui = document.createElement('div'); ui.className = 'studio'; document.body.append(ui);
  const btn = (label: string, f: () => void) => { const b = document.createElement('button'); b.textContent = label; b.onclick = f; return b; };
  const row = (...e: HTMLElement[]) => { const d = document.createElement('div'); d.className = 'row'; d.append(...e); ui.append(d); };
  row(btn('대기', () => (st.want = 0)), btn('걷기', () => { st.want = 1.58; pick('walk'); }), btn('달리기', () => { st.want = 4.5; pick('run'); }), btn('전력 질주', () => { st.want = 6.6; pick('sprint'); }), btn('돌기', () => (st.circle = !st.circle)));
  row(btn('앞', () => (st.view = 0)), btn('옆', () => (st.view = Math.PI / 2)), btn('뒤', () => (st.view = Math.PI)), btn('느리게', () => (st.slow = st.slow === 1 ? 0.2 : 1)), btn('멈춤', () => (st.freeze = !st.freeze)));
  const names: Record<keyof GaitParams, [string, number, number]> = { stride: ['보폭', 0.6, 3.4], duty: ['딛는 비율', 0.18, 0.7], front: ['앞디딤', 0.25, 0.6], bob: ['상하 움직임', 0, 0.08], drop: ['무릎 굽힘', 0, 0.14], sway: ['좌우 이동', 0, 0.05], hipYaw: ['골반 회전', 0, 0.5], hipRoll: ['골반 기울기', 0, 0.2], lean: ['상체 기울기', -0.1, 0.5], arm: ['팔 흔들림', 0, 1.2], elbow: ['팔꿈치', 0, 2.2], twist: ['어깨 회전', 0, 0.6], feetX: ['발 간격', 0, 0.12] };
  const box = document.createElement('div'); ui.append(box);
  const pick = (k: 'walk' | 'run' | 'sprint') => {
    box.replaceChildren(); const h = document.createElement('p'); h.textContent = k === 'walk' ? '걷기 값' : k === 'run' ? '달리기 값' : '전력 질주 값'; box.append(h);
    for (const [n, [label, a, z]] of Object.entries(names) as [keyof GaitParams, [string, number, number]][]) {
      const l = document.createElement('label'), i = document.createElement('input'), o = document.createElement('output'); i.type = 'range'; i.min = String(a); i.max = String(z); i.step = 'any'; i.value = String(TUNE[k][n]); o.textContent = TUNE[k][n].toFixed(3);
      i.oninput = () => { TUNE[k][n] = +i.value; o.textContent = (+i.value).toFixed(3); }; l.append(label, i, o); box.append(l);
    }
    const c = btn('이 값 복사', async () => { try { await navigator.clipboard.writeText(JSON.stringify(TUNE, (_, v) => (typeof v === 'number' ? +v.toFixed(3) : v), 1)); c.textContent = '복사됨'; } catch { c.textContent = '복사할 수 없음'; } }); box.append(c);
  }; pick('walk');
  let drag = false; canvas.onpointerdown = () => (drag = true); addEventListener('pointerup', () => (drag = false)); addEventListener('pointermove', e => { if (drag) { st.view -= e.movementX * 0.008; st.pitch = Math.max(-0.1, Math.min(1.2, st.pitch + e.movementY * 0.006)); } }); canvas.onwheel = e => { st.dist = Math.max(1.4, Math.min(8, st.dist + e.deltaY * 0.004)); };
  let last = performance.now(), auto = true;
  const loop = (n: number) => { requestAnimationFrame(loop); if (!auto) return; const dt = Math.min(0.05, (n - last) / 1000) * st.slow; last = n; if (!st.freeze) step(dt); draw(); }; requestAnimationFrame(loop);
  if (import.meta.env.DEV) (window as any).__s = { st, anim, draw, step, girl, manual: () => (auto = false), dampAng, THREE };
}
