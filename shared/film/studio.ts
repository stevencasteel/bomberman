/** What every film set needs before anyone walks on: a camera that can see it, a lamp, and its models fetched. */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';

/** How Blender's camera and lights stood when a set was photographed. */
export type Shot = { at: number[]; to: number[]; fov: number; aspect: number; top: number; gamma: number; lamp: number[]; moon: number[]; cx: number; cy: number };

/** Blender's Z is up and its Y goes away from you. */
export const v3 = (a: number[], out = new THREE.Vector3()) => out.set(a[0], a[2], -a[1]);
/** Puppets move a few ticks at a time; where they are is always exact. */
export const onTwos = (t: number, n: number) => Math.floor(t / n) * n;

export function camera(canvas: HTMLCanvasElement): THREE.WebGLRenderer {
  const r = new THREE.WebGLRenderer({ canvas, antialias: false, depth: false, powerPreference: 'high-performance' });
  r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap;
  r.toneMapping = THREE.NoToneMapping; // Film does its own developing.
  return r;
}

export function lamp(color: THREE.ColorRepresentation): THREE.SpotLight {
  const l = new THREE.SpotLight(color, 1, 0, 0.62, 0.8, 2);
  l.castShadow = true; l.shadow.mapSize.set(2048, 2048); l.shadow.radius = 5; l.shadow.bias = -0.0004; l.shadow.normalBias = 0.02;
  return l;
}

/** A crowd of one shape, none of it there yet. */
export function crowd(scene: THREE.Scene, shape: THREE.BufferGeometry, skin: THREE.Material, most: number, shadow = true): THREE.InstancedMesh {
  const i = new THREE.InstancedMesh(shape, skin, most);
  i.count = 0; i.frustumCulled = false; i.castShadow = i.receiveShadow = shadow; scene.add(i);
  return i;
}

/** A soft round spot, from the middle out. `core` is how much of it, in 32nds, stays solid. */
export function spot(stops: [number, string][], core = 0): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d')!, g = x.createRadialGradient(32, 32, core, 32, 32, 32);
  for (const [k, s] of stops) g.addColorStop(k, s);
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}
/** One that falls away like light does. */
export const haze = () => spot(Array.from({ length: 9 }, (_, i) => [i / 8, `rgba(255,255,255,${(1 - i / 8) ** 2})`]));

/** The build carries models as base64 inside JSON (see `models` in vite.config.ts); the dev server just hands them over. */
async function bytes(url: string): Promise<ArrayBuffer> {
  if (!import.meta.env.PROD) return (await fetch(url)).arrayBuffer();
  const s = atob(await (await fetch(`${url}.json`)).json() as string), b = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
  return b.buffer;
}

/** Fetches things out of a mode's `kit/` folder and says how far along it is. */
export class Kit {
  private readonly gltf = new GLTFLoader().register(p => { (p as unknown as { textureLoader: THREE.Loader }).textureLoader = new THREE.TextureLoader(); return { name: 'plain image tags' }; });
  private readonly textures = new THREE.TextureLoader();
  private readonly base: string; private readonly total: number; private readonly progress: (k: number) => void; private done = 0;
  constructor(base: string, total: number, progress: (k: number) => void) { this.base = base; this.total = total; this.progress = progress; }

  private async tick<A>(p: Promise<A>): Promise<A> { const a = await p; this.progress(++this.done / this.total); return a; }
  json<A>(name: string): Promise<A> { return this.tick(fetch(`${this.base}${name}.json`).then(r => r.json() as Promise<A>)); }
  async model(name: string): Promise<THREE.Group> { return (await this.gltf.parseAsync(await this.tick(bytes(`${this.base}${name}.glb`)), '')).scene; }
  async picture(name: string, colour: boolean): Promise<THREE.Texture> {
    const t = await this.tick(this.textures.loadAsync(`${this.base}${name}.webp`));
    t.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.generateMipmaps = false; t.minFilter = THREE.LinearFilter;
    return t;
  }
  /** What the metal reflects. */
  async sky(name: string, renderer: THREE.WebGLRenderer): Promise<THREE.Texture> {
    const d = new HDRLoader().parse(await this.tick(bytes(`${this.base}${name}.hdr`))) as { data: Uint16Array<ArrayBuffer>; width: number; height: number };
    const t = new THREE.DataTexture(d.data, d.width, d.height, THREE.RGBAFormat, THREE.HalfFloatType, THREE.EquirectangularReflectionMapping, undefined, undefined, THREE.LinearFilter, THREE.LinearFilter); t.flipY = true; t.needsUpdate = true;
    const pm = new THREE.PMREMGenerator(renderer), sky = pm.fromEquirectangular(t).texture; pm.dispose(); t.dispose();
    return sky;
  }
}
