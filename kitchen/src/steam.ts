/** Cotton wool, lit from inside. Every puff is a lumpy ball whose heat, size and place are worked out from the loop's log. */
import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Smooth noise on a lattice P cells round, sampled N to a side, that joins up with itself. */
function noise(N: number, P: number, seed: number) {
  const g = Float32Array.from({ length: P ** 3 * 3 }, () => { seed = (seed * 1664525 + 1013904223) >>> 0; return (seed / 4294967296) * 2 - 1; }), at = (x: number, y: number, z: number, fx: number, fy: number, fz: number) => { const i = (x + P * (y + P * z)) * 3; return g[i] * fx + g[i + 1] * fy + g[i + 2] * fz; };
  const near = Array.from({ length: N }, (_, i) => { const v = (i + 0.5) * (P / N), c = Math.floor(v), f = v - c; return { a: c % P, b: (c + 1) % P, f, u: f * f * (3 - 2 * f) }; }), out = new Float32Array(N ** 3); let o = 0;
  for (const z of near) for (const y of near) for (const x of near) {
    const v = (za: number, fz: number) => { const p = at(x.a, y.a, za, x.f, y.f, fz), q = at(x.a, y.b, za, x.f, y.f - 1, fz), l = p + (at(x.b, y.a, za, x.f - 1, y.f, fz) - p) * x.u; return l + (q + (at(x.b, y.b, za, x.f - 1, y.f - 1, fz) - q) * x.u - l) * y.u; }, n = v(z.a, z.f);
    out[o++] = n + (v(z.b, z.f - 1) - n) * z.u;
  }
  return out;
}
const block = (data: Uint8Array<ArrayBuffer> | Uint16Array<ArrayBuffer>, N: number, mips: boolean) => { const t = new THREE.Data3DTexture(data, N, N, N); if (data instanceof Uint16Array) t.type = THREE.HalfFloatType; t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter; t.generateMipmaps = mips; t.needsUpdate = true; return t; };
/** Four kinds of fluff, so the shader can look it up instead of working it out for every pixel. */
function fluff() { const N = 64, data = new Uint8Array(N ** 3 * 4); for (let k = 0; k < 4; k++) noise(N, 16, 7919 * (k + 1)).forEach((v, i) => { data[i * 4 + k] = Math.max(0, Math.min(255, v * 127.5 + 127.5)); }); return block(data, N, true); }
/** The lumps: how high, and which way it slopes. */
function lumps() {
  const N = 48, P = 8, v = noise(N, P, 4242), data = new Uint16Array(N ** 3 * 4), at = (x: number, y: number, z: number) => v[(x + N) % N + N * ((y + N) % N + N * ((z + N) % N))], half = THREE.DataUtils.toHalfFloat, k = N / P / 2; let o = 0;
  for (let z = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { data[o++] = half((at(x + 1, y, z) - at(x - 1, y, z)) * k); data[o++] = half((at(x, y + 1, z) - at(x, y - 1, z)) * k); data[o++] = half((at(x, y, z + 1) - at(x, y, z - 1)) * k); data[o++] = half(at(x, y, z)); }
  return block(data, N, false);
}
export const MAX_PUFFS = 760;
/** Numbers per puff: at, state, hot, rim, core. */
const ROW = 18;

export class Puffs {
  readonly mesh: THREE.Mesh;
  private readonly at = new THREE.InstancedBufferAttribute(new Float32Array(MAX_PUFFS * 4), 4);
  private readonly state = new THREE.InstancedBufferAttribute(new Float32Array(MAX_PUFFS * 4), 4);
  private readonly hot = new THREE.InstancedBufferAttribute(new Float32Array(MAX_PUFFS * 3), 3);
  private readonly rim = new THREE.InstancedBufferAttribute(new Float32Array(MAX_PUFFS * 3), 3);
  private readonly core = new THREE.InstancedBufferAttribute(new Float32Array(MAX_PUFFS * 4), 4);
  private readonly geometry = new THREE.InstancedBufferGeometry();
  private readonly all = [this.at, this.state, this.hot, this.rim, this.core]; private readonly list = new Float32Array(MAX_PUFFS * ROW); private readonly order = new Uint16Array(MAX_PUFFS); private readonly depth = new Float32Array(MAX_PUFFS);
  private n = 0;
  readonly material: THREE.ShaderMaterial;

  constructor() {
    // Only the shape is wanted, so points shared between faces are drawn once.
    const loose = new THREE.IcosahedronGeometry(1, 7); loose.deleteAttribute('normal'); loose.deleteAttribute('uv'); const ball = mergeVertices(loose, 1e-4);
    this.geometry.setAttribute('position', ball.getAttribute('position')); this.geometry.setIndex(ball.index);
    for (const [k, a] of [['at', this.at], ['state', this.state], ['hot', this.hot], ['rim', this.rim], ['core', this.core]] as const) { a.setUsage(THREE.DynamicDrawUsage); this.geometry.setAttribute(k, a); }
    this.material = new THREE.ShaderMaterial({
      uniforms: { lamp: { value: new THREE.Vector3() }, moon: { value: new THREE.Vector3() }, fluff: { value: fluff() }, lumps: { value: lumps() } },
      vertexShader: /* glsl */`
        attribute vec4 at, state, core; attribute vec3 hot, rim;
        varying vec3 vN, vP, vQ, vHot, vRim; varying vec4 vCore; varying float vHeat, vFade, vLump, vSeed;
        uniform highp sampler3D lumps;
        // Cauliflower: rounded lumps with sharp creases between them. Height in l; the return is how it slopes.
        vec3 shape(vec3 p, out float l){
          vec4 a = textureLod(lumps, p*(1.35/8.), 0.), b = textureLod(lumps, (p*2.9 + 7.)/8., 0.); float u = sqrt(a.w*a.w + .0008), v = sqrt(b.w*b.w + .0012);
          l = 1. - u*1.9 + (1. - v*2.)*.24; return a.xyz*(-2.565*a.w/u) + b.xyz*(-1.392*b.w/v);
        }
        void main(){
          vec3 n = normalize(position), s = vec3(state.z*13.1, state.z*7.7, state.z*3.3); float l; vec3 g = shape(n + s, l)*.30; float r = .74 + .30*l; vec3 p = n*r;
          vN = normalize(n*(r + dot(n, g)) - g);
          vec4 w = modelMatrix * vec4(p*at.w + at.xyz, 1.); vP = w.xyz; vQ = n + s; vHot = hot; vRim = rim; vHeat = state.x; vCore = core; vFade = state.y; vLump = l; vSeed = state.z;
          gl_Position = projectionMatrix * viewMatrix * w;
        }`,
      fragmentShader: /* glsl */`
        uniform vec3 lamp, moon; uniform highp sampler3D fluff;
        varying vec3 vN, vP, vQ, vHot, vRim; varying vec4 vCore; varying float vHeat, vFade, vLump, vSeed;
        void main(){
          vec3 V = normalize(cameraPosition - vP), N = normalize(vN); vec4 weave = texture(fluff, vQ*1.5)*2. - 1.; float fuzz = texture(fluff, vQ*.94).r*2. - 1., fine = weave.a;
          N = normalize(N + weave.rgb*.16);
          float edge = 1. - max(dot(normalize(vN), V), 0.);
          // Comes apart in tufts, and is hairy round the outside.
          float keep = 1. - smoothstep(.66 - vFade*.3, 1., edge)*(.62 + fuzz*1.5 + fine*.7);
          if (keep < .02) discard;
          float key = max(dot(N, normalize(lamp - vP))*.5 + .5, 0.), cool = max(dot(N, moon)*.6 + .4, 0.);
          vec3 wool = mix(vec3(.96,.92,.88), vec3(.80,.76,.76), smoothstep(.1,.9,vFade)) * (.95 + fine*.12 + fuzz*.12);
          float crease = smoothstep(.95, .25, vLump);
          vec3 c = wool * (vec3(1.,.74,.50)*key*.95 + vec3(.34,.46,.85)*cool*.34 + .05) * (1. - crease*.30);
          // One fire, not many: how hot it is here depends on how far this is from the heart of the blast.
          float d = length((vP - vCore.xyz)*vec3(1.,.7,1.))/vCore.w, h = vHeat*(1.16 - .98*d) - edge*edge*.24*vHeat + fuzz*.05;
          // As it dies the last of the glow is down in the folds.
          h *= mix(crease*1.5, 1., smoothstep(.12, .55, h));
          vec3 fire = mix(vRim*vec3(.22,.10,.14), vRim*.95, smoothstep(.04,.24,h));
          fire = mix(fire, vHot*1.05, smoothstep(.26,.44,h)); fire = mix(fire, mix(vHot*1.2, vec3(1.5,.92,.34), .75), smoothstep(.50,.70,h)); fire = mix(fire, vec3(2.3,1.9,1.15), smoothstep(.76,.95,h));
          c = mix(c, fire*mix(max(.40 + .82*key - crease*.34 - edge*edge*.22, .1), 1.06, smoothstep(.66,.95,h)), smoothstep(.06,.26,h)*smoothstep(0.,.12,vHeat));
          gl_FragColor = vec4(c, 1.);
        }`,
    });
    this.mesh = new THREE.Mesh(this.geometry, this.material); this.mesh.frustumCulled = false;
  }
  begin() { this.n = 0; }
  add(x: number, y: number, z: number, r: number, heat: number, fade: number, seed: number, hot: THREE.Color, rim: THREE.Color, core: THREE.Vector3, reach: number) {
    if (this.n >= MAX_PUFFS || r <= 0.004 || fade >= 1) return;
    this.list.set([x, y, z, r, heat, fade, seed, 0, hot.r, hot.g, hot.b, rim.r, rim.g, rim.b, core.x, core.y, core.z, reach], this.n++ * ROW);
  }
  /** Nearest first, so the graphics card can skip whatever is behind. */
  end(camera: THREE.Camera) {
    const { list, n, order, depth } = this, e = camera.matrixWorldInverse.elements;
    for (let i = 0; i < n; i++) { const o = i * ROW; order[i] = i; depth[i] = -(e[2] * list[o] + e[6] * list[o + 1] + e[10] * list[o + 2]) - list[o + 3]; }
    const sorted = order.subarray(0, n).sort((a, b) => depth[a] - depth[b]);
    sorted.forEach((k, i) => { let o = k * ROW; for (const a of this.all) { a.array.set(list.subarray(o, o + a.itemSize), i * a.itemSize); o += a.itemSize; } });
    this.geometry.instanceCount = n; this.mesh.visible = n > 0; if (n) for (const a of this.all) { a.clearUpdateRanges(); a.addUpdateRange(0, n * a.itemSize); a.needsUpdate = true; }
  }
}
