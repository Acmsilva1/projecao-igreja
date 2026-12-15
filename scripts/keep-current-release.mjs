import { readFile, readdir, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const releaseDirectory = path.resolve(projectRoot, "release");
if (!releaseDirectory.startsWith(`${projectRoot}${path.sep}`)) {
  throw new Error("Pasta release fora do projeto");
}

const { version } = JSON.parse(await readFile(path.join(projectRoot, "package.json"), "utf8"));
let names;
try {
  names = await readdir(releaseDirectory);
} catch (error) {
  if (error?.code === "ENOENT") process.exit(0);
  throw error;
}

const currentFiles = new Set([
  `projecao-igreja-setup-${version}.exe`,
  `projecao-igreja-setup-${version}.exe.blockmap`,
  "latest.yml",
]);
for (const name of names) {
  if (currentFiles.has(name)) continue;
  const target = path.resolve(releaseDirectory, name);
  if (!target.startsWith(`${releaseDirectory}${path.sep}`)) {
    throw new Error(`Artefato fora da pasta release: ${name}`);
  }
  await rm(target, { recursive: true, force: true });
  console.log(`Artefato antigo removido: ${name}`);
}
