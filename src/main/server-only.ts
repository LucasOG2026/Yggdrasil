/** Sobe só o servidor (sem janela), para desenvolvimento: node out/main/server-only.js */
import { startApp, stopApp } from "./app";

startApp().then((app) => {
  console.log(`\n  Yggdrasil em ${app.url}\n  Ctrl+C para encerrar.\n`);
  const bye = () => { void stopApp(app).finally(() => process.exit(0)); };
  process.on("SIGINT", bye);
  process.on("SIGTERM", bye);
}).catch((err) => {
  console.error(err?.code === "EADDRINUSE" ? "A porta já está em uso: o Yggdrasil já está rodando?" : err);
  process.exit(1);
});
