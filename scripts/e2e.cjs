// Teste ponta a ponta contra um Yggdrasil em execução: cria um terminal PowerShell e roda `ygg list` dentro dele.
// Uso: node scripts/e2e.cjs [porta]   (padrão: 8740)
const WebSocket = require("ws");
const port = Number(process.argv[2] || 8740);
const base = `http://127.0.0.1:${port}`;

(async () => {
  const html = await (await fetch(base + "/")).text();
  const token = /ygg-token" content="([^"]+)"/.exec(html)[1];
  const H = { "X-Ygg-Token": token, "Content-Type": "application/json" };
  const api = async (m, p, b) => {
    const r = await fetch(base + p, { method: m, headers: H, body: b && JSON.stringify(b) });
    const j = await r.json();
    if (!r.ok) throw new Error(`${m} ${p} -> ${r.status} ${JSON.stringify(j)}`);
    return j;
  };

  const state = await api("GET", "/api/ygg/state");
  console.log(`workspaces: ${state.workspaces.length} -> ${state.workspaces.map((w) => w.name).join(", ")}`);

  const { doc, rev } = await api("POST", "/api/ygg/workspaces", { name: "E2E Teste" });
  const tid = require("node:crypto").randomUUID();
  doc.nodes = [{ id: tid, type: "terminal", kind: "powershell", title: "Sonda", x: 0, y: 0, w: 600, h: 400 }];
  await api("PUT", `/api/ygg/workspaces/${doc.id}`, { doc, rev });
  await api("POST", `/api/ygg/terminals/${tid}/start`, { cols: 120, rows: 30 });

  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws/ygg/terminals/${tid}?token=${encodeURIComponent(token)}`,
    { headers: { Origin: base } });
  let out = "";
  ws.on("message", (m) => { const x = JSON.parse(m); if (x.t === "o") out += x.d; if (x.t === "hello") out += x.scrollback || ""; });
  await new Promise((r) => ws.on("open", r));
  await new Promise((r) => setTimeout(r, 2500));
  ws.send(JSON.stringify({ t: "i", d: "ygg list\r" }));
  const t0 = Date.now();
  const mark = out.length;
  while (Date.now() - t0 < 20000 && !/Sonda|ygg:|Conectad|Workspace/i.test(out.slice(mark))) {
    await new Promise((r) => setTimeout(r, 300));
  }
  await new Promise((r) => setTimeout(r, 1500));
  const tail = out.slice(mark).replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "").replace(/\x1b\][^\x07]*\x07/g, "");
  console.log("---- saída de `ygg list` no terminal ----");
  console.log(tail.split(/\r?\n/).filter((l) => l.trim()).slice(0, 30).join("\n"));
  ws.close();
  await api("POST", `/api/ygg/terminals/${tid}/kill`);
  const nonce = (await api("POST", "/api/confirm", { action: "yggdrasil_delete_workspace", target: doc.id })).nonce;
  await api("POST", `/api/ygg/workspaces/${doc.id}/delete`, { nonce });
  console.log("workspace de teste removido");
  process.exit(0);
})().catch((e) => { console.error("FALHOU:", e.message); process.exit(1); });
