/** Yggdrasil: uso (tokens do Claude Code, limites do Codex) e contas por CLI. */
import { tmpDir } from "./helpers"; // precisa vir primeiro (YGG_DATA_DIR)
import fs from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";
import { BadRequest } from "../src/main/core/errors";
import { ItemStore } from "../src/main/services/items";
import { UsageService } from "../src/main/services/usage";

it("soma tokens do Claude (sem repetir mensagem) e lê limites do Codex", () => {
  const root = tmpDir("usage");
  const home = path.join(root, "home");
  const items = new ItemStore(path.join(root, "items"));
  const proj = path.join(home, ".claude", "projects", "p");
  fs.mkdirSync(proj, { recursive: true });
  const now = Date.now();
  const rows = [[3600e3, 100], [3600e3, 100], [3 * 86400e3, 50]].map(([ago, out], i) => ({
    timestamp: new Date(now - ago).toISOString(), message: {
      id: i < 2 ? "dup" : "m3", model: "claude-opus-5-5",
      usage: { input_tokens: 10, output_tokens: out, cache_creation_input_tokens: 5, cache_read_input_tokens: 1000 } } }));
  fs.writeFileSync(path.join(proj, "s.jsonl"), rows.map((r) => JSON.stringify(r)).join("\n"));
  const sess = path.join(home, ".codex", "sessions", "2026", "11", "16");
  fs.mkdirSync(sess, { recursive: true });
  fs.writeFileSync(path.join(sess, "rollout.jsonl"), JSON.stringify({ payload: { rate_limits: {
    primary: { used_percent: 42.0, window_minutes: 300, resets_at: 1900000000 },
    secondary: { used_percent: 7.5, window_minutes: 10080, resets_at: 1900500000 } } } }));
  const svc = new UsageService(items, { home, accountsRoot: path.join(root, "acc") });
  const snap = svc.snapshot(true);
  const c = snap.claude[0];
  expect(c.window5h.messages).toBe(1);   // mensagem repetida conta uma vez
  expect(c.window5h.output).toBe(100);
  expect(c.week.messages).toBe(2);
  expect(c.week.total).toBe((10 + 100 + 5) + (10 + 50 + 5));
  expect(c.week.models["claude-opus-5-5"]).toEqual({ messages: 2, tokens: 180 });
  const w = snap.codex[0].limits.windows;
  expect(w[0].usedPercent).toBe(42.0);
  expect(w[1].windowMinutes).toBe(10080);
  expect(svc.snapshot()).toBe(snap); // cache de 60 s
});

it("contas: pasta própria e variável de ambiente por CLI", async () => {
  const root = tmpDir("acc");
  const svc = new UsageService(new ItemStore(path.join(root, "items")), {
    home: path.join(root, "home"), accountsRoot: path.join(root, "acc"),
    planProbe: async () => ({ available: true, windows: [], models: [], plan: "max", at: "x" }),
  });
  const a = svc.addAccount("claude", "Trabalho");
  expect(fs.statSync(a.dir).isDirectory()).toBe(true);
  expect(svc.envFor(a.id, "claude")).toEqual({ CLAUDE_CONFIG_DIR: a.dir });
  expect(svc.envFor(a.id, "codex")).toEqual({});                      // conta de outra CLI não vale
  expect(svc.envFor("default-claude", "claude")).toEqual({});
  expect(() => svc.addAccount("claude", "trabalho")).toThrow(BadRequest);
  expect(() => svc.addAccount("gemini", "x")).toThrow(BadRequest);
  const accs = svc.accounts();
  expect(accs.map((x) => x.name)).toEqual(["Padrão", "Padrão", "Trabalho"]);
  expect(accs[2].loggedIn).toBe(false);
  fs.writeFileSync(path.join(a.dir, ".credentials.json"), "{}");
  const plan = await svc.plan();
  expect(plan.items.map((p) => p.id)).toEqual(["default-claude", a.id]);
  svc.removeAccount(a.id);
  expect(svc.accounts().length).toBe(2);
});
