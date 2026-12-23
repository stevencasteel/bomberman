/** Shoots the match: a path traced picture of the trays, with everything that moves added live. */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { Film } from '../../kitchen/src/film.ts';
import { TAU, backOut, clamp, ease, hash, lerp, smooth, toss } from '../../kitchen/src/motion.ts';
import { LIGHTS, photographed } from '../../kitchen/src/plate.ts';
import { Puffs } from '../../kitchen/src/steam.ts';
import { Blaze } from './blaze.ts';
import { Kettle, Pot, type Mind } from './cast.ts';
import { Popcorn, type Litter } from './corn.ts';
import { Feast, type TreatKind } from './feast.ts';
import { Puddle } from './puddle.ts';
import { Pipe } from './rig.ts';
import { FUSE, HZ, W, floorAt, siteOf, type Body, type Bomb, type Sim } from './sim.ts';

type Shot = { at: number[]; to: number[]; fov: number; aspect: number; need: number; top: number; gamma: number; lamp: number[]; moon: number[]; cx: number; cy: number };
export type Frame = { time: number; dt: number; title: number; trauma: number; punch: number; flash: number; lit: number; focus: { x: number; y: number; k: number; zoom: number; /** Zoom in from where the photograph was taken, without moving: nothing behind anything gets seen. */ still?: boolean }; /** Move everybody, but don't take the picture. */ dry?: boolean };
const v3 = (a: number[], out = new THREE.Vector3()) => out.set(a[0], a[2], -a[1]);
/** The build carries models as base64 inside JSON (see vite.config.ts); the dev server just hands them over. */
const bytes = async (url: string): Promise<ArrayBuffer> => { if (!import.meta.env.PROD) return (await fetch(url)).arrayBuffer(); const s = atob(await (await fetch(`${url}.json`)).json() as string), b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return b.buffer; };
const onTwos = (t: number, n = 5) => Math.floor(t / n) * n;
const TEA = { hot: '#ffb347', rim: '#ff5a1c' }, BREW = { hot: '#ff8426', rim: '#a8300c' };

/** The kettle's bomb: a tea infuser with a fire in it. */
function infuser() {
  const g = new THREE.Group(), r = 0.27, steel = new THREE.MeshStandardMaterial({ color: '#d9dadd', metalness: 1, roughness: 0.24 }), glow = new THREE.MeshBasicMaterial({ color: '#000' }), ball = new THREE.Mesh(new THREE.SphereGeometry(r, 40, 28), steel), seam = new THREE.Mesh(new THREE.TorusGeometry(r * 1.01, 0.022, 10, 40).rotateX(Math.PI / 2), steel), latch = new THREE.Mesh(new RoundedBoxGeometry(0.10, 0.12, 0.06, 2, 0.02), steel); latch.position.z = r * 1.04;
  const holes = new THREE.InstancedMesh(new THREE.CircleGeometry(0.0125, 8), glow, 330), o = new THREE.Object3D(); let n = 0; for (let i = 0; i < 360 && n < 330; i++) { const y = 1 - 2 * (i + 0.5) / 360, a = i * 2.39996, q = Math.sqrt(1 - y * y); if (Math.abs(y) < 0.13) continue; o.position.set(Math.cos(a) * q, y, Math.sin(a) * q).multiplyScalar(r * 1.004); o.lookAt(o.position.clone().multiplyScalar(2)); o.updateMatrix(); holes.setMatrixAt(n++, o.matrix); } holes.count = n;
  for (let i = 0; i < 7; i++) { const t = new THREE.Mesh(new THREE.TorusGeometry(0.036, 0.011, 6, 14), steel), a = i / 6; t.position.set(0.02 + Math.sin(a * 2.6) * 0.20, r + 0.04 + Math.sin(a * Math.PI) * 0.11 - a * a * 0.16, a * 0.10); t.rotation.set(i % 2 ? Math.PI / 2 : 0, a * 1.4, a * 2.4); g.add(t); }
  g.add(ball, seam, latch, holes); for (const c of g.children) { c.castShadow = c !== holes; c.receiveShadow = c !== holes; c.position.y += r; } return { root: g, glow };
}
/** The coffee pot's: a foil pod that swells until it bursts. */
function pod() {
  const g = new THREE.Group(), foil = new THREE.MeshStandardMaterial({ color: '#8f1420', metalness: 1, roughness: 0.27 }), gold = new THREE.MeshStandardMaterial({ color: '#e9b25a', metalness: 1, roughness: 0.25 }), glow = new THREE.MeshBasicMaterial({ color: '#000' }), cup = new THREE.CylinderGeometry(0.29, 0.20, 0.36, 72, 5, true), p = cup.attributes.position; for (let i = 0; i < p.count; i++) { const a = Math.atan2(p.getX(i), p.getZ(i)), k = 1 + 0.07 * Math.cos(a * 12) * clamp((0.20 - p.getY(i)) / 0.1); p.setXYZ(i, p.getX(i) * k, p.getY(i), p.getZ(i) * k); } cup.computeVertexNormals();
  const body = new THREE.Mesh(cup, foil), lip = new THREE.Mesh(new THREE.TorusGeometry(0.325, 0.022, 10, 48).rotateX(Math.PI / 2), gold), top = new THREE.Mesh(new THREE.SphereGeometry(0.32, 40, 10, 0, TAU, 0, Math.PI / 2).scale(1, 0.24, 1), gold), ring = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.012, 8, 40).rotateX(Math.PI / 2), glow); body.position.y = 0.18; lip.position.y = top.position.y = 0.365; ring.position.y = 0.43; g.add(body, lip, top, ring); for (const c of g.children) c.castShadow = c.receiveShadow = c !== ring; return { root: g, glow, top };
}
type Prop = { root: THREE.Group; glow: THREE.MeshBasicMaterial; top?: THREE.Mesh };

export class Stage {
  readonly renderer: THREE.WebGLRenderer; readonly scene = new THREE.Scene(); readonly camera = new THREE.PerspectiveCamera(24, 1.6, 0.1, 200);
  private readonly film = new Film(); private readonly surface = photographed(); private shot!: Shot; private kettle!: Kettle; private pot!: Pot; private puddle!: Puddle;
  private readonly lamp = new THREE.SpotLight(new THREE.Color(1, 0.66, 0.38), 1, 0, 0.62, 0.8, 2); private readonly moon = new THREE.DirectionalLight('#7ea6ff', 1.2); private readonly fires = Array.from({ length: LIGHTS }, () => new THREE.PointLight('#ff8a3c', 0, 0, 1.7)); private readonly puffs = new Puffs();
  private readonly balls: Prop[] = Array.from({ length: 4 }, infuser); private readonly pods: Prop[] = Array.from({ length: 3 }, pod); private readonly lumps = new Map<number, THREE.Mesh>(); private corn!: Popcorn; readonly blaze = new Blaze(); private readonly goods = new Map<TreatKind, THREE.Object3D>(); private readonly treats = new Map<number, THREE.Object3D>(); private readonly twine = new Map<number, THREE.Mesh>(); private twineShape!: THREE.BufferGeometry; private twineSkin!: THREE.Material; private noses: { x: number; y: number }[] = []; private chasing = 0; private readonly litter: Litter;
  private readonly crumbs: THREE.InstancedMesh; private readonly sparks: THREE.InstancedMesh; private readonly blobs: THREE.InstancedMesh; private readonly mist: THREE.InstancedMesh; private readonly drops: THREE.InstancedMesh; private readonly burns: THREE.Mesh[] = [];
  private readonly streams: Pipe[]; private readonly reach = [0, 0];
  private readonly tmp = new THREE.Object3D(); private readonly col = new THREE.Color(); private readonly hot = new THREE.Color(); private readonly rim = new THREE.Color(); private w = 1; private h = 1; private readonly pan = new THREE.Vector3();

  constructor(canvas: HTMLCanvasElement) {
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, depth: false, powerPreference: 'high-performance' }); r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; r.toneMapping = THREE.NoToneMapping; this.scene.background = new THREE.Color('#000'); this.scene.environmentIntensity = 1.7;
    const L = this.lamp; L.castShadow = true; L.shadow.mapSize.set(2048, 2048); L.shadow.radius = 5; L.shadow.bias = -0.0004; L.shadow.normalBias = 0.02;
    const inst = (g: THREE.BufferGeometry, m: THREE.Material, n: number, shadow = true) => { const i = new THREE.InstancedMesh(g, m, n); i.count = 0; i.frustumCulled = false; i.castShadow = i.receiveShadow = shadow; this.scene.add(i); return i; };
    this.crumbs = inst(new RoundedBoxGeometry(1.6, 1.6, 1.6, 1, 0.4), new THREE.MeshStandardMaterial({ color: '#f6f1e6', roughness: 0.55 }), 700); this.sparks = inst(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: '#fff' }), 400, false); this.drops = inst(new THREE.SphereGeometry(1, 10, 8), new THREE.MeshPhysicalMaterial({ color: '#fff', roughness: 0.05, clearcoat: 1 }), 120, false);
    const dot = (stops: [number, string][]) => { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d')!, g = x.createRadialGradient(32, 32, 0, 32, 32, 32); for (const [k, s] of stops) g.addColorStop(k, s); x.fillStyle = g; x.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); };
    this.blobs = inst(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: dot([[0, 'rgba(8,3,3,.8)'], [0.45, 'rgba(8,3,3,.42)'], [1, 'rgba(8,3,3,0)']]), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }), 420, false); this.blobs.renderOrder = 3;
    this.mist = inst(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: dot(Array.from({ length: 9 }, (_, i) => [i / 8, `rgba(255,255,255,${(1 - i / 8) ** 2})`])), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }), 160, false); this.mist.renderOrder = 5;
    this.streams = [new THREE.MeshPhysicalMaterial({ color: '#bfe2f5', roughness: 0.04, transparent: true, opacity: 0.62, clearcoat: 1 }), new THREE.MeshPhysicalMaterial({ color: '#2a0f05', roughness: 0.05, clearcoat: 1 })].map(m => { const p = new Pipe(14, 10, m); p.mesh.renderOrder = 4; this.scene.add(p.mesh); return p; });
    this.litter = { blob: (x, y, z, r) => this.blob(x, y, z, r), crumb: (x, y, z, r, spin, seed, c) => this.bit(this.crumbs, x, y, z, r, r * 0.8, r * 1.1, spin, seed, c), spark: (x, y, z, r, spin, seed, k) => this.bit(this.sparks, x, y, z, r, r, r * 2.4, spin, seed, '#ffb347', k), star: (x, y, z, r, turn) => this.star(x, y, z, r, turn), glow: (x, y, z, r, a) => this.wisp(x, y, z, r, a) };
    this.scene.add(this.blaze.root, L, L.target, this.moon, ...this.fires, this.puffs.mesh, ...this.balls.map(b => b.root), ...this.pods.map(b => b.root));
  }

  async load(base: string, progress: (k: number) => void) {
    const gltf = new GLTFLoader().register(p => { (p as unknown as { textureLoader: THREE.Loader }).textureLoader = new THREE.TextureLoader(); return { name: 'plain image tags' }; }), tex = new THREE.TextureLoader(); let done = 0; const tick = <A>(p: Promise<A>) => p.then(a => { progress(++done / 9); return a; });
    const model = async (n: string) => (await gltf.parseAsync(await tick(bytes(`${base}${n}.glb`)), '')).scene, picture = async (n: string, colour: boolean) => { const t = await tick(tex.loadAsync(`${base}${n}.webp`)); t.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; return t; };
    const [shot, photo, paint, scorch, set, hero, rival, supper, sky] = await Promise.all([tick(fetch(`${base}set.json`).then(r => r.json() as Promise<Shot>)), picture('set', false), picture('set-paint', true), picture('scorch', true), model('set'), model('hero'), model('rival'), model('supper'), tick(bytes(`${base}sky.hdr`))]); this.shot = shot;
    const d = new HDRLoader().parse(sky) as { data: Uint16Array<ArrayBuffer>; width: number; height: number }, env = new THREE.DataTexture(d.data, d.width, d.height, THREE.RGBAFormat, THREE.HalfFloatType, THREE.EquirectangularReflectionMapping, undefined, undefined, THREE.LinearFilter, THREE.LinearFilter); env.flipY = true; env.needsUpdate = true; const pm = new THREE.PMREMGenerator(this.renderer); this.scene.environment = pm.fromEquirectangular(env).texture; pm.dispose();
    const u = this.surface.uniforms; u.photo.value = photo; u.paint.value = paint; u.top.value = shot.top; u.gamma.value = shot.gamma; const eye = new THREE.PerspectiveCamera(shot.fov, shot.aspect, 0.1, 100); v3(shot.at, eye.position); eye.lookAt(v3(shot.to)); eye.updateMatrixWorld(); u.view.value.multiplyMatrices(eye.projectionMatrix, eye.matrixWorldInverse);
    const shade = new THREE.ShadowMaterial({ color: '#0b0404', opacity: 0.62, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }), table = new THREE.Mesh(new THREE.PlaneGeometry(80, 60).rotateX(-Math.PI / 2), this.surface); table.position.y = -0.045; this.scene.add(table);
    set.traverse(o => { if (o instanceof THREE.Mesh) { const a = new THREE.Mesh(o.geometry, this.surface), b = new THREE.Mesh(o.geometry, shade); b.receiveShadow = true; b.renderOrder = 1; o.updateWorldMatrix(true, false); for (const m of [a, b]) { m.applyMatrix4(o.matrixWorld); this.scene.add(m); } } });
    v3(shot.lamp, this.lamp.position); const far = this.lamp.position.length(); this.lamp.intensity = far * far * 3.3; this.lamp.shadow.camera.near = far * 0.5; this.lamp.shadow.camera.far = far * 1.6; v3(shot.moon, this.moon.position).multiplyScalar(20);
    this.puddle = new Puddle(shot.cx, shot.cy, this.surface); for (const m of [this.puffs.material, this.puddle.material]) { (m.uniforms.lamp.value as THREE.Vector3).copy(this.lamp.position); v3(shot.moon, m.uniforms.moon.value); } this.scene.add(this.puddle.mesh);
    this.kettle = new Kettle(hero); this.pot = new Pot(rival); this.scene.add(this.kettle.root, this.pot.root);
    // The bowl, and one of each treat to copy. They all share a skin.
    this.corn = new Popcorn(shot.cx, shot.cy); this.scene.add(this.corn.root); supper.traverse(o => { if (o instanceof THREE.Mesh) { o.castShadow = o.receiveShadow = true; } }); for (const [n, k] of [['jug', 'tank'], ['boots', 'boots'], ['ball', 'ball'], ['butter', 'butter']] as const) { const o = supper.getObjectByName(n)!; o.position.set(0, 0, 0); this.goods.set(k, o); } const bowl = supper.getObjectByName('bowl')!; bowl.position.set(0, 0, 0); this.corn.bowl.add(bowl);
    // Baker's twine, for lumps with a present in them: twice round and tied in a bow.
    const cord = (at: number[][], loop: boolean) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(at.map(a => new THREE.Vector3(...a as [number, number, number])), loop, 'catmullrom', loop ? 0.12 : 0.5), 40, 0.021, 7, loop), a = 0.348, b = 0.258; this.twineShape = mergeGeometries([cord([[-a, b, 0], [0, b, 0], [a, b, 0], [a, 0, 0], [a, -b, 0], [0, -b, 0], [-a, -b, 0], [-a, 0, 0]], true), cord([[0, b, -a], [0, b, 0], [0, b, a], [0, 0, a], [0, -b, a], [0, -b, 0], [0, -b, -a], [0, 0, -a]], true), ...[-1, 1].flatMap(k => [cord([[0, b + 0.01, 0], [k * 0.10, b + 0.13, 0.04], [k * 0.21, b + 0.12, 0.07], [k * 0.19, b + 0.04, 0.08], [0, b + 0.015, 0]], false), cord([[0, b + 0.02, 0], [k * 0.09, b + 0.03, 0.10], [k * 0.13, b + 0.012, 0.22]], false)]), new THREE.SphereGeometry(0.042, 12, 8).translate(0, b + 0.03, 0)]); this.twineSkin = new THREE.MeshStandardMaterial({ color: '#c81f12', roughness: 0.6 });
    // Sugar, a little different every time you look at a new lump.
    const grain = document.createElement('canvas'); grain.width = grain.height = 256; const x = grain.getContext('2d')!, px = x.createImageData(256, 256); for (let i = 0; i < 65536; i++) { const k = 90 + hash(i, 3) * 165; px.data.set([k, k, k, 255], i * 4); } x.putImageData(px, 0, 0); const bump = new THREE.CanvasTexture(grain); bump.wrapS = bump.wrapT = THREE.RepeatWrapping; this.sugarSkin = new THREE.MeshPhysicalMaterial({ color: '#efe9da', roughness: 0.7, bumpMap: bump, bumpScale: 1.6, envMapIntensity: 0.55 });
    for (let i = 0; i < 14; i++) { const g = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), uv = g.attributes.uv, c = i % 6, cx = c % 3, cy = Math.floor(c / 3); for (let k = 0; k < 4; k++) uv.setXY(k, (cx + 0.02 + uv.getX(k) * 0.96) / 3, 1 - (cy + 1 - 0.02 - uv.getY(k) * 0.96) / 3); const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor, uniforms: { map: { value: scorch }, k: { value: 0 } }, vertexShader: 'varying vec2 q; void main(){ q = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }', fragmentShader: 'uniform sampler2D map; uniform float k; varying vec2 q; void main(){ vec3 c = min(texture2D(map,q).rgb*1.06, 1.); gl_FragColor = vec4(mix(vec3(1.), c, k), 1.); }' }), o = new THREE.Mesh(g, m); o.visible = false; o.renderOrder = 1.5; this.scene.add(o); this.burns.push(o); }
  }
  private sugarSkin!: THREE.Material;

  resize(w: number, h: number, dpr: number) { this.w = w; this.h = h; this.renderer.setPixelRatio(dpr); this.renderer.setSize(w, h, false); this.film.setSize(w, h, dpr); this.camera.aspect = w / h; }
  /** How close the fire is to catching the kettle, 0 to 1, for the band and the rumble. */
  get near() { return this.chasing; }
  place(x: number, y: number, up = 0, out = new THREE.Vector3()) { return out.set(x - this.shot.cx, floorAt(x, y) + up, y - this.shot.cy); }

  private frame(sim: Sim, o: Frame) {
    const s = this.shot, a = this.w / this.h, to = v3(s.to), from = v3(s.at).sub(to).normalize(), dist = Math.max(s.need, 12.3 / a) / 2 / Math.tan(THREE.MathUtils.degToRad(12)) * (1 - o.punch * 0.55), q = o.trauma ** 2 * 0.20, who = sim instanceof Feast && !sim.guest ? sim.kettle : sim.pot, mid = this.place(lerp(sim.kettle.x, who.x, 0.35), lerp(sim.kettle.y, who.y, 0.35)).multiplyScalar(0.05); mid.y = 0; this.pan.lerp(mid, 1 - Math.exp(-o.dt * 2)); to.add(this.pan);
    const F = o.focus, base = to.clone(); if (F.k > 0) { const at = this.place(F.x, F.y, 0.35); if (F.k < 0.2) { at.x *= 0.25; at.z = lerp(at.z, 0, 0.7); at.y *= 0.4; } at.z += 1.05 * F.zoom / 0.5; to.lerp(at, F.k); } this.camera.fov = F.still ? 24 * lerp(1, F.zoom, F.k) : 24; if (F.still) this.camera.position.copy(from).multiplyScalar(dist).add(base); else this.camera.position.copy(from).multiplyScalar(dist * lerp(1, F.zoom, F.k)).add(to); to.x += q * Math.sin(o.time * 87); to.z += q * Math.cos(o.time * 72); this.camera.up.set(Math.sin(o.time * 63) * o.trauma ** 2 * 0.02, 1, 0); this.camera.lookAt(to); this.camera.updateProjectionMatrix(); this.camera.updateMatrixWorld();
  }

  draw(sim: Sim, o: Frame) {
    const feast = sim instanceof Feast ? sim : null; this.frame(sim, o); this.noses = sim.heads(); for (const i of [this.crumbs, this.sparks, this.blobs, this.mist, this.drops]) i.count = 0; this.puffs.begin();
    if (feast) { this.blaze.draw(feast, this.noses, o.dt, o.time, this.puffs, this.litter, this.shot.cx, this.shot.cy); this.chasing = this.blaze.near; } else { this.blaze.root.visible = false; this.chasing = 0; }
    this.actor(this.kettle, sim, sim.kettle, 0, o); this.pot.root.visible = !feast || feast.guest; if (this.pot.root.visible) this.actor(this.pot, sim, sim.pot, 1, o); else this.streams[1].mesh.visible = false; this.bombs(sim, o); this.corn.root.visible = !!feast; if (feast) this.corn.begin(); this.sugar(sim); if (feast) { this.finds(feast, o); this.corn.draw(feast, o.dt, o.time, this.chasing, this.pot.tip(this.mouth), this.litter); } this.steam(sim); this.scorch(sim); this.light(sim, o); this.puddle.draw(sim, o.time, o.dt);
    this.puffs.end(this.camera); for (const i of [this.crumbs, this.sparks, this.blobs, this.mist, this.drops]) { i.instanceMatrix.needsUpdate = true; if (i.instanceColor) i.instanceColor.needsUpdate = true; }
    const f = this.film.grade.uniforms; f.time.value = o.time; f.lit.value = o.lit; f.flash.value = o.flash; if (!o.dry) this.film.render(this.renderer, this.scene, this.camera);
  }

  private readonly mouth = new THREE.Vector3();

  private blob(x: number, y: number, z: number, r: number) { const m = this.tmp; if (r < 0.01 || this.blobs.count >= this.blobs.instanceMatrix.count) return; m.position.set(x, y + 0.02, z); m.rotation.set(0, 0, 0); m.scale.set(r * 2, 1, r * 2); m.updateMatrix(); this.blobs.setMatrixAt(this.blobs.count++, m.matrix); }
  private wisp(x: number, y: number, z: number, r: number, a: number) { const b = this.mist, m = this.tmp; if (b.count >= b.instanceMatrix.count) return; m.position.set(x, y, z); m.quaternion.copy(this.camera.quaternion); m.scale.setScalar(r * 2); m.updateMatrix(); b.setMatrixAt(b.count, m.matrix); b.setColorAt(b.count++, this.col.setRGB(a, a * 0.92, a * 0.84)); }
  private bit(i: THREE.InstancedMesh, x: number, y: number, z: number, sx: number, sy: number, sz: number, spin: number, seed: number, c: THREE.ColorRepresentation, k = 1) { if (i.count >= i.instanceMatrix.count) return; const o = this.tmp; o.position.set(x, y, z); o.rotation.set(spin * (0.6 + hash(seed, 1)), hash(seed, 2) * TAU + spin * 0.4, spin * (hash(seed, 3) - 0.5) * 2); o.scale.set(sx, sy, sz); o.updateMatrix(); i.setMatrixAt(i.count, o.matrix); i.setColorAt(i.count++, this.col.set(c).multiplyScalar(k)); }

  /** How worried should this one look? Something lit nearby, or a live line underfoot. */
  private danger(sim: Sim, b: Body) { if (sim.safe(b) || sim.over) return 0; for (const o of sim.bombs) { const d = Math.hypot(o.x - b.x, o.y - b.y); if (d < 1.8 && Math.abs(floorAt(o.x, o.y) - floorAt(b.x, b.y)) < 0.5 && (o.due - sim.t < 1.5 * HZ || (o.who !== b.who && d < 1.4))) return 1; } for (const f of this.noses) if (Math.hypot(f.x - b.x, f.y - b.y) < 2.2) return 1; const enemy = sim.other(b); return enemy.blowsAt < Infinity && Math.hypot(enemy.x - b.x, enemy.y - b.y) < 6 && sim.wet[siteOf(b.x, b.y)] > 0.2 ? 1 : 0; }

  private actor(a: Kettle | Pot, sim: Sim, b: Body, n: number, o: Frame) {
    this.place(b.x, b.y, 0, a.root.position); const y0 = a.root.position.y, you = sim.other(b); let tx = you.x, ty = you.y; if (sim instanceof Feast && n === 0 && !sim.guest) { tx = b.x + Math.sin(b.face) * 3; ty = b.y + Math.cos(b.face) * 3 + 0.5; } const near = sim.bombs.filter(q => Math.hypot(q.x - b.x, q.y - b.y) < 2).sort((p, q) => p.due - q.due)[0]; if (near) { tx = near.x; ty = near.y; } if (o.title > 0.5 && Math.sin(o.time * 0.9 + n * 0.4) > -0.2) { tx = b.x; ty = b.y + 3; }
    const yaw = a.facing, dx = tx - b.x, dy = ty - b.y, d = Math.hypot(dx, dy) || 1, rel = Math.atan2(dx, dy) - yaw, m: Mind = { dt: o.dt, time: o.time + n * 0.37, danger: this.danger(sim, b), lookX: Math.sin(rel), lookY: near ? -0.3 : clamp(-dy / d * 0.4 + (floorAt(tx, ty) - floorAt(b.x, b.y)) * 0.4, -0.5, 0.5), title: o.title > 0.5 };
    a.pose(sim, b, m); a.root.updateMatrixWorld(true); this.blob(a.root.position.x, y0, a.root.position.z, 0.52 * (1 - clamp((a.root.position.y - y0) * 0.5)));
    const x = a.root.position.x, z = a.root.position.z, since = (sim.t - b.hitAt) / HZ;
    // Dust off a landing, soot off a bang, and a breath of steam from whoever has one.
    if (b.hitAt > 0 && since < 2.6) for (let k = 0; k < 10; k++) { const s = since - 0.2 - k * 0.12; if (s < 0 || s > 1.3) continue; const e = Math.sin(k * 2.4); this.wisp(x + e * 0.35, a.root.position.y + 0.8 + s * 0.9, z + Math.cos(k * 2.4) * 0.25, 0.14 + s * 0.3, (1 - s / 1.3) * 0.22); }
    const tip = a.tip(new THREE.Vector3()), blow = (sim.t - b.whistleAt) / HZ; if (!sim.down(b)) for (let k = 0; k < 6; k++) { const hard = n === 0 && blow < 0.5, u = ((o.time * (hard ? 3.4 : 0.6) + k / 6 + n * 0.13) % 1 + 1) % 1; this.wisp(tip.x + (hard ? Math.sin(k * 5) * u * 0.25 : Math.sin(o.time + k) * 0.05), tip.y + u * (hard ? 1.5 : 0.7), tip.z, (0.05 + u * 0.22) * (hard ? 1.7 : 1), smooth(u * 5) * (1 - u) * (hard ? 0.55 : 0.20)); }
    // The stream: an arc from the lip to wherever it lands.
    const s = this.streams[n]; this.reach[n] = clamp(this.reach[n] + (b.pouring ? o.dt * 9 : -o.dt * 12)); s.mesh.visible = this.reach[n] > 0.02 && !sim.down(b);
    if (s.mesh.visible) { const p = sim.spout(b), to = this.place(p.x, p.y, 0.02), P = Array.from({ length: 14 }, (_, i) => { const t = i / 13 * this.reach[n], q = tip.clone().lerp(to, t); q.y = tip.y + (to.y - tip.y) * t * t + 0.10 * Math.sin(t * Math.PI); q.x += Math.sin(t * 14 - o.time * 30) * 0.008; return q; }); s.set(P, i => (0.050 + 0.024 * Math.sin(i * 1.7 - o.time * 34) * i / 13) * (n ? 0.8 : 1), (_, u) => u.set(0, 0, 1)); if (this.reach[n] > 0.9) for (let k = 0; k < 9; k++) { const u = (o.time * 3 + k / 9) % 1, an = k * 2.4 + Math.floor(o.time * 3 + k / 9); this.bit(this.drops, to.x + Math.cos(an) * u * 0.28, to.y + Math.sin(u * Math.PI) * 0.20, to.z + Math.sin(an) * u * 0.28, 0.020 * (1 - u * 0.7), 0.020 * (1 - u * 0.7), 0.020 * (1 - u * 0.7), 0, k, n ? '#7a3a16' : '#bfe2f5'); } }
    if (sim.t - b.splashAt < 16) { const u = (sim.t - b.splashAt) / 16, c = sim.brew[Math.max(0, siteOf(b.x, b.y))] === 2; for (let k = 0; k < 7; k++) { const an = k * 0.9 + b.splashAt; this.bit(this.drops, x + Math.cos(an) * (0.2 + u * 0.35), y0 + Math.sin(u * Math.PI) * 0.22, z + Math.sin(an) * (0.2 + u * 0.35), 0.024 * (1 - u * 0.8), 0.024 * (1 - u * 0.8), 0.024 * (1 - u * 0.8), 0, k, c ? '#7a3a16' : '#bfe2f5'); } }
  }

  private bombs(sim: Sim, o: Frame) {
    for (const p of [...this.balls, ...this.pods]) p.root.visible = false; let i = 0, j = 0;
    for (const b of sim.bombs) {
      const p: Prop | undefined = b.who === 'kettle' ? this.balls[i++] : this.pods[j++]; if (!p) continue; const age = (sim.t - b.at) / HZ, left = Math.max(0, b.due - sim.t) / HZ, idle = b.due === Infinity, press = idle ? 0.30 : clamp(1 - left / (FUSE / HZ)), beat = Math.sin(idle ? age * 3.6 : age * age * 2.1 + age * 7) * 0.5 + 0.5, last = clamp(1 - left / 0.6), shake = idle ? 0 : press, fall = toss(age + 0.28, 1.5, 11, 0.3); p.root.visible = true; this.place(b.x, b.y, fall.y * 0.9, p.root.position);
      const pop = backOut(age / 0.22), swell = 1 + beat * 0.05 * (0.3 + press) + last * 0.34, sq = 1 + (hash(onTwos(sim.t, 3), b.id) - 0.5) * 0.10 * shake; p.root.scale.set(swell * pop * (2 - sq), swell * pop * sq, swell * pop * (2 - sq)); p.root.rotation.set((hash(onTwos(sim.t, 3), 1) - 0.5) * 0.18 * shake, b.id * 1.3, (hash(onTwos(sim.t, 3), 2) - 0.5) * 0.18 * shake); p.glow.color.set('#ff5a14').multiplyScalar(0.10 + (press * 1.0 + beat * press * 1.4 + last * 2) * 1.6); if (p.top) p.top.scale.y = 1 + press * 1.5 + beat * 0.3;
      const at = p.root.position; this.blob(at.x, floorAt(b.x, b.y), at.z, 0.42); for (let k = 0; k < 4; k++) { const u = (o.time * (0.7 + press) + k / 4) % 1; this.wisp(at.x + Math.sin(k * 3 + o.time) * 0.06, at.y + 0.5 + u * 0.7, at.z, 0.06 + u * 0.2, smooth(u * 5) * (1 - u) * (0.14 + press * 0.35)); }
      for (let k = 0; k < 5; k++) { const u = (age * 2.3 + k / 5) % 1, a = hash(b.id, k, Math.floor(age * 2.3 + k / 5)) * TAU; this.bit(this.sparks, at.x + Math.cos(a) * u * 0.32, at.y + 0.56 + u * 0.4 - u * u * 0.5, at.z + Math.sin(a) * u * 0.32, 0.014 * (1 - u), 0.014 * (1 - u), 0.04 * (1 - u), a, k, '#ffb050', 3); }
    }
  }

  private fresh: Sim | null = null;
  private lumpAt(cell: number) { let l = this.lumps.get(cell); if (!l) { l = new THREE.Mesh(LUMP, this.sugarSkin); l.castShadow = l.receiveShadow = true; l.rotation.y = (hash(cell, 4) - 0.5) * 0.5; this.scene.add(l); this.lumps.set(cell, l); } return l; }
  private sugar(sim: Sim) {
    const feast = sim instanceof Feast ? sim : null; if (sim !== this.fresh) { this.fresh = sim; for (const m of [...this.lumps.values(), ...this.twine.values()]) m.visible = false; }
    for (const [cell, gone] of sim.sugar) {
      const cx = cell % W, cy = Math.floor(cell / W), l = this.lumpAt(cell);  l.visible = gone === Infinity; const at = this.place(cx, cy, 0.25), has = feast?.holds(cell), prize = !!has && (!!has.treat || has.gold > 0); let tie = this.twine.get(cell); if (prize && !tie) { tie = new THREE.Mesh(this.twineShape, this.twineSkin); tie.castShadow = true; this.scene.add(tie); this.twine.set(cell, tie); } if (tie) tie.visible = l.visible && prize;
      if (l.visible) {
        // Ones with a present in them give a little jump every so often, to say so. New ones land with a bump.
        const u = prize ? ((sim.t / HZ + hash(cell) * 3.4) % 3.4) / 0.42 : 9, up = u < 1 ? 4 * u * (1 - u) * 0.11 : 0, came = (sim.t - (feast?.landed.get(cell) ?? 0)) / HZ, sq = came < 0.5 && feast?.landed.get(cell) ? 1 - 0.34 * Math.exp(-came * 9) * Math.cos(came * 34) : u < 1 ? 1.04 : u < 1.25 ? 0.93 : 1; l.position.set(at.x, at.y + up - 0.25 * (1 - sq), at.z); l.scale.set(2 - sq, sq, 2 - sq); if (tie) { tie.position.copy(l.position); tie.rotation.y = l.rotation.y; tie.scale.copy(l.scale); } if (has) this.corn.stud(at.x, l.position.y, at.z, l.rotation.y, cell); this.blob(at.x, at.y - 0.25, at.z, 0.60); continue;
      }
      const s = (sim.t - gone) / HZ; for (let k = 0; k < 34 && (!feast || s < 3); k++) { const a = hash(cell, k) * TAU, big = k < 9, j = toss(s, 1.6 + hash(cell, k, 1) * 3.4, 12, 0.3), d = ease(s / 0.7) * (0.12 + hash(cell, k, 2) * (big ? 0.5 : 0.85)), r = (big ? 0.085 + hash(k, 5) * 0.06 : 0.014 + hash(k, 4) * 0.03) * (feast ? 0.75 * clamp((3 - s) / 1.2) : 1); if (r <= 0.001) continue; const x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d, f = floorAt(cx, cy); this.bit(this.crumbs, x - this.shot.cx, f + j.y + r * 0.7, y - this.shot.cy, r, r * 0.85, r * 1.1, j.go * 11, cell + k, '#f6f1e6'); }
    }
    // New ones on their way down, over a shadow that says where.
    if (feast) for (const q of feast.falling) { const left = (q.at - sim.t) / HZ; if (left < 0 || left > 0.7) continue; const l = this.lumpAt(q.cell), at = this.place(q.cell % W, Math.floor(q.cell / W), 0.25); l.visible = true; l.position.set(at.x, at.y + 2.4 * left + 13 * left * left, at.z); l.scale.set(0.94, 1.12, 0.94); this.blob(at.x, at.y - 0.25, at.z, 0.62 * clamp(1 - left / 0.7, 0.15)); }
  }

  /** What was in the lumps, sitting there looking desirable. */
  private finds(f: Feast, o: Frame) {
    for (const [id, m] of this.treats) if (!f.treats.some(t => t.id === id)) { this.scene.remove(m); this.treats.delete(id); }
    for (const t of f.treats) {
      let m = this.treats.get(t.id); if (!m) { m = this.goods.get(t.kind)!.clone(); this.treats.set(t.id, m); this.scene.add(m); } const s = (f.t - t.at) / HZ, got = (f.t - t.taken) / HZ, k = f.kettle, bob = Math.abs(Math.sin(s * 3.1)), out = toss(s, 4.2, 14, 0.35), land = s < 0.55 ? s * 4 : 0; this.place(t.x, t.y, 0, m.position); const h = m.position.y; let big = 1.38 * backOut(s / 0.25);
      if (got > 0) { const u = clamp(got / 0.34); m.position.lerp(this.place(k.x, k.y, 0.9, this.mouth), u * u); m.position.y += Math.sin(u * Math.PI) * 0.8; big *= 1 - u * u * 0.9; m.visible = u < 1; } else { m.visible = true; m.position.y += out.y + (s > 0.9 ? bob * 0.13 : 0) + 0.02; this.blob(m.position.x, h, m.position.z, 0.34 * (1 - bob * 0.25)); }
      const sq = s > 0.9 && got <= 0 ? 0.92 + bob * 0.14 : 1; m.scale.set(big / Math.sqrt(sq), big * sq, big / Math.sqrt(sq)); m.rotation.set(-0.30, Math.sin(s * 1.5) * 0.55 + land * Math.PI + (got > 0 ? got * 18 : 0) - (t.kind === 'boots' ? 0.4 : 0), 0);
      // A glint, every now and then, and a few motes always.
      const g = (s * 0.7 + t.id * 0.3) % 1; if (g < 0.22 && got <= 0) this.star(m.position.x + 0.13, m.position.y + 0.40, m.position.z + 0.22, 0.34 * Math.sin(g / 0.22 * Math.PI), s * 1.2); for (let i = 0; i < 5; i++) { const u = (o.time * 0.55 + i / 5) % 1, a = i * 2.4 + t.id; this.wisp(m.position.x + Math.cos(a) * 0.34, h + 0.1 + u * 0.7, m.position.z + Math.sin(a) * 0.28, 0.045, Math.sin(u * Math.PI) * 1.1); }
    }
  }
  /** Four thin points of light, facing you. */
  private star(x: number, y: number, z: number, r: number, turn: number) { const i = this.sparks, m = this.tmp; for (const a of [0, Math.PI / 2]) { if (i.count >= i.instanceMatrix.count) return; m.position.set(x, y, z); m.quaternion.copy(this.camera.quaternion); m.rotateZ(turn + a); m.scale.set(r, r * 0.09, r * 0.02); m.updateMatrix(); i.setMatrixAt(i.count, m.matrix); i.setColorAt(i.count++, this.col.setRGB(3.4, 3.0, 2.2)); } }

  private steam(sim: Sim) {
    const at = new THREE.Vector3(), core = new THREE.Vector3(), feast = sim instanceof Feast;
    for (const p of sim.puffs) {
      const age = sim.t - p.at, h1 = hash(p.x * 7.3, p.y * 3.1, p.at), h2 = hash(p.y * 9.7, p.x, p.at), h3 = hash(p.x, p.y * 5.3, p.at), L = (30 + p.big * 34 + h1 * 22) * (feast && p.big < 0.6 ? 0.8 : 1); if (age < 0 || age >= L) continue; const c = p.coffee ? BREW : TEA; this.hot.set(c.hot); this.rim.set(c.rim); this.place(p.x, p.y, 0, at); core.copy(at); core.y += 0.3;
      const u = age / L, puff = h3 > 0.7, r = ((puff ? 0.24 : 0.15) + h2 * 0.07) * (feast && p.big < 0.6 ? 0.72 : 1) * (0.55 + p.big * 0.75) * backOut(age / 7) * (1 + u * 0.55) * (1 - smooth((u - 0.5) / 0.5) ** 1.5), burn = 1.15 * (1 - smooth((age - 4) / (12 + p.big * 20))), a = h1 * TAU, off = 0.06 + ease(age / 12) * h2 * 0.18;
      this.puffs.add(at.x + Math.cos(a) * off, at.y + 0.08 + (0.10 + h3 * 0.55 * p.big) * ease(age / 9) + ease(u) * (0.30 + h2 * 0.7) * (0.4 + p.big * 0.6), at.z + Math.sin(a) * off, r, burn * (0.92 + h1 * 0.16), smooth((u - 0.3) / 0.7), Math.floor(h1 * 997) / 97 + onTwos(age) * 0.006, this.hot, this.rim, core, 1.1);
      if (age < 34 && h2 > 0.45) { const s = age / 34; for (let k = 0; k < 2; k++) { const b = hash(p.x * 3, p.y, k) * TAU; this.bit(this.sparks, at.x + Math.cos(b) * s * (0.4 + h3), at.y + 0.2 + s * (1.6 + h1) - s * s * 2, at.z + Math.sin(b) * s * (0.4 + h3), 0.022 * (1 - s), 0.022 * (1 - s), 0.07 * (1 - s), b + age * 0.1, k, k ? '#ffb347' : '#ff7a2a', 3.2); } }
    }
  }

  private readonly marks: { x: number; y: number; t: number; big: number; turn: number }[] = []; private marked = 0; private last: Sim | null = null;
  private scorch(sim: Sim) {
    if (sim !== this.last) { this.last = sim; this.marks.length = 0; this.marked = 0; } for (const e of sim.events) if (e.t > this.marked && e.kind === 'bang') { if (!(e.y > 2.2 && e.y < 4.9 && floorAt(e.x, e.y) > 0.02 && floorAt(e.x, e.y) < HIGHISH)) this.marks.push({ x: e.x, y: e.y, t: e.t, big: 2.1 + hash(e.t) * 0.5, turn: hash(e.t, 2) * TAU }); } this.marked = sim.t; if (this.marks.length > this.burns.length) this.marks.shift();
    this.burns.forEach((b, i) => { const m = this.marks[i]; b.visible = !!m; if (!m) return; this.place(m.x, m.y, 0.008, b.position); b.rotation.y = m.turn; b.scale.setScalar(m.big); (b.material as THREE.ShaderMaterial).uniforms.k.value = clamp((sim.t - m.t) / 6) * lerp(0.9, 0.5, clamp((sim.t - m.t) / (20 * HZ))); });
  }

  private light(sim: Sim, o: Frame) {
    const feast = sim instanceof Feast, u = this.surface.uniforms, list: { x: number; y: number; up: number; k: number; c: string }[] = [];
    for (const e of sim.events) if (e.kind === 'bang' && sim.t - e.t < 60) { const a = sim.t - e.t; list.push({ x: e.x, y: e.y, up: 0.9, k: (a < 3 ? a / 3 : Math.exp(-(a - 3) / 13)) * 2.1, c: '#ffa040' }); } for (const f of this.noses) list.push({ x: f.x, y: f.y, up: 0.5, k: feast ? 0.45 : 1.0 + Math.sin(o.time * 60) * 0.2, c: '#ff8a30' }); if (this.blaze.size > 0.1) { const f = list.find(l => l.c === '#ff8a30' && Math.hypot(l.x - this.blaze.x, l.y - this.blaze.y) < 0.8), k = 0.72 * this.blaze.size + Math.sin(o.time * 47) * 0.07; if (f) Object.assign(f, { x: this.blaze.x, y: this.blaze.y, up: 0.75, k }); else list.push({ x: this.blaze.x, y: this.blaze.y, up: 0.75, k, c: '#ff8a30' }); } for (const b of sim.bombs as Bomb[]) list.push({ x: b.x, y: b.y, up: 0.45, k: b.due === Infinity ? 0.16 : 0.10 + 0.32 * clamp(1 - (b.due - sim.t) / FUSE) ** 2, c: '#ff6a20' });
    if (sim instanceof Feast) for (const c of sim.corn) { const a = sim.t - c.at; if (a < 9) list.push({ x: c.x, y: c.y, up: 0.5, k: 0.40 * (1 - a / 9), c: '#ffc060' }); }
    list.sort((a, b) => b.k - a.k); this.fires.forEach((f, i) => { const l = list[i]; if (l) { this.place(l.x, l.y, l.up, f.position); f.color.set(l.c); f.intensity = l.k; } else f.intensity = 0; (u.at.value[i] as THREE.Vector4).set(f.position.x, f.position.y, f.position.z, f.intensity * 2.1); (u.tint.value[i] as THREE.Color).copy(f.color); });
  }
}
const LUMP = new RoundedBoxGeometry(0.68, 0.50, 0.68, 3, 0.055);
/** Scorch marks lie flat, so they only go on floors, not on slopes. */
const HIGHISH = 1.08;
