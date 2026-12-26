import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
    testTimeout: 20000,
    // Cada arquivo de teste usa um diretório de dados temporário próprio (ver tests/helpers.ts).
    pool: "forks",
    // Um arquivo por vez: os testes abrem terminais reais (ConPTY) e um navegador; em paralelo estouram o tempo.
    fileParallelism: false,
  },
});
