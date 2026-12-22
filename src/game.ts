import * as THREE from 'three';
import { AnimInput, Animator, Pose } from './animator';
import { Sound } from './audio';
import { Fx } from './fx';
import { createGirl } from './girl';
import { Psx } from './psx';
import { DECK, Scooter } from './scooter';
import { SEAT, STAND, Truck } from './truck';
import { type Bail, BailOut } from './bail';
import { LAKE, LAMP, World, inTunnel, Lamp, addCol, camHit, ground, groundSmooth, isSnow, laneX, onIce, push } from './world';
import { angDiff, clamp, damp, dampAng, ease, lerp, smooth } from './util';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), KEY = 'dawn-lamp-1';
interface Save { x: number; z: number; yaw: number; tx: number; tz: number; tyaw: number; sx?: number; sz?: number; syaw?: number; lit?: boolean; lamps?: number[]; vol: number; sens: number }

export function startGame(canvas: HTMLCanvasElement) {
  const psx = new Psx(canvas), W = new World(), scene = W.scene, cam = new THREE.PerspectiveCamera(50, 1.6, 0.08, 90), fx = new Fx(scene), truck = new Truck(scene), sco = new Scooter(W), snd = new Sound(), girl = createGirl(), anim = new Animator(girl); scene.add(girl.root);
  const P = { pos: V(laneX(-18.4) + 0.3, 0, -18.4), yaw: 0.12, speed: 0 }; let mode: 'walk' | 'act' | 'drive' | 'ride' = 'walk', menu = false, sens = 1, camYaw = 0, camPitch = 0.16, camDist = 3.2, idleMouse = 9, reveal = 0, saveT = 0, time = 0;
  sco.place(laneX(-15.2) + 1.9, -15.2, 0.35);
  const bodyCol = addCol(0, 0, 0.2, 0.2, 0, -9, 0, false);
  // ── 저장
  let sv: Partial<Save> = {}; try { sv = JSON.parse(localStorage.getItem(KEY) ?? '{}'); } catch { /* 저장 없이 진행 */ }
  if (Number.isFinite(sv.x) && Number.isFinite(sv.tx)) { P.pos.set(sv.x!, 0, sv.z!); P.yaw = sv.yaw!; truck.place(sv.tx!, sv.tz!, sv.tyaw!); for (const i of sv.lamps ?? (sv.lit ? [0] : [])) if (W.lamps[i]) W.wake(i, true); } if (Number.isFinite(sv.sx) && Number.isFinite(sv.sz)) sco.place(sv.sx!, sv.sz!, sv.syaw ?? 0); if (Number.isFinite(sv.vol)) snd.vol = sv.vol!; if (Number.isFinite(sv.sens)) sens = sv.sens!;
  const save = () => { if (wiped || mode === 'act') return; const o = mode === 'drive' ? truck.world(STAND) : mode === 'ride' ? sco.world(V(0.42, 0, 0)) : P.pos; try { localStorage.setItem(KEY, JSON.stringify({ x: o.x, z: o.z, yaw: P.yaw, tx: truck.pos.x, tz: truck.pos.z, tyaw: truck.yaw, sx: sco.pos.x, sz: sco.pos.z, syaw: sco.yaw, lamps: W.lamps.filter(l => l.lit).map(l => l.i), vol: snd.vol, sens } satisfies Save)); } catch { /* 무시 */ } };
  P.pos.y = groundSmooth(P.pos.x, P.pos.z); camYaw = P.yaw;

  // ── 누군가 먼저 지나간 발자국. 등불까지만 이어진다
  for (const path of [[[laneX(-20) + 0.3, -20], [laneX(-12) - 0.6, -12], [laneX(-4) + 0.7, -4], [laneX(4) + 0.6, 4], [laneX(8.6) + 1.4, 8.6], [4.5, 10.1], [9.7, 10.1], [12, 9.5], [LAMP.x - 0.75, LAMP.z]], ...W.trails] as [number, number][][]) { let side = 1, carry = 0; for (let i = 0; i < path.length - 1; i++) { const [ax, az] = path[i], [bx, bz] = path[i + 1], l = Math.hypot(bx - ax, bz - az), a = Math.atan2(bx - ax, bz - az); for (let d = carry; d < l; d += 0.52) { const x = lerp(ax, bx, d / l) + Math.cos(a) * 0.08 * side, z = lerp(az, bz, d / l) - Math.sin(a) * 0.08 * side; side = -side; if (isSnow(x, z) || Math.hypot(x - LAKE.x, z - LAKE.z) < 25) fx.old.put(x, z, a + Math.PI, side); carry = d + 0.52 - l; } } }
  anim.onStep = f => { const snow = isSnow(f.pos.x, f.pos.z); if (snow) fx.foot.put(f.pos.x + Math.sin(f.yaw) * 0.04, f.pos.z + Math.cos(f.yaw) * 0.04, f.yaw + Math.PI, f.side); snd.step(f.run + anim.q * 0.5, snow); if (snow && f.run > 0.5) for (let i = 0; i < 2 + anim.q * 3; i++) fx.puff(f.pos.clone().add(fx.jit(0.08)), V(0, 0.35, 0).add(fx.jit(0.5)), 0.45, 0.06, 0.22, 0.5, '#ffffff'); };
  anim.onBreath = (p, d, s) => { for (let i = 0; i < 3; i++) fx.puff(p.clone().addScaledVector(d, i * 0.03), d.clone().multiplyScalar(0.5 * s + i * 0.12).add(V(Math.sin(P.yaw) * P.speed * 0.8, 0.05, Math.cos(P.yaw) * P.speed * 0.8)), 1.1 + i * 0.2, 0.05, 0.3 * s + 0.1, 0.34 * s, '#ffffff'); };
  truck.onTrack = (x, z, a) => { if (isSnow(x, z)) fx.tire.put(x, z, a); };

  sco.onTrack = (x, z, a) => { if (isSnow(x, z)) fx.thin.put(x, z, a); };

  // ── 입력
  const key = new Set<string>(); let use = false; const has = (...k: string[]) => k.some(a => key.has(a));
  let wiped = false; const reset = () => { wiped = true; try { localStorage.removeItem(KEY); } catch { /* 무시 */ } location.reload(); };
  const lock = () => { try { const r = canvas.requestPointerLock?.() as unknown as Promise<void> | undefined; r?.catch?.(() => {}); } catch { /* 드래그로 대신 */ } };
  let sprint = false, shiftAt = -1e9;
  addEventListener('keydown', e => {
    if (e.code === 'Escape') { setMenu(!menu); return; } if (menu) { if (e.code === 'Backspace') reset(); return; } snd.start();
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) e.preventDefault();
    if (e.code.startsWith('Shift') && !e.repeat) { const n = performance.now(); sprint = n - shiftAt < 340; shiftAt = n; } // 두 번 빠르게 누르고 있으면 전력 질주
    if (e.code === 'KeyE' && !e.repeat) use = true; key.add(e.code);
  });
  addEventListener('keyup', e => key.delete(e.code)); addEventListener('blur', () => key.clear());
  let drag = false, lockedAt = 0; canvas.addEventListener('pointerdown', () => { canvas.focus(); snd.start(); drag = true; lock(); }); addEventListener('pointerup', () => (drag = false));
  addEventListener('pointermove', e => { if (menu) return; if (document.pointerLockElement !== canvas && !drag) return; camYaw -= clamp(e.movementX, -150, 150) * 0.0026 * sens; camPitch = clamp(camPitch + clamp(e.movementY, -150, 150) * 0.0021 * sens, -0.35, 1.1); idleMouse = 0; });
  document.addEventListener('pointerlockchange', () => { if (document.pointerLockElement === canvas) lockedAt = performance.now(); else if (lockedAt && document.hasFocus()) { lockedAt = 0; setMenu(true); } });
  document.addEventListener('visibilitychange', () => { if (document.hidden) save(); });

  // ── 메뉴
  const mel = document.createElement('div'); mel.id = 'menu'; mel.innerHTML = '<form><button type="button">계속하기</button><label for="vol">음량<input id="vol" type="range" min="0" max="1" step="0.01"></label><label for="sens">마우스 감도<input id="sens" type="range" min="0.2" max="2.5" step="0.05"></label></form>'; document.body.append(mel);
  const vi = mel.querySelector<HTMLInputElement>('#vol')!, si = mel.querySelector<HTMLInputElement>('#sens')!, go = mel.querySelector('button')!; vi.value = String(snd.vol); si.value = String(sens); vi.oninput = () => { snd.setVol(+vi.value); }; si.oninput = () => (sens = +si.value);
  function setMenu(on: boolean) { menu = on; mel.classList.toggle('on', on); key.clear(); snd.hush(on); if (on) { document.exitPointerLock?.(); go.focus(); save(); } else canvas.focus(); }
  go.onclick = () => { setMenu(false); lock(); };

  // ── 상호작용 연출
  interface Act { t: number; dur: number; run: (t: number, dt: number) => AnimInput; end: () => void } let act: Act | null = null; const flags = new Set<string>(), once = (k: string, f: () => void) => { if (!flags.has(k)) { flags.add(k); f(); } };
  const inp = (pose?: Pose): AnimInput => ({ pos: P.pos, yaw: P.yaw, speed: P.speed, ground, pose });
  /** 목표 지점까지 걸어가 방향을 맞춘 다음 이어서 실행 */
  /** 서서히 돌기 시작해서 서서히 멈춘다 */
  let yv = 0, yl = 0; const spin = (to: number, w: number, dt: number) => { if (P.yaw !== yl) yv = 0; let a = w * w * angDiff(P.yaw, to) - 2 * w * yv; if (a * yv >= 0) a = clamp(a, -150, 150); yv = clamp(yv + a * dt, -13, 13); P.yaw += yv * dt; yl = P.yaw; };
  /** 걸어온 자리와 연출이 시작되는 자리의 차이를 천천히 푼다 */
  const settle = (run: (t: number, dt: number) => AnimInput) => { const p0 = P.pos.clone(), y0 = P.yaw; let dp: THREE.Vector3 | null = null, dy = 0; return (t: number, dt: number) => { const I = run(t, dt); if (!dp) { dp = p0.clone().sub(I.pos); dy = angDiff(I.yaw, y0); } const k = 1 - smooth(0, 0.6, t); if (k > 0) { I.pos = P.pos.addScaledVector(dp, k); P.yaw = I.yaw += dy * k; } return I; }; };
  const approach = (to: () => THREE.Vector3, yaw: () => number, then: () => void) => {
    mode = 'act'; let settle = 0; act = { t: 0, dur: 99, end: () => {}, run: (t, dt) => {
      const g = to(), dx = g.x - P.pos.x, dz = g.z - P.pos.z, d = Math.hypot(dx, dz);
      if (d > 0.06 && t < 3) { if (d > 0.14) spin(Math.atan2(dx, dz), 15, dt); const al = d > 0.14 ? Math.max(0, Math.cos(angDiff(P.yaw, Math.atan2(dx, dz)))) : 1; P.speed = damp(P.speed, clamp(d * 4, 0.35, 1.5) * al, 10, dt); const s = Math.min(d, P.speed * dt); P.pos.x += (dx / d) * s; P.pos.z += (dz / d) * s; }
      else { P.speed = damp(P.speed, 0, 16, dt); if (P.speed < 0.1) P.speed = 0; spin(yaw(), 13, dt); settle += dt; if (settle > 0.45 && Math.abs(angDiff(P.yaw, yaw())) < 0.06) act!.dur = 0; }
      P.pos.y = groundSmooth(P.pos.x, P.pos.z); return inp();
    } }; act.end = then;
  };
  const lightLamp = (L: Lamp) => { flags.clear(); approach(() => L.stand, () => L.ry + Math.PI, () => {
    mode = 'act'; const hold = V(); act = { t: 0, dur: 3.6, end: () => { mode = 'walk'; }, run: (t, dt) => {
      P.speed = 0; const latch = L.latch.getWorldPosition(V()), open = smooth(0.85, 1.35, t); if (!L.lit || t < 1.9) L.door.rotation.y = open * 1.9; if (t > 0.85) once('l', () => snd.latch());
      const wick = L.swing.localToWorld(V(0, -0.66, 0.1)), rw = smooth(0.15, 0.8, t) * (1 - smooth(2.2, 2.9, t)); hold.copy(latch).lerp(wick, smooth(1.25, 1.65, t)); if (t > 1.85) once('f', () => { W.wake(L.i); view = L; snd.ignite(); reveal = 0.001; save(); for (let i = 0; i < 5; i++) fx.puff(wick.clone(), V(0, 0.4, 0).add(fx.jit(0.5)), 0.7, 0.05, 0.3, 0.8, '#ffc878'); });
      return inp({ handR: { pos: hold.clone(), w: rw }, handL: { pos: wick.clone().addScaledVector(L.front, 0.1).add(V(0, -0.12, 0)), w: smooth(1.2, 1.7, t) * (1 - smooth(2.0, 2.7, t)) * 0.9 }, look: { pos: wick, w: smooth(0, 0.4, t) * (1 - smooth(2.6, 3.3, t)) }, pitch: 0.05 * rw });
    } };
  }); };
  /** k=0 문 앞, k=1 운전석 */
  const seatPose = (k: number, closing: boolean, start: { L: THREE.Vector3; R: THREE.Vector3 }): AnimInput => {
    truck.open = smooth(0.16, 0.34, k) * (1 - smooth(0.8, 0.95, k)); truck.g.updateMatrixWorld(true); const m = smooth(0.32, 0.76, k), a = V(STAND.x, 0, STAND.z), b = V(0.86, 0.1, 0.7), e = 1 - m, loc = V(a.x * e * e + 2 * b.x * e * m + SEAT.x * m * m, 2 * b.y * e * m + SEAT.y * m * m, a.z * e * e + 2 * b.z * e * m + SEAT.z * m * m); P.pos.copy(truck.world(loc)); P.pos.y = lerp(groundSmooth(P.pos.x, P.pos.z), P.pos.y, smooth(0.3, 0.45, k)); P.yaw = truck.yaw + lerp(-Math.PI / 2 + 0.3, 0, smooth(0.4, 0.78, k)); P.speed = 0;
    const foot = (s: THREE.Vector3, end: THREE.Vector3, t0: number, t1: number) => { const u = smooth(t0, t1, k), p = s.clone().lerp(truck.world(end), u); p.y += Math.sin(Math.PI * u) * 0.17; return { pos: p, w: 1 }; };
    const hd = truck.door.localToWorld(V(closing ? -0.03 : 0.06, 0.98, -0.86)), wl = truck.wheel.localToWorld(V(0.145, 0.03, 0.02)), wr = truck.wheel.localToWorld(V(-0.145, 0.03, 0.02)), sit = Math.max(0.011, smooth(0.42, 0.76, k));
    const rOut = smooth(0.03, 0.15, k) * (1 - smooth(0.34, 0.44, k)), rIn = smooth(0.5, 0.72, k), lDoor = smooth(0.72, 0.82, k), lWh = smooth(0.94, 1, k);
    return { pos: P.pos, yaw: P.yaw, speed: 0, ground, up: k > 0.3 ? new THREE.Quaternion().slerp(truck.tilt, smooth(0.35, 0.7, k)) : undefined, pose: { sit, footR: foot(start.R, V(0.24, 0.6, 1.2), 0.34, 0.56), footL: foot(start.L, V(0.42, 0.6, 1.2), 0.5, 0.72), handR: k < 0.45 ? { pos: hd, w: rOut } : { pos: wr, w: rIn }, handL: { pos: hd.lerp(wl, lWh), w: lDoor }, look: { pos: truck.world(k < 0.4 ? V(0.7, 0.95, 0.7) : V(0.33, 1.2, 6)), w: 0.8 } } };
  };
  const feetAt = (o: THREE.Vector3, yaw: number) => { const f = (s: number) => { const x = o.x + Math.cos(yaw) * 0.1 * s, z = o.z - Math.sin(yaw) * 0.1 * s; return V(x, ground(x, z) + 0.083, z); }; return { L: f(1), R: f(-1) }; };
  const board = () => { flags.clear(); approach(() => truck.world(STAND), () => truck.yaw - Math.PI / 2 + 0.3, () => { mode = 'act'; const s0 = { L: anim.bone('footL').getWorldPosition(V()), R: anim.bone('footR').getWorldPosition(V()) }; act = { t: 0, dur: 2.7, end: () => { mode = 'drive'; camYaw = truck.yaw + angDiff(truck.yaw, camYaw); idleMouse = 9; }, run: settle(t => { const k = t / 2.7; if (k > 0.16) once('o', () => snd.door(false)); if (k > 0.94) once('c', () => { snd.door(true); snd.starter(); }); return seatPose(clamp(k), k > 0.5, s0); }) }; }); };
  const alight = () => {
    if (Math.abs(truck.v) > 1.2) { return; } flags.clear(); mode = 'act'; truck.v = truck.side = 0; const st = truck.world(STAND), q = { x: st.x, z: st.z }; push(q, 0.34, truck.col); const mv = V(q.x - st.x, 0, q.z - st.z); let done = 0, s0 = feetAt(st, truck.yaw - Math.PI / 2 + 0.3);
    act = { t: 0, dur: 2.5, end: () => { mode = 'walk'; P.pos.y = groundSmooth(P.pos.x, P.pos.z); anim.reset(inp()); }, run: t => { const u = ease(clamp(t / 0.4)); if (mv.lengthSq() > 1e-5 && done < 1) { truck.pos.addScaledVector(mv, u - done); done = u; s0 = feetAt(truck.world(STAND), truck.yaw - Math.PI / 2 + 0.3); } const k = 1 - t / 2.5; if (k < 0.94) once('o', () => snd.door(false)); if (k < 0.17) once('c', () => snd.door(true)); return seatPose(clamp(k), k > 0.5, s0); } };
  };

  /** 킥보드. k=0 옆에 선 자세, k=1 올라탄 자세. sd는 어느 쪽에서 타는지 */
  const ridePose = (k: number, sd: number, start?: { L: THREE.Vector3; R: THREE.Vector3 }): AnimInput => {
    const m = smooth(0.34, 0.8, k), hip = V(sd * 0.42 * (1 - m), 0, 0.02 * m); sco.world(hip); const gy = groundSmooth(hip.x, hip.z), top = sco.world(V(0, DECK, 0.02)).y; P.pos.set(hip.x, lerp(gy, top, m), hip.z); P.yaw = sco.yaw; P.speed = 0;
    const foot = (n: 'L' | 'R') => { const f = n === 'L' ? V(0.036, DECK + 0.083, 0.12) : V(-0.032, DECK + 0.083, -0.15), inner = (sd > 0) === (n === 'R'), u = inner ? smooth(0.22, 0.5, k) : smooth(0.55, 0.85, k), c = sco.kick; let p = sco.world(f);
      if (n === 'L' && c >= 0 && k >= 1) { const z = lerp(0.2, -0.42, smooth(0.22, 0.62, c)), g = sco.world(V(0.17, 0.083, z)), w = smooth(0, 0.2, c) * (1 - smooth(0.66, 1, c)); g.y = groundSmooth(g.x, g.z) + 0.083 + smooth(0.6, 0.85, c) * 0.12; p.lerp(g, w); }
      if (start && u < 1) { const y = Math.sin(Math.PI * u) * 0.1; p = start[n].clone().lerp(p, u); p.y += y; } return { pos: p, w: 1 }; };
    const h = smooth(0.02, 0.24, k), acc = sco.lean, look = sco.world(V(sco.steer * 5, 1.1, 6));
    return { pos: P.pos, yaw: P.yaw, speed: 0, ground, up: new THREE.Quaternion().slerp(sco.tilt, m), pose: { ride: Math.max(0.001, m), footL: foot('L'), footR: foot('R'), handL: { pos: sco.grip(1), w: h }, handR: { pos: sco.grip(-1), w: h }, crouch: 0.05 * m + (sco.kick >= 0 ? 0.03 * smooth(0, 0.3, sco.kick) * (1 - smooth(0.6, 1, sco.kick)) : 0), pitch: 0.17 * h + acc, look: { pos: look, w: 0.8 * h } } };
  };
  /** 넘어진 킥보드를 일으켜 세우고 이어서 탄다 */
  const lift = () => { flags.clear(); const d = sco.dn, at = (x: number, z: number) => { const s = Math.sin(sco.yaw), c = Math.cos(sco.yaw); return V(sco.pos.x + c * x + s * z, 0, sco.pos.z - s * x + c * z); }, face = () => sco.yaw - (d * Math.PI) / 2; approach(() => at(d * 1.12, 0.42), face, () => {
    mode = 'act'; act = { t: 0, dur: 1.75, end: () => { sco.dn = 0; P.speed = 0; mount(); }, run: settle((t, dt) => {
      const k = smooth(0.55, 1.45, t), g = at(d * lerp(1.12, 0.46, k), lerp(0.42, 0.3, k)); sco.fallen = 1 - k; P.speed = damp(P.speed, t < 0.55 || dt <= 0 ? 0 : Math.min(1.4, Math.hypot(g.x - P.pos.x, g.z - P.pos.z) / dt), 10, dt); P.pos.set(g.x, groundSmooth(g.x, g.z), g.z); P.yaw = face(); if (t > 0.5) once('g', () => snd.latch()); if (t > 1.45) once('u', () => snd.latch());
      const b = smooth(0.05, 0.5, t) * (1 - smooth(0.05, 0.85, k)), near = sco.grip(d), mid = sco.grip(1).add(sco.grip(-1)).multiplyScalar(0.5), w = smooth(0.15, 0.5, t) * (1 - smooth(1.5, 1.75, t));
      return inp({ handL: { pos: d > 0 ? near : mid, w }, handR: { pos: d > 0 ? mid : near, w }, crouch: 0.4 * b, pitch: 0.95 * b, look: { pos: mid, w: w * 0.8 } });
    }) };
  }); };
  const mount = () => { if (sco.dn) { lift(); return; } flags.clear(); const l = sco.g.worldToLocal(P.pos.clone()), sd = l.x >= 0 ? 1 : -1; approach(() => sco.world(V(sd * 0.42, 0, 0)), () => sco.yaw, () => { mode = 'act'; const s0 = { L: anim.bone('footL').getWorldPosition(V()), R: anim.bone('footR').getWorldPosition(V()) }; act = { t: 0, dur: 1.15, end: () => { mode = 'ride'; idleMouse = 9; }, run: settle(t => { if (t > 0.35) once('k', () => snd.latch()); return ridePose(clamp(t / 1.15), sd, s0); }) }; }); };
  /** 달리는 중에는 발판에서 스르륵 미끄러져 내려 구르고 그대로 일어난다 */
  let forceBail: Bail | null = null, lastBail: BailOut | null = null;
  const bail = () => {
    flags.clear(); const v = sco.v, room = (d: number) => { const p = sco.world(V(d, 0, 0.3)), q = { x: p.x, z: p.z }; push(q, 0.3, sco.col); return Math.hypot(q.x - p.x, q.z - p.z); }, sd = Math.abs(sco.steer) > 0.06 ? -Math.sign(sco.steer) : Math.random() < 0.5 ? 1 : -1, out = room(sd) <= room(-sd) + 0.05 ? sd : -sd;
    const at0 = anim.bone('hips').getWorldPosition(V()).sub(sco.pos), T = new BailOut(anim, sco.yaw, v, out, { ground: groundSmooth, push: (p, r) => push(p, r, sco.col), ice: onIce }, forceBail ?? BailOut.pick(v, sco.steer, sco.braking, onIce(sco.pos.x, sco.pos.z)), () => sco.pos.clone().add(V(at0.x, 0, at0.z))); let off = false; mode = 'act'; lastBail = T; anim.fade(0.24);
    T.onHit = (p, s) => { snd.bump(s); if (isSnow(p.x, p.z)) for (let i = 0; i < 4 + s * 3; i++) fx.puff(p.clone().add(fx.jit(0.3)), V(Math.sin(T.yaw) * T.v * 0.25, 0.6, Math.cos(T.yaw) * T.v * 0.25).add(fx.jit(1.2)), 0.7, 0.08, 0.4, 0.5, '#ffffff'); };
    act = { t: 0, dur: 99, end: () => { mode = 'walk'; P.speed = T.v; coast = 0.8; push(P.pos, 0.27, bodyCol); P.pos.y = groundSmooth(P.pos.x, P.pos.z); anim.fade(0.3); save(); }, run: (_t, dt) => {
      const I = T.step(dt); if (!off && T.phase !== 'hold') { off = true; sco.drop(-out); snd.step(0.5, false); } P.pos.copy(I.pos); P.yaw = I.yaw = T.yaw; P.speed = 0; if (T.phase === 'hold') sco.v = v; if (sco.hit > 0.8) snd.bump(sco.hit); if (sco.v > 1 && off && isSnow(sco.pos.x, sco.pos.z) && Math.random() < dt * 30) fx.puff(sco.world(V(0, 0.4, 0)).setY(sco.pos.y + 0.05), fx.jit(0.8).add(V(0, 0.4, 0)), 0.6, 0.06, 0.32, 0.5, '#ffffff'); if (T.kind === 'slide' && T.p > 0.2 && T.p < 0.75 && isSnow(P.pos.x, P.pos.z) && Math.random() < dt * 40) fx.puff(P.pos.clone().add(fx.jit(0.2)), fx.jit(0.9).add(V(0, 0.7, 0)), 0.6, 0.07, 0.36, 0.5, '#ffffff'); if (T.done) act!.dur = 0; return I;
    } };
  };
  const dismount = () => {
    if (Math.abs(sco.v) > 1.8) { bail(); return; } flags.clear(); sco.v = sco.side = 0; sco.kick = -1; const free = (d: number) => { const p = sco.world(V(d * 0.42, 0, 0)), q = { x: p.x, z: p.z }; push(q, 0.27, sco.col); return Math.hypot(q.x - p.x, q.z - p.z); }, sd = free(1) <= free(-1) + 0.01 ? 1 : -1, s0 = feetAt(sco.world(V(sd * 0.42, 0, 0)), sco.yaw); mode = 'act';
    act = { t: 0, dur: 0.95, end: () => { mode = 'walk'; push(P.pos, 0.27, bodyCol); P.pos.y = groundSmooth(P.pos.x, P.pos.z); anim.reset(inp()); save(); }, run: t => { if (t > 0.6) once('k', () => snd.latch()); return ridePose(1 - clamp(t / 0.95), sd, s0); } };
  };

  // ── 한 걸음
  const camPos = V(), camAt = V(), look = V(); let coast = 0, camInit = false, tk = 0, near = 0, view: Lamp = W.lamps[0], stuckGas = 0;
  function step(dt: number) {
    time += dt; idleMouse += dt; let I: AnimInput; const mx = (has('KeyD', 'ArrowRight') ? 1 : 0) - (has('KeyA', 'ArrowLeft') ? 1 : 0), mz = (has('KeyW', 'ArrowUp') ? 1 : 0) - (has('KeyS', 'ArrowDown') ? 1 : 0);
    let gas = 0, turn = 0; let L = W.lamps[0], dl = 1e9; for (const l of W.lamps) { const d = Math.hypot(P.pos.x - l.x, P.pos.z - l.z); if (d < dl) { dl = d; L = l; } } const dT = truck.world(STAND).sub(P.pos).setY(0).length(); near = !L.lit && mode === 'walk' && dl < 3.4 ? 1 - clamp((dl - 1.4) / 2) : 0;
    truck.pulse = mode === 'walk' && dT < 1.9 ? 0.5 + 0.5 * Math.sin(time * 4.2) : damp(truck.pulse, 0, 6, dt);
    const dS = Math.hypot(P.pos.x - sco.pos.x, P.pos.z - sco.pos.z); sco.pulse = mode === 'walk' && dS < 1.6 && dS < dT ? 0.5 + 0.5 * Math.sin(time * 4.2) : damp(sco.pulse, 0, 6, dt);
    if (mode === 'walk') {
      if (reveal > 0 && (mx || mz) && reveal > 2) reveal = Math.max(reveal, 6.2);
      let want = 0; if (mx || mz) { const a = camYaw + Math.atan2(-mx, mz), d = angDiff(P.yaw, a); spin(a, P.speed > 2.5 ? 17 : 22, dt); want = (has('ShiftLeft', 'ShiftRight') ? (sprint ? 6.6 : 4.5) : 1.75) * Math.max(0.25, Math.cos(clamp(d, -1.5, 1.5))); }
      P.speed = want > P.speed ? Math.min(want, P.speed + (want > 2 ? 9 : 7) * dt) : Math.max(want, P.speed - (coast > 0 ? 3.6 : 11) * dt); coast = Math.max(0, coast - dt);
      const ox = P.pos.x, oz = P.pos.z; P.pos.x += Math.sin(P.yaw) * P.speed * dt; P.pos.z += Math.cos(P.yaw) * P.speed * dt; push(P.pos, 0.27, bodyCol); const real = Math.hypot(P.pos.x - ox, P.pos.z - oz) / dt; if (real < P.speed * 0.8) P.speed = Math.max(real, P.speed - 26 * dt); P.pos.y = groundSmooth(P.pos.x, P.pos.z);
      if (use) { if (!L.lit && dl < 2) lightLamp(L); else if (dS < 1.6 && dS < dT) mount(); else if (dT < 1.9) board(); }
      I = inp(near > 0.2 ? { look: { pos: V(L.x, P.pos.y + 1.2, L.z), w: near * 0.7 } } : undefined);
    } else if (mode === 'act' && act) { act.t += dt; I = act.run(act.t, dt); if (act.t >= act.dur) { const e = act.end; act = null; e(); } }
    else if (mode === 'drive') {
      gas = mz; turn = -mx * (truck.v < -0.1 ? 1 : 1); if (use) alight(); I = (act as typeof act | null)?.run(0, dt) ?? inp(); } else if (mode === 'ride') { gas = mz; turn = -mx; if (use) dismount(); I = (act as typeof act | null)?.run(0, dt) ?? inp(); } else I = inp();
    use = false; bodyCol.on = mode === 'walk'; bodyCol.x = P.pos.x; bodyCol.z = P.pos.z;
    const driving = mode === 'drive', riding = mode === 'ride'; sco.update(dt, riding ? gas : 0, riding ? turn : 0, riding || (mode === 'act' && lastBail?.phase === 'hold' && !lastBail.done)); if (riding) { I = ridePose(1, 1); if (sco.hit > 0.8) snd.bump(sco.hit); if (sco.kick >= 0) { if (sco.kick < 0.2) flags.delete('p'); else once('p', () => snd.step(0.4, isSnow(P.pos.x, P.pos.z))); } if (sco.v > 3.5 && isSnow(P.pos.x, P.pos.z) && Math.random() < dt * 12) fx.puff(sco.world(V(0, 0.05, -0.5)), fx.jit(0.5).add(V(0, 0.3, 0)), 0.5, 0.05, 0.28, 0.4, '#ffffff'); }
    truck.update(dt, driving ? gas : 0, driving ? turn : 0, driving); if (truck.hit > 0.8) snd.bump(truck.hit); if (driving) { stuckGas = damp(stuckGas, Math.abs(gas), 5, dt); I = seatPose(1, true, { L: V(), R: V() }); I.pose!.look = { pos: truck.world(V(0.33 + truck.steer * 5, 1.2, 6)), w: 1 }; if (Math.random() < dt * (6 + Math.abs(gas) * 14)) fx.puff(truck.world(V(-0.5, 0.33, -1.75)), V(-Math.sin(truck.yaw), 0.15, -Math.cos(truck.yaw)).multiplyScalar(0.6), 1.2, 0.08, 0.6, 0.35, '#b5b6b9'); if (truck.slip > 0.7 || Math.abs(truck.v) > 6) if (Math.random() < dt * 26) for (const e of [-0.6, 0.6]) fx.puff(truck.world(V(e, 0.1, -1.3)), fx.jit(0.8).add(V(0, 0.4, 0)), 0.7, 0.12, 0.6, 0.45, '#ffffff'); }
    anim.update(I, dt);
    for (const s of W.smokes) { s.t -= dt; if (s.t < 0 && s.on() && s.pos.distanceTo(P.pos) < 45) { const st = s.pos === W.steam.pos || (s as any).small; s.t = st ? 0.5 : 0.34; fx.puff(s.pos.clone().add(fx.jit(0.05)), V(0.1, st ? 0.22 : 0.75, 0).add(fx.jit(0.12)), st ? 1.5 : 3.4, st ? 0.05 : 0.22, st ? 0.22 : 1.5, st ? 0.4 : 0.3, st ? '#ffffff' : '#c2c3c6'); } }
    fx.update(dt); cameraStep(dt); W.update(dt, driving ? truck.pos : P.pos, cam, near, L.i, psx.h);
    const nearD = (l: THREE.Vector3, r: number) => clamp(1 - l.distanceTo(P.pos) / r) ** 2; let pole = 0; for (const l of W.lights) if (l.range === 13 && l.k > 0.1) pole = Math.max(pole, nearD(l.pos, 9)); snd.update({ t: time, lit: W.count > 0, warmth: W.count / 5, tunnel: inTunnel(P.pos.z) ? 1 : 0, drive: truck.engine, v: truck.v, gas: driving ? Math.abs(gas) : 0, slip: truck.slip, pole, vend: Math.max(...W.vends.map(v => nearD(v, 6))), lamp: L.lit ? nearD(L.light.pos, 6) : 0, scoot: riding ? Math.abs(sco.v) : 0, sgas: riding ? Math.abs(gas) : 0 });
    if ((saveT += dt) > 5) { saveT = 0; save(); }
  }
  function cameraStep(dt: number) {
    const onTruck = mode === 'drive' || (mode === 'act' && truck.engine > 0.3), moving = P.speed > 0.5;
    if (mode === 'drive') { if (idleMouse > 1.2) camYaw = dampAng(camYaw, truck.yaw + (truck.v < -1 ? 0 : truck.steer * 0.3), 2.4 * clamp(Math.abs(truck.v) / 3 + 0.25), dt); if (idleMouse > 2) camPitch = damp(camPitch, 0.24, 1.5, dt); } else if (mode === 'ride') { if (idleMouse > 1.2) camYaw = dampAng(camYaw, sco.yaw + sco.steer * 0.3, 2.6 * clamp(Math.abs(sco.v) / 2.5), dt); } else if (moving && idleMouse > 2.2) camYaw = dampAng(camYaw, P.yaw, 0.55, dt);
    tk = camInit ? damp(tk, onTruck ? 1 : 0, 3.2, dt) : onTruck ? 1 : 0; const foot = mode === 'ride' ? lerp(3.1, 3.9, smooth(1, 6, sco.v)) : lerp(3.0, 3.5, smooth(2, 3.8, P.speed)) - 0.16 * anim.q, want = lerp(foot, 6.1, tk), base = P.pos.clone().add(V(0, 1.22, 0)).lerp(truck.pos.clone().add(V(0, 1.35, 0)), tk); if (!camInit) look.copy(base); look.x = damp(look.x, base.x, onTruck ? 16 : 13, dt); look.z = damp(look.z, base.z, onTruck ? 16 : 13, dt); look.y = damp(look.y, base.y, 7, dt);
    const cp = Math.cos(camPitch), dir = V(-Math.sin(camYaw) * cp, Math.sin(camPitch), -Math.cos(camYaw) * cp), right = V(-Math.cos(camYaw), 0, Math.sin(camYaw)).multiplyScalar(0.22 * (1 - tk)), at = look.clone().add(right), end = at.clone().addScaledVector(dir, want), hit = Math.max(0.55, want * camHit(look, end, 0.2, truck.col)); camDist = camInit && hit > camDist ? damp(camDist, hit, 3.5, dt) : camInit ? damp(camDist, hit, 22, dt) : hit; if (camDist > hit + 0.4) camDist = hit + 0.4;
    camPos.copy(at).addScaledVector(dir, camDist); camAt.copy(at); let fov = onTruck ? 54 + clamp(Math.abs(truck.v)) * 2 : mode === 'ride' ? 50 + 5 * smooth(2, 7, sco.v) : 50 + 1.5 * anim.q;
    // 등불을 켠 뒤 잠시 마을을 내려다본다
    if (reveal > 0) { reveal += dt; const e = ease(clamp((reveal - 1.1) / 1.9)) * (1 - ease(clamp((reveal - 8.4) / 1.8))); const rp = view.from.clone().add(V(-0.1 * reveal, 0, 0)), ra = view.at.clone(); camPos.lerp(rp, e); camAt.lerp(ra, e); fov = lerp(fov, 52, e); if (reveal > 10.4) reveal = 0; }
    cam.position.copy(camPos); cam.lookAt(camAt); if (Math.abs(cam.fov - fov) > 0.01) { cam.fov = fov; cam.updateProjectionMatrix(); } camInit = true;
  }

  let last = performance.now(), auto = true; anim.reset(inp()); step(1 / 60);
  const loop = (n: number) => { requestAnimationFrame(loop); if (!auto) return; const dt = Math.min(0.066, (n - last) / 1000); last = n; if (!menu && dt > 0) { const k = Math.ceil(dt / 0.018); for (let i = 0; i < k; i++) step(dt / k); } psx.render(scene, cam); }; requestAnimationFrame(loop);
  if (import.meta.env.DEV) (window as any).__g = { THREE, W, P, truck, sco, key, cam, anim, girl, scene, psx, info: () => ({ mode, x: P.pos.x, y: P.pos.y, z: P.pos.z, lit: W.count, calls: psx.gl.info.render }), manual: () => (auto = false), fall: (k: Bail | null) => (forceBail = k), T: () => lastBail, use: () => (use = true), sprint: (b: boolean) => (sprint = b), face: (y: number, p = 0.16) => { camYaw = y; camPitch = p; idleMouse = 0; }, sim: (s: number) => { for (let i = 0; i < s * 60; i++) step(1 / 60); }, draw: () => psx.render(scene, cam) };
}
