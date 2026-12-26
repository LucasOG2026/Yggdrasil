/**
 * Voz local: liga sob demanda o serviço resources/voz/voz_mundo.py (Whisper para ouvir, Kokoro para falar). Nada de áudio
 * sai do computador. O serviço só atende em 127.0.0.1, com senha sorteada a cada execução, e desliga sozinho sem uso.
 */
import { spawn, type ChildProcess } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { BadRequest, Conflict } from "../../core/errors";
import { CLI_DIR, DATA_DIR } from "../../core/paths";
import type { Persona } from "./persona";

export class Voz {
  python = process.env.YGG_VOZ_PYTHON || path.join(DATA_DIR, "voz", "venv", "Scripts", "python.exe");
  hf = process.env.YGG_VOZ_HF || path.join(DATA_DIR, "voz", "hf");
  script = path.join(path.dirname(CLI_DIR), "voz", "voz_mundo.py");
  porta = Number(process.env.YGG_VOZ_PORT || 8742);
  private senha = crypto.randomBytes(24).toString("hex");
  private proc: ChildProcess | null = null;
  private erro = "";

  disponivel(): boolean { return fs.existsSync(this.python) && fs.existsSync(this.script); }

  async info(): Promise<Record<string, unknown>> {
    const base = { disponivel: this.disponivel(), ligada: !!this.proc, erro: this.erro };
    if (!this.proc) return { ...base, falar: false, ouvir: false };
    try { return { ...base, ...(await (await this.chamar("GET", "/info", undefined, 3000)).json() as object) }; } catch { return { ...base, falar: false, ouvir: false }; }
  }

  ligar(): void {
    if (this.proc) return;
    if (!this.disponivel()) throw new Conflict("A voz é opcional e ainda não foi instalada. Veja docs/voz.md.");
    this.erro = "";
    const cache = process.env.YGG_VOZ_MODELOS || path.join(DATA_DIR, "voz", "modelos");
    fs.mkdirSync(cache, { recursive: true });
    const p = spawn(this.python, ["-u", this.script, "--porta", String(this.porta), "--modelos", cache], {
      windowsHide: true, stdio: ["ignore", "ignore", "pipe"],
      env: { ...process.env, HF_HOME: this.hf, HF_HUB_DISABLE_SYMLINKS_WARNING: "1", PYTHONIOENCODING: "utf-8", YGG_VOZ_SENHA: this.senha },
    });
    this.proc = p;
    let log = "";
    p.stderr!.setEncoding("utf-8").on("data", (d) => { log = (log + d).slice(-2000); });
    p.on("error", (e) => { this.erro = e.message; this.proc = null; });
    p.on("exit", (c) => { if (this.proc === p) this.proc = null; if (c) this.erro = log.trim().split("\n").pop()?.slice(0, 200) || `saiu com código ${c}`; });
  }

  desligar(): void { const p = this.proc; this.proc = null; p?.kill(); }

  private chamar(metodo: string, rota: string, corpo?: BodyInit, ms = 60_000, tipo = "application/json"): Promise<Response> {
    return fetch(`http://127.0.0.1:${this.porta}${rota}`, { method: metodo, body: corpo, signal: AbortSignal.timeout(ms),
      headers: { "X-Ygg-Voz": this.senha, ...(corpo ? { "Content-Type": tipo } : {}) } });
  }

  async falar(texto: string, voz: Persona["voz"]): Promise<Buffer> {
    if (!this.proc) throw new Conflict("A voz está desligada.");
    const r = await this.chamar("POST", "/falar", JSON.stringify({ texto: texto.slice(0, 1500), ...voz }));
    if (!r.ok) throw new Conflict(((await r.json().catch(() => ({}))) as any).erro || "A voz não respondeu.");
    return Buffer.from(await r.arrayBuffer());
  }

  async ouvir(wav: Buffer): Promise<string> {
    if (!this.proc) throw new Conflict("A voz está desligada.");
    if (wav.length < 3200 || wav.subarray(0, 4).toString("latin1") !== "RIFF") throw new BadRequest("Áudio inválido.");
    const r = await this.chamar("POST", "/ouvir", new Uint8Array(wav), 60_000, "audio/wav");
    const j = await r.json() as any;
    if (!r.ok) throw new Conflict(j.erro || "Não consegui ouvir.");
    return String(j.texto || "");
  }
}
