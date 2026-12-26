/** Importação de outra pasta de dados: origem intocada, rotinas pausadas, sem contas e sem retomar conversa. */
import { randomUUID as uuid } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";
import { tmpDir, writeFile } from "./helpers";
import { Importador, comandoDe, traduzirCli } from "../src/main/services/importador";
import { ItemStore } from "../src/main/services/items";
import { WorkspaceStore } from "../src/main/services/workspaces";

function origem() {
  const raiz = tmpDir("origem"), wid = uuid(), outro = uuid(), tid = uuid(), papel = uuid();
  const ws = (id: string, name: string, position: number, nodes: unknown[]) => writeFile(path.join(raiz, "workspaces", `${id}.json`), JSON.stringify({ rev: 3, position, doc: { id, name, color: "#7C8FFF", workingDirectory: raiz, nodes, connections: [] } }));
  ws(outro, "Segundo", 1, []);
  ws(wid, "Primeiro", 0, [{ id: tid, type: "terminal", kind: "claude", title: "Ana", x: 0, y: 0, w: 400, h: 300, roleId: papel, resumeCommand: "claude --resume abc", account: "conta-1234" }]);
  writeFile(path.join(raiz, "items", "role.json"), JSON.stringify({ [papel]: { id: papel, name: "Dev", prompt: 'Use `cliantiga ask "Bia" "oi"` e leia C:\\Projetos\\cliantiga' } }));
  const a = uuid(), b = uuid();
  writeFile(path.join(raiz, "items", "routine.json"), JSON.stringify({ [a]: { id: a, name: "Diária", workspaceId: wid, enabled: true, nextFireAt: "2030-01-01" }, [b]: { id: b, name: "De outro", workspaceId: outro, enabled: true } }));
  writeFile(path.join(raiz, "items", "account.json"), JSON.stringify({ x: { id: "conta-1234", name: "Pessoal" } }));
  writeFile(path.join(raiz, "mundo", "estado.json"), "{}");
  return { raiz, wid, outro, tid, papel };
}
const tudo = (d: string): string => fs.readdirSync(d, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => { const p = path.join(e.parentPath, e.name); return `${p}|${fs.statSync(p).mtimeMs}|${fs.readFileSync(p, "utf-8")}`; }).sort().join("\n");

it("traduz só o comando da CLI, não outros textos", () => {
  expect(traduzirCli("rode cliantiga list e cliantiga ask \"x\"; a pasta cliantiga fica")).toBe("rode ygg list e ygg ask \"x\"; a pasta cliantiga fica");
});

it("importa o escolhido, mantém ids e não altera a origem", () => {
  const o = origem(), antes = tudo(o.raiz), base = tmpDir("alvo"), recebido: Map<string, string>[] = [];
  const workspaces = new WorkspaceStore(path.join(base, "ws")), items = new ItemStore(path.join(base, "items"));
  const imp = new Importador({ workspaces, items, mundo: { restaurar: (m, s) => { expect(s).toBe(false); recebido.push(m); return m.size > 0; } } }, o.raiz);
  expect(imp.disponivel()).toMatchObject({ instalado: true, papeis: 1, rotinas: 2 });
  expect(imp.disponivel().itens.map((i) => i.nome)).toEqual(["Primeiro", "Segundo"]);
  expect(imp.importar([o.wid])).toEqual({ criados: [o.wid], papeis: 1, rotinas: 1, mundo: true });
  const n = workspaces.get(o.wid).doc.nodes[0];
  expect(n).toMatchObject({ id: o.tid, title: "Ana", roleId: o.papel });
  expect(n.resumeCommand || "").toBe(""); expect(n.account || "").toBe("");
  expect(items.get("role", o.papel).prompt).toBe('Use `ygg ask "Bia" "oi"` e leia C:\\Projetos\\cliantiga');
  expect(items.list("routine").map((r) => r.enabled)).toEqual([false]);
  expect(items.list("account")).toEqual([]);
  expect([...recebido[0].keys()]).toEqual(["estado.json"]);
  expect(imp.importar([o.wid]).criados).toEqual([]); // segunda vez não duplica
  expect(tudo(o.raiz)).toBe(antes);
});

it("sem outra instalação na máquina, avisa em vez de falhar", () => {
  const base = tmpDir("vazio"), imp = new Importador({ workspaces: new WorkspaceStore(path.join(base, "ws")), items: new ItemStore(path.join(base, "i")), mundo: { restaurar: () => false } }, path.join(base, "nada"));
  expect(imp.disponivel()).toMatchObject({ instalado: false, itens: [] });
  expect(imp.importar([uuid()]).criados).toEqual([]);
});

it("acha sozinho uma pasta compatível e ignora a própria e as que não têm projetos", () => {
  const base = tmpDir("local"), antes = process.env.LOCALAPPDATA, doc = (id: string) => JSON.stringify({ rev: 1, position: 0, doc: { id, name: "Achado", nodes: [], connections: [] } });
  writeFile(path.join(base, "Outro", "workspaces", "a.json"), '{"qualquer":1}'); writeFile(path.join(base, "Yggdrasil", "workspaces", "b.json"), doc(uuid())); writeFile(path.join(base, "Quadro", "workspaces", "c.json"), doc(uuid()));
  try { process.env.LOCALAPPDATA = base; const imp = new Importador({ workspaces: new WorkspaceStore(path.join(base, "ws")), items: new ItemStore(path.join(base, "i")), mundo: { restaurar: () => false } }); expect(imp.disponivel()).toMatchObject({ instalado: true, pasta: path.join(base, "Quadro") }); } finally { process.env.LOCALAPPDATA = antes; }
  expect(comandoDe("sem comando nenhum")).toBeNull();
});
