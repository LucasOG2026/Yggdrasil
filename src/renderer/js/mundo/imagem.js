// Qualidade do desenho e ajuste automático. Sem efeitos por cima da imagem: a luz e a sombra vêm só da cena.
/** ponto: pixels por pixel de tela; sombra: tamanho do mapa; cada: quadros entre atualizações da sombra; vida: quantidade de neve. */
export const NIVEIS = { leve: { ponto: 0.8, sombra: 1024, cada: 8, vida: 0.4 }, media: { ponto: 1, sombra: 2048, cada: 4, vida: 0.7 }, alta: { ponto: 1.75, sombra: 4096, cada: 3, vida: 1 } };
const ORDEM = ["leve", "media", "alta"];

export class Imagem {
  constructor(r, cena, cam, aoTrocar) { this.r = r; this.cena = cena; this.cam = cam; this.aoTrocar = aoTrocar; this.w = this.h = 1; this.soma = this.n = 0; this.escolher("auto"); }
  /** `q`: "auto" ou um dos níveis. No automático começa em "media", desce se engasgar e sobe se a placa tiver folga. */
  escolher(q) { this.auto = !NIVEIS[q]; this.teto = 2; this.usar(this.auto ? "media" : q); }
  usar(nome) { this.custo = 0; this.nome = nome; this.v = NIVEIS[nome]; this.tamanho(this.w, this.h); this.aoTrocar?.(this.v, nome); }
  tamanho(w, h) { this.w = w; this.h = h; this.r.setPixelRatio(this.nome === "leve" ? this.v.ponto : Math.min(this.v.ponto, Math.max(1, devicePixelRatio))); this.r.setSize(w, h); }
  desenhar() { this.r.render(this.cena, this.cam); }
  /** Tempo real da placa de vídeo, quando o navegador permite medir. */
  cronometrar(f) {
    const g = this.r.getContext(), x = (this.ext ??= g.getExtension("EXT_disjoint_timer_query_webgl2") || false); if (!x || !this.auto) { f(); return; }
    if (this.q) { if (g.getQueryParameter(this.q, g.QUERY_RESULT_AVAILABLE)) { if (!g.getParameter(x.GPU_DISJOINT_EXT)) { const ms = g.getQueryParameter(this.q, g.QUERY_RESULT) / 1e6; this.custo = this.custo ? this.custo * 0.9 + ms * 0.1 : ms; } g.deleteQuery(this.q); this.q = null; } f(); return; }
    this.q = g.createQuery(); g.beginQuery(x.TIME_ELAPSED_EXT, this.q); f(); g.endQuery(x.TIME_ELAPSED_EXT);
  }
  /** Mede uma janela de quadros e só então decide: um engasgo isolado não muda a qualidade. */
  medir(ms) {
    if (!this.auto || ms > 250) return; this.soma += ms; if (++this.n < 90) return; const m = this.soma / this.n, i = ORDEM.indexOf(this.nome); this.soma = this.n = 0; this.media = m;
    if (m > 26 && i > 0) { this.teto = i - 1; this.usar(ORDEM[i - 1]); } else if (this.custo && this.custo < 4 && i < this.teto) this.usar(ORDEM[i + 1]);
  }
}
