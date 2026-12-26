// Voz: microfone com detecção de fala, envio ao serviço local e resposta falada no lugar de onde o agente está.
import { api, authFetch } from "../api.js";

function paraWav(blocos) {
  const n = blocos.reduce((a, b) => a + b.length, 0), v = new DataView(new ArrayBuffer(44 + n * 2)), t = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  t(0, "RIFF"); v.setUint32(4, 36 + n * 2, true); t(8, "WAVEfmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, 16000, true); v.setUint32(28, 32000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); t(36, "data"); v.setUint32(40, n * 2, true);
  let o = 44; for (const b of blocos) for (const x of b) { v.setInt16(o, Math.max(-1, Math.min(1, x)) * 32767, true); o += 2; }
  const u = new Uint8Array(v.buffer); let s = ""; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s);
}

export class VozTela {
  /** op: { ouviu(texto), estado(), fala(id, segundos), posicao(id) -> {vol, pan} } */
  constructor(op) { this.op = op; this.info = { disponivel: false, ligada: false, falar: false, ouvir: false }; this.mic = false; this.gravando = false; this.nivel = 0; this.fila = []; this.livre = true; }
  async atualizar() { try { this.info = await api.get("/api/mundo/voz"); } catch { /* sem servidor */ } this.op.estado(); clearTimeout(this.tm); if (!this.fim && this.info.ligada && !(this.info.falar && this.info.ouvir) && this.info.etapa !== "Com problema") this.tm = setTimeout(() => this.atualizar(), 2000); }
  async ligar() { this.info = await api.post("/api/mundo/voz/ligar"); this.op.estado(); await this.atualizar(); }
  async desligar() { this.pararMic(); this.calar(); this.info = await api.post("/api/mundo/voz/desligar"); this.op.estado(); }

  // ---- ouvir
  async abrirMic() {
    if (this.mic) return; if (this.abertura) return this.abertura;
    try { await (this.abertura = this.abrirDeVez()); } finally { this.abertura = null; }
  }
  async abrirDeVez() {
    const st = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
    this.st = st; this.ctxMic = new AudioContext({ sampleRate: 16000 }); await this.ctxMic.audioWorklet.addModule("/static/js/mundo/captura.worklet.js");
    const f = this.ctxMic.createMediaStreamSource(st), w = new AudioWorkletNode(this.ctxMic, "captura", { numberOfOutputs: 0 }); f.connect(w); w.port.onmessage = (e) => this.bloco(e.data);
    this.ruido = 0.006; this.antes = []; this.blocos = null; this.mic = true; this.op.estado();
  }
  pararMic() { this.st?.getTracks().forEach((t) => t.stop()); this.ctxMic?.close(); this.st = this.ctxMic = null; this.mic = this.gravando = this.apertada = false; this.blocos = null; this.nivel = 0; this.op.estado(); }
  /** Apertar para falar: grava enquanto a tecla estiver presa. */
  async apertar(sim) { this.presa = sim; if (sim) { const jaAberto = this.mic; if (!jaAberto) { this.abrindo = true; this.op.estado(); } try { await this.abrirMic(); } finally { this.abrindo = false; this.op.estado(); } if (!this.presa) { if (!jaAberto) this.pararMic(); throw new Error("O microfone ainda estava abrindo. Segure V e fale quando ele ficar vermelho."); } this.soTecla = !jaAberto || this.soTecla; this.apertada = true; if (!this.blocos) this.comecar(); } else if (this.apertada) { this.apertada = false; this.terminar(); if (this.soTecla) this.pararMic(); } }
  async maosLivres() { if (this.mic) this.pararMic(); else { this.soTecla = false; await this.abrirMic(); } }
  comecar() { this.blocos = [...this.antes]; this.silencio = 0; this.comVoz = 0; this.gravando = true; this.calar(); this.op.estado(); }
  bloco(b) {
    let s = 0; for (const x of b) s += x * x; const r = Math.sqrt(s / b.length); this.nivel = r;
    const tocando = !!this.atual, corte = Math.max(0.012, this.ruido * 3.2) * (tocando ? 2.5 : 1), voz = r > corte;
    if (!this.blocos) { if (!voz) this.ruido += (Math.min(r, 0.03) - this.ruido) * 0.04; this.antes.push(b); if (this.antes.length > 12) this.antes.shift(); this.seg = voz ? (this.seg || 0) + 1 : 0; if (!this.soTecla && this.seg >= 4) this.comecar(); return; }
    this.blocos.push(b); this.comVoz += voz ? 1 : 0; this.silencio = voz ? 0 : this.silencio + 1;
    if ((!this.apertada && this.silencio > 28) || this.blocos.length > 880) this.terminar();
  }
  async terminar() {
    const b = this.blocos, voz = this.comVoz; this.blocos = null; this.antes = []; this.seg = 0; this.gravando = false; this.op.estado(); if (!b || voz < 6) return;
    this.transcrevendo = true; this.op.estado();
    try { const r = await api.post("/api/mundo/voz/ouvir", { wav: paraWav(b) }); if (r.texto) this.op.ouviu(r.texto); } catch (e) { this.op.erro?.(e); } finally { this.transcrevendo = false; this.op.estado(); }
  }

  // ---- falar
  falar(id, texto) { if (!this.info.falar) return false; this.fila.push({ id, texto: texto.replace(/[*_`#>]/g, "").slice(0, 1200) }); void this.tocar(); return true; }
  async tocar() {
    if (this.atual || !this.fila.length) return; const x = (this.atual = this.fila.shift());
    try {
      const r = await authFetch("/api/mundo/voz/falar", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ agente: x.id, texto: x.texto }) }); if (!r.ok) throw new Error((await r.json()).detail || "A voz falhou.");
      const c = (this.ctx ||= new AudioContext()); await c.resume(); const buf = await c.decodeAudioData(await r.arrayBuffer()); if (this.atual !== x) return;
      const s = c.createBufferSource(), g = c.createGain(), p = c.createStereoPanner(); s.buffer = buf; s.connect(p).connect(g).connect(c.destination); this.som = { s, g, p, id: x.id }; this.espaco(); s.start(); this.op.fala(x.id, buf.duration);
      await new Promise((ok) => { s.onended = ok; });
    } catch (e) { this.op.erro?.(e); } finally { if (this.atual === x) { this.som = null; this.atual = null; void this.tocar(); } }
  }
  /** Volume e lado conforme a posição de quem fala em relação à câmera. */
  espaco() { if (!this.som) return; const q = this.op.posicao(this.som.id); this.som.g.gain.value = q.vol; this.som.p.pan.value = q.pan; }
  calar() { this.fila = []; const s = this.som; this.som = null; this.atual = null; if (s) { this.op.fala(s.id, 0); try { s.s.stop(); } catch { /* já parou */ } } }
  fechar() { this.fim = true; clearTimeout(this.tm); this.pararMic(); this.calar(); this.ctx?.close(); }
}
