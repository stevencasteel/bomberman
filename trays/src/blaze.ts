/** The thing chasing you: a rolling ball of steam and flame with a face on it, at the nose of whichever fire is nearest. */
import * as THREE from 'three';
import { TAU, backOut, clamp, ease, hash, lerp, smooth } from '../../kitchen/src/motion.ts';
import type { Puffs } from '../../kitchen/src/steam.ts';
import type { Litter } from './corn.ts';
import type { Feast } from './feast.ts';
import { Eye, Pipe, Spring } from './rig.ts';
import { floorAt } from './sim.ts';

const N = 26, TEETH = 7, R = 0.62, X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0);
/** Hotter with every tier: red coals, then orange, then yellow, then nearly white. */
const HEAT = [['#ff9a2e', '#f03c08'], ['#ffad38', '#ff4c0a'], ['#ffb83c', '#ff4a0a'], ['#ffc444', '#ff500a'], ['#ffd050', '#ff5a0c']].map(p => p.map(c => new THREE.Color(c)));
type Mood = 'none' | 'chase' | 'starve' | 'gloat';

export class Blaze {
  readonly root = new THREE.Group(); /** Where it is, in cells, and how near its prey, 0 to 1. */ x = 0; y = 0; near = 0; size = 0; mood: Mood = 'none';
  private readonly face = new THREE.Group(); private readonly eyes: Eye[]; private readonly gob: THREE.Mesh; private readonly lips: Pipe; private readonly teeth: THREE.InstancedMesh; private since = 0; private lost = 0; private gone = 1e9; private feast: Feast | null = null; private hitAt = -1e9; private roll = 0; private yaw = 0;
  private readonly grow = new Spring(0, 4.2, 0.36); private readonly squash = new Spring(1, 5, 0.25); private readonly open = new Spring(0.2, 9, 0.4); private readonly wide = new Spring(1, 7, 0.5); private readonly curl = new Spring(0.2, 7, 0.5); private readonly pupil = new Spring(0.5, 9, 0.4); private readonly shut = new Spring(0.2, 9, 0.6); private readonly cross = new Spring(0.3, 7, 0.5); private readonly gx = new Spring(0, 9, 0.8); private readonly gy = new Spring(0, 9, 0.8);
  private readonly P = Array.from({ length: N * 2 }, () => new THREE.Vector3()); private readonly core = new THREE.Vector3(); private readonly t = new THREE.Object3D(); private readonly q = new THREE.Quaternion(); private readonly v = new THREE.Vector3(); private readonly hot = new THREE.Color(); private readonly rim = new THREE.Color();

  constructor() {
    // The features are cold iron, so they stand out against something that's nearly white.
    const iron = new THREE.MeshStandardMaterial({ color: '#2a1410', roughness: 0.42, metalness: 0.5, emissive: '#ff3a08', emissiveIntensity: 0.10 }); this.eyes = [-1, 1].map(s => { const e = new Eye(0.235, s, iron, 0.10); e.root.position.set(s * 0.235, 0.25, 0.50); this.face.add(e.root); return e; });
    const g = new THREE.BufferGeometry(), at: number[] = []; g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 6), 3)); for (let i = 0; i < N - 1; i++) at.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2); g.setIndex(at);
    this.gob = new THREE.Mesh(g, new THREE.ShaderMaterial({ side: THREE.DoubleSide, vertexShader: 'varying vec3 p; void main(){ p = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }', fragmentShader: 'varying vec3 p; void main(){ float k = smoothstep(-.12, -.40, p.y); gl_FragColor = vec4(mix(vec3(.035,.003,.002), vec3(.75,.07,.01), k*k), 1.); }' })); this.gob.frustumCulled = false;
    this.lips = new Pipe(N * 2, 8, iron, true); this.teeth = new THREE.InstancedMesh(new THREE.ConeGeometry(0.5, 1, 14).translate(0, -0.5, 0), new THREE.MeshPhysicalMaterial({ color: '#fbf3dc', roughness: 0.18, clearcoat: 1, emissive: '#ffcf90', emissiveIntensity: 0.18 }), TEETH * 2); this.teeth.frustumCulled = false;
    this.face.add(this.gob, this.lips.mesh, this.teeth); this.root.add(this.face); this.root.traverse(o => { o.castShadow = o.receiveShadow = false; }); this.root.visible = false;
  }
  /** On the front of the ball, at a place on its face. */
  private on(x: number, y: number, k: number, out: THREE.Vector3) { return out.set(x, y, Math.sqrt(Math.max(0.02, R * R - x * x - y * y * 0.8)) * k); }
  private mouth(open: number, wide: number, curl: number, bite: number) {
    const p = this.gob.geometry.attributes.position as THREE.BufferAttribute, W = 0.36 * wide, y0 = -0.10, hi = (t: number) => y0 + curl * Math.abs(t) ** 2, lo = (t: number) => hi(t) - 0.02 - open * Math.max(0, 1 - Math.abs(t) ** 2.4) ** 0.7, v = this.v;
    for (let i = 0; i < N; i++) { const t = -1 + 2 * i / (N - 1); this.on(t * W, hi(t), 1.04, v); p.setXYZ(i * 2, v.x, v.y, v.z); this.on(t * W, hi(t), 1.07, this.P[i]); this.on(t * W, lo(t), 1.04, v); p.setXYZ(i * 2 + 1, v.x, v.y, v.z); this.on(t * W, lo(t), 1.07, this.P[N * 2 - 1 - i]); } p.needsUpdate = true;
    this.lips.set(this.P, () => 0.024, (_, o) => o.set(0, 0, 1)); const T = this.t;
    for (let k = 0; k < TEETH * 2; k++) { const low = k >= TEETH, i = k % TEETH, t = (i + (low ? 1 : 0.5)) / TEETH * 2 - 1, gap = hi(t) - lo(t), len = Math.min(gap * 0.62, bite * (low ? 0.75 : 1) * (0.86 + 0.24 * hash(i, low ? 1 : 0))) * (Math.abs(t) > 0.98 ? 0 : 1); this.on(t * W, low ? lo(t) : hi(t), 1.055, T.position); T.rotation.set(low ? Math.PI : 0, 0, (low ? -1 : 1) * t * 0.12); T.scale.set(0.088 * wide, Math.max(0.001, len), 0.05); T.updateMatrix(); this.teeth.setMatrixAt(k, T.matrix); } this.teeth.instanceMatrix.needsUpdate = true;
  }

  draw(f: Feast, heads: { x: number; y: number }[], dt: number, time: number, puffs: Puffs, on: Litter, cx: number, cy: number) {
    if (f !== this.feast) { this.feast = f; this.mood = 'none'; this.hitAt = f.kettle.hitAt; this.grow.x = this.grow.v = 0; } const k = f.kettle, dist = (h: { x: number; y: number }) => Math.hypot(h.x - k.x, h.y - k.y); let head: { x: number; y: number } | null = null, best = 1e9;
    // Whichever nose is nearest, but don't flit about between two that are much the same.
    for (const h of heads) { const d = dist(h) - (this.mood === 'chase' && Math.hypot(h.x - this.x, h.y - this.y) < 0.9 ? 0.8 : 0); if (d < best) { best = d; head = h; } }
    if (k.hitAt !== this.hitAt) { this.hitAt = k.hitAt; if (this.mood !== 'none' && k.hitAt > 0) { this.mood = 'gloat'; this.since = 0; this.squash.kick(8); } }
    this.since += dt; if (this.mood === 'gloat') { if (this.since > 1.9) { this.mood = 'none'; this.gone = 0; } } else if (head) {
      this.lost = 0; if (this.mood !== 'chase' || Math.hypot(head.x - this.x, head.y - this.y) > 1.7) { this.x = head.x; this.y = head.y; this.grow.x = 0.15; this.grow.v = 4; this.since = 0; this.mood = 'chase'; } const e = 1 - Math.exp(-dt * 13); this.x += (head.x - this.x) * e; this.y += (head.y - this.y) * e;
    } else if (this.mood === 'chase') { this.lost += dt; if (this.lost > (f.burning ? 0.5 : 0.12)) { this.mood = 'starve'; this.since = 0; this.squash.kick(7); } } else if (this.mood === 'starve' && this.since > 0.95) { this.mood = 'none'; this.gone = 0; }
    const mood = this.mood, s = this.since, h = floorAt(this.x, this.y), d = Math.hypot(k.x - this.x, k.y - this.y), tier = Math.min(5, f.tier); this.near = mood === 'chase' ? clamp((3.4 - d) / 2.6) : 0; this.gone += dt; this.root.visible = mood !== 'none';
    // The last of it: a small, disappointed puff.
    if (this.gone < 0.6) for (let i = 0; i < 5; i++) { const u = this.gone / 0.6, a = i * 2.4; this.core.set(this.x - cx, h + 0.4, this.y - cy); puffs.add(this.x - cx + Math.cos(a) * ease(u) * 0.05 * i, h + 0.26 + u * 0.35 + 0.05 * i, this.y - cy + Math.sin(a) * ease(u) * 0.05 * i, (0.17 - i * 0.018) * (1 - u * 0.7), 0.25 * (1 - u * 3), smooth(u), i * 1.3, this.hot, this.rim, this.core, 1); }
    if (mood === 'none') { this.size = 0; return; }
    let want = 0.78 + 0.085 * (tier - 1); if (mood === 'gloat') want = s > 1.65 ? 0.02 : 1.18; if (mood === 'starve') want = s < 0.34 ? 0.92 : lerp(0.75, 0.10, smooth((s - 0.34) / 0.5)); const size = this.size = clamp(this.grow.to(want, dt), 0.03, 1.7);
    // Chomps in time with how close it is. Everything about it is a little faster when it can smell you.
    const rate = 1.9 + this.near * 2.2, c = (time * rate) % 1, chomp = c < 0.62 ? smooth(c / 0.5) : 1 - backOut((c - 0.62) / 0.25), laugh = Math.abs(Math.sin(time * 15)), sq = clamp(this.squash.to(mood === 'gloat' ? 1 + laugh * 0.13 : mood === 'starve' ? 1.12 + Math.sin(s * 50) * 0.05 : 0.95 + chomp * 0.17, dt), 0.6, 1.5), w = 1 / Math.sqrt(sq), hop = mood === 'chase' ? Math.abs(Math.sin(time * rate * Math.PI)) * 0.07 : mood === 'gloat' ? laugh * 0.10 : 0;
    this.root.position.set(this.x - cx, h + (0.10 + R * 0.86 * sq + hop) * size, this.y - cy); this.root.scale.setScalar(size); this.face.scale.set(w, sq, w); const tx = k.x - this.x, ty = k.y - this.y, face = mood !== 'chase' ? 0 : clamp(Math.atan2(tx, ty + 0.9), -0.85, 0.85); this.yaw += (face - this.yaw) * Math.min(1, dt * 10); this.root.quaternion.setFromAxisAngle(X, -0.62).multiply(this.q.setFromAxisAngle(Y, this.yaw)); if (mood === 'starve') this.root.rotateZ(Math.sin(s * 26) * 0.10);
    const l = d || 1, aghast = mood === 'starve', shut = aghast ? 0 : mood === 'gloat' ? 0.45 : 0.16 - this.near * 0.06, sh = clamp(this.shut.to(shut, dt)), cr = this.cross.to(aghast ? -0.35 : mood === 'gloat' ? 0.05 : 0.34, dt), pu = clamp(this.pupil.to(aghast ? 0.20 : mood === 'gloat' ? 0.5 : 0.50 + this.near * 0.12, dt), 0.12, 0.8), gx = this.gx.to(aghast ? 0 : clamp(tx / l, -1, 1) * 0.62 - this.yaw * 0.4, dt), gy = this.gy.to(aghast ? 0.1 : clamp(-ty / l * 0.55 + (floorAt(k.x, k.y) - h) * 0.4, -0.55, 0.55), dt); for (const e of this.eyes) e.look(gx, gy, pu, sh, cr, mood === 'gloat' ? 0.34 : 0);
    this.mouth(clamp(this.open.to(aghast ? 0.27 : mood === 'gloat' ? 0.20 + laugh * 0.10 : 0.06 + chomp * 0.27, dt), 0.01, 0.42), clamp(this.wide.to(aghast ? 0.42 : mood === 'gloat' ? 1.18 : 1.05, dt), 0.3, 1.25), clamp(this.curl.to(aghast ? -0.02 : mood === 'gloat' ? 0.19 : 0.16, dt), -0.1, 0.25), aghast ? 0.0 : 0.115);

    // The rest of it is the same stuff as every other bang: one big lump, more tumbling round it, and a crest of flame blowing back.
    const [hot, rim] = HEAT[tier - 1], cold = aghast ? smooth((s - 0.2) / 0.6) : 0; this.hot.copy(hot); this.rim.copy(rim); this.core.copy(this.root.position); this.core.y += 0.1 * size; const heat = (0.60 + tier * 0.014 + Math.sin(time * 31) * 0.02) * (1 - cold * 0.75), stepd = Math.floor(time * 12) / 12, put = (x: number, y: number, z: number, r: number, k: number, seed: number, fade: number) => { this.v.set(x, y, z).applyQuaternion(this.root.quaternion).multiplyScalar(size).add(this.root.position); puffs.add(this.v.x, this.v.y, this.v.z, r * size, heat * k, fade, seed, this.hot, this.rim, this.core, 1.25 * size); };
    this.roll += dt * (3.2 + this.near * 3) * (aghast ? 0.2 : 1); const fx = -tx / l, fy = -ty / l; put(0, 0, -0.04, 0.55, 0.95, 3 + stepd * 0.10, cold * 0.4);
    for (let i = 0; i < 9; i++) { const a = i * TAU / 9 + this.roll * 0.5, b = Math.floor((time + i * 0.31) * 8), r = 0.21 + 0.06 * hash(i, b); put(Math.cos(a) * 0.46 * w, Math.sin(a) * 0.44 * sq, -0.12 + 0.08 * Math.sin(a * 2 + i), r, 0.86, i * 0.7 + stepd * 0.13, cold * 0.5); }
    // Licks of flame, thrown up and away from where it's going.
    if (!aghast) for (let i = 0; i < 12; i++) { const u = (time * 1.9 + i / 12) % 1, n = Math.floor(time * 1.9 + i / 12), a = hash(i, n) * TAU, r = (0.24 - 0.17 * u) * size, o = 0.30 * size; puffs.add(this.root.position.x + Math.cos(a) * o + fx * u * 0.55, this.root.position.y + (0.28 + u * (0.55 + 0.35 * hash(i, n, 1))) * size, this.root.position.z + Math.sin(a) * o * 0.5 - 0.12 * size + fy * u * 0.35, r, heat * (1.0 - u * 0.62), smooth((u - 0.45) * 1.6), i + n * 0.37, this.hot, this.rim, this.core, 1.5 * size); }
    for (let i = 0; i < 8; i++) { const u = (time * 1.6 + i / 8) % 1, n = Math.floor(time * 1.6 + i / 8), a = hash(i, n, 3) * TAU; on.spark(this.root.position.x + Math.cos(a) * (0.35 + u * 0.4) * size + fx * u * 0.4, this.root.position.y + (0.1 + u * 1.15) * size, this.root.position.z + Math.sin(a) * 0.35 * size + fy * u * 0.4, 0.020 * (1 - u), a + u * 6, i, 3.4); }
    on.blob(this.root.position.x, h, this.root.position.z, 0.55 * size);
  }
}
