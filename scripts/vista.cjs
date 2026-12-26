// Fotografa uma vista com agentes simulados, sem abrir janela. Uso: npx electron scripts/vista.cjs <vista> <pasta> [agentes] [claro|escuro]
// Precisa de um servidor aberto (npm run demo). VISTA_URL troca o endereço; VISTA_ROTEIRO aponta para uma função async (foto, js, espera, win) => {}.
const { app, BrowserWindow } = require("electron"), fs = require("node:fs"), path = require("node:path");
const [nome, pasta, qtd = "17", tema = "claro"] = process.argv.slice(process.argv.findIndex((a) => a.endsWith("vista.cjs")) + 1), url = process.env.VISTA_URL || "http://127.0.0.1:8750/";
if (!/^[a-z]+$/.test(nome || "") || !pasta) { console.log("Uso: npx electron scripts/vista.cjs <vista> <pasta> [agentes] [claro|escuro]"); process.exit(1); }
fs.mkdirSync(pasta, { recursive: true }); app.setPath("userData", path.join(pasta, "_perfil"));
const MONTAR = `
const { Vista } = await import("/static/js/vistas/${nome}.js"), N = ${Number(qtd)};
for (let i = setInterval(() => {}, 1e6); i > 0; i--) { clearInterval(i); clearTimeout(i); } window.__mundo?.cena && (window.__mundo.cena.vivo = false);
(await import("/static/js/aparencia.js")).mudarAparencia({ fundo: "${tema === "escuro" ? "#2A312F" : "#DDE1DC"}" });
document.body.innerHTML = '<div id="v" style="position:fixed;inset:0;background:var(--bg)"></div>';
const nomes = "Odin Thor Freyr Frigg Tyr Heimdall Bragi Iduna Njord Leif Astrid Sigurd Runa Ivar Mimir Saga Kvasir Freya Loki Baldur Skadi Sif Hel Vidar Urd".split(" "), proj = ["Loja Aurora", "Podcast Fjord", "App Drakkar", "Biblioteca de Mimir", "Site do Porto", "Painel Norte"], est = ["trabalhando", "trabalhando", "conversando", "conversando", "precisa", "livre", "papo", "papo", "concluiu", "dormindo", "reuniao", "reuniao", "dormindo", "livre", "trabalhando", "dormindo", "dormindo"], P = Math.max(1, Math.min(proj.length, Math.ceil(N / 5)));
const ag = Array.from({ length: N }, (_, i) => ({ id: "a" + i, numero: i + 1, nome: nomes[i % nomes.length] + (i >= nomes.length ? " " + (1 + Math.floor(i / nomes.length)) : ""), papel: "Desenvolvedor", depto: "d" + (i % 3), espaco: { id: "p" + (i % P), nome: proj[i % P] }, persona: { cores: ["#8A5E3C", "#1F4E79"] }, skills: [], pontos: 0, saldo: 0 }));
const fala = { trabalhando: "Editando um arquivo", conversando: "Conversando", precisa: "Precisa de você", livre: "Livre", papo: "De papo", concluiu: "Terminou", dormindo: "Dormindo", reuniao: "Em reunião" };
window.__v = new Vista(document.getElementById("v"), { escolher: (id) => (window.__escolhido = id), coberto: () => 0 });
window.__pulso = (muda = {}) => { const a = ag.map((g, i) => { const estado = muda[g.id] || est[i % est.length], par = i + 1 < N && est[i % est.length] === est[(i + 1) % est.length] && i % est.length % 2 === 0 ? i + 1 : i - 1; return { id: g.id, estado, texto: fala[estado], ligado: estado !== "dormindo", lugar: "mesa", com: ["conversando", "papo"].includes(estado) && ag[par] ? ag[par].id : null, saldo: 0 }; }); __v.pulso({ hora: 15, noite: false, agentes: a, reunioes: [], eventos: [] }); };
__v.carregar({ agentes: ag, departamentos: [0, 1, 2].map((i) => ({ id: "d" + i, nome: "Setor " + (i + 1), cor: "#8A5E3C" })), loja: [], categorias: [] }); __pulso();`;
app.commandLine.appendSwitch("disable-features", "CalculateNativeWinOcclusion");
app.whenReady().then(async () => {
  const [w, h] = (process.env.TAMANHO || "1600x900").split("x").map(Number), win = new BrowserWindow({ width: w, height: h, x: -4000, y: 0, show: false, frame: false, focusable: false, skipTaskbar: true, webPreferences: { backgroundThrottling: false } }); win.showInactive();
  win.webContents.on("console-message", (e) => { if (["error", "warning"].includes(e.level)) console.log(`[${e.level}]`, e.message.slice(0, 400), e.lineNumber); });
  const espera = (ms) => new Promise((r) => setTimeout(r, ms)), js = (c) => win.webContents.executeJavaScript(`(async()=>{${c}})()`, true), foto = async (n) => { fs.writeFileSync(path.join(pasta, `${n}.png`), (await win.webContents.capturePage()).toPNG()); console.log("foto", n); };
  const prazo = setTimeout(() => { console.log("ERRO: passou de 55 s"); app.exit(1); }, 55000);
  try { await win.loadURL(url); await js(MONTAR); await espera(2500); if (process.env.VISTA_ROTEIRO) await eval(fs.readFileSync(process.env.VISTA_ROTEIRO, "utf-8"))(foto, js, espera, win); else await foto(nome); await js("__v.fechar()"); } catch (e) { console.log("ERRO", e); }
  clearTimeout(prazo); app.exit(0);
});
