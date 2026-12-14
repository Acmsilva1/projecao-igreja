import { app } from "electron";
import { autoUpdater } from "electron-updater";

export type AppUpdateState = "idle" | "downloading" | "ready";

export function startAutoUpdate(serverUrl: string, intervalMs: number, onState: (state: AppUpdateState) => void) {
  if (!app.isPackaged || process.env.PORTABLE_EXECUTABLE_DIR) return;
  autoUpdater.setFeedURL({ provider: "generic", url: `${serverUrl}/updates/` });
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.logger = null;
  autoUpdater.on("update-available", () => onState("downloading"));
  autoUpdater.on("update-downloaded", () => onState("ready"));
  autoUpdater.on("error", (error) => {
    console.warn("Verificação de atualização do app indisponível:", error.message);
  });
  const check = () => {
    autoUpdater.checkForUpdates().catch(() => undefined);
  };
  check();
  setInterval(check, intervalMs).unref();
}
