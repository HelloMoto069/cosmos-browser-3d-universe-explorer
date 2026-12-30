/** Lit solid with thin grid lines, so motion and edges are easy to judge. */
export const gridVertex = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
varying vec3 vNormalF;
varying vec2 vCell;
uniform vec2 uCells;

void main() {
  vec4 p = vec4(position, 1.0);
  vec3 n = normal;
  #ifdef USE_INSTANCING
    p = instanceMatrix * p;
  #endif
  // The camera sits at the origin, so model space only carries small camera-relative values.
  vNormalF = mat3(modelMatrix) * n;
  vCell = uv * uCells;
  gl_Position = projectionMatrix * modelViewMatrix * p;
  #include <logdepthbuf_vertex>
}
`;

export const gridFragment = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
varying vec3 vNormalF;
varying vec2 vCell;
uniform vec3 uColor;
uniform vec3 uLightDir;

void main() {
  #include <logdepthbuf_fragment>
  float sun = max(dot(normalize(vNormalF), uLightDir), 0.0);
  vec2 width = max(fwidth(vCell), vec2(1e-6));
  vec2 toLine = abs(fract(vCell - 0.5) - 0.5) / width;
  float line = 1.0 - min(min(toLine.x, toLine.y), 1.0);
  // Fade lines out once cells shrink to a few pixels, instead of letting them shimmer.
  line *= 1.0 - smoothstep(0.12, 0.4, max(width.x, width.y));
  vec3 color = uColor * (0.11 + 0.89 * sun) + line * uColor * (0.12 + 0.35 * sun);
  gl_FragColor = vec4(color, 1.0);
  #include <colorspace_fragment>
}
`;

export const lightVertex = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
varying vec3 vNormalV;
varying vec3 vToEye;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vNormalV = normalMatrix * normal;
  vToEye = -mv.xyz;
  gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
}
`;

export const lightFragment = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
varying vec3 vNormalV;
varying vec3 vToEye;
uniform vec3 uColor;
void main() {
  #include <logdepthbuf_fragment>
  float facing = max(dot(normalize(vNormalV), normalize(vToEye)), 0.0);
  gl_FragColor = vec4(uColor * (0.7 + 0.3 * sqrt(facing)), 1.0);
  #include <colorspace_fragment>
}
`;
