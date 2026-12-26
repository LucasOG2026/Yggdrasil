// Sobe o Yggdrasil com dados de exemplo, sem tocar nos seus. Nada aqui liga agentes nem gasta tokens.
// Uso: npm run demo            (abre em http://127.0.0.1:8750)
//      YGG_HORA=22 npm run demo  (fixa a hora do mundo; útil para ver a noite)
const fs = require("node:fs"), os = require("node:os"), path = require("node:path"), { randomUUID } = require("node:crypto");
const pasta = process.env.YGG_DATA_DIR || path.join(os.tmpdir(), "yggdrasil-demo");
process.env.YGG_DATA_DIR = pasta; process.env.YGG_PORT ||= "8750"; process.env.YGG_IMPORTAR_DE ||= path.join(pasta, "sem-origem");

const EQUIPES = {
  "Loja Aurora": ["#1F4E79", [["Odin", "Coordenador do projeto"], ["Thor", "Desenvolvedor back-end"], ["Freyr", "Desenvolvedor front-end"], ["Frigg", "Design de telas"], ["Tyr", "Revisor de testes"], ["Heimdall", "Segurança e LGPD"]]],
  "Podcast Fjord": ["#9E2B25", [["Bragi", "Roteirista de vídeo"], ["Iduna", "Copywriter e SEO"], ["Njord", "Distribuição de conteúdo"]]],
  "App Drakkar": ["#365E32", [["Leif", "Coordenador do projeto"], ["Astrid", "Desenvolvedora de API"], ["Sigurd", "Desenvolvedor de banco de dados"], ["Runa", "Design de interface UX"], ["Ivar", "Qualidade e testes"]]],
  "Biblioteca de Mimir": ["#7A5C86", [["Mimir", "Curador de skills"], ["Saga", "Organizer do workspace"], ["Kvasir", "Desenvolvedor de IA"]]],
};
if (!fs.existsSync(path.join(pasta, "workspaces"))) {
  const papeis = {}, agora = new Date().toISOString(); fs.mkdirSync(path.join(pasta, "workspaces"), { recursive: true }); fs.mkdirSync(path.join(pasta, "items"), { recursive: true });
  Object.entries(EQUIPES).forEach(([nome, [cor, gente]], w) => {
    const dir = path.join(pasta, "projetos", nome); fs.mkdirSync(dir, { recursive: true });
    const nodes = gente.map(([title, papel], i) => { const r = randomUUID(); papeis[r] = { id: r, name: papel, prompt: `Você é ${papel} do projeto ${nome}.`, createdAt: agora, updatedAt: agora }; return { id: randomUUID(), type: "terminal", kind: "claude", command: "claude", title, cwd: dir, roleId: r, isManager: i === 0, color: cor, x: (i % 3) * 660, y: Math.floor(i / 3) * 460, w: 620, h: 420, z: i + 1, fontSize: 15 }; });
    const nota = { id: randomUUID(), type: "note", title: "Combinados", text: `# ${nome}\n\n- [x] Definir quem revisa\n- [ ] Fechar a versão da semana\n\nQuem precisar de ajuda chama com \`ygg ask\`.`, color: "yellow", x: 2000, y: 0, w: 340, h: 260, z: 20, preview: true, fontSize: 15 };
    const id = randomUUID(), connections = [...nodes.slice(1), nota].map((n) => ({ id: randomUUID(), a: nodes[0].id, b: n.id }));
    fs.writeFileSync(path.join(pasta, "workspaces", `${id}.json`), JSON.stringify({ rev: 1, position: w, doc: { id, name: nome, icon: "folder", color: cor, workingDirectory: dir, camera: { x: 80, y: 90, zoom: 0.6 }, nodes: [...nodes, nota], connections, createdAt: agora } }));
  });
  fs.writeFileSync(path.join(pasta, "items", "role.json"), JSON.stringify(papeis));
}
console.log(`Demonstração em http://127.0.0.1:${process.env.YGG_PORT}/  (dados em ${pasta})`);
require(path.resolve(__dirname, "..", "out", "main", "server-only.js"));
