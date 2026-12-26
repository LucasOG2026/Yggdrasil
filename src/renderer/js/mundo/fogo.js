// Chamas dos braseiros e fumaça das chaminés. A fumaça só sobe do salão onde alguém está trabalhando de verdade.
import { T } from "./malha.js";

export class Fogo {
  constructor(planta, tempo) {
    this.raiz = new T.Group(); this.t = tempo; this.braseiros = planta.moveis.filter((o) => o.t === "braseiro").map((o, i) => ({ x: o.x, z: o.z, n: i }));
    const N = this.braseiros.length, u = { uT: tempo, uV: { value: 1 } }; this.u = u; this.aticado = new T.InstancedBufferAttribute(new Float32Array(Math.max(1, N)), 1); this.aticado.setUsage(T.DynamicDrawUsage);
    // chamas: um plano por braseiro, sempre virado para a câmera, com a forma feita no shader
    const g = new T.InstancedBufferGeometry().copy(new T.PlaneGeometry(1, 1).translate(0, 0.5, 0)); g.instanceCount = N; g.setAttribute("aP", new T.InstancedBufferAttribute(new Float32Array(this.braseiros.flatMap((p) => [p.x, 1.02, p.z, p.n])), 4)); g.setAttribute("aA", this.aticado);
    this.chamas = new T.Mesh(g, new T.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: u,
      vertexShader: "attribute vec4 aP; attribute float aA; varying vec2 vU; varying float vN, vA; void main(){ vU = uv; vN = aP.w; vA = aA; vec4 c = modelViewMatrix * vec4(aP.xyz, 1.0); vec3 cima = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz), lado = normalize(cross(cima, vec3(0.0, 0.0, 1.0))); c.xyz += lado * position.x * (.95 + aA * .7) + cima * position.y * (1.35 + aA * 1.9); gl_Position = projectionMatrix * c; }",
      fragmentShader: `varying vec2 vU; varying float vN, vA; uniform float uT, uV;
float r2(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); } float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(r2(i), r2(i+vec2(1,0)), f.x), mix(r2(i+vec2(0,1)), r2(i+1.0), f.x), f.y); }
void main(){ float t = uT * 1.7 + vN * 13.0; vec2 p = vU; p.x += (n2(vec2(p.y * 3.0 - t * 1.6, vN)) - .5) * .5 * p.y; float n = n2(vec2(p.x * 5.0 + vN, p.y * 3.2 - t * 2.4)) * .65 + n2(vec2(p.x * 11.0, p.y * 7.0 - t * 4.0)) * .35;
float corpo = 1.0 - abs(p.x - .5) * 2.0 / max(.05, .92 * pow(1.0 - p.y, .75)); float f = smoothstep(.0, .55, corpo + n * .75 - .55 - p.y * .35) * smoothstep(1.0, .55, p.y) * smoothstep(0.0, .06, p.y);
vec3 c = mix(vec3(1.0, .20, .03), vec3(1.0, .72, .22), smoothstep(.25, .95, f * (1.15 - p.y))); gl_FragColor = vec4(c, smoothstep(.15, .55, f)); 
#include <tonemapping_fragment>
#include <colorspace_fragment>
}` })); this.chamas.frustumCulled = false; this.chamas.userData.semAO = true; this.raiz.add(this.chamas);
    // fumaça: seis novelos por chaminé, que crescem e somem ao subir
    this.saidas = planta.predios.filter((p) => p.fumo).map((p) => ({ id: p.id, ...p.fumo, quer: 0, k: 0 })); this.fumo = new T.InstancedMesh(new T.IcosahedronGeometry(1, 1), new T.MeshLambertMaterial({ color: "#DDE1DC", flatShading: true }), Math.max(1, this.saidas.length * 6)); this.fumo.frustumCulled = false; this.fumo.visible = false; this.fumo.userData.semAO = true; this.obj = new T.Object3D(); this.raiz.add(this.fumo);
  }
  aticar(i) { this.aticado.array[i] = 1.6; this.aticado.needsUpdate = true; }
  /** `ids`: salões com alguém trabalhando agora. */
  fumegar(ids) { for (const s of this.saidas) s.quer = ids.has(s.id) ? 1 : 0; }
  passo(dt, noite, coberto) {
    const t = this.t.value, arr = this.aticado.array; let mexeu = false; for (let i = 0; i < arr.length; i++) if (arr[i] > 0) { arr[i] = Math.max(0, arr[i] - dt * 0.45); mexeu = true; } if (mexeu) this.aticado.needsUpdate = true; this.u.uV.value = 0.75 + noite * 0.25;
    let algum = false; const o = this.obj; this.saidas.forEach((s, n) => { s.k += (s.quer - s.k) * Math.min(1, dt * 0.8); if (s.k > 0.01) algum = true; for (let i = 0; i < 6; i++) { const f = (t * 0.11 + i / 6 + n * 0.37) % 1, e = s.k * (0.35 + f * 1.15) * Math.min(1, (1 - f) * 3); o.position.set(s.x + f * f * 3.4 + Math.sin(i * 2.1 + n) * 0.25, s.y + f * 7.5, s.z + f * 1.2); o.rotation.set(i, t * 0.2 + i, n); o.scale.setScalar(Math.max(0.001, e)); o.updateMatrix(); this.fumo.setMatrixAt(n * 6 + i, o.matrix); } });
    this.fumo.visible = algum && coberto; if (this.fumo.visible) this.fumo.instanceMatrix.needsUpdate = true;
  }
}
