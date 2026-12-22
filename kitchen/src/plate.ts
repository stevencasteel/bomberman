/** The surface for things that were path traced beforehand. */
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
        for (int i=0;i<${LIGHTS};i++) if (at[i].w > 0.) { vec3 L = at[i].xyz - vP; float d2 = dot(L,L); L *= inversesqrt(d2); float a = at[i].w/(1.+d2*.55);
          c += tint[i]*a*(base*max(dot(N,L)*.8+.2,0.) + pow(max(dot(N,normalize(L+V)),0.),46.)*.35); }
        gl_FragColor = vec4(c*inside, 1.);
      }`,
  });
}
