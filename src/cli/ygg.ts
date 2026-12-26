/**
 * CLI `ygg` dos agentes no Yggdrasil. Só módulos nativos do Node.
 * Roda com o Node embutido no Electron (ELECTRON_RUN_AS_NODE=1) ou com um Node instalado.
 * Identidade: YGG_TERMINAL_ID + YGG_AGENT_KEY (definidos pelo Yggdrasil em cada terminal).
 */
const URL_BASE = (process.env.YGG_URL || "http://127.0.0.1:8740").replace(/\/+$/, "");
const TID = process.env.YGG_TERMINAL_ID || "";
const KEY = process.env.YGG_AGENT_KEY || "";

class Exit extends Error { constructor(public code: number, msg = "") { super(msg); } }

async function call(path: string, body?: unknown, timeoutS = 40): Promise<any> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutS * 1000);
  let res: Response;
  try {
    res = await fetch(URL_BASE + path, {
      method: body !== undefined ? "POST" : "GET",
      headers: { "Content-Type": "application/json", "X-Ygg-Agent": `${TID}:${KEY}` },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: ctl.signal,
    });
  } catch (e: any) {
    throw new Exit(1, `ygg: Yggdrasil não respondeu em ${URL_BASE} (${e?.cause?.code || e?.name || e}). Rode \`ygg debug\`.`);
  } finally {
    clearTimeout(timer);
  }
  const text = await res.text();
  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try { detail = JSON.parse(text).detail || detail; } catch { /* corpo não-JSON */ }
    throw new Exit(1, `ygg: ${detail}`);
  }
  try { return text ? JSON.parse(text) : {}; } catch { return {}; }
}

function readStdin(): Promise<string> {
  if (process.stdin.isTTY) return Promise.resolve("");
  return new Promise((resolve) => {
    let data = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (c) => { data += c; });
    process.stdin.on("end", () => resolve(data));
    process.stdin.on("error", () => resolve(data));
  });
}

/** Chamado pelos hooks do Claude Code. Nunca falha: um hook com erro não pode travar o agente. */
async function hook(event: string): Promise<number> {
  let payload: unknown = {};
  try { const raw = await readStdin(); payload = raw.trim() ? JSON.parse(raw) : {}; } catch { payload = {}; }
  if (!TID || !KEY) return 0;
  try {
    const r = await call("/agent-api/hook", { event, payload }, 10);
    if (r?.output) process.stdout.write(String(r.output));
  } catch { /* silencioso */ }
  return 0;
}

async function debug(): Promise<number> {
  console.log(`YGG_URL=${URL_BASE}`);
  console.log(`YGG_TERMINAL_ID=${TID || "(ausente)"}`);
  console.log(`YGG_AGENT_KEY=${KEY ? "definida" : "(ausente)"}`);
  console.log(`node=${process.execPath}`);
  if (!TID || !KEY) {
    console.log("Diagnóstico: este shell não foi aberto pelo Yggdrasil (variáveis ausentes).");
    return 1;
  }
  const r = await call("/agent-api/cmd", { argv: ["list"] });
  console.log("Conexão com o Yggdrasil: ok");
  console.log(r?.output ?? "");
  return 0;
}

interface Ask { id?: string; name: string; error?: string }

async function waitAsks(asks: Ask[], timeout: number | null, batch: boolean): Promise<number> {
  const deadline = timeout ? Date.now() / 1000 + timeout : null;
  const results: Record<string, { name: string; output?: string; error?: string }> = {};
  const pending = asks.filter((a) => a.id);
  for (const a of asks) if (!a.id) results[a.name] = { name: a.name, error: a.error || "falhou" };
  while (pending.length) {
    if (deadline && Date.now() / 1000 > deadline) {
      for (const a of pending) results[a.name] = { name: a.name, error: "tempo esgotado; o agente continua trabalhando. Use `ygg check`." };
      break;
    }
    for (const a of [...pending]) {
      const left = !deadline ? 25 : Math.max(1, Math.min(25, deadline - Date.now() / 1000));
      const wait = (left / Math.max(1, pending.length)).toFixed(1);
      const r = await call(`/agent-api/ask/${a.id}?wait=${wait}`, undefined, left + 15);
      if (r?.status === "done" || r?.status === "error") {
        results[a.name] = r.status === "done" ? { name: a.name, output: r.output ?? "" } : { name: a.name, error: r.error ?? "" };
        pending.splice(pending.indexOf(a), 1);
      }
    }
  }
  if (batch) {
    console.log(JSON.stringify(asks.map((a) => results[a.name]), null, 2));
    return 0;
  }
  const res = results[asks[0].name];
  if (res.error !== undefined) { console.error(`ygg: ${res.error}`); return 1; }
  console.log(res.output);
  return 0;
}

async function main(argv: string[]): Promise<number> {
  if (argv[0] === "hook") return hook(argv[1] || "");
  if (argv[0] === "debug") return debug();
  if (!TID || !KEY) {
    console.error("ygg: esta CLI só funciona dentro de um terminal do Yggdrasil.");
    return 2;
  }
  const r = await call("/agent-api/cmd", { argv }, 120);
  if (r?.asks?.length) return waitAsks(r.asks, r.timeout ?? null, !!r.batch);
  if (r?.output) console.log(r.output);
  return 0;
}

process.on("SIGINT", () => process.exit(130));
main(process.argv.slice(2)).then(
  (code) => process.exit(code),
  (err) => {
    if (err instanceof Exit) { if (err.message) console.error(err.message); process.exit(err.code); }
    console.error(`ygg: ${err?.message || err}`);
    process.exit(1);
  },
);
