/** Light thrown out along a pulsar's magnetic axis. Its look is made up. */
export const beamVertex = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
varying vec3 vNormalF;
varying vec3 vToEye;
varying float vAlong;
void main() {
  vAlong = uv.y;
  mat3 turn = mat3(modelMatrix);
  vNormalF = turn * normal;
  vToEye = -(modelMatrix * vec4(position, 1.0)).xyz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  #include <logdepthbuf_vertex>
}
`;
export const beamFragment = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
uniform vec3 uTint;
varying vec3 vNormalF;
varying vec3 vToEye;
varying float vAlong;
void main() {
  #include <logdepthbuf_fragment>
  float facing = abs(dot(normalize(vNormalF), normalize(vToEye)));
  float glow = facing * facing * exp(-vAlong * 3.6) * (1.0 - smoothstep(0.8, 1.0, vAlong)) * smoothstep(0.0, 0.015, vAlong);
  gl_FragColor = vec4(uTint * glow * 0.22, 1.0);
  #include <colorspace_fragment>
}
`;
export const fieldFragment = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
uniform vec3 uTint;
void main() {
  #include <logdepthbuf_fragment>
  gl_FragColor = vec4(uTint * 0.018, 1.0);
  #include <colorspace_fragment>
}
`;
