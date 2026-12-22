/**
 * The table top. Draws one loop at one moment, from the sim's log and nothing else, so running `t` backwards
 * puts the lids back on. Rooms are photographs with the cast, their shadows and the explosions added live.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { heat } from '../../src/art/ink.ts';
import { HZ, LINGER, LOOP, STEP, WAVE, impAt, reachOf, type Forecast, type Imp, type Self, type Sim } from '../../src/sim.ts';
import { TAU, backOut, clamp, ease, hash, lerp, smooth, toss } from './motion.ts';
import { Floor } from './floor.ts';
import { Finish, LIGHTS, photographed } from './plate.ts';
import { Puffs } from './steam.ts';

type Shot = { at: number[]; to: number[]; fov: number; aspect: number; cx: number; cy: number; w: number; h: number; top: number; gamma: number; lamp: number[]; moon: number[] };
type Room = { shot: Shot; photo: THREE.Texture; paint: THREE.Texture; tray: THREE.BufferGeometry; act: number };
export type Mode = 'ready' | 'run' | 'rewind' | 'replay';
export type Frame = { mode: Mode; time: number; forecast: Forecast[]; hints: { cell: number; label: string }[]; trauma: number; punch: number; flash: number; lit: number; title: number };

/** Blender's Z is up and its Y goes away from you. */
const v3 = (a: number[], out = new THREE.Vector3()) => out.set(a[0], a[2], -a[1]);
const FACE = [Math.PI, Math.PI / 2, 0, -Math.PI / 2];
const SIZE = 1.26;
/** The cast moves on twos, like puppets do; where they are is always exact. */
const onTwos = (t: number, n = 4) => Math.floor(t / n) * n;

/** The build carries models as base64 inside JSON (see vite.config.ts); the dev server just hands them over. */
const bytes = async (url: string): Promise<ArrayBuffer> => { if (!import.meta.env.PROD) return (await fetch(url)).arrayBuffer(); const s = atob(await (await fetch(`${url}.json`)).json() as string), b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return b.buffer; };

const parts = (o: THREE.Object3D) => { const m = new Map<string, THREE.Object3D>(); o.traverse(c => { m.set(c.name.replace(/(old|\d+)$/, ''), c); }); return m; };
class Puppet {
  readonly root: THREE.Object3D; readonly part: Map<string, THREE.Object3D>; readonly skin: THREE.MeshStandardMaterial;
  constructor(from: THREE.Object3D) {
    this.root = from.clone(true); this.part = parts(this.root); let skin: THREE.MeshStandardMaterial | null = null;
    this.root.traverse(o => { if (o instanceof THREE.Mesh) { skin ??= (o.material as THREE.MeshStandardMaterial).clone(); o.material = skin; o.castShadow = o.receiveShadow = true; } }); this.skin = skin!;
  }
  get(name: string) { return this.part.get(name)!; }
}

function pose(s: Self, t: number) {
  const n = s.track.x.length - 1, last = Math.min(s.popAt, s.track.end), at = (k: number) => { const u = clamp(Math.min(k, last), 0, n), i = Math.floor(u), j = Math.min(i + 1, last, n), f = u - i; return [lerp(s.track.x[i], s.track.x[j], f) / STEP, lerp(s.track.y[i], s.track.y[j], f) / STEP]; };
  const [x, y] = at(t), [px, py] = at(t - 7); let sx = 0, sy = 0;
  // Turn over a few ticks, looked up from the past so it unwinds exactly.
  for (let k = 0; k < 7; k++) { const a = FACE[s.track.face[clamp(Math.floor(Math.min(t, last)) - k, 0, n)]]; sx += Math.sin(a) + 0.02 * (k + 1); sy += Math.cos(a); }
  return { x, y, turn: Math.atan2(sx, sy), speed: Math.hypot(x - px, y - py) / 0.7, walked: x + y };
}

export class Stage {
  readonly renderer: THREE.WebGLRenderer; readonly scene = new THREE.Scene(); readonly camera = new THREE.PerspectiveCamera(24, 1.6, 0.1, 200);
  private readonly composer: EffectComposer; private readonly bloom: UnrealBloomPass; private readonly finish: ShaderPass;
  private rooms = new Map<number, Room>(); private skies = new Map<number, THREE.Texture>(); private models = new Map<string, THREE.Object3D>();
  private readonly surface = photographed(); private readonly tray = new THREE.Mesh(new THREE.BufferGeometry(), this.surface); private readonly table = new THREE.Mesh(new THREE.PlaneGeometry(80, 60).rotateX(-Math.PI / 2), this.surface);
  private readonly shade = new THREE.ShadowMaterial({ color: '#0b0404', opacity: 0.62, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }); private readonly shadeTray = new THREE.Mesh(this.tray.geometry, this.shade); private readonly shadeTable = new THREE.Mesh(this.table.geometry, this.shade);
  private readonly lamp = new THREE.SpotLight('#ffb070', 1, 0, 0.62, 0.8, 2); private readonly moon = new THREE.DirectionalLight('#7ea6ff', 1.1); private readonly fires = Array.from({ length: LIGHTS }, () => new THREE.PointLight('#ff8a3c', 0, 0, 1.7));
  readonly floor = new Floor(); private readonly puffs = new Puffs();
  private fresh: Puppet[] = []; private aged: Puppet[] = []; private lids: THREE.Object3D[] = []; private imps: Puppet[] = []; private hats: Puppet[] = []; private chests: Puppet[] = [];
  private readonly bits: THREE.InstancedMesh; private readonly sparks: THREE.InstancedMesh; private readonly planks: THREE.InstancedMesh; private readonly blobs: THREE.InstancedMesh; private readonly mist: THREE.InstancedMesh;
  private current: Room | null = null; private currentIndex = -1;
  private w = 1; private h = 1;
  private readonly tmp = new THREE.Object3D(); private readonly col = new THREE.Color(); private readonly hot = new THREE.Color(); private readonly rim = new THREE.Color(); private readonly quat = new THREE.Quaternion();

  constructor(canvas: HTMLCanvasElement) {
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap; r.toneMapping = THREE.NeutralToneMapping;
    this.scene.background = new THREE.Color('#000'); this.scene.environmentIntensity = 1.5;
    const L = this.lamp; L.castShadow = true; L.shadow.mapSize.set(2048, 2048); L.shadow.radius = 5; L.shadow.bias = -0.0004; L.shadow.normalBias = 0.02;
    this.shadeTray.receiveShadow = this.shadeTable.receiveShadow = true; this.table.position.y = -0.045; this.shadeTable.position.y = -0.043; this.shadeTray.renderOrder = this.shadeTable.renderOrder = 1; this.floor.mesh.renderOrder = 2;
    const rough = (c: string, k = 0.6) => new THREE.MeshStandardMaterial({ color: c, roughness: k });
    const inst = (g: THREE.BufferGeometry, m: THREE.Material, n: number, shadow = true) => { const i = new THREE.InstancedMesh(g, m, n); i.count = 0; i.frustumCulled = false; i.castShadow = shadow; i.receiveShadow = shadow; this.scene.add(i); return i; };
    this.bits = inst(new THREE.IcosahedronGeometry(1, 0), rough('#ffffff', 0.28), 220); this.planks = inst(new THREE.BoxGeometry(1, 0.05, 0.16), rough('#ffffff', 0.8), 60);
    this.sparks = inst(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: true }), 200, false);
    const soft = document.createElement('canvas'); soft.width = soft.height = 64; const g = soft.getContext('2d')!, d = g.createRadialGradient(32, 32, 6, 32, 32, 32); d.addColorStop(0, 'rgba(8,3,3,.85)'); d.addColorStop(0.45, 'rgba(8,3,3,.42)'); d.addColorStop(1, 'rgba(8,3,3,0)'); g.fillStyle = d; g.fillRect(0, 0, 64, 64);
    this.blobs = inst(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(soft), transparent: true, depthWrite: false, toneMapped: false }), 40, false); this.blobs.renderOrder = 3;
    const fog = document.createElement('canvas'); fog.width = fog.height = 64; const f = fog.getContext('2d')!, e = f.createRadialGradient(32, 32, 0, 32, 32, 32); for (let i = 0; i <= 8; i++) e.addColorStop(i / 8, `rgba(255,255,255,${(1 - i / 8) ** 2})`); f.fillStyle = e; f.fillRect(0, 0, 64, 64);
    this.mist = inst(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(fog), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }), 160, false); this.mist.renderOrder = 5;
    this.scene.add(this.tray, this.table, this.shadeTray, this.shadeTable, this.floor.mesh, L, L.target, this.moon, ...this.fires, this.puffs.mesh);
    this.composer = new EffectComposer(r, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.20, 0.55, 1.05); this.finish = new ShaderPass(Finish);
    this.composer.addPass(new RenderPass(this.scene, this.camera)); this.composer.addPass(this.bloom); this.composer.addPass(new OutputPass()); this.composer.addPass(this.finish);
  }

  async load(base: string, rooms: { index: number; act: number }[], progress: (k: number) => void) {
    const gltf = new GLTFLoader().register(p => { (p as unknown as { textureLoader: THREE.Loader }).textureLoader = new THREE.TextureLoader(); return { name: 'plain image tags' }; }), tex = new THREE.TextureLoader(), hdr = new HDRLoader(); let done = 0; const names = ['kettle', 'old', 'imp', 'hat', 'chest'], acts = [...new Set(rooms.map(r => r.act))], total = names.length + acts.length + rooms.length * 4;
    const tick = <A>(p: Promise<A>) => p.then(a => { progress(++done / total); return a; });
    const model = async (n: string) => gltf.parseAsync(await tick(bytes(`${base}${n}.glb`)), '');
    const picture = async (url: string, colour: boolean) => { const t = await tick(tex.loadAsync(url)); t.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; return t; };
    await Promise.all([
      ...names.map(async n => { this.models.set(n, (await model(n)).scene.children[0]); }),
      ...acts.map(async a => { const d = hdr.parse(await tick(bytes(`${base}sky${a}.hdr`))) as { data: Uint16Array<ArrayBuffer>; width: number; height: number }, t = new THREE.DataTexture(d.data, d.width, d.height, THREE.RGBAFormat, THREE.HalfFloatType, THREE.EquirectangularReflectionMapping, undefined, undefined, THREE.LinearFilter, THREE.LinearFilter); t.flipY = true; t.needsUpdate = true; const pm = new THREE.PMREMGenerator(this.renderer); this.skies.set(a, pm.fromEquirectangular(t).texture); pm.dispose(); }),
      ...rooms.map(async ({ index, act }) => {
        const n = `${base}room${index + 1}`, [shot, photo, paint, tray] = await Promise.all([tick(fetch(`${n}.json`).then(r => r.json() as Promise<Shot>)), picture(`${n}.webp`, false), picture(`${n}-paint.webp`, true), model(`room${index + 1}`)]);
        let g: THREE.BufferGeometry | null = null; tray.scene.traverse(o => { if (o instanceof THREE.Mesh) g = o.geometry; }); this.rooms.set(index, { shot, photo, paint, tray: g!, act });
      }),
    ]);
    const many = (n: string, k: number) => Array.from({ length: k }, () => { const p = new Puppet(this.models.get(n)!); p.root.visible = false; this.scene.add(p.root); return p; });
    this.fresh = many('kettle', 5); this.aged = many('old', 5); this.imps = many('imp', 4); for (const p of this.imps) this.openEye(p.get('ball') as THREE.Mesh); this.hats = many('hat', 4); this.chests = many('chest', 2);
  }

  /** The eye was under its lid when the imp was baked, so it gets a clean one: glazed china with a black bead. */
  private openEye(ball: THREE.Mesh) {
    ball.geometry = new THREE.SphereGeometry(0.128, 32, 24).scale(1, 1, 0.72); ball.material = new THREE.MeshStandardMaterial({ color: '#f3ead6', roughness: 0.16 });
    const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.062, 24, 18).scale(1, 1.12, 0.4), new THREE.MeshStandardMaterial({ color: '#0b0709', roughness: 0.08 })), glint = new THREE.Mesh(new THREE.SphereGeometry(0.014, 10, 8), new THREE.MeshBasicMaterial({ color: '#fff4de' })); pupil.position.set(0, -0.012, 0.078); glint.position.set(-0.022, 0.026, 0.098); ball.add(pupil, glint);
  }

  resize(w: number, h: number, dpr: number) { this.w = w; this.h = h; this.renderer.setPixelRatio(dpr); this.renderer.setSize(w, h, false); this.composer.setPixelRatio(dpr); this.composer.setSize(w, h); this.finish.uniforms.size.value.set(w, h); this.camera.aspect = w / h; }

  private enter(index: number, room: Room) {
    const s = room.shot, u = this.surface.uniforms; this.current = room; this.currentIndex = index;
    this.tray.geometry = this.shadeTray.geometry = room.tray; u.photo.value = room.photo; u.paint.value = room.paint; u.top.value = s.top; u.gamma.value = s.gamma;
    const eye = new THREE.PerspectiveCamera(s.fov, s.aspect, 0.1, 100); v3(s.at, eye.position); eye.lookAt(v3(s.to)); eye.updateMatrixWorld(); u.view.value.multiplyMatrices(eye.projectionMatrix, eye.matrixWorldInverse);
    v3(s.lamp, this.lamp.position); this.lamp.target.position.set(0, 0, 0); const d = this.lamp.position.length(); this.lamp.intensity = d * d * (room.act === 1 ? 3.4 : 3.8); this.lamp.shadow.camera.near = d * 0.5; this.lamp.shadow.camera.far = d * 1.6;
    v3(s.moon, this.moon.position).multiplyScalar(20); this.scene.environment = this.skies.get(room.act)!; (this.puffs.material.uniforms.lamp.value as THREE.Vector3).copy(this.lamp.position); v3(s.moon, this.puffs.material.uniforms.moon.value);
  }
  /** Where a cell is on the table. */
  place(x: number, y: number, up = 0, out = new THREE.Vector3()) { const s = this.current!.shot; return out.set(x - s.cx, up, y - s.cy); }
  /** Where that is on the page. */
  onPage(x: number, y: number, up = 0) { const p = this.place(x, y, up).project(this.camera); return { x: (p.x * 0.5 + 0.5) * this.w, y: (0.5 - p.y * 0.5) * this.h }; }

  private frame(o: Frame) {
    const s = this.current!.shot, a = this.w / this.h, tilt = Math.atan2(s.at[2] - s.to[2], -(s.at[1] - s.to[1])), to = v3(s.to), need = Math.max(s.h * Math.sin(tilt) + 2.9, (s.w + (a < 1 ? 1.1 : 1.9)) / a), dist = need / 2 / Math.tan(THREE.MathUtils.degToRad(12));
    const q = o.trauma ** 2 * 0.22, k = o.time * 0.35; to.z -= o.title * 0.55 * Math.min(1, need / 6);
    this.camera.position.set(Math.sin(k) * 0.05, Math.sin(tilt) * dist * (1 - o.punch * 0.8), Math.cos(tilt) * dist * (1 - o.punch * 0.8)).add(to);
    to.x += q * Math.sin(o.time * 87); to.z += q * Math.cos(o.time * 72); this.camera.up.set(Math.sin(o.time * 63) * o.trauma ** 2 * 0.02, 1, 0); this.camera.lookAt(to); this.camera.updateProjectionMatrix(); this.camera.updateMatrixWorld();
  }

  draw(index: number, sim: Sim, t: number, o: Frame) {
    const room = this.rooms.get(index); if (!room) return;
    if (this.currentIndex !== index) this.enter(index, room);
    this.frame(o);
    for (const list of [this.fresh, this.aged, this.imps, this.hats, this.chests]) for (const p of list) p.root.visible = false;
    this.bits.count = this.sparks.count = this.planks.count = this.blobs.count = this.mist.count = 0; this.puffs.begin();
    this.cast(sim, t, o); this.steam(sim, t); this.wreck(sim, t); this.light(sim, t);
    this.floor.draw(sim, t, o, room.shot, room.act);
    this.puffs.material.uniforms.frame.value = Math.floor(o.time * 12); this.puffs.end();
    for (const i of [this.bits, this.sparks, this.planks, this.blobs, this.mist]) { i.instanceMatrix.needsUpdate = true; if (i.instanceColor) i.instanceColor.needsUpdate = true; }
    const f = this.finish.uniforms; f.time.value = o.time; f.back.value = o.mode === 'rewind' ? 1 : 0; f.lit.value = o.lit; f.flash.value = o.flash;
    this.composer.render();
  }

  private blob(x: number, z: number, r: number, a = 1) { const b = this.blobs, m = this.tmp; m.position.set(x, 0.008, z); m.rotation.set(0, 0, 0); m.scale.set(r * 2 * a, 1, r * 2 * a); m.updateMatrix(); b.setMatrixAt(b.count++, m.matrix); }

  private cast(sim: Sim, t: number, o: Frame) {
    const { board } = sim, w = board.w, at = new THREE.Vector3(), t2 = onTwos(t);
    sim.selves.forEach((s, n) => {
      const old = !s.live && o.mode !== 'replay', p = (old ? this.aged : this.fresh)[n], q = pose(s, t), done = t - s.popAt, snuffed = s.live && sim.snuffedAt <= t; if (!p) return;
      const idle = o.mode === 'ready' ? o.time + n * 0.4 : t / HZ, primed = clamp((t - s.primedAt + 6) / 6), press = primed > 0 ? 1 : clamp(t / LOOP) ** 1.4 * (o.mode === 'ready' ? 0 : 1);
      // Where you and an earlier you share a spot, only you are drawn.
      const me = pose(sim.live, t), apart = s.live || done >= 0 ? 1 : smooth((Math.hypot(me.x - q.x, me.y - q.y) - 0.12) / 0.4); if (apart <= 0.01 && sim.live.popAt > t) { const x = this.lids[n * 2 + 1]; if (x) x.visible = false; return; }
      this.place(q.x, q.y, 0, at); p.root.visible = true; p.root.position.copy(at); p.root.rotation.set(0, q.turn, 0); p.root.scale.setScalar(SIZE * (sim.live.popAt > t ? apart : 1));
      const body = p.get('body'), lid = p.get('lid'), bail = p.get('bail'), L = p.get('legL'), R = p.get('legR'), step = onTwos(q.walked * 20, 2.2) / 20 * Math.PI, go = clamp(q.speed * 1.4), side = Math.sin(step);
      body.position.set(0, 0.17 + Math.abs(Math.cos(step)) * 0.05 * go, 0); body.rotation.set(go * 0.07, 0, side * 0.13 * go); L.rotation.set(side * 0.75 * go, 0, 0); R.rotation.set(-side * 0.75 * go, 0, 0);
      const breath = Math.sin(idle * 2.3 + n) * (1 - go); body.scale.set(1 - breath * 0.008, 1 + breath * 0.016, 1 - breath * 0.008);
      bail.rotation.set(-go * 0.42 + Math.sin(step * 2) * 0.12 * go + breath * 0.02, 0, 0);
      // Pressure lifts the lid, rattles it, and heats the copper from the bottom up.
      const shake = press * press, rat = hash(t2, n) - 0.5, rat2 = hash(t2, n, 5) - 0.5; lid.visible = true; lid.position.set(0, 0.42 + shake * (0.02 + Math.abs(rat) * 0.085), 0); lid.rotation.set(rat2 * shake * 0.4, 0, rat * shake * 0.5);
      if (primed > 0) body.scale.multiply(new THREE.Vector3(1 + primed * 0.24, 1 - primed * 0.16, 1 + primed * 0.24));
      const boil = clamp((press - 0.35) / 0.65); p.skin.emissive.set('#ff3a08'); p.skin.emissiveIntensity = (old ? 0.10 : 0.30) * boil * boil + primed * 0.5; p.skin.color.setScalar(1);
      if (snuffed) { const f = ease((t - sim.snuffedAt) / 18); p.root.rotation.z = f * 1.35; p.root.position.y = 0.16 * f; p.skin.color.setScalar(1 - f * 0.55); p.skin.emissiveIntensity = 0; }
      if (done >= 0) {
        // Spent: blown off its feet, black with soot, rolled on to its side.
        const s1 = done / HZ, j = toss(s1, 2.7, 13, 0.32), dir = hash(s.popCell, s.popAt, n) * TAU, u = clamp(j.go / 0.62), slide = ease(s1 / 0.7) * 0.16;
        p.root.position.set(at.x + Math.cos(dir) * slide, j.y + u * 0.26, at.z + Math.sin(dir) * slide); p.root.rotation.set(0, q.turn, 0); this.quat.setFromAxisAngle(new THREE.Vector3(Math.sin(dir), 0, -Math.cos(dir)), -u * 1.62); p.root.quaternion.premultiply(this.quat);
        p.skin.color.setScalar(lerp(1, 0.3, clamp(done / 7))); p.skin.emissiveIntensity = 0.9 * Math.exp(-s1 * 3.4); bail.rotation.x = -1.35 * u; lid.visible = false; body.scale.setScalar(1);
        this.topper(p.root.parent!, old, n, s, at, s1);
      } else { const x = this.lids[n * 2 + (old ? 1 : 0)]; if (x) x.visible = false; }
      const other = this.lids[n * 2 + (old ? 0 : 1)]; if (other) other.visible = false;
      this.blob(p.root.position.x, p.root.position.z, 0.52 * (1 - clamp(p.root.position.y - 0.3) * 0.6));
      // A little breath from the spout, more as it comes to the boil.
      if (done < 0 && !snuffed) for (let k = 0; k < 5; k++) {
        const rate = 0.55 + press * 1.3, u = ((idle * rate + k / 5 + n * 0.13) % 1 + 1) % 1, a = (0.35 + press * 0.65) * smooth(u * 5), dx = Math.sin(q.turn), dz = Math.cos(q.turn);
        this.wisp(at.x + dx * (0.70 + u * (0.2 + press * 0.5)), 0.74 + u * (0.5 + press * 0.4), at.z + dz * (0.70 + u * (0.2 + press * 0.5)), (0.07 + u * 0.24) * (0.6 + press * 0.7), a * (1 - u) * 0.34);
      }
    });
    for (let n = sim.selves.length; n < this.fresh.length; n++) for (const k of [0, 1]) { const x = this.lids[n * 2 + k]; if (x) x.visible = false; }
    sim.imps.forEach((i, n) => { if (!i.king) this.imp(sim, i, n, t, o); });
    let c = 0; for (const cell of board.crates) if ((sim.crateGone.get(cell) ?? Infinity) > t) { const p = this.chests[c++]; if (!p) continue; p.root.visible = true; this.place(cell % w, Math.floor(cell / w), 0, p.root.position); p.root.rotation.y = 0.09; p.root.scale.setScalar(1.08); this.blob(p.root.position.x, p.root.position.z, 0.72); }
  }

  /** The lid's own journey: up past the camera, and back down with a clatter. */
  private topper(parent: THREE.Object3D, old: boolean, n: number, s: Self, at: THREE.Vector3, s1: number) {
    const slot = n * 2 + (old ? 1 : 0); let l = this.lids[slot];
    if (!l) { l = this.lids[slot] = (old ? this.aged : this.fresh)[n].get('lid').clone(true); l.traverse(m => { if (m instanceof THREE.Mesh) m.material = (m.material as THREE.MeshStandardMaterial).clone(); }); parent.add(l); }
    const j = toss(s1, 6.4, 13.5, 0.3), a = hash(s.popCell, s.popAt, 3) * TAU, d = ease(s1 / 1.3) * 0.42, spin = j.go * 9.5, flat = clamp(j.go / 1.32);
    l.visible = true; l.scale.setScalar(SIZE); l.position.set(at.x + Math.cos(a) * d, 0.02 + j.y, at.z + Math.sin(a) * d * 0.7); l.rotation.set(spin * (1 - flat) + 0.0, a, Math.sin(spin * 0.7) * (1 - flat) * 0.8);
  }

  private imp(sim: Sim, i: Imp, n: number, t: number, o: Frame) {
    const p = this.imps[n], h = this.hats[n]; if (!p) return;
    const q = impAt(sim.board, i, t), at = this.place(q.x, q.y, 0), dead = (t - i.diedAt) / HZ, hit = sim.clanks.filter(c => c.imp === i.id && c.t <= t).pop(), fl = hit ? clamp(1 - (t - hit.t) / 34) : 0;
    const idle = o.time * 1.7 + n, br = Math.sin(idle), yaw = -0.12 + hash(n, 2) * 0.24;
    // It keeps its one eye on you, blinks, and starts to shake when a full kettle comes close.
    const me = pose(sim.live, t), dx = me.x - q.x, dz = me.y - q.y, dread = o.mode === 'run' && sim.live.popAt > t ? clamp(2.4 - Math.hypot(dx, dz)) * clamp((t / LOOP - 0.35) * 2.5 + (t >= sim.live.primedAt ? 1 : 0)) : 0, blink = (o.time + hash(i.id, 5) * 4) % (2.6 + hash(i.id, 6) * 1.6) < 0.13, shut = fl > 0.45 || (blink && dread < 0.3), shiver = (hash(onTwos(o.time * HZ), i.id) - 0.5) * dread * 0.12;
    if (dead < 0) {
      p.root.visible = true; p.root.position.copy(at); p.root.rotation.set(0, yaw + shiver, Math.sin(fl * 26) * fl * 0.16 + shiver); p.root.scale.set(SIZE * (1 - br * 0.016 + fl * 0.05), SIZE * (1 + br * 0.032 - fl * 0.1), SIZE * (1 - br * 0.016 + fl * 0.05));
      for (const k of ['shut', 'lash']) p.get(k).visible = shut; const look = clamp(Math.atan2(dx, dz) - yaw, -0.75, 0.75); p.get('ball').rotation.set(clamp(0.16 + dz * 0.1, -0.2, 0.42), look * (Math.hypot(dx, dz) > 0.1 ? 1 : 0), 0); p.get('ball').scale.setScalar(1 + dread * 0.16); p.get('tap').visible = i.armor <= 1; if (i.armor <= 1) p.get('tap').rotation.y = br * 0.35; p.skin.emissiveIntensity = 0; this.blob(at.x, at.z, 0.56);
    }
    if (i.armor > 1 && h) {
      for (let k = 2; k <= 6; k++) { const m = h.root.getObjectByName(`num${k}`); if (m) m.visible = k === i.armor; }
      h.root.visible = true; h.root.scale.setScalar(SIZE);
      if (dead < 0) { h.root.position.set(at.x, 0.05 * SIZE + 0.325 * SIZE * (1 + br * 0.032) + Math.abs(Math.sin(fl * 9)) * fl * 0.16, at.z - 0.045); h.root.rotation.set(-0.27, yaw + Math.sin(fl * 30) * fl * 0.3, 0.05 + Math.sin(fl * 22) * fl * 0.2); }
      else { const j = toss(dead, 5.6, 12.5, 0.34), a = hash(i.id, 9) * TAU, d = ease(dead / 1.2) * 0.4, f = clamp(j.go / 1.4); h.root.position.set(at.x + Math.cos(a) * d, j.y + 0.02, at.z + Math.sin(a) * d); h.root.rotation.set(j.go * 7 * (1 - f), a, Math.sin(j.go * 8) * 0.5 * (1 - f)); }
    }
  }

  private tumble(m: THREE.InstancedMesh, x: number, y: number, z: number, sx: number, sy: number, sz: number, spin: number, seed: number, color: string) {
    if (m.count >= m.instanceMatrix.count) return; const o = this.tmp; o.position.set(x, y, z); o.rotation.set(spin * (0.6 + hash(seed, 1)), hash(seed, 2) * TAU + spin * 0.4, spin * (hash(seed, 3) - 0.5) * 2); o.scale.set(sx, sy, sz); o.updateMatrix(); m.setMatrixAt(m.count, o.matrix); m.setColorAt(m.count++, this.col.set(color));
  }

  /** A soft smudge of vapour that always faces you. */
  private wisp(x: number, y: number, z: number, r: number, a: number) { const b = this.mist, m = this.tmp; if (b.count >= b.instanceMatrix.count) return; m.position.set(x, y, z); m.quaternion.copy(this.camera.quaternion); m.scale.setScalar(r * 2); m.updateMatrix(); b.setMatrixAt(b.count, m.matrix); b.setColorAt(b.count++, this.col.setRGB(a, a * 0.92, a * 0.84)); }

  /** Everything that comes apart. */
  private wreck(sim: Sim, t: number) {
    const w = sim.board.w, at = new THREE.Vector3();
    for (const i of sim.imps) if (!i.king && i.diedAt <= t) {
      const s = (t - i.diedAt) / HZ, q = impAt(sim.board, i, i.diedAt); this.place(q.x, q.y, 0, at);
      for (let k = 0; k < 34; k++) {
        const a = hash(i.id, k) * TAU, v = 2 + hash(i.id, k, 1) * 3.6, j = toss(s, v, 12, 0.3), d = ease(s / (0.5 + hash(k, 2) * 0.5)) * (0.25 + hash(i.id, k, 3) * 1.0), r = 0.03 + hash(i.id, k, 4) ** 2 * 0.10, eye = k === 0;
        this.tumble(this.bits, at.x + Math.cos(a) * d, j.y + (eye ? 0.1 : r * 0.4), at.z + Math.sin(a) * d, eye ? 0.11 : r * 1.3, eye ? 0.11 : r * 0.45, eye ? 0.11 : r, j.go * 14, i.id * 40 + k, eye ? '#f2e6d0' : k % 5 === 0 ? '#e0a13a' : k % 7 === 0 ? '#2a2527' : k % 3 ? '#b0102f' : '#d62a4c');
      }
    }
    for (const [cell, gone] of sim.crateGone) if (gone <= t) {
      const s = (t - gone) / HZ; this.place(cell % w, Math.floor(cell / w), 0, at);
      for (let k = 0; k < 15; k++) { const a = (k / 15) * TAU + hash(cell, k), j = toss(s, 2 + hash(cell, k, 1) * 3, 12, 0.28), d = ease(s / 0.8) * (0.2 + hash(cell, k, 2) * 1.0); this.tumble(this.planks, at.x + Math.cos(a) * d, j.y + 0.03 + (k % 3) * 0.045, at.z + Math.sin(a) * d, 0.3 + hash(k, 3) * 0.42, 1, 0.8 + hash(k, 5), j.go * 9 * (1 - clamp(j.go / 1.1)), cell + k, k % 4 === 0 ? '#8d8a84' : k % 2 ? '#a9713a' : '#7d4b22'); }
      for (let k = 0; k < 60; k++) { const a = hash(cell, k, 7) * TAU, j = toss(s, 1.4 + hash(k, 8) * 3.4, 10, 0.12), d = ease(s / 0.9) * hash(cell, k, 9) * 1.5, r = 0.012 + hash(k, 4) * 0.02; this.tumble(this.bits, at.x + Math.cos(a) * d, j.y + 0.012, at.z + Math.sin(a) * d, r * 2, r * 0.7, r, j.go * 9, k, '#1c110a'); }
    }
    for (const b of sim.blasts) {
      const s = (t - b.t) / HZ; if (s < 0 || s > 1.1) continue; const [edge, mid] = heat(b.power); this.place(b.cell % w, Math.floor(b.cell / w), 0, at);
      for (let k = 0; k < 16 + b.power * 9; k++) {
        const a = hash(b.t, k, b.cell) * TAU, v = 3 + hash(k, b.t) * 4.5, life = 0.45 + hash(k, 3) * 0.6, u = s / life; if (u >= 1) continue; const d = ease(u) * (0.5 + hash(k, 6) * (0.8 + b.power * 0.55)), y = Math.max(0.02, 0.4 + v * s - 5.5 * s * s), r = 0.026 * (1 - u);
        this.tumble(this.sparks, at.x + Math.cos(a) * d, y, at.z + Math.sin(a) * d, r, r, r * 2.6, a + s * 6, k, k % 3 ? mid : edge); this.sparks.setColorAt(this.sparks.count - 1, this.col.multiplyScalar(3.2));
      }
    }
  }

  private steam(sim: Sim, t: number) {
    const w = sim.board.w, at = new THREE.Vector3(), core = new THREE.Vector3();
    for (const b of sim.blasts) {
      const a0 = t - b.t; if (a0 < 0 || a0 > 104) continue; const [edge, mid] = heat(b.power), reach = reachOf(b.power), R = (reach + 0.75) * clamp(0.35 + a0 / (reach * WAVE + 4), 0, 1);
      this.hot.set(mid); this.rim.set(edge); this.place(b.cell % w, Math.floor(b.cell / w), 0.5, core);
      // Flash, burn, then gutter out over about half a second.
      const burn = a0 < 5 ? 1.12 : 1.12 * (1 - smooth((a0 - 5) / (24 + b.power * 5)));
      b.cells.forEach((c, i) => {
        const d = b.dist[i], near = 1 - d / (reach + 1); this.place(c % w, Math.floor(c / w), 0, at);
        for (let k = 0; k < (d ? 6 : 9); k++) {
          const h1 = hash(c, k, b.t), h2 = hash(c, k + 19, b.t), h3 = hash(c, k + 37, b.t), a = a0 - d * WAVE - h3 * 3, L = 38 + h1 * 26 + near * 14; if (a <= 0 || a >= L) continue;
          const u = a / L, an = h1 * TAU, off = 0.08 + Math.sqrt(h2) * 0.36, big = h3 > 0.72, r = ((big ? 0.30 : 0.17) + near * 0.10 + h2 * 0.08) * backOut(a / 7) * (1 + u * 0.5) * (1 - smooth((u - 0.5) / 0.5) ** 1.5), up = (big ? 0.10 : 0.22) + h3 * 0.42 + near * 0.22;
          this.puffs.add(at.x + Math.cos(an) * off, up * ease(a / 9) + ease(u) * (0.35 + h2 * 0.7), at.z + Math.sin(an) * off, r, burn * (0.9 + h1 * 0.2), smooth((u - 0.30) / 0.70), Math.floor(h1 * 997) / 97 + onTwos(a, 5) * 0.006, this.hot, this.rim, core, R);
        }
      });
    }
  }

  private light(sim: Sim, t: number) {
    const w = sim.board.w, live = sim.blasts.filter(b => t >= b.t && t - b.t < 64).slice(-(LIGHTS - 1)), u = this.surface.uniforms;
    this.fires.forEach((f, i) => {
      const b = live[i]; let k = 0;
      if (b) { const a = t - b.t; k = (a < 3 ? a / 3 : Math.exp(-(a - 3) / 15)) * (0.9 + 0.1 * Math.sin(a * 2.1)); this.place(b.cell % w, Math.floor(b.cell / w), 1.05, f.position); f.color.set(heat(b.power)[1]).lerp(this.col.set(heat(b.power)[0]), clamp((t - b.t) / 26)); f.intensity = k * (1.0 + b.power * 0.5); }
      else if (i === LIGHTS - 1 && sim.live.popAt > t && sim.snuffedAt > t) { const q = pose(sim.live, t); this.place(q.x, q.y, 0.35, f.position); f.color.set('#ff6a26'); f.intensity = clamp((t / LOOP - 0.3) / 0.7) ** 2 * 1.5; }
      else f.intensity = 0;
      (u.at.value[i] as THREE.Vector4).set(f.position.x, f.position.y, f.position.z, f.intensity * 2.1); (u.tint.value[i] as THREE.Color).copy(f.color);
    });
  }

  /** How strong the live self would be if it stayed put. */
  static lift(sim: Sim, t: number, forecast: Forecast[]): number {
    const cell = sim.liveCell; let best = 0;
    forecast.forEach((f, n) => { const i = f.cells.indexOf(cell), s = sim.selves[n]; if (i >= 0 && s.primedAt === Infinity && f.at + f.dist[i] * WAVE + LINGER >= t) best = Math.max(best, f.power); });
    for (const b of sim.blasts) { const i = b.cells.indexOf(cell); if (i >= 0 && b.t + b.dist[i] * WAVE + LINGER >= t) best = Math.max(best, b.power); }
    return best + 1;
  }
}
