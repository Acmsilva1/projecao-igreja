import { createApp } from "./app.js";
import { loadConfig } from "./config.js";
import { openDatabase, readVersion } from "./db.js";
import { createSnapshotService } from "./services/snapshot.js";

const config = loadConfig();
const { db, seeded } = openDatabase(config);
const snapshots = createSnapshotService(db, config.cacheDir);
const server = createApp({ config, db, snapshots });
server.requestTimeout = 120_000;

server.listen(config.port, config.host, () => {
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : config.port;
  console.log(`Servidor da Projeção Igreja ouvindo em ${config.host}:${port}`);
  console.log(`Banco: ${config.dbPath}${seeded ? " (semeado agora)" : ""} · versão dos dados ${readVersion(db).version}`);
  console.log(`Atualizações do app: ${config.updatesDir}`);
});

function shutdown(signal) {
  console.log(`Recebido ${signal}, encerrando`);
  server.close(() => {
    db.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
