/** The kettle and the coffee pot. Real metal, cartoon everything else. */
import * as THREE from 'three';
import { clamp, hash, lerp, smooth } from '../../shared/film/motion.ts';
import { DOWN, HZ, SAFE, WHISTLE, type Body, type Sim } from './sim.ts';
import { Eye, Pipe, Spring, bendy } from './rig.ts';
import { Feast } from './feast.ts';
import { TUNE } from './servings.ts';

const v = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
/** What a character has on its mind this frame. */
export type Mind = { dt: number; time: number; danger: number; lookX: number; lookY: number; title: boolean };

const X = v(1), Y = v(0, 1), Q = new THREE.Quaternion(), TILT = 0.46;

abstract class Actor {
  get facing() { return this.yaw; }
  readonly root = new THREE.Group(); readonly part = new Map<string, THREE.Object3D>(); protected readonly skin: THREE.MeshStandardMaterial; protected eyes: Eye[] = []; protected readonly lidSkin: THREE.MeshStandardMaterial; protected readonly skins: THREE.MeshStandardMaterial[] = [];
  protected yaw = 0; protected side = 1; private wasAt = -1e9; protected air = 0; readonly size: number;
  protected readonly squash = new Spring(1, 5.5, 0.28); protected readonly lean = new Spring(0, 4, 0.4); protected readonly roll = new Spring(0, 3.2, 0.3); protected readonly shut = new Spring(0.2, 9, 0.7); protected readonly cross = new Spring(0, 6, 0.6); protected readonly pupil = new Spring(0.62, 8, 0.45); protected readonly gx = new Spring(0, 8, 0.8); protected readonly gy = new Spring(0, 8, 0.8);
  constructor(model: THREE.Object3D, size: number, lids: string, rough: number) {
    this.size = size; this.root.add(model); this.root.scale.setScalar(size); let skin: THREE.MeshStandardMaterial | null = null; this.lidSkin = new THREE.MeshStandardMaterial({ color: lids, metalness: 1, roughness: rough });
    model.traverse(o => { if (!this.part.has(o.name)) this.part.set(o.name, o); if (o instanceof THREE.Mesh) { skin ??= o.material as THREE.MeshStandardMaterial; o.material = skin; o.castShadow = o.receiveShadow = true; } }); this.skin = skin!; this.skins.push(this.skin, this.lidSkin);
  }
  get(n: string) { return this.part.get(n)!; }

  /** Face where you're going, but never turn your back on the camera entirely: we came to see the face. */
  protected turn(b: Body, dt: number, limit: number) { let f = Math.atan2(Math.sin(b.face), Math.cos(b.face)); if (Math.abs(f) < 2.9 && Math.abs(f) > 0.15) this.side = Math.sign(f); f = this.side * Math.min(limit, Math.max(0.5, Math.abs(f))); this.yaw += (f - this.yaw) * Math.min(1, dt * 16); return this.yaw; }
  /** The same journey for both of them when it all goes wrong: up, over, down, black. */
  protected knocked(sim: Sim, b: Body, time: number) {
    const a = (sim.t - b.hitAt) / HZ, fresh = b.hitAt !== this.wasAt; if (fresh) { this.wasAt = b.hitAt; if (b.hitAt > 0) { this.squash.kick(-16); this.pupil.kick(-20); } }
    const dead = b.lives <= 0, T = 0.62, u = clamp(a / T), up = a < T ? 4 * u * (1 - u) * 1.25 : 0, soot = b.hitAt < 0 ? 0 : dead ? 1 : 1 - smooth((a - DOWN / HZ + 0.25) / ((SAFE - DOWN) / HZ)); this.air = up;
    const shine = lerp(1, 0.075, soot * (a < 0 ? 0 : 1)); for (const s of this.skins) { s.color.copy(s.userData.own ??= s.color.clone()).multiplyScalar(shine); s.metalness = lerp(1, 0.35, soot); s.emissive.set('#ff4a10'); s.emissiveIntensity = b.hitAt < 0 ? 0 : 0.16 * Math.exp(-a * 7); }
    void time; return { a, up, soot, dead, down: sim.down(b) || dead, spin: a < T ? Math.sin(u * Math.PI) * 0.7 : 0 };
  }
  /** Everybody leans back a little, whichever way they're going, so the camera gets their face and not their hat. */
  protected present(yaw: number) { this.root.quaternion.setFromAxisAngle(X, -TILT).multiply(Q.setFromAxisAngle(Y, yaw)); }
  /** How close the thing behind you is, and which way: 0 far off or not coming, 1 on your heels. Looks round at it every so often. */
  protected chased(sim: Sim, b: Body, m: Mind) {
    if (!(sim instanceof Feast) || sim.safe(b) || sim.over) return { hot: 0, back: false, x: m.lookX, y: m.lookY }; let near = 9, hx = 0, hy = 0; for (const h of sim.heads()) { const d = Math.hypot(h.x - b.x, h.y - b.y); if (d < near) { near = d; hx = h.x - b.x; hy = h.y - b.y; } }
    if (near > 4.5) return { hot: 0, back: false, x: m.lookX, y: m.lookY }; const hot = clamp((3.2 - near) / 2), back = Math.sin(m.time * (3.2 + hot * 3)) > 0.35 - hot * 0.3, rel = Math.atan2(hx, hy) - this.yaw; return { hot, back, x: back ? clamp(Math.sin(rel) * 1.4, -1, 1) : m.lookX, y: back ? clamp(-hy / (near || 1) * 0.5, -0.45, 0.45) : m.lookY };
  }
  protected blink(time: number, n: number) { const p = 2.7 + hash(n) * 1.3, k = (time + n * 1.7) % p; return k < 0.13 ? 1 : 0; }
  abstract pose(sim: Sim, b: Body, m: Mind): void;
  /** Where the drink comes out, in the world. */
  abstract tip(out: THREE.Vector3): THREE.Vector3;
}

// --- The kettle ----------------------------------------------------------------------------------------

const PEAR = [[0, 0], [0.40, 0], [0.63, 0.05], [0.77, 0.24], [0.77, 0.48], [0.68, 0.74], [0.53, 0.95], [0.40, 1.04]];
/** The belly's radius at any height, so the mouth can lie on it. */
const BELLY = (() => { const out: [number, number][] = [], P = PEAR, c = (a: number, b: number, d: number, e: number, t: number) => 0.5 * (2 * b + (d - a) * t + (2 * a - 5 * b + 4 * d - e) * t * t + (3 * b - a - 3 * d + e) * t ** 3); for (let i = 1; i < P.length - 1; i++) for (let k = 0; k < 12; k++) { const g = (j: number) => P[Math.min(P.length - 1, Math.max(0, i + j))]; out.push([c(g(-1)[1], g(0)[1], g(1)[1], g(2)[1], k / 12), c(g(-1)[0], g(0)[0], g(1)[0], g(2)[0], k / 12)]); } return out; })();
const belly = (h: number) => { for (let i = 1; i < BELLY.length; i++) if (BELLY[i][0] >= h) { const [a, b] = [BELLY[i - 1], BELLY[i]]; return lerp(a[1], b[1], clamp((h - a[0]) / (b[0] - a[0]))); } return 0.5; };

/** A mouth that can be any shape: a smile round the belly with a fire behind it. */
class Mouth {
  readonly root = new THREE.Group(); private readonly N = 30; private readonly gob: THREE.Mesh; private readonly teeth: THREE.Mesh; private readonly lips: Pipe; readonly fire: THREE.ShaderMaterial;
  constructor(lip: THREE.Material) {
    const strip = (m: THREE.Material) => { const g = new THREE.BufferGeometry(), at: number[] = []; g.setAttribute('position', new THREE.BufferAttribute(new Float32Array((this.N + 1) * 15), 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array((this.N + 1) * 15), 3)); for (let i = 0; i < this.N; i++) for (let j = 0; j < 4; j++) { const a = i * 5 + j; at.push(a, a + 1, a + 5, a + 1, a + 6, a + 5); } g.setIndex(at); const o = new THREE.Mesh(g, m); o.frustumCulled = false; this.root.add(o); return o; };
    this.fire = new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { time: { value: 0 }, heat: { value: 1 } }, vertexShader: 'varying vec3 p; void main(){ p = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }', fragmentShader: /* glsl */`
      uniform float time, heat; varying vec3 p; float h(vec2 q){ return fract(sin(dot(q, vec2(41.3,289.1)))*43758.5); } float n(vec2 q){ vec2 i = floor(q), f = fract(q); f = f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
      void main(){ vec2 q = vec2(atan(p.x, p.z)*6., p.y*8. - time*1.6); float f = n(q)*.6 + n(q*2.3 + 7.)*.4; f = smoothstep(.22, .85, f + (.36 - p.y)*.9); vec3 c = mix(vec3(.16,.012,.0), vec3(1.5,.30,.02), smoothstep(.05,.55,f)); c = mix(c, vec3(2.6,1.35,.25), smoothstep(.55,1.,f)); gl_FragColor = vec4(c*heat, 1.); }` });
    this.gob = strip(this.fire); this.teeth = strip(new THREE.MeshPhysicalMaterial({ color: '#f1ebdc', roughness: 0.16, clearcoat: 1, side: THREE.DoubleSide })); this.lips = new Pipe(this.N * 2, 10, lip, true); this.root.add(this.lips.mesh);
  }
  set(z: number, half: number, curl: number, open: number, teeth: number, fat = 0.040) {
    const N = this.N, hi = (t: number) => z + curl * Math.abs(t) ** 2.2, lo = (t: number) => hi(t) - open * Math.max(0, 1 - Math.abs(t) ** 2.6) ** 0.62, at = (t: number, h: number, k: number, out = v()) => { const r = belly(h) * k; return out.set(Math.sin(t * half) * r, h, Math.cos(t * half) * r); };
    const fill = (o: THREE.Mesh, k: number, share: number) => { const p = o.geometry.attributes.position as THREE.BufferAttribute, n = o.geometry.attributes.normal as THREE.BufferAttribute, q = v(); for (let i = 0; i <= N; i++) { const t = -1 + 2 * i / N, a = hi(t), b = a - (a - lo(t)) * share; for (let j = 0; j < 5; j++) { at(t, lerp(a, b, j / 4), k, q); p.setXYZ(i * 5 + j, q.x, q.y, q.z); n.setXYZ(i * 5 + j, Math.sin(t * half), 0.05, Math.cos(t * half)); } } p.needsUpdate = n.needsUpdate = true; };
    fill(this.gob, 1.035, 1); this.teeth.visible = teeth > 0.02; if (this.teeth.visible) fill(this.teeth, 1.05, teeth);
    const P: THREE.Vector3[] = []; for (let i = 0; i < N; i++) { const t = -1 + 2 * i / N; P.push(at(t, hi(t), 1.045)); } for (let i = 0; i < N; i++) { const t = 1 - 2 * i / N; P.push(at(t, lo(t), 1.045)); } this.lips.set(P, () => fat, (i, o) => o.set(P[i].x, 0, P[i].z));
  }
}

export class Kettle extends Actor {
  private flung = -1e9;
  private readonly mouth: Mouth; private readonly trunk: ReturnType<typeof bendy>; private readonly legs: Pipe[]; private readonly pitch = new Spring(0, 3.6, 0.26); private readonly swing = new Spring(0, 3, 0.25); private readonly reach = new Spring(0, 5, 0.3); private readonly bail = new Spring(-0.4, 2.6, 0.18); private readonly lid = new Spring(0, 6, 0.25); private readonly curl = new Spring(0.2, 7, 0.5); private readonly open = new Spring(0.24, 8, 0.42); private readonly wide = new Spring(1, 7, 0.5); private readonly whole = new Spring(1, 6, 0.24); private readonly hold: THREE.Vector3; private lidUp = 0;
  constructor(model: THREE.Object3D) {
    super(model, 0.64, '#b9714c', 0.34); const body = this.get('body'); this.mouth = new Mouth(this.lidSkin); body.add(this.mouth.root);
    for (const [n, s] of [['eyeL', -1], ['eyeR', 1]] as const) { const e = new Eye(0.285, s, this.lidSkin); this.get(n).add(e.root); this.eyes.push(e); }
    // Every piece of the trunk hangs off one point and bends together.
    const sn = this.get('snoot'); let trunk: ReturnType<typeof bendy> | null = null; sn.traverse(o => { if (o instanceof THREE.Mesh) { o.position.set(o.position.x, o.position.y, o.position.z); if (!trunk) { o.updateMatrix(); if (o !== sn) { o.geometry = o.geometry.clone().applyMatrix4(o.matrix); o.position.set(0, 0, 0); o.quaternion.identity(); o.scale.setScalar(1); } trunk = bendy(o, 1.35); } } }); this.trunk = trunk!; this.skins.push(this.trunk.skin);
    const iron = new THREE.MeshStandardMaterial({ color: '#1d1a1a', roughness: 0.5, metalness: 0.6 }); this.legs = [0, 1].map(() => { const p = new Pipe(6, 10, iron); model.add(p.mesh); return p; }); this.hold = this.get('lid').position.clone(); this.skin.color.setRGB(0.88, 0.97, 1.0); this.trunk.skin.color.setRGB(0.88, 0.97, 1.0);
  }
  tip(out: THREE.Vector3) { this.trunk.point(out.set(0, 0.60, 1.27)); return this.get('snoot').localToWorld(out); }

  pose(sim: Sim, b: Body, m: Mind) {
    const { dt, time } = m, k = this.knocked(sim, b, time), body = this.get('body'), speed = Math.hypot(b.vx, b.vy) * HZ, go = clamp(speed / 2.6), won = sim.over === b.who, glum = !!sim.over && !won, blow = (sim.t - b.whistleAt) / HZ, blowing = blow < 0.42, winding = blow < WHISTLE.kettle / HZ, drop = (sim.t - b.droppedAt) / HZ, run = this.chased(sim, b, m), feast = sim instanceof Feast ? sim : null, tossed = feast && !k.down ? (sim.t - feast.flungAt) / (TUNE.aloft + 4) : 9, banked = feast ? (sim.t - feast.bankedAt) / HZ : 99, glee = banked < 1.1 && !k.down ? 1 - smooth((banked - 0.7) / 0.4) : 0, flat = run.hot * go;
    // Hop to it: a stretch on the way up, a squash on the way down, boots one after the other.
    const p = b.walked * 1.32, h = Math.abs(Math.sin(p * Math.PI)) * go, cheer = won || glee > 0 ? Math.abs(Math.sin(time * (won ? 6.2 : 9))) * (won ? 1 : glee * 0.8) : 0, lift = h * (0.30 - flat * 0.10) + cheer * 0.55, breath = Math.sin(time * 2.4) * (1 - go);
    const yaw = this.turn(b, dt, b.pouring ? 1.35 : 1.05); this.present(yaw);
    let want = 1 + (h - 0.5) * 0.30 * go + breath * 0.018 + cheer * 0.18 - (drop < 0.12 ? 0.30 : 0) + (winding ? -0.30 : blowing ? 0.30 : 0); if (k.down) want = k.a < 0.62 ? 1.1 : 0.86 + (k.a > 1.25 && !k.dead ? Math.sin(time * 46) * 0.05 : 0);
    const q = clamp(this.squash.to(want, dt), 0.5, 1.6), w = 1 / Math.sqrt(q); body.scale.set(w * 0.97, q * 1.10, w * 0.97); body.position.y = 0.26 + lift; const lean = this.lean.to(go * 0.17 + flat * 0.10 + (b.pouring ? 0.20 : 0) - (blowing ? 0.24 : 0) - (won ? 0.12 : 0), dt), shake = k.down && k.a > 1.25 && !k.dead ? Math.sin(time * 52) * 0.13 : m.danger > 0.5 && !k.down ? Math.sin(time * 60) * 0.022 : 0;
    body.rotation.set(lean - k.spin * 0.8, shake, this.roll.to(Math.sin(p * Math.PI) * 0.12 * go + (k.dead && k.a > 0.6 ? 0.9 : 0), dt)); this.root.position.y += k.up; if (k.dead) body.position.y -= 0.12 * smooth((k.a - 0.6) * 4);
    // Thrown by a bomb: heels over head, the way it's going, about the middle of itself.
    if (feast && feast.flungAt !== this.flung) { this.flung = feast.flungAt; if (feast.flungAt > 0) { this.squash.kick(9); this.lid.kick(9); } }
    if (tossed < 1) { const e = tossed, up = 4 * e * (1 - e) * 1.15, mid = v(0, 0.55, 0), turn = new THREE.Quaternion().setFromAxisAngle(v(Math.cos(b.hitDir), 0, -Math.sin(b.hitDir)), smooth(e) * Math.PI * 2); this.root.position.add(mid.clone().applyQuaternion(this.root.quaternion)).sub(mid.applyQuaternion(this.root.quaternion).applyQuaternion(turn)); this.root.quaternion.premultiply(turn); this.root.position.y += up; this.air = Math.max(this.air, up); }
    // Boots: planted while it squashes, trailing when it's up.
    [this.get('bootL'), this.get('bootR')].forEach((boot, i) => {
      const s = i ? 1 : -1, step = Math.sin(p * Math.PI + (i ? 0 : Math.PI)), y = Math.max(0, lift - 0.10) + Math.max(0, step) * 0.10 * go + k.up * 0.1, z = 0.06 + step * 0.26 * go - (lift > 0.2 ? 0.10 : 0); boot.position.set(s * (0.34 + (1 - q) * 0.2), y, z); boot.rotation.set(-step * 0.55 * go + cheer * 0.5 + (k.down && k.a < 0.62 ? -0.8 : 0), s * 0.28, 0);
      const a = v(s * 0.26 * w, body.position.y + 0.06, 0), c = v(s * (0.34 + (1 - q) * 0.2), y + 0.16, z + 0.03), P = Array.from({ length: 6 }, (_, j) => { const t = j / 5; return a.clone().lerp(c, t).add(v(s * 0.05 * Math.sin(t * Math.PI), 0, 0.05 * Math.sin(t * Math.PI))); }); this.legs[i].set(P, () => 0.066, (_, o) => o.set(1, 0, 0.1));
    });
    // The trunk trails behind everything else it does.
    const burst = b.hitAt > 0 && k.a > 0.04 && (k.a < 1.42 || k.dead); if (this.get('burst').visible && !burst && sim.t > 5) { this.whole.x = 0.2; this.squash.kick(6); } this.get('burst').visible = burst; this.get('snoot').visible = !burst; this.get('snoot').scale.setScalar(clamp(this.whole.to(1, dt), 0.1, 1.5));
    this.trunk.bend.set(this.pitch.to((b.pouring ? 1.05 : winding ? 0.7 : blowing ? -0.75 : won ? -0.5 : glum ? 0.95 : 0.10 + Math.sin(time * 1.7) * 0.10 + go * 0.16 - (h - 0.5) * 0.55 * go + (m.danger > 0.5 ? -0.35 : 0)), dt), this.swing.to(clamp((yaw - b.face + Math.PI * 3) % (Math.PI * 2) - Math.PI, -1.3, 1.3) * (b.pouring ? -0.95 : -0.45) + Math.sin(time * 1.1) * 0.10 * (1 - go), dt), this.reach.to(b.pouring ? 0.10 : winding ? -0.28 : blowing ? 0.26 : (h - 0.5) * 0.14 * go, dt));
    this.get('bail').rotation.x = this.bail.to(-0.42 - go * 0.30 + (h - 0.4) * 0.7 * go + (b.pouring ? 0.5 : 0) - (k.down ? 0.8 : 0), dt);
    // The lid is a hat: it jumps when you do.
    const lid = this.get('lid'), rattle = blowing && !winding ? Math.abs(Math.sin(time * 58)) * 0.10 + 0.05 : 0; this.lidUp = this.lid.to((h > 0.6 ? 0.10 : 0) * go + rattle + cheer * 0.35 + (k.down && k.a < 0.75 ? 0.95 : 0), dt); const up = Math.max(0, this.lidUp); lid.position.set(this.hold.x, this.hold.y + up, this.hold.z); lid.rotation.set(0.05 + up * 0.35 * Math.sin(time * 9), 0, -0.14 + up * 0.5 * Math.sin(time * 7));

    // Face. Wide and tiny-eyed when hit, squeezed shut to whistle, worried near anything lit.
    const scared = feast ? run.hot > 0.62 && tossed > 2 : m.danger > 0.5, thrill = feast && !scared && (run.hot > 0.05 || glee > 0 || tossed < 2) ? 1 : 0, blink = this.blink(time, 1) && !run.hot, stunned = k.down && k.a < 1.3; const shut = k.dead && k.a > 1 ? 0.62 : stunned ? (k.a > 0.8 && k.a < 0.9) || (k.a > 1.02 && k.a < 1.12) ? 0.95 : 0.02 : blowing ? 0.88 : won ? 0.40 : glum ? 0.46 : blink ? 1 : scared ? 0.03 : b.pouring ? 0.16 : 0;
    const s = this.shut.to(shut, dt), c = this.cross.to(stunned ? 0 : scared ? -0.42 : b.pouring ? 0.05 : -0.14, dt), half = clamp(this.pupil.to(stunned ? 0.16 : scared ? 0.34 : won || glee > 0 ? 0.78 : 0.62, dt), 0.1, 0.95), lx = this.gx.to(stunned ? 0 : clamp(run.x, run.back ? -1 : -0.5, run.back ? 1 : 0.5) - Math.sin(this.yaw) * 0.42, dt), ly = this.gy.to(stunned ? 0.1 : b.pouring && !run.back ? (feast ? -0.25 : -0.55) : clamp(run.y, -0.45, 0.28), dt);
    for (const e of this.eyes) e.look(lx, ly, half, clamp(s, 0, 1), c, won || glee > 0.3 || (blowing && !winding) ? 0.30 : 0);
    const curl = this.curl.to(k.down ? 0.0 : blowing ? 0 : scared ? -0.12 : glum ? -0.16 : won || thrill ? 0.25 : 0.20, dt), open = this.open.to(k.down ? 0.035 : winding ? 0.05 : blowing ? 0.30 : scared ? 0.17 + Math.abs(Math.sin(time * 22)) * 0.06 : glum ? 0.06 : won || thrill ? 0.35 : b.pouring ? 0.12 : go > 0.3 ? 0.26 + h * 0.08 : 0.25 + breath * 0.012, dt), wide = this.wide.to(blowing && !winding ? 0.34 : scared ? 0.72 : won || thrill ? 1.12 : 1.0, dt);
    this.mouth.set(scared || k.down ? 0.47 : 0.45, clamp(wide, 0.2, 1.2), clamp(curl, -0.2, 0.3), clamp(open, 0.03, 0.34), k.down ? 0 : blowing ? 0.16 : scared ? 0.62 : 0.36); this.mouth.fire.uniforms.time.value = time; this.mouth.fire.uniforms.heat.value = 1 - k.soot * 0.85 + (blowing ? 0.5 : 0);
  }
}

// --- The coffee pot -------------------------------------------------------------------------------------

export class Pot extends Actor {
  private readonly gape = new Spring(0.2, 7, 0.32); private readonly nod = new Spring(0, 4.5, 0.3); private readonly press = new Spring(0, 6, 0.26); private readonly up0: number; private readonly fat = new Spring(0, 4, 0.22); private ate = 0;
  constructor(model: THREE.Object3D) { super(model, 0.60, '#a5a5a8', 0.3); for (const [n, s] of [['eyeL', -1], ['eyeR', 1]] as const) { const e = new Eye(0.255, s, this.lidSkin, 0.16); this.get(n).add(e.root); this.eyes.push(e); } this.up0 = this.get('upper').position.y; this.skin.color.setScalar(0.82); }
  tip(out: THREE.Vector3) { return this.get('upper').localToWorld(out.set(0, 0.79, 1.42)); }

  pose(sim: Sim, b: Body, m: Mind) {
    const { dt, time } = m, k = this.knocked(sim, b, time), U = this.get('upper'), L = this.get('lid'), foot = this.get('foot'), neck = this.get('neck'), go = clamp(Math.hypot(b.vx, b.vy) * HZ / 2.2), won = sim.over === b.who, wound = (sim.t - b.whistleAt) / HZ, winding = b.blowsAt < Infinity, laughing = (!winding && wound < 1.15) || won, drop = (sim.t - b.droppedAt) / HZ;
    // One leg, so it hops: crouch, spring, hang, stamp.
    const p = b.walked * 1.02, u = p % 1, h = (u < 0.18 ? 0 : Math.sin((u - 0.18) / 0.82 * Math.PI)) * go, crouch = u < 0.18 ? go : 0, ha = laughing ? Math.abs(Math.sin(time * 15)) : 0;
    this.present(this.turn(b, dt, b.pouring ? 1.35 : 1.0)); this.root.position.y += h * 0.20 + k.up + ha * 0.035; const breath = Math.sin(time * 2 + 1) * (1 - go);
    let want = 1 + (h - 0.45) * 0.36 * go - crouch * 0.16 + breath * 0.016 - (drop < 0.12 ? 0.25 : 0) - (winding ? 0.26 : 0) + (laughing ? 0.08 + ha * 0.10 : 0); if (k.down) want = k.a < 0.62 ? 1.16 : 0.84 + (k.a > 1.25 && !k.dead ? Math.sin(time * 46) * 0.06 : 0);
    // Most of the squash happens in the threads round its middle.
    const q = clamp(this.squash.to(want, dt), 0.5, 1.5), w = 1 / Math.sqrt(q), n = clamp(1 + this.press.to((q - 1) * 2.6, dt), 0.25, 2.2); foot.scale.set(w, q, w); neck.position.y = 0.50 * q; neck.scale.set(1, n, 1); U.position.y = this.up0 - 0.66 + 0.50 * q + 0.16 * n; U.scale.set(lerp(1, w, 0.8), lerp(1, q, 0.8), lerp(1, w, 0.8));
    // It swells with everything it has swallowed, and every mouthful goes down in a lump.
    if (sim instanceof Feast) { if (sim.gulpAt !== this.ate) { this.ate = sim.gulpAt; if (sim.gulpAt > 0) { this.squash.kick(5); this.fat.kick(4); this.gape.kick(6); } } const f = Math.max(-0.2, this.fat.to(sim.belly / TUNE.belly, dt)); U.scale.multiply(v(1 + f * 0.62, 1 + f * 0.24, 1 + f * 0.62)); foot.scale.multiply(v(1 + f * 0.18, 1 - f * 0.12, 1 + f * 0.18)); L.scale.set(1 / (1 + f * 0.30), 1, 1 / (1 + f * 0.30)); }
    const shake = k.down && k.a > 1.25 && !k.dead ? Math.sin(time * 52) * 0.14 : m.danger > 0.5 && !k.down ? Math.sin(time * 60) * 0.02 : 0;
    U.rotation.set(this.lean.to(go * 0.16 - h * 0.12 + (b.pouring ? 0.36 : 0) - (winding ? 0.30 : laughing ? 0.16 : 0) - k.spin, dt), shake + (laughing ? Math.sin(time * 7) * 0.10 : 0), this.roll.to((k.dead && k.a > 0.6 ? 0.8 : 0) + Math.sin(time * 1.3) * 0.03, dt)); foot.rotation.x = h * 0.24;
    const chat = go > 0.3 ? 0.10 + h * 0.20 : 0.10 + (breath + 1) * 0.03; L.rotation.x = -clamp(this.gape.to(k.down ? k.a < 0.7 ? 1.5 : 0.05 : winding ? 0.02 : laughing ? 0.28 + ha * 0.62 : b.pouring ? 0.46 : m.danger > 0.5 ? 0.52 : chat, dt), 0, 1.7); this.get('quiff').rotation.x = this.nod.to(-0.15 - go * 0.4 + h * 0.5 + ha * 0.25 + (k.down ? 0.8 : 0), dt) - 0.35;
    const scared = m.danger > 0.5 && !winding && !laughing, blink = this.blink(time, 2), stunned = k.down && k.a < 1.3, shut = k.dead && k.a > 1 ? 0.7 : stunned ? (k.a > 0.8 && k.a < 0.9) || (k.a > 1.02 && k.a < 1.12) ? 0.95 : 0.02 : laughing ? 0.62 : blink ? 1 : scared ? 0.06 : winding ? 0.22 : 0.27, s = this.shut.to(shut, dt), c = this.cross.to(stunned ? 0 : scared ? -0.35 : laughing ? -0.05 : 0.20, dt);
    const half = clamp(this.pupil.to(stunned ? 0.15 : scared ? 0.26 : 0.48, dt), 0.1, 0.9), lx = this.gx.to(stunned ? 0 : clamp(m.lookX, -0.5, 0.5) - Math.sin(this.yaw) * 0.42, dt), ly = this.gy.to(stunned ? 0 : clamp(m.lookY - 0.12, -0.5, 0.5), dt); for (const e of this.eyes) e.look(lx, ly, half, clamp(s, 0, 1), c, laughing ? 0.36 : 0);
  }
}
