import { execFileSync, spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import electronPath from "electron";

const projectRoot = fileURLToPath(new URL("../", import.meta.url));
const typeScriptCli = path.join(projectRoot, "node_modules", "typescript", "bin", "tsc");
execFileSync(process.execPath, [typeScriptCli, "-p", path.join(projectRoot, "tsconfig.electron.json")], {
  cwd: projectRoot,
  stdio: "inherit",
});

const server = await createServer({
  root: projectRoot,
  server: { host: "127.0.0.1", port: 0, strictPort: true },
});

await server.listen();
const address = server.httpServer?.address();
if (!address || typeof address === "string") {
  await server.close();
  throw new Error("O Vite não informou a porta local reservada");
}
const devServerUrl = `http://127.0.0.1:${address.port}`;
const electron = spawn(electronPath, ["."], {
  cwd: projectRoot,
  stdio: "inherit",
  env: { ...process.env, VITE_DEV_SERVER_URL: devServerUrl },
});
let shuttingDown = false;

async function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  if (electron.exitCode === null && !electron.killed) electron.kill();
  await server.close();
  process.exit(code);
}

electron.on("error", (error) => {
  console.error("Não foi possível iniciar o Electron:", error);
  void shutdown(1);
});
electron.on("exit", (code) => void shutdown(code ?? 0));
process.on("SIGINT", () => void shutdown(0));
process.on("SIGTERM", () => void shutdown(0));
