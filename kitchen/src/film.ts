/** From the scene to the screen in as few steps as possible: shoot it, blur what glows at a quarter size, then grade it all in one go. */
import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';

const FLAT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }';
/** Blur radius at each size, each half the one before. */
const REACH = [10, 14, 18, 22];
const target = (o: THREE.RenderTargetOptions = {}) => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false, ...o });
const shader = (uniforms: Record<string, THREE.IUniform>, fragmentShader: string) => new THREE.ShaderMaterial({ uniforms, vertexShader: FLAT, fragmentShader, depthTest: false, depthWrite: false, toneMapped: false });

/** A bell curve, two steps per texture read. */
function blur(reach: number) {
  const s = reach / 3, g = (i: number) => Math.exp((-0.5 * i * i) / (s * s)), taps: string[] = []; let sum = g(0); for (let i = 1; i < reach; i++) sum += 2 * g(i);
  for (let i = 1; i < reach; i += 2) { const a = g(i), b = i + 1 < reach ? g(i + 1) : 0, at = (i + b / (a + b)).toFixed(4), k = ((a + b) / sum).toFixed(6); taps.push(`c += (texture2D(from, vUv + step*${at}).rgb + texture2D(from, vUv - step*${at}).rgb)*${k};`); }
  return shader({ from: { value: null }, step: { value: new THREE.Vector2() } }, `uniform sampler2D from; uniform vec2 step; varying vec2 vUv; void main(){ vec3 c = texture2D(from, vUv).rgb*${(1 / sum).toFixed(6)}; ${taps.join(' ')} gl_FragColor = vec4(c, 1.); }`);
}

export class Film {
  private readonly shot = target({ samples: 4, depthBuffer: true }); private readonly bright = target();
  private readonly glow = REACH.map(r => ({ across: target(), down: target(), blur: blur(r) })); private readonly quad = new FullScreenQuad();
  private readonly pick = shader({ from: { value: null }, px: { value: new THREE.Vector2() } }, /* glsl */`
    uniform sampler2D from; uniform vec2 px; varying vec2 vUv;
    vec3 hot(vec2 o){ vec3 c = texture2D(from, vUv + o*px).rgb; return c*smoothstep(1.05, 1.06, dot(c, vec3(.2126,.7152,.0722))); }
    void main(){ gl_FragColor = vec4((hot(vec2(-1.,-1.)) + hot(vec2(1.,-1.)) + hot(vec2(-1.,1.)) + hot(vec2(1.,1.)))*.25, 1.); }`);
  /** Last of all: a little contrast, some grain, and what the projector does when it runs backwards. */
  readonly grade = shader({ shot: { value: null }, g0: { value: null }, g1: { value: null }, g2: { value: null }, g3: { value: null }, time: { value: 0 }, size: { value: new THREE.Vector2(1, 1) }, back: { value: 0 }, lit: { value: 1 }, flash: { value: 0 } }, /* glsl */`
    uniform sampler2D shot, g0, g1, g2, g3; uniform float time, back, lit, flash; uniform vec2 size; varying vec2 vUv;
    float h(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
    // Khronos neutral, then the screen's own curve.
    vec3 develop(vec3 c){
      float x = min(c.r, min(c.g, c.b)), o = x < .08 ? x - 6.25*x*x : .04; c -= o; float p = max(c.r, max(c.g, c.b));
      if (p >= .76) { float d = .24, n = 1. - d*d/(p + d - .76); c *= n/p; c = mix(c, vec3(n), 1. - 1./(.15*(p - n) + 1.)); }
      return mix(1.055*pow(max(c, 0.), vec3(.41666)) - .055, c*12.92, lessThanEqual(c, vec3(.0031308)));
    }
    void main(){
      float f = floor(time*12.); vec2 uv = vUv; vec3 c;
      if (back > 0.) { uv += back*vec2((h(vec2(f,1.))-.5)*.006, (h(vec2(f,2.))-.5)*.014); float s = back*.0035; c = vec3(texture2D(shot, uv+vec2(s,0.)).r, texture2D(shot, uv).g, texture2D(shot, uv-vec2(s,0.)).b); } else c = texture2D(shot, uv).rgb;
      c += texture2D(g0, uv).rgb*.27 + texture2D(g1, uv).rgb*.145 + texture2D(g2, uv).rgb*.15 + texture2D(g3, uv).rgb*.155; c = develop(c);
      c = mix(c, c*c*(3.-2.*c), .55); c = mix(vec3(dot(c,vec3(.3,.6,.1))), c, 1.12 - back*.35);
      vec2 q = vUv-.5; c *= clamp(1. - dot(q,q)*1.05, 0., 1.);
      float lum = dot(c,vec3(.33)); c += (h(vUv*size*.5+fract(time*7.))-.5)*(.055*(1.-lum*.6) + back*.05);
      if (back > 0.) { float x = h(vec2(f,7.)); c += back*.16*smoothstep(.0012,.0,abs(vUv.x-x)); c += back*.22*step(.9994,h(floor(vUv*vec2(90.,56.))+f)); c = mix(c, c*vec3(.92,1.04,1.), back); }
      c = mix(c, vec3(1.,.95,.84), flash*.22);
      gl_FragColor = vec4(c*lit, 1.);
    }`);

  constructor() { const u = this.grade.uniforms; u.shot.value = this.shot.texture; this.glow.forEach((g, i) => { u[`g${i}`].value = g.down.texture; }); }

  setSize(w: number, h: number, dpr: number) {
    let x = Math.max(8, Math.round(w * dpr)), y = Math.max(8, Math.round(h * dpr)); this.shot.setSize(x, y); this.pick.uniforms.px.value.set(1 / x, 1 / y); this.grade.uniforms.size.value.set(w, h);
    x = Math.round(x / 4); y = Math.round(y / 4); this.bright.setSize(x, y); for (const g of this.glow) { g.across.setSize(x, y); g.down.setSize(x, y); x = Math.max(2, Math.round(x / 2)); y = Math.max(2, Math.round(y / 2)); }
  }
  private pass(r: THREE.WebGLRenderer, m: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null) { this.quad.material = m; r.setRenderTarget(to); this.quad.render(r); }

  render(r: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) {
    r.setRenderTarget(this.shot); r.autoClear = true; r.render(scene, camera); r.autoClear = false;
    this.pick.uniforms.from.value = this.shot.texture; this.pass(r, this.pick, this.bright); let from = this.bright;
    for (const g of this.glow) {
      const u = g.blur.uniforms; u.from.value = from.texture; u.step.value.set(1 / g.across.width, 0); this.pass(r, g.blur, g.across);
      u.from.value = g.across.texture; u.step.value.set(0, 1 / g.across.height); this.pass(r, g.blur, g.down); from = g.down;
    }
    this.pass(r, this.grade, null); r.autoClear = true;
  }
}
