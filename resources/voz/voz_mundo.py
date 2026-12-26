"""Voz do mundo do Yggdrasil: ouvir (Whisper) e falar (Kokoro), tudo local.

Precisa de um Python com torch, transformers e kokoro instalados. Atende só em
127.0.0.1 e exige o cabeçalho X-Ygg-Voz. Encerra depois de 30 minutos sem uso, para liberar a placa de vídeo.
"""
import argparse, io, json, os, threading, time, wave
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import numpy as np

SENHA = os.environ["YGG_VOZ_SENHA"]
OUVIDO = "openai/whisper-large-v3-turbo"
ESTADO = {"falar": False, "ouvir": False, "etapa": "Iniciando", "erros": []}
TRAVA = threading.Lock()
ULTIMO = [time.time()]
OBJ = {}


def carregar(modelos):
    import torch
    gpu = torch.cuda.is_available()
    try:
        ESTADO["etapa"] = "Carregando a fala"
        from kokoro import KPipeline
        OBJ["kokoro"] = KPipeline(lang_code="p", repo_id="hexgrad/Kokoro-82M")
        falar({"texto": "Olá."})  # aquece: a primeira fala leva vários segundos
        ESTADO["falar"] = True
    except Exception as e:
        ESTADO["erros"].append(f"fala: {e}"[:200])
    try:
        ESTADO["etapa"] = "Carregando a audição (na primeira vez baixa 1,6 GB)"
        from transformers import AutoModelForSpeechSeq2Seq, AutoProcessor
        tipo = torch.float16 if gpu else torch.float32
        OBJ["proc"] = AutoProcessor.from_pretrained(OUVIDO, cache_dir=modelos)
        OBJ["whisper"] = AutoModelForSpeechSeq2Seq.from_pretrained(
            OUVIDO, cache_dir=modelos, dtype=tipo, low_cpu_mem_usage=True, use_safetensors=True).to("cuda" if gpu else "cpu")
        OBJ["tipo"] = tipo
        e = OBJ["proc"](np.zeros(16000, dtype=np.float32), sampling_rate=16000, return_tensors="pt")
        with torch.inference_mode():
            OBJ["whisper"].generate(e.input_features.to(OBJ["whisper"].device, tipo), language="portuguese", task="transcribe", max_new_tokens=5)
        ESTADO["ouvir"] = True
    except Exception as e:
        ESTADO["erros"].append(f"audição: {e}"[:200])
    ESTADO["etapa"] = "Pronta" if ESTADO["falar"] and ESTADO["ouvir"] else "Com problema"


def falar(d):
    k = OBJ["kokoro"]
    base = str(d.get("base") or "pf_dora")
    voz = k.load_voice(base if base in ("pf_dora", "pm_alex", "pm_santa") else "pf_dora")
    outra, peso = str(d.get("mistura") or ""), max(0.0, min(0.45, float(d.get("peso") or 0)))
    if outra.replace("_", "").isalnum() and peso:
        try:
            voz = voz * (1 - peso) + k.load_voice(outra) * peso
        except Exception:
            pass  # sem o timbre extra, usa a voz base
    ritmo = max(0.8, min(1.25, float(d.get("ritmo") or 1)))
    partes = [np.asarray(a.cpu() if hasattr(a, "cpu") else a) for _, _, a in k(str(d["texto"]), voice=voz, speed=ritmo)]
    pcm = (np.clip(np.concatenate(partes), -1, 1) * 32767).astype("<i2")
    b = io.BytesIO()
    with wave.open(b, "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(24000); w.writeframes(pcm.tobytes())
    return b.getvalue()


def ouvir(dados):
    import torch
    with wave.open(io.BytesIO(dados)) as w:
        if w.getframerate() != 16000 or w.getnchannels() != 1 or w.getsampwidth() != 2:
            raise ValueError("esperava WAV mono de 16 kHz")
        som = np.frombuffer(w.readframes(w.getnframes()), "<i2").astype(np.float32) / 32768
    if len(som) < 4800 or float(np.sqrt(np.mean(som ** 2))) < 0.003:
        return ""  # silêncio: o Whisper inventaria texto
    m = OBJ["whisper"]
    e = OBJ["proc"](som[: 16000 * 30], sampling_rate=16000, return_tensors="pt")
    with torch.inference_mode():
        ids = m.generate(e.input_features.to(m.device, OBJ["tipo"]), language="portuguese", task="transcribe", max_new_tokens=400)
    return OBJ["proc"].batch_decode(ids, skip_special_tokens=True)[0].strip()


class H(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def responder(self, codigo, corpo, tipo="application/json"):
        if not isinstance(corpo, bytes):
            corpo = json.dumps(corpo, ensure_ascii=False).encode()
        self.send_response(codigo)
        self.send_header("Content-Type", tipo)
        self.send_header("Content-Length", str(len(corpo)))
        self.end_headers()
        self.wfile.write(corpo)

    def tratar(self):
        if self.headers.get("X-Ygg-Voz") != SENHA:
            return self.responder(403, {"erro": "sem permissão"})
        if self.path == "/info":
            return self.responder(200, ESTADO)
        ULTIMO[0] = time.time()
        dados = self.rfile.read(min(int(self.headers.get("Content-Length") or 0), 8_000_000))
        try:
            if self.path == "/falar":
                if not ESTADO["falar"]:
                    return self.responder(409, {"erro": "A fala ainda está carregando."})
                with TRAVA:
                    return self.responder(200, falar(json.loads(dados)), "audio/wav")
            if self.path == "/ouvir":
                if not ESTADO["ouvir"]:
                    return self.responder(409, {"erro": "A audição ainda está carregando."})
                with TRAVA:
                    return self.responder(200, {"texto": ouvir(dados)})
            self.responder(404, {"erro": "rota"})
        except Exception as e:
            self.responder(500, {"erro": str(e)[:200]})

    do_GET = do_POST = tratar


def vigiar():
    while time.time() - ULTIMO[0] < 1800:
        time.sleep(20)
    os._exit(0)


if __name__ == "__main__":
    a = argparse.ArgumentParser()
    a.add_argument("--porta", type=int, required=True)
    a.add_argument("--modelos", required=True)
    a = a.parse_args()
    s = ThreadingHTTPServer(("127.0.0.1", a.porta), H)
    threading.Thread(target=carregar, args=(a.modelos,), daemon=True).start()
    threading.Thread(target=vigiar, daemon=True).start()
    s.serve_forever()
