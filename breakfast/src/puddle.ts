/** What's been spilled: a thin skin of water or coffee that bends the picture underneath it, and warms up when a bomb could reach it. */
import * as THREE from 'three';
import { Feast } from './feast.ts';
import { COFFEE, GH, GW, HIGH, HZ, N, SITES, floorAt, isOpen, siteX, siteY, type Sim } from './sim.ts';

const ease = (a: number, b: number, v: number) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
/** The spoons lie on top of the trays, so whatever runs down them has to ride a little higher, ends included. */
const lift = (x: number, y: number) => Math.min(Math.abs(x - 2), Math.abs(x - 8)) < 0.5 ? 0.052 * ease(2.1, 2.5, y) * (1 - ease(4.5, 4.8, y)) : 0;
/** Along the turned-up edge of a spoon the skin has to end by itself, not at the edge of its cell. */
const EDGE = Float32Array.from({ length: SITES }, (_, s) => { const f = floorAt(siteX(s), siteY(s)); return isOpen(s) && f > 0.01 && f < HIGH - 0.01 && !(isOpen(s - 1) && isOpen(s + 1)) ? 0.45 : 1; });

export class Puddle {
  readonly mesh: THREE.Mesh; readonly material: THREE.ShaderMaterial; private readonly seen = new Float32Array(SITES); private readonly tint = new Float32Array(SITES); private readonly armed = new Float32Array(SITES); private readonly fresh = new Float32Array(SITES); private readonly data = new Uint8Array(SITES * 4); private readonly map: THREE.DataTexture; private forecast: Uint8Array = new Uint8Array(SITES);
  constructor(cx: number, cy: number, plate: THREE.ShaderMaterial) {
    const p: number[] = [], uv: number[] = [], at: number[] = [], e = 0.5 / N;
    for (let s = 0; s < SITES; s++) { if (!isOpen(s)) continue; const x = siteX(s), y = siteY(s), n = p.length / 3, base = floorAt(x, y), hi = (yy: number) => { const f = floorAt(x, yy); return Math.abs(f - base) < 0.2 ? f : base; }; for (const [a, b] of [[-e, -e], [e, -e], [-e, e], [e, e]]) { p.push(x + a - cx, hi(y + b) + 0.014 + lift(x, y + b), y + b - cy); uv.push((x + a + 0.5) * N / GW, (y + b + 0.5) * N / GH); } at.push(n, n + 2, n + 1, n + 1, n + 2, n + 3); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(at);
    this.map = new THREE.DataTexture(this.data, GW, GH, THREE.RGBAFormat); this.map.magFilter = this.map.minFilter = THREE.LinearFilter; const u = plate.uniforms;
    this.material = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      uniforms: { map: { value: this.map }, size: { value: new THREE.Vector2(GW, GH) }, time: { value: 0 }, photo: u.photo, view: u.view, top: u.top, gamma: u.gamma, lamp: { value: new THREE.Vector3() }, moon: { value: new THREE.Vector3() }, at: u.at, tint: u.tint },
      vertexShader: 'uniform mat4 view; varying vec2 q; varying vec3 vP; varying vec4 vS; void main(){ q = uv; vec4 w = modelMatrix*vec4(position,1.); vP = w.xyz; vS = view*w; gl_Position = projectionMatrix*viewMatrix*w; }',
      fragmentShader: /* glsl */`
        uniform sampler2D map, photo; uniform vec2 size; uniform float time, top, gamma; uniform vec3 lamp, moon; uniform vec4 at[5]; uniform vec3 tint[5]; varying vec2 q; varying vec3 vP; varying vec4 vS;
        vec4 soft(vec2 uv){ vec2 p = uv*size - .5, f = fract(p), i = p - f, g0 = f*(f*(3.-f)-3.)+1., g1 = f*f*(3.*f-6.)+4., g2 = f*(f*(3.-3.*f)+3.)+1., g3 = f*f*f; vec2 a = g0+g1, b = g2+g3, h0 = g1/a - .5, h1 = g3/b + 1.5;
          vec4 r = texture2D(map,(i+h0)/size)*a.x*a.y + texture2D(map,(i+vec2(h1.x,h0.y))/size)*b.x*a.y + texture2D(map,(i+vec2(h0.x,h1.y))/size)*a.x*b.y + texture2D(map,(i+h1)/size)*b.x*b.y; return r/36.; }
        void main(){
          vec4 m = soft(q); float e = 1./size.x*.6, f = 1./size.y*.6; float wob = sin(vP.x*9. + time*1.3)*sin(vP.z*8. - time*1.1)*.012;
          float a = smoothstep(.36, .44, m.r); if (a < .01) discard;
          // Thick at the edge, flat in the middle, like anything held together by its own skin.
          vec2 g = vec2(soft(q+vec2(e,0.)).r - soft(q-vec2(e,0.)).r, soft(q+vec2(0.,f)).r - soft(q-vec2(0.,f)).r)*(1. - smoothstep(.55,.95,m.r));
          vec3 N = normalize(vec3(-g.x*3.2 + wob, 1., -g.y*3.2 + wob)), V = normalize(cameraPosition - vP); float rim = clamp(length(g)*2.4, 0., 1.), coffee = smoothstep(.3,.7,m.g/max(m.r,.05));
          vec2 uv = vS.xy/vS.w*.5+.5; vec3 under = pow(texture2D(photo, uv + N.xz*vec2(.012,-.016)).rgb, vec3(gamma))*top;
          vec3 water = under*vec3(.20,.52,.80) + vec3(.006,.035,.075), brown = under*vec3(.085,.028,.010) + vec3(.012,.004,.001) + vec3(.16,.065,.016)*rim*under;
          // Just poured, it's still lively: pale, rippling, white where it's breaking at the edge. Fire can't touch it yet. Then it settles and goes dark and flat.
          float lively = smoothstep(.12,.55,m.a/max(m.r,.05)), rip = 1. - abs(sin(vP.x*7. + 1.6*sin(vP.z*5.3 + time*2.1) + time*1.3))*.5 - abs(sin(vP.z*8. + 1.7*sin(vP.x*4.7 - time*1.7)))*.5; vec3 pale = under*vec3(.42,.86,1.05) + vec3(.05,.15,.22) + vec3(.16,.22,.24)*smoothstep(.52,.95,rip);
          vec3 c = mix(mix(water*(1. - rim*.60), pale*(1. + rim*1.1), lively), mix(brown, brown*1.8 + vec3(.16,.09,.04)*(.35 + smoothstep(.52,.95,rip)), lively), coffee);
          vec3 R = reflect(-V, N), L = normalize(lamp - vP); float fr = .03 + .97*pow(1. - max(dot(N,V),0.), 5.);
          c += vec3(1.,.72,.42)*(pow(max(dot(R,L),0.), 60.)*1.5 + pow(max(dot(R,L),0.), 900.)*9.) + vec3(.45,.65,1.)*(pow(max(dot(R,moon),0.), 30.)*.7 + pow(max(dot(R,moon),0.),500.)*5.) + fr*vec3(.30,.22,.17) + rim*vec3(.10,.13,.17)*(1.-coffee*.6);
          for (int i=0;i<5;i++) if (at[i].w > 0.) { vec3 l = at[i].xyz - vP; float d2 = dot(l,l); c += tint[i]*at[i].w/(1.+d2*.55)*(pow(max(dot(R, l*inversesqrt(d2)),0.), 24.)*1.2 + .05); }
          // Live wire: a bomb is touching this. It simmers, and a glint runs along it.
          float live = smoothstep(.15,.6,m.b/max(m.r,.05)), run = pow(.5 + .5*sin((vP.x*.8 + vP.z*1.3)*3.2 - time*7.), 6.); vec2 bq = q*size*1.15; vec2 bi = floor(bq), bf = fract(bq) - .5; float bh = fract(sin(dot(bi, vec2(12.98,78.2)))*43758.5), bp = fract(time*(.9+bh) + bh*7.); float bub = smoothstep(.05,.0,abs(length(bf - vec2(bh-.5, fract(bh*7.)-.5)*.5) - .28*bp))*(1.-bp)*step(.45,bh);
          c = mix(c, vec3(1.25,.34,.03), live*clamp(rim*.55 + run*(.45 + rim*.5), 0., .92)); c += live*vec3(1.,.72,.45)*bub*.2;
          gl_FragColor = vec4(c, a*mix(.94,.98,coffee));
        }`,
    });
    this.mesh = new THREE.Mesh(g, this.material); this.mesh.frustumCulled = false; this.mesh.renderOrder = 2; this.mesh.receiveShadow = false;
  }
  draw(sim: Sim, time: number, dt: number) {
    if (sim.t % 5 === 0 || sim.t < 2) this.forecast = sim.forecast(sim.bombs, this.forecast as Uint8Array<ArrayBuffer>); const k = 1 - Math.exp(-dt * 16), { seen, tint, armed, fresh, data } = this, gap = sim instanceof Feast ? sim.gap() : 0;
    for (let s = 0; s < SITES; s++) { const w = sim.wet[s], full = w > 0 ? 0.35 + 0.65 * Math.min(1, w * 2.2) : 0, fast = sim.t - sim.burnt[s] < 0.2 * HZ ? 1 : k; seen[s] += (full - seen[s]) * fast; if (w > 0) tint[s] += ((sim.brew[s] === COFFEE ? 1 : 0) - tint[s]) * (seen[s] < 0.2 ? 1 : k); const young = gap ? Math.max(0, Math.min(1, (gap - (sim.t - sim.wetAt[s])) / 14)) * (w > 0 ? 1 : 0) : 0; fresh[s] += (young - fresh[s]) * (seen[s] < 0.2 ? 1 : k); armed[s] += ((this.forecast[s] === 2 ? 1 - young : 0) - armed[s]) * k; }
    for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) {
      const s = i + j * GW; let r = 0, g = 0, b = 0, y = 0; if (seen[s] + (i ? seen[s - 1] : 0) + (i < GW - 1 ? seen[s + 1] : 0) + (j ? seen[s - GW] : 0) + (j < GH - 1 ? seen[s + GW] : 0) > 0.01)
        for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const a = Math.min(GW - 1, Math.max(0, i + di)), c = Math.min(GH - 1, Math.max(0, j + dj)), n = a + c * GW, m = (di ? 1 : 2) * (dj ? 1 : 2), v = (isOpen(n) ? seen[n] : seen[s]) * m; r += v; g += v * tint[n]; b += v * armed[n]; y += v * fresh[n]; }
      r *= EDGE[s]; g *= EDGE[s]; b *= EDGE[s]; y *= EDGE[s]; data[s * 4] = r * 15.9; data[s * 4 + 1] = g * 15.9; data[s * 4 + 2] = b * 15.9; data[s * 4 + 3] = y * 15.9;
    }
    this.map.needsUpdate = true; this.material.uniforms.time.value = time;
  }
}
