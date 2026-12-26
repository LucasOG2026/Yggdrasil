// Céu: a cor do dia, o entardecer, o sol, a lua e as estrelas. Tudo num só desenho, sem texturas.
import { T } from "./malha.js";

export class Ceu {
  constructor() {
    this.u = { uN: { value: 0 }, uOcaso: { value: 0 }, uLuz: { value: new T.Vector3(0, 1, 0) }, uAlto: { value: new T.Color() }, uBaixo: { value: new T.Color() } };
    this.obj = new T.Mesh(new T.SphereGeometry(900, 40, 24), new T.ShaderMaterial({ side: T.BackSide, depthWrite: false, fog: false, uniforms: this.u,
      vertexShader: "varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: `varying vec3 vD; uniform float uN, uOcaso; uniform vec3 uLuz, uAlto, uBaixo;
float sorte(vec2 p) { p = fract(p * vec2(123.34, 345.45)); p += dot(p, p + 34.345); return fract(p.x * p.y); }
float estrela(vec3 d, float esc, float corte) { vec3 q = d * esc, i = floor(q); if (sorte(i.xy + i.z * 17.13) < corte) return 0.0; return smoothstep(.34, .05, length(fract(q) - .5)) * (.35 + .65 * sorte(i.yz + i.x * 5.7)); }
void main() {
  vec3 d = normalize(vD); float y = max(d.y, 0.0), a = max(dot(d, uLuz), 0.0); vec3 c = mix(uBaixo, uAlto, pow(smoothstep(0.0, .75, y), .62));
  c = mix(c, vec3(.80, .42, .22), uOcaso * pow(1.0 - y, 7.0) * (.25 + .6 * pow(a, 3.0)));
  if (uN > .01) c += uN * smoothstep(.0, .12, d.y) * vec3(.80, .84, .86) * (estrela(d, 150.0, .9975) + estrela(d, 260.0, .997) * .5);
  float b = smoothstep(.9994, .99952, a); c = mix(c, mix(vec3(1.0, .93, .74), vec3(.80, .82, .78), uN), b);
  gl_FragColor = vec4(c, 1.0);
#include <colorspace_fragment>
}` })); this.obj.frustumCulled = false; this.obj.renderOrder = -10;
  }
  passo(cam) { this.obj.position.copy(cam.position); }
}
