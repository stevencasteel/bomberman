/** Cotton wool, lit from inside. Every puff is a lumpy ball whose heat, size and place are worked out from the loop's log. */
import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const NOISE = /* glsl */`
vec3 h3(vec3 p){ p = vec3(dot(p,vec3(127.1,311.7,74.7)),dot(p,vec3(269.5,183.3,246.1)),dot(p,vec3(113.5,271.9,124.6))); return fract(sin(p)*43758.5453)*2.-1.; }
float gn(vec3 p){ vec3 i=floor(p), f=fract(p), u=f*f*(3.-2.*f);
  return mix(mix(mix(dot(h3(i),f),dot(h3(i+vec3(1,0,0)),f-vec3(1,0,0)),u.x),mix(dot(h3(i+vec3(0,1,0)),f-vec3(0,1,0)),dot(h3(i+vec3(1,1,0)),f-vec3(1,1,0)),u.x),u.y),
             mix(mix(dot(h3(i+vec3(0,0,1)),f-vec3(0,0,1)),dot(h3(i+vec3(1,0,1)),f-vec3(1,0,1)),u.x),mix(dot(h3(i+vec3(0,1,1)),f-vec3(0,1,1)),dot(h3(i+vec3(1,1,1)),f-vec3(1,1,1)),u.x),u.y),u.z); }
/** Cauliflower: rounded lumps with sharp creases between them. */
float lumps(vec3 p){ return 1. - abs(gn(p*1.35))*1.9 + (1.-abs(gn(p*2.9+7.))*2.)*.24; }
`;
export const MAX_PUFFS = 760;

export class Puffs {
  readonly mesh: THREE.Mesh;
  private readonly at = new THREE.InstancedBufferAttribute(new Float32Array(MAX_PUFFS * 4), 4);
  private readonly state = new THREE.InstancedBufferAttribute(new Float32Array(MAX_PUFFS * 4), 4);
  private readonly hot = new THREE.InstancedBufferAttribute(new Float32Array(MAX_PUFFS * 3), 3);
  private readonly rim = new THREE.InstancedBufferAttribute(new Float32Array(MAX_PUFFS * 3), 3);
  private readonly core = new THREE.InstancedBufferAttribute(new Float32Array(MAX_PUFFS * 4), 4);
  private readonly geometry = new THREE.InstancedBufferGeometry();
  private n = 0;
  readonly material: THREE.ShaderMaterial;

  constructor() {
    // Only the shape is wanted, so points shared between faces are drawn once.
    const loose = new THREE.IcosahedronGeometry(1, 7); loose.deleteAttribute('normal'); loose.deleteAttribute('uv'); const ball = mergeVertices(loose, 1e-4);
    this.geometry.setAttribute('position', ball.getAttribute('position')); this.geometry.setIndex(ball.index);
    for (const [k, a] of [['at', this.at], ['state', this.state], ['hot', this.hot], ['rim', this.rim], ['core', this.core]] as const) { a.setUsage(THREE.DynamicDrawUsage); this.geometry.setAttribute(k, a); }
    this.material = new THREE.ShaderMaterial({
      uniforms: { lamp: { value: new THREE.Vector3() }, moon: { value: new THREE.Vector3() }, frame: { value: 0 }, dim: { value: 1 } },
      vertexShader: /* glsl */`
        attribute vec4 at, state, core; attribute vec3 hot, rim;
        varying vec3 vN, vP, vQ, vHot, vRim; varying vec4 vCore; varying float vHeat, vFade, vLump, vSeed;
        ${NOISE}
        vec3 shape(vec3 n, vec3 s, out float l){ l = lumps(n + s); return n * (0.74 + 0.30 * l); }
        void main(){
          vec3 n = normalize(position), s = vec3(state.z*13.1, state.z*7.7, state.z*3.3); float l, q;
          vec3 a = abs(n.y) < .9 ? vec3(0,1,0) : vec3(1,0,0), t = normalize(cross(n,a)), b = cross(n,t);
          vec3 p = shape(n, s, l), p1 = shape(normalize(n+t*.05), s, q), p2 = shape(normalize(n+b*.05), s, q);
          vN = normalize(cross(p1-p, p2-p)); if (dot(vN,n) < 0.) vN = -vN;
          vec4 w = modelMatrix * vec4(p*at.w + at.xyz, 1.); vP = w.xyz; vQ = n + s; vHot = hot; vRim = rim; vHeat = state.x; vCore = core; vFade = state.y; vLump = l; vSeed = state.z;
          gl_Position = projectionMatrix * viewMatrix * w;
        }`,
      fragmentShader: /* glsl */`
        uniform vec3 lamp, moon; uniform float frame, dim;
        varying vec3 vN, vP, vQ, vHot, vRim; varying vec4 vCore; varying float vHeat, vFade, vLump, vSeed;
        ${NOISE}
        void main(){
          vec3 V = normalize(cameraPosition - vP), N = normalize(vN); float fuzz = gn(vQ*15.), fine = gn(vQ*34. + 3.);
          N = normalize(N + vec3(gn(vQ*22.), gn(vQ*22.+5.), gn(vQ*22.+9.))*.16);
          float edge = 1. - max(dot(normalize(vN), V), 0.);
          // Comes apart in tufts, and is hairy round the outside.
          float keep = 1. - smoothstep(.66 - vFade*.3, 1., edge)*(.62 + fuzz*1.5 + fine*.7);
          if (keep < .02) discard;
          float key = max(dot(N, normalize(lamp - vP))*.5 + .5, 0.), cool = max(dot(N, moon)*.6 + .4, 0.);
          vec3 wool = mix(vec3(.96,.92,.88), vec3(.80,.76,.76), smoothstep(.1,.9,vFade)) * (.95 + fine*.12 + fuzz*.12);
          float crease = smoothstep(.95, .25, vLump);
          vec3 c = wool * (vec3(1.,.74,.50)*key*.95 + vec3(.34,.46,.85)*cool*.34 + .05) * (1. - crease*.30) * dim;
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
    const i = this.n++;
    this.at.setXYZW(i, x, y, z, r); this.state.setXYZW(i, heat, fade, seed, 0); this.hot.setXYZ(i, hot.r, hot.g, hot.b); this.rim.setXYZ(i, rim.r, rim.g, rim.b); this.core.setXYZW(i, core.x, core.y, core.z, reach);
  }
  end() {
    this.geometry.instanceCount = this.n; this.mesh.visible = this.n > 0;
    for (const a of [this.at, this.state, this.hot, this.rim, this.core]) { a.clearUpdateRanges(); a.addUpdateRange(0, this.n * a.itemSize); a.needsUpdate = true; }
  }
}
