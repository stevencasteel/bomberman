/** Popcorn: the kernels lying about, the pieces they turn into, and the bowl you're trying to fill with them. */
import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { TAU, clamp, ease, hash, lerp, smooth, toss } from '../../shared/film/motion.ts';
import type { Corn, Feast, Kernel } from './feast.ts';
import { Spring } from './rig.ts';
import { HZ, cellOf, floorAt, isOpen, siteOf } from './sim.ts';

/** Where the bowl stands, in cells, on the table; and how many ticks a piece takes to get there. */
export const BOWL = { x: -1.02, y: 1.0 }, FLY = 34;
/** Height of the painted line, and of the table, as in kitchen/blender/supper.py. */
const LINE = 0.47, FLOOR = 0.13, TABLE = -0.045, PILE = 92, LEVELS = 14;
/** Radius of the inside of the bowl at a height. */
const wall = (z: number) => z < 0.15 ? 0.44 : z < 0.27 ? lerp(0.50, 0.65, (z - 0.15) / 0.12) : z < 0.44 ? lerp(0.65, 0.76, (z - 0.27) / 0.17) : lerp(0.76, 0.86, (z - 0.44) / 0.2);
const step = (t: number, n: number) => Math.floor(t / n) * n;

/** Vertex colours, normals and all, from a surface that only knows how far out it is in any direction. */
function lump(detail: number, far: (d: THREE.Vector3) => number, paint: (d: THREE.Vector3, r: number, out: THREE.Color) => void) {
  const loose = new THREE.IcosahedronGeometry(1, detail); loose.deleteAttribute('uv'); loose.deleteAttribute('normal'); const g = mergeVertices(loose, 1e-4), p = g.attributes.position, n = new Float32Array(p.count * 3), c = new Float32Array(p.count * 3), d = new THREE.Vector3(), u = new THREE.Vector3(), w = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), o = new THREE.Vector3(), col = new THREE.Color(), e = 0.05;
  for (let i = 0; i < p.count; i++) {
    d.fromBufferAttribute(p, i).normalize(); u.set(Math.abs(d.y) < 0.9 ? 0 : 1, Math.abs(d.y) < 0.9 ? 1 : 0, 0).cross(d).normalize(); w.crossVectors(d, u); const r = far(d), at = (q: THREE.Vector3, x: number, y: number) => { q.copy(d).addScaledVector(u, x).addScaledVector(w, y).normalize(); return q.multiplyScalar(far(q)); };
    at(a, e, 0).sub(at(o, -e, 0)); at(b, 0, e).sub(at(o, 0, -e)); a.cross(b).normalize(); n.set([a.x, a.y, a.z], i * 3); paint(d, r, col); c.set([col.r, col.g, col.b], i * 3); p.setXYZ(i, d.x * r, d.y * r, d.z * r);
  }
  g.setAttribute('normal', new THREE.BufferAttribute(n, 3)); g.setAttribute('color', new THREE.BufferAttribute(c, 3)); return g;
}
/** One popped piece: a few big lobes that burst out of the middle, each with smaller ones on it, and butter down the folds. */
function popped(seed: number, detail: number) {
  const lobes: [THREE.Vector3, number][] = [], buds: THREE.Vector3[] = [], v = new THREE.Vector3(), dir = (i: number, n: number, k: number) => { const y = 1 - 2 * (i + 0.5) / n, a = i * 2.39996 + seed * 1.7, q = Math.sqrt(1 - y * y); return new THREE.Vector3(Math.cos(a) * q + (hash(i, seed, k) - 0.5) * 0.8, y + (hash(i, seed, k + 1) - 0.5) * 0.8, Math.sin(a) * q + (hash(i, seed, k + 2) - 0.5) * 0.8).normalize(); }, N = 6 + seed % 3;
  for (let i = 0; i < N; i++) { const s = 0.30 + hash(i, seed, 9) * 0.17; lobes.push([dir(i, N, 1).multiplyScalar(0.99 - s - hash(i, seed, 8) * 0.18), s]); } for (let i = 0; i < 46; i++) buds.push(dir(i, 46, 5));
  const far = (d: THREE.Vector3) => { let r = 0.40; for (const [c, s] of lobes) { const b = c.dot(d), k = s * s - c.lengthSq() + b * b; if (k > 0) r = Math.max(r, b + Math.sqrt(k)); } let bud = 0; for (const c of buds) bud = Math.max(bud, 1 - (1 - c.dot(d)) / 0.045); return r * (0.94 + 0.09 * Math.sqrt(clamp(bud))); };
  const hull = dir(2, 7, 30), around = new THREE.Vector3();
  return lump(detail, far, (d, r, out) => {
    // How far down a fold are we? Compare with the ground round about.
    let hi = 0; for (let k = 0; k < 8; k++) { const a = k * TAU / 8; around.set(Math.cos(a), Math.sin(a), Math.sin(a * 2)).cross(d).normalize(); v.copy(d).addScaledVector(around, 0.32).normalize(); hi += far(v) / 8; } const fold = clamp((hi - r + 0.015) * 5.2), husk = smooth((d.dot(hull) - 0.90) * 14) * clamp((0.80 - r) * 6);
    out.setRGB(lerp(1.0, 0.93, fold), lerp(0.93, 0.50, fold ** 0.8), lerp(0.76, 0.10, fold ** 0.62)).multiplyScalar(1 - fold * 0.34); out.lerp(new THREE.Color(0.30, 0.10, 0.02), husk);
  });
}
/** One kernel: a fat golden drop with a pale nose. */
function kernel() {
  return lump(3, d => { const t = d.y, w = Math.sqrt(1 - t * t); return (0.90 + 0.12 * t) * (1 - 0.62 * clamp(-t) ** 0.9 * w) * (1 - 0.16 * smooth((t - 0.75) * 4)) * (1 - 0.16 * d.z * d.z) + 0.16 * smooth((-t - 0.7) * 3.4); },
    (d, _, out) => { const tip = smooth((-d.y - 0.62) * 4), k = smooth((d.y + 0.3) * 0.8); out.setRGB(1.0, lerp(0.58, 0.38, k), lerp(0.07, 0.010, k)).lerp(new THREE.Color(0.95, 0.80, 0.46), tip); if (d.y < -0.985) out.setRGB(0.5, 0.26, 0.08); });
}

type Rest = { x: number; y: number; shape: number; size: number; turn: number; beat: number; dead: number };
/** What it can ask the stage to throw about for it. */
export type Litter = { blob(x: number, y: number, z: number, r: number): void; crumb(x: number, y: number, z: number, r: number, spin: number, seed: number, c: string): void; spark(x: number, y: number, z: number, r: number, spin: number, seed: number, k: number): void; star(x: number, y: number, z: number, r: number, turn: number): void; glow(x: number, y: number, z: number, r: number, a: number): void };

export class Popcorn {
  readonly root = new THREE.Group(); readonly bowl = new THREE.Group(); /** What's under the top layer, so you never see the bottom of the bowl through it. */ private readonly mound = new THREE.Mesh(new THREE.LatheGeometry(Array.from({ length: 9 }, (_, i) => new THREE.Vector2(1 - i / 8, 1 - (1 - i / 8) ** 2)), 28), new THREE.MeshStandardMaterial({ color: '#d8bd86', roughness: 0.95 })); private readonly pieces: THREE.InstancedMesh[]; private readonly seeds: THREE.InstancedMesh; private readonly rests = new Map<number, Rest>(); private readonly turns = new Map<number, { q: THREE.Quaternion; rolled: number; seen: number }>();
  private readonly squash = new Spring(1, 4.6, 0.20); private readonly tilt = new Spring(0, 3.4, 0.20); private readonly level = new Spring(0, 3, 0.7); private landed = 0; private feast: Feast | null = null; private gulps: { x: number; y: number; h: number; at: number }[] = []; private known: { id: number; x: number; y: number }[] = []; private gulpAt = -1e9; private cheer = -1e9;
  private readonly m = new THREE.Matrix4(); private readonly p = new THREE.Vector3(); private readonly q = new THREE.Quaternion(); private readonly q2 = new THREE.Quaternion(); private readonly s = new THREE.Vector3(); private readonly axis = new THREE.Vector3(); private readonly col = new THREE.Color(); private readonly cx: number; private readonly cy: number;

  constructor(cx: number, cy: number) {
    this.cx = cx; this.cy = cy; const inst = (g: THREE.BufferGeometry, m: THREE.Material, n: number) => { const i = new THREE.InstancedMesh(g, m, n); i.count = 0; i.frustumCulled = false; i.castShadow = i.receiveShadow = true; i.instanceMatrix.setUsage(THREE.DynamicDrawUsage); i.setColorAt(0, this.col.set('#fff')); this.root.add(i); return i; };
    const fluff = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, envMapIntensity: 0.75, emissive: '#ffb45a', emissiveIntensity: 0.05 }); this.pieces = [1, 2, 3].map(k => inst(popped(k, 5), fluff, 190));
    this.seeds = inst(kernel(), new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.26, clearcoat: 1, clearcoatRoughness: 0.08, envMapIntensity: 1.1 }), 300); this.root.add(this.bowl); this.bowl.add(this.mound); this.mound.receiveShadow = true; this.bowl.position.set(BOWL.x - cx, TABLE, BOWL.y - cy);
  }
  private put(i: THREE.InstancedMesh, x: number, y: number, z: number, sx: number, sy: number, r = 1, g = r, b = r) { if (i.count >= i.instanceMatrix.count || sx <= 0.002) return; i.setMatrixAt(i.count, this.m.compose(this.p.set(x, y, z), this.q, this.s.set(sx, sy, sx))); i.setColorAt(i.count++, this.col.setRGB(r, g, b)); }

  /** Each piece finds itself a gap near where it went off, so a heap spreads into a heap and not a lump. */
  private rest(c: Corn): Rest {
    let r = this.rests.get(c.id); if (r) return r; let bx = c.x, by = c.y, top = -1; const h = floorAt(c.x, c.y);
    for (let k = 0; k < 9; k++) { const a = hash(c.id, k) * TAU, d = 0.10 + 0.055 * k, x = c.x + Math.cos(a) * d, y = c.y + Math.sin(a) * d, s = siteOf(x, y); if (!isOpen(s) || this.feast!.has(cellOf(s)) || Math.abs(floorAt(x, y) - h) > 0.12) continue; let near = 0.42; for (const o of this.rests.values()) if (o.dead === Infinity) near = Math.min(near, Math.hypot(o.x - x, o.y - y)); if (near - d * 0.12 > top) { top = near - d * 0.12; bx = x; by = y; } }
    r = { x: bx, y: by, shape: Math.floor(hash(c.id, 7) * 3), size: (0.196 + hash(c.id, 3) * 0.034) * (c.gold ? 1.75 : 1 + 0.12 * Math.min(5, c.worth - 1)), turn: hash(c.id, 4) * TAU, beat: hash(c.id, 5), dead: Infinity }; this.rests.set(c.id, r); return r;
  }

  /** Every lump is full of it, so a few kernels poke out. */
  stud(x: number, y: number, z: number, turn: number, seed: number) {
    for (let k = 0; k < 4; k++) { const top = k < 2, a = hash(seed, k), b = hash(seed, k, 1), lx = (k % 2 ? 0.15 : -0.15) + (a - 0.5) * 0.18, ly = top ? 0.252 : (b - 0.4) * 0.26, lz = top ? (b - 0.5) * 0.42 : 0.34, c = Math.cos(turn), s = Math.sin(turn); this.q.setFromAxisAngle(this.axis.set(hash(seed, k, 2) - 0.5, 0.3, hash(seed, k, 3) - 0.5).normalize(), hash(seed, k, 4) * 5); this.put(this.seeds, x + lx * c + lz * s, y + ly, z - lx * s + lz * c, 0.084, 0.108); }
  }

  /** `heat` is how close the fire is to whoever is running from it, 0 to 1; it makes them all fidget. `mouth` is where the coffee pot swallows. */
  draw(f: Feast, dt: number, time: number, heat: number, mouth: THREE.Vector3, on: Litter) {
    for (const i of this.pieces) i.count = 0; if (f !== this.feast) { this.feast = f; this.rests.clear(); this.turns.clear(); this.gulps = []; this.known = []; this.gulpAt = -1e9; this.landed = 0; this.level.x = this.level.v = 0; }
    this.kernels(f, mouth, on); let flying = 0;
    for (const c of f.corn) { const r = this.rest(c); if (c.fate === 'bowl' && f.t < c.gone + FLY) flying += c.worth; if (c.fate === 'burnt') this.burn(f, c, r, on); else if (c.fate === 'bowl' && f.t >= c.gone) { r.dead = c.gone; this.fly(f, c, r); } else this.hop(f, c, r, heat, on); }
    if (f.t % 90 === 0 && this.rests.size > f.corn.length + 20) { const live = new Set(f.corn.map(c => c.id)); for (const id of this.rests.keys()) if (!live.has(id)) this.rests.delete(id); }
    this.fill(f, f.got - flying, dt, time, on); for (const i of [...this.pieces, this.seeds]) { i.instanceMatrix.needsUpdate = true; i.instanceColor!.needsUpdate = true; } this.seeds.visible = this.seeds.count > 0; for (const i of this.pieces) i.visible = i.count > 0;
  }
  /** Called before anything else puts a kernel anywhere. */
  begin() { this.seeds.count = 0; }

  private kernels(f: Feast, mouth: THREE.Vector3, on: Litter) {
    // The rules just say one has been swallowed; whichever has gone missing is the one that flies.
    if (f.gulpAt > this.gulpAt) { this.gulpAt = f.gulpAt; const live = new Set(f.kernels.map(k => k.id)), k = this.known.find(k => !live.has(k.id) && Math.hypot(k.x - f.pot.x, k.y - f.pot.y) < 0.8); if (k) this.gulps.push({ x: k.x, y: k.y, h: floorAt(k.x, k.y), at: f.gulpAt }); }
    this.known.length = f.kernels.length;
    f.kernels.forEach((k, i) => {
      const o = this.known[i] ??= { id: 0, x: 0, y: 0 }; o.id = k.id; o.x = k.x; o.y = k.y; const h = floorAt(k.x, k.y), x = k.x - this.cx, z = k.y - this.cy, wait = (k.born - f.t) / HZ; if (wait > 1.1) return; let up = 0;
      if (wait > 0) { up = 3.2 * wait + 6 * wait * wait; on.blob(x, h, z, 0.20 * clamp(1 - up / 4.2)); } else if (k.born > 0) up = toss(-wait, (k.due < Infinity ? 3.1 : 1.35) + hash(k.id) * 0.5, 13, 0.34).y; if (wait <= 0) on.blob(x, h, z, 0.155 * clamp(1 - up * 2));
      this.roll(f, k); if (wait > 0) { this.q2.setFromAxisAngle(this.axis.set(1, 0.4, 0).normalize(), step(f.t, 2) * 0.35 + k.id); this.q.multiply(this.q2); }
      // About to go: it swells, shivers and goes white hot at the seams.
      const go = k.due === Infinity ? 0 : clamp(1 - (k.due - f.t) / 7), j = go * 0.035, sz = (k.gold ? 1.5 : 1) * (1 + go * 0.75); if (k.gold && wait <= 0) { const g = (f.t / HZ * 0.9 + k.id * 0.37) % 1; if (g < 0.3) on.star(x + 0.05, h + 0.26 + up, z + 0.08, 0.36 * Math.sin(g / 0.3 * Math.PI), f.t * 0.03); on.glow(x, h + 0.14 + up, z, 0.30, 0.30 + 0.08 * Math.sin(f.t * 0.12)); } this.put(this.seeds, x + (hash(f.t, k.id) - 0.5) * j, h + 0.085 * sz + up, z + (hash(f.t, k.id, 1) - 0.5) * j, 0.114 * sz, 0.146 * sz * (1 - go * 0.15), (k.gold ? 1.7 : 1) + go * 2.4, (k.gold ? 1.7 : 1) + go * 1.7, (k.gold ? 2.6 : 1) + go * 3);
    });
    for (const g of this.gulps) { const u = (f.t - g.at) / 13; if (u >= 1) continue; const x = g.x - this.cx, z = g.y - this.cy, e = u * u; this.q.setFromAxisAngle(this.axis.set(1, 0, 0), u * 9); this.put(this.seeds, lerp(x, mouth.x, e), lerp(g.h + 0.1, mouth.y, e) + Math.sin(u * Math.PI) * 0.45, lerp(z, mouth.z, e), 0.11 * (1 - e * 0.35), 0.14 * (1 + Math.sin(u * Math.PI) * 0.7)); } if (this.gulps.length > 8) this.gulps.shift();
    if (this.turns.size > f.kernels.length + 40) for (const [id, t] of this.turns) if (f.t - t.seen > 60) this.turns.delete(id);
  }
  /** Rolls it by however far it has gone since last time, the way it's going. */
  private roll(f: Feast, k: Kernel) {
    let t = this.turns.get(k.id); if (!t) { t = { q: new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2 + (hash(k.id, 1) - 0.5) * 0.7, 0, hash(k.id, 2) * TAU, 'YXZ')), rolled: k.rolled, seen: 0 }; t.q.premultiply(this.q2.setFromAxisAngle(this.axis.set(0, 1, 0), hash(k.id, 3) * TAU)); this.turns.set(k.id, t); }
    const d = k.rolled - t.rolled, v = Math.hypot(k.vx, k.vy); t.rolled = k.rolled; t.seen = f.t; if (d > 0 && v > 1e-5) t.q.premultiply(this.q2.setFromAxisAngle(this.axis.set(k.vy / v, 0, -k.vx / v), Math.min(d * 9, 2.5))).normalize(); this.q.copy(t.q);
  }

  private hop(f: Feast, c: Corn, r: Rest, heat: number, on: Litter) {
    const s = (f.t - c.at) / HZ, h = floorAt(r.x, r.y), tick = step(f.t, 4); let up = 0, sq = 1, x = r.x, z = r.y, turn = r.turn, lean = 0, big = r.size; const T = toss(s, 4.6 + r.beat * 1.7, 15, 0.30), air = 2 * (4.6 + r.beat * 1.7) / 15;
    if (s < air * 1.42) {
      // Out of its skin: a flash of a stretch, over and over in the air, splat, and one little bounce.
      const g = Math.min(1, T.go / (air * 1.3)); up = T.y; x = lerp(c.x, r.x, g); z = lerp(c.y, r.y, g); big *= s < 0.10 ? lerp(0.45, 1.5, s / 0.10) : lerp(1.5, 1, ease((s - 0.10) / 0.35)); sq = s < 0.16 ? 1.45 : s > air && s < air + 0.09 ? 0.52 : 1.06; turn += step(f.t - c.at, 3) * 0.22 * (s < air ? 1 : 0.2); lean = s < air ? step(f.t - c.at, 3) * (0.17 + r.beat * 0.2) : 0;
      if (s < 0.45) for (let k = 0; k < 5; k++) { const a = hash(c.id, k) * TAU, d = 0.15 + s * (1.4 + hash(c.id, k, 2)), y = s * (4.2 + hash(c.id, k, 1) * 2) - s * s * 9; if (k < 3) on.crumb(c.x - this.cx + Math.cos(a) * d, h + 0.1 + y, c.y - this.cy + Math.sin(a) * d, 0.020 * (1 - s), s * 20, c.id + k, k ? '#ffd23c' : '#8a3a08'); else on.spark(c.x - this.cx + Math.cos(a) * d * 1.5, h + 0.1 + y, c.y - this.cy + Math.sin(a) * d * 1.5, 0.026 * (1 - s * 2), a, k, 3); }
    } else {
      // Can't keep still. It goes through them in waves, and they get worse when the fire's close and there's more to lose.
      const push = clamp(0.45 + heat * 0.55 + (f.tier - 1) * 0.08), rate = 1.35 + push * 0.75, b = f.t / HZ * rate - (r.x * 0.16 + r.y * 0.10) + r.beat * 0.22, n = Math.floor(b), u = b - n, leap = (0.10 + 0.20 * push) * (hash(n, c.id) > 0.72 ? 1.7 : 1), k = clamp(u / 0.58); up = 4 * leap * k * (1 - k); sq = u < 0.10 ? 1.16 : u < 0.5 ? 1.05 : u < 0.70 ? 0.74 : u < 0.80 ? 1.08 : u > 0.93 ? 0.84 : 1; const was = hash(n - 1, c.id, 1) - 0.5, is = hash(n, c.id, 1) - 0.5; turn += lerp(was, is, step(k * 5, 1) / 5) * 1.3; lean = (hash(tick, c.id) - 0.5) * 0.10 + lerp(was, is, k) * 0.35;
    }
    if (c.fate === 'bowl') { const u = clamp(1 - (c.gone - f.t) / 7); sq = lerp(sq, 0.55, u); up *= 1 - u; }
    this.q.setFromAxisAngle(this.axis.set(Math.cos(r.turn), 0, Math.sin(r.turn)), lean); this.q2.setFromAxisAngle(this.axis.set(0, 1, 0), turn); this.q.multiply(this.q2); const w = big / Math.sqrt(sq); on.blob(x - this.cx, h, z - this.cy, big * 1.25 * clamp(1 - up * 0.6, 0.35)); const hot = clamp(1 - s / 0.22) * 1.6; this.put(this.pieces[r.shape], x - this.cx, h + big * sq * 0.80 + up, z - this.cy, w, big * sq, (c.gold ? 1.5 : 1) + hot, (c.gold ? 0.92 : 1) + hot * 0.7, (c.gold ? 0.22 : 1) + hot * 0.4); if (c.gold) { const g = (s * 1.1) % 1; if (g < 0.3) on.star(x - this.cx + 0.12, h + big * 1.7 + up, z - this.cy + 0.1, 0.40 * Math.sin(g / 0.3 * Math.PI), s); }
  }
  private fly(f: Feast, c: Corn, r: Rest) {
    const u = (f.t - c.gone) / FLY; if (u >= 1) return; const h = floorAt(r.x, r.y), a = r.beat * TAU, tx = BOWL.x + Math.cos(a) * 0.35, ty = BOWL.y + Math.sin(a) * 0.3, y = lerp(h + 0.1, 0.45, u) + (1.5 + r.beat * 0.7) * 4 * u * (1 - u), e = step(f.t - c.gone, 2), big = lerp(r.size, 0.165, u), sq = 1.12 + 0.35 * clamp(1 - u * 5);
    this.q.setFromAxisAngle(this.axis.set(Math.cos(a), 0.3, Math.sin(a)).normalize(), r.turn + e * (0.16 + r.beat * 0.14)); this.put(this.pieces[r.shape], lerp(r.x, tx, u) - this.cx, y, lerp(r.y, ty, u) - this.cy, big / Math.sqrt(sq), big * sq, c.gold ? 1.5 : 1, c.gold ? 0.92 : 1, c.gold ? 0.22 : 1);
  }
  /** Charcoal: a jump of horror, a flop, and it falls to bits. It goes through them outwards from whoever got caught. */
  private burn(f: Feast, c: Corn, r: Rest, on: Litter) {
    r.dead = c.gone; const s = (f.t - c.gone) / HZ - Math.min(0.55, Math.hypot(r.x - f.kettle.x, r.y - f.kettle.y) * 0.075); if (s < 0) { this.hop(f, c, r, 1, on); return; } if (s > 2.1) return;
    const h = floorAt(r.x, r.y), k = smooth(s / 0.22), up = toss(s, 2.2, 13, 0.2).y, flop = smooth((s - 0.28) / 0.16), gone = smooth((s - 1.05 - r.beat * 0.45) / 0.35), sq = lerp(s < 0.3 ? 1.25 : 1, 0.80, flop), big = r.size * (1 - gone) * lerp(1, 0.84, flop); this.q.setFromAxisAngle(this.axis.set(Math.cos(r.turn), 0, Math.sin(r.turn)), flop * 0.9 + (s < 0.3 ? (hash(step(f.t, 3), c.id) - 0.5) * 0.4 : 0)); this.q2.setFromAxisAngle(this.axis.set(0, 1, 0), r.turn); this.q.multiply(this.q2);
    on.blob(r.x - this.cx, h, r.y - this.cy, big * 1.2); this.put(this.pieces[r.shape], r.x - this.cx, h + big * sq * 0.8 + up, r.y - this.cy, big / Math.sqrt(sq), big * sq, lerp(1.6, 0.014, k), lerp(0.9, 0.0115, k), lerp(0.4, 0.014, k));
    if (gone > 0) for (let i = 0; i < 4; i++) { const a = hash(c.id, i) * TAU, d = gone * (0.05 + hash(c.id, i, 1) * 0.15); on.crumb(r.x - this.cx + Math.cos(a) * d, h + 0.02 + (1 - gone) * 0.05, r.y - this.cy + Math.sin(a) * d, 0.024 * clamp((2.1 - s) * 2), i, c.id + i, '#17100c'); }
  }

  /** The heap in the bowl. Only the top of it is really there; every piece hops up on its own as the level rises. */
  private fill(f: Feast, got: number, dt: number, time: number, on: Litter) {
    const need = f.serving.need, B = this.bowl; if (got > this.landed) { const n = got - this.landed; this.squash.kick(-Math.min(3.2, 1.1 + n * 0.22)); this.tilt.kick((hash(got) - 0.5) * 2.4); if (this.landed < need && got >= need) { this.squash.kick(6); this.cheer = f.t; } this.landed = got; }
    const sq = clamp(this.squash.to(1, dt), 0.62, 1.4), w = 1 / Math.sqrt(sq), lean = this.tilt.to(0, dt), full = this.level.to(got / need, dt), party = (f.t - this.cheer) / HZ; B.scale.set(w, sq, w); B.rotation.z = lean * 0.12 + (party < 1.2 ? Math.sin(party * 24) * 0.05 * (1 - party / 1.2) : 0); on.blob(B.position.x + 0.10, TABLE, B.position.z + 0.06, 1.12);
    if (party < 0.9) for (let k = 0; k < 22; k++) { const a = k * TAU / 22, s = party, d = 0.95 + s * (0.8 + hash(k) * 0.6); on.spark(B.position.x + Math.cos(a) * d, 0.6 + s * (2.2 + hash(k, 1)) - s * s * 3, B.position.z + Math.sin(a) * d, 0.035 * (1 - s / 0.9), a + s * 5, k, 3); }
    if (got <= 0) { this.mound.visible = false; return; } const lv = Math.max(0.02, full), over = clamp(lv - 1, 0, 1.4), size = 0.182, top = (l: number) => FLOOR + (LINE - FLOOR) * Math.min(1, l) ** 0.75, z1 = top(lv), R = wall(z1) - size * 0.75, n = Math.min(PILE, got, Math.ceil((R / size) ** 2 * 3.4 + over * 30)); const cs = Math.cos(B.rotation.z), sn = Math.sin(B.rotation.z);
    this.mound.visible = got > 8; const rise = 0.05 + 0.10 * Math.min(1, lv) + over * 0.34; this.mound.position.y = top(lv) - size * 0.30; this.mound.scale.set(R + size * 0.45, rise, R + size * 0.45); for (let i = 0; i < n; i++) {
      const q = hash(i, 11), l = Math.floor(lv * LEVELS + q) / LEVELS, part = lv * LEVELS + q - Math.floor(lv * LEVELS + q), rr = Math.sqrt((i + 0.5) / n), a = i * 2.39996 + q * 0.6, dome = (0.05 + 0.10 * Math.min(1, lv) + over * 0.34) * (1 - rr * rr), y = top(l) + dome + Math.min(over, 1) * 0.03 + (hash(i, 12) - 0.5) * 0.05 + 0.05 * clamp(1 - part * 3) + size * 0.22, bx = Math.cos(a) * rr * R * w, bz = Math.sin(a) * rr * R * w, by = y * sq;
      const sz = size * (0.92 + hash(i, 13) * 0.28); this.q.setFromAxisAngle(this.axis.set(hash(i, 14) - 0.5, hash(i, 15) - 0.5, hash(i, 16) - 0.5).normalize(), i * 1.3 + (party < 1.1 ? step(time * 12, 1) * 0.2 : 0)); this.put(this.pieces[i % 3], B.position.x + bx * cs - by * sn, TABLE + bx * sn + by * cs + (party < 1.1 ? Math.abs(Math.sin(time * 13 + i)) * 0.10 * (1 - party / 1.1) : 0), B.position.z + bz, sz, sz);
    }
  }
}
