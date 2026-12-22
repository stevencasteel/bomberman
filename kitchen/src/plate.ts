/** Shaders for things that were path traced beforehand, and for the finished frame. */
import * as THREE from 'three';

export const LIGHTS = 5;
/** A surface wearing the picture that was taken of it, relit by whatever is going off. */
export function photographed(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      photo: { value: null }, paint: { value: null }, view: { value: new THREE.Matrix4() }, top: { value: 4 }, gamma: { value: 2.6 }, dim: { value: 1 },
      at: { value: Array.from({ length: LIGHTS }, () => new THREE.Vector4(0, 1, 0, 0)) }, tint: { value: Array.from({ length: LIGHTS }, () => new THREE.Color()) },
    },
    vertexShader: /* glsl */`
      uniform mat4 view; varying vec4 vUv4; varying vec3 vP, vN;
      void main(){ vec4 w = modelMatrix * vec4(position,1.); vP = w.xyz; vN = normalize(mat3(modelMatrix)*normal); vUv4 = view * w; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */`
      uniform sampler2D photo, paint; uniform float top, gamma, dim; uniform vec4 at[${LIGHTS}]; uniform vec3 tint[${LIGHTS}];
      varying vec4 vUv4; varying vec3 vP, vN;
      void main(){
        vec2 uv = vUv4.xy/vUv4.w*.5+.5; vec2 e = min(uv, 1.-uv); float inside = smoothstep(0.,.05,min(e.x,e.y));
        vec3 c = pow(texture2D(photo, uv).rgb, vec3(gamma))*top*dim, base = texture2D(paint, uv).rgb, N = normalize(vN), V = normalize(cameraPosition - vP);
        for (int i=0;i<${LIGHTS};i++){ vec3 L = at[i].xyz - vP; float d2 = dot(L,L); L *= inversesqrt(d2); float a = at[i].w/(1.+d2*.55);
          c += tint[i]*a*(base*max(dot(N,L)*.8+.2,0.) + pow(max(dot(N,normalize(L+V)),0.),46.)*.35); }
        gl_FragColor = vec4(c*inside, 1.);
      }`,
  });
}

/** The last thing the picture goes through: a little contrast, some grain, and what the projector does when it runs backwards. */
export const Finish = {
  uniforms: { tDiffuse: { value: null }, time: { value: 0 }, size: { value: new THREE.Vector2(1, 1) }, back: { value: 0 }, lit: { value: 1 }, flash: { value: 0 }, warm: { value: 0 } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse; uniform float time, back, lit, flash, warm; uniform vec2 size; varying vec2 vUv;
    float h(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
    void main(){
      float f = floor(time*12.); vec2 uv = vUv;
      // Film gate weave.
      uv += back*vec2((h(vec2(f,1.))-.5)*.006, (h(vec2(f,2.))-.5)*.014);
      float s = back*.0035; vec3 c = vec3(texture2D(tDiffuse, uv+vec2(s,0.)).r, texture2D(tDiffuse, uv).g, texture2D(tDiffuse, uv-vec2(s,0.)).b);
      c = mix(c, c*c*(3.-2.*c), .55); c = mix(vec3(dot(c,vec3(.3,.6,.1))), c, 1.12 - back*.35);
      vec2 q = vUv-.5; float v = 1. - dot(q,q)*1.05; c *= clamp(v,0.,1.);
      float lum = dot(c,vec3(.33)); c += (h(vUv*size*.5+fract(time*7.))-.5)*(.055*(1.-lum*.6) + back*.05);
      if (back > 0.) { float x = h(vec2(f,7.)); c += back*.16*smoothstep(.0012,.0,abs(vUv.x-x)); c += back*.22*step(.9994,h(floor(vUv*vec2(90.,56.))+f)); c = mix(c, c*vec3(.92,1.04,1.), back); }
      c = mix(c, vec3(1.,.95,.84), flash*.22);
      gl_FragColor = vec4(c*lit, 1.);
    }`,
};
