/** Moving parts the cast share: springs, eyes that can look and blink, and pipes that change shape. */
import * as THREE from 'three';

/** Overshoots and settles. The whole cast is hung on these. */
export class Spring {
  v = 0; x: number; private readonly k: number; private readonly d: number;
  constructor(x = 0, hz = 5, damp = 0.35) { this.x = x; this.k = (hz * 2 * Math.PI) ** 2; this.d = 2 * damp * hz * 2 * Math.PI; }
  to(goal: number, dt: number) { const n = Math.max(1, Math.ceil(dt / 0.006)), h = dt / n; for (let i = 0; i < n; i++) { this.v += ((goal - this.x) * this.k - this.v * this.d) * h; this.x += this.v * h; } return this.x; }
  kick(v: number) { this.v += v; }
}

/** A pipe through some points, rebuilt whenever they move. */
export class Pipe {
  readonly mesh: THREE.Mesh; private readonly p: Float32Array; private readonly n: Float32Array; private readonly rings: number; private readonly sides: number; private readonly loop: boolean;
  constructor(rings: number, sides: number, material: THREE.Material, loop = false) {
    this.rings = rings; this.sides = sides; this.loop = loop; const g = new THREE.BufferGeometry(); this.p = new Float32Array(rings * sides * 3); this.n = new Float32Array(rings * sides * 3); const at: number[] = [];
    for (let i = 0; i < (loop ? rings : rings - 1); i++) for (let k = 0; k < sides; k++) { const a = i * sides + k, b = i * sides + (k + 1) % sides, c = ((i + 1) % rings) * sides + k, d = ((i + 1) % rings) * sides + (k + 1) % sides; at.push(a, b, c, b, d, c); }
    g.setAttribute('position', new THREE.BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.BufferAttribute(this.n, 3)); g.setIndex(at); this.mesh = new THREE.Mesh(g, material); this.mesh.frustumCulled = false; this.mesh.castShadow = true;
  }
  /** `up` says which way is out at each point, so the pipe never twists. */
  set(at: THREE.Vector3[], r: (i: number) => number, up: (i: number, out: THREE.Vector3) => THREE.Vector3) {
    const d = new THREE.Vector3(), u = new THREE.Vector3(), b = new THREE.Vector3(), R = this.rings; let o = 0;
    for (let i = 0; i < R; i++) {
      d.subVectors(at[this.loop ? (i + 1) % R : Math.min(R - 1, i + 1)], at[this.loop ? (i + R - 1) % R : Math.max(0, i - 1)]).normalize(); up(i, u); u.addScaledVector(d, -u.dot(d)).normalize(); b.crossVectors(d, u); const q = r(i);
      for (let k = 0; k < this.sides; k++) { const a = -k / this.sides * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), nx = u.x * c + b.x * s, ny = u.y * c + b.y * s, nz = u.z * c + b.z * s; this.n[o] = nx; this.p[o++] = at[i].x + nx * q; this.n[o] = ny; this.p[o++] = at[i].y + ny * q; this.n[o] = nz; this.p[o++] = at[i].z + nz * q; }
    }
    this.mesh.geometry.attributes.position.needsUpdate = this.mesh.geometry.attributes.normal.needsUpdate = true;
  }
}

/** One glazed eyeball in a metal rim, with a lid above and another below. */
export class Eye {
  readonly root = new THREE.Group(); private readonly up: THREE.Group; private readonly low: THREE.Group; private readonly u = { gaze: { value: new THREE.Vector3(0, 0, 1) }, half: { value: 0.6 } }; private readonly side: number;
  constructor(r: number, side: number, skin: THREE.Material, wrap = 0.2) {
    this.side = side; this.root.rotation.y = side * wrap;
    const white = new THREE.MeshPhysicalMaterial({ color: '#f1ebdc', roughness: 0.14, clearcoat: 1, clearcoatRoughness: 0.05 }), u = this.u;
    white.onBeforeCompile = s => {
      Object.assign(s.uniforms, u); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vBall;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvBall = position;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vBall; uniform vec3 gaze; uniform float half_;'.replace('half_', 'halfAngle'))
        .replace('#include <color_fragment>', `#include <color_fragment>
          vec3 q = normalize(vBall); float away = acos(clamp(dot(q, gaze), -1., 1.)), w = fwidth(away); float inkK = 1. - smoothstep(halfAngle - w, halfAngle + w, away);
          diffuseColor.rgb = mix(diffuseColor.rgb*(1. - .35*smoothstep(.9, 1.7, acos(clamp(q.z, -1., 1.)))), vec3(.004,.003,.005), inkK);
          vec3 g2 = normalize(gaze + vec3(-.24, .30, 0.)*(.5 + halfAngle)); float gl = acos(clamp(dot(q, g2), -1., 1.)); float gk = 1. - smoothstep(-w, w, gl - .13 - halfAngle*.12);`)
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(1.5,1.4,1.2)*gk;');
      s.uniforms.halfAngle = u.half;
    };
    const ball = new THREE.Mesh(new THREE.SphereGeometry(r, 40, 28), white), rim = new THREE.Mesh(new THREE.TorusGeometry(r * 1.03, r * 0.10, 12, 44), skin); rim.position.z = -r * 0.10;
    const lid = (top: boolean) => { const g = new THREE.Group(), shell = new THREE.Mesh(new THREE.SphereGeometry(r * 1.085, 40, 16, 0, Math.PI * 2, top ? 0 : Math.PI / 2, Math.PI / 2), skin), edge = new THREE.Mesh(new THREE.TorusGeometry(r * 1.075, r * 0.055, 10, 44).rotateX(Math.PI / 2), skin); g.add(shell, edge); this.root.add(g); return g; };
    this.root.add(ball, rim); this.up = lid(true); this.low = lid(false); this.root.traverse(o => { if (o instanceof THREE.Mesh) o.castShadow = o.receiveShadow = true; });
  }
  /** x right, y up; shut 0 wide to 1 closed; cross + for angry, - for worried. */
  look(x: number, y: number, half: number, shut: number, cross: number, low = 0) {
    const w = -this.root.rotation.y; this.u.gaze.value.set(x * Math.cos(w) + Math.sin(w) * 0.5, y, 1).normalize(); this.u.half.value = half;
    this.up.rotation.set(-(1 - 2 * shut) * (shut < 0.5 ? 1.32 : 1.15), 0, this.side * cross); this.low.rotation.set((1 - 2 * low) * 1.15, 0, this.side * -cross * 0.5); this.low.visible = low > 0.02;
  }
}

/** Bends a part about its root, more and more towards the far end, like a trunk. */
export function bendy(m: THREE.Mesh, reach: number) {
  const bend = { value: new THREE.Vector3() }, patch = (mat: THREE.Material) => { mat.onBeforeCompile = s => {
    s.uniforms.bend = bend; s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
      uniform vec3 bend; vec3 curl(vec3 p, float u){ float a = bend.x*u, b = bend.y*u, c = cos(a), s = sin(a); p = vec3(p.x, p.y*c - p.z*s, p.y*s + p.z*c); c = cos(b); s = sin(b); return vec3(p.x*c + p.z*s, p.y, -p.x*s + p.z*c); }`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>\nfloat bu = smoothstep(0., ${reach.toFixed(2)}, length(position)); objectNormal = curl(objectNormal, bu);`)
      .replace('#include <begin_vertex>', `vec3 transformed = curl(position*(1. + bend.z*smoothstep(0., ${reach.toFixed(2)}, length(position))), smoothstep(0., ${reach.toFixed(2)}, length(position)));`);
  }; mat.customProgramCacheKey = () => `bend${reach}`; };
  const skin = (m.material as THREE.MeshStandardMaterial).clone(); patch(skin); m.material = skin; const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }); patch(depth); m.customDepthMaterial = depth;
  const point = (p: THREE.Vector3) => { let u = Math.min(1, p.length() / reach); u = u * u * (3 - 2 * u); p.multiplyScalar(1 + bend.value.z * u); return p.applyAxisAngle(new THREE.Vector3(1, 0, 0), bend.value.x * u).applyAxisAngle(new THREE.Vector3(0, 1, 0), bend.value.y * u); };
  return { bend: bend.value, skin, point };
}
