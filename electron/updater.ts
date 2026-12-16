import { app } from "electron";
import { autoUpdater } from "electron-updater";

export type AppUpdateState = "idle" | "available" | "downloading" | "ready";

let currentState: AppUpdateState = "idle";
let updateCallback: ((state: AppUpdateState, progress: number | null) => void) | null = null;

function setState(state: AppUpdateState, progress: number | null = null) {
  currentState = state;
  updateCallback?.(state, progress);
}

export function startAutoUpdate(
  serverUrl: string,
  intervalMs: number,
  onState: (state: AppUpdateState, progress: number | null) => void,
) {
  if (!app.isPackaged || process.env.PORTABLE_EXECUTABLE_DIR) return;
  updateCallback = onState;
  autoUpdater.setFeedURL({ provider: "generic", url: `${serverUrl}/updates/` });
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.autoRunAppAfterInstall = true;
  autoUpdater.logger = null;
  autoUpdater.on("update-available", () => setState("available"));
  autoUpdater.on("update-not-available", () => {
    if (currentState !== "ready" && currentState !== "downloading") setState("idle");
  });
  autoUpdater.on("download-progress", ({ percent }) => setState("downloading", Math.max(0, Math.min(100, Math.floor(percent)))));
  autoUpdater.on("update-downloaded", () => setState("ready", 100));
  autoUpdater.on("error", (error) => {
    console.warn("Verificação ou download de atualização do app indisponível:", error.message);
    if (currentState === "downloading") setState("available");
  });
  const check = () => {
    if (currentState === "downloading" || currentState === "ready") return;
    autoUpdater.checkForUpdates().catch(() => undefined);
  };
  check();
  setInterval(check, intervalMs).unref();
}

export async function downloadAppUpdate() {
  if (!app.isPackaged || process.env.PORTABLE_EXECUTABLE_DIR) {
    throw new Error("Atualização automática do app indisponível nesta instalação.");
  }
  if (currentState !== "available") throw new Error("Não há atualização do app pronta para baixar.");
  setState("downloading", 0);
  try {
    await autoUpdater.downloadUpdate();
  } catch (error) {
    setState("available");
    throw error;
  }
}

export function installDownloadedAppUpdate() {
  if (!app.isPackaged || process.env.PORTABLE_EXECUTABLE_DIR) {
    throw new Error("Instalação automática da atualização indisponível nesta instalação.");
  }
  if (currentState !== "ready") throw new Error("A atualização ainda não terminou de baixar.");
  autoUpdater.quitAndInstall(false, true);
}
