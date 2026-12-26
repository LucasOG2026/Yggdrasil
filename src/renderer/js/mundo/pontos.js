// Lugares que respondem: a pessoa passa o mouse, clica ou aperta E de perto. Cada ação mostra algo real ou é enfeite declarado.
import { T } from "./malha.js";

/** Textos próprios: o sentido tradicional de cada runa, em uma frase. */
export const RUNAS = [
  { s: "ᚠ", nome: "Fehu", t: "Riqueza que circula. O que você reparte com a equipe volta maior." },
  { s: "ᚨ", nome: "Ansuz", t: "A palavra e o conselho. Antes de fazer, pergunte a quem sabe." },
  { s: "ᚱ", nome: "Raidho", t: "A viagem. Todo projeto grande é uma estrada feita em etapas." },
  { s: "ᛃ", nome: "Jera", t: "A colheita. Trabalho bem plantado tem hora certa para dar fruto." },
];
const caixa = (p, alto) => new T.Box3(new T.Vector3(p.x0, 0, p.z0), new T.Vector3(p.x1, alto, p.z1));

/** Lista os lugares da planta. `perto`: distância em metros para a tecla E; `caixa` ou `raio`: o que o mouse acerta. */
export function lugares(planta, costaPonte) {
  const L = [{ id: "arvore", nome: "Yggdrasil", dica: "Tocar a árvore", x: 0, y: 9, z: 0, raio: 3.6, alto: 24, perto: 8.4, aro: 6.4 }, { id: "poco", nome: "Poço de Urd", dica: "Ver o que já foi feito", x: 0, y: 0.4, z: 5, raio: 1.5, perto: 0, aro: 6.2, ax: 0, az: 0 }];
  let r = 0, b = 0, s = 0; for (const o of planta.moveis) {
    if (o.t === "runa") { const i = r++ % RUNAS.length; L.push({ id: `runa:${i}`, nome: "Pedra rúnica", dica: "Ler a runa", x: o.x, y: 1.2, z: o.z, raio: 1.35, perto: 3, aro: 1.5 }); }
    if (o.t === "braseiro") L.push({ id: `fogo:${b++}`, nome: "Braseiro", dica: "Atiçar o fogo", x: o.x, y: 1, z: o.z, raio: 0.75, perto: 1.7, aro: 0.9 });
    if (o.t === "banco") L.push({ id: `banco:${s++}`, nome: "Banco", dica: "Sentar", x: o.x, y: 0.5, z: o.z, raio: 0.9, perto: 1.7, aro: 1.2, r: o.r, soAndando: true });
  }
  const P = { loja: "Abrir a loja", galeria: "Ver o placar", reunioes: "Marcar uma reunião", residencial: "Ver meu quarto", operacoes: "Abrir a biblioteca de skills" };
  for (const p of planta.predios) L.push({ id: `predio:${p.id}`, predio: p, nome: p.mito || p.nome, dica: P[p.id] || "Olhar por dentro", x: p.porta[0], y: 1.6, z: p.porta[1], caixa: caixa(p, 6), perto: P[p.id] ? 2.6 : 0, soDeCima: !P[p.id] });
  for (const q of planta.reinos) L.push({ id: `reino:${q.id}`, reino: q, nome: q.nome, dica: `${q.agentes.length} ${q.agentes.length === 1 ? "agente" : "agentes"}`, x: q.x, y: q.y + 1.5, z: q.z, raio: 5.2, perto: 0 });
  L.push({ id: "ponte", nome: "Bifröst", dica: "Tocar o Gjallarhorn", ...costaPonte, y: 4.5, raio: 4.6, perto: 6.5, aro: 5 });
  return L;
}
const v = new T.Vector3();
/** O lugar sob o raio do mouse, do mais perto da câmera. Coisas pequenas ganham dos prédios. */
export function mirar(lista, raio, extra, andando) {
  let m = null; for (const l of lista) { if (andando ? l.soDeCima : l.soAndando) continue; let d; if (l.caixa) { const p = raio.ray.intersectBox(l.caixa, v); if (!p) continue; d = p.distanceTo(raio.ray.origin) + 8; } else { v.set(l.x, l.alto ? Math.min(l.alto, Math.max(1, raio.ray.at(Math.hypot(l.x - raio.ray.origin.x, l.z - raio.ray.origin.z), new T.Vector3()).y)) : l.y, l.z); if (raio.ray.distanceSqToPoint(v) > l.raio * l.raio) continue; d = v.distanceTo(raio.ray.origin); } if (d < (m?.d ?? extra)) m = { l, d }; } return m?.l || null;
}
export const aoAlcance = (lista, p) => { let m = null; for (const l of lista) { if (!l.perto) continue; const d = Math.hypot(l.x - p.x, l.z - p.z) - (l.id === "arvore" ? 0 : 0); if (d < l.perto && (!m || d / l.perto < m.d)) m = { l, d: d / l.perto }; } return m?.l || null; };

/** Aro claro no chão que mostra o que está sob o mouse ou ao alcance. */
export class Aro {
  constructor(tempo) {
    this.u = { uT: tempo, uK: { value: 0 }, uC: { value: new T.Color("#F0F2EE") }, uQ: { value: 0 }, uP: { value: new T.Vector2(1, 1) } };
    this.o = new T.Mesh(new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new T.ShaderMaterial({ transparent: true, depthWrite: false, depthTest: true, uniforms: this.u, vertexShader: "varying vec2 vU; void main(){ vU = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: "varying vec2 vU; uniform float uT, uK, uQ; uniform vec2 uP; uniform vec3 uC; void main(){ float a; if (uQ > .5) { vec2 m = (1.0 - abs(vU)) * uP * .5; float b = min(m.x, m.y); a = smoothstep(.0, .12, b) * (smoothstep(.55, .2, b) + .35 * smoothstep(2.4, .0, b)); } else { float r = length(vU); a = smoothstep(.78, .86, r) * smoothstep(1.0, .92, r); } a *= uK; gl_FragColor = vec4(uC, min(a, .85)); }" })); this.o.visible = false; this.o.renderOrder = 3; this.o.userData.semAO = true;
  }
  passo(l, dt) {
    if (l) { const c = l.caixa, w = c ? c.max.x - c.min.x + 2.4 : (l.aro || 0) * 2, d = c ? c.max.z - c.min.z + 2.4 : w; if (this.id !== l.id) { this.id = l.id; this.u.uK.value = 0; this.u.uQ.value = c ? 1 : 0; this.u.uP.value.set(w, d); this.o.position.set(c ? (c.min.x + c.max.x) / 2 : l.ax ?? l.x, 0.13, c ? (c.min.z + c.max.z) / 2 : l.az ?? l.z); this.o.scale.set(w || 0.01, 1, d || 0.01); } }
    this.u.uK.value += ((l ? 1 : 0) - this.u.uK.value) * Math.min(1, dt * 12); this.o.visible = this.u.uK.value > 0.02 && !!(this.o.scale.x > 0.02);
  }
}

/** Trompa sintetizada na hora: duas notas graves com sopro. Só toca quando a pessoa pede. */
export function trompa() {
  const c = (trompa.c ||= new AudioContext()); void c.resume(); const s = c.createGain(), f = c.createBiquadFilter(), t = c.currentTime; f.type = "lowpass"; f.frequency.setValueAtTime(260, t); f.frequency.linearRampToValueAtTime(900, t + 0.9); f.frequency.linearRampToValueAtTime(300, t + 3.2); s.gain.setValueAtTime(0, t); s.gain.linearRampToValueAtTime(0.16, t + 0.25); s.gain.setValueAtTime(0.16, t + 2.2); s.gain.exponentialRampToValueAtTime(0.0008, t + 3.6); f.connect(s).connect(c.destination);
  for (const [k, g] of [[1, 1], [1.004, 0.7], [2.001, 0.25]]) { const o = c.createOscillator(), a = c.createGain(); o.type = "sawtooth"; o.frequency.setValueAtTime(98 * k, t); o.frequency.setValueAtTime(98 * k, t + 1.1); o.frequency.linearRampToValueAtTime(146.8 * k, t + 1.25); a.gain.value = g; o.connect(a).connect(f); o.start(t); o.stop(t + 3.7); }
}
