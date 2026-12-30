// Script do navegador servido em /admin/assets/songs.js.
// Combina as regras compartilhadas de song-format.js com o cliente em admin-songs-client.js.
import fs from "node:fs";

const sharedFormat = fs
  .readFileSync(new URL("./song-format.js", import.meta.url), "utf8")
  .replace(/^export\s+/gm, "");

const clientBody = fs.readFileSync(new URL("./admin-songs-client.js", import.meta.url), "utf8");

export const ADMIN_SONGS_JS = "\"use strict\";\n(function () {\n" + sharedFormat + "\n" + clientBody + "\n})();\n";
